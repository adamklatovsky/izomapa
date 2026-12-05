import contextlib
import io
import json
import os
import tempfile
import types
import unittest
from pathlib import Path
from unittest.mock import patch

import pyarrow as pa
import pyarrow.parquet as pq
from shapely.geometry import LineString, Point, Polygon, box

from doplnky.zaby.overlay_hook import VOLNO, build_overlay, konfigurace, mista
from plugins import load_and_run_plugins


class TestZaby(unittest.TestCase):
    def test_safe_banks_deterministic_and_bounded(self):
        lake = box(0, 0, 100, 100)
        obstacle = box(-10, 30, 10, 70)
        road = LineString([(0, -5), (100, -5)]).buffer(8)
        tree = Point(102, 50).buffer(0.5)
        bounds = box(-20, -20, 120, 120)
        points = mista([lake], bounds, [obstacle, road, tree], maximum=12)
        self.assertTrue(points)
        self.assertLessEqual(len(points), 12)
        self.assertEqual(points, mista([lake], bounds, [obstacle, road, tree], maximum=12))
        for i, q in enumerate(points):
            disk = Point(q).buffer(VOLNO)
            self.assertTrue(bounds.covers(disk))
            for blocked in (lake, obstacle, road, tree):
                self.assertFalse(disk.intersects(blocked))
            self.assertTrue(all(Point(q).distance(Point(p)) >= 4 for p in points[:i]))
        self.assertEqual(mista([lake], bounds, maximum=0), [])

    def test_manual_without_water_and_invalid_spots(self):
        with contextlib.redirect_stdout(io.StringIO()) as log:
            points = mista([], box(-20, -20, 20, 20), [box(5, 5, 10, 10)],
                           [(0, 0), (0, 0), (7, 7), (20, 0), (-10, 0)], auto=False)
        self.assertEqual(points, [[0, 0], [-10, 0]])
        self.assertIn('vynecháno', log.getvalue())
        self.assertEqual(mista([box(0, 0, 10, 10)], box(-20, -20, 20, 20), auto=False), [])
        self.assertEqual(mista([], box(-20, -20, 20, 20), rucne=[(0, 0), (10, 0)], maximum=1), [[0, 0]])

    def test_islands_and_concave_water(self):
        lake = Polygon([(0, 0), (100, 0), (100, 20), (20, 20), (20, 100), (0, 100)],
                       holes=[[(5, 5), (5, 15), (15, 15), (15, 5)]])
        points = mista([lake], box(-10, -10, 110, 110), maximum=64)
        self.assertTrue(points)
        for q in points:
            self.assertFalse(lake.intersects(Point(q).buffer(VOLNO)))
            self.assertFalse(box(5, 5, 15, 15).covers(Point(q)))

    def test_reject_invalid_config(self):
        for raw in ([], {'max_zab': 65}, {'max_zab': -1}, {'max_zab': True},
                    {'rybniky_ha': float('nan')}, {'rybniky_ha': -1}, {'breh_auto': 'false'},
                    {'mista': None}, {'mista': [[91, 14]]}, {'mista': [[50, '14']]},
                    {'vynechat': [[50, float('inf')]]}):
            with self.subTest(raw=raw), self.assertRaisesRegex(ValueError, 'zaby:'):
                konfigurace(raw)

    def test_island_close_to_outer_bank_manual_still_allowed(self):
        lake = Polygon([(0, 0), (30, 0), (30, 30), (0, 30)],
                       holes=[[(0.5, 4), (5, 4), (5, 25), (0.5, 25)]])
        points = mista([lake], box(-10, -10, 40, 40), maximum=64)
        self.assertTrue(points)
        self.assertTrue(all(not Polygon(lake.exterior).covers(Point(q)) for q in points))
        self.assertEqual(mista([lake], box(-10, -10, 40, 40), rucne=[(2, 15)], auto=False), [[2, 15]])

    def test_occluding_trees_in_neighbour_chunk_beyond_30m(self):
        with tempfile.TemporaryDirectory() as td:
            root = Path(td)
            for name in ('center', 'southwest'):
                (root / name).mkdir()
            tree = [-5, -5, 0, 45, 0, 0]
            (root / 'southwest' / 'scene.json').write_text(json.dumps({'trees': [tree]}), encoding='utf-8')
            data = root / 'zaby.json'
            data.write_text(json.dumps({'mista': [[0, 0]], 'breh_auto': False}), encoding='utf-8')
            geo = types.SimpleNamespace(CHUNKS={(0, 0): '', (-1, -1): ''}, HALF=25,
                                        chunk_center=lambda c: (c[0] * 50, c[1] * 50),
                                        chunk_dir=lambda c: str(root / ('center' if c == (0, 0) else 'southwest')),
                                        to_local=lambda lon, lat: (lon, lat))
            with patch.dict('sys.modules', {'geo': geo}):
                out = build_overlay({'data_file': data, 'site_dir': root / 'site'})
            self.assertEqual(out['st'], [['-1_-1']])
            ts = json.loads((root / 'site' / 'doplnky' / 'zaby' / 'stromy_-1_-1.json').read_text())
            self.assertEqual(ts[0][:2], [-55, -55])

    def test_hook_manual_auto_trees_and_disable(self):
        with tempfile.TemporaryDirectory() as td:
            root = Path(td)
            data = root / 'zaby.json'
            scene = {'buildings': [{'p': [[30, 30], [35, 30], [35, 35], [30, 35]]}],
                     'trees': [[10, 0, 0, 6, 0, 0]]}
            (root / 'scene.json').write_text(json.dumps(scene), encoding='utf-8')
            geo = types.SimpleNamespace(CHUNKS={(0, 0): 'hotovo'}, HALF=100,
                                        chunk_center=lambda c: (0, 0), chunk_dir=lambda c: str(root),
                                        to_local=lambda lon, lat: (lon, lat))
            ctx = {'data_file': data, 'site_dir': root / 'site', 'build_dir': root}
            with patch.dict('sys.modules', {'geo': geo}), patch('nastroje.vody.vody', return_value=[]) as water:
                data.write_text(json.dumps({'mista': [[0, 0]], 'breh_auto': False, 'vynechat': [[1, 2]]}), encoding='utf-8')
                out = build_overlay(ctx)
                water.assert_called_once_with(0.5, vynechat=[(2.0, 1.0)])
                self.assertEqual(out['mista'], [[0, 0]])
                self.assertEqual(out['st'], [['0_0']])
                trees = root / 'site' / 'doplnky' / 'zaby' / 'stromy_0_0.json'
                self.assertEqual(json.loads(trees.read_text()), scene['trees'])
                self.assertEqual(build_overlay(ctx), out)
                for raw in ({'enabled': False}, {'max_zab': 0}, {}):
                    data.write_text(json.dumps(raw), encoding='utf-8')
                    self.assertIs(build_overlay(ctx), False)
            with patch.dict('sys.modules', {'geo': geo}), patch('nastroje.vody.vody', return_value=[box(-20, -20, 20, 20)]):
                data.write_text('{}', encoding='utf-8')
                self.assertTrue(build_overlay(ctx)['mista'])

    def test_real_loader_and_road_exclusion(self):
        with tempfile.TemporaryDirectory() as td:
            root = Path(td)
            assets = root / 'assets'
            (assets / 'doplnky').mkdir(parents=True)
            data = assets / 'doplnky' / 'zaby.json'
            data.write_text(json.dumps({'breh_auto': False, 'mista': [[0, 0], [20, 0]]}), encoding='utf-8')
            (root / 'data_all').mkdir()
            pq.write_table(pa.table({'subtype': ['road'], 'geometry': [LineString([(-10, 0), (10, 0)]).wkb]}),
                           root / 'data_all' / 'segment.parquet')
            geo = types.SimpleNamespace(CHUNKS={(0, 0): 'hotovo'}, HALF=100, chunk_center=lambda c: (0, 0),
                                        chunk_dir=lambda c: str(root), to_local=lambda lon, lat: (lon, lat))
            original = Path.cwd()
            try:
                os.chdir(root)
                with patch.dict('sys.modules', {'geo': geo}), patch('nastroje.vody.vody', return_value=[]), contextlib.redirect_stdout(io.StringIO()):
                    out = load_and_run_plugins({}, {}, lambda *q: q, assets_dir=assets, site_dir=root / 'site',
                                               build_dir=root, plugins_dir=original / 'doplnky', libs_dir=original / 'knihovny')
                self.assertEqual(out['zaby']['data']['mista'], [[0, 20]])
                self.assertTrue((root / 'site' / 'doplnky' / 'zaby' / 'zaby.js').is_file())
                self.assertEqual(out['zaby']['scripts'], ['doplnky/zaby/zaby.js'])
            finally:
                os.chdir(original)


if __name__ == '__main__':
    unittest.main()
