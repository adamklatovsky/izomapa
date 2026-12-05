import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';

const warning = 'Playwright: Chromium chybi, zkousim Microsoft Edge.';
const diagnostic = 'Chromium missing; Edge missing; npx playwright install chromium';
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'izo-render-logs-'));
try {
  for (const dir of ['bin', 'build', 'pamatky', '.venv/Scripts']) fs.mkdirSync(path.join(root, dir), { recursive: true });
  fs.writeFileSync(path.join(root, '.venv/Scripts/activate'), '');
  for (const script of ['render_chunk.sh', 'render_ctverec.sh', 'pamatky/render_mapa.sh']) {
    const target = path.join(root, script);
    fs.copyFileSync(new URL('../' + script, import.meta.url), target);
    fs.chmodSync(target, 0o755);
  }
  fs.writeFileSync(path.join(root, 'bin/node'), `#!/bin/sh
if [ "$FAIL_RENDER" = 1 ]; then
  echo '${diagnostic}' >&2
  i=0; while [ "$i" -lt 40 ]; do echo "stack $i" >&2; i=$((i + 1)); done
  exit 1
fi
echo '${warning}' >&2
echo 'dlaždice 0,0'
`);
  fs.writeFileSync(path.join(root, 'bin/python'), `#!/bin/sh
if [ "$1" = nastroje/otisk.py ]; then
  if [ "$FAIL_PROBE" = 1 ]; then
    echo '${diagnostic}' >&2
    i=0; while [ "$i" -lt 40 ]; do echo "stack $i" >&2; i=$((i + 1)); done
    exit 1
  fi
  echo '${warning}' >&2
  echo "\${BROWSER_FINGERPRINT:-current-browser-fingerprint}"
fi
`);
  for (const cmd of ['node', 'python']) fs.chmodSync(path.join(root, 'bin', cmd), 0o755);
  const run = (script, args = [], extra = {}) => spawnSync('sh', [script, ...args], {
    cwd: root, encoding: 'utf8',
    env: { ...process.env, PATH: path.join(root, 'bin') + path.delimiter + process.env.PATH, ...extra },
  });
  const output = (r) => r.stdout + r.stderr;
  for (const season of ['summer', 'lights', 'xmas_winter']) {
    const success = run('render_chunk.sh', ['0,0', season]);
    assert.equal(success.status, 0, output(success));
    assert.ok(success.stderr.includes(warning));
    const failed = run('render_chunk.sh', ['0,0', season], { FAIL_RENDER: '1' });
    assert.equal(failed.status, 1, output(failed));
    assert.ok(failed.stderr.includes(diagnostic), 'error cause before the stack is preserved');
    assert.ok(failed.stderr.includes('stack 39'));
  }
  const chunk = run('render_ctverec.sh', ['0,0']);
  assert.equal(chunk.status, 0, output(chunk));
  assert.ok(chunk.stderr.includes(warning), 'warning survives the outer log redirection');
  fs.mkdirSync(path.join(root, 'site/tiles/summer'), { recursive: true });
  const skipped = run('render_ctverec.sh', ['0,0']);
  assert.equal(skipped.status, 0, output(skipped));
  assert.ok(skipped.stdout.includes('beze změny'));
  assert.ok(skipped.stderr.includes(warning), 'browser probe warning is visible for unchanged chunks');
  const switched = run('render_ctverec.sh', ['0,0'], { BROWSER_FINGERPRINT: 'new-browser-fingerprint' });
  assert.equal(switched.status, 0, output(switched));
  assert.ok(switched.stdout.includes('hotovo 0,0'), 'changing the browser rerenders the chunk');
  assert.equal(fs.readFileSync(path.join(root, 'build/otisk_renderu'), 'utf8').trim(), 'new-browser-fingerprint');
  const failedProbe = run('render_ctverec.sh', ['0,0'], { FAIL_PROBE: '1' });
  assert.equal(failedProbe.status, 1, output(failedProbe));
  assert.ok(failedProbe.stderr.includes(diagnostic), 'fingerprint probe errors are not hidden');
  fs.rmSync(path.join(root, 'build/otisk_renderu'));
  const failedChunk = run('render_ctverec.sh', ['0,0'], { FAIL_RENDER: '1' });
  assert.equal(failedChunk.status, 1, output(failedChunk));
  assert.ok(failedChunk.stderr.includes(diagnostic), 'failure survives both redirected logs');
  const failedLandmark = run('pamatky/render_mapa.sh', [], { PRED_PO: 'vse', CTVERCE: '0,0', FAIL_RENDER: '1' });
  assert.equal(failedLandmark.status, 1, output(failedLandmark));
  assert.ok(failedLandmark.stderr.includes(diagnostic));
  const landmark = run('pamatky/render_mapa.sh', [], { PRED_PO: 'vse', CTVERCE: '0,0' });
  assert.equal(landmark.status, 0, output(landmark));
  assert.ok(landmark.stderr.includes(warning));
} finally {
  fs.rmSync(root, { recursive: true, force: true });
}
console.log('OK: browser warnings and full errors survive render and landmark log wrappers');
