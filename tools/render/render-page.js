// Läuft im unsichtbaren Chrome: stellt je Bild die Kamera, wartet auf die Splat-Sortierung und schickt das Bild zurück.
import * as THREE from 'three';
import { createWorld } from '../../src/common.js';
import { createStoryScene } from '../../src/story-scene.js';

const report = (message) => fetch('log', { method: 'POST', body: String(message) });
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function main() {
  const job = await (await fetch('job.json')).json();
  const renderer = new THREE.WebGLRenderer({ antialias: false, preserveDrawingBuffer: true });
  renderer.setPixelRatio(1);
  renderer.setSize(job.width, job.height);
  document.body.append(renderer.domElement);
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x000000);
  scene.fog = new THREE.Fog(0x000000, 220, 650);
  const camera = new THREE.PerspectiveCamera(60, job.width / job.height, 0.5, 2000);

  const world = await createWorld({ renderer, scene, lod: false });
  world.spark.autoUpdate = false; // Sortierung wird je Bild abgewartet
  await world.splat.initialized;
  const mesh = await world.meshReady;
  if (mesh.failed) throw new Error(`${mesh.failed} Mesh-Kacheln fehlen`);
  const story = await createStoryScene({ world, camera, story: job.story });
  const { path, place } = story;
  await report(`geladen: ${mesh.total} Kacheln, ${path.duration} s`);
  // Fachdatenfenster liegen als 2D-Zeichnung über dem 3D-Bild
  const output = Object.assign(document.createElement('canvas'), { width: job.width, height: job.height });
  const ctx = output.getContext('2d');

  // nur Stadtmodell: Splats nicht zeichnen und das Mesh dort nicht ausschneiden. Das Splat-Objekt bleibt
  // sichtbar, weil an ihm die Boxen der Verkehrszeichen und Bäume hängen.
  if (job.meshOnly) {
    world.spark.visible = false;
    world.uniforms.uCutOn.value = false;
  }
  async function draw() {
    world.update(1);
    if (job.meshOnly) return void renderer.render(scene, camera);
    renderer.render(scene, camera); // setzt die Bildgröße für Spark
    await world.spark.update({ scene, camera });
    for (let i = 0; world.spark.sorting || world.spark.sortDirty; i++) {
      if (i > 2000) throw new Error('Splat-Sortierung hängt');
      await sleep(2);
    }
    renderer.render(scene, camera);
  }

  const frames = job.frames ?? Array.from({ length: path.frameCount(job.fps) }, (_, i) => i);
  place(frames[0] / job.fps);
  for (let i = 0; i < 3; i++) await draw();
  for (const index of frames) {
    place(index / job.fps);
    await draw();
    ctx.drawImage(renderer.domElement, 0, 0);
    story.overlay(ctx, index / job.fps, job.width, job.height);
    const blob = await new Promise((resolve) => output.toBlob(resolve, 'image/jpeg', 0.95));
    const res = await fetch(`frame/${index}`, { method: 'POST', body: blob });
    if (!res.ok) throw new Error('Bild nicht gespeichert');
  }
  await fetch('done', { method: 'POST' });
}

main().catch((error) => fetch('fail', { method: 'POST', body: String(error?.stack || error) }));
