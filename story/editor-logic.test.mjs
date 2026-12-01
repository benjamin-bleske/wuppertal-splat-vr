import test from 'node:test';
import assert from 'node:assert/strict';
import zlib from 'node:zlib';
import { emptyStory, addSlide, moveSlide, removeSlide, parseStory } from '../docs/story/slides.js';
import { validateStory } from '../docs/story/camera-path.js';
import { spz4ToSpz3, spzToGlb } from '../docs/story/splat-convert.js';

const camera = { lon: 7.138000001234, lat: 51.2555, height: 160.12345, heading: 10, pitch: -20, roll: 0, fovY: 60 };

test('Folien hinzufügen, ordnen, löschen; Ergebnis bleibt gültig', () => {
  const s = emptyStory();
  assert.equal(addSlide(s, camera), 0);
  assert.equal(addSlide(s, camera), 1);
  assert.equal(addSlide(s, camera, 0), 1);
  const ids = s.slides.map((x) => x.id);
  assert.equal(new Set(ids).size, 3);
  assert.equal(s.slides[0].camera.lon, 7.13800000);
  assert.equal(s.slides[0].camera.height, 160.123);
  assert.equal(moveSlide(s, 0, 2), 2);
  assert.deepEqual(s.slides.map((x) => x.id), [ids[1], ids[2], ids[0]]);
  assert.equal(moveSlide(s, 0, -1), 0);
  assert.equal(moveSlide(s, 2, 9), 2);
  assert.deepEqual(validateStory(s), []);
  assert.equal(removeSlide(s, 2), 1);
  removeSlide(s, 0);
  assert.equal(removeSlide(s, 0), -1);
});

test('Export und Import verlustfrei, Fehler verständlich', () => {
  const s = emptyStory();
  addSlide(s, camera);
  s.slides[0].title = 'Ümlaut <b>';
  assert.deepEqual(parseStory(JSON.stringify(s)), s);
  assert.throws(() => parseStory('{'), /Kein gültiges JSON/);
  assert.throws(() => parseStory('{"format":"wupp-story","version":2,"slides":[]}'), /version/);
});

const zstdAvailable = typeof zlib.zstdCompressSync === 'function';

test('SPZ 4 -> SPZ 3 übernimmt die Ströme unverändert, GLB ist wohlgeformt', { skip: !zstdAvailable }, () => {
  const n = 5;
  const streams = [9, 1, 3, 3, 4, 45].map((bytes, k) => Buffer.alloc(bytes * n, k + 1));
  const packed = streams.map((s) => zlib.zstdCompressSync(s));
  const head = Buffer.alloc(32 + 16 * 6);
  head.writeUInt32LE(0x5053474e, 0); head.writeUInt32LE(4, 4); head.writeUInt32LE(n, 8);
  head.set([3, 12, 0, 6], 12); head.writeUInt32LE(32, 16);
  packed.forEach((p, i) => {
    head.writeBigUInt64LE(BigInt(p.length), 32 + i * 16);
    head.writeBigUInt64LE(BigInt(streams[i].length), 40 + i * 16);
  });
  const file = new Uint8Array(Buffer.concat([head, ...packed]));
  const unzstd = (d) => new Uint8Array(zlib.zstdDecompressSync(d));

  for (const [maxDegree, degree, count] of [[0, 0, 5], [3, 3, 6]]) {
    const r = spz4ToSpz3(file, unzstd, maxDegree);
    assert.equal(r.shDegree, degree);
    assert.equal(r.numPoints, n);
    assert.equal(Buffer.from(r.data.subarray(4, 8)).readUInt32LE(), 3);
    assert.deepEqual(Buffer.from(r.data.subarray(16)), Buffer.concat(streams.slice(0, count)));
  }
  assert.throws(() => spz4ToSpz3(file.subarray(0, 150), unzstd), /unvollständig/);
  assert.throws(() => spz4ToSpz3(new Uint8Array(40), unzstd), /Version 4/);

  const payload = new Uint8Array([1, 2, 3, 4, 5]);
  const glb = spzToGlb(payload, { numPoints: n, shDegree: 3, min: [0, 0, 0], max: [1, 1, 1] });
  const v = new DataView(glb.buffer);
  assert.equal(v.getUint32(8, true), glb.length);
  const jsonLength = v.getUint32(12, true);
  assert.equal(jsonLength % 4, 0);
  const json = JSON.parse(new TextDecoder().decode(glb.subarray(20, 20 + jsonLength)));
  assert.equal(json.accessors.length, 4 + 15);
  assert.equal(json.bufferViews[0].byteLength, 5);
  assert.deepEqual([...glb.subarray(28 + jsonLength, 33 + jsonLength)], [...payload]);
});
