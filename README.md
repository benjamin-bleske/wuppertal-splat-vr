# Kreuzung Friedrich-Ebert-Straße / Obere Grünewalder Straße (Wuppertal)

Übersicht über alle Funktionen und Arbeiten: [DOKUMENTATION.md](DOKUMENTATION.md)

Gaussian Splat, georeferenziert und eingebettet in das 3D-Mesh 2024 der Stadt Wuppertal, mit WebXR für die Meta Quest 3.

## Seiten

| Seite | Zweck |
|---|---|
| `docs/index.html` | Viewer (Desktop und VR) |
| `docs/georef.html` | Georeferenzierung prüfen und nachjustieren |

## Lokal starten

    npm install
    npm run build
    npm start            # http://localhost:8000

"Speichern" in der Georeferenzierung schreibt beim lokalen Server direkt nach `docs/data/georef.json`.
Auf GitHub Pages wird die Datei stattdessen heruntergeladen.

## VR (Quest 3)

| Taste | Gehen / Fliegen | Tischmodell |
|---|---|---|
| Linker Stick | laufen | Modell verschieben |
| Griff | schneller | |
| Rechter Stick links/rechts | 30° drehen | Modell drehen |
| Rechter Stick hoch/runter | fliegen | Maßstab |
| Rechter Trigger | Teleport | |
| A | Gehen / Fliegen | |
| B | Splat im Mesh / nur Mesh / nur Splat | ebenso |
| X | Tischmodell | zurück |
| Rechten Stick drücken | Umgebung: alles / 90 m / 45 m / aus | ebenso |
| Linker Trigger | ALKIS-Flurstücke | ebenso |
| Linken Stick drücken | Verkehrszeichen und Bäume durchschalten | ebenso |
| Y | Hilfetafel | ebenso |

## Adresszusätze

| Zusatz | Wirkung |
|---|---|
| `?splats=300000` | Anzahl Splats (Standard: Rechner 1 Mio., VR 400000) |
| `?sh=0` | VR ohne blickabhängige Farbe (schneller; Standard 1) |
| `?scale=0.65` | VR-Auflösung (Standard 0.75) |
| `?turn=smooth` | stufenlos statt in 30°-Schritten drehen |
| `?full` | alle Splats ohne Detailstufen (ruckelt beim Drehen) |
| `?flurstuecke`, `?schilder`, `?baeume`, `?umgebung=60` | beim Start einblenden bzw. begrenzen |

## Laden

Splat (38 MB) und Mesh (149 MB) werden beim ersten Besuch geladen und dann im Browser behalten (`docs/sw.js`).
Wird `splat.spz` ersetzt, `splat_bytes` in `scene.json` anpassen.

## Gebäude zu einem Flurstück

    node tools/alkis-gebaeude.mjs DENW29AL1000GK0a

Funktion `gebaeudeZumFlurstueck(oid)` in `src/alkis-gebaeude.js`, gibt Markdown zurück (Quelle: `ogc-api.nrw.de`).

## Daten neu erzeugen

    python3 tools/fetch_mesh.py      # Mesh-Kacheln nach docs/data/mesh/
    python3 tools/ground.py          # Bodenhöhen zum Gehen
    node tools/fetch_alkis.mjs       # Flurstücke nach docs/data/parcels.json

## Georeferenz

`p_enu = scale * R(quaternion_xyzw) * p_splat + translation`

ENU ist das lokale System des Mesh-Tilesets; dessen `transform` führt nach ECEF.
`georef.json` enthält außerdem Länge/Breite und UTM32 (EPSG:25832) des Splat-Ursprungs.
Die Höhe ist im System des Mesh angegeben (als Ellipsoidhöhe interpretiert, nicht gegen amtliche Höhen geprüft).

Ausgangslösung (`georef.auto.json`): grobes Suchfenster aus den EXIF-GPS-Daten, Abgleich der Hauswände,
danach 3D-ICP gegen das Mesh (rund zwei Drittel der Stichprobenpunkte liegen näher als 40 cm an der Mesh-Oberfläche).
Das misst die Übereinstimmung mit dem Mesh, nicht die absolute Lagegenauigkeit.

## Datenquellen

3D-Mesh 2024 © Stadt Wuppertal (CC BY 4.0), Kacheln unverändert aus `wupp-3d-data.cismet.de` übernommen.
Lizenzangabe laut [Datensatz auf Open.NRW](https://open.nrw/dataset/schragluftbilder-wuppertal-03-2024-flachendeckend-w), dort uneinheitlich (auch CC0 genannt).

Objektidentifikatoren (`oid`, 16 Zeichen) der Flurstücke: Land NRW, Dienst `wfs_nw_alkis_vereinfacht`;
sie sind in den Vektorkacheln nicht enthalten. Verknüpft wird über das Flurstückskennzeichen.

ALKIS-Flurstücke: Stadt Wuppertal, Datenlizenz Deutschland – Zero 2.0, aus den Vektorkacheln von `tiles.cismet.de` (Stand: Feld `fetched` in `parcels.json`).

## Splat-Datei

Der Viewer nutzt `splat.spz`. Die exportierte `splat.sog` ist fehlerhaft: Im Alphakanal von `quats.webp`
steht überall 255 statt 252–255, dadurch sind die Drehungen vieler Splats falsch (nadelartige Verzerrungen).

## Verkehrszeichen und Bäume

Boxen sind **grün**, wenn die Zuordnung zum Flurstück sicher ist, und **gelb**, wenn Mast bzw. Stamm näher als
0,7 m an einer Grenze steht (`src/zuordnung.js`). Ein Klick zeigt die Fachdaten und die Objektidentifikatoren der
mit dem Flurstück verknüpften Gebäude. Details: `tools/signs/README.md`, `tools/baeume/README.md`.
Kronenumringe und Baumarten: Stadt Wuppertal, bezogen über cismet.

## Wissensgraph

`docs/graph.html`: Flurstück, Gebäude, Bauteil, Verkehrszeichen oder Baum wählen (`?id=<OID>&tiefe=2`) und sehen,
welche Fachdaten verknüpft sind. Gestrichelt gelb: unsichere Flurstückszuordnung. Sammelknoten (Adresse, Nutzung,
Baumart) werden nicht weiterverfolgt. Gebäudedaten sind ein Datenstand: `node tools/fetch_gebaeude.mjs`.
