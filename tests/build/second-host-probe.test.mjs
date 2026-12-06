import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

// The second-host probe is the only part of host verification that can run without
// a browser. It must keep checking the contract the plugin actually depends on, and
// the runbook must keep saying which part stays browser-side.

const repositoryRoot = fileURLToPath(new URL('../../', import.meta.url));
const source = readFileSync(join(repositoryRoot, 'scripts', 'test', 'second-host-kernel-probe.mjs'), 'utf8');
const runbook = readFileSync(join(repositoryRoot, 'docs', 'engineering', 'RELEASE-RUNBOOK.md'), 'utf8');

test('the probe checks the missing-file contract and a document round trip', () => {
  assert.match(source, /\/api\/system\/version/);
  assert.match(source, /\/api\/file\/getFile/);
  assert.match(source, /status === 202 && missing\.parsed\?\.code === 404/);
  assert.match(source, /\/api\/filetree\/createDocWithMd/);
  assert.match(source, /read-back-contains-formula/);
});

test('the runbook keeps the browser-side part explicit', () => {
  assert.match(runbook, /second-host-kernel-probe\.mjs/);
  assert.match(runbook, /data-render-typst/);
  assert.match(runbook, /浏览器侧/);
  assert.match(runbook, /安全上下文/);
});
