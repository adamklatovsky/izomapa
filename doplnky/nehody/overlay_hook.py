"""Nehody (doplněk): nehody Policie ČR z assets/doplnky/nehody.json (nastroje/nehody.py) shlukne do míst (nehody do 40 m
od středu místa), místo přichytí k nejbližší sjízdné silnici (ne parkoviště a příjezdy) ze segment.parquet (Overture) a posune ho na krajnici té strany,
kde scéna (pás 24 × 3 m podél silnice) nezasahuje do budovy ani jiné silnice. Prohlížeč dostane místa ve světových metrech:
[x, y krajnice, směr silnice (rad), strana ±1 (normála ven ze silnice = strana · (-sin a, cos a)), nehod, [počty druhů 0–9],
zraněných, usmrcených, roky]. Místo dál než 25 m od silnice, na mostě nebo mimo čtverce mapy se vynechá.
Samokontrola: python doplnky/nehody/overlay_hook.py"""
from __future__ import annotations

import hashlib
import json
import math
from pathlib import Path
from typing import Any

R_SHLUK, R_SNAP, DELKA, SIRKA = 40.0, 25.0, 24.0, 3.0
# šířky jako RW v prep.py (prep je skript, importovat nejde); jednosměrné pásy se neřeší
RW = {'motorway': 18, 'trunk': 12, 'primary': 10, 'secondary': 9, 'tertiary': 8, 'residential': 6, 'unclassified': 6,
      'living_street': 5, 'service': 3.6, 'unknown': 3}
NE = {'service'}                               # parkoviště a příjezdy: scéna by stála mezi zaparkovanými auty, k nim se nepřichytává


def shluky(neh: list, to_xy, r: float = R_SHLUK) -> list[dict]:
    """nehody [[lat, lon, datum, hodina, druh, zranění, usmrcení, škoda]] -> místa {x, y, n, druhy[10], zraneni, usmrceni, roky};
    nehoda patří k prvnímu místu, jehož střed je do r m, jinak založí nové (pořadí podle dat nástroje, výsledek je stálý)"""
    mista: list[dict] = []
    for q in neh:
        x, y = (float(v) for v in to_xy(q[0], q[1]))
        m = next((m for m in mista if math.hypot(m['x'] - x, m['y'] - y) <= r), None)
        if m is None:
            m = {'x': x, 'y': y, 'n': 0, 'druhy': [0] * 10, 'zraneni': 0, 'usmrceni': 0, 'roky': set()}
            mista.append(m)
        m['x'] = (m['x'] * m['n'] + x) / (m['n'] + 1); m['y'] = (m['y'] * m['n'] + y) / (m['n'] + 1); m['n'] += 1
        if isinstance(q[4], int) and 0 <= q[4] <= 9: m['druhy'][q[4]] += 1
        m['zraneni'] += q[5] or 0; m['usmrceni'] += q[6] or 0; m['roky'].add(str(q[2])[:4])
    return mista


def silnice(seg: Path, to_xy) -> list:
    """sjízdné silnice [(LineString v m, třída, šířka, [(t0, t1) mostu nebo tunelu, normalizovaně])]"""
    import numpy as np, pyarrow.parquet as pq, shapely
    out = []
    for r in pq.read_table(seg, columns=['subtype', 'class', 'road_flags', 'geometry']).to_pylist():
        if r['subtype'] != 'road' or r['class'] not in RW: continue
        g = shapely.transform(shapely.from_wkb(r['geometry']), lambda c: np.column_stack(to_xy(c[:, 1], c[:, 0])))
        most = [(0.0, 1.0) if f.get('between') is None else tuple(map(float, f['between']))
                for f in r.get('road_flags') or [] if {'is_bridge', 'is_tunnel', 'is_under_construction'} & set(f.get('values') or [])]   # most, tunel, stavba: scéna tam nepatří
        for ls in getattr(g, 'geoms', [g]): out.append((ls, r['class'], RW[r['class']], most))
    return out


def prichyt(m: dict, sil: list, strom, budovy: list, stromy=None) -> list | None:
    """místo -> [x, y, a, strana] na krajnici, nebo None (daleko od silnice, na mostě); stromy: pole [[x, y]] v okolí,
    strana s méně stromy (zakryly by scénu) má přednost, ale místo kvůli nim nevypadne"""
    import shapely
    p = shapely.Point(m['x'], m['y'])
    kand = sorted((i for i in strom.query(p.buffer(R_SNAP)) if sil[i][1] not in NE), key=lambda i: sil[i][0].distance(p))
    if not kand or sil[kand[0]][0].distance(p) > R_SNAP: return None
    ls, _, w, most = sil[kand[0]]
    s = ls.project(p); t = s / ls.length if ls.length else 0
    if any(t0 - 0.02 <= t <= t1 + 0.02 for t0, t1 in most): return None
    a0, a1 = ls.interpolate(max(0, s - 2)), ls.interpolate(min(ls.length, s + 2))
    a = math.atan2(a1.y - a0.y, a1.x - a0.x); c = ls.interpolate(s)
    best = None
    st0 = 1 if -math.sin(a) * (p.x - c.x) + math.cos(a) * (p.y - c.y) >= 0 else -1   # nejdřív strana, na které nehoda leží
    for st in (st0, -st0):
        nx, ny, fx, fy = -math.sin(a) * st, math.cos(a) * st, math.cos(a), math.sin(a)
        x, y = c.x + nx * w / 2, c.y + ny * w / 2
        pas = shapely.Polygon([(x + fx * u + nx * v, y + fy * u + ny * v) for u, v in
                               ((-DELKA / 2, 0.3), (DELKA / 2, 0.3), (DELKA / 2, SIRKA), (-DELKA / 2, SIRKA))])
        kolize = sum(b.intersection(pas).area for b in budovy if b.intersects(pas)) * 10 \
            + sum(sil[i][0].buffer(sil[i][2] / 2).intersection(pas).area for i in strom.query(pas) if sil[i][0] is not ls)
        sk = kolize + (3 * int(shapely.contains_xy(pas.buffer(3), stromy[:, 0], stromy[:, 1]).sum()) if stromy is not None and len(stromy) else 0)
        if kolize >= 30: continue                  # strana pod domem nebo v křižovatce: jen druhá, jinak místo vynechat
        if best is None or sk < best[0] - 0.5: best = (sk, [round(x, 1), round(y, 1), round(a, 3), st])
    return best and best[1]


def build_overlay(ctx: dict[str, Any]) -> dict[str, Any] | bool:
    f = ctx['data_file']
    if not f.is_file():
        return False
    raw = json.loads(f.read_text(encoding='utf-8'))
    if raw.get('enabled', True) is False or not raw.get('nehody'):
        return False
    root = Path(ctx['assets_dir']).resolve().parent
    seg = next((p for p in (root / 'data_all/segment.parquet', root / 'data/segment.parquet') if p.is_file()), None)
    if seg is None:
        print('nehody: chybí data_all/segment.parquet (silnice), doplněk se vypíná')
        return False
    import geo, shapely
    to_xy = lambda la, lo: geo.to_local(lo, la)   # noqa: E731
    sil = silnice(seg, to_xy)
    strom = shapely.STRtree([q[0] for q in sil])
    bf = next((p for p in (root / 'data_all/building.parquet', root / 'data/building.parquet') if p.is_file()), None)
    budovy = []
    if bf:
        import numpy as np, pyarrow.parquet as pq
        G = shapely.from_wkb(pq.read_table(bf, columns=['geometry']).column('geometry').to_pylist())
        budovy = list(shapely.make_valid(shapely.transform(G, lambda c: np.column_stack(to_xy(c[:, 1], c[:, 0])))))
    bstrom = shapely.STRtree(budovy) if budovy else None
    import numpy as np
    TR, TC = [], []                                # TC = klíč čtverce stromu; stromy čtverců bez pásu sousedů, stejný tvar jako z overlay.py (stejná kresba a zakrytí)
    for c in geo.CHUNKS:
        f = Path(geo.chunk_dir(c), 'scene.json')
        if not f.is_file(): continue
        sc, (ox, oy) = json.loads(f.read_text(encoding='utf-8')), geo.chunk_center(c)
        bor = any(t[4] == 2 for t in sc['trees'] if len(t) < 6 or t[5] != 2)   # jako v overlay.py: s borovicí jsou ostatní jehličnany smrky (3)
        tr = [[round(t[0] + ox, 2), round(t[1] + oy, 2), round(t[2], 1), t[3], 3 if bor and t[4] == 1 else t[4], t[5] if len(t) > 5 else 0, *t[6:7]]
              for t in sc['trees'] if (len(t) < 6 or t[5] != 2) and abs(t[0]) <= geo.HALF and abs(t[1]) <= geo.HALF]
        TR += tr
        TC += [f'{c[0]}_{c[1]}'] * len(tr)
    T = np.array([t[:2] for t in TR], float).reshape(-1, 2)
    out, vyn, stromy, st = [], 0, set(), []
    for m in shluky(raw['nehody'], to_xy):
        if geo.chunk_of(m['x'], m['y']) not in geo.CHUNKS: vyn += 1; continue
        okoli = [budovy[i] for i in bstrom.query(shapely.Point(m['x'], m['y']).buffer(R_SNAP + DELKA))] if bstrom else []
        k = prichyt(m, sil, strom, okoli, T[(abs(T[:, 0] - m['x']) < R_SNAP + DELKA) & (abs(T[:, 1] - m['y']) < R_SNAP + DELKA)])
        if k is None: vyn += 1; continue
        out.append([*k, m['n'], m['druhy'], m['zraneni'], m['usmrceni'], sorted(m['roky'])])
        blizke = np.flatnonzero(np.hypot(T[:, 0] - k[0], T[:, 1] - k[1]) < 30).tolist()   # stromy u scény (data čtverců mají jen stromy u cest): policista za korunou se schová
        stromy.update(blizke)
        st.append(sorted({TC[i] for i in blizke}))                       # čtverce, jejichž stromy místo potřebuje
    print(f'nehody: {len(raw["nehody"])} nehod -> {len(out)} míst ({sum(q[4] >= 2 for q in out)} s aspoň 2 nehodami), {vyn} vynecháno')
    if not out:
        return False
    # stromy po čtvercích do site/doplnky/nehody/stromy_<i>_<j>.json (prohlížeč je stáhne, až je místo vidět zblízka), v overlay.json jen otisky
    cil = Path(ctx['site_dir'], 'doplnky', ctx['plugin_id'])
    cil.mkdir(parents=True, exist_ok=True)
    otisky = {}
    for kc in sorted({TC[i] for i in stromy}):
        txt = json.dumps([TR[i] for i in sorted(stromy) if TC[i] == kc], separators=(',', ':'))
        (cil / f'stromy_{kc}.json').write_text(txt, encoding='utf-8')
        otisky[kc] = hashlib.md5(txt.encode()).hexdigest()[:8]
    return {'mista': out, 'obdobi': raw.get('obdobi', ''), 'zdroj': raw.get('zdroj', 'Policie ČR'),
            'url': u if (u := str(raw.get('url', 'https://policie.gov.cz/statistiky-dopravni-nehodovosti-za-rok-2026'))).startswith(('https://', 'http://')) else '',
            'najednou': int(raw.get('najednou', 1)), 'sance': float(raw.get('sance', 0.35)), 'stromy': otisky, 'st': st}


if __name__ == '__main__':                     # samokontrola: shluk a přichycení na krajnici
    import shapely
    xy = lambda la, lo: (lo * 1000, la * 1000)   # noqa: E731  (1 jednotka = 1 m)
    M = shluky([[0, 0, '2026-01-01', 8, 1, 0, 0, 0], [0.02, 0, '2025-02-01', None, 3, 2, 0, 0], [0.1, 0, '2026-03-01', 9, 9, 0, 0, 0]], xy)
    assert len(M) == 2 and M[0]['n'] == 2 and M[0]['druhy'][1] == M[0]['druhy'][3] == 1 and M[0]['zraneni'] == 2, M
    assert M[0]['roky'] == {'2025', '2026'} and abs(M[0]['y'] - 10) < 1e-6, M
    sil = [(shapely.LineString([(-100, 0), (100, 0)]), 'residential', 6, [])]
    k = prichyt({'x': 3, 'y': 10}, sil, shapely.STRtree([sil[0][0]]), [])
    assert k == [3.0, 3.0, 0.0, 1], k                                        # krajnice na straně bodu
    dum = [shapely.box(-20, 2, 20, 30)]
    k = prichyt({'x': 3, 'y': 10}, sil, shapely.STRtree([sil[0][0]]), dum)
    assert k == [3.0, -3.0, 0.0, -1], k                                      # na severu dům: druhá strana
    import numpy as np
    k = prichyt({'x': 3, 'y': 10}, sil, shapely.STRtree([sil[0][0]]), [], np.array([[0.0, 5], [4, 6]]))
    assert k == [3.0, -3.0, 0.0, -1], k                                      # na severu stromy: druhá strana
    k = prichyt({'x': 3, 'y': 10}, sil, shapely.STRtree([sil[0][0]]), [shapely.box(-20, -30, 20, -2)], np.array([[x, 5.0] for x in range(-10, 10)]))
    assert k == [3.0, 3.0, 0.0, 1], k                                        # na jihu dům, na severu stromy: strana se stromy, nevypadne
    assert prichyt({'x': 3, 'y': 10}, sil, shapely.STRtree([sil[0][0]]), dum + [shapely.box(-20, -30, 20, -2)]) is None   # domy na obou stranách
    assert prichyt({'x': 0, 'y': 40}, sil, shapely.STRtree([sil[0][0]]), []) is None   # daleko od silnice
    park = [(sil[0][0], 'service', 3.6, [])]
    assert prichyt({'x': 0, 'y': 5}, park, shapely.STRtree([park[0][0]]), []) is None   # jen parkoviště
    most = [(sil[0][0], 'residential', 6, [(0.4, 0.6)])]
    assert prichyt({'x': 0, 'y': 5}, most, shapely.STRtree([most[0][0]]), []) is None  # na mostě
    print('nehody ok')
