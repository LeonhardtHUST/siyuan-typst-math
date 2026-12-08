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
 *   4. writes `final-candidate.json` and `source-offer-pair.json` **into the workspace**.
 *
 * It writes nothing version-controlled unless `--apply` is given (scratch stays under
 * the gitignored `tmp/`), and `--apply`
 * only copies the two receipts into their documented locations. Creating those files
 * is what flips the readiness report, so it must be a deliberate act after the
 * publisher has approved the candidate — never a side effect of a build.
 *
 *   node scripts/publication/prepare-candidate.mjs --supplement <tar.gz> [--workspace <dir>] [--apply]
 */

import { createHash } from 'node:crypto';
import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { basename, dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const repo = fileURLToPath(new URL('../../', import.meta.url));
const argv = process.argv.slice(2);
const option = (name) => {
  const index = argv.indexOf(name);
  return index === -1 ? null : argv[index + 1] ?? null;
};
const apply = argv.includes('--apply');
const supplement = option('--supplement');
// Where a CI runner can fetch the same bytes. Recorded in the pairing so the publish
// gate can verify the source offer on a machine that never had the bundle.
const supplementUrl = option('--supplement-url');
if (!supplement) {
  console.error('usage: node scripts/publication/prepare-candidate.mjs --supplement <tar.gz> [--supplement-url <https url>] [--workspace <dir>] [--apply]');
  process.exit(2);
}
const supplementPath = resolve(supplement);
if (!existsSync(supplementPath)) {
  console.error(`supplement not found: ${supplementPath}`);
  process.exit(2);
}
const workspace = resolve(option('--workspace') ?? join(repo, 'tmp', `candidate-${Date.now()}`));
mkdirSync(workspace, { recursive: true });

const node = process.execPath;
const sha256 = (file) => createHash('sha256').update(readFileSync(file)).digest('hex');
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
const failedSteps = (receipt.steps ?? []).filter((row) => row.status !== 0).map((row) => row.label);
if (failedSteps.length > 0 || receipt.reconcile?.ok !== true) {
  console.error(`local verification did not pass (failed steps: ${failedSteps.join(', ') || 'none'}; reconcile ok: ${receipt.reconcile?.ok}) — stopping before any candidate record is written`);
  process.exit(1);
}
const archivePath = join(workspace, 'package.zip');
const archiveSha256 = sha256(archivePath);

// 2. SBOM bound to this build
const ledgerPath = join(workspace, 'capture.json.modules.json');
const sbomPath = join(workspace, 'sbom.json');
step('sbom', node, ['scripts/publication/sbom.mjs', '--capture', ledgerPath, '--out', sbomPath, '--name', 'siyuan-typst-math candidate']);
const sbom = JSON.parse(readFileSync(sbomPath, 'utf8'));
sbom.buildBinding = {
  archive: { path: archivePath, sha256: archiveSha256, bytes: readFileSync(archivePath).byteLength },
  moduleLedgerSha256: sha256(ledgerPath),
  localVerifyReceiptSha256: sha256(receiptPath),
  gate: receipt.gate,
  reconcile: receipt.reconcile,
};
writeFileSync(sbomPath, `${JSON.stringify(sbom, null, 2)}\n`);

// 3. source-offer pairing
const pairPath = join(workspace, 'source-offer-pair.json');
const pairing = spawnSync('python3', ['scripts/publication/verify-source-offer.py', archivePath, supplementPath], { cwd: repo, encoding: 'utf8' });
if (pairing.status !== 0) {
  console.error(`[pairing] failed with exit ${pairing.status}\n${pairing.stdout ?? ''}${pairing.stderr ?? ''}`);
  process.exit(1);
}
const pairingResult = JSON.parse(pairing.stdout);
if (pairingResult.pass !== true) {
  console.error('[pairing] verifier did not return pass');
  process.exit(1);
}

// The staged tree's content digest. A structural verify cannot tell whether the bytes
// changed after staging, so the digest is recorded for comparison wherever the
// artifacts are downloaded again — and an unreadable digest is a failure, not a null.
const readStageDigest = () => {
  const verify = spawnSync(node, ['scripts/publication/npm-stage.mjs', '--verify', join(workspace, 'npm-stage')], { cwd: repo, encoding: 'utf8' });
  if (verify.status !== 0) {
    console.error(`[npm-stage verify] failed with exit ${verify.status}\n${(verify.stdout ?? '')}${(verify.stderr ?? '')}`);
    process.exit(1);
  }
  const match = /stageDigest ([0-9a-f]{64})/.exec(verify.stdout ?? '');
  if (match === null) {
    console.error('[npm-stage verify] printed no stageDigest; refusing to record a candidate without one');
    process.exit(1);
  }
  return match[1];
};

// 4. records, scratch first
const candidateRecord = {
  schema: 'typst-final-candidate/1',
  preparedAt: new Date().toISOString(),
  archive: { path: archivePath, sha256: archiveSha256, bytes: readFileSync(archivePath).byteLength, files: receipt.artifact.files },
  gate: receipt.gate,
  npmStage: receipt.npmStage,
  npmStageDigest: readStageDigest(),
  smoke: receipt.smoke,
  reconcile: receipt.reconcile,
  sbom: { path: sbomPath, sha256: sha256(sbomPath), packages: sbom.packages.length },
  localVerify: { path: receiptPath, sha256: sha256(receiptPath) },
  preparedBy: 'scripts/publication/prepare-candidate.mjs',
  authorization: 'This record does not grant permission to publish. Publication requires the policy gates in PUBLICATION_POLICY.json plus an explicit release decision.',
  // The archive is only meaningful for the tree it was built from: a candidate that
  // lags behind HEAD would vouch for a different codebase.
  commit: (await import('node:child_process')).execFileSync('git', ['rev-parse', 'HEAD'], { cwd: repo, encoding: 'utf8' }).trim(),
};
const pairRecord = {
  schema: 'typst-source-offer-pair/1',
  preparedAt: new Date().toISOString(),
  candidate: { archive: archivePath, sha256: archiveSha256 },
  supplement: {
    ...(supplementUrl ? { publicUrl: supplementUrl } : {}), path: supplementPath, name: basename(supplementPath), sha256: sha256(supplementPath) },
  verifier: pairingResult,
};
writeFileSync(join(workspace, 'final-candidate.json'), `${JSON.stringify(candidateRecord, null, 2)}\n`);
writeFileSync(pairPath, `${JSON.stringify(pairRecord, null, 2)}\n`);

console.log(`\ncandidate bundle prepared in ${workspace}`);
console.log(`  archive  ${archiveSha256}`);
console.log(`  sbom     ${sbom.packages.length} packages`);
console.log(`  pairing  pass`);
if (!apply) {
  console.log('\nNothing was copied into the repository. Re-run with --apply after the candidate is approved to place:');
  console.log('  docs/engineering/evidence/E6-02/final-candidate.json');
  console.log('  docs/engineering/evidence/E6-02/source-offer-pair.json');
  process.exit(0);
}
// --apply: move the records into their documented locations. The SBOM is one of them:
// it has to describe *this* candidate, otherwise readiness keeps a green SBOM bound to
// an older archive while the candidate moved on.
const targetDir = join(repo, 'docs', 'engineering', 'evidence', 'E6-02');
mkdirSync(targetDir, { recursive: true });
for (const name of ['final-candidate.json', 'source-offer-pair.json']) {
  const source = join(workspace, name);
  const destination = join(targetDir, name);
  copyFileSync(source, destination);
  console.log(`applied ${destination.slice(repo.length)}`);
}
const sbomDestination = join(repo, 'docs', 'licenses', 'sbom-final-candidate.json');
copyFileSync(join(workspace, 'sbom.json'), sbomDestination);
console.log(`applied ${sbomDestination.slice(repo.length)}`);
console.log('Readiness now sees these records; publication authority still belongs to the publisher.');
