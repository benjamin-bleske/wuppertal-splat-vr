// Verkehrszeichen: Begrenzungsboxen im Splat mit ID und ALKIS-Flurstück (docs/data/signs.json).
import * as THREE from 'three';
import { textSprite } from './labels.js';
import { farbe } from './zuordnung.js';
import { staged } from './reveal.js';

const MAST_RADIUS = 1.2, LABEL_HEIGHT = 0.26; // Splat-Einheiten

export async function createSigns(world) {
  const response = await fetch('data/signs.json', { cache: 'no-cache' });
  if (!response.ok) return null; // noch keine Daten
  const data = await response.json();
  const group = new THREE.Group(); // Kind des Splats: folgt der Georeferenz
  // Zeichen am selben Mast: Beschriftungen übereinander stapeln (y zeigt im Splat nach unten)
  const masts = [];
  for (const sign of data.signs) {
    const [x, y, z] = sign.center;
    let mast = masts.find((m) => Math.hypot(m.x - x, m.z - z) < MAST_RADIUS);
    if (!mast) masts.push((mast = { x, z, top: Infinity, signs: [] }));
    mast.top = Math.min(mast.top, y - sign.size[1] / 2);
    mast.signs.push(sign);
  }
  const targets = []; // anklickbare Flächen: Box und Schild
  const parts = [];
  for (const mast of masts) {
    // unterstes Zeichen bekommt das unterste Schild
    mast.signs.sort((a, b) => b.center[1] - a.center[1]);
    mast.signs.forEach((sign, level) => {
      const colors = farbe(sign); // grün: Flurstückszuordnung sicher, gelb: nahe an einer Grenze
      const box = new THREE.LineSegments(
        new THREE.EdgesGeometry(new THREE.BoxGeometry(...sign.size)),
        new THREE.LineBasicMaterial({ color: colors.linie, transparent: true, depthTest: false, fog: false }),
      );
      box.position.fromArray(sign.center);
      box.rotation.y = THREE.MathUtils.degToRad(sign.yaw_deg || 0);
      box.renderOrder = 11;
      const label = textSprite(
        [
          `${sign.id}  ${sign.type || ''}`.trim(),
          `FSK ${sign.alkis_id || 'unbekannt'}`,
          `OID ${sign.alkis_oid || 'unbekannt'}`,
        ],
        { height: LABEL_HEIGHT, color: colors.text, border: colors.rand },
      );
      label.material.depthTest = false;
      label.center.set(0, 0); // Anker unten links: Schild steht rechts über dem Mast
      label.position.set(mast.x, mast.top - level * (label.scale.y + 0.03), mast.z); // gemeinsamer Ankerpunkt je Mast
      // dünne Linie vom Schild zur zugehörigen Box
      const leader = new THREE.Line(
        new THREE.BufferGeometry().setFromPoints([
          new THREE.Vector3().fromArray(sign.center),
          label.position.clone().add(new THREE.Vector3(0, -label.scale.y / 2, 0)),
        ]),
        box.material,
      );
      leader.renderOrder = 11;
      // unsichtbarer Körper, damit auch ein Klick in die Box trifft
      const body = new THREE.Mesh(new THREE.BoxGeometry(...sign.size), new THREE.MeshBasicMaterial({ visible: false }));
      body.position.copy(box.position);
      body.rotation.copy(box.rotation);
      body.userData.sign = label.userData.sign = sign;
      targets.push(label, body);
      group.add(box, body, leader, label);
      parts.push({ box, leader, label, labelY: label.position.y });
    });
  }
  group.visible = false;
  world.splat.add(group);
  return {
    group, count: data.signs.length, list: data.signs,
    // Video und Vorschau: Boxen wachsen nacheinander auf, Schilder steigen ein (k = 0..1)
    reveal(k) {
      group.visible = k > 0;
      parts.forEach(({ box, leader, label, labelY }, i) => {
        const a = staged(k, i / Math.max(1, parts.length - 1));
        box.visible = leader.visible = label.visible = a > 0.001;
        box.scale.setScalar(0.4 + 0.6 * a);
        box.material.opacity = label.material.opacity = a;
        label.position.y = labelY + 0.35 * (1 - a); // y zeigt im Splat nach unten
      });
    },
    // Zeichen unter dem Mauszeiger (Schilder liegen obenauf und gehen vor)
    pick(raycaster) {
      if (!group.visible || !world.splat.visible) return null;
      const hits = raycaster.intersectObjects(targets, false);
      return (hits.find((h) => h.object.isSprite) || hits[0])?.object.userData.sign || null;
    },
  };
}
