// Infofenster zu Flurstück, Verkehrszeichen oder Baum mit einem Hinweis auf die verknüpften Daten.
import { gebaeudeOidsZumFlurstueck } from './alkis-gebaeude.js';
import { gebaeudeMeldung, parcelEntry, signEntry, treeEntry } from './fachdaten.js';

export function createInfoPanel() {
  const panel = document.getElementById('info');
  const title = document.getElementById('infoTitle');
  const facts = document.getElementById('infoFacts');
  const linked = document.getElementById('infoLinked');
  const graph = document.getElementById('infoGraph');
  const cache = new Map();
  let current = 0;
  document.getElementById('infoClose').addEventListener('click', () => { current++; panel.hidden = true; });

  function load(oid) {
    if (!cache.has(oid)) {
      const request = gebaeudeOidsZumFlurstueck(oid);
      request.catch(() => cache.delete(oid)); // nach Fehlern erneut versuchen
      cache.set(oid, request);
    }
    return cache.get(oid);
  }

  // rows: [Name, Wert, CSS-Klasse]
  async function show(heading, rows, oid) {
    const ticket = ++current;
    panel.hidden = false;
    title.textContent = heading;
    graph.hidden = !oid;
    if (oid) graph.href = `graph.html?id=${encodeURIComponent(oid)}`;
    facts.replaceChildren(...rows.flatMap(([name, value, kind]) => {
      const dt = document.createElement('dt'), dd = document.createElement('dd');
      dt.textContent = name; dd.textContent = value;
      if (kind) dd.className = kind;
      return [dt, dd];
    }));
    if (!oid) { linked.textContent = 'Zu diesem Flurstück ist keine ALKIS-OID bekannt.'; return; }
    linked.textContent = 'Verknüpfungen werden abgefragt …';
    try {
      const oids = await load(oid);
      if (ticket === current) linked.textContent = gebaeudeMeldung(oids);
    } catch (error) {
      if (ticket === current) linked.textContent = error.message;
    }
  }

  const open = ({ title: heading, rows, oid }) => show(heading, rows, oid);
  return {
    parcel: (parcel) => open(parcelEntry(parcel)),
    sign: (sign) => open(signEntry(sign)),
    tree: (tree) => open(treeEntry(tree)),
  };
}
