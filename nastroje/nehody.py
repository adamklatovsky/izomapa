# dopravní nehody z ročních archivů Policie ČR -> assets/doplnky/nehody.json pro doplněk nehody
# Archiv stáhne uživatel ze stránky https://policie.gov.cz/statistiky-dopravni-nehodovosti-za-rok-2026 (odkaz „data“ pod tabulkou,
# RAR; starší roky mají vlastní stránku …-za-rok-2025 atd.). Nástroj nic nestahuje, archiv nebo rozbalenou složku dostane v argumentu:
#   python nastroje/nehody.py ~/Downloads/data2026.rar [data2025.rar …]   (pak overlay.py)
# Soubory .xls v archivu jsou HTML tabulky v cp1250: IntGPS.xls (p1 id, d/e souřadnice S-JTSK EPSG:5514), Inehody.xls (p2a datum,
# p2b čas HHMM, 25xx = neznámá hodina, p6 druh, p13a/b/c usmrcení/těžce/lehce zranění, p14*100 škoda v Kč).
# Stažená data jsou nedůvěryhodná: z archivu se vybalí jen tyto dva soubory (bez cest) a čtou se jen regexem.
import json, math, os, re, shutil, subprocess, sys, tempfile
from pathlib import Path
sys.path.insert(0, '.')

SOUBORY = ('IntGPS.xls', 'Inehody.xls')
MESICE = ['leden', 'únor', 'březen', 'duben', 'květen', 'červen', 'červenec', 'srpen', 'září', 'říjen', 'listopad', 'prosinec']


def radky(text):
    """HTML tabulka (<TH> hlavička, <TR><TD>…) -> slovníky podle hlavičky"""
    casti = re.split(r'<TR>', text, flags=re.I)
    hl = [h.strip() for h in re.findall(r'<TH>(.*?)</TH>', ''.join(casti[:2]), re.I | re.S)]
    for tr in casti[2:]:
        r = [re.sub(r'\s+', ' ', c).strip() for c in re.findall(r'<TD>(.*?)</TD>', tr, re.I | re.S)]
        if r: yield dict(zip(hl, r))


def cislo(s, typ=float):
    try: v = typ(s.replace(',', '.'))
    except (ValueError, AttributeError): return None
    return v if math.isfinite(v) else None


def nehody(gps, neh, bbox, to_ll):
    """gps, neh: řádky IntGPS a Inehody; bbox (lon0, lon1, lat0, lat1); to_ll(e, d) -> (lon, lat) z S-JTSK.
    -> ([[lat, lon, 'YYYY-MM-DD', hodina|None, druh, zraneni, usmrceni, skoda_kc]], všechna data 'YYYY-MM-DD' archivu)"""
    lon0, lon1, lat0, lat1 = bbox
    poloha = {}
    for r in gps:
        d, e = cislo(r.get('d')), cislo(r.get('e'))
        if d is None or e is None or not d or not e: continue
        lon, lat = to_ll(e, d)
        if lon0 <= lon <= lon1 and lat0 <= lat <= lat1: poloha[r.get('p1')] = (round(lat, 6), round(lon, 6))
    out, data = [], []
    for r in neh:
        m = re.fullmatch(r'(\d\d)\.(\d\d)\.(\d{4})', r.get('p2a', ''))
        if not m: continue
        den = f'{m[3]}-{m[2]}-{m[1]}'; data.append(den)
        if r.get('p1') not in poloha: continue
        cas = r.get('p2b', ''); h = int(cas[:2]) if re.fullmatch(r'\d{4}', cas) and int(cas[:2]) < 24 else None
        z = sum(cislo(r.get(k), int) or 0 for k in ('p13b', 'p13c'))
        out.append([*poloha[r['p1']], den, h, cislo(r.get('p6'), int), z, cislo(r.get('p13a'), int) or 0, round(cislo(r.get('p14*100')) or 0)])
    out.sort(key=lambda q: (q[2], q[3] if q[3] is not None else 99, q[0], q[1]))
    return out, data


def obdobi(data):
    """'2026-01-01' … '2026-10-31' -> 'leden–říjen 2026', přes víc let 'březen 2024 – říjen 2026'"""
    if not data: return ''
    a, b = min(data), max(data)
    ma, mb = MESICE[int(a[5:7]) - 1], MESICE[int(b[5:7]) - 1]
    if a[:4] == b[:4]: return f'{ma} {a[:4]}' if ma == mb else f'{ma}–{mb} {a[:4]}'
    return f'{ma} {a[:4]} – {mb} {b[:4]}'


def vybal(arch, kam):
    """jen IntGPS.xls a Inehody.xls bez cest (unrar e / bsdtar); složka se čte rovnou"""
    if arch.is_dir(): return arch
    try: subprocess.run(['unrar', 'e', '-y', '-inul', '-n' + SOUBORY[0], '-n' + SOUBORY[1], str(arch), str(kam) + os.sep], check=True)
    except (OSError, subprocess.CalledProcessError):
        if not shutil.which('bsdtar'): sys.exit('nehody: archiv RAR neumím rozbalit (chybí unrar i bsdtar) – rozbal ho sám (7-Zip) a předej složku')
        subprocess.run(['bsdtar', '-x', '-f', str(arch), '-C', str(kam), '--include', '*IntGPS.xls', '--include', '*Inehody.xls', '-s', ',.*/,,'], check=True)
    return kam


def najdi(slozka, jmeno):
    f = next((p for p in Path(slozka).rglob('*') if p.name.lower() == jmeno.lower() and p.is_file()), None)
    if f is None: sys.exit(f'nehody: v {slozka} chybí {jmeno}')
    return f.read_text(encoding='cp1250', errors='replace')


if __name__ == '__main__':
    if len(sys.argv) < 2: sys.exit('použití: python nastroje/nehody.py data2026.rar [data2025.rar …]')
    import geo
    from pyproj import Transformer
    T = Transformer.from_crs(5514, 4326, always_xy=True)
    bbox = geo.bbox_lonlat()
    vse, data = [], []
    for a in sys.argv[1:]:
        with tempfile.TemporaryDirectory() as tmp:
            d = vybal(Path(a), Path(tmp))
            n, dd = nehody(radky(najdi(d, SOUBORY[0])), radky(najdi(d, SOUBORY[1])), bbox, T.transform)
        print(f'{a}: {len(dd)} nehod v archivu, {len(n)} v mapě ({obdobi(dd)})')
        vse += n; data += dd
    vse.sort(key=lambda q: (q[2], q[3] if q[3] is not None else 99, q[0], q[1]))
    f = 'assets/doplnky/nehody.json'
    try:                                                   # ruční volby (enabled, najednou, sance) v souboru zůstanou
        old = json.load(open(f, encoding='utf-8'))
    except (OSError, ValueError):
        old = {}
    os.makedirs('assets/doplnky', exist_ok=True)
    res = {'zdroj': 'Policie ČR, statistiky dopravní nehodovosti', 'obdobi': obdobi(data), 'nehody': vse,
           'url': f'https://policie.gov.cz/statistiky-dopravni-nehodovosti-za-rok-{max(data)[:4]}' if data else ''}
    json.dump({**old, **res}, open(f, 'w', encoding='utf-8'), ensure_ascii=False, indent=1)
    print(f'{f}: {len(vse)} nehod, {res["obdobi"]}')
