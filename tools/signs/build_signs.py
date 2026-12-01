#!/usr/bin/env python3
"""Erzeugt docs/data/signs.json aus tools/signs/messungen.json, docs/data/georef.json und parcels.json.

Nach einer geänderten Georeferenz einfach erneut ausführen: python3 tools/signs/build_signs.py
Die Boxen bleiben in Splat-Koordinaten; Fußpunkt in ENU, Flurstück und Richtung werden neu berechnet.
"""
import datetime
import json
import math
from pathlib import Path

import numpy as np

HERE = Path(__file__).resolve().parent
DATA = HERE.parent.parent / 'docs' / 'data'
CENTER = [-4.0, 0.42, 5.0]  # Kreuzungsmitte (Splat)
NEAR_M = 1.0  # bis zu diesem Abstand wird das Nachbarflurstück genannt


def load(path):
    return json.loads(path.read_text(encoding='utf-8'))


def quat_matrix(x, y, z, w):
    n = math.sqrt(x * x + y * y + z * z + w * w)
    x, y, z, w = x / n, y / n, z / n, w / n
    return np.array([[1 - 2 * (y * y + z * z), 2 * (x * y - w * z), 2 * (x * z + w * y)],
                     [2 * (x * y + w * z), 1 - 2 * (x * x + z * z), 2 * (y * z - w * x)],
                     [2 * (x * z - w * y), 2 * (y * z + w * x), 1 - 2 * (x * x + y * y)]])


def inside(p, ring):
    x, y = p
    hit = False
    j = len(ring) - 1
    for i in range(len(ring)):
        (xi, yi), (xj, yj) = ring[i], ring[j]
        if (yi > y) != (yj > y) and x < (xj - xi) * (y - yi) / (yj - yi) + xi:
            hit = not hit
        j = i
    return hit


def segment_distance(p, a, b):
    ab = b - a
    t = 0.0 if not ab.any() else float(np.clip((p - a) @ ab / (ab @ ab), 0, 1))
    return float(np.linalg.norm(p - a - t * ab))


def main():
    georef = load(DATA / 'georef.json')
    parcels = load(DATA / 'parcels.json')
    R = quat_matrix(*georef['quaternion_xyzw'])
    s = georef['scale']
    t = np.array(georef['translation_enu'])
    enu = lambda p: s * R @ np.array(p) + t
    center = enu(CENTER)

    def parcel_at(p):
        for parcel in parcels['parcels']:
            if any(inside(p, ring) for ring in parcel['rings']):
                return parcel
        return None

    entries = []
    for m in load(HERE / 'messungen.json')['signs']:
        foot = enu(m['foot_splat'])
        p = foot[:2]
        bearing = math.degrees(math.atan2(p[0] - center[0], p[1] - center[1])) % 360
        entries.append((bearing, -enu(m['center'])[2], m, foot))
    entries.sort(key=lambda e: (round(e[0]), e[1]))

    ids = {m['key']: f'VZ-{i:02d}' for i, (_, _, m, _) in enumerate(entries, 1)}
    names = ['Nord', 'Nordost', 'Ost', 'Südost', 'Süd', 'Südwest', 'West', 'Nordwest']
    signs = []
    for bearing, _, m, foot in entries:
        p = foot[:2]
        parcel = parcel_at(p)
        # nächste echte Flurstücksgrenze (edges enthält keine Kachelschnitte)
        dist, edge = min((segment_distance(p, np.array(e[:2]), np.array(e[2:])), e) for e in parcels['edges'])
        # alle Flurstücke, die näher als NEAR_M am Fußpunkt liegen (mit Abstand)
        near = []
        for other in parcels['parcels']:
            if parcel and other['id'] == parcel['id']:
                continue
            d = min(segment_distance(p, np.array(ring[i - 1]), np.array(ring[i]))
                    for ring in other['rings'] for i in range(len(ring)))
            if d < NEAR_M:
                near.append({'alkis_id': other['id'], 'alkis_oid': other.get('oid'), 'abstand_m': round(d, 2)})
        near.sort(key=lambda n: n['abstand_m'])
        label = lambda q: f"{q['gemarkung']}-{q['flur']}-{q['flurstueck']}" if q else None
        note = m['hinweis']
        if note:
            note = note.replace('VZ A', ids['A'])
        signs.append({
            'id': ids[m['key']], 'type': m['type'], 'stvo': m['stvo'], 'zusatz': m['zusatz'],
            'direction': names[int((bearing + 22.5) // 45) % 8], 'bearing_deg': round(bearing),
            'distance_m': round(float(np.linalg.norm(p - center[:2])), 1),
            'center': m['center'], 'size': m['size'], 'yaw_deg': m['yaw_deg'],
            'alkis_id': parcel['id'] if parcel else None, 'alkis_oid': parcel.get('oid') if parcel else None,
            'flurstueck': label(parcel),
            'adresse': (parcel.get('adresse') or '').strip() or None if parcel else None,
            'foot_enu': [round(float(v), 2) for v in foot],
            'grenzabstand_m': round(dist, 2),
            'nachbarflurstuecke': near,
            'mast': m['mast'], 'fusspunkt_methode': m['fusspunkt_methode'],
            'fuss_unsicherheit_m': m['fuss_unsicherheit_m'],
            'confidence': m['confidence'], 'hinweis': note, 'box_quelle': m['box_quelle'],
        })
    out = {
        'method': 'Sichtung gerenderter Splat-Ansichten und Originalfotos (SfM per ICP auf den Splat registriert); '
                  'Boxen aus Splat-Ebenenfit, bei unscharfen Stellen aus Fototriangulation; '
                  'Flurstück per Punkt-in-Polygon am Mastfußpunkt (ALKIS)',
        'created': datetime.date.today().isoformat(),
        'signs': signs,
    }
    (DATA / 'signs.json').write_text(json.dumps(out, ensure_ascii=False, indent=1) + '\n', encoding='utf-8')
    for x in signs:
        print(x['id'], x['mast'], f"{x['type']:34s}", x['stvo'], f"{x['direction']:8s}", x['bearing_deg'], x['distance_m'],
              x['alkis_id'], x['flurstueck'], x['adresse'], x['grenzabstand_m'], x['nachbarflurstuecke'], x['confidence'])


if __name__ == '__main__':
    main()
