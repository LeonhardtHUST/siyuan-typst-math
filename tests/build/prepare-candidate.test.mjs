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
  const applyIndex = source.indexOf('if (!apply) {');
  const copyIndex = source.indexOf('copyFileSync(join(workspace, name), join(repo, destination), constants.COPYFILE_EXCL)');
  assert.ok(applyIndex > 0 && copyIndex > applyIndex, 'the non-overwriting copy happens only after the apply branch');
  assert.match(source, /if \(apply && release\.legacy\) stop\(/, 'legacy evidence is read-only');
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
  assert.match(readiness, /releaseEvidenceLayout\(pkg, plugin\)/);
  assert.match(source, /releaseEvidenceLayout\(pkg, plugin\)/);
  assert.match(source, /candidateEvidenceDestinations\(release\)/);
  assert.match(source, /final-candidate\.json/);
  assert.match(source, /source-offer-pair\.json/);
  assert.match(source, /sbom\.json/);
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
