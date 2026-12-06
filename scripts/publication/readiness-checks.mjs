/**
 * Shape requirements for release evidence.
 *
 * These live in their own module so they can be exercised directly: a check that is
 * only reachable through a CLI is easy to get wrong and hard to test. Each predicate
 * answers "does this record actually carry what the release depends on", not "does a
 * file with this name exist".
 */

export const isSha256 = (value) => typeof value === 'string' && /^[0-9a-f]{64}$/.test(value);

/** A final candidate needs a hashed archive with a real file count, a staging digest and a clean reconcile. */
export const validFinalCandidate = (record) => record !== null
  && isSha256(record.archive?.sha256)
  && Number.isInteger(record.archive?.files) && record.archive.files > 0
  && isSha256(record.npmStageDigest)
  && record.reconcile?.ok === true;

/** A source-offer pairing needs a passing verifier and both digests. */
export const validSourceOfferPair = (record) => record !== null
  && record.verifier?.pass === true
  && isSha256(record.candidate?.sha256)
  && isSha256(record.supplement?.sha256);

/** A candidate SBOM must be a real SPDX document bound to a hashed archive. */
export const validCandidateSbom = (record) => record !== null
  && typeof record.spdxVersion === 'string' && /^SPDX-2\.\d+$/.test(record.spdxVersion)
  && Array.isArray(record.packages) && record.packages.length > 0
  && isSha256(record.buildBinding?.archive?.sha256);

/** A host drill must have run somewhere real and passed every step. */
export const validHostDrill = (record) => record !== null
  && record.passed === true
  && typeof record.environment?.host === 'string' && record.environment.host.length > 0
  && Array.isArray(record.steps) && record.steps.length > 0
  && record.steps.every((step) => step?.ok === true);

/**
 * Optional deep check: when a receipt references a local file that still exists,
 * the recorded digest must match. A receipt whose artifact is gone stays "valid shape"
 * but cannot prove anything, so the caller reports that separately.
 */
export const referencedArtifactStatus = (record, exists, readBytes) => {
  const path = record?.supplement?.path;
  const expected = record?.supplement?.sha256;
  if (typeof path !== 'string' || !isSha256(expected)) return 'unknown';
  if (!path.startsWith('/') || !exists(path)) return 'missing';
  const actual = readBytes(path);
  return actual === expected ? 'match' : 'mismatch';
};
