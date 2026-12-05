import assert from 'node:assert/strict';
import { spustProhlizec, identitaProhlizece } from '../nastroje/prohlizec.mjs';

const missing = new Error("browserType.launch: Executable doesn't exist at C:\\missing\\chrome.exe\nInstall browsers.");
const browser = { version: () => '159.0' };
const options = { args: ['--use-angle=d3d11', '--enable-gpu'], headless: true, timeout: 1000 };
const stub = (...results) => {
  const calls = [];
  return { calls, async launch(value) {
    calls.push(value);
    const result = results.shift();
    if (result instanceof Error) throw result;
    return result;
  } };
};

const normal = stub(browser);
assert.equal(await spustProhlizec(options, normal), browser);
assert.deepEqual(normal.calls, [options]);
assert.deepEqual(identitaProhlizece(browser), { prohlizec: 'chromium', verze: '159.0' });

for (const original of [options, { ...options, executablePath: '/custom/chrome' }]) {
  const failure = original.executablePath ? new Error("browserType.launch: Failed to launch chromium because executable doesn't exist at /custom/chrome") : missing;
  const fallback = stub(failure, browser);
  assert.equal(await spustProhlizec(original, fallback), browser);
  assert.deepEqual(fallback.calls, [original, { ...options, channel: 'msedge' }]);
  assert.deepEqual(identitaProhlizece(browser), { prohlizec: 'msedge', verze: '159.0' });
  assert.equal(original.executablePath, original === options ? undefined : '/custom/chrome');
}
const custom = stub(browser);
await spustProhlizec({ executablePath: '/custom/chrome' }, custom);
assert.equal(identitaProhlizece(browser).prohlizec, '/custom/chrome');

const edgeError = new Error('Chromium distribution msedge is not found');
const unavailable = stub(missing, edgeError);
await assert.rejects(spustProhlizec(options, unavailable), (error) => {
  assert.ok(error instanceof AggregateError);
  assert.deepEqual(error.errors, [missing, edgeError]);
  assert.match(error.message, /npx playwright install chromium/);
  return true;
});
assert.equal(unavailable.calls.length, 2);

for (const error of [new Error('browserType.launch: Target page, context or browser has been closed'), new Error('spawn EACCES')]) {
  const failed = stub(error);
  await assert.rejects(spustProhlizec(options, failed), (caught) => caught === error);
  assert.equal(failed.calls.length, 1);
}
const explicitChannel = stub(missing);
await assert.rejects(spustProhlizec({ channel: 'chrome' }, explicitChannel), (error) => error === missing);
assert.equal(explicitChannel.calls.length, 1);
console.log('OK: Chromium preference, Edge fallback, launch options and error propagation');
