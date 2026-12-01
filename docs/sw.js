// Hält die großen Szenendaten (Splat, Mesh-Kacheln) im Browser, damit sie nur einmal geladen werden.
// Die Adressen tragen die Dateigröße als Version (?v=…); geänderte Dateien werden dadurch neu geholt.
const CACHE = 'szene-v1';

self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (event) => event.waitUntil(self.clients.claim()));

self.addEventListener('fetch', (event) => {
  const url = new URL(event.request.url);
  if (event.request.method !== 'GET' || url.origin !== location.origin || !/\.(b3dm|spz)$/.test(url.pathname)) return;
  event.respondWith((async () => {
    const cache = await caches.open(CACHE).catch(() => null);
    const hit = await cache?.match(event.request);
    if (hit) return hit;
    const response = await fetch(event.request);
    if (cache && response.status === 200) {
      const copy = response.clone();
      event.waitUntil((async () => {
        await cache.delete(event.request, { ignoreSearch: true }); // alte Version entfernen
        await cache.put(event.request, copy);
      })().catch((error) => console.warn('Zwischenspeichern fehlgeschlagen', error)));
    }
    return response;
  })());
});
