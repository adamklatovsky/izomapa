// dashboard památek: nové endpointy serveru (stav, adresy, kandidáti, fronta, výpis) na dočasném kořeni, model = falešný claude
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path'; import net from 'node:net';

const R = fs.mkdtempSync(path.join(os.tmpdir(), 'pams-'));
const w = (f, d) => { fs.mkdirSync(path.dirname(path.join(R, f)), { recursive: true }); fs.writeFileSync(path.join(R, f), JSON.stringify(d)); };
w('pamatky/seznam.json', ['a']); w('pamatky/a.json', { nazev: 'Áčko' });
w('pamatky/kandidati.json', [{ slug: 'a', nazev: 'Áčko' }, { slug: 'b', nazev: 'Béčko', adresa: 'Ulice 2', druh: 'osm', oids: ['x'] }]);
w('site/search.json', [['Ulice 1', 'c0_0', 1, 2, 5], ['Kostel', 'c0_0', 1, 2, null], ['Radnice', 'c0_0', 1, 2, 7, 'budova'], ['Ulice 1', 'c0_0', 1, 2, 6]]);
const port = await new Promise((r) => { const s = net.createServer().listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => r(p)); }); });
// falešný claude: nainstalovaný, ale nepřihlášený (skončí chybou); spustitelný i na Windows
const falesny = path.join(R, process.platform === 'win32' ? 'claude.cmd' : 'claude');
fs.writeFileSync(falesny, process.platform === 'win32' ? '@ECHO off\r\nSET "_prog=node.exe"\r\n"%_prog%" "%dp0%\\cli.js" %*\r\n' : '#!/bin/sh\nexit 1\n', { mode: 0o755 });
if (process.platform === 'win32') fs.writeFileSync(path.join(R, 'cli.js'), 'process.exit(1);');
const srv = spawn(process.execPath, [fileURLToPath(new URL('../nastroje/pamatky_server.mjs', import.meta.url))], { env: { ...process.env, IZO_ROOT: R, PORT: String(port), IZO_CLAUDE: falesny, IZO_COPILOT: process.execPath }, stdio: ['ignore', 'pipe', 'inherit'] });
await new Promise((r, e) => { srv.stdout.once('data', r); srv.once('exit', (k) => e(new Error(`server skončil (${k})`))); });
const U = `http://127.0.0.1:${port}`;
const post = (u, b, h = {}) => fetch(U + u, { method: 'POST', headers: { 'content-type': 'application/json', ...h }, body: JSON.stringify(b) });
try {
  const st = await (await fetch(U + '/stav.json')).json();
  assert.deepEqual(st.pocty, { novy: 1 }); assert.equal(st.fronta.bezi, false);
  assert.deepEqual(await (await fetch(U + '/adresy.json')).json(), ['Ulice 1'], 'jen adresy budov, bez duplicit');
  assert.deepEqual(await (await fetch(U + '/kandidati.json')).json(), [{ slug: 'b', nazev: 'Béčko', adresa: 'Ulice 2', druh: 'osm' }]);
  assert.equal((await fetch(U + '/pridat', { method: 'POST', headers: { 'content-type': 'text/plain' }, body: '{}' })).status, 415);
  assert.equal((await post('/pridat', { slug: 'a' }, { origin: 'https://zlo.example' })).status, 403);
  assert.equal((await post('/zarad', { slug: '../x' })).status, 400);
  assert.equal((await post('/odebrat', { slug: '../x' })).status, 400); assert.equal((await post('/odebrat', { slug: 'neni' })).status, 400);
  assert.equal((await fetch(U + '/log/neexistuje')).status, 404);
  // HTML z podkladů (zapisuje je agent) se nepodává, jinak by z originu dashboardu mohlo schvalovat
  w('podklady-soukrome/pamatky/a/x.html', 1);
  assert.equal((await fetch(U + '/a/x.html')).status, 403);
  // kontrola claude pro nápovědu: /usr/bin/false je nainstalovaný, ale nepřihlášený; bez e-mailu a účtu
  assert.deepEqual(await (await fetch(U + '/claude.json')).json(), { nainstalovany: true, prihlaseny: false, zpusob: '', predplatne: '', prikaz: falesny });
  assert.deepEqual(await (await fetch(U + '/copilot.json')).json(), { nainstalovany: true, dostupny: true, prihlaseny: null, prikaz: process.execPath });
  assert.equal(st.fronta.cli, 'claude');
  assert.equal((await post('/fronta', { akce: 'model', model: 'sonnet' })).status, 200);
  assert.equal((await post('/fronta', { akce: 'cli', cli: 'copilot' })).status, 200);
  assert.equal((await post('/fronta', { akce: 'model', cli: 'copilot', model: 'test-model' })).status, 200);
  const saved = fs.readFileSync(path.join(R, 'podklady-soukrome/pamatky/fronta.json'), 'utf8');
  for (const body of [{ akce: 'cli', cli: 'other' }, { akce: 'model', model: '--allow-all' }, { akce: 'model', cli: 'claude', model: 'opus' }]) {
    assert.equal((await post('/fronta', body)).status, 400);
    assert.equal(fs.readFileSync(path.join(R, 'podklady-soukrome/pamatky/fronta.json'), 'utf8'), saved);
  }
  assert.equal((await (await fetch(U + '/stav.json')).json()).fronta.model, 'test-model');
  await post('/fronta', { akce: 'cli', cli: 'claude' });
  assert.equal((await (await fetch(U + '/stav.json')).json()).fronta.model, 'sonnet');
  assert.equal((await fetch(U + '/log/..%2Fx')).status, 400);
  assert.deepEqual(await (await post('/pridat', { slug: 'a' })).json(), { slug: 'a' });
  assert.equal((await post('/fronta', { akce: 'spust' })).status, 200);
  assert.equal((await (await fetch(U + '/stav.json')).json()).fronta.bezi, true);
  // předělat s komentářem = zpátky do fronty
  assert.equal((await post('/rozhodnuti', { slug: 'a', stav: 'predelat', komentar: 'tmavší střecha' })).status, 200);
  const p = (await (await fetch(U + '/stav.json')).json()).fronta.polozky.find((x) => x.slug === 'a');
  assert.ok(p, 'položka ve frontě');
} finally {
  if (srv.exitCode === null && srv.signalCode === null) {
    const konec = new Promise((r) => srv.once('exit', r)); srv.kill(); await konec;
  }
  fs.rmSync(R, { recursive: true });
}
