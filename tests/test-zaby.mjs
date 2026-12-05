import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const source = fs.readFileSync('doplnky/zaby/zaby.js', 'utf8');
const pose = Function(source.slice(source.indexOf('const pose'), source.indexOf('const sprite')) + 'return pose;')();
let jumps = 0;
for (let i = 0; i < 64; i++) for (let t = -30; t < 90; t += 0.07) {
  const p = pose([10, 20], i, t);
  assert(Math.hypot(p[0] - 10, p[1] - 20) <= 0.600001);
  assert(p[2] >= 0 && p[2] <= 0.250001);
  if (p[3]) jumps++;
  assert.deepEqual(p, pose([10, 20], i, t));
  const later = pose([10, 20], i, t + 0.001);
  assert(Math.hypot(p[0] - later[0], p[1] - later[1]) < 0.002, 'teleport mezi fázemi');
}
assert(jumps > 0);

async function harness(data, fetchImpl) {
  let plugin, frame, count = 0, off = 0, hidden = false, visible = true, checked = true, fetches = 0, trees = 0;
  let seconds = 6, revision = 0, crops = 0, positions = [];
  const draw = { fillRect() {}, translate() {}, scale() {} };
  const api = {
    registerPlugin(id, p) { assert.equal(id, 'zaby'); plugin = p; },
    getPluginData() { return data; }, gz() { return 0; },
    toImg(x, y, z) { return [x, y - z * 10]; },
    onFrame(f) { frame = f; return () => { off++; frame = null; }; },
    getOcclusionRevision() { return revision; },
    drawOccluded(img, ix, iy, iw, ih, x, y, z, view, out) { crops++; out.hidden = hidden; },
    addTrees() { trees++; revision++; },
  };
  const warnings = [];
  vm.runInNewContext(source, {
    window: { Izomapa: api }, AbortController, Date: { now: () => seconds * 1000 }, Math,
    document: { createElement() { return { getContext: () => draw }; }, getElementById() { return { checked }; } },
    fetch: (...args) => { fetches++; return fetchImpl(...args); },
    console: { warn: (...args) => warnings.push(args) },
  });
  plugin.onInit();
  const view = { season: 'summer', night: 0, sx: 1, ox: 0, oy: 0, eco: false, vis: () => visible };
  const run = (extra = {}, frames = 3) => {
    for (let i = 0; i < frames; i++) {
      count = 0; positions = [];
      frame?.({ drawImage(img, x, y) { positions.push([x, y]); if (!img.hidden) count++; } }, { ...view, ...extra });
    }
    return count;
  };
  return { plugin, run, warnings, setVisible(v) { visible = v; }, setHidden(v) { hidden = v; },
    setChecked(v) { checked = v; }, setTime(v) { seconds = v; }, invalidate() { revision++; },
    get positions() { return positions; }, get crops() { return crops; },
    get fetches() { return fetches; }, get trees() { return trees; }, get off() { return off; } };
}
const data = { mista: [[0, 0], [5, 5], [10, 10]], st: [], stromy: {} };
const h = await harness(data, () => { throw Error('unexpected fetch'); });
h.run(); h.run();
assert.equal(h.run(), 3);
assert.equal(h.run({ season: 'winter' }), 0);
assert.equal(h.run({ snowy: true }), 0);
assert.equal(h.run({ sx: 0.1 }), 0);
assert.equal(h.run({ eco: true }), 1);
h.setChecked(false); assert.equal(h.run(), 0); h.setChecked(true);
h.setVisible(false); assert.equal(h.run(), 0); h.setVisible(true);
h.setHidden(true); h.invalidate(); h.run(); h.run(); assert.equal(h.run(), 0); h.setHidden(false);
h.plugin.onDestroy(); assert.equal(h.off, 1); assert.equal(h.run(), 0);

const withTrees = { mista: [[0, 0]], st: [['0_0']], stromy: { '0_0': 'hash' } };
const k = await harness(withTrees, async () => ({ ok: true, json: async () => [[0, 0, 0, 5, 0, 0]] }));
assert.equal(k.run({ sx: 0.1 }), 0); assert.equal(k.fetches, 0);
k.setVisible(false); k.run(); assert.equal(k.fetches, 0); k.setVisible(true);
assert.equal(k.run(), 0);
await new Promise((r) => setImmediate(r));
assert.equal(k.run(), 1); assert.equal(k.fetches, 1); assert.equal(k.trees, 1);
const fail = await harness(withTrees, async () => ({ ok: false, status: 404 }));
fail.run(); await new Promise((r) => setImmediate(r));
assert.equal(fail.run(), 0); assert.equal(fail.fetches, 1); assert.equal(fail.warnings.length, 1);
let resolve;
const cancelled = await harness(withTrees, () => new Promise((r) => { resolve = r; }));
cancelled.run(); cancelled.plugin.onDestroy();
resolve({ ok: true, json: async () => [] });
await new Promise((r) => setImmediate(r));
assert.equal(cancelled.trees, 0);
const cached = await harness({ mista: [[0, 0]] }, () => { throw Error('unexpected fetch'); });
cached.run(); assert.equal(cached.crops, 1);
cached.setTime(6.5); cached.run(); cached.run({ ox: 100, oy: 50 });
assert.equal(cached.crops, 1, 'stojící žába ani posun neopakuje ořez');
cached.invalidate(); cached.run(); assert.equal(cached.crops, 2, 'nová zakrývací data obnoví ořez');
cached.run({ sx: 2 }); assert.equal(cached.crops, 3, 'zoom obnoví ořez');
cached.run({ sx: 2, season: 'autumn' }); assert.equal(cached.crops, 4);
cached.setTime(9); cached.run({ sx: 2, season: 'autumn' }); assert.equal(cached.crops, 5, 'periodická obnova');
cached.setTime(13.2); cached.run(); cached.setTime(13.3); cached.run();
assert.equal(cached.crops, 7, 'pohybující se žába obnovuje ořez');
cached.run({}, 1);
const previousPosition = cached.positions;
cached.setTime(13.4); cached.run({}, 1);
assert.equal(cached.crops, 7);
assert.deepEqual(cached.positions, previousPosition, 'čekající ořez zůstává na pozici, pro kterou byl vytvořen');
const budget = await harness({ mista: Array.from({ length: 64 }, (_, i) => [i * 4, 0]) }, () => {});
for (let i = 0; i < 192; i++) {
  const before = budget.crops;
  budget.run({}, 1);
  assert.equal(budget.crops - before, i % 3 === 0 ? 1 : 0, 'nejvýš jeden nový ořez za tři snímky');
}
assert.equal(budget.run(), 64, 'všechna místa dostanou ořez bez hladovění');
assert.equal(budget.crops, 64);
budget.invalidate();
assert.equal(budget.run(), 1, 'staré ořezy se po změně dat nesmí kreslit');

// Skutečný veřejný wrapper: starý režim kreslí do mapy, nový do zadaného plátna.
const apiSource = fs.readFileSync('web/js/90-doplnky-api.js', 'utf8');
const cropSource = apiSource.slice(apiSource.indexOf('getOcclusionRevision:'), apiSource.indexOf('// plocha ležící'));
const calls = [], outputContext = {}, output = { getContext: () => outputContext };
const cropApi = Function('drawBehindTrees', 'occlusionRevision', `return { ${cropSource} };`)((...args) => calls.push(args), 7);
const view = { sx: 2, ox: 100, oy: 200 };
cropApi.drawOccluded('sprite', 10, 20, 5, 6, 1, 2, 3, view);
assert.deepEqual(calls[0], ['sprite', 10, 20, 5, 6, 1, 2, 3, 2, 100, 200]);
cropApi.drawOccluded('sprite', 10, 20, 5, 6, 1, 2, 3, view, output);
assert.equal(output.width, 10); assert.equal(output.height, 12);
assert.equal(outputContext.imageSmoothingEnabled, false);
assert.deepEqual(calls[1], ['sprite', 10, 20, 5, 6, 1, 2, 3, 2, -20, -40, null, outputContext]);
// addTrees invaliduje i při přidání do existující buňky, ne jen při růstu mapy.
const addSource = apiSource.slice(apiSource.indexOf('addTrees(list)'), apiSource.indexOf('// postava jako chodci'));
const treeApi = Function('TG', 'tgk', `let occlusionRevision=0; return { getOcclusionRevision:()=>occlusionRevision, ${addSource} };`)(new Map(), () => 0);
treeApi.addTrees([[0, 0, 0, 5, 0, 0]]); assert.equal(treeApi.getOcclusionRevision(), 1);
treeApi.addTrees([[1, 1, 0, 5, 0, 0]]); assert.equal(treeApi.getOcclusionRevision(), 2);
treeApi.addTrees([[1, 1, 0, 5, 0, 0]]); assert.equal(treeApi.getOcclusionRevision(), 2);
console.log('zaby OK: bezpečný pohyb, zimní/zoom/vrstvové brány, zakrytí, lazy stromy a lifecycle');
