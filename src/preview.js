// Vorschau einer Story mit Einblendungen in Echtzeit (gleiche Logik wie das Video).
import * as THREE from 'three';
import { createWorld } from './common.js';
import { createStoryScene } from './story-scene.js';
import { parseStory } from '../docs/story/slides.js';

const $ = (id) => document.getElementById(id);

async function main() {
  const file = new URLSearchParams(location.search).get('story');
  let text;
  if (file) {
    // nur Dateien neben der Seite
    const url = new URL(file, location.href);
    if (url.origin !== location.origin) throw new Error('Story-Datei muss auf derselben Seite liegen');
    text = await (await fetch(url, { cache: 'no-cache' })).text();
  } else text = localStorage.getItem('wupp-story-v1');
  if (!text) throw new Error('Keine Story gefunden: erst im Story-Editor Folien anlegen.');
  const data = parseStory(text);

  const renderer = new THREE.WebGLRenderer({ antialias: false });
  renderer.setPixelRatio(Math.min(devicePixelRatio, 1.5));
  $('stage').prepend(renderer.domElement);
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x000000);
  scene.fog = new THREE.Fog(0x000000, 220, 650);
  const camera = new THREE.PerspectiveCamera(60, 16 / 9, 0.5, 2000);
  const world = await createWorld({ renderer, scene });
  world.spark.lodSplatCount = 1000000;
  const story = await createStoryScene({ world, camera, story: data });
  const ctx = $('panel').getContext('2d');

  function resize() {
    const width = Math.floor(Math.min(innerWidth, ((innerHeight - 56) * 16) / 9)), height = Math.floor((width * 9) / 16);
    renderer.setSize(width, height);
    camera.aspect = 16 / 9;
    $('stage').style.width = `${width}px`;
    $('panel').width = width * 2;
    $('panel').height = height * 2;
  }
  addEventListener('resize', resize);
  resize();

  let time = 0, playing = true, last = null;
  $('time').max = story.path.duration;
  $('play').addEventListener('click', () => {
    if (!playing && time >= story.path.duration) time = 0;
    playing = !playing;
  });
  $('time').addEventListener('input', (e) => { time = +e.target.value; playing = false; });
  renderer.setAnimationLoop((now) => {
    const dt = last === null ? 0 : Math.min(0.1, (now - last) / 1000);
    last = now;
    if (playing) {
      time = Math.min(story.path.duration, time + dt);
      if (time >= story.path.duration) playing = false;
    }
    story.place(time);
    world.update(1);
    renderer.render(scene, camera);
    ctx.clearRect(0, 0, $('panel').width, $('panel').height);
    story.overlay(ctx, time, $('panel').width, $('panel').height);
    $('time').value = time;
    $('play').textContent = playing ? '❚❚ Pause' : '▶ Abspielen';
    $('clock').textContent = `${time.toFixed(1)} / ${story.path.duration.toFixed(1)} s`;
  });
  world.splat.initialized.then(() => { $('status').textContent = ''; window.previewReady = true; });
}

main().catch((error) => { document.getElementById('status').textContent = error.message; console.error(error); });
