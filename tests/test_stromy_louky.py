"""Strom na louce (nastroje/stromy_orto.py rozhodni_louku): DMP OK má přednost, laser jen když DMP OK chybí, bez obojího rozhoduje snímek."""
import sys, unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from nastroje.stromy_orto import rozhodni_louku  # noqa: E402


class LoukaTest(unittest.TestCase):
    def test_dmpok_rozhoduje_i_proti_laseru(self):
        self.assertEqual(rozhodni_louku(6.0, None, True), (True, 'dmpok'))    # strom vysazený po laseru
        self.assertEqual(rozhodni_louku(0.8, 9.0, True), (False, 'dmpok'))    # tráva, laser z doby před kácením
        self.assertEqual(rozhodni_louku(2.5, None, False), (True, 'dmpok'))   # hranice platí včetně

    def test_laser_jen_kdyz_dmpok_chybi(self):
        self.assertEqual(rozhodni_louku(None, 7.0, True), (True, 'laser'))
        self.assertEqual(rozhodni_louku(None, None, True), (False, 'laser'))

    def test_bez_dat_rozhoduje_snimek(self):
        self.assertEqual(rozhodni_louku(None, None, False), (True, None))


if __name__ == '__main__':
    unittest.main()
