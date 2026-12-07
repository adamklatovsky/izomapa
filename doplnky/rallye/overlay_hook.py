"""Rallye (doplněk): hra se soutěžním vozem na skutečné mapě. Hráč si trať postaví sám kliknutím po silnicích;
volitelně jde přidat připravené tratě v assets/doplnky/rallye.json (ukázka priklady/rallye.json):
  {"nazev": "Rallye Chrastava", "trate": [{"id": "namesti-1", "nazev": "RZ Náměstí", "popis": "…", "kola": 2, "okruh": true,
                                             "body": [[lat, lon], …]}]}
"body" jsou průjezdní body na trati po směru jízdy, mezi nimi hra vede trať sama po silnicích (stejně jako u vlastní trati).
Nejsnáz vzniknou tak, že trať postavíte ve hře, dáte Sdílet trať a body z odkazu přepíšete sem. Po změně bodů dejte trati nové id,
ať se nemíchají časy ze staré trati. Bez souboru se doplněk zapne přes assets/doplnky.json a nabízí jen stavbu vlastní trati a volnou jízdu."""
from __future__ import annotations

import json
import re
from typing import Any


def build_overlay(ctx: dict[str, Any]) -> dict[str, Any] | bool:
    f = ctx['data_file']
    raw: dict[str, Any] = json.loads(f.read_text(encoding='utf-8')) if f.is_file() else {}
    if raw.get('enabled', True) is False:
        return False
    trate: list[dict[str, Any]] = []
    for t in raw.get('trate') or []:
        tid = str(t.get('id') or '').lower()
        body = [[round(float(p[0]), 5), round(float(p[1]), 5)] for p in t.get('body') or [] if isinstance(p, (list, tuple)) and len(p) >= 2]
        if not re.fullmatch(r'[a-z0-9-]{1,40}', tid) or len(body) < 2 or len(body) > 60 or any(q['id'] == tid for q in trate):
            print(f'Doplněk rallye: trať {tid or "(bez id)"} v assets/doplnky/rallye.json se vynechává (id jen a–z, 0–9 a pomlčka, 2 až 60 bodů, id jen jednou).')
            continue
        okruh = bool(t.get('okruh'))
        trate.append({
            'id': tid,
            'nazev': str(t.get('nazev') or 'Rychlostní zkouška')[:40],
            'popis': str(t.get('popis') or '')[:400],
            'kola': max(1, min(5, int(t.get('kola', 1)))) if okruh else 1,      # víc kol jen na okruhu
            'okruh': okruh,
            'body': body,
        })
    out: dict[str, Any] = {'trate': trate}
    if raw.get('nazev'):
        out['nazev'] = str(raw['nazev'])[:40]
    return out
