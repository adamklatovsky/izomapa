"""sestav.py --adresa: založení stavby v dashboardu podle adresy (pamatky/sestav.py novy_z_adresy)"""
import json, os, tempfile, unittest

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
import importlib.util  # noqa: E402
# vlastní jméno modulu: web/sestav.py se v jiných testech importuje taky jako „sestav“
_spec = importlib.util.spec_from_file_location('pamatky_sestav', os.path.join(ROOT, 'pamatky/sestav.py'))
sestav = importlib.util.module_from_spec(_spec); _spec.loader.exec_module(sestav)  # při importu přejde do kořene repa, test pak do dočasného adresáře

B = [{'oid': 'aaa-1', 'addr': ['Náměstí 1'], 'lat': 50.1, 'lon': 14.1},
     {'oid': 'bbb-2', 'addr': ['Náměstí 2'], 'lat': 50.2, 'lon': 14.2},
     {'oid': 'ccc-3', 'addr': ['Dvojí 5'], 'lat': 50.3, 'lon': 14.3}]
B2 = [{'oid': 'ddd-4', 'addr': ['Dvojí 5'], 'lat': 50.4, 'lon': 14.4}]


class Adresa(unittest.TestCase):
    def setUp(self):
        self.old = os.getcwd(); self.tmp = tempfile.TemporaryDirectory(); os.chdir(self.tmp.name)
        for d, b in (('build', B), ('build/c1_0', B2)):
            os.makedirs(d, exist_ok=True); json.dump({'buildings': b}, open(f'{d}/info_src.json', 'w', encoding='utf-8'))
        os.makedirs('pamatky')

    def tearDown(self):
        os.chdir(self.old); self.tmp.cleanup()

    def test_adresa_zalozi(self):
        s = sestav.novy_z_adresy('Náměstí 1', None, '1. výběr')
        self.assertEqual(s, 'namesti-1')
        d = json.load(open('pamatky/namesti-1.json', encoding='utf-8'))
        self.assertEqual(d['oids'], ['aaa-1']); self.assertEqual(d['nazev'], 'Náměstí 1')
        self.assertEqual((d['lat'], d['lon']), (50.1, 14.1))
        self.assertIn('namesti-1', json.load(open('pamatky/seznam.json', encoding='utf-8')))

    def test_nazev_slug(self):
        self.assertEqual(sestav.novy_z_adresy('Náměstí 1', 'Stará pošta', 'x'), 'stara-posta')

    def test_kolize(self):
        sestav.novy_z_adresy('Náměstí 1', 'Stará pošta', 'x')
        self.assertEqual(sestav.novy_z_adresy('Náměstí 2', 'Stará pošta', 'x'), 'stara-posta-2')
        with self.assertRaises(SystemExit) as e: sestav.novy_z_adresy('Náměstí 1', 'Jiný název', 'x')
        self.assertIn('už je', str(e.exception))

    def test_neznama(self):
        with self.assertRaises(SystemExit) as e: sestav.novy_z_adresy('Nikde 9', None, 'x')
        self.assertIn('nenalezena', str(e.exception))
        self.assertEqual(os.listdir('pamatky'), [])

    def test_dve_budovy(self):
        with self.assertRaises(SystemExit) as e: sestav.novy_z_adresy('Dvojí 5', None, 'x')
        self.assertIn('2 budov', str(e.exception))


if __name__ == '__main__':
    unittest.main()
