import test from 'node:test';
import assert from 'node:assert';
import { gebaeudeOidsZumFlurstueck, gebaeudeZumFlurstueck } from '../src/alkis-gebaeude.js';

const B = 'https://ogc-api.nrw.de/lika/v1/collections/gebaeude_bauwerk/items';
const OID = 'DENW29AL1000GK0a';
// Ersatz für fetch: Flurstück und Gebäude aus Testdaten
const api = (parcel, buildings = {}) => async (url) => {
  const u = new URL(url);
  const body = u.pathname.includes('/flurstueck/')
    ? { features: parcel ? [{ properties: parcel }] : [] }
    : buildings[u.pathname.split('/').pop()];
  return { ok: !!body, status: body ? 200 : 404, json: async () => body };
};

test('Testfall aus der Beschreibung (nachgestellt)', async () => {
  let asked;
  const fake = api({ 'gebaeuderef.1.href': `${B}/DENW29AL1000FrGjBL` }, {
    DENW29AL1000FrGjBL: { id: 'DENW29AL1000FrGjBL', properties: {
      funktion: 'Gemischt genutztes Gebäude mit Wohnen', fktkurz: '31001_1100', lagebeztxt: 'Obergrünewalder Straße 20',
      'bauteilref.1.title': 'Auskragender Geschossteil', 'bauteilref.1.href': `${B}/DENW29AL30000PNhBL` } },
  });
  const out = await gebaeudeZumFlurstueck(OID, { fetch: (url, o) => { asked ??= url; return fake(url, o); } });
  assert.match(asked, /\/flurstueck\/items\?objid=DENW29AL1000GK0aFL&f=json$/);
  assert.equal(out, [
    '**Verknüpftes Gebäude:** `DENW29AL1000FrGj`',
    '- Funktion: Gemischt genutztes Gebäude mit Wohnen (31001_1100)',
    '- Adresse: Obergrünewalder Straße 20',
    '- Bauteil: Auskragender Geschossteil (`DENW29AL30000PNh`)',
  ].join('\n'));
});

test('mehrere Gebäude und Bauteile in Zahlenreihenfolge, fehlende Werte entfallen', async () => {
  const out = await gebaeudeZumFlurstueck(OID, { fetch: api(
    { 'gebaeuderef.10.href': `${B}/bBL`, 'gebaeuderef.2.href': `${B}/aBL` },
    {
      aBL: { id: 'aBL', properties: { lagebeztxt: 'Weg 1;Weg 3',
        'bauteilref.11.title': 'Zwei', 'bauteilref.11.href': `${B}/yBL`,
        'bauteilref.2.title': 'Eins', 'bauteilref.2.href': `${B}/xBL`,
        'bauteilref.3.title': 'ohne Link',
        'bauteilref.12.title': 'Eins', 'bauteilref.12.href': `${B}/xBL` } }, // doppelter Verweis
      bBL: { id: 'bBL', properties: { funktion: 'Garage' } },
    },
  ) });
  assert.equal(out, '**Verknüpftes Gebäude:** `a`\n- Adresse: Weg 1; Weg 3\n- Bauteil: Eins (`x`)\n- Bauteil: Zwei (`y`)\n\n**Verknüpftes Gebäude:** `b`');
});

test('kein Flurstück, kein Gebäude', async () => {
  assert.equal(await gebaeudeZumFlurstueck(OID, { fetch: api(null) }), `Kein Flurstück mit der ALKIS-OID \`${OID}\` gefunden.`);
  assert.equal(await gebaeudeZumFlurstueck(OID, { fetch: api({}) }), 'Kein verknüpftes Gebäude');
});

test('Fehler werden gemeldet', async () => {
  await assert.rejects(gebaeudeZumFlurstueck('DENW29AL1000GK0aFL', { fetch: api({}) }), /Ungültige ALKIS-OID/);
  await assert.rejects(gebaeudeZumFlurstueck(OID, { fetch: api({ 'gebaeuderef.1.href': `${B}/fehltBL` }) }), /HTTP 404/);
  await assert.rejects(gebaeudeZumFlurstueck(OID, { fetch: api({ 'gebaeuderef.1.href': 'https://example.com/x' }) }), /Unerwarteter Link/);
  await assert.rejects(gebaeudeZumFlurstueck(OID, { fetch: async () => { throw new Error('offline'); } }), /offline/);
});

test('nur die Gebäude-OIDs, ohne Dopplungen und mit nur einer Abfrage', async () => {
  const calls = [];
  const fake = async (url) => {
    calls.push(url);
    const href = (oid) => `https://ogc-api.nrw.de/lika/v1/collections/gebaeude_bauwerk/items/${oid}BL`;
    const properties = { 'gebaeuderef.2.href': href('DENW29AL1000M1Qt'), 'gebaeuderef.1.href': href('DENW29AL1000Fh8z'), 'gebaeuderef.3.href': href('DENW29AL1000M1Qt') };
    return { ok: true, json: async () => ({ features: [{ properties }] }) };
  };
  assert.deepStrictEqual(await gebaeudeOidsZumFlurstueck('DENW29AL1000GUsm', { fetch: fake }), ['DENW29AL1000Fh8z', 'DENW29AL1000M1Qt']);
  assert.strictEqual(calls.length, 1);
  const empty = async () => ({ ok: true, json: async () => ({ features: [] }) });
  assert.strictEqual(await gebaeudeOidsZumFlurstueck('DENW29AL1000GUsm', { fetch: empty }), null);
});
