import importlib.util
import json
import tempfile
import unittest
from pathlib import Path

from nastroje.vrtule import slouceni, vrtule

ROOT = Path(__file__).resolve().parents[1]


def _load_hook():
    spec = importlib.util.spec_from_file_location('vrtule_hook', ROOT / 'doplnky' / 'vrtule' / 'overlay_hook.py')
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    return mod


class TestVrtule(unittest.TestCase):
    def test_osm_parsing_dedup_and_filtering(self):
        els = [
            {
                'type': 'node', 'id': 10, 'lat': 50.870965, 'lon': 15.028550,
                'tags': {
                    'power': 'generator', 'generator:source': 'wind',
                    'height:hub': '65 m', 'rotor:diameter': '50',
                    'generator:output:electricity': '2 MW', 'name': 'VTE Sever',
                },
            },
            {
                # duplicitní plocha ke stejnému bodu (< 20 m) se sloučí
                'type': 'way', 'id': 11, 'center': {'lat': 50.870970, 'lon': 15.028560},
                'tags': {'power': 'generator', 'generator:source': 'wind'},
            },
            {
                'type': 'node', 'id': 20, 'lat': 50.880000, 'lon': 15.040000,
                'tags': {'power': 'generator', 'generator:source': 'wind', 'height': '100', 'rotor:diameter': '52'},
            },
            {
                # dva blízké samostatné body (node + node) se neslučují
                'type': 'node', 'id': 21, 'lat': 50.880050, 'lon': 15.040050,
                'tags': {'power': 'generator', 'generator:source': 'wind', 'height:hub': '30'},
            },
            {
                # solární elektrárna -> ignorovat
                'type': 'node', 'id': 30, 'lat': 50.890000, 'lon': 15.050000,
                'tags': {'power': 'generator', 'generator:source': 'solar'},
            },
            {
                # střešní a svislý mikro-větrník -> ignorovat
                'type': 'node', 'id': 31, 'lat': 50.891000, 'lon': 15.051000,
                'tags': {'power': 'generator', 'generator:source': 'wind', 'location': 'roof', 'height': '12'},
            },
            {
                'type': 'node', 'id': 32, 'lat': 50.892000, 'lon': 15.052000,
                'tags': {'power': 'generator', 'generator:source': 'wind', 'generator:type': 'vertical_axis', 'height': '20'},
            },
            {
                'type': 'node', 'id': 33, 'lat': 50.893000, 'lon': 15.053000,
                'tags': {'power': 'generator', 'generator:source': 'wind', 'height:hub': '8', 'rotor:diameter': '4'},
            },
        ]
        res = vrtule(els)
        self.assertEqual([r['osm'] for r in res], ['node/10', 'node/20', 'node/21'])
        self.assertEqual(res[0]['h'], 65.0)
        self.assertEqual(res[0]['r'], 25.0)
        self.assertEqual(res[0]['vykon'], '2 MW')
        self.assertEqual(res[0]['nazev'], 'VTE Sever')
        # height=100 minus r=26 -> hub height 74.0
        self.assertEqual(res[1]['h'], 74.0)
        self.assertEqual(res[1]['r'], 26.0)
        # u menší 30m elektrárny nesmí rotor překročit 0,65 * h
        self.assertEqual(res[2]['h'], 30.0)
        self.assertLessEqual(res[2]['r'], 19.5)

    def test_slouceni_preserves_custom_overrides(self):
        stare = [
            {'osm': 'node/10', 'lat': 50.870965, 'lon': 15.028550, 'h': 72.0, 'r': 28.0,
             'nazev': 'Moje větrná elektrárna', 'popis': 'Vlastní lokální popis', 'tubus': False},
            {'lat': 50.860000, 'lon': 15.020000, 'h': 50.0, 'r': 20.0, 'nazev': 'Ruční elektrárna'},
        ]
        nove = [
            {'osm': 'node/10', 'lat': 50.870965, 'lon': 15.028550, 'h': 65.0, 'r': 25.0},
        ]
        res = slouceni(stare, nove)
        self.assertEqual(len(res), 2)
        self.assertEqual(res[0]['nazev'], 'Moje větrná elektrárna')
        self.assertEqual(res[0]['popis'], 'Vlastní lokální popis')
        self.assertEqual(res[0]['h'], 72.0)
        self.assertEqual(res[0]['r'], 28.0)
        self.assertIs(res[0]['tubus'], False)
        self.assertEqual(res[1]['nazev'], 'Ruční elektrárna')

    def test_overlay_hook(self):
        hook = _load_hook()
        cam = {
            'lon0': 15.0, 'lat0': 50.8, 'kx': 70000.0, 'ky': 110574.0,
            'half': 1150.0, 'grounds': [{'cx': 2000.0, 'cy': 7800.0}],
        }
        with tempfile.TemporaryDirectory() as td:
            ad = Path(td, 'assets')
            ad.mkdir()
            f = ad / 'vrtule.json'
            self.assertFalse(hook.build_overlay({'data_file': f, 'assets_dir': ad, 'cam': cam}))
            f.write_text(json.dumps({'enabled': False, 'vrtule': [{'lat': 50.87, 'lon': 15.03}]}), encoding='utf-8')
            self.assertFalse(hook.build_overlay({'data_file': f, 'assets_dir': ad, 'cam': cam}))
            f.write_text(json.dumps({
                'vrtule': [
                    {'lat': 50.871, 'lon': 15.029, 'h': None, 'r': 120, 'nazev': 'VTE 1', 'vykon': '2 MW'},
                    {'lat': 50.872, 'lon': 15.030, 'h': 70.0, 'r': 28.0, 'tubus': False},
                    # mimo postavený čtverec (grounds) -> odfiltrovat
                    {'lat': 50.100, 'lon': 14.000, 'h': 65.0, 'r': 25.0},
                ]
            }), encoding='utf-8')
            out = hook.build_overlay({'data_file': f, 'assets_dir': ad, 'cam': cam})
            self.assertIsInstance(out, dict)
            self.assertEqual(len(out['vrtule']), 2)
            self.assertTrue(out['vrtule'][0]['tubus'])
            self.assertEqual(out['vrtule'][0]['h'], 65.0)
            self.assertLessEqual(out['vrtule'][0]['r'], 42.3)
            self.assertFalse(out['vrtule'][1]['tubus'])
            self.assertEqual(out['vrtule'][0]['vykon'], '2 MW')

            # lokální mista.json do 35 m přepíše obecný název a doplní příběh přímo do dat elektrárny
            Path(td, 'mista.json').write_text(json.dumps([
                {'nazev': 'Moje VTE', 'lat': 50.87105, 'lon': 15.02905, 'text': 'Lokální popis elektrárny'}
            ]), encoding='utf-8')
            out2 = hook.build_overlay({'data_file': f, 'assets_dir': ad, 'cam': cam})
            self.assertEqual(out2['vrtule'][0]['nazev'], 'Moje VTE')
            self.assertEqual(out2['vrtule'][0]['popis'], 'Lokální popis elektrárny')
            self.assertEqual(out2['vrtule'][1]['nazev'], 'Větrná elektrárna')


if __name__ == '__main__':
    unittest.main()
