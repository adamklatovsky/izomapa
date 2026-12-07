"""Doplněk rybari: stromy po čtvercích do site/doplnky/rybari/ a seznam čtverců `st` u míst na břehu."""
import importlib.util
import json
import os
import sys
import tempfile
import types
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
spec = importlib.util.spec_from_file_location('rybari_hook', ROOT / 'doplnky' / 'rybari' / 'overlay_hook.py')
hook = importlib.util.module_from_spec(spec)
spec.loader.exec_module(hook)


class StromyPoCtvercich(unittest.TestCase):
    def test_zapise_soubory_a_st(self):
        with tempfile.TemporaryDirectory() as tmp:
            tmp = Path(tmp)
            scena = tmp / 'c'
            scena.mkdir()
            # strom 16 m jihozápadně od ručního místa na břehu (203, 100): v obálce 30 m a na straně ke kameře
            (scena / 'scene.json').write_text(json.dumps({'buildings': [], 'trees': [[190, 90, 8, 3, 0, 0], [-250, -250, 8, 3, 0, 0]]}), encoding='utf-8')
            geo = types.SimpleNamespace(CHUNKS=[(0, 0)], HALF=300.0, chunk_center=lambda c: (0.0, 0.0), chunk_dir=lambda c: str(scena),
                                        to_local=lambda lon, lat: (lon, lat))
            (tmp / 'rybari.json').write_text(json.dumps({'voda': [[[0, 0], [200, 0], [200, 200], [0, 200]]], 'rozestup': 0, 'mista': [[100, 203]]}), encoding='utf-8')
            sys.modules['geo'] = geo
            try:
                out = hook.build_overlay({'data_file': tmp / 'rybari.json', 'site_dir': tmp / 'site', 'plugin_id': 'rybari'})
            finally:
                del sys.modules['geo']
            self.assertEqual(out['stromy'].keys(), {'0_0'})
            soubor = json.loads((tmp / 'site' / 'doplnky' / 'rybari' / 'stromy_0_0.json').read_text(encoding='utf-8'))
        self.assertEqual([t[:2] for t in soubor], [[190, 90]])               # daleký strom mimo obálku rybáře se nezapíše
        self.assertEqual(out['st'][-1], ['0_0'])                             # ruční místo je poslední


class VodaZDat(unittest.TestCase):
    def test_rybniky_bez_rucni_vody(self):
        """Bez lode.json a bez "voda": rybníky z data_all/water.parquet, ne bazén ani čistírna, rybář ne na silnici."""
        import numpy as np
        import pyarrow as pa
        import pyarrow.parquet as pq
        import shapely
        sq = lambda x, y, d: shapely.box(x, y, x + d, y + d)
        with tempfile.TemporaryDirectory() as tmp:
            tmp = Path(tmp)
            (tmp / 'data_all').mkdir()
            (tmp / 'c').mkdir()
            (tmp / 'c' / 'scene.json').write_text(json.dumps({'buildings': [], 'trees': []}), encoding='utf-8')
            vody = [('pond', sq(0, 0, 120)), ('fishpond', sq(400, 400, 90)), ('swimming_pool', sq(-400, 0, 120)), ('wastewater', sq(0, -400, 120))]
            pq.write_table(pa.table({'class': [c for c, _ in vody], 'geometry': [shapely.to_wkb(g) for _, g in vody]}), tmp / 'data_all' / 'water.parquet')
            silnice = shapely.LineString([(-5, -20), (-5, 140)])            # silnice podél západního břehu prvního rybníka
            pq.write_table(pa.table({'subtype': ['road'], 'class': ['residential'], 'geometry': [shapely.to_wkb(silnice)]}), tmp / 'data_all' / 'segment.parquet')
            (tmp / 'rybari.json').write_text('{}', encoding='utf-8')
            geo = types.SimpleNamespace(CHUNKS=[(0, 0)], HALF=1000.0, chunk_center=lambda c: (0.0, 0.0), chunk_dir=lambda c: str(tmp / 'c'),
                                        to_local=lambda lon, lat: (np.asarray(lon, float), np.asarray(lat, float)))
            sys.modules['geo'] = geo
            sys.path.insert(0, str(ROOT))
            cwd = os.getcwd()
            os.chdir(tmp)
            try:
                out = hook.build_overlay({'data_file': tmp / 'rybari.json', 'site_dir': tmp / 'site', 'plugin_id': 'rybari', 'build_dir': tmp})
                (tmp / 'rybari.json').write_text('{"vynechat": [[445, 445]]}', encoding='utf-8')   # [lat, lon] = (y, x) uvnitř druhého rybníka
                bez = hook.build_overlay({'data_file': tmp / 'rybari.json', 'site_dir': tmp / 'site', 'plugin_id': 'rybari', 'build_dir': tmp})
            finally:
                os.chdir(cwd)
                sys.path.remove(str(ROOT))
                del sys.modules['geo']
        u = lambda p, g: g.buffer(12).contains(shapely.Point(p[0], p[1]))
        self.assertTrue(any(u(p, sq(0, 0, 120)) for p in out['breh']))                       # rybník
        self.assertTrue(any(u(p, sq(400, 400, 90)) for p in out['breh']))                     # druhý rybník
        self.assertFalse(any(u(p, sq(-400, 0, 120)) or u(p, sq(0, -400, 120)) for p in out['breh']))   # bazén, čistírna ne
        self.assertFalse(any(silnice.distance(shapely.Point(p[0], p[1])) < 4 for p in out['breh']))      # ne na silnici
        self.assertTrue(out['led'])
        self.assertFalse(any(u(p, sq(400, 400, 90)) for p in bez['breh']))                     # vynechaný rybník                                                            # díry v ledu i na rybníce
