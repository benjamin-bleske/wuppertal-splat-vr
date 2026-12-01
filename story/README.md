# Story-Editor ("Cesium ion Story Add-on")

Kameraperspektiven wie PowerPoint-Folien festlegen, als Kamerafahrt ansehen und als JSON übergeben.

## Warum kein Add-on in Cesium ion Stories (Stand 2026-12-01)

In den geprüften offiziellen Quellen ist **keine Add-on- oder Plugin-Schnittstelle für Cesium Stories** dokumentiert,
und es gibt **keinen dokumentierten Weg, Folien oder Kameraansichten auszulesen**. Dieser Editor ist deshalb eine
eigenständige Seite auf Basis von CesiumJS. Er ist kein Produkt von Cesium und läuft nicht innerhalb von ion.

| Frage | Befund | Quelle |
|---|---|---|
| Was ist Stories? | Web-Editor in ion für 3D-Präsentationen: Folien, "Capture View", Teilen per Link oder Einbettcode | [Tutorial](https://cesium.com/learn/ion/stories-introduction/), [Produktseite](https://cesium.com/platform/cesium-ion/cesium-stories/) |
| Add-on-Schnittstelle? | In Tutorial, Produktseite und API-Übersicht keine genannt | [API-Übersicht](https://cesium.com/learn/ion/rest-api/) |
| REST-API für Folien? | Die OpenAPI-Beschreibung hat Pfade für Assets, Elemente, Archive, Exporte, Labels, Tokens, Konto und OAuth, keinen für Stories. "Stories" kommen nur als Zähler bei Labels vor | [openapi.yaml](https://ion.cesium.com/openapi.yaml) |
| Export einer Story? | Cesium-Team im Forum (13.03.2025): Export in eine eigenständige JS-App ist nicht möglich. Ob sich das seither geändert hat, ist nicht belegt; die geprüften Quellen nennen keinen Export | [Forum](https://community.cesium.com/t/cesium-stories-within-js-app/39150) |
| Tokens | Jede Story nutzt ein eigenes, nicht änderbares Token. Tokens für öffentliche Seiten sollen auf `assets:read`, bestimmte Assets und erlaubte URLs beschränkt werden | [Tokens](https://cesium.com/learn/ion/cesium-ion-access-tokens/) |
| Lizenz ion | Kostenloser Community-Plan nur für persönliche, nicht-kommerzielle Nutzung; Nutzungsbedingungen mit Pflicht zur Namensnennung, Verbot von Reverse Engineering und Bots | [Preise](https://cesium.com/platform/cesium-ion/pricing/), [Bedingungen](https://cesium.com/legal/terms-of-service/) |
| Lizenz CesiumJS | Apache-2.0 (npm-Paket `cesium`) | [npm](https://www.npmjs.com/package/cesium/v/1.147.0) |

Interne, undokumentierte Schnittstellen von ion wurden nicht untersucht und werden nicht benutzt.

Der Editor verwendet **keine ion-Dienste und kein Token** (auch nicht das in CesiumJS eingebaute Vorgabe-Token);
es gibt kein Eingabefeld dafür. Das Cesium-Logo unten links blendet CesiumJS von sich aus ein.

## Starten

Statische Dateien in `docs/story/`, kein Build-Schritt. Lokal (aus `webviewer/`):

    python3 -m http.server 8010 --bind 127.0.0.1 --directory docs
    # http://127.0.0.1:8010/story/

Nach dem Veröffentlichen des Ordners: `https://benjamin-bleske.github.io/wuppertal-splat-vr/story/`

Zur Laufzeit geladen: CesiumJS 1.147.0 und fzstd 0.1.1 (jsDelivr), das Mesh von `wupp-3d-data.cismet.de`,
sowie `docs/data/` (`scene.json`, `georef.json`, `mask.png`, `splat.spz`). `?splat=0` lädt den Splat nicht.

## Bedienung

1. Ansicht einstellen.

   | Eingabe | Wirkung |
   |---|---|
   | Linke Taste ziehen | umsehen |
   | Rechte Taste oder Umschalt + ziehen | um den Punkt unter dem Zeiger kreisen |
   | Mittlere Taste ziehen | verschieben |
   | Mausrad | zum Punkt unter dem Zeiger hin oder weg |
   | W A S D, Q / E | laufen, tiefer / höher (Umschalt: schnell) |
   | Pfeiltasten | drehen und neigen |
   | Z / C, X | rollen, Roll auf 0 |
   | Regler rechts unten | vertikales FOV |

   Tasten wirken nicht, solange ein Eingabefeld oder Knopf aktiv ist (einmal ins Bild klicken). Touch-Gesten sind
   nicht gesondert umgesetzt.
2. **+ Folie aus Ansicht** (Taste N): neue Folie hinter der ausgewählten.
3. Links: Folie anklicken (fährt die Ansicht an), per Ziehen oder ↑ ↓ umordnen.
4. Rechts: Titel, Notiz, Zeiten, Kamerawerte; überschreiben, duplizieren, löschen.
5. Optional **Zielpunkt**: "Im Bild anklicken". Getroffen wird die Mesh-Oberfläche, nicht der Splat. Ohne Treffer
   wird eine Hilfsebene in 142,5 m Höhe benutzt (mit Hinweis). "Kamera darauf richten" setzt Heading und Pitch.
6. **Abspielen**, Zeitleiste, "ab Folie". Esc hält an.
7. **Export JSON** (oder Kopieren) und die Datei an uns schicken. **Import** auch per Hineinziehen.

Das Bildformat (Vorgabe 16:9) bestimmt den sichtbaren Ausschnitt. Es steht **nicht** im JSON: Das Format legt nur das
vertikale FOV fest. Seitenverhältnis des Renderings bitte mit angeben.

Zwischengespeichert wird im `localStorage` des Browsers (gleiche Adresse = gleicher Stand). Das ist keine Sicherung:
vor Browserwechsel oder zum Weitergeben exportieren. Zwei gleichzeitig offene Tabs überschreiben sich gegenseitig.

Der Stadtserver ist teils sehr langsam (im Test 25 bis 40 s je Kachel). Bis eine Ansicht vollständig ist, können
Minuten vergehen; so lange sieht man grobe Ersatzflächen, die den Splat verdecken können. "Vorschaubilder neu
erzeugen" wartet je Folie höchstens 30 s und meldet unvollständige Bilder.

## Übergabeformat `wupp-story` Version 1

Schema: [`docs/story/story.schema.json`](../docs/story/story.schema.json) ·
Beispiel: [`docs/story/beispiel.story.json`](../docs/story/beispiel.story.json)

```json
{"format": "wupp-story", "version": 1, "slides": [{
  "id": "s-1", "title": "Start", "note": "",
  "camera": {"lon": 7.13775, "lat": 51.25488, "height": 190, "heading": 18, "pitch": -33, "roll": 0, "fovY": 55},
  "target": null,
  "transitionSeconds": 0, "holdSeconds": 2
}]}
```

Alle Felder sind verbindlich.

| Feld | Bedeutung |
|---|---|
| `id` | eindeutiger, nicht leerer Text |
| `title`, `note` | Text, darf leer sein |
| `camera.lon`, `camera.lat` | Grad, WGS84 / ETRS89 wie im Mesh |
| `camera.height` | Ellipsoidhöhe in Metern (Boden an der Kreuzung ca. 142 m) |
| `camera.heading` | Grad von Nord im Uhrzeigersinn |
| `camera.pitch` | Grad, negativ = nach unten, -90 .. 90 |
| `camera.roll` | Grad, positiv = Kamera dreht im Uhrzeigersinn um die Blickachse (rechter Rand sinkt) |
| `camera.fovY` | **vertikaler** Öffnungswinkel in Grad |
| `target` | `null` oder `{lon, lat, height}`. Nur Information, steuert die Interpolation nicht |
| `transitionSeconds` | Dauer des Übergangs **in** diese Folie (bei der ersten ohne Wirkung); 0 = harter Schnitt |
| `holdSeconds` | Standzeit; 0 = ohne Stopp durchfliegen |

Höhen stammen aus dem System des Mesh und sind als Ellipsoidhöhe interpretiert; gegen amtliche Höhen wurde das
nicht geprüft (siehe Haupt-README).

## Kamerafahrt berechnen: `docs/story/camera-path.js`

ES-Modul ohne Abhängigkeiten, läuft in Browser und Node.

```js
import { createCameraPath, cameraFrame } from './story/camera-path.js';

const path = createCameraPath(story);               // prüft die Story, wirft bei Fehlern
for (let k = 0; k < path.frameCount(30); k++) {
  const cam = path.sample(k / 30);                  // lon, lat, height, heading, pitch, roll, fovY, slideIndex, phase
  const { position, direction, up } = cameraFrame(cam);   // ECEF
}
```

Weitere Exporte: `sampleCamera(story, t)`, `validateStory(story)`, `geodeticToEcef`, `ecefToGeodetic`, `lookAtAngles`.

Verhalten:

- Zeitverlauf: Halt Folie 1, Übergang nach 2, Halt 2, … `path.times[i]` enthält `arrive` und `depart`.
- Quintische Hermite-Segmente mit Beschleunigung 0 an jeder Folie: Position, Geschwindigkeit und Beschleunigung sind
  stetig (außer bei Schnitten).
- An Folien mit `holdSeconds > 0`, am Anfang und am Ende steht die Kamera (weiches An- und Ausschwingen).
- Folien mit `holdSeconds = 0` werden durchflogen. Die Geschwindigkeit dort ist begrenzt, damit nichts überschwingt;
  sehr ungleiche Strecken oder Dauern ergeben spürbares Abbremsen. Das Tempo ist nicht bogenlängen-konstant.
- Position wird in ECEF interpoliert, Winkel auf dem kürzesten Drehweg (maximal 180° je Übergang; für größere
  Drehungen Zwischenfolien setzen).
- Winkel werden einzeln interpoliert. Nahe `pitch = ±90°` kann das zu ungewollten Drehungen führen.
- Keine Kollisionsprüfung: Die Bahn kann durch Gebäude führen. In der Vorschau kontrollieren.

### Anbindung an den three.js-Hauptviewer (Vorschlag, noch nicht eingebaut)

Wie in `src/common.js` führt `ecef = rigid * enu` mit der orthonormalisierten Tileset-Matrix `rigid`:

```js
const enuFromEcef = rigid.clone().invert();          // rigid wie in createWorld()
const f = cameraFrame(path.sample(t));
const point = new THREE.Vector3(...f.position).applyMatrix4(enuFromEcef);
const dir = (v) => new THREE.Vector3(...v).transformDirection(enuFromEcef).applyQuaternion(Q_ENU_TO_WORLD);
camera.position.copy(enuToWorld(point));              // bei unskaliertem root
camera.up.copy(dir(f.up));
camera.lookAt(camera.position.clone().add(dir(f.direction)));
camera.fov = path.sample(t).fovY;                     // three.js: ebenfalls vertikal
camera.updateProjectionMatrix();
```

Für ein sauberes Rendering je Bild warten, bis die Mesh-Kacheln geladen und die Splats sortiert sind; nicht in
Echtzeit aufnehmen.

## Splat

### In diesem Editor (ohne ion)

CesiumJS lädt keine rohe `.spz`-Datei, aber 3D Tiles mit `KHR_gaussian_splatting` und
`KHR_gaussian_splatting_compression_spz_2`. Der Dekoder von CesiumJS 1.147.0 (`@spz-loader/core` 0.3.1) bricht
bei der lokalen Datei (SPZ **Version 4**, ZSTD) ab (im Browser geprüft). `splat-convert.js` macht daher im Browser:

1. `docs/data/splat.spz` laden, die Datenströme mit fzstd entpacken,
2. unverändert als SPZ Version 3 (gzip) zusammensetzen,
3. in ein GLB mit einer einzigen Kachel verpacken (Blob-URL),
4. mit der Matrix `rigid * Georeferenz * (Z-oben -> Y-oben)` platzieren.

Es entsteht keine zusätzliche Datei im Repository. Einschränkungen: nur Grundfarbe (ohne Kugelflächenfunktionen,
spart Speicher), keine Detailstufen, ca. 38 MB Download, Umwandlung bei jedem Seitenaufruf. Die Splat-Unterstützung
ist in CesiumJS als experimentell gekennzeichnet; bei einem Versionswechsel neu testen. Ändert sich das Format von
`splat.spz` (anderes als Version 4), muss `splat-convert.js` angepasst werden. Das Aussehen kann vom Hauptviewer
(Spark) abweichen.

Zur Orientierung zeigt die orange Linie den Umriss aus `mask.png` (Fläche, in der der Splat das Mesh ersetzt), auf
einer einheitlichen Splat-Höhe gezeichnet. "Mesh im Splat ausblenden" schneidet das Mesh dort wie im Hauptviewer aus.

### Falls der Splat in Cesium ion / Stories erscheinen soll (nicht getestet)

- Laut [API-Beschreibung](https://ion.cesium.com/openapi.yaml): Upload als **PLY** (nicht SPZ), `sourceType`
  `POINT_CLOUD` mit `options.gaussianSplats: true`. Ausgangsdatei wäre `../splat.ply`.
- Georeferenz muss mitgegeben bzw. in ion gesetzt werden (Werte aus `georef.json`; Drehung und Maßstab 1,256885
  beachten, ggf. vorher in die PLY einrechnen). Ob die Ausrichtung dabei exakt erhalten bleibt, ist zu prüfen.
- Alternativ ein selbst erzeugtes 3D-Tiles-Paket als `3DTILES` hochladen.
- Nötig sind ein ion-Konto, ein passender Plan (siehe Lizenz oben) und die Klärung, ob die Bilddaten dorthin dürfen.
  Ob Stories Splat-Assets korrekt darstellt, ist hier nicht belegt.
- Auch dann gäbe es keinen dokumentierten Export der Stories-Folien in dieses Format.

Hintergrund: [Cesium-Blog zu Splats mit 3D Tiles](https://cesium.com/blog/2026/04/27/3d-gaussian-splats-lod/),
[CesiumJS-Änderungsliste](https://github.com/CesiumGS/cesium/blob/main/CHANGES.md)

## Tests

Aus `webviewer/` (Node 22.15 oder neuer für den ZSTD-Test, sonst wird er übersprungen):

    node --test story/*.test.mjs

Abgedeckt: Prüfung, Zeitverlauf, Stetigkeit, kürzester Drehweg, Überschwingen, Kameraachsen, Folienoperationen,
Splat-Umwandlung. Nicht automatisch getestet: Oberfläche und Cesium-Szene.

## Daten

3D-Mesh: Stadt Wuppertal. Nutzungsbedingungen der Stadt für Veröffentlichung und Renderings wurden hier nicht geprüft.

## Einblendungen je Folie (optional, `data`)

```json
"data": {"parcels": true, "signs": true, "trees": false, "info": "VZ-14"}
```

- `parcels`, `signs`, `trees`: Ebene sichtbar. Sie fährt beim Abflug zu dieser Folie animiert ein bzw. aus
  (Flurstücke und Bäume 1,6 s, Zeichen 1,2 s).
- `info`: Fachdatenfenster zu einem Verkehrszeichen (`VZ-xx`), Baum (`B-xx`) oder Flurstück (ALKIS-OID). Erscheint
  0,2 s nach der Ankunft und verschwindet beim Weiterflug; für die Lesbarkeit mindestens 3 s Haltezeit.
- Eine Story ohne `data` wird wie bisher ohne Einblendungen gerendert.

Der Editor zeigt die Einblendungen nicht selbst. **Vorschau mit Fachdaten** öffnet `docs/preview.html` mit
derselben Logik wie das Video (`src/story-scene.js`); der Editor muss dafür über `npm start` laufen (gleiche
Adresse wie die Vorschau). Beispiel: `preview.html?story=story/demo-fachdaten.story.json`.
Die verknüpften Gebäude werden beim Start von `ogc-api.nrw.de` geladen.

    node tools/render/render.mjs stories/meine.json

Mit `--ohne-splat` entsteht eine Fassung nur mit dem Stadtmodell (`..._nur-mesh_...`).

Jeder Lauf schreibt neue Dateien `renders/<story>_<JJJJMMTT-HHMMSS>.mp4` samt der verwendeten `.json`; ältere Videos
bleiben erhalten. Die Einzelbilder in `.cache/frames/` werden nach erfolgreichem Video gelöscht.
