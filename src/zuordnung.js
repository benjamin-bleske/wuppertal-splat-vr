// Ist die Zuordnung eines Objekts (Verkehrszeichen, Baum) zum Flurstück sicher?
// Splat-Georeferenz und ALKIS weichen um einige Dezimeter ab: näher an einer Grenze gilt als unsicher.
export const SICHER_AB_M = 0.7;
export const zuordnungSicher = (objekt) => !!objekt.alkis_oid && objekt.grenzabstand_m >= SICHER_AB_M;

export const FARBEN = {
  sicher: { linie: 0x30d158, rand: '#30d158', text: '#d6ffe0' },
  unsicher: { linie: 0xffd60a, rand: '#ffd60a', text: '#fff4c2' },
};
export const farbe = (objekt) => FARBEN[zuordnungSicher(objekt) ? 'sicher' : 'unsicher'];
