import importlib.util
import json
import subprocess
import sys
import tempfile
import types
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]


class TestKempy(unittest.TestCase):
    def test_samokontrola_hooku(self):
        r = subprocess.run([sys.executable, 'doplnky/kempy/overlay_hook.py'], cwd=ROOT, capture_output=True, text=True)
        self.assertEqual(r.returncode, 0, r.stderr)
        self.assertIn('ok', r.stdout)

    def test_stromy_po_ctvercich(self):
        # falešné geo (bez města): dva čtverce, kemp 40 x 40 m uprostřed čtverce (0, 0), strom i v sousedním čtverci
        with tempfile.TemporaryDirectory() as td:
            td = Path(td)
            sc = {'buildings': [], 'trees': [[10, 10, 0, 12, 1, 0], [900, 0, 0, 12, 1, 0]]}
            (td / 'c0').mkdir()
            (td / 'c0' / 'scene.json').write_text(json.dumps(sc), encoding='utf-8')
            (td / 'c1').mkdir()
            (td / 'c1' / 'scene.json').write_text(json.dumps({'buildings': [], 'trees': [[-1100, 0, 0, 12, 1, 0]]}), encoding='utf-8')
            geo = types.ModuleType('geo')
            geo.HALF = 1150.0
            geo.CHUNKS = {(0, 0): 1, (1, 0): 1}
            geo.chunk_dir = lambda c: td / f'c{c[0]}'
            geo.chunk_center = lambda c: (2300.0 * c[0], 0.0)
            geo.to_local = lambda lon, lat: (lon, lat)
            data = td / 'kempy.json'
            data.write_text(json.dumps({'kempy': [{'nazev': 'T', 'q': [[[-20, -20], [-20, 20], [20, 20], [20, -20]]]}]}), encoding='utf-8')
            spec = importlib.util.spec_from_file_location('kempy_hook', ROOT / 'doplnky/kempy/overlay_hook.py')
            hook = importlib.util.module_from_spec(spec)
            spec.loader.exec_module(hook)
            sys.modules['geo'] = geo
            try:
                out = hook.build_overlay({'data_file': data, 'site_dir': td / 'site', 'plugin_id': 'kempy', 'build_dir': td})
            finally:
                del sys.modules['geo']
            self.assertEqual(list(out['stromy']), ['0_0'])           # strom daleko od kempu v souboru není
            self.assertEqual(out['kempy'][0]['st'], ['0_0'])
            t = json.loads((td / 'site/doplnky/kempy/stromy_0_0.json').read_text(encoding='utf-8'))
            self.assertEqual(len(t), 1)


if __name__ == '__main__':
    unittest.main()
