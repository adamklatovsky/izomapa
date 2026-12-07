"""Větrné elektrárny (doplněk): z assets/doplnky/vrtule.json (nastroje/vrtule.py, OSM) připraví polohy
ve světových metrech, odfiltruje body mimo postavené čtverce a přenese lokální popisky z mista.json."""
from __future__ import annotations

import json
import math
from pathlib import Path
from typing import Any


def _kladne(val: Any, vychozi: float) -> float:
    if val is None or isinstance(val, bool):
        return vychozi
    try:
        v = float(val)
        return v if math.isfinite(v) and v > 0 else vychozi
    except (TypeError, ValueError):
        return vychozi


def _vzd_m(a_lat: float, a_lon: float, b_lat: float, b_lon: float) -> float:
    k = math.cos(math.radians((a_lat + b_lat) / 2))
    return math.hypot((a_lat - b_lat) * 111320, (a_lon - b_lon) * 111320 * k)


def _lokalni_mista(root: Path | None) -> list[dict[str, Any]]:
    """Načte lokální místa z mista.json a obce/*.json (přepíší obecný popisek z OSM)."""
    if not root:
        return []
    out: list[dict[str, Any]] = []
    soubory = [root / 'mista.json']
    od = root / 'obce'
    if od.is_dir():
        soubory.extend(sorted(od.glob('*.json')))
    for sf in soubory:
        if not sf.is_file():
            continue
        try:
            raw = json.loads(sf.read_text(encoding='utf-8'))
        except (OSError, ValueError):
            continue
        seznam = raw if isinstance(raw, list) else (raw.get('mista') if isinstance(raw, dict) else [])
        for m in seznam or []:
            if isinstance(m, dict) and 'lat' in m and 'lon' in m:
                try:
                    out.append({
                        'lat': float(m['lat']),
                        'lon': float(m['lon']),
                        'nazev': str(m.get('nazev') or '').strip(),
                        'text': str(m.get('text') or '').strip(),
                    })
                except (TypeError, ValueError):
                    pass
    return out


def _uvnitr_mapy(x: float, y: float, cam: dict[str, Any]) -> bool:
    """Ověří, že bod leží uvnitř některého postaveného čtverce (cam['grounds'])."""
    grounds = cam.get('grounds') or []
    half = cam.get('half')
    if not grounds or not half:
        return True
    hf = float(half)
    return any(abs(x - float(gr['cx'])) <= hf and abs(y - float(gr['cy'])) <= hf for gr in grounds)


def build_overlay(ctx: dict[str, Any]) -> dict[str, Any] | bool:
    f: Path = ctx['data_file']
    if not f.is_file():
        return False
    raw = json.loads(f.read_text(encoding='utf-8'))
    if raw.get('enabled', True) is False:
        return False
    items = raw.get('vrtule') or []
    if not items:
        return False

    cam = ctx['cam']
    lon0, lat0, kx, ky = float(cam['lon0']), float(cam['lat0']), float(cam['kx']), float(cam['ky'])
    root = Path(ctx['assets_dir']).parent if ctx.get('assets_dir') else (Path('.') if ctx.get('build_dir') else None)
    mista = _lokalni_mista(root)

    out = []
    for it in items:
        if not isinstance(it, dict) or it.get('lat') is None or it.get('lon') is None:
            continue
        try:
            lat, lon = float(it['lat']), float(it['lon'])
        except (TypeError, ValueError):
            continue
        if not (math.isfinite(lat) and math.isfinite(lon)):
            continue
        x = round((lon - lon0) * kx, 2)
        y = round((lat - lat0) * ky, 2)
        if not _uvnitr_mapy(x, y, cam):
            continue
        h = max(10.0, _kladne(it.get('h'), 65.0))
        r_def = round(max(4.0, min(65.0, h * 0.38)), 1)
        r = min(_kladne(it.get('r'), r_def), round(h * 0.65, 1))
        tubus = bool(it['tubus']) if 'tubus' in it and it['tubus'] is not None else True

        # Lokální záznam v mista.json (do 35 m) přepíše obecný název a doplní příběh z mista.json
        blizke = min((m for m in mista if _vzd_m(lat, lon, m['lat'], m['lon']) < 35.0),
                     key=lambda m: _vzd_m(lat, lon, m['lat'], m['lon']), default=None)
        nazev = (blizke['nazev'] if blizke and blizke['nazev'] else '') or str(it.get('nazev') or 'Větrná elektrárna')
        popis = (blizke['text'] if blizke and blizke['text'] else '') or str(it.get('popis') or '')

        pol: dict[str, Any] = {
            'nazev': nazev,
            'lat': round(lat, 6),
            'lon': round(lon, 6),
            'x': x,
            'y': y,
            'h': round(h, 1),
            'r': round(r, 1),
            'tubus': tubus,
        }
        if popis:
            pol['popis'] = popis
        if it.get('vykon'):
            pol['vykon'] = str(it['vykon'])
        out.append(pol)
    if not out:
        return False
    return {'vrtule': out}


if __name__ == '__main__':          # samokontrola bez města: python doplnky/vrtule/overlay_hook.py
    import tempfile
    with tempfile.TemporaryDirectory() as td:
        ad = Path(td, 'assets')
        ad.mkdir()
        p = ad / 'vrtule.json'
        p.write_text(json.dumps({'vrtule': [{'lat': 50.871, 'lon': 15.029, 'h': None, 'r': 90, 'vykon': '2 MW'}]}), encoding='utf-8')
        res = build_overlay({'data_file': p, 'assets_dir': ad, 'cam': {'lon0': 15.0, 'lat0': 50.8, 'kx': 70000.0, 'ky': 110574.0}})
        assert isinstance(res, dict) and len(res['vrtule']) == 1 and res['vrtule'][0]['h'] == 65.0 and res['vrtule'][0]['r'] <= 42.3
        p.write_text(json.dumps({'enabled': False, 'vrtule': [{'lat': 50.871, 'lon': 15.029}]}), encoding='utf-8')
        assert build_overlay({'data_file': p, 'assets_dir': ad, 'cam': {'lon0': 15.0, 'lat0': 50.8, 'kx': 70000.0, 'ky': 110574.0}}) is False
    print('ok')
