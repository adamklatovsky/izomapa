"""Ptáci (doplněk): z assets/doplnky/ptaci.json předá prohlížeči vodní plochy `vody` (ručně kreslená voda: vlastní "voda",
jinak "voda" z doplňku lode; k ní rybníky a jezera z dat mapy od `rybniky_ha`, nastroje/vody.py), počty hloučků, kolonie,
racky za lodí a místa volavek: body v největších plochách rákosí (assets/rakosi.json) u vody, ne celé polygony."""
from __future__ import annotations

import json
import math
from pathlib import Path
from typing import Any

KLICE = ('kachny', 'labute', 'volavky', 'racci', 'hejna', 'hnizdiste', 'kolonie', 'racci_za_lodi')


def mista_volavek(rakosi: list, vody: list, pocet: int, okraj: float = 30.0) -> list[list[float]]:
    """Až `pocet` × 3 body [lat, lon] uvnitř největších ploch rákosí, které leží ve vodě z `vody` nebo do `okraj` m od ní
    (rákosí jinde, třeba v mokřadu bez vody v mapě, volavka nepotřebuje). Na každou plochu bod uvnitř a dva další."""
    import shapely
    lat0 = vody[0][0][0][0]
    kx, ky = 111320 * math.cos(math.radians(lat0)), 111320       # metry na stupeň (na pár km stačí)
    P = lambda r: shapely.Polygon([(q[1] * kx, q[0] * ky) for q in r]).buffer(0)
    jezero = shapely.union_all([P(v[0]).difference(shapely.union_all([P(r) for r in v[1:]] or [shapely.Polygon()])) for v in vody])   # obrys bez ostrovů
    plochy = sorted((p for p in (P(r) for r in rakosi if len(r) >= 3) if p.area > 50 and p.distance(jezero) <= okraj), key=lambda p: -p.area)
    out = []
    for p in plochy[:pocet]:
        x0, y0, x1, y1 = p.bounds
        body = [p.representative_point()]
        for k in range(200):                                   # dva další body uvnitř, pevně (Haltonova řada), ne náhodně
            if len(body) >= 3:
                break
            q = shapely.Point(x0 + (x1 - x0) * _halton(k + 1, 2), y0 + (y1 - y0) * _halton(k + 1, 3))
            if p.contains(q) and all(q.distance(b) > 6 for b in body):
                body.append(q)
        out += [[round(b.y / ky, 7), round(b.x / kx, 7)] for b in body]
    return out


def _halton(i: int, b: int) -> float:
    f, r = 1.0, 0.0
    while i:
        f /= b; r += f * (i % b); i //= b
    return r


def build_overlay(ctx: dict[str, Any]) -> dict[str, Any] | bool:
    f = ctx['data_file']
    if not f.is_file():
        return False
    raw = json.loads(f.read_text(encoding='utf-8'))
    if raw.get('enabled', True) is False:
        return False
    assets = Path(ctx.get('assets_dir') or f.parent.parent)
    voda = raw.get('voda')
    lode = assets / 'doplnky' / 'lode.json'
    if not voda and lode.is_file():                            # stejná vodní plocha jako lodě, ať se nemusí udržovat dvakrát
        voda = json.loads(lode.read_text(encoding='utf-8')).get('voda')
    voda = [r for r in voda or [] if len(r) >= 3]
    vody = [voda] if voda else []                              # vodní plochy: prstence [lat, lon], první obrys, další ostrovy
    if ctx.get('build_dir'):                                   # rybníky a jezera z dat mapy (bez stavby mapy, v testech, jen ruční voda)
        import geo
        from nastroje.vody import vody as z_dat
        loc = lambda q: tuple(float(v) for v in geo.to_local(q[1], q[0]))
        ll = lambda r: [[round(float(la), 7), round(float(lo), 7)] for lo, la in (geo.to_lonlat(x, y) for x, y in r.coords[:-1])]
        vody += [[ll(p.exterior), *map(ll, p.interiors)] for p in z_dat(raw.get('rybniky_ha', 0.5), [[loc(q) for q in r] for r in voda],
                                                                       [loc(q) for q in raw.get('vynechat') or []])]
    if not vody:
        return False                                           # bez vody nemají ptáci kde plavat
    out = {k: raw[k] for k in KLICE if k in raw}
    out['vody'] = vody
    nv = int(raw.get('volavky', 3) or 0)                     # null = bez volavek
    rk = assets / 'rakosi.json'
    if nv > 0 and rk.is_file():
        out['rakosi'] = mista_volavek(json.loads(rk.read_text(encoding='utf-8')).get('plochy') or [], vody, max(6, nv * 2))
    return out


if __name__ == '__main__':                                     # samokontrola: .venv/bin/python doplnky/ptaci/overlay_hook.py
    import tempfile
    sq = lambda la, lo, d: [[la, lo], [la + d, lo], [la + d, lo + d], [la, lo + d]]
    with tempfile.TemporaryDirectory() as d:
        a = Path(d); (a / 'doplnky').mkdir()
        (a / 'doplnky' / 'lode.json').write_text(json.dumps({'voda': [sq(50, 14, 0.01)]}), encoding='utf-8')
        (a / 'rakosi.json').write_text(json.dumps({'plochy': [sq(50.0001, 14.0001, 0.0003), sq(50.05, 14.05, 0.0003)]}), encoding='utf-8')
        kol = [{'q': [50.005, 14.005], 'r': 12, 'pocet': 20}]
        (a / 'doplnky' / 'ptaci.json').write_text(json.dumps({'kachny': {'hloucky': 2}, 'kolonie': kol, 'racci_za_lodi': {'pocet': [3, 6]}, 'cizi': 1}), encoding='utf-8')
        o = build_overlay({'data_file': a / 'doplnky' / 'ptaci.json', 'assets_dir': a})
        assert o['vody'] == [[sq(50, 14, 0.01)]] and o['kachny'] == {'hloucky': 2}, o
        assert o['kolonie'] == kol and o['racci_za_lodi'] == {'pocet': [3, 6]} and 'cizi' not in o, o   # kolonie a racci za lodí projdou
        assert 1 <= len(o['rakosi']) <= 3 and all(50.0001 <= p[0] <= 50.0004 and 14.0001 <= p[1] <= 14.0004 for p in o['rakosi']), o['rakosi']   # rákosí daleko od vody vynechá
        (a / 'doplnky' / 'lode.json').unlink()
        assert build_overlay({'data_file': a / 'doplnky' / 'ptaci.json', 'assets_dir': a}) is False   # bez vody nic
    print('ptaci hook OK')
