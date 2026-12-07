import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

import {
  classifyRemoteStatus,
  planRelease,
  validateExistingTag,
} from '../../scripts/publication/release-plan.mjs';

const PACKAGE = 'siyuan-typst-math';
const REPOSITORY = 'LeonhardtHUST/siyuan-typst-math';
const REPOSITORY_URL = `https://github.com/${REPOSITORY}`;
const SHA = 'a'.repeat(40);
const SHA_64 = 'b'.repeat(64);
const ZERO = '0'.repeat(40);
const ZERO_64 = '0'.repeat(64);
const MAIN_REF = 'refs/heads/main';
const SCRIPT = fileURLToPath(new URL('../../scripts/publication/release-plan.mjs', import.meta.url));
const POLICY_PATH = fileURLToPath(new URL('../../docs/engineering/PUBLICATION_POLICY.json', import.meta.url));
const EXECUTION_LEDGER_PATH = fileURLToPath(new URL('../../docs/engineering/EXECUTION_STATE.md', import.meta.url));

const makePackage = (version = '0.2.0', overrides = {}) => ({
  name: PACKAGE,
  version,
  repository: REPOSITORY_URL,
  ...overrides,
});

const makePlugin = (version = '0.2.0', overrides = {}) => ({
  name: PACKAGE,
  version,
  url: REPOSITORY_URL,
  ...overrides,
});

const pushEvent = (overrides = {}) => ({
  name: 'push',
  repository: REPOSITORY,
  ref: MAIN_REF,
  before: SHA,
  sha: SHA,
  ...overrides,
});

const manualEvent = (overrides = {}) => ({
  name: 'workflow_dispatch',
  repository: REPOSITORY,
  ref: MAIN_REF,
  sha: SHA,
  requestedPublish: true,
  requestedTag: 'v0.2.0',
  ...overrides,
});

const prEvent = (overrides = {}) => ({
  name: 'pull_request',
  repository: REPOSITORY,
  ref: 'refs/pull/7/merge',
  sha: SHA,
  ...overrides,
});

// Future "everything green" policy exists only in this unit fixture.
const greenPolicy = (overrides = {}) => ({
  schemaVersion: 1,
  targetRepository: REPOSITORY,
  packageName: PACKAGE,
  publicReleaseApproved: true,
  requiredTasks: 43,
  acceptedTasks: 43,
  // A shipped fixture: the planner requires a real passing record, not just a path.
  baselineReviewEvidence: 'tests/fixtures/baseline-review-pass.json',
  trustedPublisherConfigured: true,
  openObligations: [],
  ...overrides,
});

function plan(overrides = {}) {
  const version = overrides.version ?? '0.2.0';
  return planRelease({
    // Mechanics tests live on a fixture review record, so they name its root explicitly;
    // production callers keep the default evidence root.
    reviewRoot: 'tests/fixtures/',
    packageManifest: 'packageManifest' in overrides ? overrides.packageManifest : makePackage(version),
    pluginManifest: 'pluginManifest' in overrides ? overrides.pluginManifest : makePlugin(version),
    previousVersion: 'previousVersion' in overrides ? overrides.previousVersion : '0.1.0',
    event: 'event' in overrides ? overrides.event : pushEvent(),
    policy: 'policy' in overrides ? overrides.policy : greenPolicy(),
  });
}

test('a changed version with a green policy is publishable', () => {
  assert.deepEqual(plan(), {
    shouldValidate: true,
    versionChanged: true,
    canPublish: true,
    tag: 'v0.2.0',
    reasonCodes: [],
  });
});

test('the same version validates but never publishes', () => {
  const result = plan({ previousVersion: '0.2.0' });
  assert.equal(result.shouldValidate, true);
  assert.equal(result.versionChanged, false);
  assert.equal(result.canPublish, false);
  assert.equal(result.tag, 'v0.2.0');
  assert.deepEqual(result.reasonCodes, ['version-unchanged']);
});

test('an initial push needs null previousVersion and an all-zero before', () => {
  const initial = plan({ previousVersion: null, event: pushEvent({ before: ZERO }) });
  assert.equal(initial.shouldValidate, true);
  assert.equal(initial.versionChanged, true);
  assert.equal(initial.canPublish, true);
  assert.equal(initial.tag, 'v0.2.0');
  assert.deepEqual(initial.reasonCodes, []);

  const initial64 = plan({ previousVersion: null, event: pushEvent({ before: ZERO_64, sha: SHA_64 }) });
  assert.equal(initial64.canPublish, true);

  const nonzero = plan({ previousVersion: null, event: pushEvent({ before: SHA }) });
  assert.equal(nonzero.shouldValidate, false);
  assert.equal(nonzero.canPublish, false);
  assert.ok(nonzero.reasonCodes.includes('initial-requires-zero-before'));

  const manual = plan({ previousVersion: null, event: manualEvent() });
  assert.equal(manual.shouldValidate, false);
  assert.ok(manual.reasonCodes.includes('initial-requires-zero-before'));

  const missing = plan({ previousVersion: undefined });
  assert.equal(missing.shouldValidate, false);
  assert.ok(missing.reasonCodes.includes('missing-previous-version'));
});

test('a version downgrade is rejected', () => {
  const result = plan({ previousVersion: '0.2.0', version: '0.1.0' });
  assert.equal(result.shouldValidate, true);
  assert.equal(result.versionChanged, false);
  assert.equal(result.canPublish, false);
  assert.ok(result.reasonCodes.includes('version-regression'));

  const numeric = plan({ previousVersion: '0.10.0', version: '0.9.0' });
  assert.equal(numeric.versionChanged, false);
  assert.ok(numeric.reasonCodes.includes('version-regression'));

  const upgrade = plan({ previousVersion: '0.9.0', version: '0.10.0' });
  assert.equal(upgrade.versionChanged, true);
  assert.equal(upgrade.canPublish, true);
});

test('strict semver rejects prefixes, spaces, injection and leading zeros', () => {
  const invalid = [
    'v0.2.0',
    '0.2',
    '0.2.0.1',
    '00.2.0',
    '0.02.0',
    '0.2.00',
    '0.2.0 ',
    ' 0.2.0',
    '0.2.0\n',
    '0.2.0$(id)',
    '0.2.0-rc.1',
    '0.2.0+meta',
    '１.2.3',
    `1.0.${'0'.repeat(130)}`,
  ];
  for (const version of invalid) {
    const result = plan({ version });
    assert.equal(result.shouldValidate, false, version);
    assert.equal(result.versionChanged, false, version);
    assert.equal(result.canPublish, false, version);
    assert.equal(result.tag, null, version);
    assert.ok(result.reasonCodes.includes('invalid-version'), version);
  }

  const badPrevious = plan({ previousVersion: '0.1' });
  assert.equal(badPrevious.shouldValidate, false);
  assert.ok(badPrevious.reasonCodes.includes('invalid-previous-version'));
});

test('package and plugin identity and versions must agree', () => {
  const mismatch = plan({ pluginManifest: makePlugin('0.2.1') });
  assert.equal(mismatch.shouldValidate, false);
  assert.equal(mismatch.canPublish, false);
  assert.ok(mismatch.reasonCodes.includes('manifest-version-mismatch'));

  const packageName = plan({ packageManifest: makePackage('0.2.0', { name: 'other' }) });
  assert.ok(packageName.reasonCodes.includes('package-name-mismatch'));
  assert.equal(packageName.shouldValidate, false);

  const pluginName = plan({ pluginManifest: makePlugin('0.2.0', { name: 'other' }) });
  assert.ok(pluginName.reasonCodes.includes('plugin-name-mismatch'));

  const missingPackage = plan({ packageManifest: null });
  assert.ok(missingPackage.reasonCodes.includes('package-manifest-missing'));

  const missingPlugin = plan({ pluginManifest: null });
  assert.ok(missingPlugin.reasonCodes.includes('plugin-manifest-missing'));
});

test('repository and url must be the exact target https address', () => {
  const withGit = plan({
    packageManifest: makePackage('0.2.0', { repository: `${REPOSITORY_URL}.git` }),
    pluginManifest: makePlugin('0.2.0', { url: `${REPOSITORY_URL}.git` }),
  });
  assert.equal(withGit.canPublish, true);

  const objectForm = plan({ packageManifest: makePackage('0.2.0', { repository: { url: REPOSITORY_URL } }) });
  assert.equal(objectForm.canPublish, true);

  for (const url of [
    'https://github.com/Evil/fork',
    'http://github.com/LeonhardtHUST/siyuan-typst-math',
    `${REPOSITORY_URL}/`,
    `${REPOSITORY_URL}?tab=readme`,
    `${REPOSITORY_URL}.git/`,
    `git@github.com:${REPOSITORY}.git`,
    'https://github.com/LeonhardtHUST/siyuan-typst-math.git.git',
  ]) {
    const result = plan({ packageManifest: makePackage('0.2.0', { repository: url }) });
    assert.equal(result.shouldValidate, false, url);
    assert.equal(result.canPublish, false, url);
    assert.ok(result.reasonCodes.includes('package-repository-mismatch'), url);
  }

  const pluginUrl = plan({ pluginManifest: makePlugin('0.2.0', { url: 'https://github.com/Evil/fork' }) });
  assert.equal(pluginUrl.shouldValidate, false);
  assert.ok(pluginUrl.reasonCodes.includes('plugin-url-mismatch'));
});

test('push events must target main, the exact repository and a 40/64 hex sha', () => {
  const repository = plan({ event: pushEvent({ repository: 'Evil/fork' }) });
  assert.equal(repository.shouldValidate, false);
  assert.ok(repository.reasonCodes.includes('repository-mismatch'));

  const ref = plan({ event: pushEvent({ ref: 'refs/heads/dev' }) });
  assert.equal(ref.shouldValidate, false);
  assert.ok(ref.reasonCodes.includes('invalid-ref'));

  for (const sha of ['a'.repeat(39), 'a'.repeat(41), 'z'.repeat(40), '', 123, null]) {
    const result = plan({ event: pushEvent({ sha }) });
    assert.equal(result.shouldValidate, false, String(sha));
    assert.ok(result.reasonCodes.includes('invalid-sha'), String(sha));
  }

  const before = plan({ event: pushEvent({ before: 'deadbeef' }) });
  assert.equal(before.shouldValidate, false);
  assert.ok(before.reasonCodes.includes('invalid-before'));

  const sha256 = plan({ event: pushEvent({ sha: SHA_64, before: SHA_64 }) });
  assert.equal(sha256.shouldValidate, true);
  assert.equal(sha256.canPublish, true);

  const missing = plan({ event: { name: 'push' } });
  assert.equal(missing.shouldValidate, false);
  for (const code of ['repository-mismatch', 'invalid-sha', 'invalid-ref', 'invalid-before']) {
    assert.ok(missing.reasonCodes.includes(code), code);
  }
});

test('pull requests validate but never publish and expose no tag', () => {
  const result = plan({ event: prEvent() });
  assert.equal(result.shouldValidate, true);
  assert.equal(result.versionChanged, true);
  assert.equal(result.canPublish, false);
  assert.equal(result.tag, null);
  assert.deepEqual(result.reasonCodes, ['pull-request-never-publishes']);

  const fakeRepo = plan({ event: prEvent({ repository: 'Evil/fork' }) });
  assert.equal(fakeRepo.shouldValidate, false);
  assert.equal(fakeRepo.canPublish, false);
});

test('target commit sentinel SHAs are never publishable', () => {
  for (const sha of [ZERO, ZERO_64]) {
    const result = plan({ event: pushEvent({ sha }), policy: greenPolicy() });
    assert.equal(result.shouldValidate, false);
    assert.equal(result.canPublish, false);
    assert.ok(result.reasonCodes.includes('invalid-sha'));
    const manual = plan({ event: manualEvent({ sha }), policy: greenPolicy() });
    assert.equal(manual.shouldValidate, false);
    assert.equal(manual.canPublish, false);
    assert.ok(manual.reasonCodes.includes('invalid-sha'));
  }
});

test('an initial push still allows only a non-sentinel target commit', () => {
  const initial = plan({ previousVersion: null, event: pushEvent({ before: ZERO, sha: SHA }), policy: greenPolicy() });
  assert.equal(initial.canPublish, true);
  const sentinel = plan({ previousVersion: null, event: pushEvent({ before: ZERO, sha: ZERO }), policy: greenPolicy() });
  assert.equal(sentinel.shouldValidate, false);
  assert.equal(sentinel.canPublish, false);
  assert.ok(sentinel.reasonCodes.includes('invalid-sha'));
});

test('manual dispatch needs requestedPublish === true and the exact tag', () => {
  assert.equal(plan({ event: manualEvent() }).canPublish, true);

  const notRequested = plan({ event: manualEvent({ requestedPublish: undefined }) });
  assert.equal(notRequested.shouldValidate, true);
  assert.equal(notRequested.canPublish, false);
  assert.ok(notRequested.reasonCodes.includes('manual-publish-not-requested'));

  const stringFlag = plan({ event: manualEvent({ requestedPublish: 'true' }) });
  assert.equal(stringFlag.canPublish, false);
  assert.ok(stringFlag.reasonCodes.includes('invalid-manual-flag'));
  assert.ok(stringFlag.reasonCodes.includes('manual-publish-not-requested'));

  const wrongTag = plan({ event: manualEvent({ requestedTag: 'v9.9.9' }) });
  assert.equal(wrongTag.canPublish, false);
  assert.ok(wrongTag.reasonCodes.includes('manual-tag-mismatch'));

  const nonStringTag = plan({ event: manualEvent({ requestedTag: 123 }) });
  assert.equal(nonStringTag.canPublish, false);
  assert.ok(nonStringTag.reasonCodes.includes('invalid-manual-tag'));
  assert.ok(nonStringTag.reasonCodes.includes('manual-tag-mismatch'));

  const wrongRef = plan({ event: manualEvent({ ref: 'refs/heads/dev' }) });
  assert.equal(wrongRef.shouldValidate, false);
  assert.ok(wrongRef.reasonCodes.includes('invalid-ref'));

  const unchanged = plan({ event: manualEvent(), previousVersion: '0.2.0' });
  assert.equal(unchanged.shouldValidate, true);
  assert.equal(unchanged.canPublish, false);
  assert.ok(unchanged.reasonCodes.includes('version-unchanged'));
});

test('manual dispatch cannot bypass a closed policy', () => {
  // Fixture, not the checked-in file: the mechanism must refuse regardless of what
  // the repository's current policy says.
  const closed = { ...JSON.parse(readFileSync(POLICY_PATH, 'utf8')), publicReleaseApproved: false, state: 'preparation-only' };
  const result = plan({ event: manualEvent(), policy: closed });
  assert.equal(result.shouldValidate, true);
  assert.equal(result.canPublish, false);
  assert.ok(result.reasonCodes.includes('policy-release-not-approved'));
});

test('unknown events fail closed', () => {
  const schedule = plan({ event: { ...pushEvent(), name: 'schedule' } });
  assert.equal(schedule.shouldValidate, false);
  assert.equal(schedule.canPublish, false);
  assert.equal(schedule.tag, null);
  assert.ok(schedule.reasonCodes.includes('unknown-event'));

  const missing = plan({ event: null });
  assert.equal(missing.shouldValidate, false);
  assert.ok(missing.reasonCodes.includes('event-missing'));

  const stringEvent = plan({ event: 'push' });
  assert.equal(stringEvent.shouldValidate, false);
  assert.ok(stringEvent.reasonCodes.includes('event-missing'));
});

test('the checked-in policy is consumed read-only and its accounting stays closed', () => {
  const before = readFileSync(POLICY_PATH, 'utf8');
  const realPolicy = JSON.parse(before);
  // Approved on 2026-12-06. What must never drift is the accounting: signed plus
  // exempted has to cover the required set, and the file must not be rewritten by a run.
  assert.equal(realPolicy.acceptedTasks + realPolicy.exemptedTasks, realPolicy.requiredTasks);
  assert.equal(realPolicy.requiredTasks, 43);
  const ledger = readFileSync(EXECUTION_LEDGER_PATH, 'utf8');
  const rows = [...ledger.matchAll(/^\| (E[0-6]-\d\d) \| (pending|in_progress|completed|blocked) \|/gm)];
  // Count parent rows only. A green child fixture or a number in the work log
  // must not advance a publication gate. Duplicate or missing rows fail closed.
  assert.equal(rows.length, realPolicy.requiredTasks);
  assert.equal(new Set(rows.map(([, id]) => id)).size, realPolicy.requiredTasks);
  // The signed count is measured against the ledger, never asserted by hand.
  assert.equal(realPolicy.acceptedTasks, rows.filter(([, , state]) => state === 'completed').length);
  assert.deepEqual(realPolicy.openObligations, []);
  // Waivers are explicit and each names the precondition it covers.
  assert.ok(Array.isArray(realPolicy.approvalOverrides));
  for (const entry of realPolicy.approvalOverrides) assert.ok(entry.reason && entry.decidedAt);

  // Planning against the approved policy still refuses while an override names an
  // unmet precondition: publishing stays blocked until the waiver is closed or the
  // precondition is met. This is the check that keeps a waiver from being invisible.
  const result = plan({ reviewRoot: 'tests/fixtures/', policy: realPolicy });
  assert.equal(result.shouldValidate, true);
  // The trusted publisher is a fact about the registry, not about the waiver list:
  // once it is configured the code disappears, and while it is missing publishing stays blocked.
  if (realPolicy.trustedPublisherConfigured !== true) {
    assert.equal(result.canPublish, false, 'an unconfigured trusted publisher must still block publishing');
    assert.ok(result.reasonCodes.includes('policy-trusted-publisher-missing'));
  } else {
    assert.equal(result.reasonCodes.includes('policy-trusted-publisher-missing'), false, 'a configured publisher must clear the code');
  }
  assert.equal(readFileSync(POLICY_PATH, 'utf8'), before);
});

test('the policy gate rejects every incomplete or loosely typed field', () => {
  const cases = [
    ['requiredTasks 4', { requiredTasks: 4, acceptedTasks: 4 }, 'policy-required-tasks-mismatch'],
    ['requiredTasks string', { requiredTasks: '43' }, 'policy-required-tasks-invalid'],
    ['acceptedTasks 44', { acceptedTasks: 44 }, 'policy-accepted-exceeds-required'],
    ['acceptedTasks 4', { acceptedTasks: 4 }, 'policy-tasks-incomplete'],
    ['acceptedTasks string', { acceptedTasks: '43' }, 'policy-accepted-tasks-invalid'],
    ['approved false', { publicReleaseApproved: false }, 'policy-release-not-approved'],
    ['approved string', { publicReleaseApproved: 'true' }, 'policy-release-not-approved'],
    ['trusted false', { trustedPublisherConfigured: false }, 'policy-trusted-publisher-missing'],
    ['trusted string', { trustedPublisherConfigured: 'true' }, 'policy-trusted-publisher-missing'],
    ['trusted numeric', { trustedPublisherConfigured: 1 }, 'policy-trusted-publisher-missing'],
    ['open obligation', { openObligations: ['OBL-14'] }, 'policy-open-obligations'],
    ['open not array', { openObligations: null }, 'policy-open-obligations-invalid'],
    ['baseline null', { baselineReviewEvidence: null }, 'policy-baseline-evidence-missing'],
    ['baseline points at a findings-open record', { baselineReviewEvidence: 'docs/engineering/evidence/E6-02/independent-review-20261207.json' }, 'policy-baseline-evidence-invalid'],
    ['baseline points at nothing', { baselineReviewEvidence: 'docs/engineering/evidence/E6-02/missing-review.json' }, 'policy-baseline-evidence-invalid'],
    ['baseline empty', { baselineReviewEvidence: '' }, 'policy-baseline-evidence-invalid'],
    ['baseline absolute', { baselineReviewEvidence: '/tmp/evidence.json' }, 'policy-baseline-evidence-invalid'],
    ['baseline parent', { baselineReviewEvidence: '../evidence.json' }, 'policy-baseline-evidence-invalid'],
    ['baseline backslash', { baselineReviewEvidence: 'docs\\evidence.json' }, 'policy-baseline-evidence-invalid'],
    ['baseline double slash', { baselineReviewEvidence: 'docs//evidence.json' }, 'policy-baseline-evidence-invalid'],
    ['baseline too long', { baselineReviewEvidence: 'a'.repeat(257) }, 'policy-baseline-evidence-invalid'],
    ['schemaVersion string', { schemaVersion: '1' }, 'policy-schema-version-mismatch'],
    ['wrong repository', { targetRepository: 'Evil/fork' }, 'policy-target-repository-mismatch'],
    ['wrong package', { packageName: 'other' }, 'policy-package-name-mismatch'],
  ];
  for (const [label, overrides, expected] of cases) {
    const result = plan({ reviewRoot: 'tests/fixtures/', policy: greenPolicy(overrides) });
    assert.equal(result.shouldValidate, true, label);
    assert.equal(result.canPublish, false, label);
    assert.ok(result.reasonCodes.includes(expected), `${label}: ${result.reasonCodes.join(',')}`);
  }

  for (const missing of [undefined, null, 'policy', []]) {
    const result = plan({ reviewRoot: 'tests/fixtures/', policy: missing });
    assert.equal(result.canPublish, false, String(missing));
    assert.ok(result.reasonCodes.includes('policy-missing'), String(missing));
  }
});

test('a fully green fixture keeps only unit-fixture publication possible', () => {
  // This test proves the gate can open in a future fixture, not that the real
  // policy is approved or that npm/GitHub publication is configured.
  const result = plan({ reviewRoot: 'tests/fixtures/', policy: greenPolicy() });
  assert.equal(result.canPublish, true);
  assert.equal(result.reasonCodes.length, 0);
});

test('the policy gate rejects every deleted mandatory field', () => {
  for (const field of [
    'schemaVersion', 'targetRepository', 'packageName', 'requiredTasks', 'acceptedTasks',
    'publicReleaseApproved', 'trustedPublisherConfigured', 'openObligations', 'baselineReviewEvidence',
  ]) {
    const policy = greenPolicy();
    delete policy[field];
    const result = plan({ policy });
    assert.equal(result.shouldValidate, true, field);
    assert.equal(result.canPublish, false, field);
    assert.ok(result.reasonCodes.length > 0, field);
  }
});

test('null options fail closed without throwing', () => {
  assert.deepEqual(planRelease(null), {
    shouldValidate: false,
    versionChanged: false,
    canPublish: false,
    tag: null,
    reasonCodes: [
      'package-manifest-missing',
      'plugin-manifest-missing',
      'event-missing',
      'missing-previous-version',
      'policy-missing',
    ],
  });
});

test('classifyRemoteStatus maps only definitive statuses and fails closed otherwise', () => {
  assert.equal(classifyRemoteStatus(200), 'present');
  assert.equal(classifyRemoteStatus(404), 'absent');
  for (const status of [201, 204, 301, 400, 401, 403, 409, 429, 500, 502, 503, 0, -1, NaN, '200', '404', null, undefined]) {
    assert.throws(() => classifyRemoteStatus(status), /not a definitive release state/, String(status));
  }
});

test('validateExistingTag is an identity check and may not re-point a tag', () => {
  assert.equal(validateExistingTag({
    tag: 'v0.2.0',
    expectedTag: 'v0.2.0',
    targetCommit: SHA,
    expectedCommit: SHA,
  }), true);
  assert.equal(validateExistingTag({
    tag: 'v0.2.0',
    expectedTag: 'v0.2.0',
    targetCommit: SHA_64,
    expectedCommit: SHA_64,
  }), true);

  assert.throws(() => validateExistingTag({
    tag: 'v0.2.1',
    expectedTag: 'v0.2.0',
    targetCommit: SHA,
    expectedCommit: SHA,
  }), /does not match expected/);

  assert.throws(() => validateExistingTag({
    tag: 'v0.2.0',
    expectedTag: 'v0.2.0',
    targetCommit: SHA_64,
    expectedCommit: SHA,
  }), /different commit/);

  for (const input of [
    {},
    undefined,
    { tag: '', expectedTag: 'v0.2.0', targetCommit: SHA, expectedCommit: SHA },
    { tag: 'v0.2.0', expectedTag: 'v0.2.0', targetCommit: '', expectedCommit: SHA },
    { tag: 'v0.2.0', expectedTag: 'v0.2.0', targetCommit: SHA, expectedCommit: 42 },
  ]) {
    assert.throws(() => validateExistingTag(input), TypeError);
  }
});

test('importing the script has no side effects and declares only node builtins', () => {
  const source = readFileSync(SCRIPT, 'utf8');
  const importLines = source.split('\n').filter((line) => line.startsWith('import '));
  assert.ok(importLines.length >= 3);
  // Builtins plus one local module (the shared evidence predicates). No network, no
  // subprocess, no writes: the planner stays a pure decision function.
  for (const line of importLines) assert.match(line, /from '(node:|.\/readiness-checks\.mjs')/);
  for (const forbidden of [
    'fetch(', 'child_process', 'execFile(', 'execSync(', 'spawn(', 'spawnSync(', 'eval(',
    'writeFileSync', 'appendFileSync', 'createWriteStream', 'process.exit(', 'require(',
  ]) {
    assert.equal(source.includes(forbidden), false, forbidden);
  }
  assert.doesNotMatch(source, /[^.\w]exec\(/, 'no shell execution');
  // Two reads at most: the CLI input and the baseline review record it validates.
  const reads = (source.match(/readFileSync\(/g) || []).length;
  assert.ok(reads <= 2, `the planner may read its input and the review record, saw ${reads}`);

  const childCode = [
    'let printed = 0;',
    'process.stdout.write = () => { printed += 1; return true; };',
    'const mod = await import(process.env.PLAN_MODULE_URL);',
    "if (typeof mod.planRelease !== 'function') throw new Error('missing planRelease');",
    "if (typeof mod.classifyRemoteStatus !== 'function') throw new Error('missing classifyRemoteStatus');",
    "if (typeof mod.validateExistingTag !== 'function') throw new Error('missing validateExistingTag');",
    "if (printed !== 0) throw new Error('import wrote to stdout');",
  ].join('\n');
  const child = spawnSync(process.execPath, ['--input-type=module', '-e', childCode], {
    encoding: 'utf8',
    env: { ...process.env, PLAN_MODULE_URL: pathToFileURL(SCRIPT).href },
  });
  assert.equal(child.status, 0, child.stderr);
  assert.equal(child.stdout, '');
  assert.equal(child.stderr, '');
});

test('CLI --help prints usage only', () => {
  const result = spawnSync(process.execPath, [SCRIPT, '--help'], { encoding: 'utf8' });
  assert.equal(result.status, 0);
  assert.equal(result.stderr, '');
  assert.match(result.stdout, /usage: node scripts\/publication\/release-plan\.mjs --input/);
  assert.match(result.stdout, /never writes files/);
});

test('CLI rejects missing or unknown arguments with exit code 2', () => {
  for (const args of [[], ['--input'], ['--output', 'x.json'], ['--input', 'a', 'extra']]) {
    const result = spawnSync(process.execPath, [SCRIPT, ...args], { encoding: 'utf8' });
    assert.equal(result.status, 2, args.join(' '));
    assert.equal(result.stdout, '');
    assert.match(result.stderr, /error: expected exactly --input <path>/);
  }
});

test('CLI reads only its input JSON and writes no files', () => {
  const directory = mkdtempSync(join(tmpdir(), 'release-plan-cli-'));
  try {
    const inputPath = join(directory, 'plan-input.json');
    writeFileSync(inputPath, JSON.stringify({
      packageManifest: makePackage(),
      pluginManifest: makePlugin(),
      previousVersion: '0.1.0',
      event: pushEvent(),
      // A closed fixture: this test is about the CLI contract, not about the
      // repository's current policy state.
      policy: { ...JSON.parse(readFileSync(POLICY_PATH, 'utf8')), publicReleaseApproved: false, state: 'preparation-only' },
    }));
    const result = spawnSync(process.execPath, [SCRIPT, '--input', inputPath], { encoding: 'utf8' });
    assert.equal(result.status, 0, result.stderr);
    assert.equal(result.stderr, '');
    const output = JSON.parse(result.stdout);
    assert.equal(output.shouldValidate, true);
    assert.equal(output.canPublish, false);
    assert.ok(output.reasonCodes.includes('policy-release-not-approved'));
    assert.deepEqual(readdirSync(directory), ['plan-input.json']);
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});
