// Gemeinsame Szene: Wuppertal-Mesh (3D Tiles) + Gaussian Splat + Georeferenz.
//
// Koordinaten:
//   ENU   = lokales System des Mesh-Tilesets (x Ost, y Nord, z oben, Meter)
//   Welt  = three.js (x Ost, y oben, z Süd), Ursprung = Ankerpunkt in der Kreuzung
//   Splat = Rohkoordinaten der Splat-Datei
//   p_enu = scale * R(q) * p_splat + t
import * as THREE from 'three';
import { SparkRenderer, SplatMesh } from '@sparkjsdev/spark';
import { TilesRenderer } from '3d-tiles-renderer';
import proj4 from 'proj4';

export const Q_ENU_TO_WORLD = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), -Math.PI / 2);
const UTM32 = '+proj=utm +zone=32 +ellps=GRS80 +units=m +no_defs';

async function fetchOk(url) {
  const r = await fetch(url, { cache: 'no-cache' });
  if (!r.ok) throw new Error(`${url}: HTTP ${r.status}`);
  return r;
}

export function parseGeoref(j) {
  return {
    scale: j.scale,
    q: new THREE.Quaternion().fromArray(j.quaternion_xyzw).normalize(),
    t: new THREE.Vector3().fromArray(j.translation_enu),
  };
}

export async function createWorld({ renderer, scene, lod = true, useLocalGeoref = false, onProgress = () => {} }) {
  const cfg = await (await fetchOk('data/scene.json')).json();
  let georefJson = await (await fetchOk('data/georef.json')).json();
  if (useLocalGeoref) {
    try { georefJson = JSON.parse(localStorage.getItem('georef')) || georefJson; } catch { /* Speicher nicht verfügbar */ }
  }
  const [Ae, An, Au] = cfg.anchor_enu;

  const enuToWorld = (v) => new THREE.Vector3(v.x - Ae, v.z - Au, An - v.y);
  const worldToEnu = (v) => new THREE.Vector3(v.x + Ae, An - v.z, v.y + Au);

  const ecefFromEnu = new THREE.Matrix4().fromArray(cfg.ecef_from_enu_column_major);
  function enuToGeo(v) {
    const p = v.clone().applyMatrix4(ecefFromEnu);
    const a = 6378137, f = 1 / 298.257223563, e2 = f * (2 - f);
    const r = Math.hypot(p.x, p.y);
    let lat = Math.atan2(p.z, r * (1 - e2)), h = 0;
    for (let i = 0; i < 6; i++) {
      const N = a / Math.sqrt(1 - e2 * Math.sin(lat) ** 2);
      h = r / Math.cos(lat) - N;
      lat = Math.atan2(p.z, r * (1 - (e2 * N) / (N + h)));
    }
    const lon = (Math.atan2(p.y, p.x) * 180) / Math.PI;
    const latDeg = (lat * 180) / Math.PI;
    const [utmE, utmN] = proj4(UTM32, [lon, latDeg]);
    return { lat: latDeg, lon, h, utmE, utmN };
  }

  // Alles Geografische hängt an "root", damit der VR-Tischmodus es gemeinsam skalieren kann.
  const root = new THREE.Group();
  scene.add(root);

  // --- Mesh ------------------------------------------------------------------
  const maskTex = await new THREE.TextureLoader().loadAsync('data/' + cfg.mask.file);
  maskTex.flipY = false;
  maskTex.colorSpace = THREE.NoColorSpace;
  maskTex.generateMipmaps = false;
  maskTex.minFilter = THREE.LinearFilter;
  const m = cfg.mask;
  const uniforms = {
    uCutOn: { value: true },
    uRadius: { value: 0 }, // > 0: Mesh nur im Umkreis zeigen (Tischmodell)
    uCenter: { value: new THREE.Vector2(cfg.splat_center[0], cfg.splat_center[2]) },
    uWorldToSplat: { value: new THREE.Matrix4() },
    uMask: { value: maskTex },
    uMaskRect: { value: new THREE.Vector4(m.x0, m.z0, m.x1 - m.x0, m.z1 - m.z0) },
    uMaskY: { value: new THREE.Vector2(m.ytop, m.ybottom) },
  };

  // Schneidet das Mesh dort aus, wo der Splat die Szene ersetzt.
  function patchMaterial(mat) {
    mat.onBeforeCompile = (shader) => {
      Object.assign(shader.uniforms, uniforms);
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\nuniform mat4 uWorldToSplat;\nvarying vec3 vSplatPos;')
        .replace('#include <project_vertex>', '#include <project_vertex>\nvSplatPos = (uWorldToSplat * modelMatrix * vec4(transformed, 1.0)).xyz;');
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', `#include <common>
uniform bool uCutOn; uniform float uRadius; uniform vec2 uCenter; uniform sampler2D uMask; uniform vec4 uMaskRect; uniform vec2 uMaskY;
varying vec3 vSplatPos;`)
        .replace('#include <clipping_planes_fragment>', `#include <clipping_planes_fragment>
if (uRadius > 0.0 && distance(vSplatPos.xz, uCenter) > uRadius) discard;
if (uCutOn && vSplatPos.y > uMaskY.x && vSplatPos.y < uMaskY.y) {
  vec2 uv = (vSplatPos.xz - uMaskRect.xy) / uMaskRect.zw;
  if (all(greaterThan(uv, vec2(0.0))) && all(lessThan(uv, vec2(1.0))) && texture2D(uMask, uv).r > 0.5) discard;
}`);
    };
    mat.customProgramCacheKey = () => 'splat-cutout';
  }

  const meshStyle = { wireframe: false, opacity: 1 };
  function styleMaterial(mat) {
    mat.wireframe = meshStyle.wireframe;
    mat.color.set(meshStyle.wireframe ? 0xffc400 : 0xffffff);
    if (!mat.userData.map && mat.map) mat.userData.map = mat.map;
    mat.map = meshStyle.wireframe ? null : mat.userData.map || null;
    mat.transparent = meshStyle.opacity < 1;
    mat.opacity = meshStyle.opacity;
    mat.needsUpdate = true;
  }

  const tiles = new TilesRenderer(cfg.tileset);
  tiles.group.matrixAutoUpdate = false;
  // Der Stadtserver ist teils langsam: Zwischenstufen überspringen und weniger gleichzeitig laden.
  tiles.loadAncestors = false;
  tiles.loadSiblings = true;
  tiles.downloadQueue.maxJobsPerOrigin = 10;
  // Welt <- ENU <- ECEF. Direkt als Matrix, ohne Zerlegung: sonst gehen bei 6000 km Abstand Meter verloren.
  const worldFromEnu = new THREE.Matrix4().set(1, 0, 0, -Ae, 0, 0, 1, -Au, 0, -1, 0, An, 0, 0, 0, 1);
  // Die Matrix im Tileset ist auf 6 Stellen gerundet. Die Drehung wird exakt orthonormalisiert (sonst warnt der
  // Renderer bei jeder Kachel wegen ungleicher Skalierung); die Verschiebung hebt sich dabei exakt auf.
  const bx = new THREE.Vector3(), by = new THREE.Vector3(), bz = new THREE.Vector3();
  ecefFromEnu.extractBasis(bx, by, bz);
  bx.normalize();
  by.addScaledVector(bx, -by.dot(bx)).normalize();
  bz.crossVectors(bx, by);
  const rigid = new THREE.Matrix4().makeBasis(bx, by, bz).copyPosition(ecefFromEnu);
  tiles.group.matrix.copy(worldFromEnu).multiply(rigid.invert());
  tiles.addEventListener('load-model', ({ scene: model }) => {
    model.traverse((o) => {
      if (!o.isMesh) return;
      patchMaterial(o.material);
      styleMaterial(o.material);
    });
  });
  let meshError = null;
  tiles.addEventListener('load-error', (e) => { meshError = e.error?.message || String(e.error || 'Ladefehler'); console.warn('Mesh', e); });
  root.add(tiles.group);

  function setMeshStyle(patch) {
    Object.assign(meshStyle, patch);
    tiles.forEachLoadedModel((model) => model.traverse((o) => o.isMesh && styleMaterial(o.material)));
  }

  // --- Splat -----------------------------------------------------------------
  const spark = new SparkRenderer({ renderer });
  scene.add(spark);
  const splat = new SplatMesh({
    url: 'data/' + cfg.splat,
    lod,
    onProgress: (e) => e.total && onProgress(e.loaded / e.total),
  });
  root.add(splat);

  const georef = parseGeoref(georefJson);
  function applyGeoref() {
    splat.position.copy(enuToWorld(georef.t));
    splat.quaternion.copy(Q_ENU_TO_WORLD).multiply(georef.q);
    splat.scale.setScalar(georef.scale);
    splat.updateMatrixWorld(true);
  }
  applyGeoref();

  // --- Bodenhöhe (für Gehen und Teleport) -------------------------------------
  const g = cfg.ground;
  const heights = new Uint16Array(await (await fetchOk('data/' + g.file)).arrayBuffer());
  // x, z in Weltkoordinaten (ohne Tischmodus-Skalierung); null außerhalb des Rasters
  function groundAt(x, z) {
    const c = (x + Ae - g.e0) / g.res - 0.5, r = (An - z - g.n0) / g.res - 0.5;
    const c0 = Math.floor(c), r0 = Math.floor(r);
    if (c0 < 0 || r0 < 0 || c0 >= g.size - 1 || r0 >= g.size - 1) return null;
    const fc = c - c0, fr = r - r0, v = (i, j) => heights[j * g.size + i];
    const h = (v(c0, r0) * (1 - fc) + v(c0 + 1, r0) * fc) * (1 - fr) + (v(c0, r0 + 1) * (1 - fc) + v(c0 + 1, r0 + 1) * fc) * fr;
    return g.hmin + (h / 65535) * g.hrange - Au;
  }

  // Splat-Koordinate -> Weltkoordinate bei unskaliertem root
  function splatToWorld(x, y, z) {
    return new THREE.Vector3(x, y, z).multiplyScalar(georef.scale).applyQuaternion(splat.quaternion).add(splat.position);
  }

  // Pro Bild aufrufen (cameras: aktive Kameras, size: Auflösung je Auge)
  let activeCameras = [];
  const size = new THREE.Vector2();
  function update(cameras, resolution) {
    scene.updateMatrixWorld();
    uniforms.uWorldToSplat.value.copy(splat.matrixWorld).invert();
    for (const c of activeCameras) if (!cameras.includes(c)) tiles.deleteCamera(c);
    activeCameras = cameras;
    for (const c of cameras) {
      tiles.setCamera(c);
      if (resolution) tiles.setResolution(c, resolution.x, resolution.y);
      else tiles.setResolution(c, renderer.getDrawingBufferSize(size));
    }
    tiles.update();
  }

  function georefToJson(method) {
    const M = new THREE.Matrix4().compose(georef.t, georef.q, new THREE.Vector3().setScalar(georef.scale));
    const o = enuToGeo(georef.t);
    return {
      description: georefJson.description,
      method,
      scale: +georef.scale.toFixed(6),
      quaternion_xyzw: georef.q.toArray().map((v) => +v.toFixed(8)),
      translation_enu: georef.t.toArray().map((v) => +v.toFixed(3)),
      matrix_4x4_row_major: M.clone().transpose().toArray().map((v) => +v.toFixed(8)),
      splat_origin: {
        lat: +o.lat.toFixed(8), lon: +o.lon.toFixed(8), height_ellipsoid_m: +o.h.toFixed(3),
        utm32_e: +o.utmE.toFixed(3), utm32_n: +o.utmN.toFixed(3),
      },
    };
  }

  return {
    cfg, root, tiles, spark, splat, georef, georefJson, uniforms,
    applyGeoref, setMeshStyle, groundAt, splatToWorld, update, georefToJson,
    enuToWorld, worldToEnu, enuToGeo,
    get meshError() { return meshError; },
  };
}
