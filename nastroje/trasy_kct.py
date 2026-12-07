# značené turistické trasy KČT z OpenStreetMap (Overpass, ODbL, bez registrace) -> assets/doplnky/trasy_kct.json (zapne doplněk trasy_kct)
# relace route=hiking s kct_<barva> nebo operator=cz:KČT, bez naučných stezek (jiná značka); úseky po společných cestách,
# ať prohlížeč souběh tras nakreslí vedle sebe: {"trasy": [{nazev, ref, barva, druh, osm}], "useky": [{"t": [index trasy], "l": [[lat, lon]…]}],
# "rozcestniky": [[lat, lon, název, výška m n. m. nebo null]]} (rozcestníky KČT: tourism=information + information=guidepost)
# spouštět z kořene repa: python nastroje/trasy_kct.py
import json, os, re, sys; sys.path.insert(0, '.')
import shapely
from shapely.ops import linemerge
import geo
from nastroje.overpass import overpass

BARVY = ('red', 'blue', 'green', 'yellow')


def barva_druh(tg):
    """(barva, druh) trasy KČT nebo None: druh z kct_<barva> (major, peak, interesting_object, local…), barva i z osmc:symbol"""
    for b in BARVY:
        if tg.get(f'kct_{b}'):
            return (b, tg[f'kct_{b}']) if tg[f'kct_{b}'] != 'learning' else None   # naučná stezka má jinou značku
    b = (tg.get('osmc:symbol') or '').split(':')[0]
    return (b, 'major') if tg.get('operator') == 'cz:KČT' and b in BARVY else None


def kusy(geom):
    """geometrie cesty z out geom(bbox) -> souvislé kusy [(lon, lat)…]; body mimo bbox jsou null"""
    out, cur = [], []
    for p in geom + [None]:
        if p: cur.append((p['lon'], p['lat']))
        elif len(cur) > 1: out.append(cur); cur = []
        else: cur = []
    return out


def rozcestnik(e):
    """uzel OSM rozcestníku -> [lat, lon, název, výška m n. m. nebo None]"""
    tg = e.get('tags', {})
    m = re.match(r'\s*(\d+(?:[.,]\d+)?)', tg.get('ele') or '')
    return [round(e['lat'], 6), round(e['lon'], 6), tg.get('name') or tg.get('ref') or '', round(float(m.group(1).replace(',', '.'))) if m else None]


if __name__ == '__main__':
    x0, y0, x1, y1 = geo.extent(geo.MARGIN + 20)
    lo0, la0 = geo.to_lonlat(x0, y0); lo1, la1 = geo.to_lonlat(x1, y1); b = f'{la0},{lo0},{la1},{lo1}'
    d = overpass(f'[out:json][timeout:90];relation["route"="hiking"]({b});out geom({b});node["tourism"="information"]["information"="guidepost"]({b});out;')
    mapa = shapely.union_all([shapely.box(cx - geo.HALF, cy - geo.HALF, cx + geo.HALF, cy + geo.HALF) for cx, cy in map(geo.chunk_center, geo.CHUNKS)])
    trasy, cesty, pryc = [], {}, []                       # cesty: id cesty OSM -> (kusy v m, indexy tras, které po ní vedou)
    for e in sorted(d['elements'], key=lambda e: e['id']):
        if e['type'] != 'relation': continue
        tg = e.get('tags', {}); bd = barva_druh(tg)
        if not bd: pryc.append(tg.get('name') or tg.get('ref') or str(e['id'])); continue
        i = len(trasy)
        trasy.append({'nazev': tg.get('name') or '', 'ref': tg.get('ref') or '', 'barva': bd[0], 'druh': bd[1], 'osm': e['id']})
        for m in e.get('members', []):
            if m['type'] != 'way' or not m.get('geometry'): continue
            c = cesty.setdefault(m['ref'], ([[tuple(map(float, geo.to_local(lo, la))) for lo, la in k] for k in kusy(m['geometry'])], []))
            if i not in c[1]: c[1].append(i)
    # cesty se stejnou sadou tras spojit do souvislých čar, oříznout na mapu (čtverce, ne bbox) a zjednodušit na 1 m
    skup = {}
    for ks, t in cesty.values(): skup.setdefault(tuple(sorted(t, key=lambda i: (BARVY.index(trasy[i]['barva']), i))), []).extend(ks)
    useky, delka = [], {}
    for t, ks in skup.items():
        g = linemerge(shapely.MultiLineString(ks)).intersection(mapa)
        for q in getattr(g, 'geoms', [g]):
            if q.geom_type != 'LineString' or q.length < 5: continue
            q = q.simplify(1.0)
            useky.append({'t': list(t), 'l': [[round(float(la), 6), round(float(lo), 6)] for lo, la in zip(*geo.to_lonlat(*map(list, zip(*q.coords))))]})
            for i in t: delka[i] = delka.get(i, 0) + q.length
    pouzite = sorted(delka)                              # trasy, které do mapy opravdu zasahují
    nove = {i: k for k, i in enumerate(pouzite)}
    for u in useky: u['t'] = [nove[i] for i in u['t']]
    rozc = sorted(rozcestnik(e) for e in d['elements'] if e['type'] == 'node' and 'lat' in e
                  and mapa.contains(shapely.Point(geo.to_local(e['lon'], e['lat']))))
    os.makedirs('assets/doplnky', exist_ok=True)
    json.dump({'trasy': [trasy[i] for i in pouzite], 'useky': useky, 'rozcestniky': rozc}, open('assets/doplnky/trasy_kct.json', 'w', encoding='utf-8'), ensure_ascii=False)
    for i in pouzite: print(f"  {trasy[i]['barva']:6} {trasy[i]['druh']:18} {delka[i] / 1000:5.1f} km  {trasy[i]['nazev'] or trasy[i]['ref']}")
    uniq = sum(shapely.LineString([geo.to_local(lo, la) for la, lo in u['l']]).length for u in useky)
    print(f'tras {len(pouzite)}, úseků {len(useky)}, po trasách {sum(delka.values()) / 1000:.1f} km, v terénu {uniq / 1000:.1f} km; vynechané (ne KČT): {", ".join(pryc) or "-"}')
    print(f'rozcestníků {len(rozc)}, s názvem {sum(1 for r in rozc if r[2])}, s výškou {sum(1 for r in rozc if r[3] is not None)}')
