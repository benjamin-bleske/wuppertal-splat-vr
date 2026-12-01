#!/usr/bin/env python3
"""Erzeugt docs/data/trees.json: Begrenzungsbox je Baum im Splat, Flurstück und städtische Fachdaten.

Eingaben: tools/baeume/messungen.json (Stammlagen), tools/baeume/stadtdaten.json (node tools/fetch_baumdaten.mjs),
../splat.ply, docs/data/georef.json, docs/data/parcels.json.
Aufruf vom Ordner webviewer: python3 tools/baeume/build_trees.py
"""
import datetime
import math
import sys
from pathlib import Path

import numpy as np

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE.parent / 'signs'))
from build_signs import CENTER, DATA, NEAR_M, inside, load, quat_matrix, segment_distance  # noqa: E402
import json  # noqa: E402

PLY = DATA.parent.parent.parent / 'splat.ply'
CROWN_MIN = 3.0     # m über dem Stammfuß: darunter zählt kein Laub zur Krone
CROWN_RADIUS = 5.5  # m um die Stammachse
HALF_STREET = 6.3   # m quer zur Straßenachse; weiter außen liegen Fassaden
VOXEL, VOXEL_MIN = 0.5, 4  # vereinzelte Splats verwerfen
MATCH_M = 1.5       # Stammfuß darf so weit außerhalb eines Umrings liegen


def ring_distance(p, rings):
    if any(inside(p, r) for r in rings):
        return 0.0
    return min(segment_distance(p, np.array(r[i - 1]), np.array(r[i])) for r in rings for i in range(len(r)))


def main():
    georef = load(DATA / 'georef.json')
    parcels = load(DATA / 'parcels.json')
    measured = load(HERE / 'messungen.json')
    city = load(HERE / 'stadtdaten.json')
    R = quat_matrix(*georef['quaternion_xyzw'])
    s = georef['scale']
    t = np.array(georef['translation_enu'])
    enu = lambda p: s * np.asarray(p) @ R.T + t
    center = enu(CENTER)

    raw = PLY.read_bytes()
    G = np.frombuffer(raw, np.float32, offset=raw.index(b'end_header\n') + 11).reshape(-1, 59)
    colour = 0.5 + 0.28209 * G[:, 11:14]
    leaf = ((colour[:, 1] > colour[:, 0] * 1.04) & (colour[:, 1] > colour[:, 2] * 1.04)
            & (1 / (1 + np.exp(-G[:, 10])) > 0.2))
    S = G[leaf, :3].astype(float)
    P = enu(S)

    az = math.radians(measured['street_azimuth_deg'])
    along = np.array([math.sin(az), math.cos(az)])
    across = np.array([-along[1], along[0]])
    feet = np.array([enu(m['foot_splat']) for m in measured['trees']])
    axes = np.array([enu(m['crown_axis_splat']) for m in measured['trees']])

    # Laub in der Straße, dicht genug, dem nächsten Stamm zugeordnet
    dist = np.linalg.norm(P[:, None, :2] - axes[None, :, :2], axis=2)
    owner = dist.argmin(1)
    keep = ((dist.min(1) < CROWN_RADIUS) & (P[:, 2] - feet[owner, 2] > CROWN_MIN)
            & (np.abs((P[:, :2] - center[:2]) @ across) < HALF_STREET))
    cells = np.floor(P / VOXEL).astype(np.int64)
    _, index, count = np.unique(cells[keep], axis=0, return_inverse=True, return_counts=True)
    dense = np.zeros(len(P), bool)
    dense[np.flatnonzero(keep)[count[index.ravel()] >= VOXEL_MIN]] = True

    # Boxachsen im Splat: x entlang der Straße, y nach unten, z quer (wie yaw_deg der Verkehrszeichen)
    direction = R.T @ np.array([along[0], along[1], 0])
    yaw = math.atan2(-direction[2], direction[0])
    ex = np.array([math.cos(yaw), 0, -math.sin(yaw)])
    ez = np.array([math.sin(yaw), 0, math.cos(yaw)])

    def parcel_of(p):
        return next((q for q in parcels['parcels'] if any(inside(p, r) for r in q['rings'])), None)

    entries = []
    for i, m in enumerate(measured['trees']):
        p = feet[i][:2]
        bearing = math.degrees(math.atan2(p[0] - center[0], p[1] - center[1])) % 360
        entries.append((bearing, i, m))
    entries.sort()

    trees, outlines = [], {'2021': {}, '2025': {}}
    for number, (bearing, i, m) in enumerate(entries, 1):
        tree_id = f'B-{number:02d}'
        foot = np.array(m['foot_splat'])
        crown = S[dense & (owner == i)] - foot
        x, z = crown @ ex, crown @ ez
        x0, x1 = min(np.percentile(x, 1), -0.3 / s), max(np.percentile(x, 99), 0.3 / s)
        z0, z1 = min(np.percentile(z, 1), -0.3 / s), max(np.percentile(z, 99), 0.3 / s)
        top = np.percentile(crown[:, 1], 0.5)  # y nach unten: kleinster Wert = höchster Punkt
        middle = foot + ex * (x0 + x1) / 2 + ez * (z0 + z1) / 2 + np.array([0, top / 2, 0])

        p = feet[i][:2]
        parcel = parcel_of(p)
        edge = min(segment_distance(p, np.array(e[:2]), np.array(e[2:])) for e in parcels['edges'])
        near = []
        for other in parcels['parcels']:
            if parcel and other['id'] == parcel['id']:
                continue
            d = ring_distance(p, other['rings'])
            if d < NEAR_M:
                near.append({'alkis_id': other['id'], 'alkis_oid': other.get('oid'), 'abstand_m': round(d, 2)})

        def match(key):
            hits = [(ring_distance(p, f['rings']), f) for f in city[key]['features']]
            d, f = min(hits, key=lambda h: h[0])
            return f if d <= MATCH_M else None

        species = match('arten_2021')
        entry = {
            'id': tree_id, 'bearing_deg': round(bearing),
            'distance_m': round(float(np.linalg.norm(p - center[:2])), 1),
            'center': [round(float(v), 3) for v in middle],
            'size': [round(float(v), 3) for v in (x1 - x0, -top, z1 - z0)],
            'yaw_deg': round(math.degrees(yaw), 2),
            'foot': m['foot_splat'], 'foot_enu': [round(float(v), 2) for v in feet[i]],
            'splat_hoehe_m': round(float(-top * s), 1),
            'art': species['pred_art'] if species else None,
            'art_sicherheit_prozent': round(species['pred_prob']) if species else None,
            'art_fid': species['fid'] if species else None,
            'alkis_id': parcel['id'] if parcel else None, 'alkis_oid': parcel.get('oid') if parcel else None,
            'flurstueck': f"{parcel['gemarkung']}-{parcel['flur']}-{parcel['flurstueck']}" if parcel else None,
            'grenzabstand_m': round(float(edge), 2), 'nachbarflurstuecke': near,
        }
        for year in ('2021', '2025'):
            f = match(f'umringe_{year}')
            entry[f'krone_{year}'] = None
            if not f:
                continue
            entry[f'krone_{year}'] = {
                'fid': f['fid'], 'hoehe_max_m': round(f['height_max'], 1), 'hoehe_mittel_m': round(f['height_mea'], 1),
                'flaeche_m2': round(f['area'], 1),
            }
            outline = outlines[year].setdefault(f['fid'], {
                'fid': f['fid'], 'hoehe_max_m': round(f['height_max'], 1), 'rings': f['rings'], 'baeume': [],
                'art': None, 'art_sicherheit_prozent': None, 'art_fid': None,
            })
            outline['baeume'].append(tree_id)
            if year == '2021' and species:  # Arten stammen aus dem Jahrgang 2021
                outline['art'] = species['pred_art']
                outline['art_sicherheit_prozent'] = round(species['pred_prob'])
                outline['art_fid'] = species['fid']
        trees.append(entry)

    # ein städtischer Umring kann mehrere Stämme überdecken
    for entry in trees:
        for year in ('2021', '2025'):
            crown = entry[f'krone_{year}']
            if crown:
                crown['gemeinsam_mit'] = [b for b in outlines[year][crown['fid']]['baeume'] if b != entry['id']]

    out = {
        'method': measured['method'] + '; Krone aus grünen Splats am nächsten Stamm; Flurstück per Punkt-in-Polygon '
                  'am Stammfuß (ALKIS); Fachdaten über den städtischen Kronenumring am Stammfuß',
        'sources': {k: city[k]['source'] for k in ('umringe_2021', 'umringe_2025', 'arten_2021')},
        'fetched': city['fetched'], 'created': datetime.date.today().isoformat(),
        'trees': trees,
        'outlines': {year: list(items.values()) for year, items in outlines.items()},
    }
    (DATA / 'trees.json').write_text(json.dumps(out, ensure_ascii=False, indent=1) + '\n', encoding='utf-8')
    for e in trees:
        print(e['id'], e['bearing_deg'], e['distance_m'], 'size', e['size'], 'H', e['splat_hoehe_m'], e['art'],
              e['art_sicherheit_prozent'], e['flurstueck'], e['alkis_oid'], e['grenzabstand_m'],
              [(e[f'krone_{y}'] or {}).get('hoehe_max_m') for y in ('2021', '2025')],
              [(e[f'krone_{y}'] or {}).get('gemeinsam_mit') for y in ('2021', '2025')])


if __name__ == '__main__':
    main()
