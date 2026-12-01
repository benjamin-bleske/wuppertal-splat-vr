// Oberfläche des Story-Editors.
import { createCameraPath, lookAtAngles, validateStory } from './camera-path.js';
import { emptyStory, addSlide, moveSlide, removeSlide, parseStory, roundCamera, roundPoint, newId } from './slides.js';
import { createScene, GROUND_HEIGHT } from './scene.js';

const $ = (id) => document.getElementById(id);
const STORY_KEY = 'wupp-story-v1';
const THUMB_KEY = 'wupp-story-v1-thumbs';

// --- Status ------------------------------------------------------------------
const messages = new Map();
const timers = new Map();
function status(key, text, ms) {
  clearTimeout(timers.get(key));
  if (text) messages.set(key, text); else messages.delete(key);
  if (ms) timers.set(key, setTimeout(() => status(key, ''), ms));
  $('status').replaceChildren(...[...messages.values()].map((t) => Object.assign(document.createElement('div'), { textContent: t })));
}

// --- Speicher ----------------------------------------------------------------
function readStorage(key) {
  try { return localStorage.getItem(key); } catch { return null; }
}
function writeStorage(key, value) {
  try { localStorage.setItem(key, value); return true; } catch { return false; }
}

let story = emptyStory();
let thumbs = {};
const stored = readStorage(STORY_KEY);
if (stored) {
  try { story = parseStory(stored); } catch (e) {
    writeStorage(STORY_KEY + '-defekt', stored);
    status('storage', 'Gespeicherter Stand war ungültig und wurde beiseitegelegt.', 8000);
    console.warn(e);
  }
}
try { thumbs = JSON.parse(readStorage(THUMB_KEY)) || {}; } catch { thumbs = {}; }
let selected = story.slides.length ? 0 : -1;

function save() {
  const ok = writeStorage(STORY_KEY, JSON.stringify(story));
  const ids = new Set(story.slides.map((s) => s.id));
  writeStorage(THUMB_KEY, JSON.stringify(Object.fromEntries(Object.entries(thumbs).filter(([id]) => ids.has(id)))));
  status('save', ok ? '' : 'Zwischenspeichern nicht möglich: bitte als JSON exportieren.');
}

// --- Szene -------------------------------------------------------------------
if (!window.Cesium) {
  status('error', 'CesiumJS konnte nicht vom CDN geladen werden.');
  throw new Error('Cesium fehlt');
}
const view = createScene($('cesium'), { onStatus: status });
const START = { lon: 7.13775, lat: 51.25505, height: GROUND_HEIGHT + 32, heading: 18, pitch: -30, roll: 0, fovY: 60 };
view.setCamera(story.slides[0]?.camera || START);

// --- Bildformat --------------------------------------------------------------
function layout() {
  const [w, h] = $('aspect').value.split(':').map(Number);
  const stage = $('stage'), frame = $('frame');
  const W = stage.clientWidth, H = stage.clientHeight;
  const width = w ? Math.min(W, (H * w) / h) : W;
  frame.style.width = `${Math.floor(width)}px`;
  frame.style.height = `${Math.floor(w ? (width * h) / w : H)}px`;
}
new ResizeObserver(layout).observe($('stage'));
$('aspect').addEventListener('change', layout);

// --- Anzeige -----------------------------------------------------------------
const el = (tag, props = {}, ...children) => {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...children);
  return node;
};
const num = (v, d = 1) => v.toFixed(d).replace('.', ',');
const current = () => story.slides[selected] || null;

function renderStrip() {
  $('slides').replaceChildren(...story.slides.map((s, i) => {
    const image = thumbs[s.id]
      ? el('img', { src: thumbs[s.id], alt: '', draggable: false })
      : el('div', { className: 'noimg', textContent: 'kein Bild' });
    const li = el('li', { draggable: true, tabIndex: 0, className: i === selected ? 'selected' : '' },
      el('span', { className: 'nr', textContent: i + 1 }),
      el('div', { className: 'card' }, image,
        el('div', { className: 'name', textContent: s.title || '(ohne Titel)' }),
        el('div', { className: 'dur', textContent: `${i ? `→ ${num(s.transitionSeconds)} s · ` : ''}Halt ${num(s.holdSeconds)} s` }),
        el('div', { className: 'dur', textContent: dataText(s.data) })));
    li.addEventListener('click', () => select(i, true));
    li.addEventListener('keydown', (e) => { if (e.key === 'Enter') select(i, true); });
    li.addEventListener('dragstart', (e) => { e.dataTransfer.setData('text/x-slide', String(i)); e.dataTransfer.effectAllowed = 'move'; });
    li.addEventListener('dragover', (e) => { if (e.dataTransfer.types.includes('text/x-slide')) { e.preventDefault(); li.classList.add('over'); } });
    li.addEventListener('dragleave', () => li.classList.remove('over'));
    li.addEventListener('drop', (e) => {
      const from = e.dataTransfer.getData('text/x-slide');
      if (from === '') return;
      e.preventDefault();
      stop();
      selected = moveSlide(story, Number(from), i);
      changed();
    });
    return li;
  }));
  $('empty').hidden = story.slides.length > 0;
  $('thumbs').hidden = !story.slides.length;
}

function renderInspector() {
  const s = current();
  for (const id of ['slideFields', 'dataFields', 'cameraFields', 'targetFields']) $(id).disabled = !s;
  for (const box of document.querySelectorAll('[data-layer]')) box.checked = !!s?.data?.[box.dataset.layer];
  showInfoChoice(s?.data?.info || '');
  $('title').value = s?.title ?? '';
  $('note').value = s?.note ?? '';
  $('transitionSeconds').value = s?.transitionSeconds ?? '';
  $('holdSeconds').value = s?.holdSeconds ?? '';
  for (const input of document.querySelectorAll('[data-cam]')) input.value = s ? s.camera[input.dataset.cam] : '';
  $('up').disabled = selected <= 0;
  $('down').disabled = selected >= story.slides.length - 1;
  const t = s?.target;
  $('targetText').textContent = t ? `${t.lat.toFixed(6)}° N, ${t.lon.toFixed(6)}° O, ${num(t.height, 2)} m` : 'keiner';
  $('aim').disabled = $('clearTarget').disabled = !t;
  view.showTarget(t || null);
}

let path = null;
function updatePath() {
  path = story.slides.length && !validateStory(story).length ? createCameraPath(story) : null;
  const range = $('time');
  range.max = path ? path.duration : 0;
  for (const id of ['play', 'playFrom', 'stop', 'time']) $(id).disabled = !path || busy;
  showTime(Math.min(Number(range.value), path?.duration ?? 0));
}
function showTime(t) {
  $('time').value = t;
  $('clock').textContent = `${num(t)} / ${num(path?.duration ?? 0)} s`;
}

function changed() {
  save();
  renderStrip();
  renderInspector();
  updatePath();
}

function select(i, fly) {
  stop();
  setPicking(false);
  selected = i;
  if (fly && current()) { view.setCamera(current().camera); syncFov(); }
  renderStrip();
  renderInspector();
}

const syncFov = () => { $('liveFov').value = view.getCamera().fovY; };

// --- Folien bearbeiten ---------------------------------------------------------
function captureThumbnail(slide) {
  try { thumbs[slide.id] = view.thumbnail(); } catch (e) { console.warn('Vorschaubild', e); }
}

$('add').addEventListener('click', () => {
  stop();
  selected = addSlide(story, view.getCamera(), selected);
  captureThumbnail(current());
  changed();
  $('slides').children[selected]?.scrollIntoView({ block: 'nearest' });
});
$('overwrite').addEventListener('click', () => {
  stop();
  current().camera = roundCamera(view.getCamera());
  captureThumbnail(current());
  changed();
  status('info', 'Folie überschrieben.', 2500);
});
$('goto').addEventListener('click', () => select(selected, true));
$('up').addEventListener('click', () => { stop(); selected = moveSlide(story, selected, selected - 1); changed(); });
$('down').addEventListener('click', () => { stop(); selected = moveSlide(story, selected, selected + 1); changed(); });
$('duplicate').addEventListener('click', () => {
  stop();
  const copy = structuredClone(current());
  copy.id = newId(story.slides);
  copy.title += ' (Kopie)';
  thumbs[copy.id] = thumbs[current().id];
  story.slides.splice(++selected, 0, copy);
  changed();
});
$('delete').addEventListener('click', () => {
  if (!confirm(`Folie „${current().title}“ löschen?`)) return;
  stop();
  selected = removeSlide(story, selected);
  changed();
});

for (const key of ['title', 'note']) {
  $(key).addEventListener('input', (e) => {
    current()[key] = e.target.value;
    save();
    renderStrip();
  });
}
for (const key of ['transitionSeconds', 'holdSeconds']) {
  $(key).addEventListener('change', (e) => {
    const v = e.target.valueAsNumber;
    stop();
    if (Number.isFinite(v)) current()[key] = Math.min(3600, Math.max(0, v));
    changed();
  });
}
for (const input of document.querySelectorAll('[data-cam]')) {
  input.addEventListener('change', () => {
    const key = input.dataset.cam;
    const next = { ...current().camera, [key]: input.valueAsNumber };
    const test = { ...emptyStory(), slides: [{ ...current(), camera: next }] };
    stop();
    if (validateStory(test).length) {
      status('info', `Ungültiger Wert für ${key}.`, 4000);
      return renderInspector();
    }
    current().camera = roundCamera(next);
    view.setCamera(current().camera);
    syncFov();
    captureThumbnail(current());
    changed();
  });
}

// --- Einblendungen -------------------------------------------------------------
const LAYER_NAMES = { parcels: 'Flurstücke', signs: 'Zeichen', trees: 'Bäume' };
function dataText(data) {
  const names = Object.entries(LAYER_NAMES).filter(([key]) => data?.[key]).map(([, name]) => name);
  return [...names, data?.info ? `Fenster ${data.info}` : ''].filter(Boolean).join(' · ');
}
// Auswahl unbekannter IDs (z. B. aus einer importierten Datei) sichtbar halten
function showInfoChoice(id) {
  const select = $('dataInfo');
  if (id && ![...select.options].some((o) => o.value === id)) select.append(new Option(id, id));
  select.value = id;
}
function setData(patch) {
  const s = current();
  stop();
  s.data = { parcels: false, signs: false, trees: false, info: null, ...s.data, ...patch };
  changed();
}
for (const box of document.querySelectorAll('[data-layer]')) {
  box.addEventListener('change', () => setData({ [box.dataset.layer]: box.checked }));
}
$('dataInfo').addEventListener('change', (e) => {
  const id = e.target.value || null;
  // die passende Ebene gleich mit einblenden
  const layer = !id ? null : id.startsWith('VZ-') ? 'signs' : id.startsWith('B-') ? 'trees' : 'parcels';
  setData({ info: id, ...(layer ? { [layer]: true } : {}) });
});
$('preview').addEventListener('click', () => { save(); window.open('../preview.html', 'wupp-preview'); });

async function loadInfoChoices() {
  const read = async (name) => (await fetch(`../data/${name}.json`, { cache: 'no-cache' })).json();
  const [signs, trees, parcels, scene] = await Promise.all(['signs', 'trees', 'parcels', 'scene'].map(read));
  const [ae, an] = scene.anchor_enu;
  const distance = (p) => Math.hypot((p.label || p.rings[0][0])[0] - ae, (p.label || p.rings[0][0])[1] - an);
  const withObjects = new Set([...signs.signs, ...trees.trees].map((o) => o.alkis_oid));
  const near = parcels.parcels.filter((p) => p.oid && (withObjects.has(p.oid) || distance(p) < 60))
    .sort((a, b) => distance(a) - distance(b));
  const group = (label, items) => {
    const g = el('optgroup', { label });
    g.append(...items.map(([value, text]) => new Option(text, value)));
    return g;
  };
  $('dataInfo').replaceChildren(new Option('keines', ''),
    group('Verkehrszeichen', signs.signs.map((s) => [s.id, `${s.id} ${s.type}`])),
    group('Bäume', trees.trees.map((t) => [t.id, `${t.id} ${t.art || ''}`])),
    group('Flurstücke (bis 60 m)', near.map((p) => [p.oid, `${p.gemarkung}-${p.flur}-${p.flurstueck} · ${p.oid}`])));
  renderInspector();
}
loadInfoChoices().catch((e) => status('data', `Auswahl der Fachdaten nicht ladbar: ${e.message}`));

// --- Zielpunkt -----------------------------------------------------------------
let picking = false;
function setPicking(on) {
  picking = on;
  document.body.classList.toggle('picking', on);
  $('pickTarget').classList.toggle('active', on);
  status('pick', on ? 'Zielpunkt im Bild anklicken (Esc bricht ab)' : '');
}
$('pickTarget').addEventListener('click', () => { stop(); setPicking(!picking); });
view.controls.onClick = (position) => {
  if (!picking || !current()) return;
  const hit = view.pickAt(position);
  setPicking(false);
  if (!hit) return status('info', 'Dort ist kein Punkt bestimmbar (Himmel).', 4000);
  current().target = roundPoint(hit.point);
  changed();
  if (hit.source !== 'mesh') status('info', `Kein Mesh getroffen: Punkt liegt auf der Hilfsebene in ${GROUND_HEIGHT} m Höhe.`, 6000);
};
$('clearTarget').addEventListener('click', () => { current().target = null; changed(); });
$('aim').addEventListener('click', () => {
  stop();
  const s = current();
  s.camera = roundCamera({ ...s.camera, ...lookAtAngles(s.camera, s.target), roll: 0 });
  view.setCamera(s.camera);
  captureThumbnail(s);
  changed();
});

// --- Wiedergabe ------------------------------------------------------------------
let playing = null; // { start, offset }
let busy = false;

function showAt(t) {
  const c = path.sample(t);
  view.setCamera(c);
  view.showTarget(null);
  showTime(c.time);
  if (selected !== c.slideIndex) {
    selected = c.slideIndex;
    renderStrip();
    renderInspector();
    view.showTarget(null);
  }
}
function setPlayingUi(on) {
  view.controls.enabled = !on;
  view.markers.show = !on;
  if (view.state.footprint) view.state.footprint.show = !on && $('showFootprint').checked;
  $('play').textContent = on ? '❚❚ Pause' : '▶ Abspielen';
}
function play(from) {
  if (!path || busy) return;
  setPicking(false);
  playing = { start: performance.now(), offset: from >= path.duration ? 0 : from };
  setPlayingUi(true);
  showAt(playing.offset);
}
function stop() {
  if (!playing) return;
  playing = null;
  setPlayingUi(false);
  syncFov();
  renderInspector();
}
view.scene.preUpdate.addEventListener(() => {
  if (!playing) return;
  const t = playing.offset + (performance.now() - playing.start) / 1000;
  showAt(t);
  if (t >= path.duration) stop();
});
$('play').addEventListener('click', () => (playing ? stop() : play(Number($('time').value))));
$('playFrom').addEventListener('click', () => { stop(); if (path && selected >= 0) play(path.times[selected].arrive); });
$('stop').addEventListener('click', () => { stop(); if (path) { showAt(0); view.showTarget(current()?.target || null); } });
$('time').addEventListener('input', (e) => {
  const t = Number(e.target.value);
  stop();
  if (path) showAt(t);
});

// --- Ansicht -----------------------------------------------------------------
$('liveFov').addEventListener('input', (e) => { stop(); view.setCamera({ ...view.getCamera(), fovY: Number(e.target.value) }); });
let lastLive = 0;
view.scene.postRender.addEventListener(() => {
  if (performance.now() - lastLive < 150) return;
  lastLive = performance.now();
  const c = view.getCamera();
  $('live').textContent = `${c.lat.toFixed(6)}° N, ${c.lon.toFixed(6)}° O, ${num(c.height)} m\n`
    + `Heading ${num(c.heading)}° · Pitch ${num(c.pitch)}° · Roll ${num(c.roll)}° · FOV ${num(c.fovY, 0)}°`;
});

$('showMesh').addEventListener('change', (e) => { if (view.state.mesh) view.state.mesh.show = e.target.checked; });
$('cutMesh').addEventListener('change', (e) => { view.state.cut = e.target.checked; });
$('showFootprint').addEventListener('change', (e) => { if (view.state.footprint) view.state.footprint.show = e.target.checked; });
$('showSplat').addEventListener('change', (e) => {
  if (view.state.splat) view.state.splat.show = e.target.checked;
  else if (e.target.checked) startSplat();
});

async function startSplat() {
  try {
    await view.loadSplat();
    view.state.splat.show = $('showSplat').checked;
  } catch (e) {
    console.error(e);
    $('showSplat').checked = false;
    status('splat', `Splat nicht darstellbar: ${e.message}\nDie Grundfläche (orange) zeigt seine Lage.`);
  }
}

// --- Vorschaubilder ------------------------------------------------------------
$('thumbs').addEventListener('click', async () => {
  stop();
  setPicking(false);
  busy = true;
  const before = view.getCamera();
  const blocked = [...document.querySelectorAll('header button, #strip button, #inspector fieldset, #playbar button, #time')];
  const was = blocked.map((n) => n.disabled);
  blocked.forEach((n) => { n.disabled = true; });
  $('slides').inert = true;
  view.controls.enabled = false;
  let incomplete = 0;
  try {
    for (const [i, s] of story.slides.entries()) {
      status('thumbs', `Vorschaubild ${i + 1} von ${story.slides.length} …`);
      view.setCamera(s.camera);
      if (!(await view.settled())) incomplete++;
      captureThumbnail(s);
    }
  } finally {
    busy = false;
    blocked.forEach((n, i) => { n.disabled = was[i]; });
    $('slides').inert = false;
    view.controls.enabled = true;
    view.setCamera(before);
    status('thumbs', incomplete ? `${incomplete} Bild(er) evtl. unscharf: Kacheln nicht rechtzeitig geladen.` : '', incomplete ? 6000 : 0);
    changed();
  }
});

// --- Import / Export -----------------------------------------------------------
const exportText = () => JSON.stringify(story, null, 2) + '\n';

$('export').addEventListener('click', () => {
  if (!story.slides.length) return status('info', 'Es gibt noch keine Folien.', 3000);
  const url = URL.createObjectURL(new Blob([exportText()], { type: 'application/json' }));
  const stamp = new Date().toISOString().slice(0, 16).replace(/[-:]/g, '').replace('T', '-');
  el('a', { href: url, download: `story-${stamp}.json` }).click();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
});
$('copy').addEventListener('click', async () => {
  try {
    await navigator.clipboard.writeText(exportText());
    status('info', 'JSON in die Zwischenablage kopiert.', 3000);
  } catch {
    status('info', 'Kopieren nicht erlaubt: bitte „Export JSON“ benutzen.', 5000);
  }
});
async function importFile(file) {
  if (!file || busy) return;
  try {
    const next = parseStory(await file.text());
    if (story.slides.length && !confirm(`${story.slides.length} vorhandene Folie(n) durch die importierte Story ersetzen?`)) return;
    stop();
    story = next;
    thumbs = {};
    selected = story.slides.length ? 0 : -1;
    if (current()) view.setCamera(current().camera);
    syncFov();
    $('time').value = 0;
    changed();
    status('info', `${story.slides.length} Folien importiert. Bilder über „Vorschaubilder neu erzeugen“.`, 6000);
  } catch (e) {
    status('info', `Import fehlgeschlagen:\n${e.message}`, 10000);
  }
}
$('import').addEventListener('click', () => $('file').click());
$('file').addEventListener('change', (e) => { importFile(e.target.files[0]); e.target.value = ''; });
addEventListener('dragover', (e) => { if (e.dataTransfer.types.includes('Files')) e.preventDefault(); });
addEventListener('drop', (e) => { if (e.dataTransfer.files.length) { e.preventDefault(); importFile(e.dataTransfer.files[0]); } });

addEventListener('keydown', (e) => {
  if (e.key === 'Escape') { setPicking(false); stop(); return; }
  if (e.metaKey || e.ctrlKey || e.altKey || busy || /^(INPUT|TEXTAREA|SELECT|BUTTON)$/.test(document.activeElement?.tagName || '')) return;
  if (e.code === 'KeyN' && !$('add').disabled) $('add').click();
});

// --- Start -------------------------------------------------------------------
layout();
syncFov();
changed();
view.load().then(() => {
  $('add').disabled = false;
  status('mesh', '');
  view.state.mesh.show = $('showMesh').checked;
  view.state.footprint.show = $('showFootprint').checked;
  const wanted = new URLSearchParams(location.search).get('splat') !== '0' && $('showSplat').checked;
  if (wanted) startSplat(); else $('showSplat').checked = false;
}).catch((e) => {
  console.error(e);
  // Folien lassen sich auch ohne Mesh anlegen.
  $('add').disabled = false;
  status('mesh', `Szene konnte nicht geladen werden: ${e.message}`);
});

// Für Tests und zur Fehlersuche in der Konsole
window.storyEditor = { view, get story() { return story; }, get path() { return path; } };
