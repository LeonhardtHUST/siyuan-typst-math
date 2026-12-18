#!/usr/bin/env node
/**
 * Report the 15 release prerequisites. This does not prepare evidence or publish.
 *
 *   node scripts/publication/release-readiness.mjs [--json] [--require-ready]
 *     [--allow-download] [--verify-pairing] [--artifact <package.zip>]
 *     [--stage-digest <sha256>]
 *
 * For 0.1.10+, readiness requires the recomputed stage digest as well as the
 * archive bytes. CI can pass the digest it already checked on the downloaded stage.
 */

import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { inventoryReleaseArchive, MAX_ARCHIVE_BYTES } from '../check-release.mjs';
import {
  evidenceFilePath, isRegularFile, readEvidenceJson, releaseEvidenceLayout,
  releasePluginDigestAtCommit, matchesStockTarget, sha256,
} from './release-evidence.mjs';
import {
  isSha256, sourceOfferMode, supplementFileName, validBaselineReview,
  validBoundBrowserMenu, validBoundCandidateSbom, validBoundDrill, validBoundSourceOfferPair,
  validDrillPairBinding, validFinalCandidate, validLocalVerifyReceipt,
} from './readiness-checks.mjs';

const repositoryRoot = fileURLToPath(new URL('../../', import.meta.url));
const policyPath = 'docs/engineering/PUBLICATION_POLICY.json';
const obl14ReviewPath = 'docs/engineering/evidence/E6-02/obl14-independent-review.json';

function readBoundArchive(repo, release, candidate, path, pluginName) {
  if (!candidate || typeof path !== 'string' || candidate.archive.bytes > MAX_ARCHIVE_BYTES) return null;
  try {
    const metadata = statSync(path);
    if (!metadata.isFile() || metadata.size !== candidate.archive.bytes) return null;
    const bytes = readFileSync(path);
    if (bytes.length !== candidate.archive.bytes || sha256(bytes) !== candidate.archive.sha256) return null;
    const pluginDigest = releasePluginDigestAtCommit(repo, candidate.commit, release.version, release.legacy, pluginName);
    if (pluginDigest === null) return null;
    const archive = inventoryReleaseArchive(bytes);
    return archive.files === candidate.archive.files
      && archive.fileMembers.find((entry) => entry.path === 'plugin.json')?.sha256 === pluginDigest ? archive : null;
  } catch {
    return null;
  }
}

function isAncestor(repo, commit) {
  // Caller has checked the archive binding, including the commit ID and Git tree.
  try {
    execFileSync('git', ['merge-base', '--is-ancestor', commit, 'HEAD'], { cwd: repo, stdio: 'ignore' });
    return true;
  } catch {
    return false;
  }
}

async function checkSourceOffer({ repo, readJson, release, candidate, archivePath, archiveBound, artifactOverride, allowDownload, verifyPairing }) {
  const fail = (reason) => ({ ok: false, reason });
  const pair = readJson(release?.pair);
  if (!release || !validBoundSourceOfferPair(pair, candidate, release)) {
    return fail('the pairing record is invalid or not bound to the selected final candidate');
  }
  // Never let an explicit override fall back to a recorded path. Also do not run
  // the verifier on the pairing receipt's path, which may refer to a different ZIP.
  if ((artifactOverride != null || verifyPairing || isRegularFile(archivePath)) && !archiveBound) {
    return fail('the selected archive is missing or not bound to the final candidate');
  }
  let verifierSupplement = evidenceFilePath(repo, pair.supplement.path);
  const mode = sourceOfferMode(pair, () => isRegularFile(verifierSupplement));
  if (mode === 'missing') return fail('no local bundle and no public URL');
  let downloadDir;
  try {
    if (mode === 'remote') {
      if (!allowDownload) return fail('the bundle is not local and --allow-download was not given');
      const manifest = readJson('public/licenses/typst-sdk/COMPILER-REBUILD.json');
      const name = supplementFileName(manifest, pair.supplement.sha256);
      const response = await fetch(pair.supplement.publicUrl, { redirect: 'follow' });
      if (!response.ok) return fail(`download failed: HTTP ${response.status}`);
      downloadDir = mkdtempSync(join(tmpdir(), 'typst-source-offer-'));
      verifierSupplement = join(downloadDir, name);
      writeFileSync(verifierSupplement, Buffer.from(await response.arrayBuffer()));
    }
    if (sha256(readFileSync(verifierSupplement)) !== pair.supplement.sha256) {
      return fail(`the ${mode === 'local' ? 'local' : 'downloaded'} bundle digest does not match`);
    }
    if (!verifyPairing) return { ok: true, reason: '' };
    const output = execFileSync('python3', ['scripts/publication/verify-source-offer.py', archivePath, verifierSupplement], {
      cwd: repo, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'],
    });
    const result = JSON.parse(output);
    return result.pass === true && result.packageSha256 === candidate.archive.sha256
      && result.supplementSha256 === pair.supplement.sha256
      ? { ok: true, reason: '' } : fail('the verifier did not pass for the selected digests');
  } catch (error) {
    const stderr = error && typeof error === 'object' && 'stderr' in error ? String(error.stderr ?? '').trim() : '';
    return fail(`checking the source offer failed: ${stderr || (error instanceof Error ? error.message : String(error))}`);
  } finally {
    if (downloadDir !== undefined) rmSync(downloadDir, { recursive: true, force: true });
  }
}

export async function buildReadinessReport({ repo = repositoryRoot, allowDownload = false, verifyPairing = false,
  artifactOverride = null, stageDigest = null, onSourceOfferFailure = () => {} } = {}) {
  const present = (relative) => isRegularFile(evidenceFilePath(repo, relative));
  const readDocument = (relative) => readEvidenceJson(evidenceFilePath(repo, relative));
  const readJson = (relative) => readDocument(relative)?.record ?? null;
  const policy = readJson(policyPath) ?? {};
  const pkg = readJson('package.json');
  const plugin = readJson('plugin.json');
  const release = releaseEvidenceLayout(pkg, plugin);
  const selected = readJson(release?.candidate);
  const localVerifyPath = evidenceFilePath(repo, selected?.localVerify?.path);
  const candidate = release && validFinalCandidate(selected, release)
    && (!isRegularFile(localVerifyPath) || validLocalVerifyReceipt(readEvidenceJson(localVerifyPath), selected))
    ? selected : null;
  const archivePath = artifactOverride ?? evidenceFilePath(repo, candidate?.archive?.path);
  const inventory = readBoundArchive(repo, release, candidate, archivePath, plugin?.name);
  const archiveBound = inventory !== null;
  // Historically CI compared build ↔ download, not the published 0.1.9 receipt's
  // local staging digest. Require the additional receipt equality only on new releases.
  const stageBound = release?.legacy === true || (isSha256(stageDigest) && stageDigest === candidate?.npmStageDigest);
  const sourceOffer = await checkSourceOffer({
    repo, readJson, release, candidate, archivePath, archiveBound, artifactOverride, allowDownload, verifyPairing,
  });
  if (!sourceOffer.ok) onSourceOfferFailure(sourceOffer.reason);
  // Preserve historical selection precedence for the published 0.1.9 package drill.
  const packageDrill = release?.packageDrills.map(readJson).find((record) => record !== null);
  const hostDrills = release?.hostDrills.map(readJson) ?? [];
  const previousManifest = { version: release?.previousReleaseVersion };
  const previousLayout = releaseEvidenceLayout(previousManifest, previousManifest);
  const previous = readJson(previousLayout?.candidate);
  const previousCandidate = previousLayout && validFinalCandidate(previous, previousLayout) ? previous : null;
  const drillContext = { previousCandidate, inventory };
  const pairedWithPackage = (record) => validDrillPairBinding(packageDrill, record, candidate, release);
  const browserMenus = release?.browserMenus.map((expected) => ({ expected, record: readJson(expected.path) })) ?? [];
  const browserMatrixOk = browserMenus.every(({ expected, record }) => validBoundBrowserMenu(record, expected, candidate, release))
    && new Set(browserMenus.flatMap(({ record }) => [record.files.control, record.files.report])).size === 2 * browserMenus.length;
  const evidence = (path) => path ?? 'package.json / plugin.json: no matching supported release version';
  const hostEvidence = release && [...release.hostDrills, ...release.browserMenus.map(({ path }) => path)].join(' / ');

  const checks = [
    {
      id: 'candidate-recomputable',
      label: '候选归档、npm staging 与提交历史绑定可复算',
      ok: archiveBound && stageBound && isAncestor(repo, candidate.commit),
      evidence: `${evidence(release?.candidate)}: archive.path/sha256 与 commit；0.1.10+ 需 --stage-digest`,
    },
    {
      id: 'policy-identity',
      label: '策略的包名、仓库与 schema 与目标一致，且两个版本清单同步',
      ok: release !== null && policy.schemaVersion === 1
        && policy.targetRepository === 'LeonhardtHUST/siyuan-typst-math'
        && policy.packageName === pkg?.name && pkg.name === plugin?.name
        && policy.requiredTasks === 43,
      evidence: 'PUBLICATION_POLICY.json: schemaVersion/targetRepository/packageName/requiredTasks；package.json 与 plugin.json 的 name/version',
    },
    {
      id: 'policy-release-approved',
      label: '发布已获批准',
      ok: policy.publicReleaseApproved === true,
      evidence: `${policyPath}: publicReleaseApproved`,
    },
    {
      id: 'policy-tasks-accepted',
      label: '所有必需项已签收',
      // An exemption is not a claim of completion; it is a recorded decision with a reason.
      ok: Number(policy.acceptedTasks) + Number(policy.exemptedTasks ?? 0) === Number(policy.requiredTasks)
        && Number(policy.exemptedTasks ?? 0) === Object.keys(policy.taskExemptions ?? {}).length,
      evidence: `PUBLICATION_POLICY.json: acceptedTasks ${policy.acceptedTasks} + exempted ${policy.exemptedTasks ?? 0}/${policy.requiredTasks}（豁免分类与逐项理由见 TASK-EXEMPTIONS.md）`,
    },
    {
      id: 'policy-no-open-obligations',
      label: '无未履行义务',
      ok: Array.isArray(policy.openObligations) && policy.openObligations.length === 0,
      evidence: `PUBLICATION_POLICY.json: openObligations ${JSON.stringify(policy.openObligations ?? [])}`,
    },
    {
      id: 'policy-baseline-review',
      label: '独立基线复核已记录',
      ok: (() => {
        const pointer = policy.baselineReviewEvidence;
        if (typeof pointer !== 'string' || !pointer.startsWith('docs/engineering/evidence/') || pointer.split('/').includes('..')) return false;
        return validBaselineReview(readJson(pointer));
      })(),
      evidence: 'PUBLICATION_POLICY.json: baselineReviewEvidence',
    },
    {
      id: 'policy-trusted-publisher',
      label: '可信发布者已配置',
      ok: policy.trustedPublisherConfigured === true,
      evidence: 'PUBLICATION_POLICY.json: trustedPublisherConfigured',
    },
    {
      id: 'source-offer',
      label: '对应源码要约已与待发件配对验证',
      ok: sourceOffer.ok,
      evidence: `${evidence(release?.pair)}（配对摘要与候选一致，源码包字节可核对）`,
    },
    {
      id: 'obl14-list-shipped',
      label: 'OBL-14 署名清单随包（源码树）存在',
      ok: present('public/licenses/wasm-third-party/csl-attribution/ATTRIBUTION.md')
        && present('public/licenses/wasm-third-party/csl-attribution/SOURCE.json'),
      evidence: 'public/licenses/wasm-third-party/csl-attribution/{ATTRIBUTION.md,SOURCE.json}',
    },
    {
      id: 'obl14-list-in-gate',
      label: 'OBL-14 清单受发布门的字节级随包核对保护',
      ok: (() => {
        if (!present('scripts/check-release.mjs')) return false;
        const gate = readFileSync(join(repo, 'scripts', 'check-release.mjs'), 'utf8');
        return gate.includes('licenses/wasm-third-party/csl-attribution/ATTRIBUTION.md')
          && gate.includes('licenses/wasm-third-party/csl-attribution/SOURCE.json');
      })(),
      evidence: 'scripts/check-release.mjs 的随包法律文本一致性清单',
    },
    {
      id: 'obl14-review',
      label: 'OBL-14 独立复核通过（不是仅仅有记录）',
      ok: readJson(obl14ReviewPath)?.conclusion === 'pass',
      evidence: `${obl14ReviewPath}: conclusion must be "pass"`,
    },
    {
      id: 'final-candidate-sbom',
      label: '最终候选 SBOM',
      ok: release !== null && validBoundCandidateSbom(readDocument(release.sbom), candidate, release),
      evidence: `${evidence(release?.sbom)}（绑定候选归档和本地验证收据，SBOM 文件摘要必须与候选一致）`,
    },
    {
      id: 'package-upgrade-rollback-drill',
      label: '包级升级/回退演练绑定候选件',
      ok: release !== null && validBoundDrill(packageDrill, candidate, release, 'package', drillContext)
        && hostDrills.some(pairedWithPackage),
      evidence: `${evidence(release?.packageDrills.join(' / '))}（文件级，绑定候选归档；版本化演练须与宿主收据的回退包一致）`,
    },
    {
      id: 'host-upgrade-rollback-drill',
      label: '宿主级升级/回退演练绑定候选件',
      ok: browserMatrixOk && hostDrills.some((record) =>
        validBoundDrill(record, candidate, release, 'host', drillContext) && pairedWithPackage(record)
        && (release.legacy || matchesStockTarget(repo, candidate, record.environment))),
      evidence: `${evidence(hostEvidence)}（宿主演练绑定归档，核对同一回退包与该版本要求的浏览器收据）`,
    },
    {
      id: 'candidate-archive',
      label: '已确认的最终候选归档记录',
      ok: candidate !== null,
      evidence: `${evidence(release?.candidate)}（记录归档摘要、文件数与验证收据）`,
    },
  ];
  const failing = checks.filter((check) => check.ok !== true).map((check) => check.id);
  return {
    schema: 'typst-release-readiness/1',
    generatedAtNote: 'no timestamp on purpose: this report must be reproducible byte-for-byte',
    releaseVersion: release?.version ?? null,
    evidenceLayout: release ? (release.legacy ? 'legacy' : 'versioned') : null,
    policy: {
      state: policy.state ?? null,
      publicReleaseApproved: policy.publicReleaseApproved ?? null,
      acceptedTasks: policy.acceptedTasks ?? null,
      exemptedTasks: policy.exemptedTasks ?? null,
      requiredTasks: policy.requiredTasks ?? null,
      openObligations: policy.openObligations ?? null,
    },
    ready: failing.length === 0,
    checks: checks.map(({ id, label, ok, evidence }) => ({ id, label, ok: ok === true, evidence })),
    failing,
  };
}

function parseArguments(argv) {
  const values = new Map();
  for (let index = 0; index < argv.length; index += 1) {
    const flag = argv[index];
    if (flag === '--artifact' || flag === '--stage-digest') {
      const value = argv[index + 1];
      if (!value?.trim() || value.startsWith('--') || values.has(flag)) throw new Error(`${flag} requires one value`);
      values.set(flag, value);
      index += 1;
    } else if (['--json', '--require-ready', '--allow-download', '--verify-pairing'].includes(flag)) {
      values.set(flag, true);
    } else {
      throw new Error(`unrecognized argument: ${flag}`);
    }
  }
  if (values.has('--stage-digest') && !isSha256(values.get('--stage-digest'))) {
    throw new Error('--stage-digest requires a lowercase SHA-256 digest');
  }
  return values;
}

async function main(argv) {
  let flags;
  try {
    flags = parseArguments(argv);
  } catch (error) {
    console.error(error.message);
    process.exitCode = 2;
    return;
  }
  const report = await buildReadinessReport({
    allowDownload: flags.has('--allow-download'),
    verifyPairing: flags.has('--verify-pairing'),
    artifactOverride: flags.has('--artifact') ? resolve(flags.get('--artifact')) : null,
    stageDigest: flags.get('--stage-digest') ?? null,
    onSourceOfferFailure: (reason) => console.error(`[source-offer] ${reason}`),
  });
  if (flags.has('--json')) {
    console.log(JSON.stringify(report, null, 2));
  } else {
    const { ready, checks, failing } = report;
    console.log(`Release readiness: ${ready ? 'READY' : 'NOT READY'} (${checks.length - failing.length}/${checks.length})\n`);
    for (const check of checks) {
      console.log(`  ${check.ok ? 'ok  ' : 'MISS'} ${check.id.padEnd(30)} ${check.label}`);
      if (!check.ok) console.log(`       evidence: ${check.evidence}`);
    }
    if (!ready) console.log('\n"Ready" still would not mean licensed, host-tested, or approved.');
  }
  if (flags.has('--require-ready') && !report.ready) process.exitCode = 1;
}

if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) await main(process.argv.slice(2));
