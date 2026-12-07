"""Výškopis DMP OK (nastroje/dmpok.py) na umělém GeoTIFFu: čtení rastru se světovým souborem, pixely v půdorysu, posun na silnicích."""
import sys, tempfile, unittest
from pathlib import Path

import numpy as np
import shapely
from PIL import Image

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from nastroje import dmpok  # noqa: E402


class DmpOkTest(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory(); f = Path(self.tmp.name) / 'AB12.tif'
        R = np.full((40, 40), 300.5, np.float32); R[10:20, 10:20] = 308.5; R[0, 0] = -9999   # 20 × 20 m, dům 5 × 5 m, prázdný roh
        Image.fromarray(R).save(f)
        f.with_suffix('.tfw').write_text('0.5\n0\n0\n-0.5\n1000.25\n2019.75\n')   # střed levého horního pixelu
        self.r = dmpok.rastr(str(f))

    def tearDown(self):
        self.tmp.cleanup()

    def test_rastr(self):
        R, X0, Y0, px = self.r
        self.assertEqual((X0, Y0, px), (1000, 2020, 0.5))
        self.assertTrue(np.isnan(R[0, 0]))

    def test_pixely_v_pudorysu(self):
        o = dmpok.pixely(self.r, shapely.box(1005, 2010, 1010, 2015))   # přesně dům
        self.assertEqual(len(o), 100)
        self.assertTrue(np.all(o[:, 2] == 308.5))
        self.assertEqual(len(dmpok.pixely(self.r, shapely.box(999, 2019, 1001, 2021))), 3)   # roh 1 × 1 m na listu = 4 pixely bez prázdného

    def test_posun_na_silnici(self):
        x, y = np.meshgrid(np.arange(1000.1, 1020, 0.7), np.arange(2000.1, 2004, 0.7))
        zem = np.column_stack([x.ravel(), y.ravel(), np.full(x.size, 300.0)])
        self.assertAlmostEqual(dmpok.posun(self.r, zem, shapely.box(1000, 2000, 1020, 2004)), 0.5)
        self.assertIsNone(dmpok.posun(self.r, zem[:10], shapely.box(1000, 2000, 1020, 2004)))   # málo bodů
        zem[:, 2] = 295.0   # silnice pod korunami: povrch 5,5 m nad terénem není posun
        self.assertIsNone(dmpok.posun(self.r, zem, shapely.box(1000, 2000, 1020, 2004)))


if __name__ == '__main__':
    unittest.main()
