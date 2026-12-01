// Zeitverlauf der Einblendungen einer Story. Reine Funktionen der Zeit, damit Video und Vorschau identisch sind.
//
// Ebenen (slide.data.parcels / signs / trees) wechseln, sobald die Kamera zur betreffenden Folie losfliegt.
// Das Fachdatenfenster (slide.data.info) erscheint nach der Ankunft und verschwindet beim Weiterflug.
export const LAYERS = ['parcels', 'signs', 'trees'];
export const DURATION = { parcels: 1.6, signs: 1.2, trees: 1.6 }; // Sekunden, auf und ab gleich
export const INFO_DELAY = 0.2, INFO_IN = 0.5, INFO_OUT = 0.4;

const move = (value, target, step) => (target > value ? Math.min(target, value + step) : Math.max(target, value - step));

/** Fortschritt 0..1 einer Ebene zum Zeitpunkt t. times = createCameraPath(story).times */
export function layerValue(story, times, layer, t) {
  let value = 0, target = 0, since = 0;
  for (const [i, slide] of story.slides.entries()) {
    const start = i ? times[i - 1].depart : 0;
    if (start > t) break;
    value = move(value, target, (start - since) / DURATION[layer]);
    since = start;
    target = slide.data?.[layer] ? 1 : 0;
  }
  return move(value, target, Math.max(0, t - since) / DURATION[layer]);
}

/** Sichtbare Fachdatenfenster [{ id, alpha }] zum Zeitpunkt t (beim Wechsel kurz zwei). */
export function infoAt(story, times, t) {
  const spans = [];
  story.slides.forEach((slide, i) => {
    const id = slide.data?.info;
    if (!id) return;
    const end = i + 1 < story.slides.length ? times[i].depart : Infinity;
    const last = spans.at(-1);
    // gleiches Objekt auf aufeinanderfolgenden Folien: Fenster bleibt stehen
    if (last && last.id === id && last.slide === i - 1) Object.assign(last, { slide: i, end });
    else spans.push({ id, slide: i, start: times[i].arrive + INFO_DELAY, end });
  });
  return spans
    .map(({ id, start, end }) => ({
      id, alpha: Math.max(0, Math.min((t - start) / INFO_IN, 1)) * Math.max(0, Math.min(1 - (t - end) / INFO_OUT, 1)),
    }))
    .filter((span) => span.alpha > 0);
}
