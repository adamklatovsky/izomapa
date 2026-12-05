// Ruční prohlížečový test ověřování kandidáta: IZO_TEST_BROWSER=msedge node tests/pamatky-nahled.mjs.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs'; import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const R = fs.mkdtempSync(path.join(root, '.pam-nahled-'));
try {
  fs.mkdirSync(path.join(R, 'pamatky'));
  fs.writeFileSync(path.join(R, 'mesto.json'), '{}');
  fs.writeFileSync(path.join(R, 'pamatky/a.json'), JSON.stringify({ ram: { L: 10, W: 10, x: 0, y: 0 }, ctverec: [0, 0], z: 0 }));
  fs.writeFileSync(path.join(R, 'pamatky/a.js'), 'export default () => 99');
  fs.copyFileSync(path.join(root, 'pamatky/nahled.mjs'), path.join(R, 'pamatky/nahled.mjs'));
  const spolecne = fs.readFileSync(path.join(root, 'pamatky/_spolecne.mjs'), 'utf8')
    .replaceAll('chromium.launch({', 'chromium.launch({ channel: process.env.IZO_TEST_BROWSER || undefined,');
  fs.writeFileSync(path.join(R, 'pamatky/_spolecne.mjs'), spolecne);
  // Malá renderovací stránka napodobí i chyby, které skutečný renderer jen zapíše do PAM_LOG.
  fs.writeFileSync(path.join(R, 'render.html'), `<script type="module">
    window.PAM_LOG = []; window.PAM_STATS = {};
    try {
      const fn = (await import('/pamatky/a.js')).default;
      window.PAM_STATS.a = { trojuhelniku: fn() };
    } catch (e) { window.PAM_LOG.push('a.js: ' + e.message); }
    window.renderView = () => document.createElement('canvas').toDataURL();
    window.READY = true;
  </script>`);
  for (const [model, ok] of [
    ['export default () => 1', true],
    ['export default function (', false],
    ['export const x = 1', false],
    ['export default 42', false],
    ['export default () => { throw new Error("vadný model"); }', false],
    ['export default () => 0', false],
  ]) {
    const soubor = path.join(R, 'candidate.mjs'); fs.writeFileSync(soubor, model);
    const kod = await new Promise((resolve, reject) => {
      const p = spawn(process.execPath, [path.join(R, 'pamatky/nahled.mjs'), 'a', `--model-file=${soubor}`], { stdio: ['ignore', 'pipe', 'pipe'] });
      let log = '';
      p.stdout.on('data', (d) => { log += d; }); p.stderr.on('data', (d) => { log += d; });
      p.once('error', reject); p.once('close', (c) => resolve({ c, log }));
    });
    assert.equal(kod.c === 0, ok, kod.log);
    assert.equal(fs.readFileSync(path.join(R, 'pamatky/a.js'), 'utf8'), 'export default () => 99');
  }
} finally { fs.rmSync(R, { recursive: true, force: true }); }
