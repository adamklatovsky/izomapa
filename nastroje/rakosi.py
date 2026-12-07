# rákosí ve vodě podle ortofota ČÚZK po 0,4 m/px (dlaždice build/orto04/ z nastroje/strechy.py, chybějící stáhne):
# uvnitř jezer a rybníků (voda z Overture nad 2 000 m²) je rákosí zrnité a zelenější než hladká hladina.
# -> assets/rakosi.json: {"plochy": [[[lat, lon], …], …]} (prstence obrysů); doplněk ptaci do něj posadí volavky (podbarvení a trsy rákosí v dlaždicích jen hookem města, assets/custom_prep.py)
# spouštět z kořene repa: python nastroje/rakosi.py   (z cache pár vteřin)
import json, sys; sys.path.insert(0, '.')
import numpy as np, geo, pyarrow.parquet as pq, shapely
from PIL import Image, ImageDraw
from scipy import ndimage as nd
from nastroje.strechy import crop, M, X0, Y1, W, H

MIN_VODA = 2000      # m², menší vody (bazény, tůňky) vynechat
MIN_PLOCHA = 100     # m², menší shluky jsou odlesky, mola, lodě


def maska(img, voda):
    """rgb ortofoto a maska vody -> bool rákosí. Prahy změřené na Máchově jezeře (hladina: zrnitost ~0,1–0,5, rákos 0,9–2,2)"""
    f = img.astype(np.float32); L = f.mean(2); avg = lambda x, k: nd.uniform_filter(x, k)
    hf = avg(np.abs(L - avg(L, 3)), 9)                          # zrnitost na ~3,6 m
    Lm, gb = avg(L, 9), avg(f[..., 1] - f[..., 2], 9)
    dist = nd.distance_transform_edt(voda) * M                  # m od břehu (obrys vody v datech nesedí na metr přesně)
    c = voda & (dist > 5) & (hf > 0.8) & (gb > 1.0) & (Lm > 64) & (Lm < 105)   # ne pás u břehu (písek, koruny přes vodu, mola)
    c = nd.binary_closing(nd.binary_opening(c, np.ones((5, 5))), np.ones((9, 9))) & voda
    lab, n = nd.label(c)
    c &= np.r_[False, nd.sum(c, lab, range(1, n + 1)) * M * M >= MIN_PLOCHA][lab]
    c = nd.binary_dilation(c, iterations=10) & voda             # vrátit okraj, který sebralo zúžení
    return c | (nd.binary_dilation(c, iterations=14) & voda & (dist <= 6))   # dotáhnout k břehu


def obrysy(c, i0, j0):
    """maska -> polygony v místních metrech (sjednocení řádkových úseků po 0,8 m, zjednodušené)"""
    c = c[::2, ::2]; boxy = []
    ye = lambda i: Y1 - (i0 + 2 * i) * M                         # hrana řádku stejným výpočtem z obou stran, jinak se řádky nespojí
    for i, row in enumerate(c):
        d = np.diff(np.r_[0, row.astype(np.int8), 0]); a, b = np.flatnonzero(d == 1), np.flatnonzero(d == -1)
        boxy += [shapely.box(X0 + (j0 + 2 * s) * M, ye(i + 1), X0 + (j0 + 2 * e) * M, ye(i)) for s, e in zip(a, b)]
    u = shapely.unary_union(boxy).simplify(0.6)
    return [p for p in getattr(u, 'geoms', [u]) if p.area >= MIN_PLOCHA]


def main():
    t = pq.read_table('data_all/water.parquet', columns=['class', 'geometry']).to_pydict()
    loc = lambda g: shapely.transform(g, lambda c: np.array([geo.to_local(lo, la) for lo, la in c]).reshape(-1, 2))
    vody = [p for c, w in zip(t['class'], t['geometry']) if c != 'swimming_pool'
            for p in getattr(loc(shapely.from_wkb(w)), 'geoms', [loc(shapely.from_wkb(w))]) if p.geom_type == 'Polygon' and p.area >= MIN_VODA]
    out, plocha = [], 0.0
    for P in vody:
        x0, y0, x1, y1 = P.bounds
        i0, i1, j0, j1 = int((Y1 - y1) / M) - 20, int((Y1 - y0) / M) + 20, int((x0 - X0) / M) - 20, int((x1 - X0) / M) + 20
        i0, j0, i1, j1 = max(i0, 0), max(j0, 0), min(i1, H), min(j1, W)   # jen v rozsahu ortofota mapy
        if i1 - i0 < 10 or j1 - j0 < 10: continue
        img = crop(j0, i0, j1, i1)
        mk = Image.new('L', (j1 - j0, i1 - i0)); d = ImageDraw.Draw(mk)
        d.polygon([((x - X0) / M - j0, (Y1 - y) / M - i0) for x, y in P.exterior.coords], 255)
        for r in P.interiors: d.polygon([((x - X0) / M - j0, (Y1 - y) / M - i0) for x, y in r.coords], 0)
        voda = (np.asarray(mk) > 0) & (img.sum(2) > 0)          # bez ortofota (mimo Česko, chyba stažení) nic
        for p in obrysy(maska(img, voda), i0, j0):
            plocha += p.area
            out.append([[round(la, 7), round(lo, 7)] for lo, la in (geo.to_lonlat(x, y) for x, y in p.exterior.coords[:-1])])
    json.dump({'plochy': out}, open('assets/rakosi.json', 'w', encoding='utf-8'), ensure_ascii=False)
    print(f'rákosí: {len(out)} ploch, {plocha / 1e4:.1f} ha ve {len(vody)} vodách -> assets/rakosi.json')


if __name__ == '__main__':
    main()
