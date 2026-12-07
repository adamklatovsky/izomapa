// Testy doplňku rallye bez prohlížeče: node tests/test-rallye.mjs
// Fyzika vozu (doplnky/rallye/fyzika.js), síť silnic, trať, kontroly, rozpis a kód trati (trat.js), zvuk (zvuk.js),
// vzorový server společné tabulky (server/cloudflare/[akce].js s úložištěm v paměti) a ukázková trať (priklady/rallye.json).
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
for (const f of ['fyzika.js', 'trat.js', 'zvuk.js']) await import(pathToFileURL(path.join(ROOT, 'doplnky/rallye', f)).href);
const { fyzika: F, trat: T, zvuk: ZV } = globalThis.__rallye;
const SRV = await import(pathToFileURL(path.join(ROOT, 'doplnky/rallye/server/cloudflare/[akce].js')).href);
const env = (typ, pod) => ({ povrch: () => F.povrch(typ, pod) });
const jed = (s, vs, t, e, az) => { for (let k = 0; k < t * 240; k++) { F.krokH(s, typeof vs === 'function' ? vs(s, k / 240) : vs, e); if (az && az(s)) return k / 240; } return t; };
const PLYN = { plyn: 1, brzda: 0, volant: 0 };

const testy = [];
const test = (jm, fn) => testy.push([jm, fn]);

test('zrychlení, nejvyšší rychlost a brzdy: svižný vůz, který hned zastaví', () => {
  let s = F.novy(0, 0, 0);
  const t100 = jed(s, PLYN, 20, env('asfalt'), (q) => q.u >= 27.78);
  assert.ok(t100 > 2.8 && t100 < 4.5, `0–100 km/h za ${t100.toFixed(2)} s`);
  jed(s, PLYN, 40, env('asfalt'));
  assert.ok(s.u * 3.6 > 160 && s.u * 3.6 < 180, `nejvyšší rychlost ${(s.u * 3.6).toFixed(0)} km/h`);
  assert.equal(s.st, 5);
  s = F.novy(0, 0, 0); s.u = 27.78; s.st = 3;
  jed(s, { plyn: 0, brzda: 1, volant: 0 }, 10, env('asfalt'), (q) => q.u <= 0.3);
  assert.ok(s.x > 16 && s.x < 30, `brzdná dráha ze 100 km/h ${s.x.toFixed(1)} m`);
  assert.ok(Math.abs(s.y) < 0.2, 'při brzdění rovně neuhne');
});

test('povrch a počasí mění přilnavost: asfalt > mokro > šotolina > sníh, tráva nejvíc brzdí', () => {
  const draha = (typ, pod) => { const s = F.novy(0, 0, 0); s.u = 27.78; s.st = 3; jed(s, { plyn: 0, brzda: 1, volant: 0 }, 12, env(typ, pod), (q) => q.u <= 0.3); return s.x; };
  const a = draha('asfalt'), m = draha('asfalt', { mokro: 1 }), g = draha('sotolina'), z = draha('asfalt', { zima: 1 });
  assert.ok(a < m && m < g && g < z, `brzdné dráhy ${[a, m, g, z].map((v) => v.toFixed(0)).join(' < ')}`);
  const vmax = (typ) => { const s = F.novy(0, 0, 0); jed(s, PLYN, 60, env(typ)); return s.u * 3.6; };
  assert.ok(vmax('trava') < 125, 'po trávě se nedá jet naplno');
  assert.equal(F.povrch('nesmysl').typ, 'nesmysl');           // neznámý povrch se chová jako tráva, nespadne
  assert.equal(F.povrch('nesmysl').mu, F.POVRCH.trava.mu);
});

test('řízení: vůz drží stopu i v rychlosti, zatáčí na obě strany stejně, do smyku jde jen ruční brzdou', () => {
  let s = F.novy(0, 0, 0); s.u = 41; s.st = 4;
  jed(s, (q, t) => ({ plyn: 0.5, brzda: 0, volant: t < 0.3 ? 1 : 0 }), 5, env('asfalt'));
  assert.ok(Math.abs(s.r) < 0.01 && Math.abs(s.v) < 0.05, 'po škubnutí volantem ve 150 km/h se srovná');
  const zatoc = (smer) => { const q = F.novy(0, 0, 0); q.u = 20; q.st = 2; jed(q, { plyn: 0.5, brzda: 0, volant: smer }, 2, env('asfalt')); return q; };
  const L = zatoc(1), P = zatoc(-1);
  assert.ok(L.hd > 0.5 && L.y > 5, 'volant vlevo zatáčí vlevo (kladné y)');
  assert.ok(Math.abs(L.hd + P.hd) < 1e-6 && Math.abs(L.y + P.y) < 1e-6, 'vlevo a vpravo je zrcadlově stejné');
  s = F.novy(0, 0, 0); s.u = 14; s.st = 1;
  jed(s, (q, t) => ({ plyn: t > 0.7 ? 1 : 0, brzda: 0, volant: t < 1.3 ? 1 : 0, rucni: t > 0.1 && t < 0.7 }), 4, env('asfalt'));
  assert.ok(s.hd > 1.5, `vlásenka na ruční brzdu: otočení o ${(s.hd * 57.3).toFixed(0)}°`);
  assert.ok(s.u > 10 && Math.abs(s.v) < 1, 'z vlásenky vyjede rovně a zrychluje');
  // plný rejd ve 150 km/h i na sněhu: zatáčka se otevře, ale vůz se neroztočí (jede skoro tam, kam míří)
  for (const pod of [undefined, { zima: 1 }]) {
    s = F.novy(0, 0, 0); s.u = 41; s.st = 5; let smyk = 0;
    jed(s, { plyn: 1, brzda: 0, volant: 1 }, 4, env('asfalt', pod), (q) => { smyk = Math.max(smyk, Math.abs(Math.atan2(q.v, q.u))); return false; });
    assert.ok(smyk < 0.12 && s.hd > 0.8, `plný rejd ve 150 km/h${pod ? ' na sněhu' : ''}: úhel skluzu nejvýš ${(smyk * 57.3).toFixed(1)}°, otočení ${(s.hd * 57.3).toFixed(0)}°`);
  }
  // ruční brzda pustí zadek, po puštění se vůz sám srovná; brzda zastaví i vůz ve smyku
  s = F.novy(0, 0, 0); s.u = 25; s.st = 2; let smyk = 0;
  jed(s, (q, t) => ({ plyn: 0.5, brzda: 0, volant: t < 1 ? 1 : 0, rucni: t < 1 }), 2.5, env('asfalt'), (q) => { smyk = Math.max(smyk, Math.abs(Math.atan2(q.v, q.u))); return false; });
  assert.ok(smyk > 0.4 && Math.abs(s.v) < 0.3 && Math.abs(s.r) < 0.05, `smyk na ruční brzdu ${(smyk * 57.3).toFixed(0)}°, pak se srovná`);
  s = F.novy(0, 0, 0); s.u = 25; s.st = 2;
  const tb = jed(s, (q, t) => ({ plyn: 0, brzda: t > 0.6 ? 1 : 0, volant: 1, rucni: t < 0.6 }), 6, env('asfalt'), (q) => Math.hypot(q.u, q.v) < 0.5);
  assert.ok(tb < 2.6, `brzda zastaví vůz ve smyku za ${tb.toFixed(2)} s`);
  s = F.novy(0, 0, 0); jed(s, { plyn: 0, brzda: 1, volant: 0 }, 3, env('asfalt'));
  assert.ok(s.u < -5 && s.x < -5 && s.st === -1, 'brzda ve stoje couvá');
});

test('náraz do zdi vůz zastaví a nepustí dovnitř, šikmý náraz ho odkloní', () => {
  const zed = { povrch: () => F.povrch('asfalt'), pevne: (x) => x > 50 };
  let s = F.novy(0, 0, 0); s.u = 20; s.st = 2; let rana = 0;
  jed(s, { plyn: 0, brzda: 0, volant: 0 }, 4, zed, (q) => { rana = Math.max(rana, q.naraz); return false; });
  assert.ok(rana > 10, `síla nárazu ${rana.toFixed(1)} m/s`);
  assert.ok(s.x + F.AUTO.pred <= 50.3, `příď skončila před zdí (x = ${(s.x + F.AUTO.pred).toFixed(2)})`);
  s = F.novy(0, 0, 0.5); s.u = 20; s.st = 2;                   // pod úhlem 29°: sklouzne po zdi
  jed(s, { plyn: 0, brzda: 0, volant: 0 }, 2.5, zed);
  assert.ok(Math.hypot(s.u, s.v) > 3, 'po šikmém nárazu jede dál');
  for (const [fs_, ft] of [[1, 1], [1, -1], [-1, 1], [-1, -1]]) { const c = Math.cos(s.hd), q = Math.sin(s.hd), x = s.x + F.AUTO.pred * fs_ * c - F.AUTO.pul * ft * q; assert.ok(x <= 50.3, 'žádný roh není ve zdi'); }
});

test('svah a horizont: do kopce pomaleji, přes zlom letí vzduchem, schod v datech není katapult', () => {
  const kopec = (g) => { const s = F.novy(0, 0, 0); jed(s, PLYN, 6, { povrch: () => F.povrch('asfalt'), sklon: () => g }); return s.u; };
  assert.ok(kopec(0.12) < kopec(0) && kopec(0) < kopec(-0.12), 'stoupání zpomaluje, klesání zrychluje');
  { const q = F.novy(0, 0, 0); jed(q, PLYN, 6, { povrch: () => F.povrch('sotolina', { zima: 1 }), sklon: () => 0.45 }); assert.ok(q.u > 5, 'zlom v mřížce terénu (45 %) vůz nezastaví ani na sněhu'); }
  const e = { povrch: () => F.povrch('asfalt'), zem: (x) => Math.min(10, x * 0.1), sklon: (x) => (x < 100 ? 0.1 : 0) };   // rampa 10 % a za ní rovina
  let s = F.novy(0, 0, 0), let_ = 0, dopad = 0;
  jed(s, PLYN, 8, e, (q) => { let_ = Math.max(let_, q.vzduch); dopad = Math.max(dopad, q.dopad); return false; });
  assert.ok(let_ > 0.4 && dopad > 1.2, `skok ${let_.toFixed(2)} s, dopad ${dopad.toFixed(1)} m/s`);
  s = F.novy(0, 0, 0); s.u = 20; s.st = 2; let vys = 0;
  jed(s, PLYN, 3, { povrch: () => F.povrch('asfalt'), zem: (x) => (x > 20 ? 0.5 : 0) }, (q) => { vys = Math.max(vys, q.z); return false; });
  assert.ok(vys < 1.2, `schod 0,5 m vůz nevystřelí (nejvýš ${vys.toFixed(2)} m)`);
});

test('zvuk: tón motoru roste s otáčkami, gumy kvílí jen ve smyku na pevném povrchu, šotolina šumí víc než asfalt', () => {
  const vuz = (o) => ({ n: 0.5, smyk: 0, spin: 0, vzduch: 0, brzdi: false, povrch: F.povrch('asfalt'), ...o });
  assert.ok(ZV.smes(vuz({ n: 0.9 }), 1, 30).hz > ZV.smes(vuz({ n: 0.3 }), 1, 30).hz);
  assert.ok(ZV.smes(vuz(), 1, 30).motor > ZV.smes(vuz(), 0, 30).motor && ZV.smes(vuz(), 1, 30).filtr > ZV.smes(vuz(), 0, 30).filtr, 's plynem je motor hlasitější a ostřejší');
  assert.equal(ZV.smes(vuz(), 1, 30).guma, 0);
  assert.ok(ZV.smes(vuz({ smyk: 0.5 }), 0, 20).guma > 0.2);
  assert.ok(ZV.smes(vuz({ brzdi: true }), 0, 20).guma > 0, 'ostré brzdění na asfaltu je slyšet');
  for (const o of [{ smyk: 0.5, povrch: F.povrch('sotolina') }, { smyk: 0.5, povrch: F.povrch('asfalt', { zima: 1 }) }, { smyk: 0.5, vzduch: 0.2 }]) assert.equal(ZV.smes(vuz(o), 0, 20).guma, 0);
  assert.equal(ZV.smes(vuz({ smyk: 0.5 }), 0, 2).guma, 0);
  assert.ok(ZV.smes(vuz({ povrch: F.povrch('sotolina') }), 1, 25).sum > 2 * ZV.smes(vuz(), 1, 25).sum);
  assert.equal(ZV.bezi(), false);                               // v Node zvuk není: nic se nespustí ani nespadne
  ZV.tik(vuz(), 1, 10); ZV.rana(1); ZV.pip(440, 100); ZV.stop();
});

test('kód trati do odkazu: tam a zpět, odmítne nesmysly', () => {
  const body = [[50.77128, 15.0587], [50.77327, 15.06181], [50.7699, 15.0401], [50.7701, 15.0403]];
  const k = T.kod(body, 3, true), d = T.dekod(k);
  assert.match(k, /^3o\.[0-9a-z.]+$/);                          // jen znaky, které přežijí v hashi adresy (žádné - ani @)
  assert.deepEqual(d, { kola: 3, okruh: true, body });
  assert.deepEqual(T.dekod(T.kod(body.slice(0, 2), 1, false)), { kola: 1, okruh: false, body: body.slice(0, 2) });
  for (const zle of ['', 'x', '1.', '1.a', '1.a.b.c', '99999.a.b.c.d', '1.a.b.c.d.<script>', '1.' + 'zzzzzzzz.'.repeat(4).slice(0, -1), null])
    assert.equal(T.dekod(zle), null, `má odmítnout ${JSON.stringify(zle)}`);
  assert.equal(T.dekod('2.' + Array(400).fill('1').join('.')), null);   // víc než 80 bodů
});

// malá síť: čtverec 200 × 200 m, uprostřed příčka, slepá ulice a lesní cesta
function sit() {
  const S = T.novaSit(), r = (c, ...p) => ({ c, w: p.map(([x, y]) => [x, y, 0]) });
  T.pridej(S, { roads: [r('residential', [0, 0], [200, 0]), r('residential', [200, 0], [200, 100], [200, 200]), r('residential', [200, 200], [0, 200]), r('residential', [0, 200], [0, 0]),
    r('service', [100, 0], [100, 200]), r('residential', [200, 100], [300, 100]), r('footway', [0, 0], [-50, -50])],
    walk: { l: [[[300, 100], [400, 100]], [[0, 0], [0, -80]]], c: ['t', 'f'], a: [[[40, 40], [60, 40], [60, 60], [40, 60]]] } });
  return S;
}
test('síť: přichycení k silnici, povrch pod bodem, nejkratší cesta a trasa bez slepých odboček', () => {
  const S = sit();
  assert.equal(T.prichyt(S, 50, 30, 40).y, 0);
  assert.equal(T.prichyt(S, 50, 60, 40), null);
  assert.equal(T.prichyt(S, 350, 104, 40).sg.typ, 'sotolina');
  assert.equal(T.prichyt(S, 250, 110, 40, 'sotolina'), null);
  assert.deepEqual([T.povrchV(S, 50, 1)[0], T.povrchV(S, 350, 100)[0], T.povrchV(S, 50, 50)[0], T.povrchV(S, 50, 20)[0], T.povrchV(S, -25, -25)[0]], ['asfalt', 'sotolina', 'dlazba', null, null]);
  assert.deepEqual([T.povrchV(S, 100, 50)[2], T.povrchV(S, 100, 1)[2], T.povrchV(S, 50, 50)[2]], [1.9, 3, 0], 'polovina šířky cesty: na křižovatce širší z cest, pěší plocha 0');
  const A = T.prichyt(S, 10, 0), B = T.prichyt(S, 190, 200);
  const c = T.cesta(S, A, B);
  assert.ok(Math.abs(T.delka(c) - 400) < 1, `nejkratší cesta ${T.delka(c).toFixed(0)} m`);   // obvodem; příčkou je to 380 m, ale účelová cesta je dražší
  assert.equal(T.cesta(S, A, T.prichyt(S, 5, 0)).length, 2);                                  // oba body na stejném úseku
  const S2 = sit(); T.pridej(S2, { roads: [{ c: 'residential', w: [[1000, 0, 0], [1100, 0, 0]] }] });
  assert.equal(T.cesta(S2, T.prichyt(S2, 10, 0), T.prichyt(S2, 1050, 0)), null);               // ostrov bez napojení
  assert.equal(T.trasa(S2, [T.prichyt(S2, 10, 0), T.prichyt(S2, 1050, 0)], false), null);
  // trať se neotáčí na místě: bod kliknutý kousek za křižovatkou (do 30 m) se vezme na křižovatce, bod hluboko ve slepé ulici uprostřed trati nejde
  const kousek = T.trasa(S, [T.prichyt(S, 200, 20), T.prichyt(S, 215, 100), T.prichyt(S, 200, 180)], false);
  assert.ok(kousek.every(([x]) => x <= 200.01) && Math.abs(T.delka(kousek) - 160) < 1, 'bez zajížďky za křižovatku');
  assert.equal(T.trasa(S, [T.prichyt(S, 200, 20), T.prichyt(S, 250, 100), T.prichyt(S, 200, 180)], false), null);
  assert.ok(T.cesta(S, T.prichyt(S, 100, 0), T.prichyt(S, 50, 0), { zad: T.prichyt(S, 100, 0).sg.a }).length > 2, 'bod za zády na stejném úseku: objet, ne couvnout');
  // okruh tam a zpět stejnou ulicí nejde: zpátky se jede jinudy, a když jinudy cesta není, okruh se neuzavře
  const zpetJinudy = T.trasa(S, [T.prichyt(S, 10, 0), T.prichyt(S, 190, 0)], true);
  assert.ok(zpetJinudy && T.delka(zpetJinudy) > 700, 'okruh ze dvou bodů na jedné ulici objede blok');
  assert.equal(T.trasa(S2, [T.prichyt(S2, 1010, 0), T.prichyt(S2, 1090, 0)], true), null);
  const okruh = T.trasa(S, [T.prichyt(S, 10, 0), T.prichyt(S, 200, 100), T.prichyt(S, 100, 200)], true);
  // okruh se startem ve slepé ulici: start se posune na křižovatku, v cíli není otočka na místě
  const zeSlepe = T.trasa(S, [T.prichyt(S, 250, 100), T.prichyt(S, 100, 200), T.prichyt(S, 100, 0)], true), k = zeSlepe.length - 1;
  assert.ok(zeSlepe.every(([x]) => x <= 200.01) && Math.hypot(zeSlepe[0][0] - 200, zeSlepe[0][1] - 100) < 0.5 && Math.hypot(zeSlepe[0][0] - zeSlepe[k][0], zeSlepe[0][1] - zeSlepe[k][1]) < 0.5, 'okruh začíná a končí na křižovatce');
  assert.ok(Math.abs(T.delka(okruh) - 800) < 2, `okruh ${T.delka(okruh).toFixed(0)} m`);
});

test('jízdní plocha: na mostě výška mostu, pod ním výška ulice, po vyjetí ze silnice plynule k terénu', () => {
  const S = T.novaSit();
  T.pridej(S, { roads: [{ c: 'residential', w: [[0, 0, 0], [200, 0, 0]] }, { c: 'residential', w: [[100, -100, 2], [100, -20, 6], [100, 20, 6], [100, 60, 7]] }] });   // ulice a most přes ni, most končí 7 m nad terénem
  assert.deepEqual([T.vyskaV(S, 100, 0, 0), T.vyskaV(S, 100, 0, 5), T.vyskaV(S, 50, 30, 0)], [0, 6, null]);
  const most = T.plocha(S, () => 0), vyska = []; for (let y = -100; y <= 300; y += 2) vyska.push(most.zem(100, y));
  assert.ok(Math.abs(vyska[50] - 6) < 0.3, `nad ulicí (y = 0) jede po mostě: ${vyska[50].toFixed(2)}`);
  assert.ok(vyska.every((z, i) => !i || Math.abs(z - vyska[i - 1]) < 0.25), 'bez schodu, ani na konci mostu (sklon nejvýš ~10 %)');
  assert.equal(T.plocha(S, () => 0).zem(100, 0), 0);            // bez předchozí výšky: ulice u terénu, ne most
  assert.ok(vyska[vyska.length - 1] < 1, 'za koncem silnice klesne k terénu');
  const ulice = T.plocha(S, () => 0); for (let x = 0; x <= 200; x += 2) assert.equal(ulice.zem(x, 0), 0);   // po ulici pod mostem zůstane dole
  const zTravy = T.plocha(S, () => 0), nahoru = []; for (let x = 80; x <= 100; x += 1) nahoru.push(zTravy.zem(x, -60)); for (let y = -59; y <= 15; y += 1) nahoru.push(zTravy.zem(100, y));   // z trávy na nájezd mostu (4 m nad terénem) a dál po něm
  assert.ok(nahoru[0] === 0 && Math.abs(nahoru[nahoru.length - 1] - 6) < 0.6 && nahoru.every((z, i) => !i || (z >= nahoru[i - 1] - 1e-9 && z - nahoru[i - 1] <= 0.2)), `z trávy na silnici plynule nahoru: ${nahoru.filter((z, i) => i % 8 === 0).map((z) => z.toFixed(1)).join(' ')}`);
  { const q = T.plocha(S, () => 0); for (let y = -100; y <= -40; y += 0.5) q.zem(100, y); assert.ok(Math.abs(q.sklon(100, -40, Math.PI / 2) - 0.05) < 0.005 && Math.abs(q.sklon(100, -40, -Math.PI / 2) + 0.05) < 0.005, 'stoupání ve směru přídě, při couvání opačné'); }
  const p = T.plocha(S, () => 0); p.nastav(6); assert.equal(p.zem(100, 0), 6); p.nastav(); assert.equal(p.zem(100, 0), 0);   // reset na most / bez výšky k terénu
});

test('trať: zahuštění, kola, průmět postupu jen v okně a rozpis zatáček', () => {
  const Tr = T.udelejTrat([[0, 0], [300, 0], [300, 300], [0, 300], [0, 0]], 2);
  assert.ok(Math.abs(Tr.lapL - 1200) < 12 && Math.abs(Tr.L - 2 * Tr.lapL) < 1e-6, `kolo ${Tr.lapL.toFixed(0)} m`);
  assert.ok(Tr.len.every((v, i) => !i || v > Tr.len[i - 1]), 'délky rostou');
  const b = T.bod(Tr, 150); assert.ok(Math.abs(b.x - 150) < 1 && Math.abs(b.hd) < 0.01);
  assert.ok(Math.abs(T.proj(Tr, 150, 3, 140).s - 150) < 1);
  assert.ok(T.proj(Tr, 150, 3, Tr.lapL + 140).s > Tr.lapL, 've druhém kole se postup nevrátí do prvního');
  assert.ok(T.proj(Tr, 0, 150, 100).d > 100, 'zkratka přes střed se nepočítá (bod trati mimo okno)');
  const R = T.rozpis(Tr);
  assert.equal(R.length, 7);                                    // 4 rohy × 2 kola, poslední roh je v cíli
  assert.ok(R.every((q) => q.smer === 'L' && q.st <= 2), 'čtverec proti směru hodin = samé ostré levé');
  const P = T.rozpis(T.udelejTrat([[0, 0], [300, 0], [300, -300]], 1));
  assert.deepEqual([P.length, P[0].smer], [1, 'P']);
  const obl = []; for (let a = 0; a <= 90; a += 3) obl.push([200 * Math.sin(a * Math.PI / 180), 200 - 200 * Math.cos(a * Math.PI / 180)]);
  const O = T.rozpis(T.udelejTrat([[-200, 0], ...obl, [200, 400]], 1));
  assert.deepEqual([O.length, O[0].smer, O[0].st], [1, 'L', 6]);  // oblouk o poloměru 200 m = rychlá levá
  assert.equal(T.rozpis(T.udelejTrat([[0, 0], [500, 0]], 1)).length, 0);
});

test('kontroly vlastní trati: mezičas v každém kliknutém bodě, ne u startu a cíle, bod vedle trati v nejbližším místě', () => {
  const Tr = T.udelejTrat([[0, 0], [400, 0], [400, 300], [0, 300], [0, 0]], 1), asi = (K, cil) => K.length === cil.length && K.every((q, i) => Math.abs(q - cil[i]) < 3);   // zaoblený roh trať o tři metry zkrátí
  const K = T.kontroly(Tr, [[10, 0], [200, 0], [215, 2], [400, 150], [420, 280], [0, 290], [0, 10]]);
  assert.ok(asi(K, [200, 547, 677, 1101]), `10 m za startem a 15 m za předchozí vynechá, 20 m vedle vezme: ${K.map(Math.round)}`);
  assert.ok(asi(T.kontroly(Tr, [[0, 150], [200, 0]]), [1241]), 'body jdou po trati za sebou: druhý už za prvním neleží');
  assert.deepEqual(T.kontroly(Tr, [[200, 150]]), []);                               // daleko od trati
});

test('odstup od soupeře: rozdíl času ve stejném místě trati, na startu a za místem, kam soupeř nedojel, nic', () => {
  const Tr = T.udelejTrat([[0, 0], [1000, 0]], 1), stopa = Array.from({ length: 300 }, (_, i) => [(i + 1) * 2, 0.5, 0]);   // soupeř jede 20 m/s, po 30 s stojí na 600 m; první vzorek stopy je z času 0,1 s
  const D = T.postup(Tr, stopa);
  assert.ok(Math.abs(D[99] - 200) < 0.01 && D[299] <= 600.01);
  const [za, j] = T.odstup(D, 200, 12, 0); assert.ok(Math.abs(za - 2) < 0.02, `hráč je na 200 m ve 12. vteřině, soupeř tam byl v 10.: ${za}`);
  assert.ok(Math.abs(T.odstup(D, 401, 18.05, j)[0] + 2) < 0.02, 'hráč vede o dvě vteřiny');
  assert.deepEqual([T.odstup(D, 10, 3, 0)[0], T.odstup(D, 700, 40, 0)[0]], [null, null]);
});
test('stopa soupeře: vyhlazení srovná rychlost mezi vzorky (záznam s nepřesným časem vzorků cukal), dráhu a stání nemění', () => {
  // jízda po čtvrtkruhu o poloměru 200 m stálou rychlostí 40 m/s, vzorky po 0,1 s zpožděné o 0–40 ms jako ve starých záznamech
  const R = 200, V = 40, st = [];
  for (let i = 0; i < 70; i++) { const t = (i + 1) / 10 + ((i * 7919) % 41) / 1000, a = V * t / R; st.push([R * Math.sin(a), R - R * Math.cos(a), a]); }
  for (let i = 0; i < 20; i++) st.push([...st[69]]);                       // 2 s stojí (návrat na trať)
  const rych = (s) => s.slice(1, 60).map((p, i) => Math.hypot(p[0] - s[i][0], p[1] - s[i][1]) * 10), rozptyl = (r) => Math.max(...r.slice(6)) - Math.min(...r.slice(6));
  const h = T.hladka(st);
  assert.equal(h.length, st.length);
  assert.ok(rozptyl(rych(st)) > 12, `syrová stopa kolísá o ${rozptyl(rych(st)).toFixed(1)} m/s`);
  assert.ok(rozptyl(rych(h)) < 3, `vyhlazená stopa kolísá o ${rozptyl(rych(h)).toFixed(1)} m/s`);
  for (const p of h.slice(0, 66)) assert.ok(Math.abs(Math.hypot(p[0], p[1] - R) - R) < 0.05, 'vyhlazený bod leží na původní dráze (zatáčka se neřeže)');
  assert.ok(Math.hypot(h[40][0] - R * Math.sin(V * 4.12 / R), h[40][1] - R + R * Math.cos(V * 4.12 / R)) < 0.5, 'vyhlazení stopu v čase neposouvá');
  assert.deepEqual(h[85].map((v) => +v.toFixed(3)), st[85].map((v) => +v.toFixed(3)), 'stojící vůz stojí na místě');
  assert.equal(T.hladka(st.slice(0, 2)).length, 2);
});
test('automatický jezdec projede ovál a na šotolině je pomalejší', () => {
  const w = []; for (let x = 0; x <= 300; x += 5) w.push([x, 0]);
  for (let a = -90; a <= 90; a += 8) w.push([300 + 30 * Math.cos(a * Math.PI / 180), 30 + 30 * Math.sin(a * Math.PI / 180)]);
  for (let x = 300; x >= 0; x -= 5) w.push([x, 60]);
  const Tr = T.udelejTrat(w, 1), a = F.projed(Tr, env('asfalt'), 0.8), g = F.projed(Tr, env('sotolina'), 0.8);
  assert.ok(a && g && a.t < g.t, `asfalt ${a && a.t} s, šotolina ${g && g.t} s`);
  assert.ok(a.mezi.length === 3 && a.mezi[0] < a.mezi[1] && a.mezi[2] < a.t);
  assert.ok(Math.abs(a.stopa.length - a.t * 10) <= 1, 'stopa po desetině vteřiny');
  assert.equal(F.projed(T.udelejTrat([[0, 0], [100, 0], [0, 1], [100, 2], [0, 3], [100, 4], [0, 5], [600, 5]], 1), { povrch: (x) => (x > 60 ? { mu: 0.01, crr: 0.01, typ: 'led' } : F.povrch('asfalt')) }, 1.5), null);   // nesjízdné (rozjede se a na ledu nezatočí): ztratí se, vrátí null
});

test('ukázková trať (priklady/rallye.json): platné id, body a kola jen na okruhu', () => {
  const d = JSON.parse(fs.readFileSync(path.join(ROOT, 'doplnky/rallye/priklady/rallye.json'), 'utf8'));
  assert.ok(d.trate.length >= 1);
  for (const t of d.trate) {
    assert.match(t.id, /^[a-z0-9-]{1,40}$/);
    assert.ok(t.body.length >= 2 && t.body.every((p) => Math.abs(p[0]) <= 90 && Math.abs(p[1]) <= 180), `${t.id}: body [lat, lon]`);
    assert.ok(t.okruh || (t.kola || 1) === 1, `${t.id}: víc kol jen na okruhu`);
    assert.deepEqual(T.dekod(T.kod(t.body, t.kola || 1, !!t.okruh)).body, t.body, `${t.id}: body projdou kódem odkazu`);
  }
});

// vzorový server: KV v paměti, požadavky jako od hry
const kv = () => { const m = new Map(); return { get: async (k, typ) => (m.has(k) ? (typ === 'json' ? JSON.parse(m.get(k)) : m.get(k)) : null), put: async (k, v) => { m.set(k, v); }, m }; };
const volej = async (env, akce, { trat, telo, origin } = {}) => {
  const url = `https://mapa.test/api/rallye/${akce}${trat ? `?trat=${trat}` : ''}`;
  const request = new Request(url, telo ? { method: 'POST', headers: { 'content-type': 'application/json', ...(origin ? { origin } : {}) }, body: JSON.stringify(telo) } : {});
  const r = await SRV.onRequest({ request, env, params: { akce } });
  return [r.status, await r.json()];
};
const zapis = (jmeno, t, dalsi = {}) => ({ trat: 'namesti-1', delka: 2160, jmeno, t, mezi: [t * 0.25, t * 0.5, t * 0.75], stopa: Array(Math.round(t * 10) * 3).fill(7), ...dalsi });

test('server: prázdná tabulka, zápis, jedno jméno = jeden řádek s lepším časem, přízrak nejrychlejší jízdy', async () => {
  const env = { RALLYE: kv() };
  assert.deepEqual(await volej(env, 'top', { trat: 'namesti-1' }), [200, { ok: true, top: [], duch: null }]);
  assert.equal((await volej(env, 'duch', { trat: 'namesti-1' }))[0], 404);
  let [st, j] = await volej(env, 'zapis', { telo: zapis('Petr', 100.5) });
  assert.deepEqual([st, j.ok, j.zlepseni, j.poradi, j.top.length, j.duch], [200, true, true, 1, 1, { j: 'Petr', t: 100.5 }]);
  [st, j] = await volej(env, 'zapis', { telo: zapis('Jana', 95.25) });
  assert.deepEqual([j.poradi, j.top.map((r) => r.j), j.duch.j], [1, ['Jana', 'Petr'], 'Jana']);
  [st, j] = await volej(env, 'zapis', { telo: zapis('PETR', 110) });           // horší čas pod stejným jménem (bez ohledu na velikost písmen) nic nepřepíše
  assert.deepEqual([j.zlepseni, j.nej, j.poradi, j.top.length], [false, 100.5, 2, 2]);
  [st, j] = await volej(env, 'zapis', { telo: zapis('Pétr', 90) });            // lepší čas (i bez ohledu na diakritiku) řádek přepíše a vezme přízrak
  assert.deepEqual([j.zlepseni, j.top.map((r) => [r.j, r.t]), j.duch], [true, [['Pétr', 90], ['Jana', 95.25]], { j: 'Pétr', t: 90 }]);
  const [, du] = await volej(env, 'duch', { trat: 'namesti-1' });
  assert.deepEqual([du.j, du.t, du.stopa.length], ['Pétr', 90, 2700]);
  assert.deepEqual(Object.keys(j.top[0]).sort(), ['d', 'j', 's', 't'], 'ven nejde klíč jména ani nic navíc');
  assert.match(j.top[0].d, /^\d{4}-\d\d-\d\d \d\d:\d\d:\d\d$/);
});

test('server: odmítne nesmysly (nemožný čas, mezičasy, stopa, jméno, cizí stránka) a jméno očistí', async () => {
  const env = { RALLYE: kv() };
  for (const [telo, text] of [[zapis('Petr', 30), /zajet nejde/], [zapis('Petr', 100, { mezi: [50, 40, 90] }), /Mezičasy/], [zapis('Petr', 100, { stopa: [1, 2, 3] }), /Záznam jízdy/],
    [zapis('?', 100), /Napište jméno/], [zapis('Petr', 100, { trat: 'Špatná trať' }), /tabulku nemá/], [zapis('Petr', 100, { delka: 5 }), /tabulku nemá/], [null, /Neplatný/]]) {
    const [st, j] = await volej(env, 'zapis', { telo: telo ?? 'x' });
    assert.equal(st, 400); assert.match(j.err, text);
  }
  assert.equal((await volej(env, 'zapis', { telo: zapis('Petr', 100), origin: 'https://jinde.test' }))[0], 403);
  assert.equal(env.RALLYE.m.size, 0, 'po odmítnutých zápisech je úložiště prázdné');
  assert.equal(SRV.cisteJmeno('  <b>Pe\u202etr</b>\n Novák-ml. dlouhéjménoooo '), 'b Pe tr b No');   // jen písmena, číslice, mezera a . _ -, nejvýš 12 znaků
  assert.equal((await volej({}, 'top', { trat: 'namesti-1' }))[0], 501, 'bez navázaného KV server řekne, že tabulka není zapnutá');
});

let chyb = 0;
for (const [jm, fn] of testy) {
  try { await fn(); console.log('  ok  ' + jm); }
  catch (e) { chyb++; console.log('  CHYBA  ' + jm + '\n        ' + String(e.message || e).split('\n').slice(0, 6).join('\n        ')); }
}
console.log(chyb ? `rallye: ${chyb} z ${testy.length} testů selhalo` : `rallye: všech ${testy.length} testů OK`);
process.exit(chyb ? 1 : 0);
