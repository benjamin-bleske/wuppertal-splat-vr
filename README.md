# Kreuzung Friedrich-Ebert-Straße / Obere Grünewalder Straße (Wuppertal)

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
| Y | Hilfetafel | ebenso |

Weniger oder mehr Splats in VR: `?splats=400000` an die Adresse anhängen (Standard 600000).

## Georeferenz

`p_enu = scale * R(quaternion_xyzw) * p_splat + translation`

ENU ist das lokale System des Mesh-Tilesets; dessen `transform` führt nach ECEF.
`georef.json` enthält außerdem Länge/Breite und UTM32 (EPSG:25832) des Splat-Ursprungs.
Die Höhe ist im System des Mesh angegeben (als Ellipsoidhöhe interpretiert, nicht gegen amtliche Höhen geprüft).

Ausgangslösung (`georef.auto.json`): grobes Suchfenster aus den EXIF-GPS-Daten, Abgleich der Hauswände,
danach 3D-ICP gegen das Mesh (rund zwei Drittel der Stichprobenpunkte liegen näher als 40 cm an der Mesh-Oberfläche).
Das misst die Übereinstimmung mit dem Mesh, nicht die absolute Lagegenauigkeit.

## Datenquellen

3D-Mesh: Stadt Wuppertal, zur Laufzeit geladen von `wupp-3d-data.cismet.de`.

## Splat-Datei

Der Viewer nutzt `splat.spz`. Die exportierte `splat.sog` ist fehlerhaft: Im Alphakanal von `quats.webp`
steht überall 255 statt 252–255, dadurch sind die Drehungen vieler Splats falsch (nadelartige Verzerrungen).
