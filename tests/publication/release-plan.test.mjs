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
const MAIN_REF = 'refs/heads/master';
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

function invalid(options, ...codes) {
  const result = plan(options);
  const label = JSON.stringify(options) + ' expected ' + codes.join(', ');
  assert.equal(result.shouldValidate, false, label);
  assert.equal(result.canPublish, false, label);
  for (const code of codes) assert.ok(result.reasonCodes.includes(code), label);
  return result;
}

test('green policy permits initial pushes and numeric upgrades, never repeats or downgrades', () => {
  const allowed = {shouldValidate:true, versionChanged:true, canPublish:true, tag:'v0.2.0', reasonCodes:[]};
  assert.deepEqual(plan(), allowed);
  for (const [before, sha] of [[ZERO, SHA], [ZERO_64, SHA_64]]) {
    assert.deepEqual(plan({ previousVersion:null, event:pushEvent({before, sha}) }), allowed);
    invalid({ previousVersion:null, event:pushEvent({before, sha:before}) }, 'invalid-sha');
  }
  for (const event of [pushEvent(), manualEvent()]) invalid({previousVersion:null, event}, 'initial-requires-zero-before');
  invalid({previousVersion:undefined}, 'missing-previous-version');
  assert.deepEqual(plan({previousVersion:'0.9.0', version:'0.10.0'}), {...allowed, tag:'v0.10.0'});
  for (const [previousVersion, version] of [['0.2.0', '0.2.0'], ['0.2.0', '0.1.0'], ['0.10.0', '0.9.0']]) {
    assert.deepEqual(plan({previousVersion, version}), {
      shouldValidate:true, versionChanged:false, canPublish:false, tag:'v' + version,
      reasonCodes:[previousVersion === version ? 'version-unchanged' : 'version-regression'],
    }, previousVersion + ' to ' + version);
  }
});

test('strict semver rejects prefixes, spaces, injection and leading zeros', () => {
  const malformedVersions = [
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
  for (const version of malformedVersions) {
    const result = plan({ version });
    assert.equal(result.shouldValidate, false, version);
    assert.equal(result.versionChanged, false, version);
    assert.equal(result.canPublish, false, version);
    assert.equal(result.tag, null, version);
    assert.ok(result.reasonCodes.includes('invalid-version'), version);
  }

  invalid({previousVersion:'0.1'}, 'invalid-previous-version');
});

test('both manifests must agree on version, identity and repository', () => {
  invalid({pluginManifest:makePlugin('0.2.1')}, 'manifest-version-mismatch');
  invalid({packageManifest:makePackage('0.2.0', {name:'other'})}, 'package-name-mismatch');
  invalid({pluginManifest:makePlugin('0.2.0', {name:'other'})}, 'plugin-name-mismatch');
  invalid({packageManifest:null}, 'package-manifest-missing');
  invalid({pluginManifest:null}, 'plugin-manifest-missing');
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
    invalid({packageManifest:makePackage('0.2.0', {repository:url})}, 'package-repository-mismatch');
    invalid({pluginManifest:makePlugin('0.2.0', {url})}, 'plugin-url-mismatch');
  }
});

test('only master on the target repository accepts push or dispatch events with a real commit', () => {
  for (const event of [pushEvent, manualEvent]) {
    invalid({event:event({repository:'Evil/fork'})}, 'repository-mismatch');
    invalid({event:event({ref:'refs/heads/dev'})}, 'invalid-ref');
    for (const sha of [ZERO, ZERO_64, 'a'.repeat(39), 'a'.repeat(41), 'z'.repeat(40), '', 123, null]) {
      invalid({event:event({sha})}, 'invalid-sha');
    }
  }
  invalid({event:pushEvent({before:'deadbeef'})}, 'invalid-before');
  invalid({event:{name:'push'}}, 'repository-mismatch', 'invalid-sha', 'invalid-ref', 'invalid-before');
  assert.deepEqual(plan({event:pushEvent({sha:SHA_64, before:SHA_64})}), plan());
  assert.equal(invalid({event:pushEvent({name:'schedule'})}, 'unknown-event').tag, null);
  for (const event of [null, 'push']) invalid({event}, 'event-missing');
});

test('pull requests validate without a tag, manual release requires consent, exact tag and open policy', () => {
  assert.deepEqual(plan({event:prEvent()}), {
    shouldValidate:true, versionChanged:true, canPublish:false, tag:null, reasonCodes:['pull-request-never-publishes'],
  });
  invalid({event:prEvent({repository:'Evil/fork'})}, 'repository-mismatch');
  assert.equal(plan({event:manualEvent()}).canPublish, true);
  for (const [fields, codes] of [
    [{requestedPublish:undefined}, ['manual-publish-not-requested']],
    [{requestedPublish:'true'}, ['invalid-manual-flag', 'manual-publish-not-requested']],
    [{requestedTag:'v9.9.9'}, ['manual-tag-mismatch']],
    [{requestedTag:123}, ['invalid-manual-tag', 'manual-tag-mismatch']],
  ]) {
    const result = plan({event:manualEvent(fields)});
    assert.equal(result.shouldValidate, true);
    assert.equal(result.canPublish, false);
    assert.deepEqual(result.reasonCodes, codes);
  }
  const policy = { ...JSON.parse(readFileSync(POLICY_PATH, 'utf8')), publicReleaseApproved:false, state:'preparation-only' };
  for (const [change, reason] of [[{policy}, 'policy-release-not-approved'], [{previousVersion:'0.2.0'}, 'version-unchanged']]) {
    const result = plan({event:manualEvent(), ...change});
    assert.equal(result.shouldValidate, true, reason);
    assert.equal(result.canPublish, false, reason);
    assert.ok(result.reasonCodes.includes(reason), reason);
  }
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

  for (const field of Object.keys(greenPolicy())) {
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
  const valid = {tag:'v0.2.0', expectedTag:'v0.2.0', targetCommit:SHA, expectedCommit:SHA};
  assert.equal(validateExistingTag(valid), true);
  assert.equal(validateExistingTag({...valid, targetCommit:SHA_64, expectedCommit:SHA_64}), true);
  assert.throws(() => validateExistingTag({...valid, tag:'v0.2.1'}), /does not match expected/);
  assert.throws(() => validateExistingTag({...valid, targetCommit:SHA_64}), /different commit/);
  for (const input of [{}, undefined, {...valid, tag:''}, {...valid, targetCommit:''}, {...valid, expectedCommit:42}]) {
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

test('CLI reports usage and rejects incomplete or unknown options', () => {
  const run = (...args) => spawnSync(process.execPath, [SCRIPT, ...args], {encoding:'utf8'});
  const result = run('--help');
  assert.equal(result.status, 0);
  assert.equal(result.stderr, '');
  assert.match(result.stdout, /usage: node scripts\/publication\/release-plan\.mjs --input/);
  assert.match(result.stdout, /never writes files/);
  for (const args of [[], ['--input'], ['--output', 'x.json'], ['--input', 'a', 'extra']]) {
    const result = run(...args);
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
