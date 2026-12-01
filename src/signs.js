// Verkehrszeichen: Begrenzungsboxen im Splat mit ID und ALKIS-Flurstück (docs/data/signs.json).
import * as THREE from 'three';
import { textSprite } from './labels.js';

export async function createSigns(world) {
  const response = await fetch('data/signs.json', { cache: 'no-cache' });
  if (!response.ok) return null; // noch keine Daten
  const data = await response.json();
  const group = new THREE.Group(); // Kind des Splats: folgt der Georeferenz
  for (const sign of data.signs) {
    const box = new THREE.LineSegments(
      new THREE.EdgesGeometry(new THREE.BoxGeometry(...sign.size)),
      new THREE.LineBasicMaterial({ color: 0xffd60a, transparent: true, depthTest: false, fog: false }),
    );
    box.position.fromArray(sign.center);
    box.rotation.y = THREE.MathUtils.degToRad(sign.yaw_deg || 0);
    box.renderOrder = 11;
    const label = textSprite(
      [`${sign.id}  ${sign.type || ''}`.trim(), `ALKIS ${sign.alkis_id || 'unbekannt'}`],
      { height: 0.26, color: '#fff4c2', border: '#ffd60a' },
    );
    label.material.depthTest = false;
    // Schild rechts über der Box; y zeigt im Splat nach unten
    label.center.set(0, 0);
    label.position.fromArray(sign.center);
    label.position.y -= sign.size[1] / 2;
    group.add(box, label);
  }
  group.visible = false;
  world.splat.add(group);
  return { group, count: data.signs.length, list: data.signs };
}
