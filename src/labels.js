// Textschild als Sprite (für Flurstücke und Verkehrszeichen)
import * as THREE from 'three';

export function textSprite(lines, { height = 0.45, color = '#cfe9ff', background = 'rgba(4,14,32,0.82)', border = '#2f8fff' } = {}) {
  const canvas = document.createElement('canvas');
  const c = canvas.getContext('2d');
  const font = (i) => `${i ? 30 : 'bold 40'}px system-ui, sans-serif`;
  const width = Math.max(...lines.map((line, i) => { c.font = font(i); return c.measureText(line).width; })) + 36;
  canvas.width = Math.ceil(width);
  canvas.height = 22 + 48 + (lines.length - 1) * 38;
  c.fillStyle = background;
  c.fillRect(0, 0, canvas.width, canvas.height);
  c.strokeStyle = border;
  c.lineWidth = 4;
  c.strokeRect(2, 2, canvas.width - 4, canvas.height - 4);
  c.fillStyle = color;
  c.textBaseline = 'middle';
  lines.forEach((line, i) => {
    c.font = font(i);
    c.fillText(line, 18, i ? 78 + (i - 1) * 38 : 36);
  });
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map, transparent: true, depthWrite: false, fog: false }));
  const scale = (height * canvas.height) / 70;
  sprite.scale.set((scale * canvas.width) / canvas.height, scale, 1);
  sprite.renderOrder = 12;
  return sprite;
}
