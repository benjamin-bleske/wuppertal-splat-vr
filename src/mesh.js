// Lädt die lokal mitgelieferten b3dm-Kacheln (docs/data/mesh/), die nächsten zuerst.
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

const CONCURRENT = 6;

// b3dm = 28 Byte Kopf + Feature-/Batch-Tabellen + GLB
export function glbFromB3dm(buffer) {
  const view = new DataView(buffer);
  if (view.getUint32(0, true) !== 0x6d643362) throw new Error('keine b3dm-Datei');
  const start = 28 + [12, 16, 20, 24].reduce((sum, at) => sum + view.getUint32(at, true), 0);
  return buffer.slice(start, start + view.getUint32(start + 8, true));
}

async function shrink(texture, factor) {
  const image = texture.image;
  if (factor >= 1 || !image?.width) return;
  texture.image = await createImageBitmap(image, {
    resizeWidth: Math.max(1, Math.round(image.width * factor)),
    resizeHeight: Math.max(1, Math.round(image.height * factor)),
    resizeQuality: 'high',
  });
  image.close?.();
  texture.needsUpdate = true;
}

export async function loadMesh({ group, offset, textureScale, anisotropy, prepare, onProgress }) {
  const response = await fetch('data/mesh/manifest.json', { cache: 'no-cache' });
  if (!response.ok) throw new Error(`Kachelliste fehlt (HTTP ${response.status})`);
  const queue = (await response.json()).tiles.slice();
  const state = { done: 0, total: queue.length, failed: 0 };
  const loader = new GLTFLoader();

  async function worker() {
    for (let tile = queue.shift(); tile; tile = queue.shift()) {
      try {
        const res = await fetch(`data/mesh/${tile.file}?v=${tile.bytes}`);
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const { scene } = await loader.parseAsync(glbFromB3dm(await res.arrayBuffer()), '');
        const textures = [];
        scene.traverse((o) => {
          if (!o.isMesh) return;
          if (o.material.map) {
            o.material.map.anisotropy = anisotropy;
            textures.push(o.material.map);
          }
          prepare(o.material);
        });
        await Promise.all(textures.map((t) => shrink(t, textureScale)));
        // glTF (y oben, x Ost, z Süd) liegt bis auf eine Verschiebung schon im Weltsystem
        scene.position.copy(offset);
        scene.updateMatrixWorld(true);
        scene.traverse((o) => { o.matrixAutoUpdate = false; });
        group.add(scene);
      } catch (error) {
        state.failed++;
        console.warn('Kachel', tile.file, error);
      }
      state.done++;
      onProgress(state);
    }
  }
  onProgress(state);
  await Promise.all(Array.from({ length: CONCURRENT }, worker));
  return state;
}
