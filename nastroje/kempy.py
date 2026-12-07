# kempy z OpenStreetMap (Overpass, ODbL, bez registrace) -> assets/doplnky/kempy.json pro doplněk kempy
# OSM tourism=camp_site / caravan_site (plochy i body), tourism=camp_pitch (místa pro stan), leisure=firepit/fireplace (ohniště)
# spouštět z kořene repa: python nastroje/kempy.py   (pak overlay.py a build_html.py)
import json, os, sys; sys.path.insert(0, '.')
import geo
from nastroje.overpass import overpass

NE = ('no', 'none')


def kempy(elements):
    """prvky Overpassu (out geom) -> {'kempy': [...], 'mista': [[lat, lon]], 'ohniste': [[lat, lon]]}"""
    from shapely.geometry import LineString, Point, Polygon
    from shapely.ops import polygonize, unary_union
    plochy, body, mista, ohniste = [], [], [], []
    for e in elements:
        tg = e.get('tags', {})
        if tg.get('tourism') == 'camp_pitch' or tg.get('leisure') in ('firepit', 'fireplace'):
            b = e.get('bounds')                            # out geom: cesta má místo středu obdélník
            p = (e['lat'], e['lon']) if 'lat' in e else ((b['minlat'] + b['maxlat']) / 2, (b['minlon'] + b['maxlon']) / 2) if b else None
            if p:
                (mista if tg.get('tourism') == 'camp_pitch' else ohniste).append([round(p[0], 6), round(p[1], 6)])
            continue
        if tg.get('tourism') not in ('camp_site', 'caravan_site'):
            continue
        if tg.get('backcountry') == 'yes' or all(tg.get(k) in NE for k in ('tents', 'caravans', 'motorhome')):
            continue                                       # tábořiště bez stanů a karavanů (bivak) se nezabydlí
        stany = tg.get('tents') not in NE and tg.get('tourism') == 'camp_site'
        k = {'nazev': tg.get('name') or ('Autokemp' if tg['tourism'] == 'caravan_site' else 'Kemp'), 'stany': stany,
             'osm': f"{e['type']}/{e['id']}"}
        w = tg.get('website') or tg.get('contact:website') or tg.get('url')
        if w and w.startswith(('http://', 'https://')):
            k['web'] = w
        if e['type'] == 'node':
            body.append((k, Point(e['lon'], e['lat'])))
            continue
        if e['type'] == 'way':
            g = e.get('geometry') or []
            if len(g) < 4 or g[0] != g[-1]:
                continue                                   # neuzavřená čára není plocha
            P = Polygon([(q['lon'], q['lat']) for q in g])
        else:                                              # multipolygon: vnější prstence z kousků cest
            P = unary_union(list(polygonize([LineString([(q['lon'], q['lat']) for q in m['geometry']])
                                             for m in e.get('members', []) if m.get('role') == 'outer' and len(m.get('geometry') or []) >= 2])))
        P = P.buffer(0)
        if P.is_empty:
            continue
        # shortcut: díry v ploše kempu se zahodí (kempy je skoro nemají), tvar jen na 0,5 m
        k['q'] = [[[round(y, 6), round(x, 6)] for x, y in p.simplify(5e-6).exterior.coords[:-1]] for p in getattr(P, 'geoms', [P])]
        plochy.append((k, P))
    for k, pt in body:                                     # bod uvnitř plochy kempu (recepce, autokemp v kempu) je tentýž kemp
        if any(P is not None and (P.buffer(0.0007).contains(pt) or (j['nazev'] == k['nazev'] and P.distance(pt) < 0.004)) for j, P in plochy):
            continue                                       # 0,0007° ≈ 50 m, stejný název do ~300 m
        k['bod'] = [round(pt.y, 6), round(pt.x, 6)]
        plochy.append((k, None))
    out = [k for k, _ in plochy]
    out.sort(key=lambda k: k['osm'])
    return {'kempy': out, 'mista': sorted(mista), 'ohniste': sorted(ohniste)}


if __name__ == '__main__':
    x0, y0, x1, y1 = geo.extent(geo.MARGIN + 20)
    lo0, la0 = geo.to_lonlat(x0, y0); lo1, la1 = geo.to_lonlat(x1, y1); b = f'{la0},{lo0},{la1},{lo1}'
    d = overpass(f'[out:json][timeout:90];(nwr["tourism"~"^(camp_site|caravan_site|camp_pitch)$"]({b});'
                 f'nwr["leisure"~"^(firepit|fireplace)$"]({b}););out geom;')
    res = kempy(d['elements'])
    f = 'assets/doplnky/kempy.json'
    try:                                                   # ruční volby (enabled, obsazenost…) v souboru zůstanou
        old = json.load(open(f, encoding='utf-8'))
    except (OSError, ValueError):
        old = {}
    os.makedirs('assets/doplnky', exist_ok=True)
    json.dump({**old, **res}, open(f, 'w', encoding='utf-8'), ensure_ascii=False, indent=1)
    print('kempů', len(res['kempy']), '(plochou', sum(1 for k in res['kempy'] if 'q' in k), ') míst pro stan', len(res['mista']), 'ohnišť', len(res['ohniste']))
    for k in res['kempy']:
        print(' ', k['osm'], k['nazev'], k.get('web', ''))
