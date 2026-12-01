#!/usr/bin/env python3
"""Pruefbilder: jede Box aus docs/data/signs.json in 2 Splat-Ansichten und bis zu 2 Originalfotos.

Aufruf: python3 tools/signs/verify.py <render-Programm> <Zwischenordner>
(render-Programm: aus render.cpp uebersetzt, siehe README.md)
Zeilen je Zeichen: Splat aus Richtung Foto 1, Splat aus Kreuzungsmitte bzw. Foto 2, Foto 1, Foto 2.
Gelb = Box, gruener Kreis = Mastfusspunkt (wenn im Ausschnitt).
"""
import json
import math
import subprocess
import sys
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw, ImageFont

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
import colmap_read as colmap

WEB = HERE.parent.parent
PLY = WEB.parent / 'splat.ply'
CENTER = np.array([-4.0, -0.93, 5.0])
try:
    FONT = ImageFont.truetype('/System/Library/Fonts/Supplemental/Arial.ttf', 16)
except OSError:
    FONT = ImageFont.load_default(16)
T = json.loads((HERE / 'sfm2splat.json').read_text())
s, R, t = T['s'], np.array(T['R']), np.array(T['t'])
CAM, IMAGES = colmap.cameras(), colmap.images()
for im in IMAGES:
    im['C'] = s * R @ (-im['R'].T @ im['t']) + t


def project(im, p):
    x = ((p - t) @ R / s) @ im['R'].T + im['t']
    _, _, _, (fx, fy, cx, cy, k1, k2, p1, p2) = CAM[im['cam']]
    z = x[..., 2]
    u, v = x[..., 0] / z, x[..., 1] / z
    r = u * u + v * v
    d = 1 + k1 * r + k2 * r * r
    ud = u * d + 2 * p1 * u * v + p2 * (r + 2 * u * u)
    vd = v * d + p1 * (r + 2 * v * v) + 2 * p2 * u * v
    return np.stack([fx * ud + cx, fy * vd + cy], -1), z * s, r


def corners(sign):
    a = math.radians(sign['yaw_deg'])
    axes = [np.array([math.cos(a), 0, -math.sin(a)]), np.array([0, 1.0, 0]), np.array([math.sin(a), 0, math.cos(a)])]
    return np.array([np.array(sign['center'])
                     + sum(k * size / 2 * axis for k, size, axis in zip((i, j, l), sign['size'], axes))
                     for i in (-1, 1) for j in (-1, 1) for l in (-1, 1)])


def draw_box(image, uv):
    d = ImageDraw.Draw(image)
    for a in range(8):
        for bit in (1, 2, 4):
            if not a & bit:
                d.line([tuple(uv[a]), tuple(uv[a | bit])], fill=(255, 214, 10), width=2)


def best_photos(sign):
    c = np.array(sign['center'])
    a = math.radians(sign['yaw_deg'])
    n = np.array([math.sin(a), 0, math.cos(a)])
    found = []
    for im in IMAGES:
        uv, z, r = project(im, c)
        d = im['C'] - c
        dist = np.linalg.norm(d)
        facing = abs(d @ n) / dist
        if z > 0.5 and r < 0.8 and 250 < uv[0] < 3846 and 250 < uv[1] < 2750 and dist < 12 and facing > 0.4:
            found.append((dist * (1 + r) * (2 - facing), im['name'], im))
    out = []
    for _, _, im in sorted(found, key=lambda f: f[:2]):
        if all(np.linalg.norm(im['C'] - other['C']) > 1.8 for other in out):
            out.append(im)
        if len(out) == 2:
            break
    return out


def main():
    renderer, work = sys.argv[1], Path(sys.argv[2])
    work.mkdir(parents=True, exist_ok=True)
    out = HERE / 'pruefbilder'
    out.mkdir(exist_ok=True)
    signs = json.loads((WEB / 'docs/data/signs.json').read_text())['signs']
    jobs, views = [], {}
    for sign in signs:
        c = np.array(sign['center'])
        photos = best_photos(sign)
        half = max(sign['size'][:2]) * 0.5 + 0.35
        eyes = [photos[0]['C'] if photos else CENTER, photos[1]['C'] if len(photos) > 1 else CENTER]
        views[sign['id']] = (photos, eyes, half)
        for k, eye in enumerate(eyes):
            fov = 2 * math.degrees(math.atan(half / np.linalg.norm(eye - c)))
            jobs.append(f"{work}/{sign['id']}_{k} 600 600 {fov} " + ' '.join(map(str, [*eye, *c])))
    (work / 'jobs.txt').write_text('\n'.join(jobs) + '\n')
    subprocess.run([renderer, str(PLY), str(work / 'jobs.txt')], check=True)
    rows = []
    for sign in signs:
        c = np.array(sign['center'])
        photos, eyes, half = views[sign['id']]
        row = Image.new('RGB', (1600, 400), (40, 40, 40))
        for k, eye in enumerate(eyes):
            image = Image.open(work / f"{sign['id']}_{k}.ppm").convert('RGB')
            f = c - eye
            f /= np.linalg.norm(f)
            right = np.cross([0, 1, 0], f)
            right /= np.linalg.norm(right)
            down = np.cross(f, right)
            focal = 300 / (half / np.linalg.norm(eye - c))
            q = corners(sign) - eye
            draw_box(image, np.stack([300 + focal * (q @ right) / (q @ f), 300 + focal * (q @ down) / (q @ f)], 1))
            row.paste(image.resize((398, 398)), (k * 400, 0))
        for k, im in enumerate(photos):
            uv_c, z, _ = project(im, c)
            h = half * 2400 / z
            x0, y0, w = int(uv_c[0] - h), int(uv_c[1] - h), int(2 * h)
            crop = Image.open(colmap.DATASET / 'images' / im['name']).crop((x0, y0, x0 + w, y0 + w))
            crop = crop.convert('RGB').resize((600, 600), Image.LANCZOS)
            draw_box(crop, (project(im, corners(sign))[0] - [x0, y0]) * 600 / w)
            row.paste(crop.resize((398, 398)), (800 + k * 400, 0))
        d = ImageDraw.Draw(row)
        d.rectangle([0, 0, 390, 24], fill=(0, 0, 0))
        d.text((6, 4), f"{sign['id']} {sign['type']}", fill=(255, 230, 60), font=FONT)
        rows.append(row)
    for page, start in enumerate(range(0, len(rows), 4), 1):
        part = rows[start:start + 4]
        sheet = Image.new('RGB', (1600, 404 * len(part)), (255, 0, 255))
        for k, row in enumerate(part):
            sheet.paste(row, (0, 404 * k))
        sheet.save(out / f'boxen_{page}.jpg', quality=88)
    # Uebersicht: 8 Blickrichtungen aus der Mitte mit allen Boxen (ohne Verdeckungspruefung)
    jobs = []
    for k in range(8):
        a = math.radians(k * 45)
        tgt = CENTER + [math.cos(a), -0.05, math.sin(a)]
        jobs.append(f'{work}/mitte_{k} 1000 700 55 ' + ' '.join(map(str, [*CENTER, *tgt])))
    (work / 'jobs.txt').write_text('\n'.join(jobs) + '\n')
    subprocess.run([renderer, str(PLY), str(work / 'jobs.txt')], check=True)
    sheet = Image.new('RGB', (2000, 2800), (255, 0, 255))
    for k in range(8):
        a = math.radians(k * 45)
        f = np.array([math.cos(a), -0.05, math.sin(a)])
        f /= np.linalg.norm(f)
        right = np.cross([0, 1, 0], f)
        right /= np.linalg.norm(right)
        down = np.cross(f, right)
        focal = 500 / math.tan(math.radians(55) / 2)
        image = Image.open(work / f'mitte_{k}.ppm').convert('RGB')
        d = ImageDraw.Draw(image)
        for sign in signs:
            q = corners(sign) - CENTER
            z = q @ f
            if z.min() < 0.5:
                continue
            uv = np.stack([500 + focal * (q @ right) / z, 350 + focal * (q @ down) / z], 1)
            if uv[:, 0].max() < 0 or uv[:, 0].min() > 1000:
                continue
            draw_box(image, uv)
            d.text((uv[:, 0].min(), uv[:, 1].min() - 20), sign['id'], fill=(255, 230, 60), font=FONT)
        sheet.paste(image.resize((998, 698)), ((k % 2) * 1000, (k // 2) * 700))
    sheet.save(out / 'uebersicht_mitte.jpg', quality=88)


if __name__ == '__main__':
    main()
