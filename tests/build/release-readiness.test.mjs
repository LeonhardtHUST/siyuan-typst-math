import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const repositoryRoot = fileURLToPath(new URL('../../', import.meta.url));
const run = (...args) => spawnSync(process.execPath, ['scripts/publication/release-readiness.mjs', ...args], {
  cwd: repositoryRoot, encoding: 'utf8',
});

test('the real report lists every prerequisite and preserves the shared policy decisions', () => {
  const result = run('--json');
  assert.equal(result.status, 0, result.stderr);
  const report = JSON.parse(result.stdout);
  const ids = [
    'candidate-recomputable', 'policy-identity', 'policy-release-approved', 'policy-tasks-accepted',
    'policy-no-open-obligations', 'policy-baseline-review', 'policy-trusted-publisher', 'source-offer',
    'obl14-list-shipped', 'obl14-list-in-gate', 'obl14-review', 'final-candidate-sbom',
    'package-upgrade-rollback-drill', 'host-upgrade-rollback-drill', 'candidate-archive',
  ];
  assert.deepEqual(report.checks.map((check) => check.id), ids);
  assert.deepEqual(report.failing, report.checks.filter((check) => !check.ok).map((check) => check.id));
  assert.equal(report.ready, report.failing.length === 0);
  const manifest = JSON.parse(readFileSync(join(repositoryRoot, 'plugin.json'), 'utf8'));
  assert.equal(report.releaseVersion, manifest.version);
  for (const id of ['policy-release-approved', 'policy-tasks-accepted', 'policy-no-open-obligations', 'obl14-review']) {
    assert.equal(report.failing.includes(id), false, `${id} is settled by the recorded decision`);
  }
  const policy = JSON.parse(readFileSync(join(repositoryRoot, 'docs', 'engineering', 'PUBLICATION_POLICY.json'), 'utf8'));
  const decided = (policy.publisherDecisions ?? []).some((entry) => entry.id === 'OBL-14');
  assert.equal(policy.openObligations.includes('OBL-14'), !decided, 'the obligation closes only through a recorded decision');
});

test('the report is reproducible and exit codes follow the flag', () => {
  const first = run('--json').stdout;
  const second = run('--json').stdout;
  assert.equal(first, second, 'no timestamps or unordered data may leak into the report');
  const report = JSON.parse(first);
  assert.equal(run('--require-ready').status, report.ready ? 0 : 1, '--require-ready must fail exactly when the report is not ready');
});

test('a missing override value is not silently ignored', () => {
  const result = run('--artifact', '--json');
  assert.equal(result.status, 2);
  assert.match(result.stderr, /--artifact requires one value/);
  assert.equal(run('--artifact', 'a.zip', '--artifact', 'b.zip').status, 2);
  assert.equal(run('--artifact=bad.zip').status, 2);
  assert.equal(run('--stage-digest', 'not-hex').status, 2);
});
