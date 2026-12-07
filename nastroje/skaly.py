# skály a pískovcové útvary pro 3D kreslení -> assets/skaly.json
# zdroje: ZABAGED (ČÚZK, CC BY 4.0: skalní útvary, osamělé skály a balvany), OpenStreetMap (Overpass, ODbL: natural=cliff/rock/stone),
# výška stěny z laseru DMR5G (ČÚZK ImageServer, 1 m/px, jen dlaždice kolem kandidátů, cache build/skaly_dmr/)
# položka: {"id", "nazev"?, "q"? [[lat, lon], ...], "lat", "lon", "h", "typ": stena|vez|blok|balvan, "smer" (azimut spádu °), "zdroj", "z": laser|odhad}
# spouštět z kořene repa: python nastroje/skaly.py   (první běh: stažení laseru ~1 s na km², WFS a Overpass do minuty)
import json, math, os, re, subprocess, sys, time, urllib.parse
import numpy as np
from scipy import ndimage as nd

UA = 'izomapa-skaly/1.0'
STRMY = 45          # ° sklon pixelu, od kterého je to skalní stěna (DMR5G je vyhlazený: 55° u 5m skal nenajde nic)
KROK = 40           # ° sklon 1m kroku po spádnici, do kterého stěna pokračuje
MAX_STENA = 40      # m nejdál po spádnici na každou stranu
PAD = MAX_STENA + 5  # m okraj okna laseru kolem útvaru
DLAZ = 1000         # m (= px) dlaždice DMR5G; větší dotaz server vrací jako 500
ODHAD_H = 3.0       # m bod bez strmého laseru
VRSTVY = {'Skalní_útvary': 'plocha', 'Osamělý_balvan__skála__skalní_suk': 'skala', 'Skupina_balvanů__bod_': 'balvany'}
WFS = 'https://ags.cuzk.gov.cz/arcgis/services/ZABAGED_POLOHOPIS/MapServer/WFSServer?SERVICE=WFS&VERSION=2.0.0&REQUEST=GetFeature'
DMR = 'https://ags.cuzk.gov.cz/arcgis2/rest/services/dmr5g/ImageServer/exportImage'
OVERPASS = ['https://overpass-api.de/api/interpreter', 'https://overpass.private.coffee/api/interpreter']


def vysky_sten(dmr, rr, cc):
    """výška souvislého strmého úseku po spádnici z pixelů (rr, cc) mřížky 1 m: krok 1 m nahoru i dolů, konec když je krok
    mírnější než KROK. Vrací (výšky, azimut spádu ° od severu po směru hodin) pro každý pixel; NaN v laseru úsek ukončí."""
    gr, gc = np.gradient(dmr)                                   # dz/dřádek (k jihu), dz/dsloupec (k východu)
    g = np.hypot(gr[rr, cc], gc[rr, cc]) + 1e-9; ur, uc = gr[rr, cc] / g, gc[rr, cc] / g   # směr stoupání
    z0 = dmr[rr, cc]; konce = []
    for sgn in (1, -1):
        zp = z0.copy(); ziv = np.ones(len(rr), bool); zk = z0.copy()
        for k in range(1, MAX_STENA + 1):
            z = nd.map_coordinates(dmr, [rr + sgn * ur * k, cc + sgn * uc * k], order=1, cval=np.nan)
            ziv &= np.abs(z - zp) > math.tan(math.radians(KROK)); zk = np.where(ziv, z, zk); zp = z
        konce.append(zk)
    return konce[0] - konce[1], np.degrees(np.arctan2(-gc[rr, cc], gr[rr, cc])) % 360   # spád = (-dz/dx, -dz/dy) v (V, S)


def sklon(dmr):
    gr, gc = np.gradient(dmr); return np.degrees(np.arctan(np.hypot(gr, gc)))


def typ_plochy(g):
    """malý kompaktní polygon (< 300 m², poměr stran obdélníku < 2) = blok, jinak stěna"""
    r = g.minimum_rotated_rectangle; c = list(r.exterior.coords) if r.geom_type == 'Polygon' else [(0, 0)] * 3
    a, b = math.dist(c[0], c[1]), math.dist(c[1], c[2])
    return 'blok' if g.area < 300 and max(a, b) < 2 * max(min(a, b), 0.1) else 'stena'


def stahni(url, f, ok, data=None):
    """curl do cache s opakováním (ČÚZK i Overpass občas vrací 500/502); True = soubor je platný"""
    if os.path.exists(f) and ok(f): return True
    for pokus in range(4):
        cmd = ['curl', '-s', '-f', '-m', '180', '-A', UA, '-o', f + '.part', url] + (['--data-urlencode', f'data={data}'] if data else [])
        if subprocess.run(cmd).returncode == 0 and ok(f + '.part'):
            os.replace(f + '.part', f); return True
        time.sleep(2 * 2 ** pokus)
    if os.path.exists(f + '.part'): os.remove(f + '.part')
    return False


def main():
    sys.path.insert(0, '.')
    import geo, shapely
    from shapely.geometry import Point, LineString, Polygon
    from shapely.ops import polygonize
    from pyproj import Transformer
    from PIL import Image
    T = Transformer.from_crs(4326, 5514, always_xy=True); B = Transformer.from_crs(5514, 4326, always_xy=True)
    def do_jtsk(g): return shapely.transform(g, lambda a: np.column_stack(T.transform(a[:, 0], a[:, 1])))
    lx0, ly0, lx1, ly1 = geo.extent(geo.MARGIN)
    def v_mape(lon, lat):
        x, y = geo.to_local(lon, lat); return bool(lx0 <= x <= lx1 and ly0 <= y <= ly1)
    lo0, lo1, la0, la1 = geo.bbox_lonlat(geo.MARGIN + 50)
    xs, ys = T.transform([lo0, lo1, lo0, lo1], [la0, la0, la1, la1]); X0, Y0, X1, Y1 = min(xs), min(ys), max(xs), max(ys)
    for d in ('build/skaly_zabaged', 'build/skaly_dmr', 'assets'): os.makedirs(d, exist_ok=True)
    t0 = time.time()

    # ZABAGED: polygony skalních útvarů a body skal/balvanů (S-JTSK), po 2,5 km a 500 prvcích jako nastroje/zabaged.py
    def wfs_ok(f):
        s = open(f, encoding='utf-8', errors='replace').read(); return 'FeatureCollection' in s and 'ExceptionReport' not in s
    kand, seen = [], set()
    for vrstva, druh in VRSTVY.items():
        for tx in range(int(X0), int(X1), 2500):
            for ty in range(int(Y0), int(Y1), 2500):
                start = 0
                while True:
                    f = f'build/skaly_zabaged/{druh}_{tx}_{ty}_{start}.xml'
                    q = f'&TYPENAMES={urllib.parse.quote("ZABAGED_POLOHOPIS:" + vrstva)}&BBOX={tx},{ty},{tx + 2500},{ty + 2500},urn:ogc:def:crs:EPSG::5514&COUNT=500&STARTINDEX={start}'
                    if not stahni(WFS + q, f, wfs_ok): sys.exit(f'ZABAGED (ČÚZK WFS) nevrátil platnou odpověď pro {f}, zkus to později')
                    members = open(f, encoding='utf-8').read().split('<wfs:member>')[1:]
                    for m in members:
                        fid = re.search(r'<ZABAGED_POLOHOPIS:(?:FID_ZBG|fid_zbg)>(\d+)<', m)
                        if not fid or fid.group(1) in seen: continue
                        seen.add(fid.group(1))
                        jm = re.search(r'<ZABAGED_POLOHOPIS:(?:JMENO|jmeno|NAZEV|nazev)>([^<]+)<', m)
                        if druh == 'plocha':
                            casti = []
                            for p in re.findall(r'<gml:Polygon.*?</gml:Polygon>', m, re.S):
                                kr = [np.array(list(map(float, r.split()))).reshape(-1, 2) for r in re.findall(r'<gml:posList[^>]*>([^<]*)<', p)]
                                if kr: casti.append(Polygon(kr[0], kr[1:]))
                            for k, g in enumerate(casti):
                                kand.append(dict(id=f'zbg:{fid.group(1)}' + (f'-{k + 1}' if len(casti) > 1 else ''), g=g, druh='plocha', nazev=jm and jm.group(1), zdroj='ZABAGED'))
                        else:
                            p = re.search(r'<gml:pos>([^<]*)<', m)
                            if p: kand.append(dict(id=f'zbg:{fid.group(1)}', g=Point(map(float, p.group(1).split())), druh=druh, nazev=jm and jm.group(1), zdroj='ZABAGED'))
                    if len(members) < 500: break
                    start += 500
    zbg_plochy = [k['g'] for k in kand if k['druh'] == 'plocha']; zbg_vse = [k['g'] for k in kand]
    t_zbg = time.time() - t0

    # OSM: stěny (linie), skály a balvany; jména pro polygony ZABAGED (bez vrcholů peak)
    def osm_ok(f):
        try: return 'elements' in json.load(open(f, encoding='utf-8'))
        except (OSError, ValueError): return False
    bb = f'{la0},{lo0},{la1},{lo1}'
    dotaz = f'[out:json][timeout:90];nwr["natural"~"^(cliff|rock|stone)$"]({bb});out geom;'
    f = f'build/skaly_osm_{la0:.4f}_{lo0:.4f}_{la1:.4f}_{lo1:.4f}.json'   # jiný rozsah mapy = nový dotaz
    if not any(stahni(u, f, osm_ok, dotaz) for u in OVERPASS): sys.exit('Overpass neodpověděl, zkus to později')
    osm = []
    for e in json.load(open(f, encoding='utf-8'))['elements']:
        t = e.get('tags', {})
        if e['type'] == 'node': g = Point(e['lon'], e['lat'])
        elif e['type'] == 'way' and e.get('geometry'):
            c = [(p['lon'], p['lat']) for p in e['geometry']]
            g = Polygon(c) if len(c) > 3 and c[0] == c[-1] and t['natural'] != 'cliff' else LineString(c)
        elif e['type'] == 'relation':   # multipolygon: vnější obrysy z členských cest
            g = shapely.union_all(list(polygonize([LineString([(p['lon'], p['lat']) for p in m['geometry']])
                                                   for m in e.get('members', []) if m.get('role') == 'outer' and m.get('geometry')])))
            if g.is_empty: continue
            if g.geom_type == 'MultiPolygon': g = max(g.geoms, key=lambda p: p.area)   # shortcut: jen největší díl
        else: continue
        osm.append(dict(id=f'osm:{e["type"][0]}{e["id"]}', g=do_jtsk(g), natural=t['natural'], nazev=t.get('name')))
    jmena = [o for o in osm if o['nazev']]
    for o in jmena:   # jméno dostane útvar, kterého se objekt dotýká, jinak jen nejbližší do 30 m (plocha) / 15 m (bod)
        d = [(k['g'].distance(o['g']), i) for i, k in enumerate(kand) if not k['nazev']]
        nej = min(d, default=None)
        for dist, i in d:
            if dist == 0 or (dist, i) == nej and dist <= (30 if kand[i]['druh'] == 'plocha' else 15): kand[i]['nazev'] = o['nazev']
    for o in osm:
        if any(o['g'].distance(g) < 15 for g in (zbg_plochy if o['natural'] == 'cliff' else zbg_vse)): continue   # už je v ZABAGED
        g = o['g'].buffer(1.5) if o['g'].geom_type == 'LineString' else o['g']   # shortcut: linie stěny = pás 1,5 m, strana skály se nerozlišuje
        druh = 'plocha' if g.geom_type != 'Point' else 'balvany' if o['natural'] == 'stone' else 'skala'
        kand.append(dict(id=o['id'], g=g, druh=druh, nazev=o['nazev'], zdroj='OSM'))
    kand = [k for k in kand if v_mape(*B.transform(k['g'].centroid.x, k['g'].centroid.y))]
    t_osm = time.time() - t0 - t_zbg

    # laser: jen dlaždice 1 km, kterých se dotkne okno kolem kandidáta
    def oblast(k):
        g = k['g'].buffer(2 if k['druh'] == 'plocha' else 8)    # bod skály: hledej stěnu do 8 m
        return g, g.bounds
    potreba = set()
    for k in kand:
        a, b_, c, d = oblast(k)[1]
        for tx in range(math.floor((a - PAD) / DLAZ), math.floor((c + PAD) / DLAZ) + 1):
            for ty in range(math.floor((b_ - PAD) / DLAZ), math.floor((d + PAD) / DLAZ) + 1): potreba.add((tx * DLAZ, ty * DLAZ))
    def tif_ok(f):
        try:
            with Image.open(f) as im: return im.size == (DLAZ, DLAZ)
        except OSError: return False
    dlazdice = {}
    for i, (tx, ty) in enumerate(sorted(potreba)):
        f = f'build/skaly_dmr/{tx}_{ty}.tif'
        url = f'{DMR}?bbox={tx},{ty},{tx + DLAZ},{ty + DLAZ}&bboxSR=5514&imageSR=5514&size={DLAZ},{DLAZ}&format=tiff&pixelType=F32&interpolation=RSP_BilinearInterpolation&f=image'
        if not stahni(url, f, tif_ok): sys.exit(f'laser DMR5G (ČÚZK) se nestáhl pro {f}, zkus to později')
        a = np.asarray(Image.open(f), np.float32).astype(np.float64); a[a < -1000] = np.nan; dlazdice[(tx, ty)] = a
        print(f'\rlaser {i + 1}/{len(potreba)}', end='', file=sys.stderr)
    print(file=sys.stderr); t_dmr = time.time() - t0 - t_zbg - t_osm

    def okno(a, b_, c, d):
        """výřez laseru [x a..c, y b..d] (zaokrouhleno na metry), řádek 0 = sever; chybějící dlaždice = NaN"""
        a, b_, c, d = math.floor(a), math.floor(b_), math.ceil(c), math.ceil(d)
        w = np.full((d - b_, c - a), np.nan)
        for (tx, ty), t in dlazdice.items():
            x0, x1, y0, y1 = max(a, tx), min(c, tx + DLAZ), max(b_, ty), min(d, ty + DLAZ)
            if x0 < x1 and y0 < y1: w[d - y1:d - y0, x0 - a:x1 - a] = t[ty + DLAZ - y1:ty + DLAZ - y0, x0 - tx:x1 - tx]
        return w, a, d

    cx, cy = T.transform([(lo0 + lo1) / 2] * 2, [(la0 + la1) / 2, (la0 + la1) / 2 + 0.01])
    sbih = math.degrees(math.atan2(cx[1] - cx[0], cy[1] - cy[0]))   # sever S-JTSK vs. zeměpisný sever (několik °)
    vystup = []
    for k in kand:
        g, (a, b_, c, d) = oblast(k)
        w, wx, wy = okno(a - PAD, b_ - PAD, c + PAD, d + PAD)
        cc, rr = np.meshgrid(np.arange(w.shape[1]), np.arange(w.shape[0]))
        uvnitr = shapely.contains_xy(g, wx + cc + 0.5, wy - rr - 0.5) & (sklon(w) > STRMY)
        h, smer = (vysky_sten(w, rr[uvnitr], cc[uvnitr]) if uvnitr.any() else (np.zeros(0), np.zeros(0)))
        h90 = float(np.percentile(h, 90)) if len(h) else 0.0
        if k['druh'] == 'plocha' and not k['nazev'] and h90 < 3: continue    # nepojmenovaný útvar bez stěny aspoň 3 m
        z = 'laser' if h90 >= 1 else 'odhad'
        if z == 'odhad': h90 = ODHAD_H
        p = k['g'].centroid; lon, lat = B.transform(p.x, p.y)
        r = {'id': k['id']}
        if k['nazev']: r['nazev'] = k['nazev']
        if k['druh'] == 'plocha':
            ob = k['g'].simplify(1.0).exterior
            lo, la = B.transform(*ob.xy); r['q'] = [[round(y, 6), round(x, 6)] for x, y in zip(lo, la)]
            typ = typ_plochy(k['g'])
        else: typ = 'vez' if k['druh'] == 'skala' and h90 >= 6 else 'balvan'
        sx, sy = (np.sum(h * np.sin(np.radians(smer))), np.sum(h * np.cos(np.radians(smer)))) if len(h) else (0, 0)
        r.update(lat=round(lat, 6), lon=round(lon, 6), h=round(h90, 1), typ=typ, smer=round(math.degrees(math.atan2(sx, sy)) - sbih) % 360,
                 zdroj=k['zdroj'], z=z)
        vystup.append(r)
    json.dump(vystup, open('assets/skaly.json', 'w', encoding='utf-8'), ensure_ascii=False, separators=(',', ':'))

    hs = np.array([r['h'] for r in vystup])
    print(f'assets/skaly.json: {len(vystup)} útvarů z {len(kand)} kandidátů;', {t: sum(r['typ'] == t for r in vystup) for t in ('stena', 'vez', 'blok', 'balvan')},
          {z: sum(r['z'] == z for r in vystup) for z in ('laser', 'odhad')}, {s: sum(r['zdroj'] == s for r in vystup) for s in ('ZABAGED', 'OSM')})
    if len(hs): print('h m: <3', int((hs < 3).sum()), '3–6', int(((hs >= 3) & (hs < 6)).sum()), '6–10', int(((hs >= 6) & (hs < 10)).sum()),
                      '10–20', int(((hs >= 10) & (hs < 20)).sum()), '≥20', int((hs >= 20).sum()), f'medián {np.median(hs):.1f}')
    for r in sorted(vystup, key=lambda r: -r['h'])[:10]: print(f"  {r['h']:5.1f} m {r['typ']:6} {r['lat']:.5f},{r['lon']:.5f} {r.get('nazev') or ''} ({r['id']})")
    print(f'čas: ZABAGED {t_zbg:.0f} s, OSM {t_osm:.0f} s, laser {len(potreba)} dlaždic {t_dmr:.0f} s, celkem {time.time() - t0:.0f} s')


if __name__ == '__main__':
    main()
