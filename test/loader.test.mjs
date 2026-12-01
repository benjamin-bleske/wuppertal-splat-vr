import test from 'node:test';
import assert from 'node:assert/strict';
import { createLoader } from '../src/loader.js';

function fakeRoot() {
  const rows = {};
  for (const name of ['splat', 'mesh']) {
    const text = { textContent: '' };
    const bar = { value: 0, removeAttribute() { this.value = null; } };
    rows[name] = { dataset: {}, text, bar, querySelector: (s) => (s === '.loadtext' ? text : bar) };
  }
  return { hidden: false, rows, querySelector: (s) => rows[s.match(/"(\w+)"/)[1]] };
}

test('Fortschritt, Aufbereitung und Erfolg; danach ausgeblendet', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const root = fakeRoot(), loader = createLoader(root);
  loader.splatProgress(0.456);
  assert.equal(root.rows.splat.text.textContent, 'lädt … 46 %');
  loader.splatProgress(1);
  assert.equal(root.rows.splat.bar.value, null);
  loader.mesh({ done: 3, total: 10, failed: 1 });
  assert.equal(root.rows.mesh.text.textContent, '3 von 10 Kacheln, 1 fehlgeschlagen');
  loader.splatDone();
  loader.mesh({ done: 10, total: 10, failed: 0 });
  assert.equal(root.rows.mesh.dataset.state, 'ok');
  assert.equal(root.hidden, false);
  t.mock.timers.tick(5000);
  assert.equal(root.hidden, true);
});

test('Fehler bleiben sichtbar', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const root = fakeRoot(), loader = createLoader(root);
  loader.mesh({ done: 10, total: 10, failed: 2 });
  loader.splatFailed(new Error('HTTP 404'));
  loader.splatProgress(0.5); // verspätete Meldung ändert nichts
  assert.equal(root.rows.splat.text.textContent, '✗ nicht geladen: HTTP 404');
  assert.equal(root.rows.mesh.text.textContent, '✗ unvollständig: 2 von 10 Kacheln fehlen');
  t.mock.timers.tick(60000);
  assert.equal(root.hidden, false);
});
