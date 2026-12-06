import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

// The preparation script is the one place that decides "this is a candidate".
// It must not write those records unless asked, and it must not record a candidate
// whose build did not reconcile — otherwise the readiness report would flip on a
// broken build.

const repositoryRoot = fileURLToPath(new URL('../../', import.meta.url));
const source = readFileSync(join(repositoryRoot, 'scripts', 'publication', 'prepare-candidate.mjs'), 'utf8');

test('preparation writes nothing into the repository by default', () => {
  assert.match(source, /if \(!apply\) \{/);
  assert.match(source, /Nothing was copied into the repository/);
  // The two documented locations only appear in the apply branch.
  const applyIndex = source.indexOf('if (!apply) {');
  const copyIndex = source.indexOf('copyFileSync(source, destination)');
  assert.ok(applyIndex > 0 && copyIndex > applyIndex, 'the copy happens only after the apply branch');
});

test('preparation refuses a build that did not reconcile', () => {
  assert.match(source, /receipt\.reconcile\?\.ok !== true/);
  assert.match(source, /stopping before any candidate record is written/);
});

test('the candidate record says it grants no publication authority', () => {
  assert.match(source, /does not grant permission to publish/);
  assert.match(source, /PUBLICATION_POLICY\.json/);
});

test('the records it writes are the ones readiness looks for', () => {
  assert.equal(existsSync(join(repositoryRoot, 'scripts', 'publication', 'prepare-candidate.mjs')), true);
  const readiness = readFileSync(join(repositoryRoot, 'scripts', 'publication', 'release-readiness.mjs'), 'utf8');
  assert.match(readiness, /final-candidate\.json/);
  assert.match(readiness, /source-offer-pair\.json/);
  assert.match(source, /final-candidate\.json/);
  assert.match(source, /source-offer-pair\.json/);
});

test('preparation refuses to record a candidate without a staging digest', () => {
  // A reviewer found the digest was recorded as null and the candidate record was
  // still written when the nested verify failed.
  assert.match(source, /const readStageDigest = \(\) => \{/);
  assert.match(source, /if \(verify\.status !== 0\)/);
  assert.match(source, /printed no stageDigest; refusing to record a candidate without one/);
  assert.match(source, /npmStageDigest: readStageDigest\(\)/);
  assert.equal(/npmStageDigest: \(\(\) =>/.test(source), false, 'the inline null-tolerant form must be gone');
});
