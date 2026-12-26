// místní dashboard vlastních modelů památek: node nastroje/pamatky_server.mjs  (nebo npm run pamatky)  ->  http://127.0.0.1:8792
// Poslouchá jen na tomto počítači. Ukazuje stavby podle stavu (pamatky_stav.mjs), přidává nové (adresa nebo kandidát)
// a řídí frontu modelování (pamatky_fronta.mjs: podklady → claude -p nebo grok -p modelář → náhled → snímky). Fronta je po startu
// pozastavená. Rozhodnutí ukládá jen klik uživatele do podklady-soukrome/pamatky/rozhodnuti.json.
// Proměnné: PORT, IZO_MODELARU (souběžní modeláři, 1–3), IZO_CLAUDE (příkaz claude), IZO_GROK (příkaz grok), IZO_ROOT (kořen repa, testy).
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFile } from 'node:child_process';
import { prehled } from './pamatky_stav.mjs';
import { Fronta, prikazGroka } from './pamatky_fronta.mjs';
const ROOT = process.env.IZO_ROOT || path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const D = path.join(ROOT, 'podklady-soukrome/pamatky');
const PAGE = path.join(path.dirname(fileURLToPath(import.meta.url)), 'pamatky.html');
const PORT = Number(process.env.PORT || 8792);
const TYPES = { '.html': 'text/html; charset=utf-8', '.json': 'application/json', '.jpg': 'image/jpeg', '.png': 'image/png', '.webp': 'image/webp', '.md': 'text/plain; charset=utf-8' };
const RJ = path.join(D, 'rozhodnuti.json');
const HOSTS = new Set([`127.0.0.1:${PORT}`, `localhost:${PORT}`]);
const SLUG = /^[a-z0-9-]{1,40}$/;
const cti = (p, def) => { try { return JSON.parse(fs.readFileSync(p, 'utf8')); } catch { return def; } };
fs.mkdirSync(D, { recursive: true });
const CLAUDE = process.env.IZO_CLAUDE || 'claude';
const GROK = prikazGroka();
const fronta = new Fronta({ root: ROOT, modelaru: Number(process.env.IZO_MODELARU || 1), claude: CLAUDE, grok: GROK });

const posli = (r, kod, data, typ = 'application/json') => {
  r.writeHead(kod, { 'content-type': typ, 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' });
  r.end(typ === 'application/json' ? JSON.stringify(data) : data);
};
// JSON tělo POSTu (limit 100 kB); null = odpověď už odešla
const telo = (q, r) => new Promise((hotovo) => {
  if (!/^application\/json\b/.test(q.headers['content-type'] || '')) { r.writeHead(415); r.end(); hotovo(null); return; }
  let body = ''; q.setEncoding('utf8');            // znaky rozdělené mezi kusy těla složí dekodér
  q.on('data', (c) => { body += c; if (body.length > 1e5) q.destroy(); });
  q.on('end', () => { try { const o = JSON.parse(body); if (!o || typeof o !== 'object') throw 0; hotovo(o); } catch { r.writeHead(400); r.end(); hotovo(null); } });
});

function rozhodnuti(o, r) {
  const { slug, stav, komentar } = o;
  if (!SLUG.test(String(slug)) || ![null, 'ok', 'predelat', 'pozdeji'].includes(stav ?? null)) { r.writeHead(400); r.end(); return; }
  // nečitelný soubor nepřepsat jedním záznamem (ztratila by se všechna schválení), jen chybějící je prázdný
  let all;
  try { all = JSON.parse(fs.readFileSync(RJ, 'utf8')); } catch (e) { all = e.code === 'ENOENT' ? {} : null; }
  if (!all || typeof all !== 'object' || Array.isArray(all)) { posli(r, 500, `${RJ} nejde přečíst, oprav ho ručně (nic nepřepsáno)`, 'text/plain; charset=utf-8'); return; }
  all[slug] = { stav: stav ?? null, komentar: String(komentar || '').slice(0, 4000), kdy: new Date().toISOString() };
  try {
    fs.writeFileSync(RJ + '.tmp', JSON.stringify(all, null, 1)); fs.renameSync(RJ + '.tmp', RJ);   // přerušený zápis nenechá půlku
  } catch (e) { posli(r, 500, `zápis ${RJ} selhal: ${e.message}`, 'text/plain; charset=utf-8'); return; }
  if (stav === 'predelat' && String(komentar || '').trim()) fronta.zarad(slug, komentar);   // Předělat s komentářem = rovnou do fronty
  posli(r, 200, { ok: true });
}

const POST = {
  '/rozhodnuti': rozhodnuti,
  '/pridat': async (o, r) => { const x = await fronta.pridej(o); posli(r, x.chyba ? 422 : 200, x); },
  '/fronta': (o, r) => {
    if (o.akce === 'spust') fronta.spust();
    else if (o.akce === 'pozastav') fronta.pozastav();
    else if (o.akce === 'nastroj') { if (!fronta.nastavNastroj(o.nastroj)) { r.writeHead(400); r.end(); return; } }
    else if (o.akce !== 'model' || !fronta.nastavModel(o.model)) { r.writeHead(400); r.end(); return; }
    posli(r, 200, { bezi: fronta.aktivni, nastroj: fronta.nastroj, model: fronta.model });
  },
  '/zarad': (o, r) => (fronta.zarad(o.slug, o.komentar) ? posli(r, 200, { ok: true }) : (r.writeHead(400), r.end())),
  '/odebrat': (o, r) => (SLUG.test(String(o.slug)) && fronta.odeber(o.slug) ? posli(r, 200, { ok: true }) : (r.writeHead(400), r.end())),
  '/zastav': (o, r) => (SLUG.test(String(o.slug)) && fronta.zastav(o.slug) ? posli(r, 200, { ok: true }) : (r.writeHead(400), r.end())),
};

const GET = {
  '/stav.json': () => ({ ...prehled(ROOT, fronta.polozky), fronta: fronta.stav() }),
  '/nastaveni.json': () => {
    const m = cti(path.join(ROOT, process.env.IZO_MESTO || 'mesto.json'), {});
    return { mesto: m.nazev || '', url: m.url || '', rozliseni: m.rozliseni || 'zakladni', skupiny: cti(path.join(ROOT, 'pamatky/skupiny.json'), {}) };
  },
  // adresy budov z hledání mapy (položka s indexem budovy, ne název budovy: ten --adresa nenajde), bez duplicit
  '/adresy.json': () => [...new Set(cti(path.join(ROOT, 'site/search.json'), []).filter((a) => Array.isArray(a) && a[4] != null && a[5] !== 'budova' && typeof a[0] === 'string').map((a) => a[0]))],
  '/kandidati.json': () => {
    const S = new Set(cti(path.join(ROOT, 'pamatky/seznam.json'), []));
    return cti(path.join(ROOT, 'pamatky/kandidati.json'), []).filter((k) => k?.slug && !S.has(k.slug) && !k.vybrano)
      .map((k) => ({ slug: k.slug, nazev: k.nazev, adresa: k.adresa || '', druh: k.druh || '' }));
  },
};

// je claude nainstalovaný a přihlášený? (nápověda dashboardu); e-mail ani účet nevracíme
const claudeStav = () => new Promise((hotovo) => execFile(CLAUDE, ['auth', 'status', '--json'], { timeout: 15000 }, (e, out) => {
  const zaklad = { nainstalovany: e?.code !== 'ENOENT', prihlaseny: false, zpusob: '', predplatne: '', prikaz: CLAUDE };
  let j = {}; try { j = JSON.parse(out); } catch { /* starší claude nebo chyba: jen nepřihlášený */ }
  hotovo(e || !j.loggedIn ? zaklad : { ...zaklad, prihlaseny: true, zpusob: String(j.authMethod || ''), predplatne: String(j.subscriptionType || '') });
}));

// je grok nainstalovaný a přihlášený? e-mail ani účet nevracíme
const grokStav = () => new Promise((hotovo) => execFile(GROK, ['whoami', '--format', 'json'], { timeout: 15000 }, (e, out) => {
  const zaklad = { nainstalovany: e?.code !== 'ENOENT', prihlaseny: false, zpusob: '', predplatne: '', prikaz: GROK };
  let j = {}; try { j = JSON.parse(out); } catch { /* chyba nebo nepřihlášený: jen základ */ }
  const ok = !e && (j.isAuthenticated === true || j.status === 'authenticated');
  if (!ok) { hotovo(zaklad); return; }
  execFile(GROK, ['about', '--format', 'json'], { timeout: 15000 }, (e2, out2) => {
    let a = {}; try { a = JSON.parse(out2); } catch { /* předplatné neznámé */ }
    hotovo({ ...zaklad, prihlaseny: true, zpusob: String(j.status || 'authenticated'), predplatne: String(a.subscriptionTier || '') });
  });
}));

http.createServer(async (q, r) => {
  // jen z tohoto počítače a jen z vlastní stránky dashboardu (ochrana před cizí stránkou otevřenou v prohlížeči)
  const org = q.headers.origin;
  if (!HOSTS.has(q.headers.host) || (org && !HOSTS.has(org.replace(/^https?:\/\//, '')))) { r.writeHead(403); r.end(); return; }
  let u; try { u = decodeURIComponent(q.url.split('?')[0]); } catch { r.writeHead(400); r.end(); return; }
  if (u.includes('\0')) { r.writeHead(400); r.end(); return; }
  if (q.method === 'POST') {
    const f = POST[u]; if (!f) { r.writeHead(404); r.end(); return; }
    const o = await telo(q, r); if (o) await f(o, r);
    return;
  }
  if (q.method !== 'GET') { r.writeHead(405); r.end(); return; }
  if (GET[u]) { posli(r, 200, GET[u]()); return; }
  if (u === '/claude.json') { posli(r, 200, await claudeStav()); return; }
  if (u === '/grok.json') { posli(r, 200, await grokStav()); return; }
  if (u.startsWith('/log/')) {
    const s = u.slice(5); if (!SLUG.test(s)) { r.writeHead(400); r.end(); return; }
    let t; try { t = fs.readFileSync(path.join(D, s, 'beh.log'), 'utf8'); } catch { r.writeHead(404); r.end(); return; }
    posli(r, 200, t.split('\n').slice(-200).join('\n'), 'text/plain; charset=utf-8'); return;
  }
  const fp = u === '/' ? PAGE : path.join(D, u);
  if (fp !== PAGE && (!fp.startsWith(D + path.sep) || !(path.extname(fp) in TYPES) || path.extname(fp) === '.html' || u.split('/').some((s) => s.startsWith('.')))) { r.writeHead(403); r.end(); return; }
  fs.readFile(fp, (e, d) => {
    if (e) { r.writeHead(404); r.end(); return; }
    r.writeHead(200, { 'content-type': TYPES[path.extname(fp)] || 'application/octet-stream', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' }); r.end(d);
  });
}).listen(PORT, '127.0.0.1', () => console.log(`památky na http://127.0.0.1:${PORT} (fronta pozastavená)`));
