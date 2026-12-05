import contextlib
import io
import json
import os
from pathlib import Path
import re
import runpy
import subprocess
import sys
import tempfile
import unittest
from unittest.mock import patch

from PIL import Image
from i18n import city_texts, dictionary, language, localize_template

ROOT = Path(__file__).resolve().parents[1]


class TranslationTest(unittest.TestCase):
    def test_language_validation(self):
        self.assertEqual(language({}), 'cs')
        self.assertEqual(language({'jazyk': 'sr-Latn'}), 'sr-Latn')
        for value in ('sr', 'en', '', None, 1, []):
            with self.subTest(value=value), self.assertRaisesRegex(SystemExit, 'Nepodporovaný jazyk'):
                language({'jazyk': value})

    def test_dictionary_keys_and_parameters(self):
        cs, sr = dictionary(), dictionary('sr-Latn')
        self.assertEqual(cs.keys(), sr.keys())
        for section in ('html', 'js', 'building', 'search', 'sources', 'city', 'report'):
            self.assertEqual(cs[section].keys(), sr[section].keys())
            for key in cs[section]:
                if (section, key) == ('city', 'adjective'): continue  # only Czech inflects the adjective
                self.assertEqual(sorted(re.findall(r'\{(\w+)\}', cs[section][key])),
                                 sorted(re.findall(r'\{(\w+)\}', sr[section][key])), f'{section}.{key}')
        text = (ROOT/'web/app.html').read_text(encoding='utf-8')
        for key in re.findall(r'\{\{i18n:(\w+)\}\}', text):
            self.assertIn(key, cs['html'])
        for path in (ROOT/'web/js').glob('*.js'):
            for key in re.findall(r"translateUI\('([^']+)'", path.read_text(encoding='utf-8')):
                self.assertIn(key, cs['js'], f'{path.name}: {key}')

    def test_default_czech_and_names_not_retranslated(self):
        self.assertEqual(city_texts('Chrastava', rod='á')['titulek'], 'Izometrická Chrastava')
        self.assertEqual(city_texts('Brno', rod='é')['titulek'], 'Izometrické Brno')
        self.assertEqual(city_texts('Čaršija', 'sr-Latn')['h1'], ['Izometrijska mapa', 'Čaršija'])
        from web.sestav import app
        for lang, label in [('cs', 'Hledat'), ('sr-Latn', 'Pretraga')]:
            template = app(jazyk=lang)
            self.assertIn(f'>{label}</label>', template)
            self.assertNotIn('{{i18n:', template)
            # A city name resembling source placeholders is inserted only after localization.
            self.assertIn('{{MESTO}}', template)
            localized = localize_template('{{i18n:hledat}} {{MESTO}}', lang).replace('{{MESTO}}', '{{i18n:hledat}}')
            self.assertEqual(localized, label + ' {{i18n:hledat}}')

    def test_city_cli_config_and_defaults_without_network(self):
        image = io.BytesIO()
        Image.new('RGB', (256, 256), (128, 100, 0)).save(image, format='PNG')
        for lang in (None, 'sr-Latn', 'cs', 'unsupported'):
            with self.subTest(lang=lang), tempfile.TemporaryDirectory(dir=ROOT) as td:
                args = ['novy_mesto.py', 'Chrastava', '--bbox', '50.80,14.95,50.82,14.97']
                if lang is not None: args += ['--jazyk', lang]
                with contextlib.chdir(td), patch.object(sys, 'argv', args), patch('urllib.request.urlopen', side_effect=lambda *a, **k: io.BytesIO(image.getvalue())) as network, contextlib.redirect_stdout(io.StringIO()):
                    if lang == 'unsupported':
                        with self.assertRaisesRegex(SystemExit, 'Nepodporovaný jazyk'):
                            runpy.run_path(str(ROOT/'novy_mesto.py'), run_name='__main__')
                        network.assert_not_called()
                        self.assertFalse(Path('mesto.json').exists())
                        continue
                    runpy.run_path(str(ROOT/'novy_mesto.py'), run_name='__main__')
                    config = json.loads(Path('mesto.json').read_text(encoding='utf-8'))
                self.assertEqual(config['jazyk'], lang or 'cs')
                self.assertEqual(config['nazev'], 'Chrastava')
                self.assertEqual(config['titulek'], 'Izometrijska mapa Chrastava' if lang == 'sr-Latn' else 'Izometrická Chrastava')
                self.assertIn([0, 0], config['ctverce'])

    def test_generated_page_and_script(self):
        import shutil
        config = json.loads((ROOT/'priklady/mesto.json').read_text(encoding='utf-8'))
        for lang in (None, 'sr-Latn', 'unsupported'):
            with self.subTest(lang=lang), tempfile.TemporaryDirectory(dir=ROOT) as td:
                d = Path(td)
                shutil.copytree(ROOT/'web', d/'web', ignore=shutil.ignore_patterns('__pycache__'))
                m = {**{k: v for k, v in config.items() if k != 'jazyk'}, 'nazev': 'Den {{i18n:hledat}}', 'popis': 'Čaršija </script> & Šarampov'}
                if lang is not None: m['jazyk'] = lang
                (d/'mesto.json').write_text(json.dumps(m), encoding='utf-8')
                env = {**os.environ, 'PYTHONPATH': str(ROOT), 'PYTHONUTF8': '1'}
                r = subprocess.run([sys.executable, str(ROOT/'build_html.py')], cwd=d, env=env, capture_output=True, text=True, encoding='utf-8')
                if lang == 'unsupported':
                    self.assertNotEqual(r.returncode, 0)
                    self.assertIn('Nepodporovaný jazyk', r.stderr)
                    self.assertNotIn('Traceback', r.stderr)
                    continue
                self.assertEqual(r.returncode, 0, r.stderr)
                page = (d/'site/index.html').read_text(encoding='utf-8')
                selected = lang or 'cs'
                self.assertIn(f'<html lang="{selected}">', page)
                self.assertIn(f'"inLanguage": "{selected}"', page)
                self.assertIn(f'content="{dictionary(selected)["locale"]}"', page)
                self.assertIn('Den {{i18n:hledat}}', page)
                self.assertIn('Čaršija &lt;/script&gt; &amp; Šarampov', page)
                manifest = json.loads((d/'site/manifest.webmanifest').read_text(encoding='utf-8'))
                self.assertEqual(manifest['lang'], selected)
                self.assertEqual(manifest['description'], m['popis'])
                scripts = re.findall(r'<script>([\s\S]*?)</script>', page)
                r = subprocess.run(['node', '-e', 'new Function(require("fs").readFileSync(0,"utf8"))'], input=scripts[-1], capture_output=True, text=True)
                self.assertEqual(r.returncode, 0, r.stderr)


if __name__ == '__main__': unittest.main()
