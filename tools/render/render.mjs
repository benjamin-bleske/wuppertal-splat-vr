// Rendert eine Story (Format "wupp-story") als Video.
// Aufruf: node tools/render/render.mjs stories/meine.json [--fps 60] [--frames 0,60,120] [--ohne-splat]
// Voraussetzungen: Google Chrome, ffmpeg, zuvor: python3 tools/fetch_mesh.py --render
import { createServer } from 'node:http';
import { spawn } from 'node:child_process';
import { createReadStream } from 'node:fs';
import { mkdir, mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as esbuild from 'esbuild';
import { createCameraPath } from '../../docs/story/camera-path.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const CHROME = process.env.CHROME || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const [file, ...rest] = process.argv.slice(2);
const option = (name) => (rest.includes(name) ? rest[rest.indexOf(name) + 1] : null);
if (!file) throw new Error('Aufruf: node tools/render/render.mjs <story.json>');

const story = JSON.parse(await readFile(file, 'utf8'));
const camera = createCameraPath(story); // prüft die Datei
const fps = +(option('--fps') || 60);
const meshOnly = rest.includes('--ohne-splat');
const job = { story, fps, meshOnly, width: 2560, height: 1440, frames: option('--frames')?.split(',').map(Number) };
const total = job.frames?.length ?? camera.frameCount(fps);
// jeder Lauf bekommt einen eigenen Namen mit Datum und Uhrzeit, damit nichts überschrieben wird
const now = new Date();
const two = (n) => String(n).padStart(2, '0');
const stamp = `${now.getFullYear()}${two(now.getMonth() + 1)}${two(now.getDate())}-${two(now.getHours())}${two(now.getMinutes())}${two(now.getSeconds())}`;
const name = `${path.basename(file, '.json')}${meshOnly ? '_nur-mesh' : ''}_${stamp}`;
const out = path.join(ROOT, 'renders');
const frameDir = path.join(ROOT, '.cache', 'frames', name);
await mkdir(path.dirname(frameDir), { recursive: true });
await mkdir(frameDir); // bricht ab, falls es diesen Lauf schon gibt
await mkdir(out, { recursive: true });
// die verwendete Story neben dem Video aufheben
await writeFile(path.join(job.frames ? frameDir : out, `${name}.json`), JSON.stringify(story, null, 2), { flag: 'wx' });

const bundle = (await esbuild.build({
  entryPoints: [path.join(ROOT, 'tools/render/render-page.js')], bundle: true, format: 'esm', write: false,
  nodePaths: [path.join(ROOT, 'node_modules')],
})).outputFiles[0].contents;

const TYPES = { '.json': 'application/json', '.js': 'text/javascript', '.png': 'image/png' };
let finish, saved = 0;
const finished = new Promise((resolve, reject) => { finish = (error) => (error ? reject(error) : resolve()); });
let watchdog;
const alive = () => {
  clearTimeout(watchdog);
  watchdog = setTimeout(() => finish(new Error('Seit 3 Minuten keine Rückmeldung von Chrome')), 180000);
};
alive();

const server = createServer(async (req, res) => {
  const url = decodeURIComponent(new URL(req.url, 'http://x').pathname);
  if (req.method === 'POST') {
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    const body = Buffer.concat(chunks);
    alive();
    const frame = url.match(/^\/frame\/(\d+)$/);
    if (frame) {
      const index = job.frames ? job.frames.indexOf(+frame[1]) : +frame[1];
      await writeFile(path.join(frameDir, `${String(index).padStart(5, '0')}.jpg`), body);
      if (++saved % 60 === 0 || saved === total) console.log(`${saved}/${total} Bilder`);
    } else if (url === '/log') console.log(body.toString());
    res.writeHead(204).end();
    if (url === '/done') finish();
    if (url === '/fail') finish(new Error(body.toString()));
    return;
  }
  if (url === '/render.html') return res.writeHead(200, { 'Content-Type': 'text/html' }).end('<!doctype html><meta charset="utf-8"><body><script type="module" src="render.js"></script>');
  if (url === '/render.js') return res.writeHead(200, { 'Content-Type': 'text/javascript' }).end(bundle);
  if (url === '/job.json') return res.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify(job));
  // Mesh aus der feinen Render-Auswahl, alles andere wie auf der Webseite
  const base = url.startsWith('/data/mesh/') ? path.join(ROOT, '.cache/render-mesh') : path.join(ROOT, 'docs');
  const target = path.join(base, url.startsWith('/data/mesh/') ? path.basename(url) : path.normalize(url));
  try {
    if (!target.startsWith(base) || url === '/sw.js') throw new Error('nicht vorhanden');
    const info = await stat(target);
    res.writeHead(200, { 'Content-Type': TYPES[path.extname(target)] || 'application/octet-stream', 'Content-Length': info.size });
    createReadStream(target).pipe(res);
  } catch {
    res.writeHead(404).end();
  }
});
await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));

const profile = await mkdtemp(path.join(tmpdir(), 'wupp-render-'));
const chrome = spawn(CHROME, [
  '--headless=new', '--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist', '--no-first-run', '--mute-audio',
  '--disable-background-timer-throttling', `--user-data-dir=${profile}`,
  `http://127.0.0.1:${server.address().port}/render.html`,
], { stdio: 'ignore' });
chrome.on('exit', (code) => finish(new Error(`Chrome wurde beendet (${code})`)));

try {
  await finished;
} finally {
  clearTimeout(watchdog);
  chrome.removeAllListeners('exit');
  chrome.kill();
  server.close();
  server.closeAllConnections();
  await rm(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 500 });
}

if (job.frames) console.log('Einzelbilder in', frameDir);
else {
  const video = path.join(out, `${name}.mp4`);
  await new Promise((resolve, reject) => spawn('ffmpeg', [
    '-n', '-loglevel', 'error', '-framerate', String(fps), '-i', path.join(frameDir, '%05d.jpg'),
    '-vf', 'scale=1920:1080:flags=lanczos', '-c:v', 'libx264', '-preset', 'slow', '-crf', '17',
    '-pix_fmt', 'yuv420p', '-movflags', '+faststart', video,
  ], { stdio: 'inherit' }).on('exit', (code) => (code ? reject(new Error(`ffmpeg ${code}`)) : resolve())));
  await rm(frameDir, { recursive: true, force: true }); // Einzelbilder belegen viel Platz
  console.log('Video:', video);
}
