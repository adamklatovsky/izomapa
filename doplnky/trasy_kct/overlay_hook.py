"""Turistické trasy KČT (doplněk): z assets/doplnky/trasy_kct.json (nastroje/trasy_kct.py) udělá čáry ve světě (m): souběh tras
na společné cestě rozestoupí vedle sebe a vynechá kusy pod korunami stromů (data čtverců stromy lesa nemají, prohlížeč by
čáru nakreslil přes les, proto je označí `les` a prohlížeč je kreslí poloprůhledně přes koruny). Rozcestníky KČT ze stejného souboru
pošle jako body ve světě s názvem a výškou (prohlížeč je kreslí jako sloupek se žlutými tabulkami)."""
from __future__ import annotations

import hashlib
import json
import math
from pathlib import Path
from typing import Any

ROZESTUP = 1.4      # m mezi osami souběžných tras
KROK = 3.0          # m, po kolika se zkouší zakrytí korunou


def rozestup(n: int, k: int) -> float:
    """posun k-té z n souběžných tras od osy cesty (m, kladně doleva), souběh je souměrný kolem osy"""
    return (k - (n - 1) / 2) * ROZESTUP


def kusy(line, zakryto) -> list[tuple[list[tuple[float, float]], bool]]:
    """čára (shapely LineString) po KROK m rozdělená na kusy (body, pod korunou); sousední kusy sdílejí krajní bod"""
    n = max(1, int(line.length // KROK))
    pts = [line.interpolate(line.length * i / n) for i in range(n + 1)]
    out, cur, stav = [], [], None
    for p in pts:
        z = bool(zakryto(p.x, p.y))
        if stav is not None and z != stav:
            out.append((cur, stav))
            cur = cur[-1:]
        cur.append((p.x, p.y)); stav = z
    out.append((cur, stav))
    return [(c, z) for c, z in out if len(c) > 1]


def koruny(lines, chunks, chunk_dir, chunk_center, half, view):
    """zakryto(x, y): leží bod cesty na obrázku pod korunou stromu ze scén čtverců (jako lesni_cesty v overlay.py)"""
    import numpy as np
    import shapely
    st = shapely.STRtree(lines)
    T = []
    for c in chunks:
        f = Path(chunk_dir(c), 'scene.json')
        if not f.is_file():
            continue
        ox, oy = chunk_center(c)
        A = [t for t in json.loads(f.read_text(encoding='utf-8'))['trees'] if (len(t) < 6 or t[5] != 2) and abs(t[0]) <= half and abs(t[1]) <= half]
        if not A:
            continue
        A = np.array([t[:5] for t in A], float); A[:, 0] += ox; A[:, 1] += oy
        T.append(A[np.unique(st.query(shapely.points(A[:, :2]), predicate='dwithin', distance=45)[0])])
    if not T:
        return lambda x, y: False
    A = np.concatenate(T)
    cx, cy, cd = view(A[:, 0], A[:, 1], A[:, 2] + A[:, 3] * 0.62)
    rr = np.where(A[:, 4] > 0, 0.2, 0.32) * A[:, 3]          # poloměr koruny v m roviny obrázku
    tst = shapely.STRtree(shapely.points(A[:, :2]))

    def zakryto(x, y):
        k = tst.query(shapely.Point(x, y), predicate='dwithin', distance=45)
        if not len(k):
            return False
        z = A[k[np.argmin(np.hypot(A[k, 0] - x, A[k, 1] - y))], 2]   # terén: jako u nejbližšího stromu
        a, b, d = view(x, y, z + 0.3)
        return bool(np.any((cd[k] < d) & ((cx[k] - a) ** 2 + (cy[k] - b) ** 2 < rr[k] ** 2)))
    return zakryto


def postav(raw: dict[str, Any], to_local, zakryto=None) -> dict[str, Any]:
    """to_local(lat, lon) -> (x, y) m; zakryto(x, y) -> bool (bez něj se nic nevynechá)"""
    import shapely
    useky = []
    for u in raw.get('useky') or []:
        if len(u.get('l') or []) < 2 or not u.get('t'):
            continue
        g = shapely.LineString([to_local(la, lo) for la, lo in u['l']])
        for k, i in enumerate(u['t']):
            d = rozestup(len(u['t']), k)
            q = g.offset_curve(d) if d else g
            for q in getattr(q, 'geoms', [q]):
                if q.geom_type != 'LineString' or q.length < 2:
                    continue
                for kus, les in (kusy(q, zakryto) if zakryto else [(list(q.coords), False)]):
                    us = {'t': i, 'p': [[round(x, 1), round(y, 1)] for x, y in shapely.LineString(kus).simplify(0.5).coords]}
                    if les:
                        us['les'] = 1                      # pod korunami: prohlížeč kreslí poloprůhledně přes stromy
                    useky.append(us)
    trasy = [{k: t.get(k, '') for k in ('nazev', 'ref', 'barva', 'druh')} for t in raw.get('trasy') or []]
    rozc = [[*(round(v, 1) for v in to_local(r[0], r[1])), r[2] if len(r) > 2 else '', r[3] if len(r) > 3 else None] for r in raw.get('rozcestniky') or []]
    return {'trasy': trasy, 'useky': [u for u in useky if u['t'] < len(trasy)], 'rozc': rozc}


def na_ctverce(useky: list[dict], half: float) -> tuple[dict[str, list[dict]], int]:
    """úseky po čtvercích mapy podle středu obálky: ({"i_j": [úseky]}, přesah m = největší půlka obálky úseku, ať prohlížeč
    ví, o kolik za výřez může sahat úsek, jehož střed je ve čtverci mimo výřez)"""
    out, presah = {}, 0.0
    for u in useky:
        xs, ys = [p[0] for p in u['p']], [p[1] for p in u['p']]
        cx, cy = (min(xs) + max(xs)) / 2, (min(ys) + max(ys)) / 2
        out.setdefault(f'{math.floor((cx + half) / (2 * half))}_{math.floor((cy + half) / (2 * half))}', []).append(u)
        presah = max(presah, (max(xs) - min(xs)) / 2, (max(ys) - min(ys)) / 2)
    return out, math.ceil(presah)


def build_overlay(ctx: dict[str, Any]) -> dict[str, Any] | bool:
    f = ctx['data_file']
    if not f.is_file():
        return False
    raw = json.loads(f.read_text(encoding='utf-8'))
    if raw.get('enabled', True) is False or not (raw.get('useky') or raw.get('rozcestniky')):
        return False
    import geo                                            # až tady: testy hooku běží bez města
    import shapely
    loc = lambda la, lo: tuple(map(float, geo.to_local(lo, la)))
    zak = koruny([shapely.LineString([loc(la, lo) for la, lo in u['l']]) for u in raw['useky'] if len(u.get('l') or []) > 1],
                 geo.CHUNKS, geo.chunk_dir, geo.chunk_center, geo.HALF, geo.view) if ctx.get('build_dir') else None
    out = postav(raw, loc, zak)
    if not out['useky'] and not out['rozc']:
        return False
    # úseky po čtvercích do site/doplnky/trasy_kct/useky_<i>_<j>.json (prohlížeč je stáhne, až jsou vidět zblízka), v overlay.json
    # jen otisk souboru (verze v adrese), polovina čtverce a přesah úseku za čtverec
    cil = Path(ctx['site_dir'], 'doplnky', ctx['plugin_id'])
    cil.mkdir(parents=True, exist_ok=True)
    for stary in cil.glob('useky_*.json'):
        stary.unlink()
    ctverce, presah = na_ctverce(out['useky'], geo.HALF)
    out['useky'] = {}
    for k, u in ctverce.items():
        txt = json.dumps(u, separators=(',', ':'))
        (cil / f'useky_{k}.json').write_text(txt, encoding='utf-8')
        out['useky'][k] = hashlib.md5(txt.encode()).hexdigest()[:8]
    out['pul'], out['presah'] = geo.HALF, presah
    return out


if __name__ == '__main__':                                # rychlá kontrola bez města: python doplnky/trasy_kct/overlay_hook.py
    assert [rozestup(1, 0)] == [0] and [rozestup(2, k) for k in range(2)] == [-0.7, 0.7]
    raw = {'trasy': [{'barva': 'red'}, {'barva': 'blue'}], 'useky': [{'t': [0, 1], 'l': [[0, 0], [0, 0.001]]}, {'t': [1], 'l': [[0, 0]]}]}
    o = postav(raw, lambda la, lo: (lo * 70000, la * 111000))
    assert [u['t'] for u in o['useky']] == [0, 1] and o['useky'][0]['p'][0][1] == -0.7 and o['useky'][1]['p'][0][1] == 0.7, o
    o = postav(raw, lambda la, lo: (lo * 70000, la * 111000), lambda x, y: 30 < x < 40)   # 70 m, uprostřed pod korunou: 3 kusy na trasu
    assert [u.get('les', 0) for u in o['useky']] == [0, 1, 0] * 2 and all(len(u['p']) >= 2 for u in o['useky']), o
    assert o['useky'][0]['p'][-1] == o['useky'][1]['p'][0], o                              # kusy na sebe navazují
    o = postav({'rozcestniky': [[0.001, 0.002, 'U Lípy', 512], [0, 0]]}, lambda la, lo: (lo * 70000, la * 111000))
    assert o['rozc'] == [[140.0, 111.0, 'U Lípy', 512], [0.0, 0.0, '', None]] and not o['useky'], o
    c, pr = na_ctverce([{'t': 0, 'p': [[-10, 0], [30, 8]]}, {'t': 0, 'p': [[1100, 0], [1300, 0]]}, {'t': 0, 'p': [[0, -1200], [0, -1100]]}], 1150)
    assert sorted(c) == ['0_0', '1_0'] and len(c['0_0']) == 2 and pr == 100, (c, pr)   # střed druhého úseku (1200) je už ve čtverci 1, třetího (-1150) na hraně patří do 0
    print('ok')
