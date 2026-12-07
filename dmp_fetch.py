# stáhne listy výškopisu ČÚZK (CC BY 4.0) pokrývající budovy mapy:
#   build/dmpok/<list>.tif  DMP OK, povrch z obrazové korelace leteckých snímků (aktualizace po 2 letech), rastr 0,5 m: výšky a tvary střech
#   build/dmr/<list>.laz    DMR 5G, terén (body země): výška budovy = povrch minus terén
#   build/dmp/<list>.laz    DMP 1G, laser 2009–2013 (třídy bodů): jen pomocný (stavby pod stromy, les, stromy, směr hřebene);
#                           ČÚZK ho má přestat vydávat, proto když se nestáhne, stavba pokračuje bez něj
# python dmp_fetch.py   (seznam listů z ATOM feedu ČÚZK se stáhne do build/dmpok/atom.xml, ~24 MB; DMP OK má ~60 MB na list)
import json, sys, re, glob, os, shutil, subprocess
import pyarrow.parquet as pq, shapely
UA = 'izomapa-dmp/1.0'
ZDROJE = [('dmpok', 'DMPOK-TIFF', 'DMP OK', True), ('dmr', 'DMR5G', 'DMR 5G', True), ('dmp', 'DMP1G', 'DMP 1G', False)]
# metadata ČÚZK (Metadata/MapServer): vrstva a pole s rokem pořízení dat v daném místě
ROK = {'dmpok': (19, 'rok'), 'dmr': (20, 'rok'), 'dmp': (21, 'ROK_AKTUALIZACE')}


def rok(zdroj, lon, lat):
    """rok pořízení dat zdroje v bodě podle metadat ČÚZK, None když služba neodpoví"""
    vrstva, pole = ROK[zdroj]
    url = (f'https://ags.cuzk.gov.cz/arcgis/rest/services/Metadata/MapServer/{vrstva}/query?geometryType=esriGeometryPoint'
           f'&geometry={lon},{lat}&inSR=4326&outFields={pole}&returnGeometry=false&f=json')
    try: return int(json.loads(subprocess.run(['curl', '-sf', '-m', '60', '-A', UA, url], capture_output=True, text=True).stdout)['features'][0]['attributes'][pole])
    except Exception: return None


def stahni(adresar, sada, n):
    """list do build/<adresar>/; rozbalí vedle a soubory přesune až celé: přerušené rozbalení by jinak nechalo useknutý list,
    který se příště přeskočí. True = hotovo"""
    zp = f'build/{adresar}/{n}.zip'
    if subprocess.run(['curl', '-sfL', '-m', '600', '-A', UA, '-o', zp + '.part', f'https://openzu.cuzk.gov.cz/opendata/{sada}/epsg-5514/{n}.zip']).returncode:
        if os.path.exists(zp + '.part'): os.remove(zp + '.part')
        return False
    os.replace(zp + '.part', zp)
    r = f'build/{adresar}/rozbaleno'
    shutil.rmtree(r, ignore_errors=True)   # zbytek dřívějšího přerušeného rozbalení
    if subprocess.run(['unzip', '-oq', zp, '-d', r]).returncode:   # rozbitý zip (třeba HTML místo dat): nestáhlo se, povinná sada skončí níž
        os.remove(zp); shutil.rmtree(r, ignore_errors=True)
        return False
    # .tif až poslední: podle něj se list pozná jako hotový, .tfw k němu musí být už na místě
    for f in sorted(glob.glob(r + '/*'), key=lambda f: f.endswith('.tif')): os.replace(f, f'build/{adresar}/' + os.path.basename(f))
    os.remove(zp)
    return True


if __name__ == '__main__':
    for a, *_ in ZDROJE: os.makedirs(f'build/{a}', exist_ok=True)
    A = 'build/dmpok/atom.xml'
    # stahuje se přes .part: useknutý seznam by se příště bral jako hotový a část budov by tiše zůstala bez výšek
    if not os.path.exists(A):
        subprocess.run(['curl', '-sfL', '-m', '300', '-A', UA, '-o', A + '.part', 'https://atom.cuzk.gov.cz/DMPOK-SJTSK-TIFF/DMPOK-SJTSK-TIFF.xml'], check=True)
        os.replace(A + '.part', A)
    s = open(A, encoding='utf8').read()
    if '</feed>' not in s[-100:]: os.remove(A); sys.exit(f'{A} byl useknutý (smazán), spusť dmp_fetch.py znovu')
    sheets = []
    for e in s.split('<entry>')[1:]:   # listy SM5 jsou u všech tří sad stejné
        p = re.search(r'<georss:polygon>(.*?)<', e); k = re.search(r'_([A-Z]+\d+)\.xml', e)
        if p and k:
            v = list(map(float, p.group(1).split())); sheets.append((k.group(1), min(v[1::2]), min(v[0::2]), max(v[1::2]), max(v[0::2])))
    b = {}
    for f in glob.glob('data*/building.parquet'):
        t = pq.read_table(f, columns=['id', 'bbox']).to_pylist()
        for r in t: b[r['id']] = r['bbox']
    xs = shapely.box([r['xmin'] for r in b.values()], [r['ymin'] for r in b.values()], [r['xmax'] for r in b.values()], [r['ymax'] for r in b.values()])
    tree = shapely.STRtree(xs); use = [(n, q) for n, *q in sheets if len(tree.query(shapely.box(*q)))]
    print(len(b), 'budov', len(use), 'listů')
    chybi = []
    for n, _ in use:
        for a, sada, nazev, nutny in ZDROJE:
            if os.path.exists(f'build/{a}/{n}.' + ('tif' if a == 'dmpok' else 'laz')) or stahni(a, sada, n): continue
            if nutny: sys.exit(f'CHYBA: list {n} sady {nazev} se nestáhl, spusť dmp_fetch.py znovu')
            chybi.append(n)
    if chybi: print(f'DMP 1G: {len(chybi)} listů se nestáhlo ({" ".join(chybi)}); výšky a tvary střech budou jen z DMP OK, bez kontroly staveb pod stromy laserem')
    # rok pořízení podle metadat ČÚZK ve středu každého listu
    roky = {}
    for a, *_ in ZDROJE:   # po prvním neúspěchu se služby dál neptá (zaseklá služba × 60 listů by trvala hodiny)
        roky[a] = set()
        for _, q in use:
            if (r := rok(a, (q[0] + q[2]) / 2, (q[1] + q[3]) / 2)) is None: break
            roky[a].add(r)
        roky[a] = sorted(roky[a])
    json.dump(roky, open('build/dmpok/roky.json', 'w'))
    for a, _, nazev, _ in ZDROJE: print(f'{nazev}: data z let {"–".join(map(str, roky[a][::max(1, len(roky[a]) - 1)])) or "? (metadata ČÚZK neodpověděla)"}')
    print('hotovo', len(glob.glob('build/dmpok/*.tif')), 'listů DMP OK', len(glob.glob('build/dmr/*.laz')), 'DMR 5G', len(glob.glob('build/dmp/*.laz')), 'DMP 1G')
