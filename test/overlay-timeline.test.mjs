import test from 'node:test';
import assert from 'node:assert/strict';
import { layerValue, infoAt, DURATION } from '../src/overlay-timeline.js';
import { createCameraPath } from '../docs/story/camera-path.js';

const camera = { lon: 7.138, lat: 51.2555, height: 160, heading: 0, pitch: -20, roll: 0, fovY: 60 };
const slide = (id, data) => ({ id, title: '', note: '', camera, target: null, transitionSeconds: 4, holdSeconds: 3, data });
const story = { format: 'wupp-story', version: 1, slides: [slide('a'), slide('b', { parcels: true, info: 'VZ-01' }), slide('c', { parcels: false })] };
const { times } = createCameraPath(story); // a: 0-3, b: 7-10, c: 14-17

test('Ebene fährt beim Abflug zur Folie hoch und beim nächsten Abflug wieder herunter', () => {
  const at = (t) => layerValue(story, times, 'parcels', t);
  assert.equal(at(2.9), 0);
  assert.ok(Math.abs(at(3 + DURATION.parcels / 2) - 0.5) < 1e-9);
  assert.equal(at(8), 1);
  assert.ok(Math.abs(at(10 + DURATION.parcels / 2) - 0.5) < 1e-9);
  assert.equal(at(13), 0);
  for (let t = 0; t < 17; t += 1 / 60) assert.ok(Math.abs(at(t + 1 / 60) - at(t)) <= 1 / 60 / DURATION.parcels + 1e-9, `Sprung bei ${t}`);
});

test('Fenster erscheint nach der Ankunft und verschwindet beim Weiterflug', () => {
  assert.deepEqual(infoAt(story, times, 7), []);
  assert.deepEqual(infoAt(story, times, 9), [{ id: 'VZ-01', alpha: 1 }]);
  assert.ok(infoAt(story, times, 10.2)[0].alpha < 1);
  assert.deepEqual(infoAt(story, times, 11), []);
});

test('Story ohne Einblendungen bleibt leer', () => {
  const plain = { ...story, slides: story.slides.map((s) => ({ ...s, data: undefined })) };
  assert.equal(layerValue(plain, times, 'signs', 9), 0);
  assert.deepEqual(infoAt(plain, times, 9), []);
});
