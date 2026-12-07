import importlib.util
import json
import tempfile
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
import sys
sys.path.insert(0, str(ROOT))

import plugins  # noqa: E402


def _hook():
    spec = importlib.util.spec_from_file_location('rallye_hook', ROOT / 'doplnky/rallye/overlay_hook.py')
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    return mod


class TestDoplnekRallye(unittest.TestCase):
    def test_trate_ze_souboru_mesta(self):
        """Připravené tratě: platná projde, špatné id, málo bodů a podruhé stejné id se vynechají, víc kol jen na okruhu."""
        with tempfile.TemporaryDirectory() as td:
            f = Path(td) / 'rallye.json'
            f.write_text(json.dumps({'nazev': 'Rallye Testov', 'trate': [
                {'id': 'namesti-1', 'nazev': 'RZ Náměstí', 'popis': 'Okruh.', 'kola': 3, 'okruh': True, 'body': [[50.1, 14.1], [50.2, 14.2, 'navíc'], [50.3, 14.3]]},
                {'id': 'rovinka-1', 'kola': 4, 'okruh': False, 'body': [[50.1, 14.1], [50.2, 14.2]]},
                {'id': 'Špatné id', 'body': [[50.1, 14.1], [50.2, 14.2]]},
                {'id': 'jeden-bod', 'body': [[50.1, 14.1]]},
                {'id': 'namesti-1', 'body': [[50.1, 14.1], [50.2, 14.2]]},
            ]}), encoding='utf-8')
            out = _hook().build_overlay({'data_file': f})
        self.assertEqual(out['nazev'], 'Rallye Testov')
        self.assertEqual([t['id'] for t in out['trate']], ['namesti-1', 'rovinka-1'])
        self.assertEqual(out['trate'][0], {'id': 'namesti-1', 'nazev': 'RZ Náměstí', 'popis': 'Okruh.', 'kola': 3, 'okruh': True,
                                           'body': [[50.1, 14.1], [50.2, 14.2], [50.3, 14.3]]})
        self.assertEqual((out['trate'][1]['kola'], out['trate'][1]['nazev']), (1, 'Rychlostní zkouška'))

    def test_bez_souboru_a_vypnuto(self):
        with tempfile.TemporaryDirectory() as td:
            f = Path(td) / 'rallye.json'
            self.assertEqual(_hook().build_overlay({'data_file': f}), {'trate': []})     # jen stavba vlastní trati a volná jízda
            f.write_text('{"enabled": false}', encoding='utf-8')
            self.assertIs(_hook().build_overlay({'data_file': f}), False)

    def test_nacita_se_na_pozadani_se_vstupnim_tlacitkem(self):
        """Zavaděč předá prohlížeči "kdy" a "vstup": hra se nestahuje každému, jen po kliknutí na vlaječku nebo s #rallye."""
        with tempfile.TemporaryDirectory() as td:
            tmp = Path(td)
            (tmp / 'assets').mkdir()
            (tmp / 'assets' / 'doplnky.json').write_text('{"rallye": {"enabled": true}}', encoding='utf-8')
            res = plugins.load_and_run_plugins({'nazev': 'TestCity'}, {'mpp': 0.2, 'w': 2000, 'h': 1000}, lambda lat, lon, is_world=False: [0, 0],
                                               assets_dir=tmp / 'assets', site_dir=tmp / 'site', build_dir=tmp / 'build',
                                               plugins_dir=ROOT / 'doplnky', libs_dir=ROOT / 'knihovny')
            r = res['rallye']
            self.assertEqual(r['kdy'], 'hash:rallye')
            self.assertEqual(r['config']['vstup']['ikona'], '🏁')
            self.assertEqual(r['config']['server_url'], '')
            self.assertEqual(r['data'], {'trate': []})
            self.assertEqual([Path(s).name for s in r['scripts']], ['fyzika.js', 'trat.js', 'auto.js', 'zvuk.js', 'rallye.js'])
            for s in r['scripts'] + r['styles']:
                self.assertTrue((tmp / 'site' / s).is_file(), s)


if __name__ == '__main__':
    unittest.main()
