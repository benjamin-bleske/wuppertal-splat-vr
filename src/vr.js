// WebXR-Steuerung für Meta Quest 3.
import * as THREE from 'three';
import { VRButton } from 'three/addons/webxr/VRButton.js';
import { XRControllerModelFactory } from 'three/addons/webxr/XRControllerModelFactory.js';

const WALK = 2.5, FAST = 4, FLY = 4, SNAP = Math.PI / 6, DEAD = 0.18;
const TABLE_SCALE = 1 / 120, TABLE_RADIUS = 70; // Radius in Splat-Einheiten (ca. 90 m)
const UP = new THREE.Vector3(0, 1, 0);

export function setupVR({
  renderer, scene, camera, rig, world, layers, features, smoothTurn = false, framebufferScale = 0.75, onStart, onEnd,
}) {
  renderer.xr.enabled = true;
  renderer.xr.setReferenceSpaceType('local-floor');
  renderer.xr.setFramebufferScaleFactor(framebufferScale);
  document.body.appendChild(VRButton.createButton(renderer));

  const state = { fly: false, table: false, help: true, turnReady: true, aiming: false, target: null, prev: {}, parcel: '' };

  // Controller sichtbar machen
  const factory = new XRControllerModelFactory();
  const rays = [0, 1].map((i) => {
    const ray = renderer.xr.getController(i);
    const grip = renderer.xr.getControllerGrip(i);
    grip.add(factory.createControllerModel(grip));
    ray.addEventListener('connected', (e) => { ray.userData.hand = e.data.handedness; grip.userData.hand = e.data.handedness; });
    rig.add(ray, grip);
    return ray;
  });
  scene.add(new THREE.HemisphereLight(0xffffff, 0x555555, 3));

  // Teleport-Bogen und Zielmarke
  const arcGeo = new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(new Float32Array(60 * 3), 3));
  const arc = new THREE.Line(arcGeo, new THREE.LineBasicMaterial({ color: 0x33e0ff }));
  arc.frustumCulled = false;
  const marker = new THREE.Mesh(new THREE.RingGeometry(0.28, 0.4, 32).rotateX(-Math.PI / 2),
    new THREE.MeshBasicMaterial({ color: 0x33e0ff, depthTest: false, transparent: true }));
  marker.renderOrder = 10;
  arc.visible = marker.visible = false;
  scene.add(arc, marker);

  // Hilfetafel am linken Controller
  const canvas = document.createElement('canvas');
  canvas.width = 768; canvas.height = 720;
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  const panel = new THREE.Mesh(new THREE.PlaneGeometry(0.32, 0.32 * (720 / 768)),
    new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthTest: false }));
  panel.renderOrder = 20;
  panel.position.set(0.05, 0.2, -0.05);
  panel.rotation.x = -0.6;

  function drawPanel() {
    const c = canvas.getContext('2d');
    c.clearRect(0, 0, 768, 720);
    c.fillStyle = 'rgba(12,16,22,0.88)';
    c.beginPath(); c.roundRect(0, 0, 768, 720, 28); c.fill();
    c.fillStyle = '#33e0ff'; c.font = 'bold 34px sans-serif';
    c.fillText(state.table ? 'Tischmodell' : state.fly ? 'Fliegen' : 'Gehen', 30, 52);
    c.fillStyle = '#9fb0c0'; c.font = '28px sans-serif';
    c.fillText('Ansicht: ' + layers.label(), 400, 52);
    const rows = state.table
      ? [['Linker Stick', 'Modell verschieben'], ['Rechter Stick ↔', 'drehen'], ['Rechter Stick ↕', 'vergrößern / verkleinern'], ['X', 'zurück in die Stadt'], ['B', 'Splat / Mesh vergleichen'], ['Rechten Stick drücken', 'Umgebung'], ['Linker Trigger', 'Flurstücke'], ['Y', 'Hilfe ein/aus']]
      : [['Linker Stick', 'laufen (Blickrichtung)'], ['Griff halten', 'schneller'], ['Rechter Stick ↔', 'drehen (30°)'], ['Rechter Stick ↕', 'hoch / runter (Fliegen)'], ['Rechter Trigger', 'Teleport'], ['A', 'Gehen / Fliegen'], ['B', 'Splat / Mesh vergleichen'], ['Rechten Stick drücken', 'Umgebung'], ['Linker Trigger', 'Flurstücke'], ['Linken Stick drücken', 'Zeichen / Bäume'], ['X', 'Tischmodell'], ['Y', 'Hilfe ein/aus']];
    c.font = '28px sans-serif';
    rows.forEach(([k, v], i) => {
      const y = 108 + i * 45;
      c.fillStyle = '#ffffff'; c.fillText(k, 30, y);
      c.fillStyle = '#c7d2dd'; c.fillText(v, 400, y);
    });
    c.fillStyle = '#7fc4ff';
    c.fillText(`Umgebung: ${features.surroundingsLabel()}`, 30, 650);
    if (state.parcel) c.fillText(state.parcel, 30, 694);
    tex.needsUpdate = true;
  }

  const head = new THREE.Vector3(), dir = new THREE.Vector3();
  const headPose = () => {
    rig.updateMatrixWorld(true);
    camera.getWorldPosition(head);
    camera.getWorldDirection(dir);
    dir.y = 0; dir.normalize();
  };

  function turnRig(angle) {
    headPose();
    rig.position.sub(head).applyAxisAngle(UP, angle).add(head);
    rig.rotation.y += angle;
  }

  const tableCenter = new THREE.Vector3();
  function placeTable(scale) {
    const c = world.splatToWorld(...world.cfg.splat_center);
    world.root.scale.setScalar(scale);
    world.root.position.copy(c).applyAxisAngle(UP, world.root.rotation.y).multiplyScalar(-scale).add(tableCenter);
  }
  function setTable(on) {
    state.table = on;
    world.root.rotation.set(0, 0, 0);
    world.surroundings.table = on ? TABLE_RADIUS : Infinity;
    if (on) {
      headPose();
      tableCenter.copy(head).addScaledVector(dir, 0.9);
      tableCenter.y = rig.position.y + 0.85;
      placeTable(TABLE_SCALE);
    } else {
      world.root.position.set(0, 0, 0);
      world.root.scale.setScalar(1);
    }
  }

  function aimTeleport(ray) {
    const o = new THREE.Vector3(), v = new THREE.Vector3(0, 0, -1), q = new THREE.Quaternion();
    ray.getWorldPosition(o); ray.getWorldQuaternion(q);
    v.applyQuaternion(q).multiplyScalar(11);
    const pos = arcGeo.attributes.position, p = o.clone();
    state.target = null;
    let n = 0;
    for (; n < 60; n++) {
      pos.setXYZ(n, p.x, p.y, p.z);
      const ground = world.groundAt(p.x, p.z);
      if (n > 0 && ground !== null && p.y <= ground) { state.target = new THREE.Vector3(p.x, ground, p.z); n++; break; }
      v.y -= 9.81 * 0.05;
      p.addScaledVector(v, 0.05);
    }
    arcGeo.setDrawRange(0, n); pos.needsUpdate = true;
    arc.visible = true;
    marker.visible = !!state.target;
    if (state.target) marker.position.copy(state.target).y += 0.03;
  }

  renderer.xr.addEventListener('sessionstart', () => {
    onStart();
    renderer.xr.setFoveation(1);
    const start = world.splatToWorld(2.5, 0.42, 5), look = world.splatToWorld(-4, 0.42, 5);
    rig.position.set(start.x, world.groundAt(start.x, start.z) ?? start.y, start.z);
    rig.rotation.set(0, Math.atan2(start.x - look.x, start.z - look.z), 0);
    state.fly = false; state.help = true; setTable(false); drawPanel();
  });
  renderer.xr.addEventListener('sessionend', () => {
    setTable(false);
    arc.visible = marker.visible = false;
    onEnd();
  });

  function update(dt) {
    const session = renderer.xr.getSession();
    if (!session) return;
    const pads = {};
    for (const s of session.inputSources) if (s.gamepad) pads[s.handedness] = s.gamepad;
    const axis = (hand, i) => { const v = pads[hand]?.axes[i] ?? 0; return Math.abs(v) < DEAD ? 0 : v; };
    const down = (hand, i) => !!pads[hand]?.buttons[i]?.pressed;
    const pressed = (hand, i) => {
      const k = hand + i, now = down(hand, i), was = state.prev[k];
      state.prev[k] = now;
      return now && !was;
    };

    if (pressed('right', 5)) { layers.cycle(); drawPanel(); }
    if (pressed('right', 4) && !state.table) { state.fly = !state.fly; drawPanel(); }
    if (pressed('left', 4)) { setTable(!state.table); drawPanel(); }
    if (pressed('left', 5)) state.help = !state.help;
    if (pressed('right', 3)) { features.cycleSurroundings(); drawPanel(); }
    if (pressed('left', 0)) features.toggleParcels();
    if (pressed('left', 3)) features.cycleObjects();

    for (const ray of rays) if (ray.userData.hand === 'left' && panel.parent !== ray) ray.add(panel);
    panel.visible = state.help;

    const lx = axis('left', 2), ly = axis('left', 3), rx = axis('right', 2), ry = axis('right', 3);
    headPose();
    const side = new THREE.Vector3().crossVectors(dir, UP);
    const move = new THREE.Vector3().addScaledVector(side, lx).addScaledVector(dir, -ly);

    if (state.table) {
      tableCenter.addScaledVector(move, 0.6 * dt);
      world.root.rotation.y += rx * 1.5 * dt;
      placeTable(THREE.MathUtils.clamp(world.root.scale.x * Math.exp(-ry * 1.2 * dt), 1 / 600, 1 / 15));
      return;
    }

    const speed = WALK * (down('left', 1) || down('right', 1) ? FAST : 1);
    rig.position.addScaledVector(move, speed * dt);

    if (smoothTurn) { if (Math.abs(rx) > Math.abs(ry)) turnRig(-rx * 1.6 * dt); }
    else if (Math.abs(rx) > 0.7 && state.turnReady && Math.abs(rx) > Math.abs(ry)) { turnRig(-Math.sign(rx) * SNAP); state.turnReady = false; }
    if (Math.abs(rx) < 0.3) state.turnReady = true;
    if (Math.abs(ry) > Math.abs(rx) && Math.abs(ry) > 0.4) {
      if (!state.fly) { state.fly = true; drawPanel(); }
      rig.position.y -= ry * FLY * speed / WALK * dt;
    }

    headPose();
    const ground = world.groundAt(head.x, head.z);
    if (ground !== null) {
      if (!state.fly) rig.position.y += (ground - rig.position.y) * Math.min(1, dt * 10);
      else rig.position.y = Math.max(rig.position.y, ground);
    }

    // Flurstück unter den Füßen in der Hilfetafel anzeigen
    headPose();
    const parcel = features.parcelsOn() ? features.parcelAt(new THREE.Vector3(head.x, rig.position.y, head.z)) : null;
    const text = parcel ? `Flurstück ${parcel.gemarkung}-${parcel.flur}-${parcel.flurstueck} · ${parcel.oid || ''}` : '';
    if (text !== state.parcel) { state.parcel = text; drawPanel(); }

    const right = rays.find((r) => r.userData.hand === 'right');
    const trigger = down('right', 0);
    if (trigger && right) { state.aiming = true; aimTeleport(right); }
    else if (state.aiming) {
      state.aiming = false;
      arc.visible = marker.visible = false;
      if (state.target) {
        headPose();
        rig.position.x += state.target.x - head.x;
        rig.position.z += state.target.z - head.z;
        rig.position.y = state.target.y;
        state.fly = false; drawPanel();
      }
    }
  }

  return { update, state };
}
