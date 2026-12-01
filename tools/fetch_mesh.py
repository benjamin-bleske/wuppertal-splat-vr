#!/usr/bin/env python3
"""Lädt die für die Szene nötigen b3dm-Kacheln nach docs/data/mesh/ (nah fein, fern grob).

Aufruf: python3 tools/fetch_mesh.py [--dry-run] [--render]
--render: feinere Auswahl für Videos nach .cache/render-mesh/ (nicht Teil der Webseite).
Kacheln werden unverändert gespeichert. Quelle: 3D-Mesh 2024 der Stadt Wuppertal.
"""
import concurrent.futures as cf, json, math, pathlib, sys, time, urllib.request
from urllib.parse import urljoin

BASE = "https://wupp-3d-data.cismet.de/mesh2024/"
DOCS = pathlib.Path(__file__).resolve().parent.parent / "docs"
OUT = DOCS / "data" / "mesh"
RENDER_OUT = pathlib.Path(__file__).resolve().parent.parent / ".cache" / "render-mesh"
RENDER_RINGS = [(45, 0.3), (90, 0.6), (160, 2.0), (300, 6.0), (600, 20.0), (1200, 70.0)]
CACHE = pathlib.Path(__file__).resolve().parent.parent / ".cache" / "mesh"
# (Abstand vom Kreuzungsmittelpunkt in m, größter zulässiger geometrischer Fehler in m)
RINGS = [(40, 0.6), (80, 2.0), (180, 7.0), (350, 20.0), (700, 60.0), (1200, 150.0)]


def get(url):
    path = CACHE / url[len(BASE):].replace("/", "_")
    if not path.exists():
        for attempt in range(4):
            try:
                data = urllib.request.urlopen(url, timeout=90).read()
                break
            except Exception:
                if attempt == 3:
                    raise
                time.sleep(2 * (attempt + 1))
        tmp = path.with_suffix(path.suffix + ".part")
        tmp.write_bytes(data)
        tmp.replace(path)
    return path.read_bytes()


def select(center):
    def distance(box):
        half = [sum(abs(box[3 + 3 * a + k]) for a in range(3)) for k in range(2)]
        return math.hypot(*(max(abs(box[k] - center[k]) - half[k], 0) for k in range(2)))

    picked = []

    def walk(node, url):
        assert "transform" not in node or url == BASE + "tileset.json", "unerwartete Kachel-Transformation in " + url
        d = distance(node["boundingVolume"]["box"])
        allowed = next((err for radius, err in RINGS if d <= radius), None)
        if allowed is None:
            return
        uri = node.get("content", {}).get("uri") or node.get("content", {}).get("url")
        if uri and uri.endswith(".json"):
            sub = urljoin(url, uri)
            return walk(json.loads(get(sub))["root"], sub)
        children = node.get("children", [])
        if children and (node["geometricError"] > allowed or not uri):
            for child in children:
                walk(child, url)
        elif uri:
            picked.append((d, node["geometricError"], urljoin(url, uri)))

    root = BASE + "tileset.json"
    walk(json.loads(get(root))["root"], root)
    return sorted(picked)


def main():
    global OUT, RINGS
    if "--render" in sys.argv:
        OUT, RINGS = RENDER_OUT, RENDER_RINGS
    CACHE.mkdir(parents=True, exist_ok=True)
    scene = json.loads((DOCS / "data" / "scene.json").read_text())
    tiles = select(scene["anchor_enu"][:2])
    for radius, err in RINGS:
        inner = max([r for r, _ in RINGS if r < radius], default=-1)
        print(f"bis {radius:5d} m: {sum(inner < t[0] <= radius for t in tiles):4d} Kacheln")
    print(len(tiles), "Kacheln gesamt")
    if "--dry-run" in sys.argv:
        return
    with cf.ThreadPoolExecutor(8) as pool:
        blobs = list(pool.map(lambda t: get(t[2]), tiles))
    OUT.mkdir(parents=True, exist_ok=True)
    for old in OUT.glob("*.b3dm"):
        old.unlink()
    manifest = []
    for (d, err, url), data in zip(tiles, blobs):
        assert data[:4] == b"b3dm", url
        name = url.rsplit("/", 1)[1]
        assert not (OUT / name).exists(), "doppelter Kachelname " + name
        (OUT / name).write_bytes(data)
        manifest.append({"file": name, "distance": round(d, 1), "error": err, "bytes": len(data),
                         "source": url[len(BASE):]})
    (OUT / "manifest.json").write_text(json.dumps({"base": BASE, "tiles": manifest}, separators=(",", ":")))
    print(f"{sum(map(len, blobs)) / 1e6:.1f} MB nach {OUT}")


main()
