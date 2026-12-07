"""Zastávky a nástupiště (nastroje/zastavky.py): přístřešky podle OSM shelter, pás nástupiště, přichycení zastávky GTFS k OSM."""
import sys, unittest
from pathlib import Path
import shapely
sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from nastroje.zastavky import nastupiste_pas, podobnost, prichyt, pristresky


class Pristresky(unittest.TestCase):
    def test_shelter_no_bez_pristresku(self):
        self.assertEqual(pristresky([(0, 0, 'no'), (100, 0, None)]), [1])

    def test_prednost_shelter_yes(self):                           # dva body jedné zastávky: přístřešek tam, kde je yes
        self.assertEqual(pristresky([(0, 0, None), (5, 0, 'yes'), (50, 0, None)]), [1, 2])

    def test_bez_tagu_prvni(self):
        self.assertEqual(pristresky([(0, 0, None), (5, 0, None)]), [0])


class Nastupiste(unittest.TestCase):
    def test_pas_3_m_s_rovnymi_konci(self):
        p = nastupiste_pas(shapely.LineString([(0, 0), (100, 0)]))
        self.assertAlmostEqual(p.area, 300, delta=1)
        self.assertEqual(p.bounds, (0.0, -1.5, 100.0, 1.5))


class Prichyceni(unittest.TestCase):
    OSM = [('Lhota, autobusové stanoviště', 40, 0), ('Lhota, hlavní silnice', 30, 0), ('Lhota, otočka', 0, 38), ('Lhota, náves', 300, 0)]

    def test_podobnost_zkratek(self):
        self.assertGreaterEqual(podobnost('Lhota,aut.nádr.', 'Lhota, autobusové stanoviště'), 0.65)
        self.assertEqual(podobnost('Lhota,hl.sil.', 'Lhota, hlavní silnice'), 1.0)
        self.assertLess(podobnost('Lhota,Horní,hl.sil.', 'Lhota, Horní, otočka'), 0.65)
        self.assertLess(podobnost('Lhota', 'Lhota, škola'), 0.65)            # jednoslovný název nesedí na každou zastávku obce
        self.assertGreaterEqual(podobnost('Lhota,Dolní,rybník', 'Dolní, rybník'), 0.65)
        self.assertLess(podobnost('Lhota,U školy', 'Lhota, U kostela'), 0.65)  # předložka „u“ nestačí na shodu

    def test_prichyt(self):
        sxy = {'a': (0.0, 0.0), 'b': (0.0, 0.0), 'c': (0.0, 0.0), 'd': (0.0, 0.0)}
        jm = {'a': 'Lhota,aut.nádr.', 'b': 'Lhota,hl.sil.', 'c': 'Lhota,náves', 'd': 'Jinde,škola'}
        self.assertEqual(prichyt(sxy, jm, self.OSM), 2)
        self.assertEqual(sxy['a'], (40, 0))                         # podobný název, i když je hlavní silnice blíž
        self.assertEqual(sxy['b'], (30, 0))
        self.assertEqual(sxy['c'], (0.0, 0.0))                      # stejný název, ale dál než 80 m
        self.assertEqual(sxy['d'], (0.0, 0.0))                      # jiný název

    def test_blizko_zustane(self):                                  # podobný bod do 15 m: zastávka se nehýbe
        sxy = {'a': (35.0, 0.0)}
        self.assertEqual(prichyt(sxy, {'a': 'Lhota,aut.nádr.'}, self.OSM), 0)


if __name__ == '__main__':
    unittest.main()
