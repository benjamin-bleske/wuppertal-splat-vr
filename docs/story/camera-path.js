// Format "wupp-story" Version 1: Prüfung und flüssige Kamerafahrt.
// Reines ES-Modul ohne Abhängigkeiten (Browser und Node).
//
//   const path = createCameraPath(story);      // wirft bei ungültiger Story
//   const cam = path.sample(t);                // t in Sekunden, 0 .. path.duration
//   const { position, direction, up, right } = cameraFrame(cam);   // ECEF
//
// Zeitverlauf: Folie 0 wird holdSeconds lang gehalten, danach für jede weitere Folie i:
// Übergang von i-1 nach i (Dauer = transitionSeconds der Folie i), dann Halten von Folie i.
// transitionSeconds der ersten Folie wird ignoriert.
//
// Interpolation: Quintische Hermite-Segmente (Beschleunigung an jeder Folie 0, dadurch
// Position, Geschwindigkeit und Beschleunigung stetig). Bei holdSeconds > 0 sowie am Anfang
// und Ende steht die Kamera (weiches Aus- und Anschwingen). Folien mit holdSeconds = 0
// werden durchflogen. transitionSeconds = 0 ist ein harter Schnitt.
// Position wird im kartesischen ECEF-System interpoliert, Winkel auf dem kürzesten Drehweg.

const A = 6378137;
const F = 1 / 298.257223563;
const E2 = F * (2 - F);
const RAD = Math.PI / 180;

export const CAMERA_KEYS = ['lon', 'lat', 'height', 'heading', 'pitch', 'roll', 'fovY'];

// --- Prüfung -----------------------------------------------------------------

const isNum = (v) => typeof v === 'number' && Number.isFinite(v);
const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);

function checkRange(errors, where, value, min, max) {
  if (!isNum(value)) errors.push(`${where}: Zahl erwartet`);
  else if (value < min || value > max) errors.push(`${where}: ${value} liegt außerhalb ${min} .. ${max}`);
}

function checkPoint(errors, where, p) {
  checkRange(errors, `${where}.lon`, p.lon, -180, 180);
  checkRange(errors, `${where}.lat`, p.lat, -90, 90);
  checkRange(errors, `${where}.height`, p.height, -12000, 1e7);
}

/** Liefert eine Liste von Fehlermeldungen; leer = gültig. */
export function validateStory(story) {
  const errors = [];
  if (!isObj(story)) return ['Story: Objekt erwartet'];
  if (story.format !== 'wupp-story') errors.push('format: "wupp-story" erwartet');
  if (story.version !== 1) errors.push('version: 1 erwartet');
  if (!Array.isArray(story.slides)) return [...errors, 'slides: Liste erwartet'];
  const ids = new Set();
  story.slides.forEach((s, i) => {
    const w = `slides[${i}]`;
    if (!isObj(s)) { errors.push(`${w}: Objekt erwartet`); return; }
    if (typeof s.id !== 'string' || !s.id) errors.push(`${w}.id: nicht leerer Text erwartet`);
    else if (ids.has(s.id)) errors.push(`${w}.id: "${s.id}" ist doppelt`);
    else ids.add(s.id);
    if (typeof s.title !== 'string') errors.push(`${w}.title: Text erwartet`);
    if (typeof s.note !== 'string') errors.push(`${w}.note: Text erwartet`);
    if (!isObj(s.camera)) errors.push(`${w}.camera: Objekt erwartet`);
    else {
      checkPoint(errors, `${w}.camera`, s.camera);
      checkRange(errors, `${w}.camera.heading`, s.camera.heading, -360, 360);
      checkRange(errors, `${w}.camera.pitch`, s.camera.pitch, -90, 90);
      checkRange(errors, `${w}.camera.roll`, s.camera.roll, -360, 360);
      checkRange(errors, `${w}.camera.fovY`, s.camera.fovY, 1, 170);
    }
    if (s.target !== null) {
      if (!isObj(s.target)) errors.push(`${w}.target: Objekt oder null erwartet`);
      else checkPoint(errors, `${w}.target`, s.target);
    }
    checkRange(errors, `${w}.transitionSeconds`, s.transitionSeconds, 0, 3600);
    checkRange(errors, `${w}.holdSeconds`, s.holdSeconds, 0, 3600);
    if (s.data !== undefined) {
      if (!isObj(s.data)) errors.push(`${w}.data: Objekt erwartet`);
      else {
        for (const k of ['parcels', 'signs', 'trees']) {
          if (s.data[k] !== undefined && typeof s.data[k] !== 'boolean') errors.push(`${w}.data.${k}: true oder false erwartet`);
        }
        if (s.data.info != null && typeof s.data.info !== 'string') errors.push(`${w}.data.info: Text oder null erwartet`);
      }
    }
  });
  return errors;
}

// --- Geodäsie (WGS84) ----------------------------------------------------------

export function geodeticToEcef({ lon, lat, height }) {
  const la = lat * RAD, lo = lon * RAD;
  const N = A / Math.sqrt(1 - E2 * Math.sin(la) ** 2);
  return [
    (N + height) * Math.cos(la) * Math.cos(lo),
    (N + height) * Math.cos(la) * Math.sin(lo),
    (N * (1 - E2) + height) * Math.sin(la),
  ];
}

export function ecefToGeodetic([x, y, z]) {
  const r = Math.hypot(x, y);
  let lat = Math.atan2(z, r * (1 - E2));
  for (let i = 0; i < 8; i++) {
    const N = A / Math.sqrt(1 - E2 * Math.sin(lat) ** 2);
    lat = Math.atan2(z + E2 * N * Math.sin(lat), r);
  }
  const s = Math.sin(lat);
  // auch an den Polen stabil
  const height = r * Math.cos(lat) + z * s - A * Math.sqrt(1 - E2 * s * s);
  return { lon: Math.atan2(y, x) / RAD, lat: lat / RAD, height };
}

/** Ost-, Nord- und Hoch-Achse (ECEF) an einem Ort. */
export function enuAxes(lon, lat) {
  const la = lat * RAD, lo = lon * RAD;
  return {
    east: [-Math.sin(lo), Math.cos(lo), 0],
    north: [-Math.sin(la) * Math.cos(lo), -Math.sin(la) * Math.sin(lo), Math.cos(la)],
    up: [Math.cos(la) * Math.cos(lo), Math.cos(la) * Math.sin(lo), Math.sin(la)],
  };
}

/**
 * Kamera als ECEF-Vektoren: position, direction (Blickrichtung), up, right.
 * Gleiche Konvention wie CesiumJS: heading ab Nord im Uhrzeigersinn, pitch negativ = nach unten,
 * roll positiv = Kamera dreht im Uhrzeigersinn um die Blickachse (rechter Bildrand sinkt).
 */
export function cameraFrame(camera) {
  const h = camera.heading * RAD, p = camera.pitch * RAD, r = camera.roll * RAD;
  const f = [Math.sin(h) * Math.cos(p), Math.cos(h) * Math.cos(p), Math.sin(p)];
  const r0 = [Math.cos(h), -Math.sin(h), 0];
  const u0 = [-Math.sin(h) * Math.sin(p), -Math.cos(h) * Math.sin(p), Math.cos(p)];
  const right = r0.map((v, i) => v * Math.cos(r) - u0[i] * Math.sin(r));
  const up = u0.map((v, i) => v * Math.cos(r) + r0[i] * Math.sin(r));
  const { east, north, up: zenith } = enuAxes(camera.lon, camera.lat);
  const toEcef = (v) => [0, 1, 2].map((i) => east[i] * v[0] + north[i] * v[1] + zenith[i] * v[2]);
  return { position: geodeticToEcef(camera), direction: toEcef(f), up: toEcef(up), right: toEcef(right) };
}

/** heading/pitch, mit denen eine Kamera am Ort "from" auf den Punkt "to" blickt. */
export function lookAtAngles(from, to) {
  const a = geodeticToEcef(from), b = geodeticToEcef(to);
  const d = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
  const { east, north, up } = enuAxes(from.lon, from.lat);
  const dot = (u) => u[0] * d[0] + u[1] * d[1] + u[2] * d[2];
  const e = dot(east), n = dot(north), z = dot(up);
  return { heading: wrap360(Math.atan2(e, n) / RAD), pitch: Math.atan2(z, Math.hypot(e, n)) / RAD };
}

export const wrap360 = (a) => ((a % 360) + 360) % 360;
export const wrap180 = (a) => wrap360(a + 180) - 180;

// --- Interpolation -----------------------------------------------------------

// Quintisches Hermite-Segment mit Beschleunigung 0 an beiden Enden.
// m0, m1: Geschwindigkeit an den Enden, bereits mit der Segmentdauer multipliziert.
function quintic(p0, p1, m0, m1, s) {
  const s3 = s * s * s, s4 = s3 * s, s5 = s4 * s;
  const b = 10 * s3 - 15 * s4 + 6 * s5;
  return p0 + (p1 - p0) * b + m0 * (s - 6 * s3 + 8 * s4 - 3 * s5) + m1 * (-4 * s3 + 7 * s4 - 3 * s5);
}

// Begrenzung der Knotengeschwindigkeit relativ zur langsameren Nachbarstrecke (verhindert Überschwingen).
const LIMIT = 1.5;

function scalarVelocity(d1, d2, h1, h2) {
  if (d1 * d2 <= 0) return 0;
  const v = (h2 * d1 + h1 * d2) / (h1 + h2);
  return Math.sign(v) * Math.min(Math.abs(v), LIMIT * Math.min(Math.abs(d1), Math.abs(d2)));
}

function vectorVelocity(d1, d2, h1, h2) {
  const slow = Math.min(Math.hypot(...d1), Math.hypot(...d2));
  if (slow < 1e-9) return [0, 0, 0];
  const v = d1.map((x, i) => (h2 * x + h1 * d2[i]) / (h1 + h2));
  const len = Math.hypot(...v);
  const k = len > LIMIT * slow ? (LIMIT * slow) / len : 1;
  return v.map((x) => x * k);
}

const SCALARS = ['heading', 'pitch', 'roll', 'fovY'];

export function createCameraPath(story) {
  const errors = validateStory(story);
  if (errors.length) throw new Error('Ungültige Story:\n' + errors.join('\n'));
  const slides = story.slides;
  const n = slides.length;
  if (!n) throw new Error('Die Story enthält keine Folien.');

  // Zeitpunkte
  const times = [];
  let t = 0;
  slides.forEach((s, i) => {
    if (i) t += s.transitionSeconds;
    const arrive = t;
    t += s.holdSeconds;
    times.push({ id: s.id, arrive, depart: t });
  });
  const duration = t;

  // Stützpunkte; Winkel fortlaufend abwickeln (kürzester Drehweg)
  const keys = slides.map((s) => ({
    position: geodeticToEcef(s.camera),
    heading: s.camera.heading, pitch: s.camera.pitch, roll: s.camera.roll, fovY: s.camera.fovY,
  }));
  for (let i = 1; i < n; i++) {
    for (const k of ['heading', 'roll']) keys[i][k] = keys[i - 1][k] + wrap180(keys[i][k] - keys[i - 1][k]);
  }

  // Geschwindigkeiten an den Stützpunkten; 0, wo die Kamera steht oder geschnitten wird
  keys.forEach((key, i) => {
    const stop = i === 0 || i === n - 1 || slides[i].holdSeconds > 0
      || slides[i].transitionSeconds === 0 || slides[i + 1].transitionSeconds === 0;
    key.v = { position: [0, 0, 0], heading: 0, pitch: 0, roll: 0, fovY: 0 };
    if (stop) return;
    const prev = keys[i - 1], next = keys[i + 1];
    const h1 = slides[i].transitionSeconds, h2 = slides[i + 1].transitionSeconds;
    key.v.position = vectorVelocity(
      key.position.map((x, k) => (x - prev.position[k]) / h1),
      next.position.map((x, k) => (x - key.position[k]) / h2), h1, h2);
    for (const c of SCALARS) key.v[c] = scalarVelocity((key[c] - prev[c]) / h1, (next[c] - key[c]) / h2, h1, h2);
  });

  const held = (i, time, phase) => ({
    ...Object.fromEntries(CAMERA_KEYS.map((k) => [k, slides[i].camera[k]])),
    heading: wrap360(slides[i].camera.heading),
    roll: wrap180(slides[i].camera.roll),
    time, slideIndex: i, phase, progress: 0,
  });

  /** Interpolierte Kamera zum Zeitpunkt time (Sekunden, wird auf 0 .. duration begrenzt). */
  function sample(time) {
    if (!Number.isFinite(time)) throw new Error('sample: Zeit muss eine Zahl sein');
    const tt = Math.min(Math.max(time, 0), duration);
    let i = n - 1;
    while (i > 0 && times[i].arrive > tt) i--;
    if (i === n - 1 || tt <= times[i].depart) return held(i, tt, 'hold');
    const h = slides[i + 1].transitionSeconds;
    const s = (tt - times[i].depart) / h;
    const a = keys[i], b = keys[i + 1];
    const position = [0, 1, 2].map((k) => quintic(a.position[k], b.position[k], a.v.position[k] * h, b.v.position[k] * h, s));
    const [heading, pitch, roll, fovY] = SCALARS.map((c) => quintic(a[c], b[c], a.v[c] * h, b.v[c] * h, s));
    return {
      ...ecefToGeodetic(position),
      heading: wrap360(heading), pitch: Math.min(90, Math.max(-90, pitch)), roll: wrap180(roll), fovY,
      time: tt, slideIndex: i, phase: 'transition', progress: s,
    };
  }

  return {
    duration,
    times,
    sample,
    /** Anzahl Bilder bei fester Bildrate; Bild k liegt bei k / fps. */
    frameCount: (fps) => Math.floor(duration * fps + 1e-9) + 1,
  };
}

/** Kurzform für Einzelabfragen. Für viele Bilder createCameraPath einmal aufrufen. */
export function sampleCamera(story, time) {
  return createCameraPath(story).sample(time);
}
