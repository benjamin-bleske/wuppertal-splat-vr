// Bäume: Begrenzungsboxen im Splat und die städtischen Kronenumringe, auf ihre Höhe ausgeprägt (docs/data/trees.json).
import * as THREE from 'three';
import { textSprite } from './labels.js';
import { farbe } from './zuordnung.js';
import { staged } from './reveal.js';

const LABEL_HEIGHT = 0.26;   // Splat-Einheiten
const LABEL_ABOVE = 1.3;     // Schild am Stamm, Höhe über dem Stammfuß (Splat-Einheiten)
const CLICK_ABOVE = 3.0;     // anklickbar ist die Box erst ab hier, damit der Boden darunter frei bleibt
export const JAHRE = { 2021: { linie: 0xff4fd8, rand: '#ff4fd8' }, 2025: { linie: 0xff8a1f, rand: '#ff8a1f' } };
const meter = (value) => `${value.toFixed(1).replace('.', ',')} m`;

function treeBox(tree) {
  const colors = farbe(tree);
  const [width, height, depth] = tree.size;
  const group = new THREE.Group();
  const yaw = THREE.MathUtils.degToRad(tree.yaw_deg);
  const box = new THREE.LineSegments(
    new THREE.EdgesGeometry(new THREE.BoxGeometry(width, height, depth)),
    new THREE.LineBasicMaterial({ color: colors.linie, transparent: true, depthTest: false, fog: false }),
  );
  box.position.fromArray(tree.center);
  box.rotation.y = yaw;
  box.renderOrder = 11;

  const heights = [2021, 2025].filter((year) => tree[`krone_${year}`])
    .map((year) => `${year}: ${meter(tree[`krone_${year}`].hoehe_max_m)}`);
  const ids = [2021, 2025].filter((year) => tree[`krone_${year}`]).map((year) => `${year}: ${tree[`krone_${year}`].fid}`);
  if (tree.art_fid != null) ids.push(`Art: ${tree.art_fid}`);
  const label = textSprite(
    [
      `${tree.id}  ${tree.art || 'Art unbekannt'}`,
      `Höhe ${heights.join(' · ') || 'unbekannt'}`,
      `Feature-ID ${ids.join(' · ') || 'unbekannt'}`,
      `FSK ${tree.alkis_id || 'unbekannt'}`,
      `OID ${tree.alkis_oid || 'unbekannt'}`,
    ],
    { height: LABEL_HEIGHT, color: colors.text, border: colors.rand },
  );
  label.material.depthTest = false;
  const [x, y, z] = tree.foot;
  label.position.set(x, y - LABEL_ABOVE, z); // y zeigt im Splat nach unten

  // unsichtbarer Körper über Kopfhöhe, damit auch ein Klick in die Krone trifft
  const crown = new THREE.Mesh(
    new THREE.BoxGeometry(width, Math.max(0.5, height - CLICK_ABOVE), depth),
    new THREE.MeshBasicMaterial({ visible: false }),
  );
  crown.position.set(box.position.x, y - CLICK_ABOVE - Math.max(0.5, height - CLICK_ABOVE) / 2, box.position.z);
  crown.rotation.y = yaw;
  label.userData.tree = crown.userData.tree = tree;
  group.add(box, label, crown);
  // Box wächst vom Stammfuß nach oben
  const lift = y - box.position.y, labelY = label.position.y;
  function reveal(a) {
    group.visible = a > 0.001;
    box.scale.y = Math.max(a, 0.001);
    box.position.y = y - lift * a;
    box.material.opacity = label.material.opacity = a;
    label.position.y = labelY + 0.35 * (1 - a);
  }
  return { group, targets: [label, crown], reveal };
}

// Kronenumring als durchscheinender Körper: Fuß folgt dem Gelände, Oberkante = Baumhöhe laut Datensatz
function outlineSolid(world, outline, year) {
  const [Ae, An] = world.cfg.anchor_enu;
  const rings = outline.rings.map((ring) => ring.map(([e, n]) => {
    const x = e - Ae, z = An - n;
    return { x, z, ground: world.groundAt(x, z) ?? 0 };
  }));
  const all = rings.flat();
  const base = all.reduce((sum, p) => sum + p.ground, 0) / all.length;
  const top = base + outline.hoehe_max_m;
  const BAND = 3; // m: nur ein Streifen unter der Oberkante ist gefüllt, damit die Straße frei bleibt
  const walls = [], alpha = [], edges = [];
  for (const ring of rings) {
    for (let i = 0; i + 1 < ring.length; i++) {
      const a = ring[i], b = ring[i + 1];
      const low = top - BAND;
      walls.push(a.x, low, a.z, b.x, low, b.z, b.x, top, b.z, a.x, low, a.z, b.x, top, b.z, a.x, top, a.z);
      for (const opacity of [0, 0, 0.28, 0, 0.28, 0.28]) alpha.push(1, 1, 1, opacity);
      edges.push(a.x, top, a.z, b.x, top, b.z, a.x, a.ground + 0.05, a.z, b.x, b.ground + 0.05, b.z);
      // nur wenige senkrechte Kanten, sonst entsteht ein Gitter vor dem Splat
      if (i % Math.max(1, Math.round(ring.length / 5)) === 0) edges.push(a.x, a.ground, a.z, a.x, top, a.z);
    }
  }
  const color = JAHRE[year].linie;
  const geometry = (values) => new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(values, 3));
  const band = geometry(walls).setAttribute('color', new THREE.Float32BufferAttribute(alpha, 4));
  const solid = new THREE.Mesh(band, new THREE.MeshBasicMaterial({
    color, vertexColors: true, transparent: true, depthWrite: false, side: THREE.DoubleSide, fog: false,
  }));
  const lines = new THREE.LineSegments(geometry(edges), new THREE.LineBasicMaterial({ color, transparent: true, opacity: 0.6, fog: false }));
  solid.renderOrder = lines.renderOrder = 10; // nach den Splats zeichnen
  solid.frustumCulled = lines.frustumCulled = false;

  const text = [`Krone ${year}`, `Feature-ID ${outline.fid}`, `Höhe ${meter(outline.hoehe_max_m)}`, outline.baeume.join(', ')];
  if (outline.art) text.splice(3, 0, `Art ${outline.art} (KI, ${outline.art_sicherheit_prozent} %), Feature-ID ${outline.art_fid}`);
  const label = textSprite(text, { height: 0.42, color: '#ffffff', border: JAHRE[year].rand });
  label.material.depthTest = false;
  // 2021 und 2025 liegen übereinander: Schilder links und rechts der Mitte
  label.center.set(year === '2021' ? 1.05 : -0.05, 0);
  label.position.set(all.reduce((s, p) => s + p.x, 0) / all.length, top + 0.2, all.reduce((s, p) => s + p.z, 0) / all.length);
  const body = new THREE.Group();
  body.add(solid, lines);
  const group = new THREE.Group();
  group.add(body, label);
  // Körper wächst aus dem Boden, das Schild fährt mit der Oberkante nach oben
  function reveal(a) {
    group.visible = a > 0.001;
    body.scale.y = Math.max(a, 0.001);
    body.position.y = base * (1 - a);
    solid.material.opacity = label.material.opacity = a;
    lines.material.opacity = 0.6 * a;
    label.position.y = base + outline.hoehe_max_m * a + 0.2;
  }
  return { group, reveal };
}

export async function createTrees(world) {
  const response = await fetch('data/trees.json', { cache: 'no-cache' });
  if (!response.ok) return null; // noch keine Daten
  const data = await response.json();
  const boxes = new THREE.Group(); // Kind des Splats: folgt der Georeferenz
  const targets = [], builtTrees = [], builtOutlines = [];
  for (const tree of data.trees) {
    const built = treeBox(tree);
    builtTrees.push(built);
    boxes.add(built.group);
    targets.push(...built.targets);
  }
  boxes.visible = false;
  world.splat.add(boxes);

  const outlines = {};
  for (const [year, list] of Object.entries(data.outlines)) {
    const group = new THREE.Group(); // Geodaten: hängen an der Welt, nicht am Splat
    for (const outline of list) {
      const built = outlineSolid(world, outline, year);
      builtOutlines.push(built);
      group.add(built.group);
    }
    group.visible = false;
    world.root.add(group);
    outlines[year] = group;
  }

  return {
    boxes, outlines, count: data.trees.length, list: data.trees,
    // Video und Vorschau (k = 0..1)
    reveal(k) {
      boxes.visible = k > 0;
      for (const group of Object.values(outlines)) group.visible = k > 0;
      builtTrees.forEach((t, i) => t.reveal(staged(k, i / Math.max(1, builtTrees.length - 1))));
      builtOutlines.forEach((o) => o.reveal(staged(k, 0.5)));
    },
    // Baum unter dem Mauszeiger (Schild geht vor Krone)
    pick(raycaster) {
      if (!boxes.visible || !world.splat.visible) return null;
      const hits = raycaster.intersectObjects(targets, false);
      return (hits.find((h) => h.object.isSprite) || hits[0])?.object.userData.tree || null;
    },
  };
}
