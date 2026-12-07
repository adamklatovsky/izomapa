"""road_route: trasa autobusu ke zastávce mimo mapu nesmí vést rovně jen proto, že nejbližší silnice u ní je odříznutá."""
import importlib.util
import os
import sys
import tempfile
import unittest
from pathlib import Path
from unittest import mock

import pyarrow as pa
import pyarrow.parquet as pq
import shapely

ROOT = Path(__file__).resolve().parents[1]


def _nacti(jmeno):
    sp = importlib.util.spec_from_file_location(jmeno, ROOT / f'{jmeno}.py')
    m = importlib.util.module_from_spec(sp)
    sp.loader.exec_module(m)
    return m


with mock.patch.dict(os.environ, {'IZO_MESTO': str(ROOT / 'priklady' / 'mesto.json')}):
    GEO = _nacti('geo')
    with mock.patch.dict(sys.modules, {'geo': GEO}):
        road_route = _nacti('road_route')


def _graf(cesty):
    """Graph z lomených čar v lokálních metrech"""
    geoms = []
    for c in cesty:
        lon, lat = GEO.to_lonlat([p[0] for p in c], [p[1] for p in c])
        geoms.append(shapely.to_wkb(shapely.LineString(list(zip(lon, lat)))))
    with tempfile.TemporaryDirectory() as d:
        f = os.path.join(d, 'segment.parquet')
        pq.write_table(pa.table({'subtype': ['road'] * len(geoms), 'class': ['primary'] * len(geoms), 'geometry': geoms}), f)
        return road_route.Graph(f)


class ZastavkaMimoMapu(unittest.TestCase):
    def test_odriznuty_kousek_u_cile_neznamena_rovnou_caru(self):
        # hlavní silnice vede obloukem přes (0, 500); u vzdálené zastávky leží kousek silnice bez napojení
        G = _graf([[(0, 0), (0, 500), (1000, 500)], [(1900, 500), (2000, 500)]])
        line, dists = G.path([(0, 0), (2300, 500)])
        ma_bod = lambda b: min((x - b[0]) ** 2 + (y - b[1]) ** 2 for x, y in line) < 4
        self.assertTrue(ma_bod((0, 500)), f'trasa neběží po silnici: {line[:5]}…')
        self.assertTrue(ma_bod((1000, 500)), 'trasa má dojet na konec silnice směrem k cíli')
        self.assertEqual(len(dists), 2)

    def test_i_z_druhe_strany(self):
        G = _graf([[(0, 0), (0, 500), (1000, 500)], [(1900, 500), (2000, 500)]])
        line, _ = G.path([(2300, 500), (0, 0)])
        self.assertTrue(min((x - 0) ** 2 + (y - 500) ** 2 for x, y in line) < 4)

    def test_sousede_v_ruznych_sitich(self):
        # první zastávka sedí na odříznutém kousku, třetí na hlavní silnici; mezi nimi zastávka mimo silnice
        G = _graf([[(0, 0), (1000, 0)], [(0, 200), (100, 200)]])
        line, dists = G.path([(0, 200), (900, 600), (0, 0)])
        self.assertTrue(min((x - 900) ** 2 + y ** 2 for x, y in line) < 4, f'od zastávky mimo silnice se nejede po silnici: {line}')
        self.assertEqual(len(dists), 3)


if __name__ == '__main__':
    unittest.main()
