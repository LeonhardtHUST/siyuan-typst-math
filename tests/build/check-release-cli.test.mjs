import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArguments } from '../../scripts/check-release.mjs';

// The release gate is run against a candidate outside the repository, which needs a
// separate source root. Without the flag the gate looks for licence files inside the
// candidate and reports a wall of ENOENT that has nothing to do with the build.

const repositoryRoot = fileURLToPath(new URL('../../', import.meta.url));

test('the gate accepts an explicit source root', () => {
  const options = parseArguments(['--root', '/tmp/cand/dist', '--source-root', '/repo', '--archive', '/tmp/cand/package.zip']);
  assert.equal(options.root, '/tmp/cand/dist');
  assert.equal(options.sourceRoot, '/repo');
  assert.equal(options.archivePath, '/tmp/cand/package.zip');
});

test('the flag needs a value like every other option', () => {
  assert.throws(() => parseArguments(['--source-root']), /requires a value/);
  assert.throws(() => parseArguments(['--source-root', '--json']), /requires a value/);
});

test('the runbook documents the flag it needs', () => {
  const runbook = readFileSync(join(repositoryRoot, 'docs', 'engineering', 'RELEASE-RUNBOOK.md'), 'utf8');
  assert.match(runbook, /--source-root \./);
  assert.match(runbook, /ENOENT/);
});
