"""Kempy (doplněk): z assets/doplnky/kempy.json (nastroje/kempy.py, OSM) vybere v každém kempu volná místa pro stan nebo karavan
(ne na budovách, ne u kmenů, pokud to jde, ne za korunou stromu před nimi) a pošle je prohlížeči ve světových metrech."""
from __future__ import annotations

import hashlib
import json
import math
from pathlib import Path
from typing import Any

KROK = 10.0          # rozteč míst v metrech (stan s autem nebo karavan)
BOD_R = 35.0         # kemp jen jako bod v OSM: kruh kolem něj
EL = math.tan(math.radians(30))   # sklon pohledu (geo.EL, dimetrie 2:1): paprsek ke kameře stoupá 0,58 m na metr
MAX_MIST = 400


def _h(*a) -> float:
    return int(hashlib.md5(','.join(map(str, a)).encode()).hexdigest()[:8], 16) / 0xffffffff


def _koruna(t) -> float:
    return t[3] * (0.35 if t[4] else 0.45)          # poloměr koruny jako v prep.py


def zakryti(px: float, py: float, stromy_blizko, okraj: float = 1.0) -> int:
    """kolik korun stojí mezi místem a kamerou (od jihozápadu) nebo přímo nad ním; pod korunou vysokého stromu je stan vidět"""
    n = 0
    ux = uy = -1 / math.sqrt(2)                      # směr ke kameře
    for t in stromy_blizko:
        dx, dy = t[0] - px, t[1] - py
        d = dx * ux + dy * uy                         # vzdálenost po paprsku
        lat = abs(-dx * uy + dy * ux)
        r = _koruna(t)
        z = 1.5 + max(d, 0) * EL                      # výška paprsku od vršku stanu nad stromem
        if lat < r + okraj and d > -r - okraj and 0.4 * t[3] <= z <= t[3]:   # koruna zhruba od 40 % výšky stromu
            n += 1
    return n


def mista(P, budovy, stromy, pitche=(), krok: float = KROK, seed: str = '', voda=(), cesty=()) -> list[list[float]]:
    """P = shapely plocha kempu (m), budovy a voda = shapely plochy (m), cesty = shapely čáry (m), stromy = [x, y, z, h, jehl, …] (m), pitche = [(x, y)] místa z OSM.
    Vrací [[x, y] nebo [x, y, 1], …] v náhodném pořadí (1 = před stanem s autem není koruna ani dům, prohlížeč ho kreslí bez
    drahého ořezu). Zakrytá místa zůstanou jen tak, aby jich bylo aspoň 30 % (lesní kemp nesmí zůstat prázdný)."""
    import shapely
    from shapely.geometry import LineString, Point
    from shapely.strtree import STRtree
    vnitrek = P.buffer(-2.0)
    if vnitrek.is_empty:
        return []
    shapely.prepare(vnitrek)
    okoli = P.buffer(5)
    prekazka = shapely.union_all([b.buffer(2.5) for b in budovy if b.intersects(okoli)] + [v.buffer(2.0) for v in voda if v.intersects(okoli)]
                                 + [c.buffer(3.0) for c in cesty if c.intersects(okoli)])   # stan ani auto ne na silnici a do vody
    shapely.prepare(prekazka)
    domy = shapely.union_all([b for b in budovy if b.intersects(okoli.buffer(30))])
    shapely.prepare(domy)
    x0, y0, x1, y1 = P.bounds
    tt = [t for t in stromy if x0 - 40 <= t[0] <= x1 + 15 and y0 - 40 <= t[1] <= y1 + 15]
    strom = STRtree([Point(t[0], t[1]) for t in tt]) if tt else None
    kand = [(x, y) for x, y in pitche]
    dy = krok * math.sqrt(3) / 2
    for j in range(int((y1 - y0) / dy) + 1):
        for i in range(int((x1 - x0) / krok) + 2):
            x = x0 + (i + (j % 2) * 0.5) * krok + (_h(seed, i, j, 'x') - 0.5) * 3
            y = y0 + j * dy + (_h(seed, i, j, 'y') - 0.5) * 3
            if all(math.hypot(x - a, y - b) > 6 for a, b in pitche):
                kand.append((x, y))
    out = []
    for x, y in kand:
        p = Point(x, y)
        if not vnitrek.contains(p) or prekazka.contains(p):
            continue
        blizko = [tt[k] for k in strom.query(p.buffer(40))] if strom else []
        if any(math.hypot(t[0] - x, t[1] - y) < 2.0 for t in blizko):
            continue                                  # stan ani karavan na kmen
        volno = zakryti(x, y, blizko, 5.0) == 0 and not domy.intersects(LineString([(x, y), (x - 25, y - 25)]).buffer(5))   # dům před místem (od jihozápadu)
        out.append((zakryti(x, y, blizko), _h(seed, round(x, 1), round(y, 1)), round(x, 1), round(y, 1), volno))
    out.sort()
    volna = sum(1 for o in out if o[0] == 0)
    out = out[:max(volna, math.ceil(0.3 * len(out)))][:MAX_MIST]
    out.sort(key=lambda o: o[1])                      # pořadí v kempu náhodné, ať se plní rovnoměrně
    return [[o[2], o[3], 1] if o[4] else [o[2], o[3]] for o in out]


def build_overlay(ctx: dict[str, Any]) -> dict[str, Any] | bool:
    f = ctx['data_file']
    if not f.is_file():
        return False
    raw = json.loads(f.read_text(encoding='utf-8'))
    if raw.get('enabled', True) is False or not raw.get('kempy'):
        return False
    import geo
    import shapely
    from shapely.geometry import LineString, Point, Polygon
    W = lambda la, lo: tuple(float(v) for v in geo.to_local(lo, la))   # geo.to_local bere lon, lat
    budovy, stromy, voda, cesty = [], [], [], []
    cstrom = []                                       # čtverec každého stromu (paralelně se `stromy`)
    if ctx.get('build_dir'):                          # jen ze stavby mapy (overlay.py), ne v testech bez města
        for c in geo.CHUNKS:
            sf = Path(geo.chunk_dir(c), 'scene.json')
            if not sf.is_file():
                continue
            ox, oy = geo.chunk_center(c)
            sc = json.loads(sf.read_text(encoding='utf-8'))
            inf = Path(geo.chunk_dir(c), 'info_src.json')   # vodní plochy a silnice čtverce (prep.py), souřadnice jako ve scéně
            if inf.is_file():
                info = json.loads(inf.read_text(encoding='utf-8'))
                voda += [Polygon([(q[0] + ox, q[1] + oy) for q in r]).buffer(0) for r in (info.get('water') or {}).get('ponds', []) if len(r) >= 3]
                cesty += [LineString([(q[0] + ox, q[1] + oy) for q in r['p']]) for r in info.get('roads') or [] if len(r.get('p') or []) >= 2]
            for b in sc['buildings']:
                if len(b.get('p') or []) >= 3:
                    budovy.append(Polygon([(x + ox, y + oy) for x, y in b['p']]).buffer(0))
            bor = any(t[4] == 2 for t in sc['trees'] if len(t) < 6 or t[5] != 2)   # jako v overlay.py: s borovicí jsou ostatní jehličnany smrky (3)
            for t in sc['trees']:
                if (len(t) > 5 and t[5] == 2) or abs(t[0]) > geo.HALF or abs(t[1]) > geo.HALF:   # jako v overlay.py
                    continue
                cstrom.append(f'{c[0]}_{c[1]}')
                stromy.append([round(t[0] + ox, 2), round(t[1] + oy, 2), round(t[2], 1), t[3], 3 if bor and t[4] == 1 else t[4], t[5] if len(t) > 5 else 0, *t[6:7]])   # stejný tvar jako stromy z overlay.py (stejná kresba)
    pitche = [W(*q) for q in raw.get('mista') or []]
    out, plochy = [], []
    for k in raw['kempy']:
        if k.get('q'):
            P = shapely.union_all([Polygon([W(*q) for q in r]).buffer(0) for r in k['q'] if len(r) >= 3])
        elif k.get('bod'):
            P = Point(*W(*k['bod'])).buffer(BOD_R)
        else:
            continue
        if P.is_empty:
            continue
        m = mista(P, budovy, stromy, [p for p in pitche if P.contains(Point(p))], seed=k.get('osm', k['nazev']), voda=voda, cesty=cesty)
        if not m:
            continue
        cx, cy = P.centroid.x, P.centroid.y
        e = {'nazev': k['nazev'], 'stany': k.get('stany', True), 'm': m, 'c': [round(cx, 1), round(cy, 1)]}
        if k.get('web'):
            e['web'] = k['web']
        out.append(e)
        plochy.append(P)
        Pb = P.buffer(15)
        e['st'] = sorted({cstrom[i] for i, t in enumerate(stromy) if Pb.contains(Point(t[0], t[1]))})   # čtverce se stromy kempu a okolí
    if not out:
        return False
    ohen = [[round(v, 1) for v in W(*q)] for q in raw.get('ohniste') or []]
    oblast = shapely.union_all([P.buffer(15) for P in plochy])
    shapely.prepare(oblast)
    # koruny v kempu a kolem (za nimi se stany schovají) po čtvercích do site/doplnky/kempy/stromy_<i>_<j>.json: prohlížeč je stáhne,
    # až je kemp vidět zblízka; v overlay.json jen otisk souboru (verze v adrese) a u kempu seznam čtverců `st`
    po_ctvercich: dict[str, list] = {}
    for t, c in zip(stromy, cstrom):
        if oblast.contains(Point(t[0], t[1])):
            po_ctvercich.setdefault(c, []).append(t)
    otisky = {}
    if po_ctvercich:
        cil = Path(ctx['site_dir'], 'doplnky', ctx['plugin_id'])
        cil.mkdir(parents=True, exist_ok=True)
        for c, t in po_ctvercich.items():
            txt = json.dumps(t, separators=(',', ':'))
            (cil / f'stromy_{c}.json').write_text(txt, encoding='utf-8')
            otisky[c] = hashlib.md5(txt.encode()).hexdigest()[:8]
    return {'kempy': out, 'ohniste': [p for p in ohen if oblast.contains(Point(p))], 'stromy': otisky}

if __name__ == '__main__':                            # samokontrola bez města: python doplnky/kempy/overlay_hook.py
    from shapely.geometry import box
    P = box(0, 0, 60, 40)
    m = mista(P, [box(20, 10, 35, 25)], [[50, 30, 0, 12, 1, 0]], seed='t')
    assert m and all(not (17.5 < q[0] < 37.5 and 7.5 < q[1] < 27.5) for q in m), 'místo na budově'
    assert all(math.hypot(q[0] - 50, q[1] - 30) >= 2 for q in m), 'místo na kmeni'
    assert all(2 <= q[0] <= 58 and 2 <= q[1] <= 38 for q in m), 'místo u plotu'
    assert not any(len(q) > 2 for q in m if 35 < q[0] < 60 and 25 < q[1] < 45), 'místo za domem nebo pod korunou označené jako volné'
    assert any(len(q) > 2 for q in m), 'žádné volné místo'
    from shapely.geometry import LineString
    assert all(abs(q[1] - 20) >= 3 for q in mista(P, [], [], seed='t', cesty=[LineString([(0, 20), (60, 20)])])), 'místo na silnici'
    assert m == mista(P, [box(20, 10, 35, 25)], [[50, 30, 0, 12, 1, 0]], seed='t'), 'není deterministické'
    les = [[x, y, 0, 15, 1, 0] for x in range(-30, 70, 6) for y in range(-30, 50, 6)]
    assert len(mista(P, [], les, seed='t')) > 0, 'lesní kemp zůstal prázdný'
    print('ok', len(m))
