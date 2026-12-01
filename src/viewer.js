import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { createWorld } from './common.js';
import { setupVR } from './vr.js';
import { createParcels } from './parcels.js';
import { createSigns } from './signs.js';
import { createTrees } from './trees.js';
import { createInfoPanel } from './info.js';
import { createLoader } from './loader.js';

const $ = (id) => document.getElementById(id);
const params = new URLSearchParams(location.search);
const MOBILE = /OculusBrowser|Quest|Android|iPhone|iPad/.test(navigator.userAgent);
const BACKGROUND = 0x000000;

async function main() {
  const renderer = new THREE.WebGLRenderer({ antialias: false });
  renderer.setPixelRatio(Math.min(devicePixelRatio, 1.5));
  renderer.setSize(innerWidth, innerHeight);
  document.body.prepend(renderer.domElement);

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(BACKGROUND);
  // Stadtmodell läuft am Horizont weich ins Schwarze aus
  scene.fog = new THREE.Fog(BACKGROUND, 220, 650);
  const camera = new THREE.PerspectiveCamera(60, innerWidth / innerHeight, 0.15, 2000);
  const rig = new THREE.Group();
  rig.add(camera);
  scene.add(rig);

  const loading = createLoader($('loading'));
  const world = await createWorld({
    renderer, scene,
    // Detailstufen: mit allen 1,56 Mio. Splats ruckelt das Drehen (neu Sortieren dauert zu lange)
    lod: !params.has('full'),
    textureScale: MOBILE ? 0.5 : 1,
    useLocalGeoref: params.get('georef') === 'local',
    onProgress: (f) => loading.splatProgress(f),
    onMeshProgress: (m) => loading.mesh(m),
  });
  world.meshReady.catch((e) => loading.meshFailed(e));
  // Detailstufen (Quest): gleiche Auflösung rundum, damit beim Drehen nichts umspringt
  world.spark.coneFoveate = 1;
  world.spark.behindFoveate = 1;
  const desktopSplats = +params.get('splats') || (MOBILE ? 600000 : 1000000);
  world.spark.lodSplatCount = desktopSplats;
  window.app = { world, camera, renderer };

  const parcels = await createParcels(world).catch((e) => { console.warn(e); return null; });
  const signs = await createSigns(world);
  const trees = await createTrees(world);
  Object.assign(window.app, { parcels, signs, trees });

  world.splat.initialized.then(
    () => { loading.splatDone(); window.app.ready = true; },
    (e) => {
      loading.splatFailed(e);
      $('cut').checked = false; // sonst bliebe ein Loch im Mesh
      layers.set(mode);
    },
  );

  // Ebenen: gilt für Desktop-Knöpfe und VR-Taste B
  const modes = [['Splat im Mesh', true, true], ['nur Mesh', false, true], ['nur Splat', true, false]];
  let mode = 0;
  let splatReady = false;
  const layers = {
    set(i) {
      mode = i;
      const [, s, m] = modes[i];
      world.splat.visible = s;
      world.mesh.visible = m;
      // erst ausschneiden, wenn der Splat da ist, sonst klafft beim Laden ein Loch
      world.uniforms.uCutOn.value = s && $('cut').checked && splatReady;
      document.querySelectorAll('[data-mode]').forEach((b) => b.setAttribute('aria-pressed', +b.dataset.mode === i));
    },
    cycle() { this.set((mode + 1) % modes.length); },
    label: () => modes[mode][0],
  };
  document.querySelectorAll('[data-mode]').forEach((b) => b.addEventListener('click', () => layers.set(+b.dataset.mode)));
  $('cut').addEventListener('change', () => layers.set(mode));
  layers.set(0);
  world.splat.initialized.then(() => { splatReady = true; layers.set(mode); }, () => {});

  // Hintergrund (Umgebung), Flurstücke, Verkehrszeichen: gemeinsam für Desktop und VR
  const RANGE = +$('surround').max;
  let lastRadius = RANGE;
  const features = {
    setSurroundings(meters) {
      world.surroundings.meters = meters >= RANGE ? Infinity : meters;
      $('surround').value = Math.min(meters, RANGE);
      $('surroundOut').textContent = meters >= RANGE ? 'alles' : meters <= 0 ? 'ausgeblendet' : `${Math.round(meters)} m`;
      $('hideBackground').setAttribute('aria-pressed', meters <= 0);
    },
    toggleBackground() {
      const current = +$('surround').value;
      if (current > 0) { lastRadius = current; this.setSurroundings(0); }
      else this.setSurroundings(lastRadius);
    },
    cycleSurroundings() {
      const current = +$('surround').value;
      this.setSurroundings(current > 100 ? 90 : current > 50 ? 45 : current > 0 ? 0 : RANGE);
    },
    surroundingsLabel: () => $('surroundOut').textContent,
    setParcels(on) {
      if (!parcels) return;
      parcels.visible = on;
      $('parcels').checked = on;
    },
    toggleParcels() { this.setParcels(!parcels?.visible); },
    parcelAt: (worldPoint) => parcels?.at(world.worldToEnu(world.root.worldToLocal(worldPoint.clone()))) || null,
    parcelsOn: () => !!parcels?.visible,
    toggleSigns() {
      if (!signs) return;
      signs.group.visible = !signs.group.visible;
      $('signs').checked = signs.group.visible;
    },
    setTrees(on) {
      if (!trees) return;
      trees.boxes.visible = on;
      for (const year of ['2021', '2025']) {
        if (trees.outlines[year]) trees.outlines[year].visible = on && $('crown' + year).checked;
      }
      $('trees').checked = on;
    },
    // VR-Taste: nichts -> Verkehrszeichen -> Verkehrszeichen und Bäume -> Bäume
    cycleObjects() {
      const s = !!signs?.group.visible, t = !!trees?.boxes.visible;
      const [wantSigns, wantTrees] = !s && !t ? [true, false] : s && !t ? [true, true] : s ? [false, true] : [false, false];
      if (s !== wantSigns) this.toggleSigns();
      this.setTrees(wantTrees);
    },
  };
  $('surround').addEventListener('input', (e) => features.setSurroundings(+e.target.value));
  $('hideBackground').addEventListener('click', () => features.toggleBackground());
  $('parcels').disabled = !parcels;
  $('parcels').addEventListener('change', (e) => features.setParcels(e.target.checked));
  $('barrier').addEventListener('input', (e) => {
    if (parcels) parcels.height = +e.target.value;
    $('barrierOut').textContent = `${(+e.target.value).toFixed(1)} m`;
  });
  $('signsRow').hidden = !signs;
  $('signs').addEventListener('change', (e) => { signs.group.visible = e.target.checked; });
  $('treesRow').hidden = !trees;
  $('trees').addEventListener('change', (e) => features.setTrees(e.target.checked));
  for (const year of ['2021', '2025']) $('crown' + year).addEventListener('change', () => features.setTrees($('trees').checked));
  features.setSurroundings(params.has('umgebung') ? +params.get('umgebung') : RANGE);
  if (params.has('flurstuecke')) features.setParcels(true);
  if (params.has('schilder')) features.toggleSigns();
  if (params.has('baeume')) features.setTrees(true);
  window.app.features = features;

  const controls = new OrbitControls(camera, renderer.domElement);
  controls.enableDamping = true;
  controls.maxDistance = 1500;
  controls.screenSpacePanning = false;
  window.app.controls = controls;

  const views = {
    overview: () => [world.splatToWorld(32, -38, 36), world.splatToWorld(-5, 0, 6)],
    top: () => { const c = world.splatToWorld(-6, 0, 6); return [c.clone().add(new THREE.Vector3(0, 110, 0.1)), c]; },
    street: () => [world.splatToWorld(9, -1.0, 5), world.splatToWorld(-6, -1.4, 5)],
  };
  function setView(name) {
    const [p, t] = views[name]();
    camera.position.copy(p);
    controls.target.copy(t);
    controls.update();
  }
  document.querySelectorAll('[data-view]').forEach((b) => b.addEventListener('click', () => setView(b.dataset.view)));
  setView(params.get('view') in views ? params.get('view') : 'overview');

  // Laufen mit WASD / Pfeiltasten
  const keys = new Set();
  addEventListener('keydown', (e) => {
    if (e.metaKey || e.ctrlKey) return;
    if (e.code === 'KeyH' && !e.repeat) features.toggleBackground();
    if (e.code === 'KeyG' && !e.repeat) features.toggleParcels();
    if (e.target.matches?.('input[type=range]')) return;
    keys.add(e.code);
  });
  addEventListener('keyup', (e) => keys.delete(e.code));
  addEventListener('blur', () => keys.clear());
  function walk(dt) {
    const f = (a, b) => (keys.has(a) || keys.has(b) ? 1 : 0);
    const fwd = f('KeyW', 'ArrowUp') - f('KeyS', 'ArrowDown');
    const str = f('KeyD', 'ArrowRight') - f('KeyA', 'ArrowLeft');
    const up = f('KeyE', 'PageUp') - f('KeyQ', 'PageDown');
    if (!fwd && !str && !up) return;
    const d = camera.getWorldDirection(new THREE.Vector3()); d.y = 0; d.normalize();
    const move = d.clone().multiplyScalar(fwd).addScaledVector(new THREE.Vector3(-d.z, 0, d.x), str);
    move.y = up;
    move.multiplyScalar(dt * (f('ShiftLeft', 'ShiftRight') ? 30 : 7));
    camera.position.add(move);
    controls.target.add(move);
  }

  // Klick zeigt Koordinaten
  const info = createInfoPanel();
  const ray = new THREE.Raycaster();
  let downAt = null;
  renderer.domElement.addEventListener('pointerdown', (e) => { downAt = [e.clientX, e.clientY]; });
  renderer.domElement.addEventListener('pointerup', (e) => {
    if (!downAt || Math.hypot(e.clientX - downAt[0], e.clientY - downAt[1]) > 4) return;
    ray.setFromCamera(new THREE.Vector2((e.clientX / innerWidth) * 2 - 1, -(e.clientY / innerHeight) * 2 + 1), camera);
    const sign = signs?.pick(ray);
    if (sign) { info.sign(sign); return; }
    const tree = trees?.pick(ray);
    if (tree) { info.tree(tree); return; }
    // Splat ohne Kinder prüfen: dort hängen die (evtl. ausgeblendeten) Schilder
    const hits = [];
    if (world.splat.visible) hits.push(...ray.intersectObject(world.splat, false));
    if (world.mesh.visible) hits.push(...ray.intersectObject(world.mesh, true));
    const hit = hits.sort((x, y) => x.distance - y.distance)[0];
    if (!hit) return;
    const g = world.enuToGeo(world.worldToEnu(hit.point));
    const parcel = parcels?.visible ? features.parcelAt(hit.point) : null;
    if (parcel) info.parcel(parcel);
    $('coords').textContent = `${g.lat.toFixed(6)}° N  ${g.lon.toFixed(6)}° E\nUTM32  ${g.utmE.toFixed(1)}  ${g.utmN.toFixed(1)}\nHöhe (Ellipsoid)  ${g.h.toFixed(1)} m`;
  });

  const vr = setupVR({
    renderer, scene, camera, rig, world, layers, features,
    smoothTurn: params.get('turn') === 'smooth',
    framebufferScale: +params.get('scale') || 0.75,
    onStart: () => {
      controls.enabled = false;
      scene.fog.near = 180; scene.fog.far = 520;
      camera.far = 700;
      // Brille: weniger Rechenlast je Bild, damit Kopfdrehungen flüssig bleiben
      world.spark.maxStdDev = Math.sqrt(5);
      world.spark.maxPixelRadius = 256;
      world.spark.lodSplatCount = +params.get('splats') || 400000;
      setSh(params.has('sh') ? +params.get('sh') : 1);
    },
    onEnd: () => {
      controls.enabled = true;
      scene.fog.near = 220; scene.fog.far = 650;
      camera.far = 2000;
      world.spark.maxStdDev = Math.sqrt(8);
      world.spark.maxPixelRadius = 512;
      world.spark.lodSplatCount = desktopSplats;
      setSh(3);
      rig.position.set(0, 0, 0); rig.rotation.set(0, 0, 0);
      camera.fov = 60; camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix();
      renderer.setSize(innerWidth, innerHeight);
      setView('overview');
    },
  });
  function setSh(degree) {
    world.splat.maxSh = degree;
    world.splat.updateGenerator();
  }
  window.app.vr = vr;

  addEventListener('resize', () => {
    if (renderer.xr.isPresenting) return;
    camera.aspect = innerWidth / innerHeight;
    camera.updateProjectionMatrix();
    renderer.setSize(innerWidth, innerHeight);
  });

  const timer = new THREE.Clock();
  renderer.setAnimationLoop(() => {
    const dt = Math.min(timer.getDelta(), 0.1);
    if (renderer.xr.isPresenting) vr.update(dt);
    else { walk(dt); controls.update(); }
    parcels?.update(dt);
    world.update(dt);
    renderer.render(scene, camera);
  });
}

main().catch((e) => { console.error(e); $('status').textContent = 'Fehler: ' + e.message; });
