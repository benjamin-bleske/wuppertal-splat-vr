// Verknüpfte Gebäude eines Flurstücks als Markdown. Läuft im Browser und in Node (ohne Abhängigkeiten).
// Datenquelle: https://ogc-api.nrw.de/lika/v1/collections
const API = 'https://ogc-api.nrw.de/lika/v1/collections';
const OID = /^DE[A-Za-z0-9]{14}$/;

// Werte von properties["{prefix}.{n}.{feld}"], nach n sortiert; Lücken in der Zählung sind erlaubt
function numbered(properties, prefix) {
  const entries = new Map();
  const pattern = new RegExp(`^${prefix}\\.(\\d+)\\.(\\w+)$`);
  for (const [key, value] of Object.entries(properties)) {
    const [, n, field] = key.match(pattern) || [];
    if (n === undefined) continue;
    if (!entries.has(+n)) entries.set(+n, {});
    entries.get(+n)[field] = value;
  }
  return [...entries].sort(([a], [b]) => a - b).map(([, entry]) => entry);
}

// "a;b" -> "a; b"; leere Werte -> ""
const text = (value) => String(value ?? '').split(';').map((part) => part.trim()).filter(Boolean).join('; ');

// Letztes Pfadsegment ohne Suffix "BL"
const oidOf = (idOrHref) => String(idOrHref ?? '').split(/[?#]/)[0].replace(/\/+$/, '').split('/').pop().replace(/BL$/, '');

async function getJson(url, fetchImpl) {
  const target = new URL(url);
  // Links aus den Daten nur verfolgen, wenn sie auf denselben Dienst zeigen
  if (target.origin !== new URL(API).origin) throw new Error(`Unerwarteter Link: ${url}`);
  target.searchParams.set('f', 'json');
  let response;
  try {
    response = await fetchImpl(target.href, { signal: AbortSignal.timeout(30000) });
  } catch (error) {
    throw new Error(`Abfrage fehlgeschlagen (${error.message}): ${target.href}`, { cause: error });
  }
  if (!response.ok) throw new Error(`Abfrage fehlgeschlagen (HTTP ${response.status}): ${target.href}`);
  return response.json();
}

function buildingMarkdown(feature, href) {
  const p = feature.properties || {};
  const lines = [`**Verknüpftes Gebäude:** \`${oidOf(feature.id || href)}\``];
  const funktion = text(p.funktion), kurz = text(p.fktkurz), adresse = text(p.lagebeztxt);
  if (funktion && kurz) lines.push(`- Funktion: ${funktion} (${kurz})`);
  if (adresse) lines.push(`- Adresse: ${adresse}`);
  // Der Dienst verweist teils mehrfach auf dasselbe Bauteil: je Bauteil (OID) nur eine Zeile
  const parts = new Map();
  for (const part of numbered(p, 'bauteilref')) {
    const title = text(part.title), oid = oidOf(part.href);
    if (title && oid) parts.set(oid, `- Bauteil: ${title} (\`${oid}\`)`);
  }
  return [...lines, ...parts.values()].join('\n');
}

// Links auf die verknüpften Gebäude; null, wenn es das Flurstück nicht gibt
async function gebaeudeLinks(oid, fetchImpl) {
  const id = String(oid ?? '').trim();
  if (!OID.test(id)) throw new Error(`Ungültige ALKIS-OID "${id}": erwartet werden 16 Zeichen, z. B. DENW29AL1000GK0a.`);
  const parcels = await getJson(`${API}/flurstueck/items?objid=${id}FL`, fetchImpl);
  const parcel = parcels.features?.[0];
  if (!parcel) return null;
  return numbered(parcel.properties || {}, 'gebaeuderef').map((ref) => ref.href).filter(Boolean);
}

/**
 * Nur die Objektidentifikatoren der verknüpften Gebäude (eine Abfrage).
 * @param {string} oid ALKIS-Objektidentifikator eines Flurstücks
 * @returns {Promise<string[]|null>} null, wenn es das Flurstück nicht gibt
 */
export async function gebaeudeOidsZumFlurstueck(oid, { fetch: fetchImpl = globalThis.fetch } = {}) {
  const links = await gebaeudeLinks(oid, fetchImpl);
  return links && [...new Set(links.map(oidOf))];
}

/**
 * @param {string} oid ALKIS-Objektidentifikator eines Flurstücks (16 Zeichen, ohne "FL")
 * @returns {Promise<string>} Markdown; bei ungültiger OID oder Fehlern des Dienstes wird ein Fehler geworfen
 */
export async function gebaeudeZumFlurstueck(oid, { fetch: fetchImpl = globalThis.fetch } = {}) {
  const links = await gebaeudeLinks(oid, fetchImpl);
  if (!links) return `Kein Flurstück mit der ALKIS-OID \`${String(oid).trim()}\` gefunden.`;
  if (!links.length) return 'Kein verknüpftes Gebäude';
  const blocks = await Promise.all(links.map(async (href) => buildingMarkdown(await getJson(href, fetchImpl), href)));
  return blocks.join('\n\n');
}
