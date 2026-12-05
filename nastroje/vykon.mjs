// Výkon prohlížeče: čas JavaScriptu v requestAnimationFrame (ms na snímek) na vybraných místech postaveného site/,
// s procesorem zpomaleným 4× (slabší telefon) a pevnými hodinami. Stejná metoda, jakou autor měří PR.
//   node nastroje/vykon.mjs "centrum=50.565,14.654,0.6" "kemp=50.57,14.66,0.4" [cas=2026-07-25T10:30] [noc] [bez=kempy,trasy_kct] [profil] [limit=5]
// bez=… vypne doplňky (jejich skripty se nenačtou), takže dva běhy s bez= a bez něj dají srovnání „bez / s doplňkem“.
// profil: navíc nejdražší funkce z CPU profilu (vlastní čas), ať je vidět, co snímek zdržuje.
// posun: během měření táhne mapu myší sem a tam (mezipaměti doplňků se obnovují při pohybu).
// snimky=složka: po měření uloží <místo>.png, jen mapu bez panelu a tlačítek (s bez=… snímek bez doplňku; u renderu
//   snímek před ./postav.sh render a po něm). Detail: menší okno=900x600 a bližší přiblížení (km).
// limit=ms: návratový kód 1, když průměr na některém místě limit překročí (brána před PR, navody/review.md).
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { spustProhlizec } from './prohlizec.mjs';

const arg = Object.fromEntries(process.argv.slice(2).filter((a) => /^(cas|bez|limit|cpu|doba|site|okno|snimky)=/.test(a)).map((a) => a.split(/=(.*)/s).slice(0, 2)));
const mista = process.argv.slice(2).filter((a) => /^[^=]+=-?[\d.]+,-?[\d.]+,[\d.]+$/.test(a)).map((a) => { const [n, v] = a.split('='); return [n, v]; });
const noc = process.argv.includes('noc') ? '-noc' : '', PROFIL = process.argv.includes('profil'), POSUN = process.argv.includes('posun');
if (!mista.length) { console.error('Zadej aspoň jedno místo: "název=lat,lon,km" (km = šířka výřezu)'); process.exit(2); }
const SITE = path.resolve(arg.site || 'site'), CPU = +(arg.cpu || 4), DOBA = +(arg.doba || 4) * 1000;
const bez = (arg.bez || '').split(',').filter(Boolean);
const [OW, OH] = (arg.okno || '1400x900').split('x').map(Number);
const TYP = { '.html': 'text/html', '.js': 'text/javascript', '.json': 'application/json', '.css': 'text/css', '.webp': 'image/webp', '.png': 'image/png', '.jpg': 'image/jpeg', '.svg': 'image/svg+xml', '.dzi': 'application/xml' };

const server = http.createServer((req, res) => {   // statický server jen na 127.0.0.1, jako npm run nahled
  const p = path.join(SITE, decodeURIComponent(new URL(req.url, 'http://x').pathname).replace(/\/$/, '/index.html'));
  if (!p.startsWith(SITE)) { res.writeHead(403); return res.end(); }
  fs.readFile(p, (e, b) => { if (e) { res.writeHead(404); return res.end(); } res.writeHead(200, { 'content-type': TYP[path.extname(p)] || 'application/octet-stream' }); res.end(b); });
}).listen(0, '127.0.0.1');
await new Promise((r) => server.once('listening', r));
const base = `http://127.0.0.1:${server.address().port}/`;

const browser = await spustProhlizec();
let st = 0;
for (const [nazev, at] of mista) {
  const page = await browser.newPage({ viewport: { width: OW, height: OH } });
  // skutečné performance.now a requestAnimationFrame uložit dřív, než je page.clock nahradí (čas uvnitř snímku by byl vždy 0),
  // a obal snímku nasadit až po hodinách (jinak by mapa volala falešné rAF hodin mimo obal)
  await page.addInitScript(() => { window.__now = performance.now.bind(performance); window.__raf = window.requestAnimationFrame.bind(window); });
  await page.clock.install({ time: new Date(arg.cas || '2026-07-25T10:30:00+02:00') });
  await page.addInitScript(() => {
    const now = window.__now, raf = window.__raf;
    window.__vykon = [];
    window.requestAnimationFrame = (cb) => raf((ts) => { const a = now(); try { cb(ts); } finally { window.__vykon.push(now() - a); } });
  });
  await page.clock.resume();
  for (const id of bez) await page.route(`**/doplnky/${id}/**`, (r) => r.abort());
  await page.goto(`${base}#leto${noc}@${at}`, { waitUntil: 'load' });
  await page.waitForTimeout(6000);                      // dlaždice, data čtverců a doplňky
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: CPU });
  await page.evaluate(() => { window.__vykon.length = 0; });
  if (PROFIL) { await cdp.send('Profiler.enable'); await cdp.send('Profiler.start'); }
  if (POSUN) {                                          // tažení tam a zpět po 300 px, dokud měření běží
    const x = OW / 2, y = OH / 2, konec = Date.now() + DOBA;
    await page.mouse.move(x, y); await page.mouse.down();
    for (let k = 0; Date.now() < konec; k++) { await page.mouse.move(x + 300 * Math.sin(k / 10), y + 150 * Math.sin(k / 13), { steps: 2 }); }
    await page.mouse.up();
  } else await page.waitForTimeout(DOBA);
  const t = await page.evaluate(() => window.__vykon.slice());
  if (PROFIL) {                                         // vlastní čas funkcí (ms za celou dobu měření), nejdražších 8
    const { profile: pr } = await cdp.send('Profiler.stop'), self = new Map(), dt = pr.timeDeltas;
    const byId = new Map(pr.nodes.map((n) => [n.id, n])), up = new Map();
    for (const n of pr.nodes) for (const c of n.children || []) up.set(c, n.id);
    const jm = (f) => `${f.functionName || '(anonymní)'}${f.url ? ` ${f.url.split('/').slice(-1)[0]}:${f.lineNumber + 1}` : ''}`;
    pr.samples.forEach((id, k) => {                     // nativní funkce (drawImage…) i se 4 volajícími, ať je vidět, odkud
      let key = jm(byId.get(id).callFrame);
      if (!byId.get(id).callFrame.url) for (let u = id, k = 0; k < 4 && up.has(u); k++) { u = up.get(u); key += ` ← ${jm(byId.get(u).callFrame)}`; }
      self.set(key, (self.get(key) || 0) + (dt[k] || 0) / 1000);
    });
    for (const [k, v] of [...self].filter(([k]) => !/^\((idle|program|garbage collector)\)/.test(k)).sort((a, b) => b[1] - a[1]).slice(0, 8)) console.log(`    ${v.toFixed(0).padStart(6)} ms  ${k}`);
  }
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: 1 });
  if (arg.snimky) {                                     // jen mapa, bez panelu, minimapy a tlačítek
    fs.mkdirSync(arg.snimky, { recursive: true });
    await page.addStyleTag({ content: '#panel,#fold,#minimap,#scale,#mbar,#card,#toast,#follow,.px-btn,.izomapa-slot-tabs{display:none!important}' });
    await page.waitForTimeout(300);
    await page.screenshot({ path: path.join(arg.snimky, `${nazev}.png`) });
  }
  const prum = t.reduce((a, b) => a + b, 0) / (t.length || 1), p95 = [...t].sort((a, b) => a - b)[Math.floor(t.length * 0.95)] || 0;
  const nad = arg.limit && prum > +arg.limit;
  if (nad || !t.length) st = 1;
  console.log(`${nazev.padEnd(16)} ${prum.toFixed(1).padStart(5)} ms/snímek (p95 ${p95.toFixed(1)}, ${t.length} snímků)${nad ? `  NAD LIMIT ${arg.limit} ms` : ''}${t.length ? '' : '  ŽÁDNÉ SNÍMKY'}`);
  await page.close();
}
console.log(`CPU ${CPU}× pomalejší, ${arg.cas || '2026-07-25T10:30'}${noc ? ' noc' : ''}${POSUN ? ', posun' : ''}${bez.length ? `, bez doplňků: ${bez.join(', ')}` : ''}`);
await browser.close(); server.close();
process.exit(st);
