import test from 'node:test';
import assert from 'node:assert';
import { Quaternion, Vector3 } from 'three';
import { fitFull, fitHorizontal } from '../src/fit.js';

const truth = { scale: 1.2569, q: new Quaternion(-0.6111, 0.3487, -0.349, 0.619).normalize(), t: new Vector3(-1779, 1594, -65.5) };
const local = [[-20, 0.4, 5], [10, 0.2, 6], [-5, -3, 20], [-3, 0.5, -8]].map((p) => new Vector3(...p));
const pairs = local.map((l) => ({ local: l, enu: l.clone().multiplyScalar(truth.scale).applyQuaternion(truth.q).add(truth.t) }));

function check(r) {
  for (const p of pairs) assert.ok(p.local.clone().multiplyScalar(r.scale).applyQuaternion(r.q).add(r.t).distanceTo(p.enu) < 1e-6);
  assert.ok(Math.abs(r.scale - truth.scale) < 1e-9);
}
test('7 Parameter', () => check(fitFull(pairs)));
test('horizontal, gestörte Startlage mit richtiger Neigung', () => {
  const q = new Quaternion().setFromAxisAngle(new Vector3(0, 0, 1), 0.7).multiply(truth.q);
  check(fitHorizontal(pairs.slice(0, 2).concat(pairs.slice(2)), { q }));
});
test('entartete Eingaben', () => {
  assert.equal(fitFull([pairs[0], pairs[0], pairs[0]]), null);
  assert.equal(fitHorizontal([pairs[0], pairs[0]], truth), null);
});
