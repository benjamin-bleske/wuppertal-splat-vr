// Lädt die städtischen Einzelbaumdaten (Kronenumringe 2021 und 2025, Baumarten 2021) rund um die Kreuzung
// und schreibt tools/baeume/stadtdaten.json (Koordinaten: ENU des Mesh-Tilesets). Aufruf: node tools/fetch_baumdaten.mjs
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { VectorTile } from '@mapbox/vector-tile';
import Pbf from 'pbf';

const DATA = new URL('../docs/data/', import.meta.url);
const OUT = new URL('baeume/', import.meta.url);
const SETS = { umringe_2021: 'einzelbaum_umringe', umringe_2025: 'einzelbaum_umringe_2025', arten_2021: 'einzelbaum_baumarten' };
const Z = 14, RADIUS = 60; // höchste Kachelstufe; Meter um den Ankerpunkt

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

const out = { fetched: new Date().toISOString().slice(0, 10), coordinates: 'ENU des Mesh-Tilesets in Metern: [Ost, Nord]' };
for (const [key, name] of Object.entries(SETS)) {
  const found = new Map();
  for (let x = tileX(lon0 - dLon); x <= tileX(lon0 + dLon); x++) {
    for (let y = tileY(lat0 + dLat); y <= tileY(lat0 - dLat); y++) {
      const url = `https://tiles.cismet.de/${name}/${Z}/${x}/${y}.pbf`;
      const res = await fetch(url);
      if (!res.ok) throw new Error(`${url}: HTTP ${res.status}`);
      const layer = new VectorTile(new Pbf(new Uint8Array(await res.arrayBuffer()))).layers[name];
      if (!layer) throw new Error(`${url}: Ebene ${name} fehlt`);
      for (let i = 0; i < layer.length; i++) {
        const feature = layer.feature(i);
        const { geometry } = feature.toGeoJSON(x, y, Z);
        const polygons = geometry.type === 'Polygon' ? [geometry.coordinates] : geometry.coordinates;
        const rings = polygons.map((p) => p[0].map(([lon, lat]) => toEnu(lon, lat)));
        if (!rings.some((r) => r.some(([e, nn]) => Math.hypot(e - Ae, nn - An) <= RADIUS))) continue;
        // an Kachelgrenzen geteilte Umringe: gleiche id, alle Teile behalten
        const entry = found.get(feature.id) || { fid: feature.id, ...feature.properties, rings: [] };
        entry.rings.push(...rings);
        found.set(feature.id, entry);
      }
    }
  }
  out[key] = { source: `https://tiles.cismet.de/${name}/{z}/{x}/{y}.pbf`, features: [...found.values()] };
  console.log(`${name}: ${found.size} Umringe im Umkreis von ${RADIUS} m`);
}
await mkdir(OUT, { recursive: true });
await writeFile(new URL('stadtdaten.json', OUT), JSON.stringify(out));
