/**
 * Shape requirements for release evidence.
 *
 * These live in their own module so they can be exercised directly: a check that is
 * only reachable through a CLI is easy to get wrong and hard to test. Each predicate
 * answers "does this record actually carry what the release depends on", not "does a
 * file with this name exist".
 */

import { compareReleaseVersions, isCommitId } from './release-evidence.mjs';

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

const positiveInt = (value) => Number.isSafeInteger(value) && value > 0;
const distinct = (values) => new Set(values).size === values.length;
const empty = (value) => Array.isArray(value) && value.length === 0;

const validPriorArtifact = (prior, candidateSha, release) => isSha256(prior?.sha256)
  && prior.sha256 !== candidateSha && compareReleaseVersions(prior.version, release.version) === -1;

export function validDrillPairBinding(packageRecord, hostRecord, candidate, release) {
  if (release.legacy) return true;
  const packagePrior = packageRecord?.previousArtifact, hostPrior = hostRecord?.previousArtifact;
  return shaForCandidate(packageRecord?.artifact?.sha256, candidate)
    && shaForCandidate(hostRecord?.artifact?.sha256, candidate)
    && packageRecord.artifact.version === release.version && hostRecord.artifact.version === release.version
    && validPriorArtifact(packagePrior, candidate.archive.sha256, release)
    && validPriorArtifact(hostPrior, candidate.archive.sha256, release)
    && packagePrior.version === hostPrior.version && packagePrior.sha256 === hostPrior.sha256
    && (release.drillProfile !== 'web-pdf-0.1.10' || ['bytes', 'files', 'indexSha256', 'workerSha256'].every((key) =>
      packageRecord.artifact[key] === hostRecord.artifact[key] && packagePrior[key] === hostPrior[key]));
}

function orderedDrillSteps(ids, kind) {
  // Even without a release-specific profile, each transition gets a distinct,
  // ordered observation. A rollback/load-looking ID cannot stand for multiple legs.
  const install = ids.findIndex((id) => /^(?:baseline-)?install-(?:previous|old)(?:-|$)/.test(id));
  const upgrade = ids.findIndex((id) => /^(?:upgrade|upgrade-to-(?:candidate|new)|install-(?:candidate|new))$/.test(id));
  const rollback = ids.findIndex((id) => /^(?:rollback|rollback-to-(?:previous|old))$/.test(id));
  if (install < 0 || upgrade <= install || rollback <= upgrade) return false;
  if (kind === 'package') return true;
  const candidateChecks = ids.slice(upgrade + 1, rollback);
  const load = candidateChecks.findIndex((id) => /(?:^|-)(?:load|launch)(?:-|$)/.test(id));
  return load >= 0 && candidateChecks.slice(load + 1).some((id) => /(?:^|-)render(?:-|$)/.test(id));
}

const recordedInstall = (detail, artifact) => detail?.version === artifact.version && detail.installedFiles === artifact.files
  && detail.fullInstalledTreeMatchesArchive === true && detail.archiveSHA256Rechecked === true && isSha256(detail.treeSha256);
const recordedLoad = (detail, artifact) => detail?.version === artifact.version && detail.enabled === true && detail.incompatible === false
  && detail.loadPetalsJsMatchesArchive === true && detail.indexSha256 === artifact.indexSha256 && positiveInt(detail.runtimeHttpVerified);
const recordedRender = (detail) => detail?.frontend === 'browser-desktop' && named(detail.browser)
  && positiveInt(detail.blockSvg) && positiveInt(detail.inlineSvg) && detail.visibleWithGlyphs === true && detail.savedSourcesMatched === true
  && detail.pageErrors === 0 && detail.pluginHttpErrors === 0;

function validWebPdfDrill(record, candidate, release, kind, previousCandidate, inventory) {
  const { artifact, previousArtifact: prior, environment } = record;
  if (prior.version !== release.previousReleaseVersion || prior.sha256 !== previousCandidate?.archive?.sha256
    || artifact.bytes !== candidate.archive.bytes || artifact.files !== candidate.archive.files
    || prior.bytes !== previousCandidate.archive.bytes || prior.files !== previousCandidate.archive.files
    || ![artifact.indexSha256, artifact.workerSha256, prior.indexSha256, prior.workerSha256].every(isSha256)) return false;
  if (inventory && (inventory.fileMembers.find(({ path }) => path === 'index.js')?.sha256 !== artifact.indexSha256
    || inventory.fileMembers.find(({ path }) => path === 'typst-worker.mjs')?.sha256 !== artifact.workerSha256)) return false;

  const details = new Map(record.steps.map(({ id, detail }) => [id, detail]));
  const expected = kind === 'package' ? [
    'independently-verify-previous-and-candidate', 'cold-install-candidate', 'install-previous',
    'upgrade-to-candidate', 'rollback-to-previous', 'preset-format-upgrade-and-rollback-supplement',
  ] : [
    'cold-install-candidate', 'cold-load-candidate', 'cold-render-candidate',
    'baseline-install-previous', 'baseline-load-previous', 'baseline-render-previous',
    'upgrade-to-candidate', 'upgrade-load-candidate', 'upgrade-render-candidate',
    'rollback-to-previous', 'rollback-load-previous', 'render-after-rollback',
  ];
  const observed = [...details.keys()];
  let priorIndex = -1;
  for (const phase of expected) {
    const index = observed.indexOf(phase);
    if (index <= priorIndex) return false;
    priorIndex = index;
  }
  const d = (id) => details.get(id);
  const cold = d('cold-install-candidate'), upgrade = d('upgrade-to-candidate'), rollback = d('rollback-to-previous');
  const baseline = d(kind === 'package' ? 'install-previous' : 'baseline-install-previous');
  if (!recordedInstall(cold, artifact) || !recordedInstall(upgrade, artifact) || cold.treeSha256 !== upgrade.treeSha256
    || !recordedInstall(baseline, prior) || !recordedInstall(rollback, prior) || baseline.treeSha256 !== rollback.treeSha256
    || rollback.restoredExactPreviousTree !== true) return false;
  if (kind === 'package') {
    const compare = d('independently-verify-previous-and-candidate');
    return environment.scope === 'package' && compare?.sha256ReadBack === true && compare.pluginIdentityAndVersion === true
      && compare.distinctArchiveAndIndex === true && positiveInt(d('preset-format-upgrade-and-rollback-supplement')?.steps)
      && [baseline, upgrade, rollback].every((detail) => detail.syntheticNoteByteIdentical === true
        && detail.pluginSettingsByteIdentical === true && detail.presetByteIdentical === true);
  }
  return record.completedAllLegs === true && environment.loopbackOnly === true
    && upgrade.sameWorkspace === true && rollback.sameWorkspace === true
    && recordedLoad(d('cold-load-candidate'), artifact) && recordedLoad(d('upgrade-load-candidate'), artifact)
    && recordedLoad(d('baseline-load-previous'), prior) && recordedLoad(d('rollback-load-previous'), prior)
    && ['cold-render-candidate', 'baseline-render-previous', 'upgrade-render-candidate', 'render-after-rollback']
      .every((id) => recordedRender(d(id)));
}

export const validBoundDrill = (record, candidate, release, kind, { previousCandidate, inventory } = {}) => {
  if (!validHostDrill(record) || !shaForCandidate(record.artifact.sha256, candidate)) return false;
  if (!forRelease(record.releaseVersion, release)) return false;
  if (record.artifact.version !== undefined && record.artifact.version !== release.version) return false;
  const ids = record.steps.map((step) => step.id);
  const validScope = kind === 'package' ? record.environment.scope !== 'host'
    && /package drill|file-level|file replacement/i.test(JSON.stringify(record.environment)) : record.environment.scope === 'host';
  if (!validScope) return false;
  if (release.legacy) {
    return kind === 'package' || (ids.some((id) => /render|load|launch/i.test(id)) && ids.some((id) => /rollback/i.test(id)));
  }
  if (record.schema !== `typst-${kind}-upgrade-rollback-drill/1` || record.artifact.version !== release.version
    || !validPriorArtifact(record.previousArtifact, candidate.archive.sha256, release)
    || !ids.every((id) => typeof id === 'string' && /^[a-z0-9]+(?:[.-][a-z0-9]+)*$/.test(id) && !id.endsWith('\n'))
    || !distinct(ids) || !orderedDrillSteps(ids, kind)) return false;
  return release.drillProfile !== 'web-pdf-0.1.10' || validWebPdfDrill(record, candidate, release, kind, previousCandidate, inventory);
};

const MENU_PREFIX = 'siyuan-typst-math-document-export-';
const MENU_GROUP = `${MENU_PREFIX}group`;
const PEER_NAME = 'gate-peer-pdf-export';
const MENU_SUFFIX = ' (Provided by Typst Math)';
const sameItems = (actual, expected) => Array.isArray(actual) && actual.length === expected.length
  && expected.every((item, index) => item === actual[index]);
const ownedRoute = (row, id, parents) => row?.id === id && sameItems(row.path, [...parents, id]);
const pdfReadback = (pdf) => isSha256(pdf?.sha256) && positiveInt(pdf.bytes) && positiveInt(pdf.pages)
  && pdf.fullDocument === true && empty(pdf.clippedWords) && empty(pdf.blockers);

function savedBrowserOutputs(files) {
  const run = typeof files?.report === 'string' && /^run-[A-Za-z0-9]+(?=\/report\.json$)/.exec(files.report)?.[0];
  if (!run || typeof files.control !== 'string' || !/^run-[A-Za-z0-9]+\/report\.json$/.test(files.control)
    || /\s/.test(files.control) || /\s/.test(files.report) || files.control === files.report) return false;
  const outputs = [files.nativeHTML, files.peerPDF, files.printPDF, files.directPDF];
  return distinct(outputs) && outputs.every((path, index) => typeof path === 'string' && path.startsWith(`${run}/`)
    && path.endsWith(index === 0 ? '.zip' : '.pdf') && !/[\\\s]/.test(path)
    && path.split('/').every((part) => part !== '' && part !== '.' && part !== '..'));
}

/** Check the tracked observation, not merely its overall `passed` or a PDF-shaped path. */
export function validBoundBrowserMenu(record, expected, candidate, release) {
  if (record?.passed !== true || record.stock !== expected.stock || record.locale !== expected.locale
    || record.candidate?.version !== release.version || !shaForCandidate(record.candidate.sha256, candidate)
    || typeof record.chrome !== 'string' || !record.chrome.startsWith('Chrome/')
    || record.isolation?.loopbackOnly !== true || record.isolation.distinctNamespaces !== true
    || record.isolation.livePidsAfterCleanup !== 0) return false;
  const { native, menu, coexistence, print, direct, files } = record;
  const nativeIds = ['exportHTML_SiYuan', 'exportHTML_Markdown'];
  if (native?.stockMenuUnchanged !== true || native.completedNativeZip !== true
    || !Array.isArray(native.html) || !sameItems(native.html.map((row) => row?.id), nativeIds)
    || !native.html.every((row, index) => ownedRoute(row, nativeIds[index], ['export']) && row.disabled === false)
    || !Array.isArray(native.nativeResponses)
    || !['/api/export/exportHTML', '/api/export/exportBrowserHTML'].every((url) =>
      native.nativeResponses.some((row) => row?.url === url && row.status === 200))) return false;

  const group = menu?.candidateGroup;
  const leafIds = ['portable-html', 'compact-zip', 'browser-print', 'direct-pdf'].map((suffix) => `${MENU_PREFIX}${suffix}`);
  const directLabel = expected.locale === 'zh-CN' ? '直接下载 PDF（固定排版）' : 'Download PDF (fixed layout)';
  if (!ownedRoute(group, MENU_GROUP, ['plugin']) || !named(group.label) || !group.label.endsWith(MENU_SUFFIX)
    || group.visible !== true || group.hit !== true || group.disabled !== false
    || !Array.isArray(menu.leaves) || !sameItems(menu.leaves.map((row) => row?.id), leafIds)
    || !menu.leaves.every((row, index) => ownedRoute(row, leafIds[index], ['plugin', MENU_GROUP])
      && named(row.label) && row.label.endsWith(MENU_SUFFIX))
    || menu.leaves[3].label !== `${directLabel}${MENU_SUFFIX}` || !Array.isArray(menu.trusted)
    || ![nativeIds[0], `${PEER_NAME}-direct-pdf`, leafIds[2], leafIds[3]].every((id) =>
      menu.trusted.filter((row) => row?.id === id && row.trusted === true).length === 1)) return false;
  if (coexistence?.samePage !== true || coexistence.independentSubmenus !== true
    || coexistence.exactDuplicateLabel !== menu.leaves[3].label || coexistence.peerInvocations !== 1 || coexistence.peerConfirmations !== 1
    || coexistence.peerCountUnchangedByCandidateAB !== true || coexistence.nativeOriginalDispatched !== true
    || coexistence.peer?.kind !== 'synthetic-local-petal' || coexistence.peer.name !== PEER_NAME
    || !isSha256(coexistence.peer.index) || coexistence.peer.notJeffeyChouRelease !== true || !named(coexistence.peerMarker)) return false;

  const events = print?.afterPrint;
  return print?.realChromePreview === true && print.realChooser === true && Array.isArray(events) && events.length === 3
    && sameItems(events[0], ['click', true]) && sameItems(events[1], ['beforeprint']) && sameItems(events[2], ['afterprint'])
    && pdfReadback(print.pdf) && direct?.realDownload === 'completed' && direct.printTargets === 0 && direct.printFrames === 0
    && direct.externalRequests === 0 && pdfReadback(direct.pdf) && print.pdf.sha256 !== direct.pdf.sha256 && savedBrowserOutputs(files);
}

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
