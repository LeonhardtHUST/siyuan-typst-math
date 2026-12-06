import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

// The mutation script edits tracked sources, so its own safety properties matter:
// it must restore in a `finally`, verify the restore by hash, and stay out of the
// unit suite. These assertions keep those properties from being edited away.

const repositoryRoot = fileURLToPath(new URL('../../', import.meta.url));
const source = readFileSync(join(repositoryRoot, 'scripts', 'test', 'mutation-check.mjs'), 'utf8');

test('the mutation script restores before it reports', () => {
  assert.equal(source.includes('} finally {'), true, 'restore must run even when the guard throws');
  assert.equal(source.includes('copyFileSync(backup, target)'), true);
  assert.equal(source.includes('if (restoredSha !== originalSha)'), true, 'a failed restore must abort loudly');
  assert.equal(source.includes('process.exit(3)'), true);
});

test('mutations are refused when the source no longer matches', () => {
  assert.equal(source.includes("original.split(mutation.from).length !== 2"), true, 'a moved source must not be "mutated" silently');
});

test('the script is manual-only and lists its mutations by default', () => {
  assert.equal(source.includes("argv.includes('--run')"), true);
  assert.equal(source.includes("console.log('Mutations (pass --run to apply them):')"), true);
  assert.equal(source.includes('node scripts/test/mutation-check.mjs'), true, 'its usage is documented in the header');
});
