#!/usr/bin/env python3
"""Erweitert das Bodenhöhenraster (docs/data/ground.bin) aus den lokalen Mesh-Kacheln.

Im Bereich um die Kreuzung bleiben die vorhandenen Werte erhalten (dort ist die Straßenfläche des Splats eingearbeitet).
Aufruf nach fetch_mesh.py: python3 tools/ground.py
"""
import json, pathlib, struct
import numpy as np
from scipy import ndimage

DATA = pathlib.Path(__file__).resolve().parent.parent / "docs" / "data"
HALF, RES, CELL = 200.0, 0.5, 0.8

scene = json.loads((DATA / "scene.json").read_text())
Ae, An, Au = scene["anchor_enu"]
old_cfg = scene["ground"]
old = np.fromfile(DATA / old_cfg["file"], "<u2").reshape(old_cfg["size"], old_cfg["size"]) / 65535 * old_cfg["hrange"] + old_cfg["hmin"]

# Höchste Oberfläche je Zelle aus dicht abgetasteten Dreiecken
m = int(2 * (HALF + 20) / CELL)
e0, n0 = Ae - HALF - 20, An - HALF - 20
Z = np.full(m * m, -np.inf)
rng = np.random.default_rng(0)
for t in json.loads((DATA / "mesh" / "manifest.json").read_text())["tiles"]:
    if t["distance"] > HALF + 60:
        continue
    d = (DATA / "mesh" / t["file"]).read_bytes()
    g = d[28 + sum(struct.unpack("<4I", d[12:28])):]
    n = struct.unpack("<I", g[12:16])[0]
    j, bn = json.loads(g[20:20 + n]), g[28 + n:]

    def accessor(i):
        a = j["accessors"][i]; v = j["bufferViews"][a["bufferView"]]
        kind = {5123: "<u2", 5125: "<u4", 5126: "<f4"}[a["componentType"]]
        width = {"SCALAR": 1, "VEC3": 3}[a["type"]]
        item = np.dtype(kind).itemsize * width
        stride = v.get("byteStride", item)
        offset = v.get("byteOffset", 0) + a.get("byteOffset", 0)
        raw = np.frombuffer(bn, np.uint8, (a["count"] - 1) * stride + item, offset)
        return raw[(np.arange(a["count"])[:, None] * stride + np.arange(item)).ravel()].view(kind).reshape(a["count"], width)

    for node in j["nodes"]:
        shift = np.array(node.get("translation", [0, 0, 0]), float)
        for prim in j["meshes"][node["mesh"]]["primitives"]:
            P = accessor(prim["attributes"]["POSITION"]).astype(float) + shift
            P = np.stack([P[:, 0], -P[:, 2], P[:, 1]], 1)  # glTF (y oben) -> ENU
            F = accessor(prim["indices"]).reshape(-1, 3).astype(int)
            A, B, C = P[F[:, 0]], P[F[:, 1]], P[F[:, 2]]
            area = 0.5 * np.abs((B[:, 0] - A[:, 0]) * (C[:, 1] - A[:, 1]) - (C[:, 0] - A[:, 0]) * (B[:, 1] - A[:, 1]))
            fi = np.repeat(np.arange(len(F)), np.ceil(area / CELL**2 * 4).astype(int) + 3)
            r1, r2 = np.sqrt(rng.random(len(fi))), rng.random(len(fi))
            S = (1 - r1)[:, None] * A[fi] + (r1 * (1 - r2))[:, None] * B[fi] + (r1 * r2)[:, None] * C[fi]
            c = ((S[:, 0] - e0) / CELL).astype(int); r = ((S[:, 1] - n0) / CELL).astype(int)
            k = (c >= 0) & (c < m) & (r >= 0) & (r < m)
            np.maximum.at(Z, r[k] * m + c[k], S[k, 2])
Z = Z.reshape(m, m)
hole = ~np.isfinite(Z)
Z = Z[tuple(ndimage.distance_transform_edt(hole, return_distances=False, return_indices=True))]
# Gelände: große morphologische Öffnung entfernt Gebäude, nahe Oberflächenwerte werden übernommen
rough = ndimage.uniform_filter(ndimage.grey_opening(Z, size=(101, 101)), 50)
good = (Z - rough) < 1.2
filled = Z[tuple(ndimage.distance_transform_edt(~good, return_distances=False, return_indices=True))]
ground = ndimage.gaussian_filter(ndimage.median_filter(filled, 7), 3)

size = int(2 * HALF / RES)
ee = Ae - HALF + (np.arange(size) + 0.5) * RES
nn = An - HALF + (np.arange(size) + 0.5) * RES
rr, cc = np.meshgrid((nn - n0) / CELL - 0.5, (ee - e0) / CELL - 0.5, indexing="ij")
new = ndimage.map_coordinates(ground, [rr, cc], order=1, mode="nearest")
rr, cc = np.meshgrid((nn - old_cfg["n0"]) / old_cfg["res"] - 0.5, (ee - old_cfg["e0"]) / old_cfg["res"] - 0.5, indexing="ij")
kept = ndimage.map_coordinates(old, [rr, cc], order=1, mode="nearest")
weight = np.clip((50 - np.hypot(*np.meshgrid(ee - Ae, nn - An))) / 15, 0, 1)
result = weight * kept + (1 - weight) * new
diff = np.abs(kept - new)[weight == 1]
print(f"Abweichung neu/alt im Kreuzungsbereich: Median {np.median(diff):.2f} m")
hmin = float(np.floor(result.min())); hrange = float(np.ceil(result.max() - hmin) + 1)
np.round((result - hmin) / hrange * 65535).astype("<u2").tofile(DATA / "ground.bin")
scene["ground"] = {"file": "ground.bin", "size": size, "res": RES, "e0": Ae - HALF, "n0": An - HALF, "hmin": hmin, "hrange": hrange}
(DATA / "scene.json").write_text(json.dumps(scene, indent=1))
