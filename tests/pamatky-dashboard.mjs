// Ruční prohlížečový test: node tests/pamatky-dashboard.mjs (potřebuje npx playwright install chromium).
// Alternativa bez stažení: IZO_TEST_BROWSER=msedge. Běžný tests/run.sh Chromium nepotřebuje.
// Žádné placené CLI ani rozhodnutí uživatele.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path'; import net from 'node:net';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';

const R = fs.mkdtempSync(path.join(os.tmpdir(), 'pam-ui-'));
const port = await new Promise((r) => {
  const s = net.createServer().listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => r(p)); });
});
const srv = spawn(process.execPath, [fileURLToPath(new URL('../nastroje/pamatky_server.mjs', import.meta.url))],
  { env: { ...process.env, IZO_ROOT: R, PORT: String(port), IZO_CLAUDE: path.join(R, 'chybi-claude'), IZO_COPILOT: process.execPath }, stdio: ['ignore', 'pipe', 'inherit'] });
let browser;
try {
  await new Promise((r, e) => { srv.stdout.once('data', r); srv.once('exit', (k) => e(new Error(`server skončil (${k})`))); });
  browser = await chromium.launch({ headless: true, channel: process.env.IZO_TEST_BROWSER || undefined });
  const page = await browser.newPage(), errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  // Externí fonty nejsou podmínkou lokálního testu.
  await page.route('https://fonts.googleapis.com/**', (r) => r.abort());
  let povolDostupnost;
  const dostupnost = new Promise((r) => { povolDostupnost = r; });
  await page.route('**/copilot.json', async (r) => { await dostupnost; await r.continue(); });
  await page.goto(`http://127.0.0.1:${port}`);
  await page.waitForFunction(() => document.querySelector('#cli-varovani').textContent.includes('Claude'));
  assert.equal(await page.locator('#cli').inputValue(), 'claude');
  assert.ok(await page.locator('#model').isVisible()); assert.ok(!await page.locator('#copilot-model').isVisible());
  await page.selectOption('#model', 'sonnet'); await page.waitForFunction(() => !document.querySelector('#cli').disabled);
  await page.selectOption('#cli', 'copilot');
  await page.waitForFunction(() => !document.querySelector('#copilot-model').hidden && !document.querySelector('#cli').disabled);
  assert.ok(!await page.locator('#model').isVisible());
  povolDostupnost();
  await page.waitForFunction(() => document.querySelector('#cli-varovani').textContent.includes('přihlášení neověřeno'));
  assert.match(await page.locator('#cli-varovani').innerText(), /Copilot.*přihlášení neověřeno/);
  assert.ok(!(await page.locator('#cli-varovani').innerText()).includes('Claude'));
  let obnovuje = false, povolObnovu, zacatekObnovy;
  const obnova = new Promise((r) => { povolObnovu = r; }), cekejObnovu = new Promise((r) => { zacatekObnovy = r; });
  await page.route('**/fronta', async (r) => { const odpoved = await r.fetch(); obnovuje = true; await r.fulfill({ response: odpoved }); });
  await page.route('**/stav.json', async (r) => { if (obnovuje) { zacatekObnovy(); await obnova; } await r.continue(); });
  await page.fill('#copilot-model', 'test-model'); await page.locator('#copilot-model').press('Enter');
  await cekejObnovu;
  assert.ok(await page.locator('#copilot-model').isDisabled(), 'pole zůstane zamčené i během obnovy');
  povolObnovu();
  await page.waitForFunction(() => !document.querySelector('#cli').disabled);
  await page.reload();
  await page.waitForFunction(() => document.querySelector('#copilot-model').value === 'test-model');
  assert.equal(await page.locator('#cli').inputValue(), 'copilot');
  await page.selectOption('#cli', 'claude');
  await page.waitForFunction(() => !document.querySelector('#model').hidden && !document.querySelector('#cli').disabled);
  assert.equal(await page.locator('#model').inputValue(), 'sonnet');
  await page.selectOption('#cli', 'copilot');
  await page.waitForFunction(() => !document.querySelector('#copilot-model').hidden && !document.querySelector('#cli').disabled);
  await page.fill('#copilot-model', '--allow-all'); await page.locator('#copilot-model').press('Enter');
  await page.waitForFunction(() => document.querySelector('#cli-chyba').textContent.includes('Neplatné'));
  await page.locator('#copilot-model').blur();
  await page.waitForFunction(() => document.querySelector('#copilot-model').value === 'test-model');
  assert.equal(await page.locator('#fronta-btn').innerText(), '▶ Spustit frontu');
  assert.ok(!fs.existsSync(path.join(R, 'podklady-soukrome/pamatky/rozhodnuti.json')));
  assert.deepEqual(errors, []);
} finally {
  await browser?.close();
  if (srv.exitCode === null && srv.signalCode === null) { const konec = new Promise((r) => srv.once('exit', r)); srv.kill(); await konec; }
  fs.rmSync(R, { recursive: true, force: true });
}
