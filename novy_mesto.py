"""Založí nové město: najde hranici obce, rozdělí ji na čtverce 2,3 km a zapíše mesto.json.

python novy_mesto.py "Chrastava"                 # hranice obce z OpenStreetMap (Nominatim)
python novy_mesto.py "Chrastava" --max 4         # jen 4 čtverce nejblíž středu (rychlý první pokus)
python novy_mesto.py "Praha 6" --dotaz "Praha 6, Česko"
python novy_mesto.py "Hradec Králové" --bbox 50.175,15.785,50.245,15.885 --stred 50.20539,15.83009 [--max 1]
                                                 # obdélník místo hranice obce, (0, 0) se středem --stred
python novy_mesto.py "Chrastava" --detailni      # detailní rozlišení 0,1 m/px (jinak základní 0,2 m/px), viz README
python novy_mesto.py "Chrastava" --jazyk sr-Latn # jazyk rozhraní a výchozích textů (cs / sr-Latn / en / de, výchozí cs)

Vypíše počet čtverců a odhad velikosti webu pro základní i detailní rozlišení. Rozlišení jde změnit i později
v mesto.json ("rozliseni": "zakladni" / "detailni"), pak je potřeba přerenderovat celou mapu (./postav.sh render).

Čtverec patří do mapy, když v něm leží aspoň 5 % jeho plochy z území obce. Mřížka se posune tak,
aby čtverců bylo co nejméně. Nulová výška terénu a spodek řezu se změří z výškového modelu Terrarium.
Texty v mesto.json (titulek, popis) si potom uprav ručně, hlavně rod: Izometrický / Izometrická / Izometrické.
"""
import io, json, math, re, sys, urllib.parse, urllib.request
import numpy as np, shapely
from PIL import Image
from i18n import city_texts, language

args = sys.argv[1:]
if not args or args[0].startswith('-'): sys.exit(__doc__)
NAZEV = args[0]
import os
if os.path.exists('mesto.json') and '--prepsat' not in args: sys.exit('mesto.json už existuje (ruční texty a MHD by se ztratily). Pro přepsání přidej --prepsat; starý soubor se uloží jako mesto.json.bak.')
opt = lambda k, d=None: args[args.index(k) + 1] if k in args else d
if '--jazyk' in args and args.index('--jazyk') == len(args) - 1:
    sys.exit('--jazyk vyžaduje hodnotu cs, sr-Latn, en nebo de.')
JAZYK = language({'jazyk': opt('--jazyk', 'cs')})
DOTAZ = opt('--dotaz', f'{NAZEV}, Česko')
MAX = int(opt('--max', 0))
HALF = 1150.0
UA = {'User-Agent': 'izomapa-novy-mesto/1.0'}   # za uživatele, ne za autora šablony (CLAUDE.md, Pravidla)


def get(url):
    return urllib.request.urlopen(urllib.request.Request(url, headers=UA), timeout=60).read()


S = 2 * HALF
BBOX = opt('--bbox')            # lat0,lon0,lat1,lon1: mapa z obdélníku místo hranice obce
if BBOX:
    # Střed čtverce (0, 0) je --stred lat,lon (výchozí: střed obdélníku). Mřížka se nehledá, do mapy patří každý čtverec,
    # který obdélník protíná. Hodí se, když má pilotní výřez ležet v (0, 0) a celé město později na stejné mřížce.
    la0_, lo0_, la1_, lo1_ = map(float, BBOX.split(','))
    st_ = opt('--stred')
    sla, slo = map(float, st_.split(',')) if st_ else ((la0_ + la1_) / 2, (lo0_ + lo1_) / 2)
    c = shapely.Point(slo, sla)
    KX, KY = math.cos(math.radians(c.y)) * 111320.0, 110574.0
    bx0, by0, bx1, by1 = (lo0_ - c.x) * KX, (la0_ - c.y) * KY, (lo1_ - c.x) * KX, (la1_ - c.y) * KY
    cells = [(i, j) for i in range(math.floor((bx0 + HALF) / S), math.floor((bx1 + HALF) / S) + 1)
             for j in range(math.floor((by0 + HALF) / S), math.floor((by1 + HALF) / S) + 1)]
    if not (la0_ <= sla <= la1_ and lo0_ <= slo <= lo1_): sys.exit('--stred musí ležet uvnitř --bbox')
    cx = cy = 0.0
    if MAX: cells = sorted(cells, key=lambda ij: (ij[0] ** 2 + ij[1] ** 2, ij))[:MAX]
    lon0, lat0 = c.x, c.y
    print(f'obdélník {bx1 - bx0:.0f} × {by1 - by0:.0f} m, čtverců', len(cells), cells)
else:
    # 1) hranice obce
    q = urllib.parse.urlencode({'q': DOTAZ, 'format': 'json', 'polygon_geojson': 1, 'limit': 8, 'countrycodes': 'cz'})
    res = json.loads(get('https://nominatim.openstreetmap.org/search?' + q))
    res = [r for r in res if r.get('geojson', {}).get('type') in ('Polygon', 'MultiPolygon')]
    if not res: sys.exit(f'Hranici „{DOTAZ}“ jsem nenašel. Zkus --dotaz s přesnějším názvem obce.')
    res.sort(key=lambda r: (r.get('class') != 'boundary', -float(r.get('importance') or 0)))
    hit = res[0]
    area_ll = shapely.geometry.shape(hit['geojson'])
    print('obec:', hit['display_name'])

    # 2) lokální metry kolem těžiště
    c = area_ll.centroid
    KX, KY = math.cos(math.radians(c.y)) * 111320.0, 110574.0
    loc = shapely.transform(area_ll, lambda p: np.column_stack(((p[:, 0] - c.x) * KX, (p[:, 1] - c.y) * KY)))
    print(f'rozloha {loc.area / 1e6:.1f} km²')


    def grid(ox, oy):
        """čtverce (i, j) s posunem mřížky (ox, oy), které pokrývají obec aspoň z 5 % své plochy"""
        x0, y0, x1, y1 = loc.bounds; S = 2 * HALF; out = []
        for i in range(math.floor((x0 - ox + HALF) / S), math.floor((x1 - ox + HALF) / S) + 1):
            for j in range(math.floor((y0 - oy + HALF) / S), math.floor((y1 - oy + HALF) / S) + 1):
                sq = shapely.box(ox + i * S - HALF, oy + j * S - HALF, ox + i * S + HALF, oy + j * S + HALF)
                if loc.intersection(sq).area >= 0.05 * S * S: out.append((i, j))
        return out


    best = None
    for ox in np.linspace(-HALF, HALF, 9)[:-1]:
        for oy in np.linspace(-HALF, HALF, 9)[:-1]:
            g = grid(ox, oy)
            if g and (best is None or len(g) < len(best[2])): best = (ox, oy, g)
    ox, oy, cells = best
    # čtverec (0, 0) = ten se středem obce (bod obce z OpenStreetMap, obvykle náměstí), jinak ten s největším územím
    cover = lambda ij: loc.intersection(shapely.box(ox + ij[0] * S - HALF, oy + ij[1] * S - HALF, ox + ij[0] * S + HALF, oy + ij[1] * S + HALF)).area
    px_, py_ = (float(hit['lon']) - c.x) * KX, (float(hit['lat']) - c.y) * KY
    home = (math.floor((px_ - ox + HALF) / S), math.floor((py_ - oy + HALF) / S))
    i0, j0 = home if home in cells else max(cells, key=cover)
    cells = [(i - i0, j - j0) for i, j in cells]
    cx, cy = ox + i0 * S, oy + j0 * S
    if MAX: cells = sorted(cells, key=lambda ij: (ij[0] ** 2 + ij[1] ** 2, ij))[:MAX]
    lon0, lat0 = c.x + cx / KX, c.y + cy / KY
    print('čtverců', len(cells), cells)
# odhad velikosti webu (site/) podle vyzkoušených map: čtverec v 0,2 m/px má se všemi obdobími a nocí 80 MB (venkov)
# až 230 MB (hustá zástavba) a ~450 souborů; detailní 0,1 m/px je ~2,7× větší a má ~3× víc souborů
n = len(cells); gb = lambda mb: f'{mb / 1000:.1f} GB'.replace('.', ',') if mb >= 1000 else f'{mb:.0f} MB'
print(f'odhad webu: základní rozlišení {gb(80 * n)}–{gb(150 * n)}, ~{450 * n} souborů; '
      f'detailní {gb(80 * n * 2.7)}–{gb(150 * n * 2.7)}, ~{1400 * n} souborů')

# 3) výšky terénu (Terrarium z12) v obdélníku mapy
I = [a for a, _ in cells]; J = [b for _, b in cells]
x0, x1 = cx + min(I) * S - HALF, cx + max(I) * S + HALF
y0, y1 = cy + min(J) * S - HALF, cy + max(J) * S + HALF
lo0, lo1, la0, la1 = c.x + x0 / KX, c.x + x1 / KX, c.y + y0 / KY, c.y + y1 / KY


def tile(lon, lat, z):
    n = 2 ** z
    return int((lon + 180) / 360 * n), int((1 - math.asinh(math.tan(math.radians(lat))) / math.pi) / 2 * n)


z = 12; hs = []
tx0, ty0 = tile(lo0, la1, z); tx1, ty1 = tile(lo1, la0, z)
for tx in range(tx0, tx1 + 1):
    for ty in range(ty0, ty1 + 1):
        a = np.asarray(Image.open(io.BytesIO(get(f'https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{tx}/{ty}.png'))).convert('RGB')).astype(float)
        n = 2 ** z; u = (tx + (np.arange(256) + 0.5) / 256) / n; v = (ty + (np.arange(256) + 0.5) / 256) / n
        lon = u * 360 - 180; lat = np.degrees(np.arctan(np.sinh(math.pi * (1 - 2 * v))))
        m = ((lat >= la0) & (lat <= la1))[:, None] & ((lon >= lo0) & (lon <= lo1))[None, :]     # jen obdélník mapy
        hs.append((a[..., 0] * 256 + a[..., 1] + a[..., 2] / 256 - 32768)[m])
h = np.concatenate(hs)
href = float(np.percentile(h, 25)); dno = math.floor(float(h.min()) - href - 30)
print(f'terén {h.min():.0f}–{h.max():.0f} m n. m., nula {href:.0f} m, spodek řezu {dno} m')

def rod(nazev):
    """koncovka „Izometrick…“ podle podstatného jména v názvu obce (odhad, výpis níž připomene kontrolu):
    přídavná jména a čísla se přeskočí (Nové Město, Mladá Boleslav, Horní Police, Praha 6); -a ženský rod,
    -o/-e/-ě/-í/-y/-i střední rod nebo množné číslo (Brno, Pardubice, Ústí, Žleby), jinak mužský (Liberec)"""
    slova = [w for w in re.split(r'[\s-]+', nazev) if w and not w[0].isdigit()]
    jm = next((w for w in slova if not w.lower().endswith(('ý', 'á', 'é', 'ní'))), slova[0] if slova else nazev).lower()
    if jm.endswith('a') or jm.endswith(('ves', 'eň', 'ouc', 'slav', 'íč', 'řim', 'yšl')): return 'á'   # Plzeň, Olomouc, Nová Ves
    if jm[-1:] in 'oeěíyi': return 'é'
    return 'ý'


mesto = {
    **city_texts(NAZEV, JAZYK, rod(NAZEV)),
    'url': '',
    'stred': [round(lon0, 6), round(lat0, 6)],
    'polovina': HALF,
    'ctverce': [list(ij) for ij in sorted(cells, key=lambda ij: (-ij[1], ij[0]))],
    'rozliseni': 'detailni' if '--detailni' in args else 'zakladni',
    'href': round(href, 1),
    'dno': dno,
    'mhd': {'gtfs': None, 'zdroj': None, 'zdroj_url': None},
    'vanocni_strom': None,
}
txt = json.dumps(mesto, ensure_ascii=False, indent=1)
txt = re.sub(r'\[\s*(-?[\d.]+),\s*(-?[\d.]+)\s*\]', r'[\1, \2]', txt)          # dvojice čísel na jeden řádek
import os, shutil
if os.path.exists('mesto.json'):
    if '--prepsat' not in sys.argv: sys.exit('mesto.json už existuje (ruční texty a MHD by se ztratily). Pro přepsání přidej --prepsat; starý soubor se uloží jako mesto.json.bak.')
    shutil.copy('mesto.json', 'mesto.json.bak')
    print('Data předchozí mapy: data_all/ stáhne fetch_data.py --vse znovu sám, když nepokrývá novou mapu. Kroky, které postav.sh '
          'přeskakuje podle hotového souboru, se ale pro nové čtverce nespustí: smaž assets/dmp_vysky.json, build/les_maska.png, '
          'assets/zabaged.json, assets/hriste.json a výstupy dalších nástrojů v assets/ (strechy_orto.json, hrebeny.json, ruian_budovy.json…). '
          'Jiné město: smaž i data/ a data_*/ (jinak se do terénu a laserových výšek přimíchá předchozí město); '
          'ruční úpravy v assets/ a mista.json patří k předchozímu městu.')
open('mesto.json', 'w', encoding='utf-8').write(txt + '\n')
print('zapsáno mesto.json – zkontroluj texty (rod, název) a případně doplň MHD')
