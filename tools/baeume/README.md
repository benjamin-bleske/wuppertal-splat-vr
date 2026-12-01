# Bäume im Splat

Erzeugt `docs/data/trees.json` (Anzeige: `src/trees.js`, Aufruf `?view=street&baeume`).

## Ergebnis

5 Bäume an der Kreuzung (B-01 bis B-05, im Uhrzeigersinn ab Nord), alle auf der Friedrich-Ebert-Straße:
2 Richtung Nordost, 3 Richtung Südwest. Weitere Stämme stehen laut Stadtdaten erst rund 50 m entfernt,
außerhalb des Splats.

## Stadtdaten (über cismet)

`einzelbaum_umringe` (2021), `einzelbaum_umringe_2025`, `einzelbaum_baumarten` (2021, KI-bestimmt).
Je Jahrgang gibt es hier nur zwei Umringe: einer deckt B-01 und B-02, einer B-03 bis B-05.
Höhe und Art gelten deshalb für die gemeinsame Krone, nicht für den einzelnen Stamm.

## Aufrufe (vom Ordner webviewer)

    node tools/fetch_baumdaten.mjs          # tools/baeume/stadtdaten.json
    python3 tools/baeume/build_trees.py     # docs/data/trees.json

## Grenzen

- Stammlagen (`messungen.json`) wurden einmalig aus Schnitten durch den Splat bestimmt.
- Die Kronen im Splat enden bei etwa 10 m; die Stadtdaten nennen 16,5 bis 19,2 m. Die Box zeigt, was im
  Splat sichtbar ist, der ausgeprägte Umring die Höhe aus den Daten.
- Boxen benachbarter Kronen sind nur grob getrennt (jedes Laub zum nächsten Stamm).
