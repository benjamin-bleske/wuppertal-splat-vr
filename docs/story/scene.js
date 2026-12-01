// CesiumJS-Szene ohne ion: Stadtmesh (3D Tiles), Splat, Grundfläche und Kamerasteuerung.
import { cameraFrame, wrap360, wrap180 } from './camera-path.js';
import { spz4ToSpz3, spzToGlb } from './splat-convert.js';

const Cesium = window.Cesium;
const { Cartesian2, Cartesian3, Matrix3, Matrix4, Math: CMath } = Cesium;

export const GROUND_HEIGHT = 142.5; // Ellipsoidhöhe des Bodens an der Kreuzung (nur für Hilfszwecke)
const FZSTD_URL = 'https://cdn.jsdelivr.net/npm/fzstd@0.1.1/esm/index.mjs';

async function fetchOk(url) {
  const r = await fetch(url, { cache: 'no-cache' });
  if (!r.ok) throw new Error(`${url}: HTTP ${r.status}`);
  return r;
}

export function createScene(container, { onStatus = () => {} } = {}) {
  // Es werden keine ion-Dienste benutzt; auch das in CesiumJS eingebaute Vorgabe-Token wird entfernt.
  Cesium.Ion.defaultAccessToken = '';
  const widget = new Cesium.CesiumWidget(container, {
    baseLayer: false,
    globe: false,
    skyBox: false,
    skyAtmosphere: false,
    contextOptions: { webgl: { preserveDrawingBuffer: true } },
  });
  const { scene, camera } = widget;
  scene.backgroundColor = Cesium.Color.fromCssColorString('#9fb4c7');
  scene.screenSpaceCameraController.enableInputs = false;
  widget.creditDisplay.addStaticCredit(new Cesium.Credit('3D-Mesh: Stadt Wuppertal', true));

  // --- Kamera ----------------------------------------------------------------
  let fovY = 60;
  function applyFov() {
    const c = scene.canvas;
    const aspect = c.clientWidth / Math.max(c.clientHeight, 1);
    const half = Math.tan(CMath.toRadians(fovY) / 2);
    // Cesium erwartet den Öffnungswinkel der längeren Bildseite.
    camera.frustum.fov = aspect > 1 ? 2 * Math.atan(half * aspect) : CMath.toRadians(fovY);
    camera.frustum.near = 0.2;
  }
  scene.preRender.addEventListener(applyFov);

  function setCamera(c) {
    fovY = c.fovY;
    const f = cameraFrame(c);
    camera.setView({
      destination: Cartesian3.fromArray(f.position),
      orientation: { direction: Cartesian3.fromArray(f.direction), up: Cartesian3.fromArray(f.up) },
    });
    applyFov();
    last = { ...c, heading: wrap360(c.heading), roll: wrap180(c.roll) };
    lastPosition = Cartesian3.clone(camera.positionWC);
    lastDirection = Cartesian3.clone(camera.directionWC);
  }

  // Zuletzt gesetzte Winkel merken: nahe pitch ±90° lassen sich heading und roll
  // nicht eindeutig aus der Matrix zurückrechnen.
  let last = null, lastPosition, lastDirection;
  function getCamera() {
    if (last && Cartesian3.equalsEpsilon(camera.positionWC, lastPosition, 0, 1e-6)
      && Cartesian3.equalsEpsilon(camera.directionWC, lastDirection, 0, 1e-9)) return { ...last, fovY };
    const g = Cesium.Cartographic.fromCartesian(camera.positionWC);
    return {
      lon: CMath.toDegrees(g.longitude), lat: CMath.toDegrees(g.latitude), height: g.height,
      heading: wrap360(CMath.toDegrees(camera.heading)),
      pitch: CMath.toDegrees(camera.pitch),
      roll: wrap180(CMath.toDegrees(camera.roll)),
      fovY,
    };
  }

  // --- Mesh und Splat ---------------------------------------------------------
  const state = { cfg: null, georef: null, mesh: null, splat: null, footprint: null, ecefFromSplat: null, cut: true, cutShader: null };

  async function load() {
    state.cfg = await (await fetchOk('../data/scene.json')).json();
    state.georef = await (await fetchOk('../data/georef.json')).json();
    state.ecefFromSplat = ecefFromSplat(state.cfg, state.georef);
    const mask = await loadMask('../data/' + state.cfg.mask.file);
    state.footprint = createFootprint(mask);
    onStatus('mesh', 'Mesh wird geladen …');
    state.cutShader = createCutShader(mask);
    state.mesh = await Cesium.Cesium3DTileset.fromUrl(state.cfg.tileset, {
      // Bewusst ohne skipLevelOfDetail: bei diesem Mesh überlagern sich sonst grobe und feine Stufen.
      maximumScreenSpaceError: 16,
      customShader: state.cutShader,
    });
    scene.primitives.add(state.mesh);
    state.mesh.loadProgress.addEventListener((pending, processing) => {
      const k = pending + processing;
      onStatus('mesh', k ? `Mesh: ${k} Kacheln offen` : '');
    });
    state.mesh.tileFailed.addEventListener((e) => onStatus('mesh', `Mesh-Kachel fehlgeschlagen: ${e.message}`));
  }

  // Splat-Rohkoordinaten -> ECEF, identisch zur Rechnung im Hauptviewer (orthonormalisierte Tileset-Matrix).
  function ecefFromSplat(cfg, georef) {
    const raw = Matrix4.fromColumnMajorArray(cfg.ecef_from_enu_column_major);
    const column = (i) => { const c = Matrix4.getColumn(raw, i, new Cesium.Cartesian4()); return new Cartesian3(c.x, c.y, c.z); };
    const x = Cartesian3.normalize(column(0), new Cartesian3());
    const y = column(1);
    Cartesian3.subtract(y, Cartesian3.multiplyByScalar(x, Cartesian3.dot(x, y), new Cartesian3()), y);
    Cartesian3.normalize(y, y);
    const z = Cartesian3.cross(x, y, new Cartesian3());
    const t = column(3);
    const rigid = new Matrix4(x.x, y.x, z.x, t.x, x.y, y.y, z.y, t.y, x.z, y.z, z.z, t.z, 0, 0, 0, 1);
    const q = Cesium.Quaternion.normalize(Cesium.Quaternion.unpack(georef.quaternion_xyzw), new Cesium.Quaternion());
    const s = georef.scale;
    const enuFromSplat = Matrix4.fromTranslationQuaternionRotationScale(
      Cartesian3.fromArray(georef.translation_enu), q, new Cartesian3(s, s, s));
    return Matrix4.multiply(rigid, enuFromSplat, new Matrix4());
  }

  async function loadMask(url) {
    const bitmap = await createImageBitmap(await (await fetchOk(url)).blob(), { colorSpaceConversion: 'none' });
    const c = document.createElement('canvas');
    c.width = bitmap.width; c.height = bitmap.height;
    const ctx = c.getContext('2d', { willReadFrequently: true });
    ctx.drawImage(bitmap, 0, 0);
    return ctx.getImageData(0, 0, c.width, c.height);
  }

  // Blendet das Mesh dort aus, wo der Splat die Szene ersetzt (wie im Hauptviewer).
  function createCutShader(mask) {
    const m = state.cfg.mask;
    const U = Cesium.UniformType;
    const shader = new Cesium.CustomShader({
      uniforms: {
        u_cut: { type: U.BOOL, value: false },
        u_splatFromEye: { type: U.MAT4, value: Matrix4.clone(Matrix4.IDENTITY) },
        u_rect: { type: U.VEC4, value: new Cesium.Cartesian4(m.x0, m.z0, m.x1 - m.x0, m.z1 - m.z0) },
        u_y: { type: U.VEC2, value: new Cartesian2(m.ytop, m.ybottom) },
        u_mask: {
          type: U.SAMPLER_2D,
          value: new Cesium.TextureUniform({
            typedArray: new Uint8Array(mask.data.buffer.slice(0)), width: mask.width, height: mask.height, repeat: false,
          }),
        },
      },
      fragmentShaderText: `
        void fragmentMain(FragmentInput fsInput, inout czm_modelMaterial material) {
          if (!u_cut) return;
          vec3 p = (u_splatFromEye * vec4(fsInput.attributes.positionEC, 1.0)).xyz;
          if (p.y <= u_y.x || p.y >= u_y.y) return;
          vec2 uv = (p.xz - u_rect.xy) / u_rect.zw;
          if (all(greaterThan(uv, vec2(0.0))) && all(lessThan(uv, vec2(1.0))) && texture(u_mask, uv).r > 0.5) discard;
        }`,
    });
    const splatFromWorld = Matrix4.inverse(state.ecefFromSplat, new Matrix4());
    const result = new Matrix4();
    scene.preRender.addEventListener(() => {
      // Mit doppelter Genauigkeit auf der CPU verkettet, damit die Grenze nicht zittert.
      shader.setUniform('u_splatFromEye', Matrix4.multiply(splatFromWorld, camera.inverseViewMatrix, result));
      shader.setUniform('u_cut', cutActive());
    });
    return shader;
  }

  const cutActive = () => state.cut && !!state.splat && state.splat.show && !picking;

  function createFootprint(mask) {
    const { width: w, height: h, data } = mask;
    const m = state.cfg.mask;
    const on = (i, j) => i >= 0 && j >= 0 && i < w && j < h && data[(j * w + i) * 4] > 127;
    const y = state.cfg.splat_center[1];
    const point = (i, j) => {
      const p = new Cartesian3(m.x0 + (i / w) * (m.x1 - m.x0), y, m.z0 + (j / h) * (m.z1 - m.z0));
      const g = Cesium.Cartographic.fromCartesian(Matrix4.multiplyByPoint(state.ecefFromSplat, p, new Cartesian3()));
      return Cartesian3.fromRadians(g.longitude, g.latitude, g.height + 0.3);
    };
    // Randkanten der Maske, zu geraden Stücken zusammengefasst
    const segments = [];
    const scan = (outer, inner, edge, make) => {
      for (let a = 0; a <= outer; a++) {
        let start = null;
        for (let b = 0; b <= inner; b++) {
          const isEdge = b < inner && edge(a, b);
          if (isEdge && start === null) start = b;
          if (!isEdge && start !== null) { segments.push(make(a, start, b)); start = null; }
        }
      }
    };
    scan(h, w, (j, i) => on(i, j) !== on(i, j - 1), (j, a, b) => [point(a, j), point(b, j)]);
    scan(w, h, (i, j) => on(i, j) !== on(i - 1, j), (i, a, b) => [point(i, a), point(i, b)]);
    // Auch dort sichtbar (gedimmt), wo das Mesh die Linie verdeckt.
    const color = Cesium.Color.fromCssColorString('#ff9f1a');
    const paint = (c) => ({ color: Cesium.ColorGeometryInstanceAttribute.fromColor(c) });
    return scene.primitives.add(new Cesium.Primitive({
      geometryInstances: segments.map((positions) => new Cesium.GeometryInstance({
        geometry: new Cesium.PolylineGeometry({
          positions, width: 2, arcType: Cesium.ArcType.NONE, vertexFormat: Cesium.PolylineColorAppearance.VERTEX_FORMAT,
        }),
        attributes: { ...paint(color), depthFailColor: Cesium.ColorGeometryInstanceAttribute.fromColor(color.withAlpha(0.45)) },
      })),
      appearance: new Cesium.PolylineColorAppearance(),
      depthFailAppearance: new Cesium.PolylineColorAppearance(),
      allowPicking: false,
    }));
  }

  let splatPromise = null;
  function loadSplat() {
    splatPromise ||= buildSplat().catch((e) => { splatPromise = null; throw e; });
    return splatPromise;
  }

  async function buildSplat() {
    if (!window.CompressionStream) throw new Error('Dieser Browser kann nicht gzip-komprimieren (CompressionStream fehlt).');
    onStatus('splat', 'Splat: Datei wird geladen …');
    const response = await fetchOk('../data/' + state.cfg.splat);
    const file = new Uint8Array(await response.arrayBuffer());
    onStatus('splat', 'Splat wird umgewandelt …');
    const { decompress } = await import(FZSTD_URL);
    const spz = spz4ToSpz3(file, (d, n) => decompress(d, new Uint8Array(n)), 0);
    const gz = new Uint8Array(await new Response(
      new Blob([spz.data]).stream().pipeThrough(new CompressionStream('gzip'))).arrayBuffer());

    // glTF ist Y-oben; CesiumJS dreht Splats beim Laden nach Z-oben. Die Kachelmatrix hebt das wieder auf.
    const yUpToZUp = Cesium.Axis.Y_UP_TO_Z_UP;
    const transform = Matrix4.multiply(state.ecefFromSplat, Matrix4.inverseTransformation(yUpToZUp, new Matrix4()), new Matrix4());
    const [cx, cy, cz] = state.cfg.splat_center;
    const half = 60; // großzügige Hülle in Splat-Einheiten
    const center = Matrix4.multiplyByPoint(yUpToZUp, new Cartesian3(cx, cy, cz), new Cartesian3());
    const glb = spzToGlb(gz, {
      numPoints: spz.numPoints, shDegree: spz.shDegree,
      min: [cx - half, cy - half, cz - half], max: [cx + half, cy + half, cz + half],
    });
    const glbUrl = URL.createObjectURL(new Blob([glb], { type: 'model/gltf-binary' }));
    const used = ['KHR_gaussian_splatting', 'KHR_gaussian_splatting_compression_spz_2'];
    const tilesetUrl = URL.createObjectURL(new Blob([JSON.stringify({
      asset: { version: '1.1' },
      extensionsUsed: ['3DTILES_content_gltf'],
      extensions: { '3DTILES_content_gltf': { extensionsUsed: used, extensionsRequired: used } },
      geometricError: 1000,
      root: {
        transform: Matrix4.toArray(transform),
        boundingVolume: { box: [center.x, center.y, center.z, half, 0, 0, 0, half, 0, 0, 0, half] },
        geometricError: 0,
        refine: 'ADD',
        content: { uri: glbUrl },
      },
    })], { type: 'application/json' }));
    onStatus('splat', 'Splat wird dekodiert …');
    const tileset = await Cesium.Cesium3DTileset.fromUrl(tilesetUrl);
    scene.primitives.add(tileset);
    state.splat = tileset;
    await new Promise((resolve, reject) => {
      const done = () => { cleanup(); resolve(); };
      const off1 = tileset.initialTilesLoaded.addEventListener(done);
      const off2 = tileset.tileFailed.addEventListener((e) => { cleanup(); reject(new Error(e.message)); });
      const cleanup = () => { off1(); off2(); URL.revokeObjectURL(glbUrl); URL.revokeObjectURL(tilesetUrl); };
    });
    onStatus('splat', '');
    return { numPoints: spz.numPoints };
  }

  // --- Punkt im Raum bestimmen -------------------------------------------------
  let picking = false;
  /** Liefert {point, source} zu einer Bildschirmposition oder null. */
  function pickAt(windowPosition, { render = true } = {}) {
    // Für den Treffer kurz Splat und Ausschnitt abschalten, damit die Mesh-Oberfläche getroffen wird.
    const splatShown = state.splat?.show;
    const linesShown = state.footprint?.show;
    picking = true;
    if (render) {
      if (state.splat) state.splat.show = false;
      if (state.footprint) state.footprint.show = false;
      widget.render();
    }
    let p = scene.pickPositionSupported ? scene.pickPosition(windowPosition) : undefined;
    let source = 'mesh';
    picking = false;
    if (render) {
      if (state.splat) state.splat.show = splatShown;
      if (state.footprint) state.footprint.show = linesShown;
      widget.render();
    }
    if (!p) {
      const ray = camera.getPickRay(windowPosition);
      const e = Cesium.Ellipsoid.WGS84.radii;
      const ground = new Cesium.Ellipsoid(e.x + GROUND_HEIGHT, e.y + GROUND_HEIGHT, e.z + GROUND_HEIGHT);
      const hit = ray && Cesium.IntersectionTests.rayEllipsoid(ray, ground);
      if (!hit || hit.start <= 0 || hit.start > 5000) return null;
      p = Cesium.Ray.getPoint(ray, hit.start);
      source = 'bodenebene';
    }
    const g = Cesium.Cartographic.fromCartesian(p);
    return { point: { lon: CMath.toDegrees(g.longitude), lat: CMath.toDegrees(g.latitude), height: g.height }, source };
  }

  let marker = null;
  const markers = scene.primitives.add(new Cesium.PointPrimitiveCollection());
  function showTarget(target) {
    markers.removeAll();
    marker = null;
    if (!target) return;
    marker = markers.add({
      position: Cartesian3.fromDegrees(target.lon, target.lat, target.height),
      pixelSize: 12, color: Cesium.Color.fromCssColorString('#ff3b6b'),
      outlineColor: Cesium.Color.WHITE, outlineWidth: 2,
      disableDepthTestDistance: Number.POSITIVE_INFINITY,
    });
  }

  // --- Steuerung ---------------------------------------------------------------
  const controls = createControls();
  function createControls() {
    const canvas = scene.canvas;
    const api = { enabled: true, onClick: null };
    const keys = new Set();
    let drag = null;

    const local = (e) => { const r = canvas.getBoundingClientRect(); return new Cartesian2(e.clientX - r.left, e.clientY - r.top); };
    const pivotAt = (pos) => {
      const hit = pickAt(pos, { render: false });
      if (hit) return Cartesian3.fromDegrees(hit.point.lon, hit.point.lat, hit.point.height);
      return Cartesian3.add(camera.positionWC, Cartesian3.multiplyByScalar(camera.directionWC, 40, new Cartesian3()), new Cartesian3());
    };
    const upAt = (p) => Cesium.Ellipsoid.WGS84.geodeticSurfaceNormal(p, new Cartesian3());
    const change = (patch) => setCamera({ ...getCamera(), ...patch });
    const geo = (p) => {
      const g = Cesium.Cartographic.fromCartesian(p);
      return { lon: CMath.toDegrees(g.longitude), lat: CMath.toDegrees(g.latitude), height: g.height };
    };
    const clampPitch = (p) => Math.min(89.9, Math.max(-89.9, p));

    function look(dx, dy) {
      const c = getCamera();
      const k = c.fovY / canvas.clientHeight;
      // gleiche Richtung wie im 3D-Viewer: nach rechts ziehen dreht nach rechts, nach unten ziehen blickt nach unten
      change({ heading: c.heading + dx * k, pitch: clampPitch(c.pitch - dy * k) });
    }

    function orbit(pivot, dx, dy) {
      const c = getCamera();
      const dHeading = dx * 0.3;
      const dPitch = clampPitch(c.pitch - dy * 0.3) - c.pitch;
      const offset = Cartesian3.subtract(camera.positionWC, pivot, new Cartesian3());
      const rotate = (axis, angle) => Matrix3.multiplyByVector(
        Matrix3.fromQuaternion(Cesium.Quaternion.fromAxisAngle(axis, angle)), offset, offset);
      const up = upAt(pivot);
      const level = cameraFrame({ ...c, roll: 0 });
      // pitch: Drehung um die waagerechte Querachse, heading: Drehung um die Senkrechte (im Uhrzeigersinn)
      rotate(Cartesian3.fromArray(level.right), CMath.toRadians(dPitch));
      rotate(up, -CMath.toRadians(dHeading));
      change({ ...geo(Cartesian3.add(pivot, offset, new Cartesian3())), heading: c.heading + dHeading, pitch: c.pitch + dPitch });
    }

    function moveBy(vector) {
      change(geo(Cartesian3.add(camera.positionWC, vector, new Cartesian3())));
    }

    canvas.addEventListener('contextmenu', (e) => e.preventDefault());
    canvas.addEventListener('pointerdown', (e) => {
      document.activeElement?.blur?.();
      if (!api.enabled) return;
      const pos = local(e);
      const mode = e.button === 1 ? 'pan' : e.button === 2 || e.shiftKey ? 'orbit' : 'look';
      const pivot = mode === 'look' ? null : pivotAt(pos);
      drag = { mode, pivot, x: e.clientX, y: e.clientY, travel: 0, button: e.button };
      canvas.setPointerCapture(e.pointerId);
      e.preventDefault();
    });
    canvas.addEventListener('pointermove', (e) => {
      if (!drag) return;
      const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
      drag.x = e.clientX; drag.y = e.clientY;
      drag.travel += Math.abs(dx) + Math.abs(dy);
      if (drag.travel < 4) return;
      if (drag.mode === 'look') look(dx, dy);
      else if (drag.mode === 'orbit') orbit(drag.pivot, dx, dy);
      else {
        const d = Cartesian3.distance(camera.positionWC, drag.pivot);
        const k = (2 * d * Math.tan(CMath.toRadians(fovY) / 2)) / canvas.clientHeight;
        const v = Cartesian3.multiplyByScalar(camera.rightWC, -dx * k, new Cartesian3());
        moveBy(Cartesian3.add(v, Cartesian3.multiplyByScalar(camera.upWC, dy * k, new Cartesian3()), v));
      }
    });
    canvas.addEventListener('pointerup', (e) => {
      if (drag && drag.travel < 4 && drag.button === 0) api.onClick?.(local(e));
      drag = null;
    });
    canvas.addEventListener('pointercancel', () => { drag = null; });
    canvas.addEventListener('wheel', (e) => {
      e.preventDefault();
      if (!api.enabled) return;
      const pivot = pivotAt(local(e));
      const delta = Math.max(-300, Math.min(300, e.deltaY * (e.deltaMode ? 30 : 1)));
      const k = 1 - Math.pow(1.0015, delta);
      const v = Cartesian3.subtract(pivot, camera.positionWC, new Cartesian3());
      if (k > 0 && Cartesian3.magnitude(v) < 1) return;
      moveBy(Cartesian3.multiplyByScalar(v, k, v));
    }, { passive: false });

    const typing = () => /^(INPUT|TEXTAREA|SELECT|BUTTON)$/.test(document.activeElement?.tagName || '');
    addEventListener('keydown', (e) => {
      if (e.metaKey || e.ctrlKey || e.altKey || typing()) return;
      keys.add(e.code);
      if (e.code.startsWith('Arrow')) e.preventDefault();
    });
    addEventListener('keyup', (e) => keys.delete(e.code));
    addEventListener('blur', () => keys.clear());

    let previous = performance.now();
    scene.preUpdate.addEventListener(() => {
      const now = performance.now();
      const dt = Math.min((now - previous) / 1000, 0.1);
      previous = now;
      if (!api.enabled || !keys.size || typing()) return;
      const axis = (plus, minus) => (keys.has(plus) ? 1 : 0) - (keys.has(minus) ? 1 : 0);
      const c = getCamera();
      const patch = {};
      const turn = axis('ArrowRight', 'ArrowLeft'), tilt = axis('ArrowUp', 'ArrowDown'), roll = axis('KeyC', 'KeyZ');
      if (turn) patch.heading = c.heading + turn * 45 * dt;
      if (tilt) patch.pitch = clampPitch(c.pitch + tilt * 30 * dt);
      if (roll) patch.roll = c.roll + roll * 20 * dt;
      if (keys.has('KeyX')) patch.roll = 0;
      const f = axis('KeyW', 'KeyS'), r = axis('KeyD', 'KeyA'), u = axis('KeyE', 'KeyQ');
      if (f || r || u) {
        const step = (keys.has('ShiftLeft') || keys.has('ShiftRight') ? 60 : 15) * dt;
        const level = cameraFrame({ ...c, pitch: 0, roll: 0 });
        const up = upAt(camera.positionWC);
        const p = Cartesian3.clone(camera.positionWC);
        const add = (v, k) => Cartesian3.add(p, Cartesian3.multiplyByScalar(v, k * step, new Cartesian3()), p);
        add(Cartesian3.fromArray(level.direction), f);
        add(Cartesian3.fromArray(level.right), r);
        add(up, u);
        Object.assign(patch, geo(p));
      }
      if (Object.keys(patch).length) setCamera({ ...c, ...patch });
    });
    return api;
  }

  /** Kleines Vorschaubild der aktuellen Ansicht (ohne Zielmarke und Grundfläche). */
  function thumbnail() {
    const m = markers.show, f = state.footprint?.show;
    markers.show = false;
    if (state.footprint) state.footprint.show = false;
    widget.render();
    const source = scene.canvas;
    const c = document.createElement('canvas');
    c.width = 192;
    c.height = Math.max(1, Math.round((192 * source.height) / source.width));
    c.getContext('2d').drawImage(source, 0, 0, c.width, c.height);
    markers.show = m;
    if (state.footprint) state.footprint.show = f;
    return c.toDataURL('image/jpeg', 0.7);
  }

  /** Wartet, bis alle für die Ansicht nötigen Kacheln da sind (höchstens timeoutMs). */
  function settled(timeoutMs = 30000) {
    return new Promise((resolve) => {
      const start = performance.now();
      let calm = 0;
      const off = scene.postRender.addEventListener(() => {
        const sets = [state.mesh, state.splat].filter((s) => s && s.show);
        calm = sets.every((s) => s.tilesLoaded) ? calm + 1 : 0;
        const timedOut = performance.now() - start > timeoutMs;
        if (calm >= 5 || timedOut) { off(); setTimeout(() => resolve(!timedOut)); }
      });
    });
  }

  return {
    widget, scene, state, load, loadSplat, setCamera, getCamera, pickAt, showTarget, thumbnail, settled, controls,
    markers, applyFov,
  };
}
