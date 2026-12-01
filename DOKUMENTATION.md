# Dokumentation: Splat Wuppertal im Stadtmodell

Kreuzung Friedrich-Ebert-Straße / Obergrünewalder Straße. Stand: 1. Dezember 2026.

Viewer: https://benjamin-bleske.github.io/wuppertal-splat-vr/

## Seiten

| Seite | Zweck |
|---|---|
| `./` | 3D-Viewer (Desktop und Meta Quest 3) |
| `georef.html` | Georeferenzierung bearbeiten |
| `graph.html` | Wissensgraph der verknüpften Fachdaten |
| `story/` | Story-Editor (Kameraperspektiven und Einblendungen je Folie) |
| `preview.html` | Vorschau einer Story mit Einblendungen |

## Was gemacht wurde

### 1. Georeferenzierung
- Automatisch bestimmt: GPS-Suchfenster, Wandabgleich und 3D-ICP gegen das städtische Mesh 2024.
- Maßstab 1,256885; Ergebnis in `docs/data/georef.json`; Nachbearbeitung über `georef.html`.
- Die verzerrte Darstellung am Anfang kam von einer fehlerhaften `splat.sog`; der Viewer nutzt `splat.spz`.

### 2. Webviewer und VR
- Splat eingebettet in das 3D-Mesh, das Mesh wird im Bereich des Splats ausgeschnitten.
- WebXR für die Quest 3: Gehen, Fliegen, Teleport, Tischmodell.
- Schwarzer Hintergrund, Umgebung stufenlos ausblendbar.
- Gegen das Ruckeln beim Drehen: Detailstufen (Spark LoD) mit begrenzter Splat-Zahl.
- Die benötigten Mesh-Kacheln liegen im Repository und werden im Browser zwischengespeichert.
- Ladebalken für Splat und Stadtmodell mit Fortschritt, Erfolg und Fehlermeldung.

### 3. ALKIS-Flurstücke
- Grenzen als blaue Barrieren, die animiert aus dem Boden wachsen.
- Flurstückskennzeichen aus den Vektorkacheln (cismet), ALKIS-Objektidentifikator aus dem NRW-WFS.
- `src/alkis-gebaeude.js`: verknüpfte Gebäude zu einer Flurstücks-OID als Markdown (auch als Kommandozeile
  `node tools/alkis-gebaeude.mjs <OID>`).

### 4. Verkehrszeichen
- 16 Zeichen an 10 Masten als Begrenzungsboxen mit ID, Flurstückskennzeichen und OID.
- Grün: Zuordnung zum Flurstück sicher. Gelb: Mast näher als 0,7 m an einer Grenze (7 Zeichen).
- Details: [`tools/signs/README.md`](tools/signs/README.md).

### 5. Bäume
- 5 Bäume an der Kreuzung mit Boxen, Art, Höhen 2021 und 2025, Feature-IDs, Flurstück und OID.
- Kronenumringe beider Jahrgänge auf ihre Höhe ausgeprägt.
- Je Jahrgang deckt ein städtischer Umring mehrere Stämme ab; „Ahorn“ ist KI-bestimmt (rund 44 % Sicherheit).
- Details: [`tools/baeume/README.md`](tools/baeume/README.md).

### 6. Fachdatenfenster
Klick auf Zeichen, Baum oder Flurstück: Angaben zum Objekt und die OIDs der mit dem Flurstück verknüpften
Gebäude (live von `ogc-api.nrw.de`), dazu der Absprung in den Wissensgraphen.

### 7. Wissensgraph
- Auswahl per Dropdown mit Filter: Flurstücke, Gebäude, Bauteile, Verkehrszeichen, Bäume.
- Verknüpfungen: Gebäude, Bauteile, Adressen, Nutzung, Zeichen, Masten, Bäume, Kronenumringe, Baumart.
- Unsichere Zuordnungen sind gestrichelt. Die Gebäudedaten sind ein Datenstand (`docs/data/linked.json`).

### 8. Story-Editor und Video
- Folien mit Kameraperspektive, Übergangs- und Haltezeit; Export als JSON ([`story/README.md`](story/README.md)).
- Der Editor ist eine eigene CesiumJS-Seite, kein Add-on in Cesium ion (dafür ist keine Schnittstelle dokumentiert).
- Je Folie einblendbar: Flurstücksbarrieren, Verkehrszeichen, Bäume, Fachdatenfenster; animiert beim Ein- und Ausfahren.
- Video: `node tools/render/render.mjs stories/<datei>.json --fps 60` (1920×1080, Chrome und ffmpeg nötig,
  vorher einmal `python3 tools/fetch_mesh.py --render`).

## Entwickeln

    npm install
    npm start                         # lokaler Server
    npm run build                     # src/ -> docs/app/
    npm test
    node --test story/*.test.mjs

Datenstände erneuern:

    node tools/fetch_alkis.mjs        # Flurstücke und OIDs
    node tools/fetch_gebaeude.mjs     # Gebäude für den Wissensgraphen
    node tools/fetch_baumdaten.mjs    # städtische Baumdaten
    python3 tools/signs/build_signs.py
    python3 tools/baeume/build_trees.py

Nach einer geänderten Georeferenz die beiden Python-Skripte erneut ausführen.

## Datenquellen

| Daten | Quelle |
|---|---|
| 3D-Mesh 2024 | Stadt Wuppertal (CC BY 4.0 laut Namensnennung im Viewer; auf Open.NRW uneinheitlich angegeben) |
| ALKIS-Flurstücke | Stadt Wuppertal (dl-zero-de/2.0), bezogen über cismet |
| Objektidentifikatoren, Gebäude | Geobasis NRW (WFS, `ogc-api.nrw.de`) |
| Kronenumringe, Baumarten | Stadt Wuppertal, bezogen über cismet; Lizenz noch nicht geprüft |

## Bekannte Grenzen

- Die Georeferenz ist nicht an Vermessungspunkten überprüft.
- VR-Bedienung und Bildrate sind nicht auf einer echten Quest 3 gemessen.
- In VR gibt es kein Fachdatenfenster.
- Barrieren und Boxen scheinen durch Fassaden.
- Gesucht waren sechs Bäume; im Splat und in Stichproben der Fotos waren nur fünf Stämme zu finden.
- Die Prüfbilder zur Verkehrszeichenerfassung enthalten Fotoausschnitte und sind nicht im Repository.
