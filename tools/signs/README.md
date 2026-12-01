# Verkehrszeichen im Splat

Erzeugt `docs/data/signs.json` (Anzeige: `src/signs.js`, Aufruf `?view=street&schilder`).

## Ergebnis

16 Zeichen an 10 Masten. Straßennamensschilder (StVO 437) zählen mit. Zusatzzeichen liegen mit ihrem
Hauptzeichen in einer Box (Feld `zusatz`). Werbung, Ladenschilder, Parkscheinautomat, Baumnummer und
kleine Aufkleber/Kästen an Laternen sind nicht enthalten.

## Felder zusätzlich zum Anzeigeformat

`zusatz`, `bearing_deg`/`distance_m` (ab Kreuzungsmitte), `adresse`, `grenzabstand_m` (zur nächsten
ALKIS-Grenze), `nachbarflurstuecke` (andere Flurstücke unter 1 m), `mast` (gleicher Wert = gleicher Mast),
`fusspunkt_methode`, `fuss_unsicherheit_m` (Schätzung, nur Messung, ohne Georeferenzfehler), `hinweis`,
`box_quelle`. `confidence` ist eine Einschätzung, kein berechnetes Maß.

## Vorgehen

1. `render.cpp` rendert `../splat.ply` aus der Kreuzungsmitte (12 Richtungen, auch nach oben) und von
   Punkten in den vier Straßen; Sichtung von Hand. Zusätzlich Farbsuche (rot/blau) in den Splats.
2. `register_sfm.py` legt `sparse/0` auf den Splat (`sfm2splat.json`), damit die Originalfotos zur
   Bestimmung der Zeichenart nutzbar sind (Dataset-Ordner wird nur gelesen).
3. Boxen: Rechteck in einer Splat-Ansicht markiert, senkrechte Ebene in die farbpassenden Splats gelegt
   (VZ mit `box_quelle` "Splat-..."). Wo der Splat unscharf ist, Ecken aus 2-3 Fotos trianguliert und
   am Splat geprüft. Werte in `messungen.json`, Markierungen in `markierungen.json`. Die interaktiven
   Markierschritte selbst sind nicht als Skript enthalten.
4. Mastfußpunkte aus den Fotos (Methode je Zeichen in `signs.json`).
5. `build_signs.py` rechnet die Fußpunkte mit `georef.json` nach ENU und ordnet das Flurstück zu.

## Aufrufe (vom Ordner webviewer)

    # Renderer übersetzen (-isysroot nur nötig, falls das Standard-SDK beim Linken scheitert)
    clang++ -O3 -ffast-math -std=c++17 tools/signs/render.cpp -o /tmp/splatrender \
      -isysroot /Applications/Xcode.app/Contents/Developer/Platforms/MacOSX.platform/Developer/SDKs/MacOSX.sdk
    python3 tools/signs/build_signs.py                  # signs.json neu, z. B. nach neuer Georeferenz
    python3 tools/signs/map.py                          # pruefbilder/lageplan.png
    python3 tools/signs/verify.py /tmp/splatrender /tmp/vz_pruef   # pruefbilder/boxen_*.jpg, uebersicht_mitte.jpg
    python3 tools/signs/register_sfm.py                 # nur bei neuem Splat

Benötigt numpy, Pillow, scipy.

## Prüfbilder

Nur lokal (`.gitignore`), nicht im Repository.

- `pruefbilder/boxen_1..4.jpg`: je Zeichen 2 Splat-Ansichten und 2 Originalfotos mit Box.
- `pruefbilder/uebersicht_mitte.jpg`: 8 Blickrichtungen aus der Mitte (ohne Verdeckungsprüfung).
- `pruefbilder/lageplan.png`: Mastfußpunkte auf den Flurstücksgrenzen.

Die Fotoausschnitte in den Prüfbildern können Personen und Kennzeichen zeigen; vor einer Veröffentlichung
des Repositorys prüfen.

## Grenzen

- Splat-Wände und ALKIS-Grenzen weichen im Lageplan stellenweise um einige Dezimeter ab. Bei
  `grenzabstand_m` unter etwa 0,7 m ist die Zuordnung nicht gesichert.
- Geprüft wurde der Bereich, den der editierte Splat zeigt (etwa 25 m um die Mitte).
- Überklebte Zusatzschilder bleiben unlesbar.
