# změří výšky budov: povrch DMP OK (obrazová korelace, build/dmpok/) minus terén DMR 5G (build/dmr/), DMP OK opravený o posun
# na silnicích; laser DMP 1G (build/dmp/, 2009–2013) jen pomocný: python dmp_vysky.py  (po dmp_fetch.py)
# build/dmp_vysky.json: id -> [plocha, pixelů (bodů laseru), medián nad terénem, p90 nad terénem, patra OSM, výška v datech, typ, lat, lon,
#                              zdroj, medián laseru, p90 laseru]
# assets/dmp_vysky.json: id -> [medián, p90] jen u spolehlivých měření (ty použije prep.py), build/dmp_kontrola.csv: zbytek
import glob, json, os, pickle, sys, tempfile
from multiprocessing import Pool
import numpy as np, shapely, pyarrow.parquet as pq
from pyproj import Transformer
from nastroje import dmpok
T = Transformer.from_crs(4326, 5514, always_xy=True)
SILNICE = ('primary', 'secondary', 'tertiary', 'residential', 'unclassified', 'living_street')   # asfalt (posun povrchu)
def krovak(g):
    return shapely.transform(g, lambda c: np.column_stack(T.transform(c[:, 0], c[:, 1])))
def nacti():
    B, S = {}, {}
    for f in sorted(glob.glob('data*/building.parquet')):
        for r in pq.read_table(f, columns=['id', 'geometry', 'height', 'num_floors', 'class']).to_pylist():
            if r['id'] in B: continue
            B[r['id']] = r
    for f in sorted(glob.glob('data*/segment.parquet')):
        for r in pq.read_table(f, columns=['id', 'geometry', 'subtype', 'class']).to_pylist():
            if r['subtype'] == 'road' and r['class'] in SILNICE: S.setdefault(r['id'], r['geometry'])
    ids = list(B); P = krovak(shapely.from_wkb([B[i]['geometry'] for i in ids])); P = shapely.make_valid(P)
    sil = shapely.union_all(shapely.buffer(krovak(shapely.from_wkb(list(S.values()))), 1.0)) if S else shapely.Polygon()
    return B, ids, P, shapely.difference(shapely.buffer(P, 14), shapely.buffer(P, 1)), sil
P = RING = SIL = None
def init(soubor):   # workery si hotové půdorysy načtou souběžně ze souboru; přes initargs by je Pool posílal po jednom
    global P, RING, SIL
    with open(soubor, 'rb') as f: P, RING, SIL = pickle.load(f)
    shapely.prepare(SIL)
def body(xyz, polys, ks):
    """{index budovy: výšky bodů xyz uvnitř polys[ks]}"""
    out = {}
    if not len(xyz) or not len(ks): return out
    pi, ti = shapely.STRtree(shapely.points(xyz[:, :2])).query(polys[ks], predicate='contains')
    q = np.argsort(pi); pi, ti = pi[q], ti[q]
    u, st = np.unique(pi, return_index=True); st = list(st) + [len(pi)]
    for j, k in enumerate(u): out[int(ks[k])] = xyz[ti[st[j]:st[j + 1]], 2]
    return out
def sheet(f):
    """list -> (posun DMP OK nad terénem, {index budovy: (pixely DMP OK x, y, z neopravené, terén v pásu 1–14 m, laser třídy 6)})"""
    n = os.path.basename(f)[:-4]; r = dmpok.rastr(f); R, X0, Y0, px = r
    ext = shapely.box(X0, Y0 - R.shape[0] * px, X0 + R.shape[1] * px, Y0)
    ks = shapely.STRtree(P).query(ext); zem = dmpok.laz(f'build/dmr/{n}.laz')
    L = dmpok.laz(f'build/dmp/{n}.laz', 6) if os.path.exists(f'build/dmp/{n}.laz') else np.zeros((0, 3))
    zr, lr = body(zem, RING, shapely.STRtree(RING).query(ext)), body(L, P, ks)
    out = {}
    for k in sorted(set(ks.tolist()) | set(zr)):
        o = dmpok.pixely(r, P[k]).astype(np.float32)
        if len(o) or k in zr or k in lr: out[k] = (o, zr.get(k, np.zeros(0)), lr.get(k, np.zeros(0)))
    return n, dmpok.posun(r, zem, SIL), out
if __name__ == '__main__':
    fs = sorted(glob.glob('build/dmpok/*.tif')) if '--znovu' not in sys.argv else []; acc = {}   # --znovu: jen znovu vyhodnotit build/dmp_vysky.json
    if not fs and '--znovu' not in sys.argv: sys.exit('chybí build/dmpok/*.tif (DMP OK), spusť nejdřív python dmp_fetch.py')   # jinak by přepsal výšky prázdnými
    print('výškopis ČÚZK:', dmpok.roky(), flush=True)
    B, ids, P, RING, SIL = nacti()
    tmp = tempfile.TemporaryDirectory(); soubor = os.path.join(tmp.name, 'pudorysy.pkl')
    with open(soubor, 'wb') as f: pickle.dump((P, RING, SIL), f)
    listy = {}
    with tmp, Pool(max(1, min(8, os.cpu_count() or 1, len(fs))), init, (soubor,)) as p:
        for i, (n, po, o) in enumerate(p.imap_unordered(sheet, fs)):
            listy[n] = (po, o); print(i + 1, len(fs), n, 'posun', po if po is None else round(po, 2), flush=True)
    # list s málo silnicemi (les, okraj mapy) dostane posun ostatních listů
    zname = [po for po, _ in listy.values() if po is not None]; vych = float(np.median(zname)) if zname else dmpok.POSUN_VYCHOZI
    if fs: json.dump({n: vych if po is None else po for n, (po, _) in sorted(listy.items())}, open('build/dmpok/posuny.json', 'w'))   # pro tvary_strech.py
    if fs: print(f'posun DMP OK nad terénem na silnicích: medián {vych:.2f} m ({len(zname)} z {len(listy)} listů změřeno, ostatní dostanou medián)')
    for n in sorted(listy):   # imap_unordered vrací listy v náhodném pořadí, výstup má být pokaždé stejný
        po, o = listy[n]; po = vych if po is None else po
        for k, (a, b, c) in o.items():
            q = acc.setdefault(k, [[], [], []]); a = a.copy(); a[:, 2] -= po; q[0].append(a); q[1].append(b); q[2].append(c)
    res, K = {}, None
    for k, (a, b, c) in sorted(acc.items()):
        r = B[ids[k]]; cen = shapely.from_wkb(r['geometry']).centroid; a, b, c = np.vstack(a), np.concatenate(b), np.concatenate(c)
        if len(b) < 2 or (len(a) < 4 and not len(c)): continue
        g0 = float(np.median(b)); area = float(P[k].area); h = a[:, 2] - g0
        lm, l9 = (round(float(np.median(c)) - g0, 1), round(float(np.percentile(c, 90)) - g0, 1)) if len(c) else (None, None)
        zdroj, med, p90 = 'dmpok', None, None
        # jen pixely nad 1,5 m (jako laser jen body třídy budova): půdorys z dat bývá posunutý o metr dva vedle střechy a medián
        # s pixely země by vyšel nízký (na Doksech 107 stávajících staveb pod 1,5 m); méně než pětina = stavba nestojí, nebo je malá
        if len(h) and (h > 1.5).mean() >= 0.2: h = h[h > 1.5]
        n_ = len(h)   # kontrola „málo bodů“ počítá jen pixely střechy, ne zem vedle posunutého půdorysu
        if len(a) >= 4:
            med, p90 = round(float(np.median(h)), 1), round(float(np.percentile(h, 90)), 1)
            # DMP OK nemá třídy bodů: nad stavbou pod stromem měří korunu. Podezřelé (o 3 m výš než laser, velký rozptyl nebo malá
            # vysoká stavba bez laseru) se ověří na ortofotu; pod zelení se vezme laser, bez něj zůstane odhad (kontrolní seznam)
            if lm is not None: podezrele = med - lm > 3 or p90 - l9 > 3
            else: podezrele = p90 - med > 3 or (med > 8 and area < 100)
            if podezrele:
                K = K or dmpok.Koruny()
                if K.zelen(a[:, :2]): zdroj = 'laser pod stromy' if lm is not None else 'pod stromy'
        if lm is not None and (zdroj == 'laser pod stromy' or med is None): zdroj, n_, med, p90 = 'laser', len(c), lm, l9
        res[ids[k]] = [round(area), n_, med, p90, r['num_floors'], round(r['height'], 1) if r['height'] else None, r['class'], round(cen.y, 6), round(cen.x, 6), zdroj, lm, l9]
    if '--znovu' in sys.argv:
        res = json.load(open('build/dmp_vysky.json'))
        if any(len(v) < 10 for v in res.values()):   # 9 sloupců = měření ze starší verze, jen z laseru DMP 1G
            print('pozor: build/dmp_vysky.json je ze starší verze (jen laser DMP 1G), --znovu ho jen přehodnotí; '
                  'výšky z DMP OK: python dmp_fetch.py a python dmp_vysky.py bez --znovu', file=sys.stderr)
    json.dump(res, open('build/dmp_vysky.json', 'w'))
    st = {}
    for v in res.values(): z = v[9] if len(v) > 9 else 'laser'; st[z] = st.get(z, 0) + 1
    print(len(B), 'budov', len(res), 'změřeno; zdroj:', ', '.join(f'{k} {v}' for k, v in sorted(st.items())))
    import csv
    ok, bad = {}, []
    for k, (ar, n, med, p90, fl, hd, cl, la, lo, *x) in res.items():
        why, zdroj = '', x[0] if x else 'laser'   # build/dmp_vysky.json ze starší verze (jen laser) nemá sloupec zdroj

        if zdroj == 'pod stromy': why = 'pod stromy (DMP OK měří korunu, laser chybí)'
        elif ar >= 80 and n < max(3, ar * .04): why = 'málo bodů'
        elif med < 1.5 or med > 75: why = 'nesmyslná výška'
        # husté měření má přednost před patry v OSM (ta bývají chybná, ověřeno na ortofotu); řídké je na kontrolu
        if fl and fl >= 3 and abs(med - fl * 2.9) > 6.5 and (med < 3 or n < ar * .4): why = why or 'nesedí na patra OSM'
        if p90 - med > 8 and ar > 300: why = why or 'více výšek pod jedním půdorysem'
        if why: bad.append([why, cl or '', ar, n, med, p90, fl or '', la, lo, k])
        else: ok[k] = [med, p90]
    os.makedirs('assets', exist_ok=True)
    json.dump(ok, open('assets/dmp_vysky.json', 'w'), separators=(',', ':'))
    with open('build/dmp_kontrola.csv', 'w', newline='', encoding='utf-8-sig') as f:
        w = csv.writer(f, delimiter=';'); w.writerow(['důvod', 'typ', 'plocha m2', 'bodů', 'medián', 'p90', 'patra OSM', 'lat', 'lon', 'id']); w.writerows(bad)
    print('použito', len(ok), 'ke kontrole', len(bad), '(build/dmp_kontrola.csv)')
