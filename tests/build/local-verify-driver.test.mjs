import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

// The one-command driver is the thing a future maintainer will actually run, so a
// silently dropped step would be invisible: the command would still exit 0 while
// covering less than it claims. This pins the steps and the receipt it writes.

const repositoryRoot = fileURLToPath(new URL('../../', import.meta.url));
const source = readFileSync(join(repositoryRoot, 'scripts', 'test', 'local-verify.mjs'), 'utf8');

test('the driver still runs every step it advertises', () => {
  for (const step of [
    "run('strict-types'",
    "run('build-types'",
    "run('verify-assets'",
    "run('offline-build'",
    "run('check-abi'",
    "run('test-suite'",
    "run('compiler-smoke'",
    "run('capture-build'",
  ]) {
    assert.equal(source.includes(step), true, `missing step: ${step}`);
  }
});

test('the driver validates the build and stages the npm package', () => {
  assert.equal(source.includes('validateRelease({ root: dist'), true);
  assert.equal(source.includes('stageNpmPackage('), true);
  assert.equal(source.includes('verifyNpmStage('), true);
  assert.equal(source.includes('reconcileWithAssetLock('), true);
  assert.equal(source.includes("readFileSync(join(repo, 'scripts', 'assets-lock.json'))"), true, 'the bound lock bytes are read from the repository');
  // Packed production builds read the transport manifest from the validated dist
  // and hand its exact bytes to the reconciler; a raw build records that mode.
  assert.equal(source.includes('readAssetStorage(dist)'), true, 'the dist asset storage manifest is detected, not assumed');
  assert.match(source, /mode: 'packed'/);
  assert.match(source, /mode: 'raw'/);
  assert.equal(source.includes('assetStorage?.bytes'), true, 'the manifest bytes are the fifth reconcile argument');
  assert.equal(source.includes('assets: stagedReport.assetStorage'), true, 'the npm stage records the asset layout it verified');
  assert.equal(source.includes('assetsStorage: receipt.assetsStorage.mode'), true, 'the receipt records which asset storage mode was reconciled');
});

test('the driver keeps the two P0-only gates recorded as not run', () => {
  assert.equal(source.includes("step: 'scripts/test/ci-p0.mjs'"), true);
  assert.equal(source.includes("step: 'scripts/test/engine-capability-gate.mjs'"), true);
  assert.equal(source.includes('loopback-only'), true);
});

test('the driver never writes into the repository build outputs', () => {
  // The build and archive must stay in scratch space; the repo `dist/` and the
  // frozen `package.zip` are inputs other evidence depends on.
  // `dist` here is the workspace-bound variable; a literal would point at the repo.
  assert.equal(source.includes("TYPST_OUTPUT_DIR: 'dist'"), false);
  assert.equal(source.includes('TYPST_OUTPUT_DIR: "dist"'), false);
  assert.equal(source.includes("join(workspace, 'dist')"), true);
  assert.equal(source.includes("join(workspace, 'capture')"), true, 'the capture build needs its own archive directory');
  assert.equal(source.includes("join(workspace, 'local-verify.json')"), true, 'a consolidated receipt is written');
});

test('the driver refuses a reused workspace before it builds anything', () => {
  // Reusing a workspace used to fail late (at npm staging) after a full build; the
  // receipt and staged files could then mix two runs.
  assert.match(source, /workspace is not empty/);
  assert.match(source, /Refusing to reuse it/);
  const guard = source.indexOf('workspace is not empty');
  const build = source.indexOf("run('strict-types'");
  assert.ok(guard > 0 && build > guard, 'the guard must precede the first build step');
});
