// Folienliste: reine Datenoperationen (ohne DOM), damit sie in Node testbar sind.
import { CAMERA_KEYS, validateStory } from './camera-path.js';

const DIGITS = { lon: 8, lat: 8, height: 3, heading: 3, pitch: 3, roll: 3, fovY: 3 };
const round = (v, d) => +v.toFixed(d);

export const emptyStory = () => ({ format: 'wupp-story', version: 1, slides: [] });

export const roundCamera = (c) => Object.fromEntries(CAMERA_KEYS.map((k) => [k, round(c[k], DIGITS[k])]));
export const roundPoint = (p) => ({ lon: round(p.lon, 8), lat: round(p.lat, 8), height: round(p.height, 3) });

export function newId(slides) {
  const used = new Set(slides.map((s) => s.id));
  let id;
  do id = 's-' + Math.random().toString(36).slice(2, 8); while (used.has(id));
  return id;
}

/** Neue Folie hinter Position "after" (-1 = ganz vorn); liefert ihren Index. */
export function addSlide(story, camera, after = story.slides.length - 1) {
  const index = Math.max(0, Math.min(after + 1, story.slides.length));
  story.slides.splice(index, 0, {
    id: newId(story.slides),
    title: `Folie ${story.slides.length + 1}`,
    note: '',
    camera: roundCamera(camera),
    target: null,
    transitionSeconds: 4,
    holdSeconds: 1,
  });
  // eingeblendete Ebenen bleiben auf der neuen Folie sichtbar (das Fachdatenfenster nicht)
  const before = story.slides[index - 1]?.data;
  if (before) story.slides[index].data = { ...before, info: null };
  return index;
}

export function moveSlide(story, from, to) {
  const n = story.slides.length;
  if (from < 0 || from >= n) return from;
  const index = Math.max(0, Math.min(to, n - 1));
  story.slides.splice(index, 0, ...story.slides.splice(from, 1));
  return index;
}

/** Löscht eine Folie; liefert den Index, der danach ausgewählt sein sollte (-1 = leer). */
export function removeSlide(story, index) {
  story.slides.splice(index, 1);
  return Math.min(index, story.slides.length - 1);
}

/** JSON-Text einlesen und prüfen. Wirft mit verständlicher Meldung. */
export function parseStory(text) {
  let story;
  try { story = JSON.parse(text); } catch (e) { throw new Error('Kein gültiges JSON: ' + e.message); }
  const errors = validateStory(story);
  if (errors.length) throw new Error(errors.slice(0, 8).join('\n'));
  return story;
}
