"""Rybáři (doplněk): místa pro ilustrační rybáře u jezer a rybníků. Rybníky a jezera bere z dat mapy (nastroje/vody.py, od `rybniky_ha`),
ručně kreslenou vodu, pláže, trasy parníků, půjčovny a bruslaře z assets/doplnky/lode.json (nebo vlastní "voda" v assets/doplnky/rybari.json), budovy a stromy ze scén čtverců.
Prohlížeči předá místa ve světových souřadnicích (metry jako overlay/*.json): břeh, loďky na kotvě a díry v ledu."""
from __future__ import annotations

import hashlib
import json
import math
import random
from pathlib import Path
from typing import Any

POCET = {'breh': 24, 'lodky': 4, 'led': 16}        # nejvýš rybářů (loděk) najednou
PESI = {'footway', 'path', 'track', 'cycleway', 'steps', 'pedestrian', 'bridleway'}   # cesty, na kterých rybář sedět může


def mista(voda, plaze=(), budovy=(), kmeny=(), trasy=(), vyhnout=(), uvnitr=lambda x, y: True, rozestup=30.0, rucne=(), seed=7, silnice=()) -> dict:
    """Místa v lokálních metrech. voda: prstence [(x, y)…] (první obrys, další ostrovy), plaze a budovy: polygony,
    kmeny: body stromů, trasy: čáry parníků, silnice: osy silnic (rybář na nich nesedí), vyhnout: [(x, y, r)] (půjčovny, bruslaři). Vrací
    {'breh': [[x, y, wx, wy, L]] (rybář na souši, jednotkový směr k vodě, splávek L m od břehu), 'lodky': [[x, y, h]], 'led': [[x, y, a]]}."""
    import shapely
    from shapely.geometry import LineString, Point, Polygon
    jezero = Polygon(voda[0], holes=[r for r in voda[1:] if len(r) >= 3]).buffer(0)
    hrana = jezero.boundary
    pl = shapely.union_all([Polygon(p) for p in plaze if len(p) >= 3]) if plaze else Polygon()
    domy = shapely.STRtree([Polygon(p) for p in budovy if len(p) >= 3]) if budovy else None
    lin = shapely.union_all([LineString(t) for t in trasy if len(t) >= 2]) if trasy else LineString()
    strom = shapely.STRtree([Point(p) for p in kmeny]) if kmeny else None
    cesty = shapely.STRtree(list(silnice)) if len(silnice) else None
    for g in (jezero, pl):
        shapely.prepare(g)

    def volno(x, y, r):                                 # mimo pláže, půjčovny a bruslaře
        p = Point(x, y)
        return (pl.is_empty or p.distance(pl) > r) and all(math.hypot(x - a, y - b) > r + rr for a, b, rr in vyhnout)

    def na_brehu(x, y, w):                             # rybář na souši, ne v kmeni, splávek ve vodě
        if jezero.contains(Point(x, y)) or not uvnitr(x, y) or not volno(x, y, 40) or (domy is not None and len(domy.query(Point(x, y), 'dwithin', 20))):   # zástavba: 20 m od domů
            return None
        if strom is not None and len(strom.query(Point(x, y).buffer(2.5))):
            return None
        if cesty is not None and len(cesty.query(Point(x, y), 'dwithin', 4)):   # rybník na návsi: ne na silnici podél břehu
            return None
        for L in (9.0, 7.0, 5.0):
            f = Point(x + w[0] * L, y + w[1] * L)
            if jezero.contains(f) and f.distance(hrana) > 2.5:
                return [round(x, 2), round(y, 2), round(w[0], 3), round(w[1], 3), L]
        return None

    breh = []
    ext = LineString(jezero.exterior.coords) if jezero.geom_type == 'Polygon' else LineString(max(jezero.geoms, key=lambda g: g.area).exterior.coords)   # ostrovy vynechá
    d = rozestup / 2
    while rozestup > 0 and d < ext.length:          # rozestup 0 = jen ruční místa
        a, b = ext.interpolate(d - 1), ext.interpolate(d + 1)
        tx, ty = b.x - a.x, b.y - a.y
        n = math.hypot(tx, ty) or 1
        nx, ny = -ty / n, tx / n
        p = ext.interpolate(d)
        w = (nx, ny) if jezero.contains(Point(p.x + nx * 2, p.y + ny * 2)) else (-nx, -ny) if jezero.contains(Point(p.x - nx * 2, p.y - ny * 2)) else None
        if w:
            s = na_brehu(p.x - w[0] * 1.2, p.y - w[1] * 1.2, w)
            if s:
                breh.append(s)
        d += rozestup
    for x, y in rucne:                                  # ruční místa: rybář tam, kde je zadaný, splávek k nejbližší vodě
        q = hrana.interpolate(hrana.project(Point(x, y)))
        n = math.hypot(q.x - x, q.y - y) or 1
        w = ((q.x - x) / n, (q.y - y) / n)
        L = next((L for L in (9.0, 7.0, 5.0) if jezero.contains(Point(q.x + w[0] * L, q.y + w[1] * L))), 6.0)
        breh.append([round(x, 2), round(y, 2), round(w[0], 3), round(w[1], 3), round(n + L, 1)])

    rng = random.Random(seed)
    x0, y0, x1, y1 = jezero.bounds

    def bod(dmin, dmax, ok):
        if jezero.buffer(-dmin).is_empty:              # malý rybník: tak daleko od břehu nic není
            return None
        for _ in range(4000):
            x, y = rng.uniform(x0, x1), rng.uniform(y0, y1)
            p = Point(x, y)
            if uvnitr(x, y) and jezero.contains(p) and dmin <= p.distance(hrana) <= dmax and ok(x, y):
                return x, y
        return None

    lodky = []                                          # na kotvě 35–180 m od břehu: dál než kajaky (5–30 m), mimo parníky
    for _ in range(min(12, max(1, round(jezero.area / 2e5)))):   # jezero 12, rybník od 2 ha 1
        p = bod(35, 180, lambda x, y: volno(x, y, 60) and (lin.is_empty or Point(x, y).distance(lin) > 30) and all(math.hypot(x - a, y - b) > 60 for a, b, _h in lodky))
        if p:
            lodky.append((round(p[0], 2), round(p[1], 2), round(rng.uniform(0, 2 * math.pi), 2)))
    led = []                                            # na ledu hloučky po 3–6 kolem děr 20–200 m od břehu, mimo bruslaře
    for _ in range(min(7, max(1, round(jezero.area / 3e4)))):
        c = bod(20, 200, lambda x, y: volno(x, y, 30))
        if not c:
            continue
        for _ in range(rng.randint(3, 6)):
            for _ in range(30):
                a, r = rng.uniform(0, 2 * math.pi), rng.uniform(3, 22)
                x, y = c[0] + math.cos(a) * r, c[1] + math.sin(a) * r
                if jezero.contains(Point(x, y)) and Point(x, y).distance(hrana) > 12 and all(math.hypot(x - u, y - v) > 4 for u, v, _a in led):
                    led.append((round(x, 2), round(y, 2), round(rng.uniform(0, 2 * math.pi), 2)))
                    break
    return {'breh': breh, 'lodky': [list(q) for q in lodky], 'led': [list(q) for q in led]}


def build_overlay(ctx: dict[str, Any]) -> dict[str, Any] | bool:
    f = ctx['data_file']
    if not f.is_file():
        return False
    raw = json.loads(f.read_text(encoding='utf-8'))
    lf = f.with_name('lode.json')
    lode = json.loads(lf.read_text(encoding='utf-8')) if lf.is_file() else {}
    if raw.get('enabled', True) is False:
        return False
    import geo
    import shapely
    from shapely.geometry import Point, Polygon
    loc = lambda q: tuple(float(v) for v in geo.to_local(q[1], q[0]))   # [lat, lon] -> (x, y); to_local bere lon první
    rucni = [[loc(q) for q in r] for r in raw.get('voda') or lode.get('voda') or [] if len(r) >= 3]
    tela = [rucni] if rucni else []                    # vodní plochy: prstence, první obrys, další ostrovy; ruční voda je jedna plocha
    if ctx.get('build_dir'):                           # rybníky a jezera z dat mapy (bez stavby mapy, v testech, jen ruční voda)
        from nastroje.vody import vody
        tela += [[list(p.exterior.coords)[:-1], *[list(r.coords)[:-1] for r in p.interiors]] for p in vody(raw.get('rybniky_ha', 0.5), rucni, [loc(q) for q in raw.get('vynechat') or []])]
    if not tela:
        return False                                    # bez vody nemají rybáři kde chytat
    centra = [geo.chunk_center(c) for c in geo.CHUNKS]
    uvnitr = lambda x, y: any(abs(x - cx) <= geo.HALF and abs(y - cy) <= geo.HALF for cx, cy in centra)
    obrysy = [Polygon(t[0]).buffer(0) for t in tela]
    okoli_vody = shapely.union_all(obrysy).buffer(60)
    shapely.prepare(okoli_vody)
    blizko = lambda x, y: shapely.contains_xy(okoli_vody, x, y)   # jen okolí vody: velké město nemusí držet všechny stromy a domy
    budovy, kmeny, stromy = [], [], {}               # stromy po čtvercích: c -> seznam
    for c in geo.CHUNKS:
        sf = Path(geo.chunk_dir(c), 'scene.json')
        if not sf.is_file():
            continue
        ox, oy = geo.chunk_center(c)
        try:
            sc = json.loads(sf.read_text(encoding='utf-8'))
        except ValueError:                              # scéna se právě přepisuje (prep.py běží): čtverec bez budov a stromů
            print(f'rybari: {sf} nejde přečíst, čtverec bez budov a stromů')
            continue
        budovy += [[(x + ox, y + oy) for x, y in b['p']] for b in sc.get('buildings', []) if len(b.get('p') or []) >= 3 and any(blizko(x + ox, y + oy) for x, y in b['p'])]
        stromy[c] = []
        T = [t for t in sc.get('trees', []) if len(t) < 6 or t[5] != 2]                 # jako v overlay.py: bez druhu 2
        bor = any(t[4] == 2 for t in T)                                                 # scéna s borovicemi: ostatní jehličnany jsou smrky (3)
        for t in T:
            if abs(t[0]) > geo.HALF or abs(t[1]) > geo.HALF or not blizko(t[0] + ox, t[1] + oy):   # bez pásu sousedů a daleko od vody
                continue
            kmeny.append((t[0] + ox, t[1] + oy))
            stromy[c].append([round(t[0] + ox, 2), round(t[1] + oy, 2), round(t[2], 1), t[3], 3 if bor and t[4] == 1 else t[4], t[5] if len(t) > 5 else 0, *t[6:7]])
    vyhnout = [(*loc(p['q']), p.get('radius', 110)) for p in lode.get('pujcovny') or []]
    vyhnout += [(*loc(p['q']), p.get('radius', 140)) for p in (lode.get('zima') or {}).get('bruslari') or []]
    spolecne = dict(plaze=[[loc(q) for q in p['q']] for p in lode.get('plaze') or [] if len(p.get('q') or []) >= 3],
                    budovy=budovy, kmeny=kmeny, vyhnout=vyhnout, uvnitr=uvnitr,
                    trasy=[[loc(q) for q in p['trasa']] for p in lode.get('parniky') or [] if len(p.get('trasa') or []) >= 2],
                    rozestup=0.0 if raw.get('breh_auto', True) is False else float(raw.get('rozestup', 30)))
    seg = Path('data_all/segment.parquet')
    if ctx.get('build_dir') and seg.is_file():         # osy silnic u vody (bez pěších cest), ať rybář nesedí na asfaltu
        import numpy as np
        import pyarrow.parquet as pq
        t = pq.read_table(seg, columns=['subtype', 'class', 'geometry']).to_pydict()
        g = shapely.from_wkb([w for s, c, w in zip(t['subtype'], t['class'], t['geometry']) if s == 'road' and c not in PESI])
        g = shapely.transform(g, lambda c: np.column_stack(geo.to_local(c[:, 0], c[:, 1])))
        spolecne['silnice'] = g[shapely.intersects(g, okoli_vody)]
    rucne = [loc(m['q'] if isinstance(m, dict) else m) for m in raw.get('mista') or []]
    k_vode = [min(range(len(tela)), key=lambda k: obrysy[k].distance(Point(q))) for q in rucne]   # ruční místo k nejbližší vodě
    out = {'breh': [], 'lodky': [], 'led': []}
    for k, t in enumerate(tela):
        r = mista(t, rucne=[q for q, kk in zip(rucne, k_vode) if kk == k], seed=7 + k, **spolecne)
        for key in out:
            out[key] += r[key]
    out['stromy'], out['st'] = {}, [[] for _ in out['breh']]
    if out['breh'] and any(stromy.values()):            # stromy u rybářů (data čtverců mají jen stromy u cest): koruna před rybářem ho schová
        okoli = shapely.union_all([Point(s[0], s[1]).buffer(30) for s in out['breh']])   # vysoký strom zakryje rybáře až z ~30 m
        shapely.prepare(okoli)
        strom_u = shapely.STRtree([Point(s[0], s[1]) for s in out['breh']])
        # po čtvercích do site/doplnky/rybari/stromy_<i>_<j>.json: prohlížeč je stáhne, až je rybář vidět zblízka; st[k] = čtverce stromů k-tého místa na břehu
        cil = Path(ctx['site_dir'], 'doplnky', ctx['plugin_id'])
        cil.mkdir(parents=True, exist_ok=True)
        for c, vse in stromy.items():
            t = [t for t in vse if okoli.contains(Point(t[0], t[1])) and any(   # jen stromy na straně ke kameře (od jihozápadu), za rybářem jen do 6 m
                (t[0] - s[0]) + (t[1] - s[1]) < 0 or math.hypot(t[0] - s[0], t[1] - s[1]) < 6 for s in (out['breh'][k] for k in strom_u.query(Point(t[0], t[1]), 'dwithin', 30)))]
            if not t:
                continue
            txt = json.dumps(t, separators=(',', ':'))
            (cil / f'stromy_{c[0]}_{c[1]}.json').write_text(txt, encoding='utf-8')
            k = f'{c[0]}_{c[1]}'
            out['stromy'][k] = hashlib.md5(txt.encode()).hexdigest()[:8]
            cx, cy = geo.chunk_center(c)
            for n, s in enumerate(out['breh']):
                if abs(cx - s[0]) < geo.HALF + 30 and abs(cy - s[1]) < geo.HALF + 30:
                    out['st'][n].append(k)
    out['pocet'] = {k: int((raw.get('pocet') or {}).get(k, v)) for k, v in POCET.items()}
    return out


if __name__ == '__main__':                             # samokontrola bez města: čtvercové jezero 200 × 200 m
    from shapely.geometry import Point, Polygon
    jez = [(0, 0), (200, 0), (200, 200), (0, 200)]
    r = mista([jez], plaze=[[(80, -10), (120, -10), (120, 0), (80, 0)]], budovy=[[(-15, 90), (-5, 90), (-5, 110), (-15, 110)]],
              kmeny=[(201.5, 100)], vyhnout=[(100, 200, 10)], rucne=[(100, 203)])
    P = Polygon(jez)
    assert r['breh'] and r['lodky'] and r['led'], r
    for x, y, wx, wy, L in r['breh']:
        assert not P.contains(Point(x, y)) and P.exterior.distance(Point(x, y)) < 4, (x, y)       # na souši u vody
        assert P.contains(Point(x + wx * L, y + wy * L)), (x, y)                                  # splávek ve vodě
        assert not (60 < x < 140 and y < 0), (x, y)                                               # ne u pláže (40 m)
        assert not (x < 0 and 70 < y < 130), (x, y)                                               # ne u domu (20 m)
        assert math.hypot(x - 201.5, y - 100) > 2.5, (x, y)                                       # ne v kmeni
    assert [100, 203, 0, -1, 12.0] in r['breh'], r['breh'][-1]                                     # ruční místo, splávek 3 + 9 m
    for x, y, *_ in r['lodky'] + r['led']:
        assert P.contains(Point(x, y)), (x, y)
    print('ok', {k: len(v) for k, v in r.items()})
