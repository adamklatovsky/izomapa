# stažení dlaždice ortofota ČÚZK (WMS) do cache: nastroje/les.py a nastroje/strechy.py
import os, subprocess
from PIL import Image


def platny(f):
    """True, když je f celý čitelný obrázek (ne chybová stránka WMS, ne useknutý soubor)"""
    try:
        with Image.open(f) as im: im.load()
        return True
    except Exception:
        return False


def ortofoto(f, url):
    """dlaždice z cache, jinak ji stáhne; True jen s platným obrázkem – chybová odpověď ani poškozený soubor v cache nezůstanou"""
    if platny(f): return True
    tmp = f + '.part'
    ok = subprocess.run(['curl', '-s', '-f', '-m', '120', '-o', tmp, url]).returncode == 0 and platny(tmp)
    if ok: os.replace(tmp, f)
    else:
        for p in (f, tmp):
            if os.path.exists(p): os.remove(p)
    return ok


def snimkovani(lon, lat, ua='izomapa-orto/1.0'):
    """kdy ČÚZK místo snímkoval, z metadat listu SM5: [(rok, měsíc)] od nejstaršího, poslední je aktuální ortofoto (starší jsou
    v archivu); [] když služba neodpoví nebo datum neuvádí"""
    import json, re
    url = ('https://ags.cuzk.gov.cz/arcgis/rest/services/Metadata/MapServer/13/query?geometryType=esriGeometryPoint'
           f'&geometry={lon},{lat}&inSR=4326&outFields=datum_aktualizace&returnGeometry=false&f=json')
    try:
        d = json.loads(subprocess.run(['curl', '-s', '-f', '-m', '60', '-A', ua, url], capture_output=True, text=True).stdout)
        txt = d['features'][0]['attributes']['datum_aktualizace']
    except Exception:
        return []
    return [(int(r), int(m)) for r, m in re.findall(r'(\d{4}): \d{1,2}\. (\d{2})\. \d{4}', txt)]
