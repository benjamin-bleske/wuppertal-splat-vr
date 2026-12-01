// Verpackt die lokale Splat-Datei (.spz) so, dass CesiumJS sie ohne ion laden kann:
// SPZ Version 4 (ZSTD) -> SPZ Version 3 (gzip) -> GLB mit KHR_gaussian_splatting(_compression_spz_2).
// Die Attributströme werden unverändert übernommen, es wird nichts neu quantisiert.

const MAGIC = 0x5053474e; // "NGSP"

/**
 * @param {Uint8Array} file    SPZ Version 4
 * @param {(data: Uint8Array, size: number) => Uint8Array} zstd  Entpacker für einen ZSTD-Frame
 * @param {number} maxDegree   höchster Grad der Kugelflächenfunktionen (0 = nur Grundfarbe)
 * @returns {{ data: Uint8Array, numPoints: number, shDegree: number }} unkomprimiertes SPZ Version 3
 */
export function spz4ToSpz3(file, zstd, maxDegree = 0) {
  const view = new DataView(file.buffer, file.byteOffset, file.byteLength);
  if (file.length < 32 || view.getUint32(0, true) !== MAGIC || view.getUint32(4, true) !== 4) {
    throw new Error('Keine SPZ-Datei der Version 4');
  }
  const numPoints = view.getUint32(8, true);
  const [fileDegree, fractionalBits, flags, numStreams] = file.subarray(12, 16);
  const toc = view.getUint32(16, true);
  // Reduzieren ist nur auf Grad 0 vorgesehen: dann entfällt der letzte Strom komplett.
  const shDegree = maxDegree === 0 ? 0 : fileDegree;
  const streams = [];
  let offset = toc + numStreams * 16;
  const wanted = Math.min(numStreams, shDegree === 0 ? 5 : 6);
  for (let i = 0; i < wanted; i++) {
    const compressed = Number(view.getBigUint64(toc + i * 16, true));
    const size = Number(view.getBigUint64(toc + i * 16 + 8, true));
    if (offset + compressed > file.length) throw new Error('SPZ-Datei ist unvollständig');
    const out = zstd(file.subarray(offset, offset + compressed), size);
    if (out.length !== size) throw new Error(`SPZ-Strom ${i}: ${out.length} statt ${size} Byte`);
    streams.push(out);
    offset += compressed;
  }
  const data = new Uint8Array(16 + streams.reduce((a, s) => a + s.length, 0));
  const header = new DataView(data.buffer);
  header.setUint32(0, MAGIC, true);
  header.setUint32(4, 3, true);
  header.setUint32(8, numPoints, true);
  data.set([shDegree, fractionalBits, flags & 0x1, 0], 12);
  let p = 16;
  for (const s of streams) { data.set(s, p); p += s.length; }
  return { data, numPoints, shDegree };
}

/** GLB mit einem Gaussian-Splat-Primitiv, dessen Daten als SPZ (gzip) im Binärteil liegen. */
export function spzToGlb(spzGz, { numPoints, shDegree, min, max }) {
  const accessors = [];
  const attributes = {};
  const add = (name, type, componentType = 5126, extra = {}) => {
    attributes[name] = accessors.length;
    accessors.push({ componentType, count: numPoints, type, ...extra });
  };
  add('POSITION', 'VEC3', 5126, { min, max });
  add('COLOR_0', 'VEC4', 5121, { normalized: true });
  add('KHR_gaussian_splatting:SCALE', 'VEC3');
  add('KHR_gaussian_splatting:ROTATION', 'VEC4');
  for (let l = 1; l <= shDegree; l++) {
    for (let k = 0; k < 2 * l + 1; k++) add(`KHR_gaussian_splatting:SH_DEGREE_${l}_COEF_${k}`, 'VEC3');
  }
  const used = ['KHR_gaussian_splatting', 'KHR_gaussian_splatting_compression_spz_2'];
  const binLength = Math.ceil(spzGz.length / 4) * 4;
  const json = new TextEncoder().encode(JSON.stringify({
    asset: { version: '2.0' },
    extensionsUsed: used,
    extensionsRequired: used,
    buffers: [{ byteLength: binLength }],
    bufferViews: [{ buffer: 0, byteOffset: 0, byteLength: spzGz.length }],
    accessors,
    meshes: [{
      primitives: [{
        mode: 0,
        attributes,
        extensions: { KHR_gaussian_splatting: { extensions: { KHR_gaussian_splatting_compression_spz_2: { bufferView: 0 } } } },
      }],
    }],
    nodes: [{ mesh: 0 }],
    scenes: [{ nodes: [0] }],
    scene: 0,
  }));
  const jsonLength = Math.ceil(json.length / 4) * 4;
  const total = 12 + 8 + jsonLength + 8 + binLength;
  const glb = new Uint8Array(total);
  const v = new DataView(glb.buffer);
  v.setUint32(0, 0x46546c67, true); v.setUint32(4, 2, true); v.setUint32(8, total, true);
  v.setUint32(12, jsonLength, true); v.setUint32(16, 0x4e4f534a, true);
  glb.fill(0x20, 20, 20 + jsonLength); glb.set(json, 20);
  const b = 20 + jsonLength;
  v.setUint32(b, binLength, true); v.setUint32(b + 4, 0x004e4942, true);
  glb.set(spzGz, b + 8);
  return glb;
}
