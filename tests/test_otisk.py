"""Browser changes and launcher changes must invalidate every chunk render."""
import contextlib, io, json, os, pathlib, runpy, subprocess, sys, tempfile, types, unittest
from unittest import mock

ROOT = pathlib.Path(__file__).resolve().parent.parent


class BrowserFingerprintTest(unittest.TestCase):
    def test_browser_and_launcher_invalidate_all_chunks(self):
        with tempfile.TemporaryDirectory() as tmp:
            old = os.getcwd()
            try:
                os.chdir(tmp)
                pathlib.Path('nastroje').mkdir()
                launcher = pathlib.Path('nastroje/prohlizec.mjs')
                launcher.write_text('launcher v1', encoding='utf-8')
                geo = types.SimpleNamespace(MPP=0.2)

                def fingerprint(chunk, browser):
                    out = io.StringIO()
                    with mock.patch.dict(sys.modules, geo=geo), mock.patch.object(sys, 'argv', ['otisk.py', chunk]), \
                            mock.patch('subprocess.check_output', return_value=json.dumps(browser)), contextlib.redirect_stdout(out):
                        runpy.run_path(str(ROOT / 'nastroje/otisk.py'), run_name='__main__')
                    return out.getvalue().strip()

                edge = {'prohlizec': 'msedge', 'verze': '159'}
                chunks = ['0,0', '1,0', '-1,2']
                initial = {c: fingerprint(c, edge) for c in chunks}
                for c in chunks:
                    self.assertEqual(fingerprint(c, edge), initial[c])
                    self.assertNotEqual(fingerprint(c, {'prohlizec': 'chromium', 'verze': '159'}), initial[c])
                    self.assertNotEqual(fingerprint(c, {'prohlizec': 'msedge', 'verze': '160'}), initial[c])
                launcher.write_text('launcher v2', encoding='utf-8')
                for c in chunks:
                    self.assertNotEqual(fingerprint(c, edge), initial[c])
            finally:
                os.chdir(old)

    def test_browser_probe_failure_does_not_produce_fingerprint(self):
        out = io.StringIO()
        with mock.patch.dict(sys.modules, geo=types.SimpleNamespace(MPP=0.2)), \
                mock.patch.object(sys, 'argv', ['otisk.py', '0,0']), \
                mock.patch('subprocess.check_output', side_effect=subprocess.CalledProcessError(1, 'node')), \
                contextlib.redirect_stdout(out), self.assertRaises(subprocess.CalledProcessError):
            runpy.run_path(str(ROOT / 'nastroje/otisk.py'), run_name='__main__')
        self.assertEqual(out.getvalue(), '')
