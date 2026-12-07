import importlib.util
import json
import os
import subprocess
import sys
import tempfile
import types
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
spec = importlib.util.spec_from_file_location('ptaci_hook', ROOT / 'doplnky' / 'ptaci' / 'overlay_hook.py')
hook = importlib.util.module_from_spec(spec)
spec.loader.exec_module(hook)


class TestPtaci(unittest.TestCase):
    def test_samokontrola_hooku(self):
        r = subprocess.run([sys.executable, 'doplnky/ptaci/overlay_hook.py'], cwd=ROOT, capture_output=True, text=True)
        self.assertEqual(r.returncode, 0, r.stderr)
        self.assertIn("ptaci hook OK", r.stdout)


class VodaZDat(unittest.TestCase):
    def test_rybniky_bez_rucni_vody(self):
        """Bez lode.json a bez "voda": rybníky z data_all/water.parquet (ne bazén ani čistírna), vynechat a rybniky_ha 0."""
        import numpy as np
        import pyarrow as pa
        import pyarrow.parquet as pq
        import shapely
        sq = lambda x, y, d: shapely.box(x, y, x + d, y + d)
        with tempfile.TemporaryDirectory() as tmp:
            tmp = Path(tmp)
            (tmp / 'data_all').mkdir()
            vody = [('pond', sq(0, 0, 120)), ('fishpond', sq(400, 400, 90)), ('swimming_pool', sq(-400, 0, 120)), ('wastewater', sq(0, -400, 120))]
            pq.write_table(pa.table({'class': [c for c, _ in vody], 'geometry': [shapely.to_wkb(g) for _, g in vody]}), tmp / 'data_all' / 'water.parquet')
            ident = lambda a, b: (np.asarray(a, float), np.asarray(b, float))
            geo = types.SimpleNamespace(CHUNKS=[(0, 0)], HALF=1000.0, to_local=ident, to_lonlat=ident)   # lon = x, lat = y
            stary = sys.modules.get('geo')
            sys.modules['geo'] = geo
            sys.path.insert(0, str(ROOT))
            cwd = os.getcwd()
            os.chdir(tmp)
            try:
                def run(cfg):
                    (tmp / 'ptaci.json').write_text(json.dumps(cfg), encoding='utf-8')
                    return hook.build_overlay({'data_file': tmp / 'ptaci.json', 'assets_dir': tmp, 'plugin_id': 'ptaci', 'build_dir': tmp})
                vse, bez, nic = run({}), run({'vynechat': [[445, 445]]}), run({'rybniky_ha': 0})
            finally:
                os.chdir(cwd)
                sys.path.remove(str(ROOT))
                if stary:
                    sys.modules['geo'] = stary
                else:
                    del sys.modules['geo']
        stred = lambda v: shapely.Polygon([(q[1], q[0]) for q in v[0]]).centroid   # [lat, lon] = [y, x]
        self.assertEqual(len(vse['vody']), 2)                                     # rybník a fishpond, ne bazén ani čistírna
        self.assertTrue(sq(0, 0, 120).contains(stred(vse['vody'][0])))           # od největší
        self.assertEqual(len(bez['vody']), 1)                                     # vynechaný rybník
        self.assertFalse(nic)                                                     # jen ruční voda a ta tu není


if __name__ == '__main__':
    unittest.main()
