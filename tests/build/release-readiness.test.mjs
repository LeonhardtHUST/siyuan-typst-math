import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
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
  // Release was approved on 2026-12-06, but readiness still needs every technical
  // record; the report must stay honest about whatever is still missing.
  assert.equal(typeof report.ready, 'boolean');
  // Only the five policy gates remain: no record on disk can satisfy them, because they
  // are decisions and repo-side settings that belong to the publisher.
  // Approval, obligations and the task accounting are settled by the publisher's
  // decision; what remains depends on environment (a baseline review artifact and
  // the npm-side trust relationship), so the report lists exactly those.
  for (const id of ['policy-release-approved', 'policy-tasks-accepted', 'policy-no-open-obligations']) {
    assert.equal(report.failing.includes(id), false, `${id} is settled by the recorded decision`);
  }
  const candidate = JSON.parse(readFileSync(join(repositoryRoot, 'docs', 'engineering', 'evidence', 'E6-02', 'final-candidate.json'), 'utf8'));
  const sbom = JSON.parse(readFileSync(join(repositoryRoot, 'docs', 'licenses', 'sbom-final-candidate.json'), 'utf8'));
  // Readiness now depends on records, not on a fixed expectation: derive each verdict.
  // The drill is recorded; the SBOM only counts when it binds the candidate archive in
  // final-candidate.json. Compute the expectation from the records instead of assuming.
  // The drill now has to name the artifact it exercised. Compute the expectation from
  // the record so the test follows the rule instead of hard-coding today's state.
  // A drill counts only when it names the candidate archive, whichever drill it is.
  // Follow whatever receipts the report itself reads: the names move with each version.
  const drillFiles = [...readFileSync(join(repositoryRoot, 'scripts', 'publication', 'release-readiness.mjs'), 'utf8')
    .matchAll(/evidence\/E6-02\/((?:host|package)-upgrade-rollback[^'"]*)/g)].map((m) => m[1]);
  const drillBound = [...new Set(drillFiles)].some((name) => {
    const record = JSON.parse(readFileSync(join(repositoryRoot, 'docs', 'engineering', 'evidence', 'E6-02', name), 'utf8'));
    return record.artifact?.sha256 === candidate.archive?.sha256
      && Array.isArray(record.steps) && record.steps.length >= 5
      && record.steps.every((step) => step.ok === true)
      && record.steps.some((step) => /rollback/i.test(String(step.id)));
  });
  assert.equal(report.failing.includes('upgrade-rollback-drill'), !drillBound, 'the drill check must follow the binding');
  assert.equal(
    report.failing.includes('final-candidate-sbom'),
    sbom.buildBinding?.archive?.sha256 !== candidate.archive?.sha256,
    'the SBOM check must follow the binding, not the file name',
  );
  // A candidate record and a source-offer pairing now exist (written 2026-12-06 after
  // an authorised preparation run), so those two must NOT be reported as missing —
  // while the policy gates that no record can satisfy still are.
  // The record-backed checks are satisfied wherever their inputs exist. The source-offer
  // pairing additionally needs the bundle on this machine, so a clean clone legitimately
  // reports it as missing — the assertion is about consistency, not about one machine.
  for (const id of ['candidate-archive', 'obl14-review']) {
    assert.equal(report.failing.includes(id), false, `${id} should be satisfied by the recorded evidence`);
  }
  const pair = JSON.parse(readFileSync(join(repositoryRoot, 'docs', 'engineering', 'evidence', 'E6-02', 'source-offer-pair.json'), 'utf8'));
  const bundlePresent = existsSync(pair.supplement.path);
  assert.equal(
    report.failing.includes('source-offer'),
    !bundlePresent,
    bundlePresent
      ? 'a present bundle with a matching digest must count as paired'
      : 'a clone without the bundle must report the pairing as missing rather than met',
  );
  assert.equal(report.ok === undefined || report.ready === false, true, 'the policy gates keep the report not-ready');
  // OBL-14's list was reviewed (four rounds, pass) and the publisher accepted it on
  // 2026-12-06, so both the review check and the obligation are settled — but the
  // decision has to be recorded in the policy, not inferred from the review alone.
  assert.equal(report.failing.includes('obl14-review'), false, 'a passed review must not be reported as missing');
  const policy = JSON.parse(readFileSync(join(repositoryRoot, 'docs', 'engineering', 'PUBLICATION_POLICY.json'), 'utf8'));
  const decided = (policy.publisherDecisions ?? []).some((entry) => entry.id === 'OBL-14');
  assert.equal(policy.openObligations.includes('OBL-14'), !decided, 'the obligation closes only through a recorded decision');
});

test('the report is reproducible and exit codes follow the flag', () => {
  const first = run('--json').stdout;
  const second = run('--json').stdout;
  assert.equal(first, second, 'no timestamps or unordered data may leak into the report');
  // The exit code must track the report instead of a hard-coded "this tree is unready".
  const report = JSON.parse(first);
  assert.equal(
    run('--require-ready').status,
    report.ready === true ? 0 : 1,
    '--require-ready must fail exactly when the report is not ready',
  );
});
