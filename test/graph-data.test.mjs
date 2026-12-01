import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { buildGraph, neighborhood } from '../src/graph-data.js';

const load = async (name) => JSON.parse(await readFile(new URL(`../docs/data/${name}.json`, import.meta.url)));
const [parcels, linked, signs, trees] = await Promise.all(['parcels', 'linked', 'signs', 'trees'].map(load));
const graph = buildGraph({ parcels: parcels.parcels, linked, signs: signs.signs, trees: trees.trees });
const around = (id, depth) => neighborhood(graph, id, depth).nodes.map((n) => n.id);

test('Flurstück der Kreuzung ist mit Gebäuden, Zeichen und Bäumen verbunden', () => {
  const ids = around('DENW29AL1000GUsm', 1);
  for (const id of ['DENW29AL1000Fh8z', 'DENW29AL1Nv0002r', 'VZ-14', 'B-05']) assert.ok(ids.includes(id), id);
});

test('Gebäude verbindet mehrere Flurstücke; Bäume teilen sich einen Kronenumring', () => {
  assert.ok(around('DENW29AL1000Fh8z', 1).filter((id) => graph.nodes.get(id).type === 'flurstueck').length >= 3);
  const crown = trees.trees[0].krone_2021;
  assert.equal(around(`Krone2021:${crown.fid}`, 1).length, crown.gemeinsam_mit.length + 2);
});

test('unsichere Zuordnung ist markiert, Filter und Grenze wirken, unbekannte ID bleibt leer', () => {
  assert.ok(graph.adjacency.get('VZ-07').some((e) => e.weak));
  assert.ok(graph.adjacency.get('VZ-14').every((e) => !e.weak));
  const filtered = neighborhood(graph, 'DENW29AL1000GUsm', 2, 150, new Set(['zeichen']));
  assert.ok(filtered.nodes.every((n) => n.type !== 'zeichen'));
  const small = neighborhood(graph, 'DENW29AL1000GUsm', 3, 20);
  assert.equal(small.nodes.length, 20);
  assert.ok(small.truncated);
  assert.deepEqual(neighborhood(graph, 'gibt-es-nicht').nodes, []);
});
