import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { TARGET_PACKAGE, TARGET_REPOSITORY } from '../../scripts/publication/release-plan.mjs';

// The planner enforces these rules at release time. This checks the checked-in
// policy file itself, so a half-flipped switch fails in CI instead of shipping a
// package that the release workflow would refuse (or, worse, one flipped in the
// wrong order and noticed only after a partial publish).

const repositoryRoot = fileURLToPath(new URL('../../', import.meta.url));
const policyPath = join(repositoryRoot, 'docs', 'engineering', 'PUBLICATION_POLICY.json');
const policy = JSON.parse(readFileSync(policyPath, 'utf8'));

test('the policy targets the package and repository the planner expects', () => {
  assert.equal(policy.schemaVersion, 1);
  assert.equal(policy.packageName, TARGET_PACKAGE);
  assert.equal(policy.targetRepository, TARGET_REPOSITORY);
  assert.equal(policy.requiredTasks, 43);
  assert.ok(Number.isSafeInteger(policy.acceptedTasks) && policy.acceptedTasks <= policy.requiredTasks);
  assert.ok(Array.isArray(policy.openObligations));
});

test('a release approval cannot be declared while any prerequisite is unmet', () => {
  if (policy.publicReleaseApproved !== true) {
    // Before approval the policy must stay explicitly preparation-only.
    assert.equal(policy.state, 'preparation-only');
    return;
  }
  assert.equal(policy.state, 'release-approved', 'an approved policy must say so in `state`');
  assert.deepEqual(policy.openObligations, [], 'open obligations must be empty before approval');
  assert.equal(policy.acceptedTasks, policy.requiredTasks, 'every required task must be accepted before approval');
  assert.equal(policy.trustedPublisherConfigured, true, 'the trusted publisher must be configured before approval');
  assert.equal(typeof policy.baselineReviewEvidence, 'string', 'approval needs a baseline review artifact');
});

test('a recorded baseline review artifact exists and stays inside the repository', () => {
  const evidence = policy.baselineReviewEvidence;
  if (evidence === null || evidence === undefined) return;
  assert.equal(typeof evidence, 'string');
  assert.equal(evidence.startsWith('/'), false);
  assert.equal(evidence.includes('\\'), false);
  assert.equal(evidence.split('/').includes('..'), false);
  const absolute = resolve(repositoryRoot, ...evidence.split('/'));
  assert.equal(absolute.startsWith(repositoryRoot), true);
  assert.equal(existsSync(absolute), true, `baseline review evidence is missing: ${evidence}`);
});
