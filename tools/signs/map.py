#!/usr/bin/env python3
"""Lageplan als Prüfbild: Flurstücksgrenzen, Hausumrisse, Splat-Wände (grau) und Mastfußpunkte."""
import json
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw

HERE = Path(__file__).resolve().parent
ROOT = HERE.parent.parent
data = lambda n: json.loads((ROOT / 'docs' / 'data' / n).read_text(encoding='utf-8'))
g, parcels, signs = data('georef.json'), data('parcels.json'), data('signs.json')['signs']
M = np.array(g['matrix_4x4_row_major']).reshape(4, 4)
raw = (ROOT.parent / 'splat.ply').read_bytes()
offset = raw.index(b'end_header\n') + 11
G = np.frombuffer(raw, np.float32, offset=offset).reshape(-1, 59)
m = (G[:, 1] < -1.2) & (G[:, 1] > -3) & (G[:, 10] > 1.0)
walls = G[m, :3] @ M[:3, :3].T + M[:3, 3]
center = M[:3, :3] @ [-4, 0.42, 5] + M[:3, 3]
size, span = 1600, 60.0
px = lambda e, n: (size / 2 + (e - center[0]) * size / span, size / 2 - (n - center[1]) * size / span)
density = np.histogram2d(walls[:, 0], walls[:, 1], bins=size // 2,
                         range=[[center[0] - span / 2, center[0] + span / 2], [center[1] - span / 2, center[1] + span / 2]])[0]
gray = 255 - (np.clip(density / 8, 0, 1) * 170).astype(np.uint8)
image = Image.fromarray(gray.T[::-1]).resize((size, size)).convert('RGB')
d = ImageDraw.Draw(image)
houses = parcels.get('houses', [])
for h in houses:
    seq = h if isinstance(h, list) else h.get('rings', [])
    for ring in seq:
        if ring and isinstance(ring[0], list):
            d.line([px(*p) for p in ring] + [px(*ring[0])], fill=(230, 140, 0), width=2)
for e1, n1, e2, n2 in parcels['edges']:
    d.line([px(e1, n1), px(e2, n2)], fill=(0, 90, 255), width=2)
for p in parcels['parcels']:
    if not p['label']:
        continue
    x, y = px(*p['label'])
    if 0 < x < size and 0 < y < size:
        d.text((x - 8, y - 5), p['flurstueck'], fill=(0, 60, 200), font_size=20)
masts = {}
for s in signs:
    masts.setdefault(s['mast'], []).append(s)
for items in masts.values():
    x, y = px(*items[0]['foot_enu'][:2])
    d.ellipse([x - 7, y - 7, x + 7, y + 7], fill=(220, 0, 0))
    d.text((x + 9, y - 10), ', '.join(i['id'][3:] for i in items), fill=(180, 0, 0), font_size=20)
x, y = px(*center[:2])
d.line([x - 12, y, x + 12, y], fill=(0, 0, 0), width=2)
d.line([x, y - 12, x, y + 12], fill=(0, 0, 0), width=2)
d.text((10, 10), 'Norden oben, Ausschnitt 60 m. Blau: ALKIS-Grenzen, Grau: Splat-Waende, Rot: Mastfuss (VZ-Nummern)',
       fill=(0, 0, 0), font_size=22)
image.save(HERE / 'pruefbilder' / 'lageplan.png')
