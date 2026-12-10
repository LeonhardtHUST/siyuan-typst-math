/**
 * Shape requirements for release evidence.
 *
 * These live in their own module so they can be exercised directly: a check that is
 * only reachable through a CLI is easy to get wrong and hard to test. Each predicate
 * answers "does this record actually carry what the release depends on", not "does a
 * file with this name exist".
 */

import { isCommitId } from './release-evidence.mjs';

export const isSha256 = (value) => typeof value === 'string' && value.length === 64 && /^[0-9a-f]{64}$/.test(value);

const named = (value) => typeof value === 'string' && value.trim().length > 0;
const forRelease = (version, release) => release != null
  && ((release.legacy && version === undefined) || version === release.version);
const shaForCandidate = (sha, candidate) => isSha256(sha) && sha === candidate?.archive?.sha256;

/**
 * A final candidate needs a hashed archive with a real file count, a staging digest
 * and a clean reconcile — and the reconcile has to describe *this* archive. A record
 * whose reconcile points at a different archive (or whose gate failed) is not a pass.
 */
export const validFinalCandidate = (record, release = null) => record != null
  && isSha256(record.archive?.sha256)
  && Number.isInteger(record.archive?.files) && record.archive.files > 0
  && isSha256(record.npmStageDigest)
  && record.reconcile?.ok === true
  && record.reconcile.archiveSha256 === record.archive.sha256
  && record.gate?.ok === true
  && record.smoke?.ok === true
  && Number.isInteger(record.npmStage?.files) && record.npmStage.files > 0
  && (release === null || (
    record.schema === 'typst-final-candidate/1'
    && forRelease(record.releaseVersion, release)
    && isCommitId(record.commit, release.legacy)
    && named(record.archive.path)
    && Number.isSafeInteger(record.archive.bytes) && record.archive.bytes > 0
    && isSha256(record.sbom?.sha256)
    && (release.legacy || record.sbom.path === release.sbom)
    && Number.isInteger(record.sbom?.packages) && record.sbom.packages > 0
    && named(record.localVerify?.path) && isSha256(record.localVerify.sha256)
  ));

/** The report supports offline record inspection, but rejects a changed receipt if present. */
export const validLocalVerifyReceipt = (record, candidate) => record?.sha256 === candidate.localVerify.sha256
  && record.record?.gate?.ok === true
  && record.record?.smoke?.ok === true
  && record.record?.reconcile?.ok === true
  && record.record.reconcile.archiveSha256 === candidate.archive.sha256
  && record.record?.artifact?.archiveSha256 === candidate.archive.sha256
  && record.record.artifact.files === candidate.archive.files;

/**
 * A source-offer pairing needs a passing verifier and both digests — and the two
 * views of each digest (record top level vs verifier) must agree, otherwise the
 * receipt contradicts itself and proves nothing about either artifact.
 */
export const validSourceOfferPair = (record) => record != null
  && record.verifier?.pass === true
  && isSha256(record.candidate?.sha256)
  && isSha256(record.supplement?.sha256)
  && record.verifier.packageSha256 === record.candidate.sha256
  && record.verifier.supplementSha256 === record.supplement.sha256
  // The supplement has to be a different artifact: pointing "corresponding source"
  // at the package itself would satisfy every digest check and prove nothing.
  && record.supplement.sha256 !== record.candidate.sha256;

export const validBoundSourceOfferPair = (record, candidate, release) => validSourceOfferPair(record)
  && record.schema === 'typst-source-offer-pair/1'
  && forRelease(record.releaseVersion, release)
  && shaForCandidate(record.candidate.sha256, candidate);

/**
 * A candidate SBOM must be a real SPDX document whose packages are identifiable and
 * whose binding names a hashed archive; when the caller knows which archive is the
 * candidate, the binding must be that one.
 */
export const validCandidateSbom = (record, expectedArchiveSha256 = null) => record != null
  && typeof record.spdxVersion === 'string' && /^SPDX-2\.\d+$/.test(record.spdxVersion)
  && Array.isArray(record.packages) && record.packages.length > 0
  && record.packages.every((entry) => typeof entry?.name === 'string' && entry.name.length > 0)
  && isSha256(record.buildBinding?.archive?.sha256)
  && (expectedArchiveSha256 === null || record.buildBinding.archive.sha256 === expectedArchiveSha256);

export const validBoundCandidateSbom = (document, candidate, release) => {
  const record = document?.record;
  const binding = record?.buildBinding;
  return isSha256(candidate?.archive?.sha256)
    && validCandidateSbom(record, candidate.archive.sha256)
    && forRelease(binding.releaseVersion, release)
    && document.sha256 === candidate.sbom?.sha256
    && record.packages.length === candidate.sbom?.packages
    && binding.archive.bytes === candidate.archive.bytes
    && isSha256(binding.moduleLedgerSha256)
    && isSha256(binding.localVerifyReceiptSha256)
    && binding.localVerifyReceiptSha256 === candidate.localVerify?.sha256
    && binding.gate?.ok === true
    && binding.reconcile?.ok === true
    && binding.reconcile.archiveSha256 === candidate.archive.sha256;
};

/**
 * A host drill must have run somewhere real and passed every step. A single trivially
 * true step is not a drill: the sequence has to cover install/verify and rollback.
 */
export const validHostDrill = (record) => record != null
  && record.passed === true
  && typeof record.environment?.host === 'string' && record.environment.host.length > 0
  && Array.isArray(record.steps) && record.steps.length >= 5
  && record.steps.every((step) => step?.ok === true)
  && record.steps.some((step) => /rollback|回滚/i.test(String(step.id ?? '')))
  // Name the artifact under test, otherwise the drill validates some other build.
  && isSha256(record.artifact?.sha256);

export const validBoundDrill = (record, candidate, release, kind) => {
  if (!validHostDrill(record) || !shaForCandidate(record.artifact.sha256, candidate)) return false;
  if (!forRelease(record.releaseVersion, release)) return false;
  if (record.artifact.version !== undefined && record.artifact.version !== release.version) return false;
  if (!release.legacy && record.schema !== `typst-${kind}-upgrade-rollback-drill/1`) return false;
  if (kind === 'package') {
    return record.environment.scope !== 'host'
      && /package drill|file-level|file replacement/i.test(JSON.stringify(record.environment));
  }
  const ids = record.steps.map((step) => String(step.id ?? ''));
  return record.environment.scope === 'host'
    && ids.some((id) => /render|load|launch/i.test(id))
    && ids.some((id) => /rollback/i.test(id));
};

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

/**
 * A baseline review is evidence only if it says what was reviewed, who reviewed it,
 * and concluded `pass`. A path that points at a findings-open record — or at nothing —
 * must not close the gate.
 */
export const validBaselineReview = (record) => record !== null
  && record.conclusion === 'pass'
  && typeof record.reviewer === 'string' && record.reviewer.length > 0
  && typeof record.reviewedAt === 'string' && /^\d{4}-\d{2}-\d{2}/.test(record.reviewedAt)
  && typeof record.scope === 'string' && record.scope.length > 10
  && Array.isArray(record.findings) && record.findings.length === 0;

/**
 * Decide how a pairing can be satisfied. `local` means the bundle is on disk with a
 * matching digest; `remote` means it is absent locally but a public URL is recorded, so
 * the caller must download and verify it before the pairing counts.
 */
export const sourceOfferMode = (record, exists) => {
  const path = record?.supplement?.path;
  if (typeof path === 'string' && path.length > 0 && exists(path)) return 'local';
  const url = record?.supplement?.publicUrl;
  if (typeof url === 'string' && /^https:\/\//.test(url)) return 'remote';
  return 'missing';
};

/**
 * Where a downloaded supplement must be written. The verifier compares the file name
 * with the manifest's declared name, so a digest-shaped temp name is rejected even when
 * the bytes are right.
 */
export const supplementFileName = (manifest, sha256) => {
  const declared = manifest?.sourceSupplement?.filename;
  if (typeof declared === 'string' && !/[/\\\x00]/.test(declared) && declared.endsWith('.tar.gz')) return declared;
  return `source-supplement-${String(sha256).slice(0, 16)}.tar.gz`;
};
