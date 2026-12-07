// výběr kresby stromu: render.html a prohlížeč musí mít stejnou funkci, jinak se auta schovávají za jiné stromy, než jsou v dlaždicích
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
const blok = (f) => { const s = readFileSync(new URL('../' + f, import.meta.url), 'utf8'); return s.slice(s.indexOf('// >>> výběr kresby stromu'), s.indexOf('// <<<')).split('\n').map((l) => l.trim()).join('\n'); };
const kod = blok('render.html');
assert.ok(kod.includes('function stromKresba'));
assert.equal(blok('web/js/82-stromy-u-cest.js'), kod, 'blok výběru kresby se v render.html a 82-stromy-u-cest.js liší');
const stromKresba = new Function(kod + '\nreturn stromKresba;')();
// atlas jako z rendereru: 9 druhů, sloty po řadě
let n = 0; const druhy = [[8, 13, 19], [7, 12, 17], [8, 13, 18], [10, 16, 23], [5, 8], [9, 15, 22], [9, 15, 22], [5, 14], [3]].map((H) => ({ H, s: H.map(() => [n++, n++, n++, n++]) }));
const A = { druhy }, kde = (sl) => druhy.findIndex((D) => D.s.flat().includes(sl));
const pocty = (e, t4, h = 14) => { const c = Array(9).fill(0); for (let i = 0; i < 4000; i++) { const x = (i % 63) * 7.31 - 200, y = Math.floor(i / 63) * 9.17 - 300, [sl, s, d] = stromKresba(A, [x, y, 0, h, t4, 0, ...(e < 0 ? [] : [e])], x, y); assert.equal(kde(sl), d); assert.ok(s >= 0.75 && s <= 1.3); c[d]++; } return c; };
for (const e of [-1, 0, 1, 2]) {                                 // -1 = scéna bez 7. pole
  const l = pocty(e, 0), j = pocty(e, 1);
  assert.equal(l.slice(4).reduce((a, b) => a + b), 0, 'listnáč vyšší než 10 m není ovocný strom ani jehličnan');
  assert.ok(l.slice(0, 4).every((c) => c > 0), 'všechny listnaté druhy se objeví');
  assert.equal(j[5] + j[6], 4000); assert.ok(j[5] > 0 && j[6] > j[5], 'smrků je víc než borovic');
  assert.equal(pocty(e, 2)[5], 4000, 'jehličnan 2 je borovice');
}
assert.ok(pocty(2, 0, 6)[4] > pocty(0, 0, 6)[4], 'ovocné stromy jsou v zahradě, ne v lese');
assert.ok(pocty(1, 0)[0] > pocty(0, 0)[0], 'u silnic převládá javor a lípa');
assert.equal(pocty(0, 3)[6], 4000, 'jehličnan 3 je smrk (scéna s borovicemi z dat)');
// přepis 1 -> 3 dělá render.html i overlay.py nad celou scénou čtverce; když jeden z nich chybí, auta se schovávají za jiné kresby
assert.match(readFileSync(new URL('../render.html', import.meta.url), 'utf8'), /T\.some\(\(t\) => t\[4\] === 2\)\) for \(const t of T\) if \(t\[4\] === 1\) t\[4\] = 3/);
assert.match(readFileSync(new URL('../overlay.py', import.meta.url), 'utf8'), /_bor = any\(t\[4\] == 2 for t in sc_\['trees'\]/);
assert.equal(stromKresba(A, [0, 0, 0, 2, 0, 1], 5, 5)[2], 8); assert.equal(stromKresba(A, [0, 0, 0, 9, 1, 3], 5, 5)[2], 7);   // křoví, sloupovitý
assert.deepEqual(stromKresba(A, [1, 2, 0, 14, 0, 0, 1], 1234.56, -987.65), stromKresba(A, [1, 2, 0, 14, 0, 0, 1], 1234.5600000001, -987.6499999999), 'zaokrouhlení souřadnic');
assert.equal(stromKresba(A, [0, 0, 0, 4, 0, 0, 0], 3, 3)[1], 0.75); assert.equal(druhy[stromKresba(A, [0, 0, 0, 30, 0, 0, 0], 3, 3)[2]].s.at(-1).includes(stromKresba(A, [0, 0, 0, 30, 0, 0, 0], 3, 3)[0]), true, 'vysoký strom bere největší kresbu');
console.log('OK: výběr kresby stromu (stejný blok v renderu a prohlížeči, druhy podle prostředí, borovice, zaokrouhlení)');
