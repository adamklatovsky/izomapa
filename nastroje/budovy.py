"""Drobná pravidla budov pro prep.py (zvlášť, aby šla testovat: prep.py je skript)."""


def vychozi_zdi(plocha):
    """výška zdí (m) budovy 30–300 m² bez typu, laseru, podlaží i výšky: chatka do 45 m² přízemní (3 m),
    od 75 m² dvě podlaží (6 m), mezi tím plynule, ať na prahu neskočí"""
    return 3.0 + 3.0 * min(max((plocha - 45.0) / 30.0, 0.0), 1.0)


def karta(nazev, trida, upr, preklad):
    """název a typ budovy do karty; ruční upřesnění (assets/upresneni.json "b": name, cls) má přednost.
    cls jde zadat anglicky (třída z dat, přeloží se) nebo rovnou česky."""
    t = upr.get('cls', trida)
    return upr.get('name') or nazev, preklad.get(t, t or 'budova')
