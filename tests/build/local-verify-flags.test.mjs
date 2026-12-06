import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

// `--with-capability` is the only way a normal host can measure the real Worker
// runtime during the one-command flow. If the flag, its namespace handling or its
// notRun bookkeeping drifts, the receipt would silently claim less than it did.

const repositoryRoot = fileURLToPath(new URL('../../', import.meta.url));
const source = readFileSync(join(repositoryRoot, 'scripts', 'test', 'local-verify.mjs'), 'utf8');
const runbook = readFileSync(join(repositoryRoot, 'docs', 'engineering', 'RELEASE-RUNBOOK.md'), 'utf8');

test('the flag runs the capability gate inside a private namespace', () => {
  assert.match(source, /args\.includes\('--with-capability'\)/);
  assert.match(source, /'unshare'/);
  assert.match(source, /ip link set lo up/);
  assert.match(source, /engine-capability-gate\.mjs/);
});

test('without the flag the gate stays reported as not run, with the reason', () => {
  assert.match(source, /withCapability\s*\?\s*\[\]/);
  assert.match(source, /pass --with-capability to include it/);
  assert.match(source, /ci-p0\.mjs/);
});

test('the runbook documents how to get the capability matrix in one run', () => {
  assert.match(runbook, /--with-capability/);
});
