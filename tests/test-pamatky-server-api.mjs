// dashboard památek: nové endpointy serveru (stav, adresy, kandidáti, fronta, výpis) na dočasném kořeni, model = falešný claude i grok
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
const falesnyGrok = path.join(R, process.platform === 'win32' ? 'grok.cmd' : 'grok');
fs.writeFileSync(falesny, process.platform === 'win32' ? '@exit /b 1\r\n' : '#!/bin/sh\nexit 1\n', { mode: 0o755 });
fs.writeFileSync(falesnyGrok, process.platform === 'win32' ? '@exit /b 1\r\n' : '#!/bin/sh\nexit 1\n', { mode: 0o755 });
const srv = spawn(process.execPath, [fileURLToPath(new URL('../nastroje/pamatky_server.mjs', import.meta.url))], { env: { ...process.env, IZO_ROOT: R, PORT: String(port), IZO_CLAUDE: falesny, IZO_GROK: falesnyGrok }, stdio: ['ignore', 'pipe', 'inherit'] });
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
  assert.deepEqual(await (await fetch(U + '/grok.json')).json(), { nainstalovany: true, prihlaseny: false, zpusob: '', predplatne: '', prikaz: falesnyGrok });
  assert.equal((await (await fetch(U + '/stav.json')).json()).fronta.nastroj, 'claude');
  assert.equal((await post('/fronta', { akce: 'nastroj', nastroj: 'gpt' })).status, 400);
  assert.equal((await post('/fronta', { akce: 'nastroj', nastroj: 'grok' })).status, 200);
  assert.equal((await (await fetch(U + '/stav.json')).json()).fronta.nastroj, 'grok');
  assert.equal((await (await fetch(U + '/stav.json')).json()).fronta.model, 'grok-4.7');
  assert.equal((await post('/fronta', { akce: 'model', model: 'sonnet' })).status, 400, 'u Groka sonnet neplatí');
  assert.equal((await post('/fronta', { akce: 'model', model: 'grok-4.6' })).status, 200);
  assert.equal((await post('/fronta', { akce: 'nastroj', nastroj: 'claude' })).status, 200);
  assert.equal((await fetch(U + '/log/..%2Fx')).status, 400);
  assert.deepEqual(await (await post('/pridat', { slug: 'a' })).json(), { slug: 'a' });
  assert.equal((await post('/fronta', { akce: 'spust' })).status, 200);
  assert.equal((await (await fetch(U + '/stav.json')).json()).fronta.bezi, true);
  // předělat s komentářem = zpátky do fronty
  assert.equal((await post('/rozhodnuti', { slug: 'a', stav: 'predelat', komentar: 'tmavší střecha' })).status, 200);
  const p = (await (await fetch(U + '/stav.json')).json()).fronta.polozky.find((x) => x.slug === 'a');
  assert.ok(p, 'položka ve frontě');
} finally { srv.kill(); fs.rmSync(R, { recursive: true }); }
