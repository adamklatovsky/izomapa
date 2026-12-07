import fs from 'fs'; import assert from 'assert';
const src = fs.readFileSync('doplnky/nehody/nehody.js', 'utf8');
new Function(src);                                       // syntaxe celého souboru (zbytek testu zkouší jen výřez)
const { vyber, scena } = new Function(src.slice(src.indexOf('const rnd'), src.indexOf('// ---- kreslení')) + 'return { vyber, scena };')();
const dr = (d) => { const a = Array(10).fill(0); a[d] = 1; return a; };
const M = [[0, 0, 0.3, 1, 1, dr(3), 0, 0, ['2026']], [50, 9, 1.2, -1, 6, [0, 3, 1, 2, 0, 0, 0, 0, 0, 0], 2, 0, ['2026']], [-80, 4, 2, 1, 2, dr(1), 0, 0, ['2026']]];
const S0 = Math.floor(1.78e9 / 1800);
let sc = 0, cnt = [0, 0, 0];
for (let s = S0; s < S0 + 20000; s++) {
  const v = vyber(M, s, 1, 0.35, false);
  assert(v.length <= 1, 'víc míst než najednou');
  assert.deepStrictEqual(vyber(M, s, 1, 0.35, false), v, 'stejné okno, jiný výběr');
  if (v.length) { sc++; cnt[v[0]]++; }
  assert(vyber(M, s, 2, 0.35, false).length <= 2);
}
assert(Math.abs(sc / 20000 - 0.35) < 0.03, `četnost ${sc / 20000} místo 0,35`);
assert(cnt[1] > cnt[2] && cnt[2] > cnt[0], `váha podle počtu nehod ${cnt}`);
assert.deepStrictEqual(vyber(M, S0, 1, 0, true), [1, 2], '?nehody=1: místa s aspoň 2 nehodami');
assert.deepStrictEqual(vyber(M, S0, 1, 0, false), [], 'sance 0');
for (let s = S0; s < S0 + 500; s++) for (const m of M) {
  const S = scena(m, s), bour = S.vz.filter((q) => q[0] === 'bourane').length;
  assert(S.vz.some((q) => q[0] === 'policie'), 'bez policie');
  assert(bour === ([0, 1, 2, 7, 8].includes(S.druh) ? 2 : 1), `druh ${S.druh}, aut ${bour}`);
  assert(m[5][S.druh] > 0, 'druh, který na místě nebyl');
  if (!m[6]) assert(!S.vz.some((q) => q[0] === 'sanitka'), 'sanitka bez zraněných');
  for (const [, u, v] of [...S.vz, [0, ...S.troj], ...S.lide.map((q) => [0, ...q])]) assert(u >= -12 && u <= 9 && v >= 0 && v <= 3, `mimo pás ${u},${v}`);
}
console.log('nehody OK');
