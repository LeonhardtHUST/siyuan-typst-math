import test from 'node:test';
import assert from 'node:assert/strict';
import {
  isSha256,
  validCandidateSbom,
  validFinalCandidate,
  validHostDrill,
  validSourceOfferPair,
} from '../../scripts/publication/readiness-checks.mjs';

// Behavioural tests for the evidence shape checks. The point is that a record which
// merely looks like evidence must not pass: this is the difference between "a file
// exists" and "the release prerequisite is actually met".

const hex = 'a'.repeat(64);
const candidate = { archive: { sha256: hex, files: 67 }, npmStageDigest: hex, reconcile: { ok: true, archiveSha256: hex }, gate: { ok: true }, smoke: { ok: true }, npmStage: { files: 67 } };

test('a complete candidate record passes and every missing field fails', () => {
  assert.equal(validFinalCandidate(candidate), true);
  assert.equal(validFinalCandidate({ ...candidate, archive: { sha256: hex, files: 0 } }), false);
  assert.equal(validFinalCandidate({ ...candidate, archive: { files: 67 } }), false);
  assert.equal(validFinalCandidate({ ...candidate, npmStageDigest: null }), false);
  assert.equal(validFinalCandidate({ ...candidate, npmStageDigest: 'abc' }), false);
  assert.equal(validFinalCandidate({ ...candidate, reconcile: { ok: false } }), false);
  // Self-contradictory records must fail: a reconcile for another archive, or a failed gate.
  assert.equal(validFinalCandidate({ ...candidate, reconcile: { ok: true, archiveSha256: 'b'.repeat(64) } }), false);
  assert.equal(validFinalCandidate({ ...candidate, reconcile: { ok: true } }), false);
  assert.equal(validFinalCandidate({ ...candidate, gate: { ok: false } }), false);
  // A failed smoke run or an empty stage is not a candidate either.
  assert.equal(validFinalCandidate({ ...candidate, smoke: { ok: false } }), false);
  assert.equal(validFinalCandidate({ ...candidate, npmStage: { files: 0 } }), false);
  assert.equal(validFinalCandidate({}), false);
  assert.equal(validFinalCandidate(null), false);
});

test('a pairing record needs a passing verifier and both digests', () => {
  const other = 'b'.repeat(64);
  const pair = { verifier: { pass: true, packageSha256: hex, supplementSha256: other }, candidate: { sha256: hex }, supplement: { sha256: other } };
  assert.equal(validSourceOfferPair(pair), true);
  assert.equal(validSourceOfferPair({ ...pair, verifier: { pass: false } }), false);
  assert.equal(validSourceOfferPair({ ...pair, verifier: { pass: 'true' } }), false);
  assert.equal(validSourceOfferPair({ ...pair, candidate: {} }), false);
  assert.equal(validSourceOfferPair({ ...pair, supplement: { sha256: hex.toUpperCase() } }), false);
  // The verifier's own view of each digest has to match the record's.
  assert.equal(validSourceOfferPair({ ...pair, verifier: { pass: true, packageSha256: 'b'.repeat(64), supplementSha256: hex } }), false);
  assert.equal(validSourceOfferPair({ ...pair, verifier: { pass: true, packageSha256: hex } }), false);
  // The supplement must not be the package itself.
  assert.equal(validSourceOfferPair({ ...pair, supplement: { sha256: hex }, candidate: { sha256: hex } }), false);
});

test('an SBOM record must be a real SPDX document with packages', () => {
  const sbom = { spdxVersion: 'SPDX-2.3', packages: [{ name: 'x' }], buildBinding: { archive: { sha256: hex } } };
  assert.equal(validCandidateSbom(sbom), true);
  assert.equal(validCandidateSbom({ ...sbom, spdxVersion: '' }), false);
  assert.equal(validCandidateSbom({ ...sbom, spdxVersion: 'SPDX-3' }), false);
  assert.equal(validCandidateSbom({ ...sbom, packages: [] }), false);
  assert.equal(validCandidateSbom({ ...sbom, buildBinding: {} }), false);
  assert.equal(validCandidateSbom({ ...sbom, packages: [{}] }), false);
  // When the caller knows the candidate archive, the binding must name that archive.
  assert.equal(validCandidateSbom(sbom, hex), true);
  assert.equal(validCandidateSbom(sbom, 'b'.repeat(64)), false);
});

test('a host drill must name its host and have every step passing', () => {
  const drill = {
    passed: true,
    environment: { host: 'siyuan 3.8.12 / linux' },
    steps: [{ id: 'install', ok: true }, { id: 'verify', ok: true }, { id: 'rollback', ok: true }, { id: 'verify-again', ok: true }, { id: 'data', ok: true }],
    artifact: { sha256: hex },
  };
  assert.equal(validHostDrill(drill), true);
  assert.equal(validHostDrill({ ...drill, environment: { host: '' } }), false);
  assert.equal(validHostDrill({ ...drill, steps: [{ ok: true }, { ok: false }] }), false);
  assert.equal(validHostDrill({ ...drill, steps: [] }), false);
  // A token drill is not a drill: too few steps, or no rollback leg.
  assert.equal(validHostDrill({ ...drill, steps: [{ id: 'install', ok: true }] }), false);
  assert.equal(validHostDrill({ ...drill, steps: drill.steps.map((s) => ({ ...s, id: s.id.replace('rollback', 'x') })) }), false);
  assert.equal(validHostDrill({ ...drill, passed: 'yes' }), false);
  // A drill has to name the artifact it exercised.
  assert.equal(validHostDrill({ ...drill, artifact: {} }), false);
});

test('the digest predicate is strict about shape', () => {
  assert.equal(isSha256(hex), true);
  assert.equal(isSha256(hex.toUpperCase()), false);
  assert.equal(isSha256(hex.slice(1)), false);
  assert.equal(isSha256(` ${hex}`), false);
  assert.equal(isSha256(null), false);
});

test('a referenced local artifact is checked when it is still present', async () => {
  const { referencedArtifactStatus } = await import('../../scripts/publication/readiness-checks.mjs');
  const hex = 'a'.repeat(64);
  const record = { supplement: { path: '/tmp/x.tar.gz', sha256: hex } };
  // unknown: nothing to check
  assert.equal(referencedArtifactStatus({}, () => true, () => hex), 'unknown');
  // missing: the file is gone — reported separately, not treated as a mismatch
  assert.equal(referencedArtifactStatus(record, () => false, () => hex), 'missing');
  // match / mismatch when the file exists
  assert.equal(referencedArtifactStatus(record, () => true, () => hex), 'match');
  assert.equal(referencedArtifactStatus(record, () => true, () => 'b'.repeat(64)), 'mismatch');
});

test('a baseline review must be a passing, attributable review', async () => {
  const { validBaselineReview } = await import('../../scripts/publication/readiness-checks.mjs');
  const review = { conclusion: 'pass', reviewer: 'session-xyz', reviewedAt: '2026-12-07', scope: 'release readiness evidence at HEAD', findings: [] };
  assert.equal(validBaselineReview(review), true);
  assert.equal(validBaselineReview({ ...review, conclusion: 'findings-open' }), false);
  assert.equal(validBaselineReview({ ...review, findings: [{ id: 'F1' }] }), false);
  assert.equal(validBaselineReview({ ...review, reviewer: '' }), false);
  assert.equal(validBaselineReview({ ...review, scope: 'short' }), false);
  assert.equal(validBaselineReview({ ...review, reviewedAt: 'yesterday' }), false);
  assert.equal(validBaselineReview(null), false);
});

test('a downloaded supplement keeps the manifest-declared file name', async () => {
  const { supplementFileName } = await import('../../scripts/publication/readiness-checks.mjs');
  const hex = 'a'.repeat(64);
  // The verifier compares names; a digest-shaped temp name is rejected as unrecognized.
  assert.equal(supplementFileName({ sourceSupplement: { filename: 'e105-rc3-warning-source.tar.gz' } }, hex), 'e105-rc3-warning-source.tar.gz');
  assert.equal(supplementFileName({}, hex), `source-supplement-${hex.slice(0, 16)}.tar.gz`);
  assert.equal(supplementFileName(null, hex), `source-supplement-${hex.slice(0, 16)}.tar.gz`);
  assert.equal(supplementFileName({ sourceSupplement: { filename: 'x.zip' } }, hex), `source-supplement-${hex.slice(0, 16)}.tar.gz`);
});
