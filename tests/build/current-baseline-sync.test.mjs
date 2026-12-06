import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

// A snapshot that says "this is the tree" rots the moment the tree moves. The
// generator has a --check mode that recomputes every field; running it here means
// the file can never drift silently — an ordinary edit that invalidates it turns
// the suite red with a one-line fix ("run the generator").

const repositoryRoot = fileURLToPath(new URL('../../', import.meta.url));

test('CURRENT-BASELINE.json matches the tree', () => {
  const result = spawnSync(process.execPath, ['scripts/build-engineering-baseline.mjs', '--check'], {
    cwd: repositoryRoot, encoding: 'utf8',
  });
  assert.equal(result.status, 0, `${result.stdout}${result.stderr}`);
  assert.match(result.stdout, /matches the tree/);
});
