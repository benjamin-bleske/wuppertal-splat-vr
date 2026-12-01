// ALKIS-Flurstücke als leuchtende "Spielbarrieren", die aus dem Boden wachsen.
import * as THREE from 'three';
import { textSprite } from './labels.js';

const STEP = 1.0;   // Unterteilung der Grenzabschnitte, damit sie dem Gelände folgen (m)
const SINK = 0.15;  // Fußpunkt leicht unter dem Boden (m)
const LABEL_RADIUS = 65;
const KEEP = 28;    // so weit (Splat-Einheiten) bleiben Barrieren auch ohne Hintergrund sichtbar

const vertexShader = /* glsl */ `
uniform float uHeight, uRise; uniform mat4 uWorldToSplat;
attribute vec4 aWall; // Höhe 0..1, Meter entlang, Länge des Abschnitts, Verzögerung beim Wachsen
varying vec4 vWall; varying vec3 vSplatPos; varying float vRise, vDist;
void main() {
  vWall = aWall;
  vRise = smoothstep(0.0, 1.0, clamp(uRise * 1.6 - aWall.w * 0.6, 0.0, 1.0));
  vec3 p = position;
  p.y += aWall.x * (uHeight * vRise + ${SINK.toFixed(2)});
  vec4 world = modelMatrix * vec4(p, 1.0);
  vSplatPos = (uWorldToSplat * world).xyz;
  vDist = distance(world.xyz, cameraPosition);
  gl_Position = projectionMatrix * viewMatrix * world;
}`;

const fragmentShader = /* glsl */ `
uniform float uTime, uHeight, uRadius; uniform vec2 uCenter;
varying vec4 vWall; varying vec3 vSplatPos; varying float vRise, vDist;
void main() {
  if (vRise <= 0.001 || distance(vSplatPos.xz, uCenter) > max(uRadius, ${KEEP.toFixed(1)})) discard;
  float v = vWall.x, along = vWall.y, y = v * uHeight;
  float fade = pow(1.0 - v, 1.6);
  float top = smoothstep(1.0 - 0.07 / uHeight, 1.0, v);
  float base = 1.0 - smoothstep(0.0, 0.2 / uHeight, v);
  float scan = smoothstep(0.78, 1.0, fract(y * 2.2 - uTime * 0.9));
  float chevron = smoothstep(0.86, 1.0, fract((along + abs(y - uHeight * 0.5)) * 0.55 - uTime * 0.6));
  float post = 1.0 - smoothstep(0.03, 0.09, min(along, vWall.z - along));
  float pulse = 0.85 + 0.15 * sin(uTime * 3.0 - along * 0.5);
  float alpha = (0.10 + 0.38 * fade + 0.22 * scan * (0.3 + fade) + 0.18 * chevron) * pulse;
  float glow = max(max(top, base * 0.8), post * (0.35 + 0.5 * fade));
  vec3 color = mix(vec3(0.02, 0.30, 1.0), vec3(0.55, 0.93, 1.0), clamp(glow + scan * 0.35, 0.0, 1.0));
  // ferne Barrieren treten zurück, damit sie sich nicht übereinander stapeln
  float near = mix(1.0, 0.22, smoothstep(18.0, 75.0, vDist));
  gl_FragColor = vec4(color, clamp(max(alpha, glow), 0.0, 0.95) * near);
}`;

// Punkt in Polygon (Gerade-ungerade-Regel)
export function inside([x, y], ring) {
  let hit = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i], [xj, yj] = ring[j];
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) hit = !hit;
  }
  return hit;
}

export async function createParcels(world) {
  const response = await fetch('data/parcels.json', { cache: 'no-cache' });
  if (!response.ok) throw new Error(`Flurstücke fehlen (HTTP ${response.status})`);
  const data = await response.json();
  const [Ae, An] = world.cfg.anchor_enu;

  const positions = [], wall = [];
  for (const [e1, n1, e2, n2] of data.edges) {
    const x1 = e1 - Ae, z1 = An - n1, x2 = e2 - Ae, z2 = An - n2;
    const length = Math.hypot(x2 - x1, z2 - z1);
    const parts = Math.max(1, Math.ceil(length / STEP));
    const point = (k) => {
      const x = x1 + ((x2 - x1) * k) / parts, z = z1 + ((z2 - z1) * k) / parts;
      return { x, z, y: world.groundAt(x, z), s: (length * k) / parts, delay: Math.min(1, Math.hypot(x, z) / 160) };
    };
    for (let k = 0; k < parts; k++) {
      const a = point(k), b = point(k + 1);
      if (a.y === null || b.y === null) continue;
      for (const [p, v] of [[a, 0], [b, 0], [b, 1], [a, 0], [b, 1], [a, 1]]) {
        positions.push(p.x, p.y - SINK, p.z);
        wall.push(v, p.s, length, p.delay);
      }
    }
  }
  const geometry = new THREE.BufferGeometry()
    .setAttribute('position', new THREE.Float32BufferAttribute(positions, 3))
    .setAttribute('aWall', new THREE.Float32BufferAttribute(wall, 4));
  const uniforms = {
    uTime: { value: 0 }, uRise: { value: 0 }, uHeight: { value: 2.2 },
    uWorldToSplat: world.uniforms.uWorldToSplat, uRadius: world.uniforms.uRadius, uCenter: world.uniforms.uCenter,
  };
  const barriers = new THREE.Mesh(geometry, new THREE.ShaderMaterial({
    uniforms, vertexShader, fragmentShader, transparent: true, depthWrite: false, side: THREE.DoubleSide,
  }));
  barriers.frustumCulled = false;
  barriers.renderOrder = 10; // nach den Splats zeichnen

  const labels = new THREE.Group();
  for (const parcel of data.parcels) {
    if (!parcel.label) continue;
    const x = parcel.label[0] - Ae, z = An - parcel.label[1];
    const ground = world.groundAt(x, z);
    if (ground === null || Math.hypot(x, z) > LABEL_RADIUS) continue;
    const sprite = textSprite([parcel.flurstueck], { height: 0.42 });
    sprite.userData.ground = ground;
    sprite.position.set(x, ground, z);
    labels.add(sprite);
  }
  const group = new THREE.Group();
  group.add(barriers, labels);
  group.visible = false;
  world.root.add(group);

  let wanted = false;
  function apply(rise) {
    uniforms.uRise.value = rise;
    group.visible = rise > 0;
    if (!group.visible) return;
    const center = world.splatToWorld(...world.cfg.splat_center);
    for (const sprite of labels.children) {
      sprite.position.y = sprite.userData.ground + uniforms.uHeight.value * rise + 0.45;
      sprite.material.opacity = rise;
      const units = Math.hypot(sprite.position.x - center.x, sprite.position.z - center.z) / world.georef.scale;
      sprite.visible = units < Math.max(world.uniforms.uRadius.value, KEEP);
    }
  }
  function update(dt) {
    uniforms.uTime.value += dt;
    apply(THREE.MathUtils.clamp(uniforms.uRise.value + (wanted ? dt : -dt * 1.6) / 1.6, 0, 1));
  }
  return {
    update,
    // fester Zustand für Video und Vorschau: rise 0..1, time in Sekunden (Lauflicht)
    pose(rise, time) {
      wanted = rise > 0;
      uniforms.uTime.value = time;
      apply(rise);
    },
    get visible() { return wanted; },
    set visible(on) { wanted = on; },
    set height(m) { uniforms.uHeight.value = m; },
    // Flurstück an einer ENU-Position (oder null)
    at(enu) {
      return data.parcels.find((p) => p.rings.some((ring) => inside([enu.x, enu.y], ring))) || null;
    },
    count: data.parcels.length,
  };
}
