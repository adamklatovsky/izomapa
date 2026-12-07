import unittest

import numpy as np

from nastroje.skaly import sklon, vysky_sten


class Skaly(unittest.TestCase):
    def test_schod(self):
        """10m skalní schod stoupající k východu: výška 10 m, stěna hledí na západ"""
        dmr = np.zeros((60, 100)); dmr[:, 50:] = 10.0
        rr, cc = np.nonzero(sklon(dmr) > 55)
        h, smer = vysky_sten(dmr, rr, cc)
        self.assertTrue(len(h) and np.allclose(h, 10.0))
        self.assertTrue(np.allclose(smer, 270.0))

    def test_mirny_svah_neni_stena(self):
        """svah 30° (i dlouhý) stěnu nedá, pata schodu na něm měří jen schod"""
        x = np.arange(100.0); dmr = np.tile(x * np.tan(np.radians(30)), (40, 1))
        self.assertFalse((sklon(dmr) > 55).any())
        h, _ = vysky_sten(dmr, np.array([20]), np.array([50]))
        self.assertAlmostEqual(float(h[0]), 0.0)
        dmr[:, 60:] += 6.0
        h, _ = vysky_sten(dmr, np.array([20]), np.array([60]))
        self.assertAlmostEqual(float(h[0]), 6.0 + np.tan(np.radians(30)), places=1)


if __name__ == '__main__':
    unittest.main()
