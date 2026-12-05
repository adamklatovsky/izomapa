"""Ilustrační žáby: bezpečná místa na břehu, malé polohy v overlay a stromy po čtvercích."""
from __future__ import annotations

import hashlib
import json
import math
from pathlib import Path

import shapely
from shapely.geometry import LineString, Point, Polygon

# Celý skok (0,6 m) i tělo musí zůstat na bezpečném místě, včetně zaokrouhlení poloh.
VOLNO = 1.1
# treeShapes prohledává buňky 16 m: -4 až +2 v každé ose. 114 m kryje i skok a diagonálu.
DOSAH_STROMU = 114.0


def konfigurace(raw):
    if not isinstance(raw, dict):
        raise ValueError('zaby: konfigurace musí být objekt')
    for key in ('enabled', 'breh_auto'):
        if key in raw and not isinstance(raw[key], bool):
            raise ValueError(f'zaby: {key} musí být boolean')
    n = raw.get('max_zab', 32)
    if isinstance(n, bool) or not isinstance(n, int) or not 0 <= n <= 64:
        raise ValueError('zaby: max_zab musí být celé číslo 0–64')
    ha = raw.get('rybniky_ha', 0.5)
    if isinstance(ha, bool) or not isinstance(ha, (int, float)) or not math.isfinite(ha) or ha < 0:
        raise ValueError('zaby: rybniky_ha musí být nezáporné konečné číslo')
    for key in ('mista', 'vynechat'):
        points = raw.get(key, [])
        if not isinstance(points, list):
            raise ValueError(f'zaby: {key} musí být seznam [lat, lon]')
        for q in points:
            if (not isinstance(q, list) or len(q) != 2
                    or any(isinstance(v, bool) or not isinstance(v, (int, float)) or not math.isfinite(v) for v in q)
                    or not -90 <= q[0] <= 90 or not -180 <= q[1] <= 180):
                raise ValueError(f'zaby: neplatné souřadnice v {key}: {q!r}')
    return n, ha


def mista(vody, mapa, prekazky=(), rucne=(), maximum=32, auto=True):
    """Vrací až maximum bodů [x, y]; kolem každého je celý bezpečný kruh VOLNO metrů."""
    voda = shapely.union_all(vody)
    blok = shapely.union_all(list(prekazky))
    bezpecno = mapa.difference(voda).difference(blok)
    shapely.prepare(bezpecno)
    out = []

    def pridej(x, y):
        p = Point(round(x, 2), round(y, 2))
        if not bezpecno.covers(p.buffer(VOLNO)):
            return False
        if any(p.distance(Point(q)) < 4 for q in out):
            return False
        out.append([p.x, p.y])
        return True

    for x, y in rucne:
        if len(out) >= maximum:
            break
        if not pridej(x, y):
            print(f'zaby: ruční místo {x:.2f}, {y:.2f} vynecháno (voda, překážka, okraj mapy nebo jiné místo)')
    if not auto or len(out) >= maximum:
        return out
    for lake in vody:
        parts = getattr(lake, 'geoms', [lake])
        for p in parts:
            if p.geom_type != 'Polygon':
                continue
            edge = LineString(p.exterior.coords)
            outer = Polygon(p.exterior)
            # Omezený počet kandidátů i pro velmi dlouhý břeh; ostrovy nejsou automatická místa.
            count = min(256, max(1, int(edge.length / 15)))
            for i in range(count):
                if len(out) >= maximum:
                    return out
                d = (i + 0.5) * edge.length / count
                a, b = edge.interpolate(max(0, d - 0.5)), edge.interpolate(min(edge.length, d + 0.5))
                dx, dy = b.x - a.x, b.y - a.y
                length = math.hypot(dx, dy)
                if not length:
                    continue
                c = edge.interpolate(d)
                nx, ny = -dy / length, dx / length
                for side in (1, -1):
                    x, y = c.x + side * nx * 2, c.y + side * ny * 2
                    if not outer.covers(Point(x, y)) and pridej(x, y):
                        break
    return out


def build_overlay(ctx):
    f = ctx['data_file']
    if not f.is_file():
        return False
    raw = json.loads(f.read_text(encoding='utf-8'))
    maximum, ha = konfigurace(raw)
    if not raw.get('enabled', True) or not maximum:
        return False
    import geo
    loc = lambda q: tuple(float(v) for v in geo.to_local(q[1], q[0]))
    rucne = [loc(q) for q in raw.get('mista', [])]
    from nastroje.vody import vody as z_dat
    lakes = z_dat(ha, vynechat=[loc(q) for q in raw.get('vynechat', [])]) if ctx.get('build_dir') else []
    if not lakes and not rucne:
        return False
    centers = [geo.chunk_center(c) for c in geo.CHUNKS]
    mapa = shapely.union_all([shapely.box(x - geo.HALF, y - geo.HALF, x + geo.HALF, y + geo.HALF) for x, y in centers])
    okoli = shapely.union_all([*lakes, *[Point(q) for q in rucne]]).buffer(DOSAH_STROMU + 2)
    prekazky, trees = [], {}
    for c in geo.CHUNKS:
        ox, oy = geo.chunk_center(c)
        if not okoli.intersects(shapely.box(ox - geo.HALF, oy - geo.HALF, ox + geo.HALF, oy + geo.HALF)):
            continue
        sf = Path(geo.chunk_dir(c), 'scene.json')
        if not sf.is_file():
            continue
        sc = json.loads(sf.read_text(encoding='utf-8'))
        for b in sc.get('buildings', []):
            p = Polygon([(x + ox, y + oy) for x, y in b['p']]).buffer(0)
            if p.intersects(okoli):
                prekazky.append(p.buffer(2))
        ts = [t for t in sc.get('trees', []) if len(t) < 6 or t[5] != 2]
        bor = any(t[4] == 2 for t in ts)
        trees[c] = []
        for t in ts:
            x, y = t[0] + ox, t[1] + oy
            if abs(t[0]) > geo.HALF or abs(t[1]) > geo.HALF or not okoli.covers(Point(x, y)):
                continue
            prekazky.append(Point(x, y).buffer(0.5))
            trees[c].append([round(x, 2), round(y, 2), t[2], t[3], 3 if bor and t[4] == 1 else t[4],
                             t[5] if len(t) > 5 else 0, *t[6:7]])
    seg = Path('data_all/segment.parquet')
    if ctx.get('build_dir') and seg.is_file():
        import numpy as np
        import pyarrow.parquet as pq
        t = pq.read_table(seg, columns=['subtype', 'geometry']).to_pydict()
        g = shapely.from_wkb([w for s, w in zip(t['subtype'], t['geometry']) if s == 'road'])
        g = shapely.transform(g, lambda c: np.column_stack(geo.to_local(c[:, 0], c[:, 1])))
        prekazky += [p.buffer(8) for p in g if p.intersects(okoli)]
    spots = mista(lakes, mapa, prekazky, rucne, maximum, raw.get('breh_auto', True))
    if not spots:
        return False
    out = {'mista': spots, 'stromy': {}, 'st': [[] for _ in spots]}
    near = shapely.STRtree([Point(q) for q in spots])
    for c, ts in trees.items():
        ts = [t for t in ts if len(near.query(Point(t[:2]), 'dwithin', DOSAH_STROMU))]
        if not ts:
            continue
        target = Path(ctx['site_dir'], 'doplnky', 'zaby')
        target.mkdir(parents=True, exist_ok=True)
        key = f'{c[0]}_{c[1]}'
        txt = json.dumps(ts, separators=(',', ':'))
        (target / f'stromy_{key}.json').write_text(txt, encoding='utf-8')
        out['stromy'][key] = hashlib.sha256(txt.encode()).hexdigest()[:12]
        for i, q in enumerate(spots):
            if any(math.hypot(t[0] - q[0], t[1] - q[1]) <= DOSAH_STROMU for t in ts):
                out['st'][i].append(key)
    return out
