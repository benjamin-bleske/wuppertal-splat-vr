import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { createWorld } from './common.js';
import { setupVR } from './vr.js';

const $ = (id) => document.getElementById(id);
const params = new URLSearchParams(location.search);

async function main() {
  const renderer = new THREE.WebGLRenderer({ antialias: false });
  renderer.setPixelRatio(Math.min(devicePixelRatio, 1.5));
  renderer.setSize(innerWidth, innerHeight);
  document.body.prepend(renderer.domElement);

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0xaec4d8);
  // Dunst am Horizont; die Sichtweite begrenzt zugleich, wie viel Stadt geladen wird
  scene.fog = new THREE.Fog(0xaec4d8, 700, 2000);
  const camera = new THREE.PerspectiveCamera(60, innerWidth / innerHeight, 0.15, 2200);
  const rig = new THREE.Group();
  rig.add(camera);
  scene.add(rig);

  const world = await createWorld({
    renderer, scene,
    useLocalGeoref: params.get('georef') === 'local',
    onProgress: (f) => { $('status').textContent = `Splat lädt … ${Math.round(f * 100)} %`; },
  });
  world.tiles.errorTarget = 8;
  world.tiles.lruCache.minBytesSize = 500e6;
  world.tiles.lruCache.maxBytesSize = 800e6;
  window.app = { world, camera, renderer };

  world.splat.initialized.then(
    () => { $('status').textContent = ''; window.app.ready = true; },
    (e) => {
      $('status').textContent = 'Splat konnte nicht geladen werden: ' + e.message;
      $('cut').checked = false; // sonst bliebe ein Loch im Mesh
      layers.set(mode);
    },
  );

  // Ebenen: gilt für Desktop-Knöpfe und VR-Taste B
  const modes = [['Splat im Mesh', true, true], ['nur Mesh', false, true], ['nur Splat', true, false]];
  let mode = 0;
  const layers = {
    set(i) {
      mode = i;
      const [, s, m] = modes[i];
      world.splat.visible = s;
      world.tiles.group.visible = m;
      world.uniforms.uCutOn.value = s && $('cut').checked;
      document.querySelectorAll('[data-mode]').forEach((b) => b.setAttribute('aria-pressed', +b.dataset.mode === i));
    },
    cycle() { this.set((mode + 1) % modes.length); },
    label: () => modes[mode][0],
  };
  document.querySelectorAll('[data-mode]').forEach((b) => b.addEventListener('click', () => layers.set(+b.dataset.mode)));
  $('cut').addEventListener('change', () => layers.set(mode));
  layers.set(0);

  const controls = new OrbitControls(camera, renderer.domElement);
  controls.enableDamping = true;
  controls.maxDistance = 1500;
  controls.screenSpacePanning = false;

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
  addEventListener('keydown', (e) => { if (!e.metaKey && !e.ctrlKey) keys.add(e.code); });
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
  const ray = new THREE.Raycaster();
  let downAt = null;
  renderer.domElement.addEventListener('pointerdown', (e) => { downAt = [e.clientX, e.clientY]; });
  renderer.domElement.addEventListener('pointerup', (e) => {
    if (!downAt || Math.hypot(e.clientX - downAt[0], e.clientY - downAt[1]) > 4) return;
    ray.setFromCamera(new THREE.Vector2((e.clientX / innerWidth) * 2 - 1, -(e.clientY / innerHeight) * 2 + 1), camera);
    const targets = [];
    if (world.splat.visible) targets.push(world.splat);
    if (world.tiles.group.visible) targets.push(world.tiles.group);
    const hit = ray.intersectObjects(targets, true)[0];
    if (!hit) return;
    const g = world.enuToGeo(world.worldToEnu(hit.point));
    $('coords').textContent = `${g.lat.toFixed(6)}° N  ${g.lon.toFixed(6)}° E\nUTM32  ${g.utmE.toFixed(1)}  ${g.utmN.toFixed(1)}\nHöhe (Ellipsoid)  ${g.h.toFixed(1)} m`;
  });

  const vr = setupVR({
    renderer, scene, camera, rig, world, layers,
    onStart: () => {
      controls.enabled = false;
      world.tiles.errorTarget = 24;
      camera.far = 900;
      scene.fog.near = 300; scene.fog.far = 880;
      world.tiles.lruCache.minBytesSize = 250e6;
      world.tiles.lruCache.maxBytesSize = 350e6;
      world.spark.maxStdDev = Math.sqrt(5);
      world.spark.lodSplatCount = +params.get('splats') || 600000;
    },
    onEnd: () => {
      controls.enabled = true;
      world.tiles.errorTarget = 8;
      world.tiles.lruCache.minBytesSize = 500e6;
      world.tiles.lruCache.maxBytesSize = 800e6;
      camera.far = 2200;
      scene.fog.near = 700; scene.fog.far = 2000;
      world.spark.maxStdDev = Math.sqrt(8);
      world.spark.lodSplatCount = undefined;
      rig.position.set(0, 0, 0); rig.rotation.set(0, 0, 0);
      camera.fov = 60; camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix();
      renderer.setSize(innerWidth, innerHeight);
      setView('overview');
    },
  });
  window.app.vr = vr;

  addEventListener('resize', () => {
    if (renderer.xr.isPresenting) return;
    camera.aspect = innerWidth / innerHeight;
    camera.updateProjectionMatrix();
    renderer.setSize(innerWidth, innerHeight);
  });

  const timer = new THREE.Clock();
  const eye = new THREE.Vector2();
  renderer.setAnimationLoop(() => {
    const dt = Math.min(timer.getDelta(), 0.1);
    if (renderer.xr.isPresenting) {
      vr.update(dt);
      const cams = renderer.xr.getCamera().cameras;
      const vp = cams[0]?.viewport;
      world.update(cams.length ? [...cams] : [camera], vp ? eye.set(vp.z, vp.w) : null);
    } else {
      walk(dt);
      controls.update();
      world.update([camera]);
    }
    renderer.render(scene, camera);
    if (world.meshError) $('mesherror').textContent = 'Mesh-Kacheln: ' + world.meshError;
  });
}

main().catch((e) => { console.error(e); $('status').textContent = 'Fehler: ' + e.message; });
