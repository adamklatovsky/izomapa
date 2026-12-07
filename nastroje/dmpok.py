# výškopis ČÚZK pro dmp_vysky.py a nastroje/tvary_strech.py (listy stahuje dmp_fetch.py):
# povrch DMP OK (rastr 0,5 m, build/dmpok/), terén DMR 5G (body země, build/dmr/), laser DMP 1G (build/dmp/, jen když je)
import json, os
import numpy as np, shapely
from PIL import Image
Image.MAX_IMAGE_PIXELS = None
POSUN_VYCHOZI = 0.55   # mapa bez silnic: medián posunu DMP OK nad DMR 5G na asfaltu (Doksy: 16 listů 0,26–0,72 m, medián 0,55)


def rastr(f):
    """(výšky float32 s NaN místo prázdných, x levého okraje, y horního okraje, velikost pixelu) z GeoTIFFu se světovým souborem .tfw"""
    with open(f[:-3] + 'tfw') as w: t = [float(x) for x in w]
    with Image.open(f) as im: R = np.array(im, dtype=np.float32)
    R[R < -1000] = np.nan   # prázdné místo je -9999
    return R, t[4] - t[0] / 2, t[5] - t[3] / 2, t[0]


def vzorky(r, x, y):
    """výšky rastru r v bodech x, y (NaN mimo list)"""
    R, X0, Y0, px = r
    c, w = np.floor((np.asarray(x) - X0) / px).astype(int), np.floor((Y0 - np.asarray(y)) / px).astype(int)
    ok = (c >= 0) & (c < R.shape[1]) & (w >= 0) & (w < R.shape[0]); z = np.full(len(c), np.nan, np.float32)
    z[ok] = R[w[ok], c[ok]]
    return z


def pixely(r, poly):
    """středy pixelů rastru uvnitř polygonu jako body N × 3 (jen část polygonu na tomto listu, bez prázdných)"""
    R, X0, Y0, px = r
    x0, y0, x1, y1 = poly.bounds
    c0, c1 = max(0, int((x0 - X0) / px)), min(R.shape[1], int((x1 - X0) / px) + 1)
    r0, r1 = max(0, int((Y0 - y1) / px)), min(R.shape[0], int((Y0 - y0) / px) + 1)
    if c0 >= c1 or r0 >= r1: return np.zeros((0, 3))
    cc, rr = np.meshgrid(np.arange(c0, c1), np.arange(r0, r1))
    xs, ys = X0 + (cc + .5) * px, Y0 - (rr + .5) * px
    m = shapely.contains_xy(poly, xs, ys); z = R[rr[m], cc[m]]; ok = np.isfinite(z)
    return np.column_stack([xs[m][ok], ys[m][ok], z[ok]])


def posun(r, zem, silnice):
    """o kolik leží povrch nad terénem na silnicích (asfalt bez trávy): medián DMP OK − DMR 5G v bodech terénu do 1 m od osy;
    None pod 30 body. DMP OK je soustavně výš (obrazová korelace), bez opravy by vyšly všechny budovy o ~0,5 m vyšší"""
    m = shapely.contains_xy(silnice, zem[:, 0], zem[:, 1])
    d = vzorky(r, zem[m, 0], zem[m, 1]) - zem[m, 2]; d = d[np.isfinite(d)]
    p = float(np.median(d)) if len(d) >= 30 else None
    return p if p is not None and -0.5 <= p <= 1.5 else None   # mimo meze (silnice pod korunami): jako nezměřený, dostane medián ostatních listů


class Koruny:
    """koruny stromů na ortofotu ČÚZK (maska_korun ze stromy_orto.py, stejné dlaždice 300 m po 0,2 m/px a stejná cache
    build/orto_stromy/, takže je pozdější stromy_orto.py nestahuje znovu). DMP OK nemá třídy bodů: nad malou stavbou pod
    stromem měří korunu"""
    def __init__(self):
        import geo
        from pyproj import Transformer
        self.geo = geo; self.T = Transformer.from_crs(5514, 4326, always_xy=True); self.cache = {}
        self.X0, Y0, X1, self.Y1 = geo.extent(geo.MARGIN + 20)   # mřížka dlaždic jako stromy_orto.py
        self.W, self.H = int((X1 - self.X0) / 0.2), int((self.Y1 - Y0) / 0.2)

    def maska(self, tx, ty):
        """(koruny, zelené pixely) dlaždice, None když se nestáhla"""
        if (tx, ty) not in self.cache:
            from nastroje import stromy_orto as so
            if len(self.cache) > 12: self.cache.pop(next(iter(self.cache)))
            a = so._soubor(self.geo, self.X0, self.Y1, self.W, self.H, tx, ty) if 0 <= tx < self.W and 0 <= ty < self.H else None
            if a is not None:
                f = a.astype(np.float32); r, g, b = f[..., 0], f[..., 1], f[..., 2]
                a = np.stack([so.maska_korun(a)[0], ((g - r) / (f.mean(2) + 10) > 0.02) & (g >= b - 4)])
            self.cache[(tx, ty)] = a
        return self.cache[(tx, ty)]

    def zelen(self, xy):
        """kryje zeleň body xy (EPSG:5514, pixely půdorysu)? Maska korun ve stínu borovic část korun mine a zelená barva chytí
        i trávu vedle, proto stačí jedno z nich (na 20 stavbách Doks ověřených okem: všech 12 pod stromy, 4 z 8 bez stromů
        navíc; u nich se pak vezme laser, nebo zůstane odhad). Bez ortofota True (radši laser nebo odhad než koruna)"""
        lon, lat = self.T.transform(xy[:, 0], xy[:, 1]); x, y = self.geo.to_local(np.asarray(lon), np.asarray(lat))
        c, r = ((np.asarray(x) - self.X0) / 0.2).astype(int), ((self.Y1 - np.asarray(y)) / 0.2).astype(int)
        out = np.zeros((2, len(c)), bool)
        for tx, ty in set(zip(c // 1500 * 1500, r // 1500 * 1500)):
            m = self.maska(tx, ty)
            if m is None: return True
            k = (c // 1500 * 1500 == tx) & (r // 1500 * 1500 == ty)
            out[:, k] = m[:, np.clip(r[k] - ty, 0, m.shape[1] - 1), np.clip(c[k] - tx, 0, m.shape[2] - 1)]
        return bool(out[0].mean() >= 0.1 or out[1].mean() >= 0.2)


def laz(f, trida=None):
    """body LAZ jako N × 3 (jen třída `trida`, když je dána)"""
    import laspy
    l = laspy.read(f); m = np.ones(len(l.x), bool) if trida is None else np.array(l.classification) == trida
    return np.column_stack([np.array(l.x)[m], np.array(l.y)[m], np.array(l.z)[m]])


def roky():
    """text s roky pořízení dat podle metadat ČÚZK (zapsal je dmp_fetch.py)"""
    if not os.path.exists('build/dmpok/roky.json'): return 'DMP OK a DMR 5G: rok neznámý (spusť dmp_fetch.py)'
    R = json.load(open('build/dmpok/roky.json'))
    t = lambda a: '–'.join(map(str, sorted(set([R[a][0], R[a][-1]])))) if R.get(a) else '?'
    return f"povrch DMP OK {t('dmpok')}, terén DMR 5G {t('dmr')}, laser DMP 1G {t('dmp')} (jen pomocný)"
