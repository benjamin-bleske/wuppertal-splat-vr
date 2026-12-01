// Wissensgraph aus den Fachdaten (ohne DOM): Knoten, Kanten und Nachbarschaft eines Ausgangsknotens.
import { zuordnungSicher } from './zuordnung.js';

export const TYPES = {
  flurstueck: { name: 'Flurstück', color: '#2f8fff' },
  gebaeude: { name: 'Gebäude / Bauwerk', color: '#ff8a5c' },
  bauteil: { name: 'Bauteil', color: '#c9a27e' },
  adresse: { name: 'Adresse', color: '#b48cff' },
  nutzung: { name: 'Nutzung', color: '#8da0b4' },
  zeichen: { name: 'Verkehrszeichen', color: '#ffd60a' },
  mast: { name: 'Mast', color: '#a89a4a' },
  baum: { name: 'Baum', color: '#30d158' },
  krone: { name: 'Kronenumring', color: '#ff4fd8' },
  art: { name: 'Baumart (KI)', color: '#5fe0c8' },
};
// Sammelknoten: werden gezeigt, aber nicht weiterverfolgt (sonst hängt bald alles an allem)
const HUBS = new Set(['nutzung', 'art', 'adresse']);

const m2 = (v) => `${Math.round(v)} m²`;
const meter = (v) => `${String(v).replace('.', ',')} m`;

export function buildGraph({ parcels, linked, signs = [], trees = [] }) {
  const nodes = new Map(), edges = new Map();
  function node(id, type, label, facts = []) {
    if (!nodes.has(id)) nodes.set(id, { id, type, label, facts: [] });
    const n = nodes.get(id);
    if (facts.length) Object.assign(n, { label, facts: facts.filter(([, v]) => v !== undefined && v !== null && v !== '') });
    return n.id;
  }
  function edge(a, b, label, weak = false) {
    const key = `${a}|${b}|${label}`;
    if (!edges.has(key)) edges.set(key, { a, b, label, weak });
  }
  const address = (text) => node(`Adresse:${text}`, 'adresse', text);

  const parcelId = new Map(); // Flurstückskennzeichen -> Knoten
  for (const p of parcels) {
    const id = p.oid || p.id;
    parcelId.set(p.id, id);
  }
  const parcelNode = (p) => {
    const number = `${p.gemarkung}-${p.flur}-${p.flurstueck}`;
    return node(p.oid || p.id, 'flurstueck', number, [
      ['ALKIS-OID', p.oid], ['Kennzeichen', p.id], ['Fläche', p.flaeche_m2 != null ? m2(p.flaeche_m2) : ''], ['Stand', p.oid_stand],
    ]);
  };
  for (const p of parcels) {
    const id = parcelNode(p);
    const data = linked.parcels[p.oid];
    if (!data) continue;
    for (const text of data.lage) edge(id, address(text), 'liegt an');
    for (const use of data.nutzung) edge(id, node(`Nutzung:${use.art}`, 'nutzung', use.art), `Nutzung ${m2(use.flaeche_m2)}`);
    for (const building of data.gebaeude) edge(building, id, 'steht auf');
  }
  for (const [oid, b] of Object.entries(linked.buildings)) {
    node(oid, 'gebaeude', b.funktion || b.art || oid, [
      ['ALKIS-OID', oid], ['Objektart', b.art], ['Funktion', b.funktion], ['Schlüssel', b.kurz], ['Lage', b.lage.join('; ')],
    ]);
    for (const text of b.lage) edge(oid, address(text), 'Adresse');
    for (const fsk of b.flurstuecke) {
      // Flurstücke außerhalb des geladenen Ausschnitts sind nur mit Kennzeichen bekannt
      const id = parcelId.get(fsk)
        || node(fsk, 'flurstueck', fsk, [['Kennzeichen', fsk], ['Hinweis', 'außerhalb des geladenen Ausschnitts']]);
      edge(oid, id, 'steht auf');
    }
    for (const part of b.bauteile) {
      node(part.oid, 'bauteil', part.title, [['ALKIS-OID', part.oid], ['Bezeichnung', part.title]]);
      edge(oid, part.oid, 'hat Bauteil');
    }
  }
  const parcelOf = (object, id) => {
    if (!object.alkis_oid || !nodes.has(object.alkis_oid)) return;
    const sure = zuordnungSicher(object);
    edge(id, object.alkis_oid, sure ? 'steht auf' : `steht auf (unsicher, ${meter(object.grenzabstand_m)})`, !sure);
  };
  for (const s of signs) {
    node(s.id, 'zeichen', `${s.id} ${s.type || ''}`.trim(), [
      ['ID', s.id], ['StVO', s.stvo], ['Zusatz', s.zusatz], ['Grenzabstand', meter(s.grenzabstand_m)], ['Hinweis', s.hinweis],
    ]);
    parcelOf(s, s.id);
    if (s.mast) edge(s.id, node(`Mast:${s.mast}`, 'mast', `Mast ${s.mast}`, [['Mast', s.mast]]), 'montiert an');
  }
  for (const t of trees) {
    node(t.id, 'baum', `${t.id} ${t.art || ''}`.trim(), [
      ['ID', t.id], ['Sichtbare Höhe im Splat', meter(t.splat_hoehe_m)], ['Grenzabstand', meter(t.grenzabstand_m)],
    ]);
    parcelOf(t, t.id);
    for (const year of [2021, 2025]) {
      const c = t[`krone_${year}`];
      if (!c) continue;
      const id = node(`Krone${year}:${c.fid}`, 'krone', `Krone ${year} · ${c.fid}`, [
        ['Feature-ID', c.fid], ['Jahrgang', year], ['Höhe', meter(c.hoehe_max_m)], ['Mittlere Höhe', meter(c.hoehe_mittel_m)], ['Fläche', m2(c.flaeche_m2)],
      ]);
      edge(t.id, id, `Krone ${year}`);
    }
    if (t.art) {
      const id = node(`Art:${t.art_fid}`, 'art', `${t.art} · ${t.art_fid}`, [
        ['Art', t.art], ['Feature-ID', t.art_fid], ['Sicherheit', `${t.art_sicherheit_prozent} %`], ['Jahrgang', 2021],
      ]);
      edge(t.id, id, 'Art 2021');
    }
  }
  // Kanten zu unbekannten Knoten verwerfen
  const list = [...edges.values()].filter((e) => nodes.has(e.a) && nodes.has(e.b));
  const adjacency = new Map([...nodes.keys()].map((id) => [id, []]));
  for (const e of list) { adjacency.get(e.a).push(e); adjacency.get(e.b).push(e); }
  return { nodes, edges: list, adjacency };
}

/** Teilgraph bis "depth" Schritte um start, höchstens "limit" Knoten (nächste zuerst). */
export function neighborhood(graph, start, depth = 2, limit = 150, hidden = new Set()) {
  if (!graph.nodes.has(start)) return { nodes: [], edges: [], truncated: false };
  const level = new Map([[start, 0]]);
  let frontier = [start], truncated = false;
  for (let d = 1; d <= depth; d++) {
    const next = [];
    for (const id of frontier) {
      if (id !== start && HUBS.has(graph.nodes.get(id).type)) continue;
      for (const e of graph.adjacency.get(id)) {
        const other = e.a === id ? e.b : e.a;
        if (level.has(other) || hidden.has(graph.nodes.get(other).type)) continue;
        if (level.size >= limit) { truncated = true; continue; }
        level.set(other, d);
        next.push(other);
      }
    }
    frontier = next;
  }
  return {
    nodes: [...level].map(([id, d]) => ({ ...graph.nodes.get(id), level: d })),
    edges: graph.edges.filter((e) => level.has(e.a) && level.has(e.b)),
    truncated,
  };
}
