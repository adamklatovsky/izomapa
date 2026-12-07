"""Drobná pravidla budov (nastroje/budovy.py) a české názvy tříd v kartě (CLS_CZ v prep.py)."""
import ast, re, sys, unittest
from pathlib import Path
ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
from nastroje.budovy import karta, vychozi_zdi


class Budovy(unittest.TestCase):
    def test_vychozi_zdi(self):
        self.assertEqual(vychozi_zdi(38), 3.0)                       # chatka v kempu přízemní
        self.assertEqual(vychozi_zdi(60), 4.5)                       # plynule, bez skoku
        self.assertEqual(vychozi_zdi(120), 6.0)                      # větší dům jako dřív

    def test_karta_upresneni_ma_prednost(self):
        cz = {'kindergarten': 'mateřská škola'}
        self.assertEqual(karta('Mateřská Škola', 'kindergarten', {}, cz), ('Mateřská Škola', 'mateřská škola'))
        self.assertEqual(karta('Mateřská Škola', '', {'name': 'Mateřská škola', 'cls': 'kindergarten'}, cz), ('Mateřská škola', 'mateřská škola'))
        self.assertEqual(karta(None, 'retail', {'cls': 'prodejna'}, cz), (None, 'prodejna'))
        self.assertEqual(karta(None, '', {}, cz), (None, 'budova'))
        self.assertEqual(karta(None, 'xyz', {}, cz), (None, 'xyz'))

    def test_cls_cz(self):
        src = (ROOT / 'prep.py').read_text(encoding='utf-8')
        cz = ast.literal_eval(re.search(r'^CLS_CZ = (\{.*?\})\n', src, re.S | re.M).group(1))
        for c in ('train_station', 'toilets', 'transformer_tower', 'allotment_house', 'hut'): self.assertIn(c, cz)


if __name__ == '__main__':
    unittest.main()
