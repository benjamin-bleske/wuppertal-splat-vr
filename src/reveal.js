// Gestaffeltes Einblenden: Fortschritt k (0..1) auf das Element mit Verzögerung delay (0..1) umrechnen.
export function staged(k, delay = 0) {
  const x = Math.min(1, Math.max(0, k * 1.5 - delay * 0.5));
  return x * x * (3 - 2 * x);
}
