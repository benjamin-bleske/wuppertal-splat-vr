// Lädt ALKIS-Flurstücke (Stadt Wuppertal, dl-zero-de/2.0) rund um die Kreuzung und schreibt docs/data/parcels.json.
// Aufruf: node tools/fetch_alkis.mjs
import { readFile, writeFile } from 'node:fs/promises';
import { VectorTile } from '@mapbox/vector-tile';
import Pbf from 'pbf';
import proj4 from 'proj4';

const DATA = new URL('../docs/data/', import.meta.url);
const TILES = 'https://tiles.cismet.de/alkis/{z}/{x}/{y}.pbf';
const Z = 17, RADIUS = 160; // Meter um den Ankerpunkt
// Die Vektorkacheln enthalten für Flurstücke keinen Objektidentifikator; er kommt aus dem amtlichen NRW-Dienst.
const WFS = 'https://www.wfs.nrw.de/geobasis/wfs_nw_alkis_vereinfacht';

const cfg = JSON.parse(await readFile(new URL('scene.json', DATA)));
const m = cfg.ecef_from_enu_column_major;
const [Ae, An] = cfg.anchor_enu;
const [lon0, lat0] = cfg.anchor_lonlat;

function toEnu(lon, lat, h = 145) {
  const a = 6378137, f = 1 / 298.257223563, e2 = f * (2 - f);
  const la = (lat * Math.PI) / 180, lo = (lon * Math.PI) / 180;
  const N = a / Math.sqrt(1 - e2 * Math.sin(la) ** 2);
  const d = [
    (N + h) * Math.cos(la) * Math.cos(lo) - m[12],
    (N + h) * Math.cos(la) * Math.sin(lo) - m[13],
    (N * (1 - e2) + h) * Math.sin(la) - m[14],
  ];
  return [0, 4].map((c) => +(d[0] * m[c] + d[1] * m[c + 1] + d[2] * m[c + 2]).toFixed(2));
}

const n = 2 ** Z;
const tileX = (lon) => Math.floor(((lon + 180) / 360) * n);
const tileY = (lat) => Math.floor(((1 - Math.asinh(Math.tan((lat * Math.PI) / 180)) / Math.PI) / 2) * n);
const dLat = RADIUS / 111250, dLon = RADIUS / (111320 * Math.cos((lat0 * Math.PI) / 180));

// Strecke auf die Kachel [0, ext] beschneiden (Liang-Barsky)
function clip([ax, ay], [bx, by], ext) {
  let t0 = 0, t1 = 1;
  const dx = bx - ax, dy = by - ay;
  for (const [p, q] of [[-dx, ax], [dx, ext - ax], [-dy, ay], [dy, ext - ay]]) {
    if (p === 0) { if (q < 0) return null; continue; }
    const t = q / p;
    if (p < 0) t0 = Math.max(t0, t); else t1 = Math.min(t1, t);
  }
  return t1 - t0 > 1e-9 ? [[ax + t0 * dx, ay + t0 * dy], [ax + t1 * dx, ay + t1 * dy]] : null;
}
// Kachelschnittkanten sind keine Grundstücksgrenzen
const onBorder = ([ax, ay], [bx, by], ext) =>
  [[ax, bx], [ay, by]].some(([u, v]) => (u <= 0.5 && v <= 0.5) || (u >= ext - 0.5 && v >= ext - 0.5));

const parcels = new Map(), edges = new Map(), labels = new Map(), houses = new Map();
for (let x = tileX(lon0 - dLon); x <= tileX(lon0 + dLon); x++) {
  for (let y = tileY(lat0 + dLat); y <= tileY(lat0 - dLat); y++) {
    const url = TILES.replace('{z}', Z).replace('{x}', x).replace('{y}', y);
    const res = await fetch(url);
    if (!res.ok) throw new Error(`${url}: HTTP ${res.status}`);
    const tile = new VectorTile(new Pbf(new Uint8Array(await res.arrayBuffer())));
    const each = (name, fn) => {
      const layer = tile.layers[name];
      for (let i = 0; layer && i < layer.length; i++) fn(layer.feature(i), layer.extent);
    };
    const project = (px, py, ext) => toEnu(
      ((x + px / ext) / n) * 360 - 180,
      (Math.atan(Math.sinh(Math.PI * (1 - (2 * (y + py / ext)) / n))) * 180) / Math.PI,
    );
    each('landparcel', (feature, ext) => {
      const p = feature.properties;
      const entry = parcels.get(p.fid) || {
        id: p.flurstueck_kz_voll, fid: String(p.fid), gemarkung: p.gemarkungsnummer, flur: p.flurnummer,
        flurstueck: p.zaehler + (p.nenner ? '/' + p.nenner : ''), adresse: p.adresse || '', flaeche_m2: p.flaeche_m2,
        rings: [],
      };
      parcels.set(p.fid, entry);
      for (const ring of feature.loadGeometry()) {
        const pts = ring.map((q) => [q.x, q.y]);
        for (let i = 0; i + 1 < pts.length; i++) {
          const c = clip(pts[i], pts[i + 1], ext);
          if (!c || onBorder(...c, ext)) continue;
          const [a, b] = c.map(([px, py]) => project(px, py, ext));
          const key = [a, b].map((v) => v.map((s) => s.toFixed(1)).join()).sort().join('|');
          edges.set(key, [...a, ...b]);
        }
        // Flächenstück (je Kachel beschnitten) für Punkt-in-Flurstück-Abfragen
        let poly = pts;
        for (const [axis, limit, sign] of [[0, 0, 1], [0, ext, -1], [1, 0, 1], [1, ext, -1]]) {
          const out = [];
          poly.forEach((cur, i) => {
            const prev = poly[(i + poly.length - 1) % poly.length];
            const inC = sign * (cur[axis] - limit) >= 0, inP = sign * (prev[axis] - limit) >= 0;
            if (inC !== inP) {
              const t = (limit - prev[axis]) / (cur[axis] - prev[axis]);
              out.push([prev[0] + t * (cur[0] - prev[0]), prev[1] + t * (cur[1] - prev[1])]);
            }
            if (inC) out.push(cur);
          });
          poly = out;
        }
        if (poly.length >= 3) entry.rings.push(poly.map(([px, py]) => project(px, py, ext)));
      }
    });
    each('landparcel_point', (feature, ext) => {
      const q = feature.loadGeometry()[0][0];
      if (q.x >= 0 && q.x < ext && q.y >= 0 && q.y < ext) labels.set(feature.properties.fid, project(q.x, q.y, ext));
    });
    each('adresses', (feature, ext) => {
      const q = feature.loadGeometry()[0][0], p = feature.properties;
      if (q.x >= 0 && q.x < ext && q.y >= 0 && q.y < ext) {
        houses.set(p.fid, { text: `${p.hausnr}${(p.adr_zusatz || '').trim()}`, street: p.name, at: project(q.x, q.y, ext) });
      }
    });
  }
}

const near = ([e, nn]) => Math.hypot(e - Ae, nn - An) <= RADIUS;
const list = [...parcels.entries()]
  .filter(([, p]) => p.rings.some((r) => r.some(near)))
  .map(([fid, p]) => ({ ...p, label: labels.get(fid) || null }));
// ALKIS-Objektidentifikator je Flurstückskennzeichen
async function objectIds() {
  const [e, n_] = proj4('+proj=utm +zone=32 +ellps=GRS80 +units=m +no_defs', [lon0, lat0]);
  const reach = RADIUS + 250;
  const bbox = [e - reach, n_ - reach, e + reach, n_ + reach].map(Math.round).join();
  const url = `${WFS}?SERVICE=WFS&VERSION=2.0.0&REQUEST=GetFeature&TYPENAMES=ave:Flurstueck&COUNT=5000&BBOX=${bbox},urn:ogc:def:crs:EPSG::25832`;
  const res = await fetch(url);
  const xml = await res.text();
  if (!res.ok || xml.includes('ExceptionReport')) throw new Error(`NRW-WFS: HTTP ${res.status} ${xml.slice(0, 300)}`);
  const matched = Number(xml.match(/numberMatched="(\d+)"/)?.[1]);
  const returned = Number(xml.match(/numberReturned="(\d+)"/)?.[1]);
  if (matched > returned) throw new Error(`NRW-WFS lieferte nur ${returned} von ${matched} Flurstücken`);
  const ids = new Map();
  for (const [block] of xml.matchAll(/<(?:\w+:)?Flurstueck[\s>].*?<\/(?:\w+:)?Flurstueck>/gs)) {
    const field = (name) => block.match(new RegExp(`<(?:\\w+:)?${name}>([^<]+)<`))?.[1];
    ids.set(field('flstkennz'), { oid: field('idflurst'), stand: field('aktualit')?.replace('Z', '') });
  }
  return ids;
}
const ids = await objectIds();
for (const parcel of list) {
  const hit = ids.get(parcel.id);
  parcel.oid = hit?.oid || null;
  parcel.oid_stand = hit?.stand || null;
}
console.log(`${list.filter((p) => p.oid).length} von ${list.length} Flurstücken mit Objektidentifikator`);

const out = {
  source: TILES, oid_source: WFS, license: 'Datenlizenz Deutschland – Zero 2.0, Stadt Wuppertal (ALKIS)',
  fetched: new Date().toISOString().slice(0, 10),
  coordinates: 'ENU des Mesh-Tilesets in Metern: [Ost, Nord]',
  edges: [...edges.values()].filter((s) => near([s[0], s[1]]) || near([s[2], s[3]])),
  houses: [...houses.values()].filter((h) => near(h.at)),
  parcels: list,
};
await writeFile(new URL('parcels.json', DATA), JSON.stringify(out));
console.log(`${out.parcels.length} Flurstücke, ${out.edges.length} Grenzabschnitte, ${out.houses.length} Hausnummern`);
