// Inhalte der Fachdaten-Einblendung (ohne DOM): gemeinsam für Infofenster und Video.
// rows: [Name, Wert, Art] mit Art "ok" oder "warn"
import { zuordnungSicher } from './zuordnung.js';

const meter = (value, digits = 2) => `${value.toFixed(digits).replace('.', ',')} m`;

export function gebaeudeMeldung(oids) {
  if (!oids) return 'Der Dienst kennt kein Flurstück mit dieser OID.';
  if (!oids.length) return 'Keine verknüpften Gebäude.';
  return `${oids.length} verknüpfte${oids.length === 1 ? 's' : ''} Gebäude: ${oids.join(', ')}`;
}

const assignment = (object) => {
  if (object.grenzabstand_m == null) return ['Zuordnung', ''];
  return zuordnungSicher(object)
    ? ['Zuordnung', `sicher: ${meter(object.grenzabstand_m)} bis zur nächsten Grenze`, 'ok']
    : ['Zuordnung', `unsicher: nur ${meter(object.grenzabstand_m)} bis zur Grenze`, 'warn'];
};
const parcelOf = (object) => [
  ['Flurstück', object.flurstueck],
  ['Kennzeichen', object.alkis_id],
  ['ALKIS-OID', object.alkis_oid],
  assignment(object),
];
const crown = (tree, year) => {
  const data = tree[`krone_${year}`];
  if (!data) return [`Krone ${year}`, 'nicht erfasst'];
  const shared = data.gemeinsam_mit.length ? `; ein Umring für ${[tree.id, ...data.gemeinsam_mit].sort().join(', ')}` : '';
  return [`Krone ${year}`, `Feature-ID ${data.fid}, Höhe ${meter(data.hoehe_max_m, 1)} (Mittel ${meter(data.hoehe_mittel_m, 1)}), `
    + `Fläche ${Math.round(data.flaeche_m2)} m²${shared}`];
};

const entry = (title, rows, oid) => ({ title, rows: rows.filter(([, value]) => value), oid: oid || null });

export function parcelEntry(parcel) {
  return entry(`Flurstück ${parcel.gemarkung}-${parcel.flur}-${parcel.flurstueck}`, [
    ['Kennzeichen', parcel.id],
    ['ALKIS-OID', parcel.oid],
    ['Lage', parcel.adresse?.trim()],
    ['Fläche', parcel.flaeche_m2 != null ? `${parcel.flaeche_m2} m²` : ''],
  ], parcel.oid);
}
export function signEntry(sign) {
  return entry(`${sign.id}  ${sign.type || ''}`.trim(), [
    ['StVO', sign.stvo],
    ['Zusatz', sign.zusatz],
    ...parcelOf(sign),
    ['Hinweis', sign.hinweis],
  ], sign.alkis_oid);
}
export function treeEntry(tree) {
  return entry(`${tree.id}  ${tree.art || 'Baum'}`, [
    ['Art 2021', tree.art ? `${tree.art} (KI-bestimmt, Sicherheit ${tree.art_sicherheit_prozent} %), Feature-ID ${tree.art_fid}` : 'nicht erfasst'],
    crown(tree, 2021),
    crown(tree, 2025),
    ...parcelOf(tree),
  ], tree.alkis_oid);
}
