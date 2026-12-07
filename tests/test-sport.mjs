import fs from 'fs'; import assert from 'assert';
const src = fs.readFileSync('doplnky/sport/sport.js', 'utf8');
const { hra, stav } = new Function(src.slice(src.indexOf('const rnd'), src.indexOf('// ---- kreslení')) + 'return { hra, stav };')();
const H = [[0, 0, 0.4, 100, 64, 'fotbal'], [0, 0, 1.2, 40, 20, 'maly_fotbal'], [0, 0, -0.3, 23.77, 10.97, 'tenis'], [0, 0, 2, 16, 8, 'volejbal']];
let hraje = 0, mice = 0;
for (const [i, p] of H.entries()) for (let loc = 1.78e9; loc < 1.78e9 + 7 * 86400; loc += 1234.5) {
  const g = hra(p, i, loc, 'summer', true); assert(g, 's ?sport=1 se hraje vždy');
  const S = stav(p, g, loc); hraje++;
  for (const q of S.hr) assert(Math.abs(q[0]) <= p[3] / 2 + 1 && Math.abs(q[1]) <= p[4] / 2 + 1, `hráč mimo hřiště ${p[5]} ${q}`);
  if (S.mic) { mice++; assert(Math.abs(S.mic[0]) <= p[3] / 2 && Math.abs(S.mic[1]) <= p[4] / 2 && S.mic[2] >= 0, `míč mimo hřiště ${p[5]} ${S.mic}`); }
  assert.deepStrictEqual(stav(p, hra(p, i, loc, 'summer', true), loc), S, 'stejný čas, jiný stav');
}
assert(mice > hraje / 2, 'míč skoro nikde');
const g = hra(H[0], 0, 1.78e9, 'summer', true), n = stav(H[0], g, 1.78e9).hr.length;
assert(n === 2 * g.n + (g.zapas ? 1 : 0), 'počet hráčů');
// rozvrh: v noci nikdo, v zimě (zasněžené dlaždice) nikdo, fotbal přes den aspoň někdy
const noc = (h) => 1.78e9 - (1.78e9 % 86400) + h * 3600;
for (let d = 0; d < 60; d++) { assert(!hra(H[0], 0, noc(2) + d * 86400, 'summer', false), 'fotbal ve 2 h'); assert(!hra(H[3], 3, noc(15) + d * 86400, 'winter', false), 'volejbal v zimě'); assert(!hra(H[0], 0, noc(15) + d * 86400, 'winter', false), 'fotbal v zimě (sníh)'); }
assert(Array.from({ length: 60 }, (_, d) => hra(H[0], 0, noc(17) + d * 86400, 'summer', false)).some(Boolean), 'fotbal se nikdy nehraje');
console.log('sport OK');
// dresy klubu (7. pole hřiště): trénink v obou sadách klubu, zápas domácí v klubových
const KL = [['#2f6fd1', '#2f6fd1'], ['#f2c230', '#2f6fd1']], pk = [...H[0], KL];
for (let loc = 1.78e9; loc < 1.78e9 + 86400; loc += 1800) {
  const gk = hra(pk, 0, loc, 'summer', true);
  assert.deepStrictEqual(gk.dres[0], KL[0], 'domácí v dresech klubu');
  if (!gk.zapas) assert.deepStrictEqual(gk.dres[1], KL[1], 'trénink v druhé sadě klubu');
}
console.log('sport dresy klubu OK');
// sance: o víkendu odpoledne hraje fotbal zhruba na pětině hřišť, sance 0 = nikdy, vlastní sance se použije
{
  const sob = 1.78e9 - (1.78e9 % 86400) + ((5 - ((Math.floor(1.78e9 / 86400) + 3) % 7) + 7) % 7) * 86400 + 14 * 3600;   // sobota 14 h
  const podil = (s) => Array.from({ length: 400 }, (_, i) => hra(H[0], i, sob, 'summer', false, s)).filter(Boolean).length / 400;
  const v = podil(undefined); assert(v > 0.12 && v < 0.28, `fotbal v sobotu ${v}`);
  assert.strictEqual(podil({ fotbal: 0 }), 0, 'sance 0');
  assert(podil({ fotbal: 0.6 }) > 0.45, 'vlastní sance');
  console.log('sport sance OK');
}
