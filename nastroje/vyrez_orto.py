# výřez renderu a ortofota ČÚZK kolem bodu (pro kontrolu budov): .venv/bin/python nastroje/vyrez_orto.py lat lon r_m výstup [season] [složka dlaždic]
# -> výstup_render.png (dlaždice čtverce z build/) a výstup_orto.jpg (ortofoto 2r × 2r m, sever nahoře)
import sys, json, os, urllib.request, io
sys.path.insert(0, '.')
import geo
from PIL import Image
from pyproj import Transformer
lat, lon, r, out = float(sys.argv[1]), float(sys.argv[2]), float(sys.argv[3]), sys.argv[4]
season = sys.argv[5] if len(sys.argv) > 5 else 'summer'
tiles = sys.argv[6] if len(sys.argv) > 6 else None
x, y = (float(v) for v in geo.to_local(lon, lat))
i, j = round(x / 2300), round(y / 2300)
d = 'build' if (i, j) == (0, 0) else f'build/c{i}_{j}'
info = json.load(open(f'{d}/tiles_{season}/info.json')); im = geo.Image2D(info); T = info['tile']
sc = json.load(open(f'{d}/scene.json')); NE = sc['n'] + 2 * sc['ms']; RE = sc['half'] + sc['ms'] * sc['step']
gi = int(round((RE - (y - sc['center'][1])) / sc['step'])); gj = int(round((x - sc['center'][0] + RE) / sc['step']))
hz = sc['hext'][gi * NE + gj] if 0 <= gi < NE and 0 <= gj < NE else 0
cx, cy, _ = im.px(x, y, hz); h = r / info['mpp']
x0, y0, x1, y1 = int(cx - h * 1.4), int(cy - h), int(cx + h * 1.4), int(cy + h)
can = Image.new('RGBA', (x1 - x0, y1 - y0), (0, 0, 0, 255))
for c in range(x0 // T, x1 // T + 1):
    for rr in range(y0 // T, y1 // T + 1):
        p = f'{tiles or d + "/tiles_" + season}/{c}_{rr}.png'
        if os.path.exists(p): can.paste(Image.open(p).convert('RGBA'), (c * T - x0, rr * T - y0))
can.convert('RGB').save(out + '_render.png')
t = Transformer.from_crs(4326, 5514, always_xy=True); X, Y = t.transform(lon, lat)
u = ('https://ags.cuzk.gov.cz/arcgis1/services/ORTOFOTO/MapServer/WMSServer?SERVICE=WMS&VERSION=1.3.0&REQUEST=GetMap&LAYERS=0&STYLES=&CRS=EPSG:5514'
     f'&BBOX={X-r},{Y-r},{X+r},{Y+r}&WIDTH=800&HEIGHT=800&FORMAT=image/jpeg')
Image.open(io.BytesIO(urllib.request.urlopen(urllib.request.Request(u, headers={'User-Agent': 'izomapa-vyrez/1.0'})).read())).save(out + '_orto.jpg')
print(d, (i, j))
