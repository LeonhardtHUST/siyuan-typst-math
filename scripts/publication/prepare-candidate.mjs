#!/usr/bin/env node
/**
 * Prepare a release candidate bundle in scratch space.
 *
 * The runbook used to describe this as several hand-run commands; two of those
 * commands were wrong when written, which is why the steps now live in code.
 *
 * What it does, in order, stopping at the first failure:
 *   1. `scripts/test/local-verify.mjs --out <workspace>` (build → gate → npm stage →
 *      smoke → capture → reconciliation), then reads its consolidated receipt;
 *   2. `scripts/publication/sbom.mjs` for that build, with a buildBinding added;
 *   3. `scripts/publication/verify-source-offer.py` against the supplied supplement;
 *   4. writes `final-candidate.json`, `source-offer-pair.json`, and `sbom.json` into scratch.
 *
 * `--apply` may copy the three receipts only into the selected 0.1.10+ evidence
 * directory, without overwriting anything. The 0.1.9 legacy evidence is read-only.
 * Copying is a deliberate act after the publisher has approved the candidate —
 * never a side effect of a build.
 *
 *   node scripts/publication/prepare-candidate.mjs --supplement <tar.gz> [--workspace <dir>] [--apply]
 */

import { constants, copyFileSync, existsSync, mkdirSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { execFileSync, spawnSync } from 'node:child_process';
import { basename, dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { inventoryReleaseArchive } from '../check-release.mjs';
import {
  candidateEvidenceDestinations, isRegularFile, readEvidenceJson, releaseEvidenceLayout,
  releasePluginDigestAtCommit, sha256,
} from './release-evidence.mjs';
import { validBoundCandidateSbom, validBoundSourceOfferPair, validFinalCandidate } from './readiness-checks.mjs';

const repo = realpathSync(fileURLToPath(new URL('../../', import.meta.url)));
const argv = process.argv.slice(2);
const stop = (message, code = 1) => {
  console.error(message);
  process.exit(code);
};
const option = (name) => {
  const index = argv.indexOf(name);
  if (index === -1) return null;
  const value = argv[index + 1];
  if (!value?.trim() || value.startsWith('--') || index !== argv.lastIndexOf(name)) stop(`${name} requires one value`, 2);
  return value;
};
const apply = argv.includes('--apply');
const pkg = readEvidenceJson(join(repo, 'package.json'))?.record;
const plugin = readEvidenceJson(join(repo, 'plugin.json'))?.record;
const release = releaseEvidenceLayout(pkg, plugin);
if (!release || typeof pkg.name !== 'string' || pkg.name !== plugin.name) {
  stop('package.json and plugin.json must have matching names and supported versions (0.1.9 or 0.1.10+)', 2);
}
if (apply && release.legacy) stop('0.1.9 legacy evidence is read-only; --apply requires version 0.1.10+', 2);
const supplement = option('--supplement');
// Where a CI runner can fetch the same bytes. Recorded in the pairing so the publish
// gate can verify the source offer on a machine that never had the bundle.
const supplementUrl = option('--supplement-url');
if (!supplement) {
  console.error('usage: node scripts/publication/prepare-candidate.mjs --supplement <tar.gz> [--supplement-url <https url>] [--workspace <dir>] [--apply]');
  process.exit(2);
}
const supplementPath = resolve(supplement);
if (!isRegularFile(supplementPath)) stop(`supplement not found: ${supplementPath}`, 2);
if (supplementUrl !== null && !/^https:\/\//.test(supplementUrl)) stop('--supplement-url requires an HTTPS URL', 2);
const workspace = resolve(option('--workspace') ?? join(repo, 'tmp', `candidate-${Date.now()}`));
const git = (...args) => execFileSync('git', args, { cwd: repo, encoding: 'utf8' }).trim();
const isClean = () => git('status', '--porcelain=v1', '--untracked-files=all').length === 0;
const commit = git('rev-parse', 'HEAD');
if (!isClean()) stop('commit the build inputs and use a clean checkout before preparing a candidate', 2);
const pluginDigest = releasePluginDigestAtCommit(repo, commit, release.version, release.legacy, plugin.name);
if (pluginDigest === null || sha256(readFileSync(join(repo, 'plugin.json'))) !== pluginDigest) {
  stop('the selected release manifests must describe the version and plugin in HEAD before preparing a candidate', 2);
}
mkdirSync(workspace, { recursive: true });

const node = process.execPath;
const sha256Of = (file) => sha256(readFileSync(file));
const step = (label, command, args) => {
  console.log(`[${label}] ${command} ${args.join(' ')}`);
  const result = spawnSync(command, args, { cwd: repo, encoding: 'utf8' });
  if (result.status !== 0) {
    console.error(`[${label}] failed with exit ${result.status}\n${(result.stdout ?? '').slice(-2000)}${(result.stderr ?? '').slice(-2000)}`);
    process.exit(result.status ?? 1);
  }
  return result;
};

// 1. build + gate + stage + smoke + capture + reconcile
step('local-verify', node, ['scripts/test/local-verify.mjs', '--out', workspace]);
const receiptPath = join(workspace, 'local-verify.json');
const receipt = JSON.parse(readFileSync(receiptPath, 'utf8'));
// The receipt records every step's exit code rather than a single boolean, so the
// gate here is: no step failed, and the provenance reconciliation passed.
const steps = Array.isArray(receipt?.steps) ? receipt.steps : [];
const failedSteps = steps.filter((row) => row?.status !== 0).map((row) => row?.label ?? '(unnamed)');
if (steps.length === 0 || failedSteps.length > 0
  || receipt.reconcile?.ok !== true || receipt.gate?.ok !== true || receipt.smoke?.ok !== true) {
  console.error(`local verification did not pass (failed steps: ${failedSteps.join(', ') || 'none'}; reconcile ok: ${receipt.reconcile?.ok}) — stopping before any candidate record is written`);
  process.exit(1);
}
const archivePath = join(workspace, 'package.zip');
const archive = inventoryReleaseArchive(readFileSync(archivePath));
const archiveSha256 = archive.sha256;
if (receipt.artifact?.archiveSha256 !== archiveSha256 || receipt.reconcile.archiveSha256 !== archiveSha256
  || receipt.artifact.files !== archive.files || archive.fileMembers.find((member) => member.path === 'plugin.json')?.sha256 !== pluginDigest) {
  stop('archive, manifest, and local verification disagree — stopping before any candidate record is written');
}

// 2. SBOM bound to this build
const ledgerPath = join(workspace, 'capture.json.modules.json');
const sbomPath = join(workspace, 'sbom.json');
step('sbom', node, ['scripts/publication/sbom.mjs', '--capture', ledgerPath, '--out', sbomPath, '--name', 'siyuan-typst-math candidate']);
const sbom = JSON.parse(readFileSync(sbomPath, 'utf8'));
sbom.buildBinding = {
  releaseVersion: release.version,
  archive: { path: archivePath, sha256: archiveSha256, bytes: archive.compressedBytes },
  moduleLedgerSha256: sha256Of(ledgerPath),
  localVerifyReceiptSha256: sha256Of(receiptPath),
  gate: receipt.gate,
  reconcile: receipt.reconcile,
};
writeFileSync(sbomPath, `${JSON.stringify(sbom, null, 2)}\n`);

// 3. source-offer pairing
const pairPath = join(workspace, 'source-offer-pair.json');
const supplementSha256 = sha256Of(supplementPath);
const pairing = spawnSync('python3', ['scripts/publication/verify-source-offer.py', archivePath, supplementPath], { cwd: repo, encoding: 'utf8' });
if (pairing.status !== 0) {
  console.error(`[pairing] failed with exit ${pairing.status}\n${pairing.stdout ?? ''}${pairing.stderr ?? ''}`);
  process.exit(1);
}
const pairingResult = JSON.parse(pairing.stdout);
if (pairingResult.pass !== true || pairingResult.packageSha256 !== archiveSha256 || pairingResult.supplementSha256 !== supplementSha256) {
  stop('[pairing] verifier did not pass for the selected digests');
}

// The staged tree's content digest. A structural verify cannot tell whether the bytes
// changed after staging, so the digest is recorded for comparison wherever the
// artifacts are downloaded again — and an unreadable digest is a failure, not a null.
const readStageDigest = () => {
  const stageRoot = join(workspace, 'npm-stage');
  const verify = spawnSync(node, ['scripts/publication/npm-stage.mjs', '--verify', stageRoot], { cwd: repo, encoding: 'utf8' });
  if (verify.status !== 0) {
    console.error(`[npm-stage verify] failed with exit ${verify.status}\n${(verify.stdout ?? '')}${(verify.stderr ?? '')}`);
    process.exit(1);
  }
  const match = /\bstageDigest ([0-9a-f]{64})\r?$/m.exec(verify.stdout ?? '');
  if (match === null) {
    console.error('[npm-stage verify] printed no stageDigest; refusing to record a candidate without one');
    process.exit(1);
  }
  if (sha256Of(join(stageRoot, 'plugin.json')) !== pluginDigest) {
    stop('[npm-stage verify] staged plugin.json differs from the selected archive and commit');
  }
  return match[1];
};

// 4. records, scratch first
const candidateRecord = {
  schema: 'typst-final-candidate/1',
  releaseVersion: release.version,
  preparedAt: new Date().toISOString(),
  archive: { path: archivePath, sha256: archiveSha256, bytes: archive.compressedBytes, files: archive.files },
  gate: receipt.gate,
  npmStage: receipt.npmStage,
  npmStageDigest: readStageDigest(),
  smoke: receipt.smoke,
  reconcile: receipt.reconcile,
  sbom: { path: release.legacy ? sbomPath : release.sbom, sha256: sha256Of(sbomPath), packages: sbom.packages.length },
  localVerify: { path: receiptPath, sha256: sha256Of(receiptPath) },
  preparedBy: 'scripts/publication/prepare-candidate.mjs',
  authorization: 'This record does not grant permission to publish. Publication requires the policy gates in PUBLICATION_POLICY.json plus an explicit release decision.',
  commit,
};
const pairRecord = {
  schema: 'typst-source-offer-pair/1',
  releaseVersion: release.version,
  preparedAt: new Date().toISOString(),
  candidate: { archive: archivePath, sha256: archiveSha256 },
  supplement: {
    ...(supplementUrl ? { publicUrl: supplementUrl } : {}), path: supplementPath, name: basename(supplementPath), sha256: supplementSha256 },
  verifier: pairingResult,
};
if (commit !== git('rev-parse', 'HEAD') || !isClean()) {
  stop('HEAD or the checkout changed during candidate preparation; repeat against a stable clean checkout');
}
if (!validFinalCandidate(candidateRecord, release) || !validBoundSourceOfferPair(pairRecord, candidateRecord, release)
  || !validBoundCandidateSbom(readEvidenceJson(sbomPath), candidateRecord, release)) {
  stop('inconsistent candidate, SBOM, or pairing receipt; refusing to record the candidate');
}
writeFileSync(pairPath, `${JSON.stringify(pairRecord, null, 2)}\n`);
writeFileSync(join(workspace, 'final-candidate.json'), `${JSON.stringify(candidateRecord, null, 2)}\n`);

console.log(`\ncandidate bundle prepared in ${workspace}`);
console.log(`  archive  ${archiveSha256}`);
console.log(`  sbom     ${sbom.packages.length} packages`);
console.log(`  pairing  pass`);
if (!apply) {
  console.log('\nNothing was copied into the repository.');
  if (release.legacy) {
    console.log('0.1.9 legacy evidence is read-only; no --apply destinations.');
  } else {
    console.log('After approval, --apply can place:');
    for (const [, destination] of candidateEvidenceDestinations(release)) console.log(`  ${destination}`);
  }
  process.exit(0);
}
const targets = candidateEvidenceDestinations(release);
const targetDir = join(repo, dirname(release.candidate));
mkdirSync(targetDir, { recursive: true });
if (realpathSync(targetDir) !== targetDir || targets.some(([, destination]) => existsSync(join(repo, destination)))) {
  stop('refusing to copy over existing evidence or into an aliased evidence directory; scratch receipts remain available');
}
for (const [name, destination] of targets) {
  copyFileSync(join(workspace, name), join(repo, destination), constants.COPYFILE_EXCL);
  console.log(`applied ${destination}`);
}
console.log('Readiness now sees these records; publication authority still belongs to the publisher.');
