# větrné elektrárny z OpenStreetMap (Overpass, ODbL, bez registrace) -> assets/doplnky/vrtule.json pro doplněk vrtule
# OSM power=generator + generator:source=wind (body i plochy; bez střešních a svislých mikro-turbín)
# spouštět z kořene repa: python nastroje/vrtule.py   (pak overlay.py)
import json, math, os, sys; sys.path.insert(0, '.')
from nastroje.overpass import overpass

SHODA_M = 20          # stejná elektrárna bývá v OSM jako bod i jako plocha základů
VYCHOZI_H = 65.0      # výška osy rotoru (m), když v OSM chybí
MIN_H = 15.0          # menší (zahradní / stožárové) mikro-větrníky vynechat
MIN_DIAM = 8.0


def _cislo(val):
    if val is None or isinstance(val, bool):
        return None
    s = str(val).lower().replace('m', '').replace(',', '.').strip()
    try:
        v = float(s)
        return v if math.isfinite(v) and v > 0 else None
    except ValueError:
        return None


def _vzd_m(a_lat, a_lon, b_lat, b_lon):
    k = math.cos(math.radians((a_lat + b_lat) / 2))
    return math.hypot((a_lat - b_lat) * 111320, (a_lon - b_lon) * 111320 * k)


def vrtule(elements):
    """prvky Overpassu (out tags center) -> [{'lat', 'lon', 'h', 'r', 'osm', ...}, ...]"""
    raw = []
    for e in elements:
        tg = e.get('tags', {})
        if tg.get('power') != 'generator' or tg.get('generator:source') != 'wind':
            continue
        if tg.get('location', '').lower() in ('roof', 'rooftop', 'indoor'):
            continue
        if tg.get('generator:type', '').lower() in ('vertical_axis', 'savonius', 'darrieus'):
            continue
        b = e.get('bounds')
        c = {'lat': (b['minlat'] + b['maxlat']) / 2, 'lon': (b['minlon'] + b['maxlon']) / 2} if b else e.get('center') or e
        if 'lat' not in c or 'lon' not in c:
            continue
        diam = _cislo(tg.get('rotor:diameter'))
        if diam is not None and diam < MIN_DIAM:
            continue
        r = round(max(4.0, min(85.0, diam / 2)), 1) if diam else None
        h_hub = _cislo(tg.get('height:hub'))
        h_tot = _cislo(tg.get('height'))
        if h_hub:
            h = round(h_hub, 1)
        elif h_tot and r and h_tot - r >= MIN_H:
            h = round(h_tot - r, 1)                # OSM height u větrníků bývá celková výška po špičku listu
        elif h_tot:
            h = round(h_tot * 0.72, 1) if h_tot > 30.0 else round(h_tot, 1)
        else:
            h = None
        if h is not None and h < MIN_H:
            continue
        vykon = str(tg.get('generator:output:electricity') or '').strip()
        if vykon.lower() in ('', 'yes', 'no'):
            vykon = ''
        item = {
            'lat': round(float(c['lat']), 6),
            'lon': round(float(c['lon']), 6),
            'h': h,
            'r': r,
            'osm': f"{e['type']}/{e['id']}",
            '_plocha': e.get('type') != 'node',
        }
        if tg.get('name'):
            item['nazev'] = str(tg['name']).strip()
        if vykon:
            item['vykon'] = vykon
        raw.append(item)

    # přednost má prvek s víc údaji (výška, průměr rotoru, název) a plocha před bodem
    raw.sort(key=lambda q: (q['h'] is None, q['r'] is None, not q.get('nazev'), not q['_plocha'], q['osm']))
    out = []
    for q in raw:
        for p in out:
            if q['_plocha'] != p['_plocha'] and not p.get('_sparovano') and _vzd_m(q['lat'], q['lon'], p['lat'], p['lon']) < SHODA_M:
                p['h'] = p['h'] or q['h']
                p['r'] = p['r'] or q['r']
                if not p.get('nazev') and q.get('nazev'):
                    p['nazev'] = q['nazev']
                if not p.get('vykon') and q.get('vykon'):
                    p['vykon'] = q['vykon']
                p['_sparovano'] = True
                break
        else:
            out.append(q)

    for p in out:
        p.pop('_plocha', None)
        p.pop('_sparovano', None)
        p['h'] = p['h'] or VYCHOZI_H
        r_max = round(p['h'] * 0.65, 1)            # lopatky nikdy nesmí zasahovat pod terén
        r_def = round(max(4.0, min(65.0, p['h'] * 0.38)), 1)
        p['r'] = min(p['r'] or r_def, r_max)
    out.sort(key=lambda q: q['osm'])
    return out


def slouceni(stare, nove):
    """Při opakovaném spuštění zachová ruční popisky, rozměry a volby u spárovaných i ručně přidaných elektráren."""
    vysl = []
    pouzite = set()
    for n in nove:
        m = next((i for i, s in enumerate(stare) if i not in pouzite and (
            (s.get('osm') and s.get('osm') == n.get('osm'))
            or _vzd_m(s['lat'], s['lon'], n['lat'], n['lon']) < 25.0
        )), None)
        if m is not None:
            pouzite.add(m)
            s = stare[m]
            pol = {**n}
            for k in ('nazev', 'popis', 'tubus', 'vykon', 'h', 'r'):
                if k in s and s[k] not in (None, ''):
                    pol[k] = s[k]
            vysl.append(pol)
        else:
            vysl.append(dict(n))
    for i, s in enumerate(stare):
        if i not in pouzite and not s.get('osm'):    # ručně přidaná elektrárna bez OSM ID zůstane
            vysl.append(dict(s))
    return vysl


if __name__ == '__main__':
    import geo
    x0, y0, x1, y1 = geo.extent(geo.MARGIN + 20)
    lo0, la0 = geo.to_lonlat(x0, y0); lo1, la1 = geo.to_lonlat(x1, y1); b = f'{la0},{lo0},{la1},{lo1}'
    d = overpass(f'[out:json][timeout:60];nwr["power"="generator"]["generator:source"="wind"]({b});out tags center;')
    nove = [p for p in vrtule(d['elements']) if geo.chunk_of(*geo.to_local(p['lon'], p['lat'])) in geo.CHUNKS]
    f = 'assets/doplnky/vrtule.json'
    try:
        with open(f, encoding='utf-8') as fh:
            old = json.load(fh)
    except (OSError, ValueError):
        old = {}
    stare = old.get('vrtule') if isinstance(old.get('vrtule'), list) else []
    os.makedirs('assets/doplnky', exist_ok=True)
    with open(f, 'w', encoding='utf-8') as fh:
        json.dump({**old, 'vrtule': slouceni(stare, nove)}, fh, ensure_ascii=False, indent=1)
    print('větrných elektráren', len(nove))
    for p in nove:
        print(' ', p['osm'], p.get('nazev', 'Větrná elektrárna'), f"h={p['h']} m, r={p['r']} m", p.get('vykon', ''))
