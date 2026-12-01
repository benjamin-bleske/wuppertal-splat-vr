// Eine Story abspielen: Kamera, Einblendungen und Fachdatenfenster zum Zeitpunkt t.
// Genutzt vom Video-Rendering (tools/render) und von der Vorschau (docs/preview.html).
import * as THREE from 'three';
import { Q_ENU_TO_WORLD } from './common.js';
import { createParcels } from './parcels.js';
import { createSigns } from './signs.js';
import { createTrees } from './trees.js';
import { gebaeudeOidsZumFlurstueck } from './alkis-gebaeude.js';
import { gebaeudeMeldung, parcelEntry, signEntry, treeEntry } from './fachdaten.js';
import { layerValue, infoAt } from './overlay-timeline.js';
import { createCameraPath, cameraFrame } from '../docs/story/camera-path.js';

const FONT = 'system-ui, sans-serif';

export async function createStoryScene({ world, camera, story }) {
  const path = createCameraPath(story);
  const parcels = await createParcels(world);
  const signs = await createSigns(world);
  const trees = await createTrees(world);
  const parcelList = (await (await fetch('data/parcels.json', { cache: 'no-cache' })).json()).parcels;
  const [Ae, An] = world.cfg.anchor_enu;

  // Inhalte der Fenster vorab laden, damit im Video nichts nachlädt
  const entries = new Map();
  for (const id of new Set(story.slides.map((s) => s.data?.info).filter(Boolean))) {
    const sign = signs?.list.find((s) => s.id === id);
    const tree = trees?.list.find((t) => t.id === id);
    const parcel = parcelList.find((p) => p.oid === id);
    if (!sign && !tree && !parcel) throw new Error(`Einblendung "${id}": kein Verkehrszeichen, Baum oder Flurstück mit dieser ID`);
    const entry = sign ? signEntry(sign) : tree ? treeEntry(tree) : parcelEntry(parcel);
    entry.linked = entry.oid ? gebaeudeMeldung(await gebaeudeOidsZumFlurstueck(entry.oid)) : '';
    // Bezugspunkt für die Zeigerlinie
    entry.anchor = () => {
      if (sign || tree) return world.splat.localToWorld(new THREE.Vector3(...(sign || tree).center));
      const [e, n] = parcel.label || parcel.rings[0][0];
      const x = e - Ae, z = An - n;
      return world.root.localToWorld(new THREE.Vector3(x, (world.groundAt(x, z) ?? 0) + 0.5, z));
    };
    entries.set(id, entry);
  }

  const rigid = (() => { // wie in createWorld: ECEF = rigid * ENU
    const m = new THREE.Matrix4().fromArray(world.cfg.ecef_from_enu_column_major);
    const x = new THREE.Vector3(), y = new THREE.Vector3(), z = new THREE.Vector3();
    m.extractBasis(x, y, z);
    x.normalize();
    y.addScaledVector(x, -y.dot(x)).normalize();
    return new THREE.Matrix4().makeBasis(x, y, z.crossVectors(x, y)).copyPosition(m);
  })();
  const enuFromEcef = rigid.invert();
  const direction = (v) => new THREE.Vector3(...v).transformDirection(enuFromEcef).applyQuaternion(Q_ENU_TO_WORLD);

  /** Kamera und Einblendungen auf den Zeitpunkt time stellen (vor dem Zeichnen). */
  function place(time) {
    const pose = path.sample(time);
    const frame = cameraFrame(pose);
    camera.position.copy(world.enuToWorld(new THREE.Vector3(...frame.position).applyMatrix4(enuFromEcef)));
    camera.up.copy(direction(frame.up));
    camera.lookAt(camera.position.clone().add(direction(frame.direction)));
    camera.fov = pose.fovY;
    camera.updateProjectionMatrix();
    camera.updateMatrixWorld();
    parcels.pose(layerValue(story, path.times, 'parcels', time), time);
    signs?.reveal(layerValue(story, path.times, 'signs', time));
    trees?.reveal(layerValue(story, path.times, 'trees', time));
  }

  /** Fachdatenfenster auf eine 2D-Zeichenfläche über dem Bild zeichnen. */
  function overlay(ctx, time, width, height) {
    for (const { id, alpha } of infoAt(story, path.times, time)) drawPanel(ctx, entries.get(id), alpha, camera, width, height);
  }

  return { path, place, overlay };
}

function wrap(ctx, text, width) {
  const lines = [];
  let line = '';
  for (const word of String(text).split(/\s+/)) {
    const next = line ? `${line} ${word}` : word;
    if (line && ctx.measureText(next).width > width) { lines.push(line); line = word; } else line = next;
  }
  return line ? [...lines, line] : lines;
}

function drawPanel(ctx, entry, alpha, camera, width, height) {
  const u = height / 1080; // Maße bezogen auf 1080 Zeilen
  const w = 600 * u, pad = 24 * u, names = 160 * u;
  ctx.save();
  // erst messen, dann zeichnen
  ctx.font = `bold ${30 * u}px ${FONT}`;
  const title = wrap(ctx, entry.title, w - 2 * pad);
  ctx.font = `${22 * u}px ${FONT}`;
  const rows = entry.rows.map(([name, value, kind]) => ({ name, kind, lines: wrap(ctx, value, w - 2 * pad - names) }));
  const linked = entry.linked ? wrap(ctx, entry.linked, w - 2 * pad) : [];
  const line = 29 * u;
  const h = pad * 2 + title.length * 38 * u + 10 * u + rows.reduce((s, r) => s + r.lines.length * line + 5 * u, 0)
    + (linked.length ? 52 * u + linked.length * line : 0);
  const x = width - w - 36 * u + (1 - alpha) * 80 * u, y = 36 * u;

  // Zeigerlinie vom Fenster zum Objekt
  const point = entry.anchor().project(camera);
  if (point.z > -1 && point.z < 1 && Math.abs(point.x) < 1 && Math.abs(point.y) < 1) {
    const px = ((point.x + 1) / 2) * width, py = ((1 - point.y) / 2) * height;
    if (px < x - 20 * u) {
      ctx.globalAlpha = alpha;
      ctx.strokeStyle = '#2f8fff';
      ctx.lineWidth = 3 * u;
      ctx.beginPath(); ctx.moveTo(x, y + pad + 16 * u); ctx.lineTo(px, py); ctx.stroke();
      ctx.beginPath(); ctx.arc(px, py, 9 * u, 0, 2 * Math.PI); ctx.stroke();
    }
  }

  ctx.globalAlpha = alpha;
  ctx.fillStyle = 'rgba(14,19,26,0.92)';
  ctx.strokeStyle = '#2f8fff';
  ctx.lineWidth = 2 * u;
  ctx.beginPath(); ctx.roundRect(x, y, w, h, 14 * u); ctx.fill(); ctx.stroke();
  ctx.textBaseline = 'top';
  let cy = y + pad;
  ctx.fillStyle = '#ffffff';
  ctx.font = `bold ${30 * u}px ${FONT}`;
  for (const text of title) { ctx.fillText(text, x + pad, cy); cy += 38 * u; }
  cy += 10 * u;
  ctx.font = `${22 * u}px ${FONT}`;
  for (const row of rows) {
    ctx.fillStyle = '#8da0b4';
    ctx.fillText(row.name, x + pad, cy);
    ctx.fillStyle = row.kind === 'ok' ? '#30d158' : row.kind === 'warn' ? '#ffd60a' : '#e6edf4';
    for (const text of row.lines) { ctx.fillText(text, x + pad + names, cy); cy += line; }
    cy += 5 * u;
  }
  if (linked.length) {
    cy += 14 * u;
    ctx.fillStyle = '#7fc4ff';
    ctx.font = `bold ${20 * u}px ${FONT}`;
    ctx.fillText('VERKNÜPFTE DATEN', x + pad, cy);
    cy += 36 * u;
    ctx.fillStyle = '#e6edf4';
    ctx.font = `${22 * u}px ${FONT}`;
    for (const text of linked) { ctx.fillText(text, x + pad, cy); cy += line; }
  }
  ctx.restore();
}
