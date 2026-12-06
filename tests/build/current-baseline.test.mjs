import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

// The 2026-11-15 baseline rotted because its numbers were typed by hand. The
// snapshot is regenerated instead, and this test pins only the stable subset, so
// ordinary edits (a workflow tweak, a rebuilt artifact) do not force a refresh
// while identity, counts and policy state can never drift unnoticed.

const repositoryRoot = fileURLToPath(new URL('../../', import.meta.url));
const read = (relative) => readFileSync(join(repositoryRoot, ...relative.split('/')), 'utf8');

const snapshot = JSON.parse(read('docs/engineering/CURRENT-BASELINE.json'));
const pkg = JSON.parse(read('package.json'));
const plugin = JSON.parse(read('plugin.json'));
const policy = JSON.parse(read('docs/engineering/PUBLICATION_POLICY.json'));
const assetLock = JSON.parse(read('scripts/assets-lock.json'));

test('the snapshot identity matches the current manifests', () => {
  assert.equal(snapshot.identity.packageName, pkg.name);
  assert.equal(snapshot.identity.pluginName, plugin.name);
  assert.equal(snapshot.identity.version, pkg.version);
  assert.equal(snapshot.identity.pluginVersion, plugin.version);
  assert.equal(snapshot.identity.minAppVersion, plugin.minAppVersion);
  assert.deepEqual(snapshot.identity.backends, plugin.backends);
  assert.deepEqual(snapshot.identity.frontends, plugin.frontends);
  assert.equal(snapshot.identity.disabledInPublish, plugin.disabledInPublish);
  assert.equal(snapshot.identity.bunLockWorkspaceName, pkg.name);
});

test('the snapshot asset counts match the lock', () => {
  const assets = assetLock.assets;
  assert.equal(snapshot.lock.assetCount, assets.length);
  assert.equal(snapshot.lock.fontCount, assets.filter((asset) => asset.path.startsWith('fonts/')).length);
  assert.equal(snapshot.lock.wasmCount, assets.filter((asset) => asset.path.endsWith('.wasm')).length);
  assert.equal(snapshot.lock.totalBytes, assets.reduce((sum, asset) => sum + asset.size, 0));
  assert.equal(snapshot.lock.assetLockSchemaVersion, assetLock.schemaVersion);
});

test('the snapshot policy state matches the published policy', () => {
  assert.equal(snapshot.policy.state, policy.state);
  assert.equal(snapshot.policy.publicReleaseApproved, policy.publicReleaseApproved);
  assert.equal(snapshot.policy.requiredTasks, policy.requiredTasks);
  assert.equal(snapshot.policy.acceptedTasks, policy.acceptedTasks);
  assert.deepEqual(snapshot.policy.openObligations, policy.openObligations);
  assert.equal(snapshot.policy.trustedPublisherConfigured, policy.trustedPublisherConfigured);
});

test('the snapshot records the identity facts a release reader needs', () => {
  const baseline = JSON.parse(read('docs/engineering/CURRENT-BASELINE.json'));
  const plugin = JSON.parse(read('plugin.json'));
  const pkg = JSON.parse(read('package.json'));
  // A reviewer pointed out that the display name and the licence were absent, so
  // "current baseline" could not answer two obvious release questions.
  assert.equal(baseline.identity.displayName, plugin.displayName.default);
  assert.equal(baseline.identity.displayNameZh, plugin.displayName['zh-CN']);
  assert.equal(baseline.identity.license, pkg.license);
});

test('the snapshot mirrors the policy fields a release reader needs', () => {
  const baseline = JSON.parse(read('docs/engineering/CURRENT-BASELINE.json'));
  const policy = JSON.parse(read('docs/engineering/PUBLICATION_POLICY.json'));
  assert.equal(baseline.policy.schemaVersion, policy.schemaVersion);
  assert.equal(baseline.policy.targetRepository, policy.targetRepository);
  assert.equal(baseline.policy.packageName, policy.packageName);
  assert.equal(baseline.policy.authorizationRecorded, true);
  assert.equal(baseline.policy.accountPrerequisites, policy.accountPrerequisites.length);
  assert.deepEqual(baseline.policy.publisherDecisionIds, policy.publisherDecisions.map((row) => row.id).sort());
});

test('the snapshot counts the shipped legal texts', () => {
  const baseline = JSON.parse(read('docs/engineering/CURRENT-BASELINE.json'));
  assert.ok(baseline.licenseTexts.files > 0);
  assert.ok(baseline.licenseTexts.declarativeTexts > 0);
  assert.equal(baseline.licenseTexts.declarativeNames.length, baseline.licenseTexts.declarativeTexts);
});
