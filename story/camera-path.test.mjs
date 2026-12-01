import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {
  createCameraPath, sampleCamera, validateStory, geodeticToEcef, ecefToGeodetic, cameraFrame, lookAtAngles,
  wrap180, CAMERA_KEYS,
} from '../docs/story/camera-path.js';

const cam = (patch = {}) => ({ lon: 7.138, lat: 51.2555, height: 160, heading: 0, pitch: -20, roll: 0, fovY: 60, ...patch });
const slide = (id, camera, transitionSeconds = 4, holdSeconds = 1) =>
  ({ id, title: id, note: '', camera: cam(camera), target: null, transitionSeconds, holdSeconds });
const story = (...slides) => ({ format: 'wupp-story', version: 1, slides });
const close = (a, b, eps, msg) => assert.ok(Math.abs(a - b) <= eps, `${msg ?? ''} ${a} != ${b} (±${eps})`);
const dist = (a, b) => Math.hypot(...geodeticToEcef(a).map((v, i) => v - geodeticToEcef(b)[i]));
const sameCamera = (a, b) => {
  assert.ok(dist(a, b) < 1e-4, `Position weicht ${dist(a, b)} m ab`);
  for (const k of ['heading', 'roll']) close(wrap180(a[k] - b[k]), 0, 1e-6, k);
  for (const k of ['pitch', 'fovY']) close(a[k], b[k], 1e-6, k);
};

const flight = story(
  slide('a', { heading: 340 }, 99, 2),
  slide('b', { lon: 7.1385, height: 175, heading: 10, pitch: -35, fovY: 50 }, 3, 0),
  slide('c', { lon: 7.1391, lat: 51.2561, heading: 55, pitch: -15, roll: 5 }, 5, 0),
  slide('d', { lon: 7.1389, lat: 51.2567, height: 150, heading: 120, pitch: -5 }, 2, 1.5),
);

test('Beispieldatei ist gültig', () => {
  const j = JSON.parse(fs.readFileSync(new URL('../docs/story/beispiel.story.json', import.meta.url)));
  assert.deepEqual(validateStory(j), []);
  assert.equal(createCameraPath(j).duration, 12);
});

test('Prüfung meldet Fehler', () => {
  assert.notDeepEqual(validateStory(null), []);
  assert.notDeepEqual(validateStory({ format: 'x', version: 1, slides: [] }), []);
  assert.notDeepEqual(validateStory(story(slide('a'), slide('a'))), [], 'doppelte id');
  assert.notDeepEqual(validateStory(story(slide('a', { pitch: -91 }))), []);
  assert.notDeepEqual(validateStory(story(slide('a', { lon: NaN }))), []);
  assert.notDeepEqual(validateStory(story(slide('a', { height: '160' }))), []);
  assert.notDeepEqual(validateStory(story(slide('a', {}, -1))), []);
  const missing = story(slide('a'));
  delete missing.slides[0].target;
  assert.notDeepEqual(validateStory(missing), [], 'target muss vorhanden sein (ggf. null)');
  assert.deepEqual(validateStory(story()), []);
  assert.throws(() => createCameraPath(story()), /keine Folien/);
});

test('Zeitverlauf: transitionSeconds gehört zum Weg in die Folie, erste wird ignoriert', () => {
  const p = createCameraPath(flight);
  assert.deepEqual(p.times.map((t) => [t.arrive, t.depart]), [[0, 2], [5, 5], [10, 10], [12, 13.5]]);
  assert.equal(p.duration, 13.5);
  assert.equal(p.frameCount(30), 406);
});

test('trifft jede Folie genau, auch in der Haltezeit, und begrenzt t', () => {
  const p = createCameraPath(flight);
  p.times.forEach((t, i) => {
    sameCamera(p.sample(t.arrive), flight.slides[i].camera);
    sameCamera(p.sample(t.depart), flight.slides[i].camera);
  });
  sameCamera(p.sample(1), flight.slides[0].camera);
  assert.equal(p.sample(1).phase, 'hold');
  assert.equal(p.sample(3).phase, 'transition');
  assert.equal(p.sample(3).slideIndex, 0);
  sameCamera(p.sample(-5), flight.slides[0].camera);
  sameCamera(p.sample(1000), flight.slides[3].camera);
  assert.throws(() => p.sample(NaN));
  sameCamera(sampleCamera(flight, 5), flight.slides[1].camera);
});

// Numerische Ableitungen aller Kanäle zu einem Zeitpunkt
function channels(p, t) {
  const c = p.sample(t);
  return [...geodeticToEcef(c), c.heading, c.pitch, c.roll, c.fovY];
}
const diff = (p, a, b) => channels(p, b).map((v, i) => {
  const d = i === 3 || i === 5 ? wrap180(v - channels(p, a)[i]) : v - channels(p, a)[i];
  return d / (b - a);
});

test('Bewegung ist stetig in Position, Geschwindigkeit und Beschleunigung', () => {
  const p = createCameraPath(flight);
  const h = 1e-3;
  for (const { arrive, depart } of p.times) {
    for (const t of [arrive, depart]) {
      if (t <= 0 || t >= p.duration) continue;
      const before = diff(p, t - h, t), after = diff(p, t, t + h);
      const accBefore = diff(p, t - 2 * h, t - h).map((v, i) => (before[i] - v) / h);
      const accAfter = diff(p, t + h, t + 2 * h).map((v, i) => (v - after[i]) / h);
      before.forEach((v, i) => close(v, after[i], 0.15, `v Kanal ${i} bei t=${t}`));
      accBefore.forEach((v, i) => close(v, accAfter[i], 1.5, `a Kanal ${i} bei t=${t}`));
    }
  }
});

test('weiches An- und Ausschwingen an Haltepunkten, Durchfliegen bei holdSeconds 0', () => {
  const p = createCameraPath(flight);
  const speed = (t) => Math.hypot(...diff(p, t - 1e-3, t + 1e-3).slice(0, 3));
  assert.ok(speed(2.002) < 0.1, 'steht beim Start');
  assert.ok(speed(11.998) < 0.1, 'steht am Ziel');
  assert.ok(speed(5) > 3, 'fliegt durch Folie b');
  assert.ok(speed(10) > 3, 'fliegt durch Folie c');
});

test('keine Sprünge zwischen aufeinanderfolgenden Bildern', () => {
  const p = createCameraPath(flight);
  let previous = p.sample(0);
  for (let k = 1; k < p.frameCount(60); k++) {
    const c = p.sample(k / 60);
    assert.ok(dist(previous, c) < 1.5);
    assert.ok(Math.abs(wrap180(c.heading - previous.heading)) < 2);
    previous = c;
  }
});

test('Winkel nehmen den kürzesten Drehweg', () => {
  const p = createCameraPath(story(slide('a', { heading: 350, roll: 170 }, 0, 0), slide('b', { heading: 10, roll: -170 }, 2, 0)));
  for (let t = 0; t <= 2; t += 0.05) {
    const c = p.sample(t);
    assert.ok(c.heading >= 349.999 || c.heading <= 10.001, `heading ${c.heading}`);
    assert.ok(Math.abs(c.roll) >= 169.999, `roll ${c.roll}`);
  }
  close(wrap180(p.sample(1).heading), 0, 1e-9);
  // -180/360 sind erlaubte Eingaben
  close(createCameraPath(story(slide('a', { heading: -90 }))).sample(0).heading, 270, 1e-9);
});

test('Winkel, FOV und gerade Wege schwingen nicht über', () => {
  // auch bei sehr ungleichen Dauern und Abständen
  for (const [d1, d2] of [[1, 1], [0.2, 10], [10, 0.2], [3, 7]]) {
    for (const mid of [21, 40, 59]) {
      const p = createCameraPath(story(
        slide('a', { pitch: -80, fovY: 20, lat: 51.255 }, 0, 0),
        slide('b', { pitch: -80 + mid, fovY: 20 + mid, lat: 51.255 + mid * 1e-5 }, d1, 0),
        slide('c', { pitch: -20, fovY: 80, lat: 51.2556 }, d2, 0)));
      let last = p.sample(0);
      for (let k = 1; k <= 500; k++) {
        const c = p.sample((p.duration * k) / 500);
        assert.ok(c.pitch >= last.pitch - 1e-9 && c.fovY >= last.fovY - 1e-9 && c.lat >= last.lat - 1e-11,
          `nicht monoton bei ${d1}/${d2}/${mid}`);
        last = c;
      }
    }
  }
});

test('gleiche Nachbarfolien bleiben ruhig', () => {
  const p = createCameraPath(story(slide('a', {}, 0, 0), slide('b', { lon: 7.139 }, 2, 0), slide('c', { lon: 7.139 }, 2, 0), slide('d', {}, 2, 0)));
  for (let t = 2; t <= 4; t += 0.1) sameCamera(p.sample(t), p.sample(2));
});

test('transitionSeconds 0 ist ein Schnitt', () => {
  const p = createCameraPath(story(slide('a', {}, 0, 1), slide('b', { heading: 90 }, 0, 1)));
  assert.equal(p.duration, 2);
  close(p.sample(0.999).heading, 0, 1e-9);
  close(p.sample(1).heading, 90, 1e-9);
});

test('eine einzelne Folie ohne Haltezeit', () => {
  const p = createCameraPath(story(slide('a', {}, 0, 0)));
  assert.equal(p.duration, 0);
  assert.equal(p.frameCount(30), 1);
  sameCamera(p.sample(0), cam());
});

test('sample liefert alle Kamerafelder', () => {
  const c = createCameraPath(flight).sample(7);
  for (const k of CAMERA_KEYS) assert.ok(Number.isFinite(c[k]), k);
});

test('ECEF-Umrechnung hin und zurück', () => {
  for (const g of [cam(), { lon: -120, lat: -45, height: 8000 }, { lon: 0, lat: 89.999, height: 0 }]) {
    const r = ecefToGeodetic(geodeticToEcef(g));
    close(r.lon, g.lon, 1e-9); close(r.lat, g.lat, 1e-9); close(r.height, g.height, 1e-5);
  }
  close(geodeticToEcef({ lon: 0, lat: 0, height: 0 })[0], 6378137, 1e-6);
});

test('ECEF stimmt mit der Matrix des Mesh-Tilesets überein', () => {
  const m = JSON.parse(fs.readFileSync(new URL('../docs/data/scene.json', import.meta.url))).ecef_from_enu_column_major;
  const origin = ecefToGeodetic([m[12], m[13], m[14]]);
  const up = [m[8], m[9], m[10]];
  const f = cameraFrame({ ...origin, heading: 0, pitch: 90, roll: 0, fovY: 60 });
  up.forEach((v, i) => close(f.direction[i], v, 1e-5, 'Hochachse'));
});

test('Kameraachsen: heading, pitch, roll', () => {
  const at = { lon: 0, lat: 0, height: 0 }; // dort: Ost = +y, Nord = +z, oben = +x
  const vec = (a, b) => a.forEach((v, i) => close(v, b[i], 1e-12));
  let f = cameraFrame({ ...at, heading: 0, pitch: 0, roll: 0 });
  vec(f.direction, [0, 0, 1]); vec(f.right, [0, 1, 0]); vec(f.up, [1, 0, 0]);
  vec(cameraFrame({ ...at, heading: 90, pitch: 0, roll: 0 }).direction, [0, 1, 0]);
  vec(cameraFrame({ ...at, heading: 0, pitch: -90, roll: 0 }).direction, [-1, 0, 0]);
  f = cameraFrame({ ...at, heading: 0, pitch: 0, roll: 90 });
  vec(f.right, [-1, 0, 0]); vec(f.up, [0, 1, 0]);
});

test('lookAtAngles zielt auf den Punkt', () => {
  const from = cam(), to = { lon: 7.139, lat: 51.2561, height: 144 };
  const f = cameraFrame({ ...from, ...lookAtAngles(from, to), roll: 0 });
  const d = geodeticToEcef(to).map((v, i) => v - f.position[i]);
  const len = Math.hypot(...d);
  d.forEach((v, i) => close(f.direction[i], v / len, 1e-9));
});
