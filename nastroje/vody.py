"""Rybníky a jezera z dat mapy (Overture, data_all/water.parquet) pro doplňky, které potřebují vodní plochu bez ručního obkreslení.
Jen stojaté vody (ne bazény, čistírny, řeky a kanály) od `min_ha`, oříznuté na čtverce mapy, bez ručně kreslené vody (a 30 m kolem)
a bez vod, ve kterých nebo do 30 m od nichž leží bod z `vynechat` (třeba rybník v rezervaci)."""
from __future__ import annotations

from pathlib import Path

TRIDY = {'pond', 'lake', 'reservoir', 'fishpond', 'oxbow', 'lagoon', 'water'}   # 'water' = natural=water bez druhu (většinou rybník)


def vody(min_ha: float, bez=(), vynechat=(), soubor='data_all/water.parquet') -> list:
    """Polygony (shapely, místní metry) seřazené od největšího; bez: prstence [(x, y), …] ručně kreslené vody, vynechat: body (x, y)."""
    if not min_ha or not Path(soubor).is_file():
        return []
    import geo
    import numpy as np
    import pyarrow.parquet as pq
    import shapely
    t = pq.read_table(soubor, columns=['class', 'geometry']).to_pydict()
    loc = lambda g: shapely.transform(g, lambda c: np.column_stack(geo.to_local(c[:, 0], c[:, 1])))
    H = geo.HALF
    mapa = shapely.union_all([shapely.box(i * 2 * H - H, j * 2 * H - H, i * 2 * H + H, j * 2 * H + H) for i, j in geo.CHUNKS])
    g = shapely.union_all([loc(shapely.from_wkb(w)) for c, w in zip(t['class'], t['geometry']) if c in TRIDY]).intersection(mapa)
    if bez:
        g = g.difference(shapely.union_all([shapely.Polygon(r).buffer(0) for r in bez if len(r) >= 3]).buffer(30))
    out = [p.simplify(1.0) for p in getattr(g, 'geoms', [g]) if p.geom_type == 'Polygon' and p.area >= min_ha * 1e4
           and not any(p.distance(shapely.Point(q)) <= 30 for q in vynechat)]
    return sorted(out, key=lambda p: -p.area)
