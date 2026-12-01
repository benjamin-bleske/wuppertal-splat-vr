// Ladebalken für Splat und Stadtmodell: zeigt den Fortschritt und, ob beides vollständig angekommen ist.
const HIDE_AFTER_MS = 5000;

export function createLoader(root) {
  const parts = Object.fromEntries(['splat', 'mesh'].map((name) => {
    const row = root.querySelector(`[data-load="${name}"]`);
    return [name, { row, text: row.querySelector('.loadtext'), bar: row.querySelector('progress'), state: 'busy' }];
  }));
  let timer = null;

  // fraction: 0..1 oder null (Dauer unbekannt); state: "busy" | "ok" | "error"
  function set(name, state, text, fraction) {
    const part = parts[name];
    if (part.state === 'error' && state === 'busy') return;
    part.state = state;
    part.row.dataset.state = state;
    part.text.textContent = state === 'ok' ? `✓ ${text}` : state === 'error' ? `✗ ${text}` : text;
    if (fraction === null) part.bar.removeAttribute('value');
    else part.bar.value = Math.min(1, Math.max(0, fraction));
    clearTimeout(timer);
    // Vollständig geladen: Anzeige nach kurzer Zeit ausblenden; bei Fehlern bleibt sie stehen
    if (Object.values(parts).every((p) => p.state === 'ok')) timer = setTimeout(() => { root.hidden = true; }, HIDE_AFTER_MS);
    else root.hidden = false;
  }

  return {
    splatProgress(fraction) {
      if (fraction < 1) set('splat', 'busy', `lädt … ${Math.round(fraction * 100)} %`, fraction);
      else set('splat', 'busy', 'wird aufbereitet …', null);
    },
    splatDone: () => set('splat', 'ok', 'geladen', 1),
    splatFailed: (error) => set('splat', 'error', `nicht geladen: ${error.message}`, 0),
    // state = { done, total, failed } aus loadMesh
    mesh({ done, total, failed }) {
      const loaded = done - failed;
      if (done < total) {
        set('mesh', 'busy', `${done} von ${total} Kacheln${failed ? `, ${failed} fehlgeschlagen` : ''}`, done / total);
      } else if (failed) set('mesh', 'error', `unvollständig: ${failed} von ${total} Kacheln fehlen`, loaded / total);
      else set('mesh', 'ok', `${total} Kacheln geladen`, 1);
    },
    meshFailed: (error) => set('mesh', 'error', `nicht geladen: ${error.message}`, 0),
  };
}
