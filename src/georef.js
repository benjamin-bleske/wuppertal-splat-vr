// Interaktive Georeferenzierung: Gizmo, Feinjustage, Punktpaare, Schnittansicht.
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { TransformControls } from 'three/addons/controls/TransformControls.js';
import { createWorld, parseGeoref, Q_ENU_TO_WORLD } from './common.js';
import { fitHorizontal, fitFull } from './fit.js';

const $ = (id) => document.getElementById(id);
const V = THREE.Vector3;
const COLORS = [0xff3b30, 0x34c759, 0x0a84ff, 0xffd60a, 0xbf5af2, 0xff9f0a, 0x64d2ff, 0xff375f];

async function main() {
  const renderer = new THREE.WebGLRenderer({ antialias: false });
  renderer.setPixelRatio(Math.min(devicePixelRatio, 1.5));
  document.body.prepend(renderer.domElement);
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x000000);
  const camera = new THREE.PerspectiveCamera(50, 1, 0.2, 8000);

  const world = await createWorld({
    renderer, scene,
    lod: false, // volle Auflösung und direkter Zugriff auf alle Splats zum Anklicken
    onProgress: (f) => { $('status').textContent = `Splat lädt … ${Math.round(f * 100)} %`; },
    onMeshProgress: (m) => { $('mesherror').textContent = m.done < m.total ? `Stadtmodell ${m.done}/${m.total}` : m.failed ? `${m.failed} Mesh-Kacheln fehlen` : ''; },
  });
  world.uniforms.uCutOn.value = false;
  world.splat.initialized.then(() => { $('status').textContent = ''; window.app.ready = true; });
  const { georef } = world;
  const auto = await (await fetch('data/georef.auto.json', { cache: 'no-cache' })).json();
  let method = world.georefJson.method;

  function resize() {
    renderer.setSize(innerWidth, innerHeight);
    camera.aspect = innerWidth / innerHeight;
    camera.updateProjectionMatrix();
  }
  addEventListener('resize', resize);
  resize();

  const controls = new OrbitControls(camera, renderer.domElement);
  const centerLocal = new V().fromArray(world.cfg.splat_center);
  const center = () => world.splatToWorld(...world.cfg.splat_center);

  // --- Ansichten -------------------------------------------------------------
  let topView = false;
  function setTop(on) {
    topView = on;
    const c = center();
    controls.target.copy(c);
    camera.fov = on ? 12 : 50;
    controls.enableRotate = !on;
    controls.mouseButtons.LEFT = on ? THREE.MOUSE.PAN : THREE.MOUSE.ROTATE;
    if (on) camera.position.set(c.x, c.y + 420, c.z + 0.01);
    else camera.position.copy(c).add(new V(30, 40, 45));
    camera.near = 0.2;
    camera.updateProjectionMatrix();
    controls.update();
    $('viewTop').setAttribute('aria-pressed', on);
    $('view3d').setAttribute('aria-pressed', !on);
    $('section').disabled = !on;
  }
  $('viewTop').onclick = () => setTop(true);
  $('view3d').onclick = () => setTop(false);

  // In der Draufsicht schneidet die vordere Clipping-Ebene alles oberhalb der gewählten Höhe weg.
  function applySection() {
    const h = +$('section').value;
    const off = !topView || h >= +$('section').max;
    $('sectionOut').textContent = off ? 'aus' : `${h.toFixed(1)} m`;
    const near = off ? 0.2 : Math.max(0.2, camera.position.y - (controls.target.y + h));
    if (Math.abs(near - camera.near) > 1e-3) { camera.near = near; camera.updateProjectionMatrix(); }
  }

  // --- Sichtbarkeit -----------------------------------------------------------
  const show = () => {
    const picking = pick.step;
    world.splat.visible = picking ? picking === 'splat' : $('showSplat').checked;
    world.mesh.visible = picking ? picking === 'mesh' : $('showMesh').checked;
  };
  $('showSplat').onchange = show;
  $('showMesh').onchange = show;
  $('wire').onchange = (e) => world.setMeshStyle({ wireframe: e.target.checked });
  $('cut').onchange = (e) => { world.uniforms.uCutOn.value = e.target.checked; };
  let blinkTimer = 0;
  $('blink').onchange = (e) => {
    clearInterval(blinkTimer);
    if (e.target.checked) blinkTimer = setInterval(() => { $('showSplat').checked = !$('showSplat').checked; show(); }, 600);
    else { $('showSplat').checked = true; show(); }
  };

  // --- Zustand, Undo ----------------------------------------------------------
  const history = [];
  const snapshot = () => ({ scale: georef.scale, q: georef.q.clone(), t: georef.t.clone() });
  const pushUndo = () => { history.push(snapshot()); if (history.length > 100) history.shift(); };
  function restore(s) { georef.scale = s.scale; georef.q.copy(s.q); georef.t.copy(s.t); changed(); }
  function changed(newMethod) {
    if (newMethod) method = newMethod;
    world.applyGeoref();
    syncPivot();
    refreshPairs();
    refreshReadout();
  }

  // --- Gizmo ------------------------------------------------------------------
  const pivot = new THREE.Object3D();
  scene.add(pivot);
  const gizmo = new TransformControls(camera, renderer.domElement);
  scene.add(gizmo.getHelper());
  function syncPivot() {
    pivot.position.copy(center());
    pivot.quaternion.copy(world.splat.quaternion);
    pivot.scale.setScalar(georef.scale);
  }
  let lastScale = 1;
  gizmo.addEventListener('dragging-changed', (e) => {
    controls.enabled = !e.value;
    if (e.value) { pushUndo(); lastScale = georef.scale; } else changed();
  });
  gizmo.addEventListener('objectChange', () => {
    // nur gleichmäßig skalieren: die Achse, die sich am stärksten ändert, gilt
    const s = pivot.scale.toArray().reduce((a, b) => (Math.abs(b - lastScale) > Math.abs(a - lastScale) ? b : a), lastScale);
    georef.scale = Math.max(0.05, Math.abs(s));
    pivot.scale.setScalar(georef.scale);
    georef.q.copy(Q_ENU_TO_WORLD).invert().multiply(pivot.quaternion).normalize();
    const originWorld = pivot.position.clone().sub(centerLocal.clone().multiplyScalar(georef.scale).applyQuaternion(pivot.quaternion));
    georef.t.copy(world.worldToEnu(originWorld));
    method = 'manuell (Gizmo)';
    world.applyGeoref();
    refreshReadout();
  });
  function setTool(mode) {
    if (mode === 'off') gizmo.detach();
    else { gizmo.setMode(mode); gizmo.attach(pivot); gizmo.setSpace(mode === 'scale' ? 'local' : 'world'); }
    document.querySelectorAll('[data-tool]').forEach((b) => b.setAttribute('aria-pressed', b.dataset.tool === mode));
  }
  document.querySelectorAll('[data-tool]').forEach((b) => { b.onclick = () => setTool(b.dataset.tool); });

  // --- Feinjustage ------------------------------------------------------------
  const AXES = { e: new V(1, 0, 0), n: new V(0, 1, 0), u: new V(0, 0, 1) };
  // Drehen und Skalieren um die Kreuzungsmitte
  function aroundCenter(fn) {
    const offset = () => centerLocal.clone().multiplyScalar(georef.scale).applyQuaternion(georef.q);
    const c = offset().add(georef.t);
    fn();
    georef.t.copy(c).sub(offset());
  }
  function nudge(what, sign) {
    pushUndo();
    const [dm, ddeg, dpct] = $('step').value.split(',').map(Number);
    if (what in AXES) georef.t.addScaledVector(AXES[what], sign * dm);
    else if (what === 'scale') aroundCenter(() => { georef.scale *= 1 + (sign * dpct) / 100; });
    else {
      // yaw um die Hochachse, pitch/roll um Ost/Nord
      const axis = { yaw: AXES.u, pitch: AXES.e, roll: AXES.n }[what];
      aroundCenter(() => { georef.q.premultiply(new THREE.Quaternion().setFromAxisAngle(axis, THREE.MathUtils.degToRad(sign * ddeg))); });
    }
    changed('manuell (Feinjustage)');
  }
  document.querySelectorAll('[data-nudge]').forEach((b) => {
    const [what, sign] = b.dataset.nudge.split(',');
    b.onclick = () => nudge(what, +sign);
  });

  // --- Punktpaare -------------------------------------------------------------
  const pairs = [];
  const pick = { step: null, local: null };
  const markers = new THREE.Group();
  scene.add(markers);
  const ballGeo = new THREE.SphereGeometry(1, 16, 12);
  function addMarker(pos, color, wire) {
    const m = new THREE.Mesh(ballGeo, new THREE.MeshBasicMaterial({ color, wireframe: wire, depthTest: false, transparent: true }));
    m.position.copy(pos); m.renderOrder = 10;
    markers.add(m);
  }
  const predicted = (local) => local.clone().multiplyScalar(georef.scale).applyQuaternion(georef.q).add(georef.t);

  function refreshPairs() {
    markers.clear();
    const list = $('pairs');
    list.replaceChildren();
    let sum = 0;
    pairs.forEach((p, i) => {
      const color = COLORS[i % COLORS.length];
      const diff = predicted(p.local).sub(p.enu);
      sum += diff.lengthSq();
      addMarker(world.enuToWorld(predicted(p.local)), color, true);
      addMarker(world.enuToWorld(p.enu), color, false);
      const li = document.createElement('li');
      li.innerHTML = `<span style="color:#${color.toString(16).padStart(6, '0')}">●</span><span>Paar ${i + 1}: <b>${diff.length().toFixed(2)} m</b><br><small>horizontal ${Math.hypot(diff.x, diff.y).toFixed(2)} m, Höhe ${diff.z.toFixed(2)} m</small></span>`;
      const del = document.createElement('button');
      del.textContent = '×'; del.title = 'Paar löschen';
      del.onclick = () => { pairs.splice(i, 1); refreshPairs(); };
      li.append(del);
      list.append(li);
    });
    if (pick.local) addMarker(world.enuToWorld(predicted(pick.local)), COLORS[pairs.length % COLORS.length], true);
    $('rms').textContent = pairs.length ? `RMS-Fehler: ${Math.sqrt(sum / pairs.length).toFixed(3)} m` : '';
    $('solve4').disabled = pairs.length < 2;
    $('solve7').disabled = pairs.length < 3;
  }

  function setPick(step) {
    pick.step = step;
    if (!step) pick.local = null;
    $('hint').textContent = step === 'splat' ? '1/2: Markanten Punkt im SPLAT anklicken (Bordsteinecke, Gullydeckel, Hausecke). Esc bricht ab.'
      : step === 'mesh' ? '2/2: Denselben Punkt im MESH anklicken.' : '';
    $('hint').hidden = !step;
    $('addPair').textContent = step ? 'Abbrechen' : '+ Punktpaar setzen';
    if (step) setTool('off');
    show();
    refreshPairs();
  }
  $('addPair').onclick = () => setPick(pick.step ? null : 'splat');

  const ray = new THREE.Raycaster();
  // Splats anklicken: vorderster deckender Splat-Mittelpunkt innerhalb weniger Pixel um den Mauszeiger
  let centers = null;
  function pickSplat() {
    if (!centers) {
      const list = [];
      world.splat.forEachSplat((i, c, scales, quat, opacity) => { if (opacity > 0.5) list.push(c.x, c.y, c.z); });
      centers = new Float32Array(list);
    }
    const inverse = world.splat.matrixWorld.clone().invert();
    const { origin: o, direction: d } = ray.ray.clone().applyMatrix4(inverse);
    const pixel = (2 * Math.tan(THREE.MathUtils.degToRad(camera.fov / 2))) / innerHeight;
    const maxSq = (6 * pixel) ** 2, near = ray.near / georef.scale;
    const hits = [];
    let front = Infinity;
    for (let i = 0; i < centers.length; i += 3) {
      const x = centers[i] - o.x, y = centers[i + 1] - o.y, z = centers[i + 2] - o.z;
      const along = x * d.x + y * d.y + z * d.z;
      if (along <= near || along > front + 0.4) continue;
      const offSq = (x * x + y * y + z * z - along * along) / (along * along);
      if (offSq > maxSq) continue;
      front = Math.min(front, along);
      hits.push({ i, along, offSq });
    }
    const best = hits.filter((h) => h.along <= front + 0.4).sort((a, b) => a.offSq - b.offSq)[0];
    return best ? new V().fromArray(centers, best.i) : null;
  }
  let downAt = null;
  renderer.domElement.addEventListener('pointerdown', (e) => { downAt = [e.clientX, e.clientY]; });
  renderer.domElement.addEventListener('pointerup', (e) => {
    if (!pick.step || e.button !== 0 || !downAt || Math.hypot(e.clientX - downAt[0], e.clientY - downAt[1]) > 4) return;
    ray.setFromCamera(new THREE.Vector2((e.clientX / innerWidth) * 2 - 1, -(e.clientY / innerHeight) * 2 + 1), camera);
    ray.near = topView ? camera.near : 0;
    if (pick.step === 'splat') {
      const local = pickSplat();
      if (!local) { $('hint').textContent = 'Dort liegt kein Splat. Bitte erneut auf einen sichtbaren Punkt klicken.'; return; }
      pick.local = local;
      setPick('mesh');
    } else {
      const hit = ray.intersectObject(world.mesh, true).find((h) => h.distance >= ray.near);
      if (!hit) { $('hint').textContent = 'Dort ist noch kein Mesh geladen. Bitte erneut klicken.'; return; }
      pairs.push({ local: pick.local, enu: world.worldToEnu(hit.point) });
      setPick(null);
    }
  });

  function solve(full) {
    const result = (full ? fitFull : fitHorizontal)(pairs, georef);
    if (!result) { alert('Die Punkte liegen zu dicht beieinander oder auf einer Linie. Setze weiter auseinanderliegende Paare.'); return; }
    pushUndo();
    georef.scale = result.scale; georef.q.copy(result.q); georef.t.copy(result.t);
    changed(`manuell: ${pairs.length} Punktpaare (${full ? '7' : '5'} Parameter)`);
  }
  $('solve4').onclick = () => solve(false);
  $('solve7').onclick = () => solve(true);

  // --- Anzeige und Speichern ----------------------------------------------------
  function refreshReadout() {
    const j = world.georefToJson(method);
    const x = new V(1, 0, 0).applyQuaternion(georef.q), y = new V(0, -1, 0).applyQuaternion(georef.q);
    const heading = (THREE.MathUtils.radToDeg(Math.atan2(x.y, x.x)) + 360) % 360;
    const tilt = THREE.MathUtils.radToDeg(Math.acos(THREE.MathUtils.clamp(y.z, -1, 1)));
    const a = parseGeoref(auto);
    const shift = center().distanceTo(world.enuToWorld(centerLocal.clone().multiplyScalar(a.scale).applyQuaternion(a.q).add(a.t)));
    $('readout').textContent = [
      `Maßstab     ${georef.scale.toFixed(4)} m je Einheit`,
      `Drehung     ${heading.toFixed(2)}°`,
      `Neigung     ${tilt.toFixed(2)}°`,
      `Ursprung    ${j.splat_origin.lat.toFixed(7)}, ${j.splat_origin.lon.toFixed(7)}`,
      `UTM32       ${j.splat_origin.utm32_e.toFixed(2)}  ${j.splat_origin.utm32_n.toFixed(2)}`,
      `Höhe (ell.) ${j.splat_origin.height_ellipsoid_m.toFixed(2)} m`,
      `Abstand zur Automatik ${shift.toFixed(2)} m`,
    ].join('\n');
  }
  $('undo').onclick = () => { const s = history.pop(); if (s) restore(s); };
  $('reset').onclick = () => { pushUndo(); method = auto.method; restore(parseGeoref(auto)); };

  function download(text) {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([text], { type: 'application/json' }));
    a.download = 'georef.json';
    a.click();
    URL.revokeObjectURL(a.href);
  }
  $('save').onclick = async () => {
    const text = JSON.stringify(world.georefToJson(method), null, 1);
    try { localStorage.setItem('georef', text); } catch { /* Speicher nicht verfügbar */ }
    let saved = false;
    try { saved = (await fetch('save-georef', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: text })).ok; } catch { /* kein lokaler Server */ }
    if (saved) $('saved').textContent = 'Gespeichert in docs/data/georef.json. Der Viewer nutzt jetzt diese Werte.';
    else { download(text); $('saved').textContent = 'Als Datei heruntergeladen. Nach docs/data/georef.json kopieren.'; }
  };

  addEventListener('keydown', (e) => {
    if (e.target.matches?.('select, input[type=range]') || e.metaKey || e.ctrlKey) return;
    const map = {
      ArrowRight: ['e', 1], ArrowLeft: ['e', -1], ArrowUp: ['n', 1], ArrowDown: ['n', -1], PageUp: ['u', 1], PageDown: ['u', -1],
      KeyR: ['u', 1], KeyF: ['u', -1], KeyQ: ['yaw', 1], KeyE: ['yaw', -1], KeyX: ['scale', 1], KeyY: ['scale', -1], KeyZ: ['scale', -1],
    };
    if (map[e.code]) { e.preventDefault(); nudge(...map[e.code]); }
    else if (e.code === 'KeyB') { $('showSplat').checked = !$('showSplat').checked; show(); }
    else if (e.code === 'KeyU') $('undo').click();
    else if (e.code === 'Escape') { if (pick.step) setPick(null); else setTool('off'); }
  });

  window.app = { world, camera, controls, pairs };
  setTop(true);
  changed();

  renderer.setAnimationLoop(() => {
    controls.update();
    applySection();
    // Marker unabhängig vom Zoom gleich groß halten
    const k = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)) * 0.011;
    for (const m of markers.children) m.scale.setScalar(camera.position.distanceTo(m.position) * k * (m.material.wireframe ? 1.5 : 0.8));
    world.update();
    renderer.render(scene, camera);
  });
}

main().catch((e) => { console.error(e); $('status').textContent = 'Fehler: ' + e.message; });
