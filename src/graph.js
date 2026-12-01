// Wissensgraph-Ansicht: Auswahl per Dropdown, eigene kleine Kräfte-Anordnung, SVG ohne Bibliothek.
import { TYPES, buildGraph, neighborhood } from './graph-data.js';

const $ = (id) => document.getElementById(id);
const SVG = 'http://www.w3.org/2000/svg';
const make = (tag, attributes = {}, parent = null) => {
  const element = document.createElementNS(SVG, tag);
  for (const [k, v] of Object.entries(attributes)) element.setAttribute(k, v);
  parent?.append(element);
  return element;
};
const short = (text, n = 34) => (text.length > n ? `${text.slice(0, n - 1)}…` : text);
const load = async (name) => {
  const res = await fetch(`data/${name}.json`, { cache: 'no-cache' });
  if (!res.ok) throw new Error(`data/${name}.json: HTTP ${res.status}`);
  return res.json();
};

// Kräfte: Knoten stoßen sich ab, Kanten ziehen zusammen; der Ausgangsknoten bleibt in der Mitte
function layout(view, start) {
  const pos = new Map(view.nodes.map((n, i) => {
    const angle = i * 2.39996, radius = n.id === start ? 0 : 140 * n.level + 4 * i;
    return [n.id, { x: Math.cos(angle) * radius, y: Math.sin(angle) * radius, vx: 0, vy: 0 }];
  }));
  const points = [...pos.values()];
  for (let step = 0, heat = 1; step < 450; step++, heat *= 0.992) {
    for (let i = 0; i < points.length; i++) {
      for (let j = i + 1; j < points.length; j++) {
        const a = points[i], b = points[j];
        const dx = b.x - a.x || 0.1, dy = b.y - a.y || 0.1, d2 = Math.max(dx * dx + dy * dy, 100);
        const f = 14000 / d2 / Math.sqrt(d2);
        a.vx -= dx * f; a.vy -= dy * f * 1.5; b.vx += dx * f; b.vy += dy * f * 1.5; // Beschriftungen brauchen Zeilenabstand
      }
    }
    for (const e of view.edges) {
      const a = pos.get(e.a), b = pos.get(e.b);
      const dx = b.x - a.x, dy = b.y - a.y, d = Math.hypot(dx, dy) || 1, f = ((d - 150) / d) * 0.02;
      a.vx += dx * f; a.vy += dy * f; b.vx -= dx * f; b.vy -= dy * f;
    }
    for (const [id, p] of pos) {
      p.vx -= p.x * 0.0015; p.vy -= p.y * 0.0025;
      if (id === start) { p.x = p.y = p.vx = p.vy = 0; continue; }
      const v = Math.hypot(p.vx, p.vy), k = v > 30 ? 30 / v : 1;
      p.x += p.vx * k * heat; p.y += p.vy * k * heat;
      p.vx *= 0.75; p.vy *= 0.75;
    }
  }
  return pos;
}

async function main() {
  const [parcels, linked, signs, trees, scene] = await Promise.all(['parcels', 'linked', 'signs', 'trees', 'scene'].map(load));
  const graph = buildGraph({ parcels: parcels.parcels, linked, signs: signs.signs, trees: trees.trees });
  $('stand').textContent = `Gebäudedaten: ogc-api.nrw.de, Stand ${linked.fetched}`;

  // --- Auswahl ---------------------------------------------------------------
  const [ae, an] = scene.anchor_enu;
  const distance = new Map(parcels.parcels.map((p) => {
    const [e, n] = p.label || p.rings[0][0];
    return [p.oid || p.id, Math.hypot(e - ae, n - an)];
  }));
  const objects = (id) => graph.adjacency.get(id).map((e) => graph.nodes.get(e.a === id ? e.b : e.a).type);
  const of = (type) => [...graph.nodes.values()].filter((n) => n.type === type);
  const street = (id) => (linked.buildings[id] || linked.parcels[id])?.lage.join('; ') || '';
  const countOn = (id) => {
    const t = objects(id), n = (type) => t.filter((x) => x === type).length;
    return [[n('gebaeude'), 'Geb.'], [n('zeichen'), 'VZ'], [n('baum'), 'Bäume']].filter(([c]) => c).map(([c, name]) => `${c} ${name}`).join(', ');
  };
  const groups = [
    ['Flurstücke (nach Abstand zur Kreuzung)', of('flurstueck').sort((a, b) => (distance.get(a.id) ?? 1e9) - (distance.get(b.id) ?? 1e9))
      .map((n) => [n.id, `${n.id} · ${n.label}${countOn(n.id) ? ` (${countOn(n.id)})` : ''}`, street(n.id)])],
    ['Gebäude / Bauwerke', of('gebaeude').sort((a, b) => a.id.localeCompare(b.id))
      .map((n) => [n.id, `${n.id} · ${n.label}${street(n.id) ? `, ${street(n.id)}` : ''}`])],
    ['Bauteile', of('bauteil').sort((a, b) => a.id.localeCompare(b.id)).map((n) => [n.id, `${n.id} · ${n.label}`])],
    ['Verkehrszeichen (eigene ID)', of('zeichen').sort((a, b) => a.id.localeCompare(b.id)).map((n) => [n.id, n.label])],
    ['Bäume (eigene ID)', of('baum').sort((a, b) => a.id.localeCompare(b.id)).map((n) => [n.id, n.label])],
  ];
  const select = $('start');
  function fill() {
    const words = $('filter').value.trim().toLowerCase().split(/\s+/).filter(Boolean);
    select.replaceChildren(...groups.map(([label, items]) => {
      const group = Object.assign(document.createElement('optgroup'), { label });
      // Suche auch in der Lage (dritter Eintrag), selbst wenn sie nicht in der Zeile steht
      group.append(...items.filter(([, text, more = '']) => words.every((w) => `${text} ${more}`.toLowerCase().includes(w)))
        .map(([value, text]) => new Option(text, value)));
      return group;
    }).filter((g) => g.children.length));
    select.value = start;
  }

  // --- Legende (zugleich Filter) -----------------------------------------------
  const hidden = new Set();
  $('legend').replaceChildren(...Object.entries(TYPES).map(([type, { name, color }]) => {
    const label = document.createElement('label');
    const box = Object.assign(document.createElement('input'), { type: 'checkbox', checked: true });
    box.addEventListener('change', () => { box.checked ? hidden.delete(type) : hidden.add(type); draw(); });
    const dot = document.createElement('span');
    dot.className = 'dot';
    dot.style.background = color;
    label.append(box, dot, name);
    return label;
  }));

  // --- Zeichnung ---------------------------------------------------------------
  const svg = $('graph');
  let box = { x: -600, y: -400, w: 1200, h: 800 };
  const applyBox = () => svg.setAttribute('viewBox', `${box.x} ${box.y} ${box.w} ${box.h}`);
  let start, selected, view, pos, nodeElements, edgeElements;

  function draw() {
    view = neighborhood(graph, start, +$('depth').value, 160, hidden);
    pos = layout(view, start);
    svg.replaceChildren();
    const edgeLayer = make('g', {}, svg), nodeLayer = make('g', {}, svg);
    edgeElements = view.edges.map((e) => {
      const line = make('line', { class: e.weak ? 'edge weak' : 'edge' }, edgeLayer);
      const text = make('text', { class: 'edgelabel' }, edgeLayer);
      text.textContent = e.label;
      return { e, line, text };
    });
    nodeElements = new Map(view.nodes.map((n) => {
      const g = make('g', { class: 'node', tabindex: 0, role: 'button' }, nodeLayer);
      make('circle', { r: n.id === start ? 15 : n.level < 2 ? 10 : 7, fill: TYPES[n.type].color }, g);
      const text = make('text', { y: n.id === start ? 31 : 23 }, g);
      text.textContent = short(n.label);
      if (/^DE\w{14}$/.test(n.id)) make('text', { y: n.id === start ? 44 : 35, class: 'oid' }, g).textContent = n.id;
      make('title', {}, g).textContent = `${TYPES[n.type].name}: ${n.label}\n${n.id}`;
      g.addEventListener('pointerdown', (event) => drag(event, n.id));
      g.addEventListener('dblclick', () => choose(n.id));
      g.addEventListener('keydown', (event) => { if (event.key === 'Enter') inspect(n.id); });
      return [n.id, g];
    }));
    move();
    // alles ins Bild
    const xs = [...pos.values()].map((p) => p.x), ys = [...pos.values()].map((p) => p.y);
    const w = Math.max(500, Math.max(...xs) - Math.min(...xs) + 260), h = Math.max(350, Math.max(...ys) - Math.min(...ys) + 140);
    box = { x: (Math.max(...xs) + Math.min(...xs) - w) / 2, y: (Math.max(...ys) + Math.min(...ys) - h) / 2, w, h };
    applyBox();
    $('count').textContent = `${view.nodes.length} Knoten, ${view.edges.length} Verbindungen${view.truncated ? ' (gekürzt, Tiefe verringern)' : ''}`;
    inspect(nodeElements.has(selected) ? selected : start);
  }

  function move() {
    for (const { e, line, text } of edgeElements) {
      const a = pos.get(e.a), b = pos.get(e.b);
      for (const [k, v] of [['x1', a.x], ['y1', a.y], ['x2', b.x], ['y2', b.y]]) line.setAttribute(k, v);
      text.setAttribute('x', (a.x + b.x) / 2);
      text.setAttribute('y', (a.y + b.y) / 2);
    }
    for (const [id, g] of nodeElements) g.setAttribute('transform', `translate(${pos.get(id).x} ${pos.get(id).y})`);
  }

  function inspect(id) {
    selected = id;
    const n = graph.nodes.get(id);
    $('kind').textContent = TYPES[n.type].name;
    $('name').textContent = n.label;
    $('facts').replaceChildren(...n.facts.flatMap(([name, value]) => {
      const dt = document.createElement('dt'), dd = document.createElement('dd');
      dt.textContent = name; dd.textContent = value;
      return [dt, dd];
    }));
    const links = graph.adjacency.get(id);
    $('linksTitle').textContent = `Vernetzt mit (${links.length})`;
    $('links').replaceChildren(...links.map((e) => {
      const other = graph.nodes.get(e.a === id ? e.b : e.a);
      const item = document.createElement('li'), button = document.createElement('button');
      button.textContent = `${other.label} · ${/^DE/.test(other.id) ? other.id : TYPES[other.type].name}`;
      button.style.borderLeftColor = TYPES[other.type].color;
      button.addEventListener('click', () => (nodeElements.has(other.id) ? inspect(other.id) : choose(other.id)));
      const relation = document.createElement('small');
      relation.textContent = e.label;
      item.append(relation, button);
      return item;
    }));
    $('center').disabled = id === start;
    for (const [other, g] of nodeElements) g.classList.toggle('selected', other === id);
    for (const { e, line, text } of edgeElements) {
      const on = e.a === id || e.b === id;
      line.classList.toggle('on', on);
      text.classList.toggle('on', on && links.length <= 25);
    }
  }

  function choose(id) {
    start = selected = id;
    history.replaceState(null, '', `?id=${encodeURIComponent(id)}&tiefe=${$('depth').value}`);
    select.value = id;
    draw();
  }

  // --- Ziehen und Zoomen ---------------------------------------------------------
  const toGraph = (event) => new DOMPoint(event.clientX, event.clientY).matrixTransform(svg.getScreenCTM().inverse());
  function drag(event, id) {
    event.stopPropagation();
    inspect(id);
    const follow = (e) => { const p = toGraph(e); Object.assign(pos.get(id), { x: p.x, y: p.y }); move(); };
    const end = () => { removeEventListener('pointermove', follow); removeEventListener('pointerup', end); };
    addEventListener('pointermove', follow);
    addEventListener('pointerup', end);
  }
  svg.addEventListener('pointerdown', (event) => {
    let last = toGraph(event);
    const pan = (e) => { const p = toGraph(e); box.x -= p.x - last.x; box.y -= p.y - last.y; applyBox(); last = toGraph(e); };
    const end = () => { removeEventListener('pointermove', pan); removeEventListener('pointerup', end); };
    addEventListener('pointermove', pan);
    addEventListener('pointerup', end);
  });
  svg.addEventListener('wheel', (event) => {
    event.preventDefault();
    const p = toGraph(event), k = Math.exp(event.deltaY * 0.0012);
    box = { x: p.x - (p.x - box.x) * k, y: p.y - (p.y - box.y) * k, w: box.w * k, h: box.h * k };
    applyBox();
  }, { passive: false });

  select.addEventListener('change', () => choose(select.value));
  $('filter').addEventListener('input', fill);
  $('depth').addEventListener('change', () => choose(start));
  $('center').addEventListener('click', () => choose(selected));

  const params = new URLSearchParams(location.search);
  if (['1', '2', '3'].includes(params.get('tiefe'))) $('depth').value = params.get('tiefe');
  const wanted = params.get('id');
  start = graph.nodes.has(wanted) ? wanted : signs.signs[0].alkis_oid;
  if (wanted && !graph.nodes.has(wanted)) $('stand').textContent = `"${wanted}" ist nicht in den Daten. ${$('stand').textContent}`;
  fill();
  choose(start);
}

main().catch((error) => { document.getElementById('count').textContent = error.message; console.error(error); });
