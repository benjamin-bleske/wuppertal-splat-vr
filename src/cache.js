// Meldet den Zwischenspeicher an, bevor die großen Dateien geladen werden.
export async function startCache() {
  if (!('serviceWorker' in navigator)) return;
  try {
    await navigator.serviceWorker.register('sw.js');
    if (!navigator.serviceWorker.controller) {
      await Promise.race([
        new Promise((resolve) => navigator.serviceWorker.addEventListener('controllerchange', resolve, { once: true })),
        new Promise((resolve) => setTimeout(resolve, 2500)),
      ]);
    }
    navigator.storage?.persist?.();
  } catch (error) {
    console.warn('Ohne Zwischenspeicher', error);
  }
}
