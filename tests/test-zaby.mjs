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
  const draw = { fillRect() {}, translate() {}, scale() {} };
  const api = {
    registerPlugin(id, p) { assert.equal(id, 'zaby'); plugin = p; },
    getPluginData() { return data; }, gz() { return 0; },
    toImg(x, y, z) { return [x, y - z * 10]; },
    onFrame(f) { frame = f; return () => { off++; frame = null; }; },
    occluded() { return hidden; }, drawOccluded() { count++; }, addTrees() { trees++; },
  };
  const warnings = [];
  vm.runInNewContext(source, {
    window: { Izomapa: api }, AbortController, Date, Math,
    document: { createElement() { return { getContext: () => draw }; }, getElementById() { return { checked }; } },
    fetch: (...args) => { fetches++; return fetchImpl(...args); },
    console: { warn: (...args) => warnings.push(args) },
  });
  plugin.onInit();
  const view = { season: 'summer', night: 0, sx: 1, eco: false, vis: () => visible };
  const run = (extra = {}) => { count = 0; frame?.({}, { ...view, ...extra }); return count; };
  return { plugin, run, warnings, setVisible(v) { visible = v; }, setHidden(v) { hidden = v; },
    setChecked(v) { checked = v; }, get fetches() { return fetches; }, get trees() { return trees; }, get off() { return off; } };
}
const data = { mista: [[0, 0], [5, 5], [10, 10]], st: [], stromy: {} };
const h = await harness(data, () => { throw Error('unexpected fetch'); });
assert.equal(h.run(), 3);
assert.equal(h.run({ season: 'winter' }), 0);
assert.equal(h.run({ snowy: true }), 0);
assert.equal(h.run({ sx: 0.1 }), 0);
assert.equal(h.run({ eco: true }), 1);
h.setChecked(false); assert.equal(h.run(), 0); h.setChecked(true);
h.setVisible(false); assert.equal(h.run(), 0); h.setVisible(true);
h.setHidden(true); assert.equal(h.run(), 0); h.setHidden(false);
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
console.log('zaby OK: bezpečný pohyb, zimní/zoom/vrstvové brány, zakrytí, lazy stromy a lifecycle');
