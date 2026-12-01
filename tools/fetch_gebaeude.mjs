// Datenstand für den Wissensgraphen: Flurstücke aus docs/data/parcels.json mit Nutzung, Lage und verknüpften
// Gebäuden samt Bauteilen (https://ogc-api.nrw.de/lika/v1). Schreibt docs/data/linked.json.
// Aufruf: node tools/fetch_gebaeude.mjs
import { readFile, writeFile } from 'node:fs/promises';

const API = 'https://ogc-api.nrw.de/lika/v1/collections';
const DATA = new URL('../docs/data/', import.meta.url);

async function getJson(url) {
  for (let attempt = 1; ; attempt++) {
    try {
      const res = await fetch(url, { signal: AbortSignal.timeout(60000) });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return await res.json();
    } catch (error) {
      if (attempt === 4) throw new Error(`${url}: ${error.message}`);
      await new Promise((resolve) => setTimeout(resolve, attempt * 2000));
    }
  }
}
async function pool(items, work, size = 4) {
  const queue = [...items];
  let done = 0;
  await Promise.all(Array.from({ length: size }, async () => {
    while (queue.length) {
      await work(queue.shift());
      if (++done % 50 === 0) console.log(`${done}/${items.length}`);
    }
  }));
}
// properties["{prefix}.{n}.{feld}"] nach n sortiert
function numbered(p, prefix) {
  const out = new Map();
  for (const [key, value] of Object.entries(p)) {
    const m = key.match(new RegExp(`^${prefix}\\.(\\d+)\\.(\\w+)$`));
    if (m) out.set(+m[1], { ...out.get(+m[1]), [m[2]]: value });
  }
  return [...out].sort(([a], [b]) => a - b).map(([, v]) => v);
}
const oidOf = (href) => href.split('?')[0].split('/').pop().replace(/BL$/, '');
const list = (text) => String(text ?? '').split(';').map((s) => s.trim()).filter(Boolean);

const parcels = (JSON.parse(await readFile(new URL('parcels.json', DATA)))).parcels.filter((p) => p.oid);
const out = { source: API, license: 'Geobasis NRW, Datenlizenz Deutschland – Zero 2.0', fetched: new Date().toISOString().slice(0, 10), parcels: {}, buildings: {} };
const buildings = new Set(), missing = [];

await pool(parcels, async ({ oid }) => {
  const feature = (await getJson(`${API}/flurstueck/items?objid=${oid}FL&f=json`)).features?.[0];
  if (!feature) return void missing.push(oid);
  const p = feature.properties;
  // tntxt: "Nutzung;Fläche;Nutzung;Fläche…"
  const parts = list(p.tntxt), uses = [];
  for (let i = 0; i + 1 < parts.length; i += 2) uses.push({ art: parts[i], flaeche_m2: Number(parts[i + 1]) });
  const refs = [...new Set(numbered(p, 'gebaeuderef').map((r) => r.href).filter(Boolean).map(oidOf))];
  refs.forEach((id) => buildings.add(id));
  out.parcels[oid] = { lage: list(p.lagebeztxt), nutzung: uses, gebaeude: refs };
});
console.log(`${Object.keys(out.parcels).length} Flurstücke, ${buildings.size} Gebäude/Bauwerke`);

await pool([...buildings], async (oid) => {
  const { properties: p } = await getJson(`${API}/gebaeude_bauwerk/items/${oid}BL?f=json`);
  const parts = new Map();
  for (const r of numbered(p, 'bauteilref')) if (r.href) parts.set(oidOf(r.href), r.title);
  out.buildings[oid] = {
    art: p.gebnutzbez || '', funktion: p.funktion || '', kurz: p.fktkurz || '', lage: list(p.lagebeztxt),
    flurstuecke: [...new Set(numbered(p, 'flurstref').map((r) => r.title).filter(Boolean))], // Flurstückskennzeichen
    bauteile: [...parts].map(([id, title]) => ({ oid: id, title })),
  };
});
await writeFile(new URL('linked.json', DATA), JSON.stringify(out));
console.log(`geschrieben: ${Object.keys(out.buildings).length} Gebäude; ohne Treffer: ${missing.length} ${missing.join(' ')}`);
