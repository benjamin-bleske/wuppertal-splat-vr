#!/usr/bin/env python3
"""Kennzahlen der heruntergeladenen Kacheln (Dateigröße, Texturspeicher, Dreiecke)."""
import json, pathlib, struct
D = pathlib.Path(__file__).resolve().parent.parent / "docs" / "data" / "mesh"
size = pixels = tris = 0
tiles = json.loads((D / "manifest.json").read_text())["tiles"]
for t in tiles:
    d = (D / t["file"]).read_bytes()
    g = d[28 + sum(struct.unpack("<4I", d[12:28])):]
    n = struct.unpack("<I", g[12:16])[0]
    j, bn = json.loads(g[20:20 + n]), g[28 + n:]
    for im in j["images"]:
        v = j["bufferViews"][im["bufferView"]]
        x = bn[v.get("byteOffset", 0):][:v["byteLength"]]
        i = 2
        while i < len(x):
            if x[i + 1] in (0xC0, 0xC1, 0xC2):
                h, w = struct.unpack(">HH", x[i + 5:i + 9]); pixels += w * h; break
            i += 2 + struct.unpack(">H", x[i + 2:i + 4])[0]
    tris += sum(j["accessors"][p["indices"]]["count"] // 3 for m in j["meshes"] for p in m["primitives"])
    size += len(d)
print(f"{len(tiles)} Kacheln, {size / 1e6:.0f} MB, Texturen {pixels * 4 * 4 / 3 / 1e6:.0f} MB (halbiert {pixels * 4 / 3 / 1e6:.0f} MB), {tris / 1e6:.2f} Mio. Dreiecke")
