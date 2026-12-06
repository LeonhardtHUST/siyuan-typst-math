import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

// The drill is a receipt-producing script, so it must stay runnable and must keep
// declaring what it does not cover — otherwise a format-level drill could be read
// as a host drill.

const repositoryRoot = fileURLToPath(new URL('../../', import.meta.url));

test('the format-level drill runs and passes', () => {
  const result = spawnSync(process.execPath, ['scripts/test/upgrade-rollback-drill.mjs', '--json'], {
    cwd: repositoryRoot, encoding: 'utf8',
  });
  assert.equal(result.status, 0, result.stderr);
  const receipt = JSON.parse(result.stdout);
  assert.equal(receipt.passed, true);
  assert.match(receipt.scope, /format level only/);
  assert.equal(receipt.steps.length, 7);
  for (const id of ['upgrade-migrates', 'save-writes-current-version', 'restore-old-bytes-loads', 'unknown-higher-version-refused', 'pre-upgrade-backup-restores']) {
    assert.equal(receipt.steps.some((step) => step.id === id && step.ok === true), true, `missing passing step: ${id}`);
  }
});

test('the drill keeps its own limits in the receipt', () => {
  const result = spawnSync(process.execPath, ['scripts/test/upgrade-rollback-drill.mjs', '--json'], {
    cwd: repositoryRoot, encoding: 'utf8',
  });
  const receipt = JSON.parse(result.stdout);
  assert.equal(receipt.notCovered.length >= 3, true);
  assert.equal(receipt.notCovered.some((entry) => /previous plugin version/.test(entry)), true);
});
