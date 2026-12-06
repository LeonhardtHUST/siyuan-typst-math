import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

// The readiness report is the one place that answers "what is still missing before
// release". Two failure modes matter: it must not claim readiness while a gate is
// open, and it must be reproducible (no timestamps, stable ordering).

const repositoryRoot = fileURLToPath(new URL('../../', import.meta.url));
const run = (...args) => spawnSync(process.execPath, ['scripts/publication/release-readiness.mjs', ...args], {
  cwd: repositoryRoot, encoding: 'utf8',
});

test('the report lists every open prerequisite and never claims readiness today', () => {
  const result = run('--json');
  assert.equal(result.status, 0);
  const report = JSON.parse(result.stdout);
  assert.equal(report.ready, false, 'the policy is preparation-only; readiness must be false');
  // Only the five policy gates remain: no record on disk can satisfy them, because they
  // are decisions and repo-side settings that belong to the publisher.
  for (const id of ['policy-release-approved', 'policy-tasks-accepted', 'policy-no-open-obligations', 'policy-baseline-review', 'policy-trusted-publisher']) {
    assert.equal(report.failing.includes(id), true, `expected ${id} to be reported as missing`);
  }
  // The SBOM and the upgrade/rollback drill were recorded on 2026-12-06 and must now count.
  for (const id of ['final-candidate-sbom', 'upgrade-rollback-drill']) {
    assert.equal(report.failing.includes(id), false, `${id} should be satisfied by the recorded evidence`);
  }
  // A candidate record and a source-offer pairing now exist (written 2026-12-06 after
  // an authorised preparation run), so those two must NOT be reported as missing —
  // while the policy gates that no record can satisfy still are.
  // Candidate, OBL-14 review and the source-offer pairing are satisfied: the bundle was
  // rebuilt on 2026-12-06 and the refreshed pairing points at a file that is on disk
  // with a matching digest. The policy gates remain unsatisfiable by records alone.
  for (const id of ['candidate-archive', 'obl14-review', 'source-offer']) {
    assert.equal(report.failing.includes(id), false, `${id} should be satisfied by the recorded evidence`);
  }
  assert.equal(report.ok === undefined || report.ready === false, true, 'the policy gates keep the report not-ready');
  // OBL-14's list has been reviewed (four rounds, pass), so its own check is
  // satisfied — but the obligation stays listed in the policy until the publisher
  // decides and the corrected files ship in a candidate archive. Both facts must
  // hold at once; either one alone would mislead the reader.
  assert.equal(report.failing.includes('obl14-review'), false, 'a passed review must not be reported as missing');
  const policy = JSON.parse(readFileSync(join(repositoryRoot, 'docs', 'engineering', 'PUBLICATION_POLICY.json'), 'utf8'));
  assert.equal(policy.openObligations.includes('OBL-14'), true, 'a passed review does not close the obligation by itself');
});

test('the report is reproducible and exit codes follow the flag', () => {
  const first = run('--json').stdout;
  const second = run('--json').stdout;
  assert.equal(first, second, 'no timestamps or unordered data may leak into the report');
  assert.equal(run('--require-ready').status, 1, 'an unready tree must fail --require-ready');
});
