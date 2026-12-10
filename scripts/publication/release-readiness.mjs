#!/usr/bin/env node
/**
 * Release readiness report (read-only).
 *
 * The plan and the policy file already say, in prose, what is still missing
 * before a public release. This turns that prose into a computed list so nobody
 * has to re-derive it from a 300-line log — and so "what is left" cannot drift
 * away from the artifacts that actually exist.
 *
 *   node scripts/publication/release-readiness.mjs           # human report
 *   node scripts/publication/release-readiness.mjs --json     # machine output
 *   node scripts/publication/release-readiness.mjs --require-ready   # exit 1 unless ready
 *
 * It writes nothing and publishes nothing. "Ready" only means every prerequisite
 * this repository can check locally is satisfied; it is not a licence review, a
 * host test, or an approval.
 */

import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { isSha256, sourceOfferMode, supplementFileName, validBaselineReview, validCandidateSbom, validFinalCandidate, validHostDrill, validSourceOfferPair } from './readiness-checks.mjs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';

const repo = fileURLToPath(new URL('../../', import.meta.url));
const json = process.argv.includes('--json');
const requireReady = process.argv.includes('--require-ready');
// CI has no local copy of the 124 MB corresponding-source bundle; with this flag the
// gate downloads it once and compares the digest instead of trusting the receipt.
const allowDownload = process.argv.includes('--allow-download');
// Re-running the verifier is slower but turns the pairing receipt into a re-checkable fact.
const verifyPairing = process.argv.includes('--verify-pairing');
// CI has no repository-external copy of the candidate; the downloaded artifact stands in.
const artifactIndex = process.argv.indexOf('--artifact');
const artifactOverride = artifactIndex === -1 ? null : process.argv[artifactIndex + 1] ?? null;

const policyPath = join(repo, 'docs', 'engineering', 'PUBLICATION_POLICY.json');
const policy = JSON.parse(readFileSync(policyPath, 'utf8'));

const remoteDigest = async (url) => {
  const response = await fetch(url, { redirect: 'follow' });
  if (!response.ok) throw new Error(`download failed: ${response.status}`);
  const bytes = Buffer.from(await response.arrayBuffer());
  return createHash('sha256').update(bytes).digest('hex');
};
const sha256Of = (path) => createHash('sha256').update(readFileSync(path)).digest('hex');
const filePresent = (relative) => existsSync(join(repo, ...relative.split('/')));
/** Read a JSON evidence file, or null when it is missing or malformed. */
const readJson = (relative) => {
  if (!filePresent(relative)) return null;
  try {
    return JSON.parse(readFileSync(join(repo, ...relative.split('/')), 'utf8'));
  } catch {
    return null;
  }
};

/** Each item says what must be true and where the evidence is expected. */
// The source-offer check may have to download the bundle, so it is resolved before the
// synchronous check list is built. Leaving it as an un-awaited promise inside the list
// would make every entry look satisfied.
const sourceOffer = await (async () => {
  const fail = (reason) => ({ ok: false, reason });
  const pair = readJson('docs/engineering/evidence/E6-02/source-offer-pair.json');
  if (!validSourceOfferPair(pair)) return fail('the pairing record is not valid');
  const mode = sourceOfferMode(pair, existsSync);
  if (mode === 'missing') return fail('no local bundle and no public URL');
  let verifierSupplement = pair.supplement.path;
  if (mode === 'local') {
    if (sha256Of(verifierSupplement) !== pair.supplement.sha256) return fail('the local bundle digest does not match');
  } else {
    if (!allowDownload) return fail('the bundle is not local and --allow-download was not given');
    const name = supplementFileName(readJson('public/licenses/typst-sdk/COMPILER-REBUILD.json'), pair.supplement.sha256);
    verifierSupplement = join(tmpdir(), name);
    if (!existsSync(verifierSupplement)) {
      try {
        const response = await fetch(pair.supplement.publicUrl, { redirect: 'follow' });
        if (!response.ok) return fail(`download failed: HTTP ${response.status}`);
        writeFileSync(verifierSupplement, Buffer.from(await response.arrayBuffer()));
      } catch (error) {
        return fail(`download failed: ${error instanceof Error ? error.message : String(error)}`);
      }
    }
    if (sha256Of(verifierSupplement) !== pair.supplement.sha256) return fail('the downloaded bundle digest does not match');
  }
  if (!verifyPairing) return { ok: true, reason: '' };
  const archivePath = artifactOverride ?? pair.candidate.archive ?? readJson('docs/engineering/evidence/E6-02/final-candidate.json')?.archive?.path;
  try {
    const output = execFileSync('python3', ['scripts/publication/verify-source-offer.py', archivePath, verifierSupplement], {
      cwd: repo, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'],
    });
    const result = JSON.parse(output);
    return result.pass === true ? { ok: true, reason: '' } : fail('the verifier did not pass');
  } catch (error) {
    const stderr = error && typeof error === 'object' && 'stderr' in error ? String(error.stderr ?? '').trim() : '';
    return fail(`the verifier failed: ${stderr || (error instanceof Error ? error.message : String(error))}`);
  }
})();
const sourceOfferOk = sourceOffer.ok;
if (!sourceOffer.ok) console.error(`[source-offer] ${sourceOffer.reason}`);


const checks = [
  {
    id: 'candidate-recomputable',
    label: '候选归档可按记录复算，且提交在 HEAD 历史中',
    // Two independent facts: the bytes on disk must hash to the recorded digest, and the
    // recorded commit must be reachable from HEAD. Either one alone is a receipt claim.
    ok: (() => {
      const candidate = readJson('docs/engineering/evidence/E6-02/final-candidate.json');
      const path = artifactOverride ?? candidate?.archive?.path;
      const recorded = candidate?.archive?.sha256;
      if (typeof path !== 'string' || !existsSync(path)) return false;
      if (sha256Of(path) !== recorded) return false;
      const commit = candidate?.commit;
      if (typeof commit !== 'string' || !/^[0-9a-f]{7,40}$/.test(commit)) return false;
      try {
        execFileSync('git', ['merge-base', '--is-ancestor', commit, 'HEAD'], { cwd: repo, stdio: 'ignore' });
        return true;
      } catch {
        return false;
      }
    })(),
    evidence: 'docs/engineering/evidence/E6-02/final-candidate.json: archive.path/sha256 与 commit',
  },
  {
    id: 'policy-identity',
    label: '策略的包名、仓库与 schema 与目标一致',
    ok: (() => {
      const policy = readJson('docs/engineering/PUBLICATION_POLICY.json');
      const pkg = readJson('package.json');
      return policy?.schemaVersion === 1
        && policy.targetRepository === 'LeonhardtHUST/siyuan-typst-math'
        && policy.packageName === pkg?.name
        && policy.requiredTasks === 43;
    })(),
    evidence: 'PUBLICATION_POLICY.json: schemaVersion/targetRepository/packageName/requiredTasks',
  },
  {
    id: 'policy-release-approved',
    label: '发布已获批准',
    ok: policy.publicReleaseApproved === true,
    evidence: 'docs/engineering/PUBLICATION_POLICY.json: publicReleaseApproved',
  },
  {
    id: 'policy-tasks-accepted',
    label: '所有必需项已签收',
    // Signed tasks plus explicit, reasoned exemptions must cover the required set.
    // An exemption is not a claim of completion; it is a recorded decision with a reason.
    ok:
      Number(policy.acceptedTasks) + Number(policy.exemptedTasks ?? 0) === Number(policy.requiredTasks) &&
      Number(policy.exemptedTasks ?? 0) === Object.keys(policy.taskExemptions ?? {}).length,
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
    // The pointer alone proves nothing: the record it names has to be present and has
    // to conclude pass with no findings. A findings-open or missing record leaves the
    // gate open, which is exactly what this check is for.
    ok: (() => {
      const pointer = policy.baselineReviewEvidence;
      if (typeof pointer !== 'string' || pointer.length === 0) return false;
      if (pointer.startsWith('/') || pointer.split('/').includes('..')) return false;
      // Evidence the gate can trust lives with the evidence, not next to the tests.
      if (!pointer.startsWith('docs/engineering/evidence/')) return false;
      const review = readJson(pointer);
      return validBaselineReview(review);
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
    // A pairing receipt, not prose: the document explaining the obligation can be
    // correct while the archive it points at no longer exists (it did not).
        ok: sourceOfferOk,
    evidence: ('docs/engineering/evidence/E6-02/source-offer-pair.json（最终候选 ZIP 的配对收据；**要求被引用的源码包仍在磁盘且摘要一致**）。'
               + (filePresent('docs/engineering/evidence/E6-02/source-offer-pair-dryrun-20261206.json')
                  ? ' 已有一次本地干跑通过（source-offer-pair-dryrun-20261206.json），但那用的是临时构建而非候选件。'
                  : '')),
  },
  {
    id: 'obl14-list-shipped',
    label: 'OBL-14 署名清单随包（源码树）存在',
    ok: filePresent('public/licenses/wasm-third-party/csl-attribution/ATTRIBUTION.md') &&
        filePresent('public/licenses/wasm-third-party/csl-attribution/SOURCE.json'),
    evidence: 'public/licenses/wasm-third-party/csl-attribution/{ATTRIBUTION.md,SOURCE.json}',
  },
  {
    id: 'obl14-list-in-gate',
    label: 'OBL-14 清单受发布门的字节级随包核对保护',
    ok: (() => {
      const gate = readFileSync(join(repo, 'scripts', 'check-release.mjs'), 'utf8');
      return gate.includes('licenses/wasm-third-party/csl-attribution/ATTRIBUTION.md')
        && gate.includes('licenses/wasm-third-party/csl-attribution/SOURCE.json');
    })(),
    evidence: 'scripts/check-release.mjs 的随包法律文本一致性清单',
  },
  {
    id: 'obl14-review',
    label: 'OBL-14 独立复核通过（不是仅仅有记录）',
    // A receipt exists today, but it reports open findings. Presence alone would
    // turn "someone looked at it" into "it is fine".
    ok: (() => {
      const relative = 'docs/engineering/evidence/E6-02/obl14-independent-review.json';
      if (!filePresent(relative)) return false;
      try {
        return JSON.parse(readFileSync(join(repo, ...relative.split('/')), 'utf8')).conclusion === 'pass';
      } catch {
        return false;
      }
    })(),
    evidence: 'docs/engineering/evidence/E6-02/obl14-independent-review.json: conclusion must be "pass"',
  },
  {
    id: 'final-candidate-sbom',
    label: '最终候选 SBOM',
    // Bind the SBOM to the candidate archive: an SBOM for a different build is not a
    // candidate SBOM, and the previous version of this check could not tell them apart.
    ok: validCandidateSbom(
      readJson('docs/licenses/sbom-final-candidate.json'),
      readJson('docs/engineering/evidence/E6-02/final-candidate.json')?.archive?.sha256 ?? null,
    ),
    evidence: ('docs/licenses/sbom-final-candidate.json（绑定获准候选件的 SBOM）'
               + (filePresent('docs/licenses/sbom-local-build-20261206.json')
                  ? '；已有一份本地构建 SBOM（sbom-local-build-20261206.json），但它绑定的是临时构建'
                  : '')),
  },
  {
    id: 'package-upgrade-rollback-drill',
    label: '包级升级/回退演练绑定候选件',
    // A file-level drill: it proves the package replaces and restores cleanly, not that
    // SiYuan loads it. Kept separate from the host drill so the two cannot be confused.
    ok: (() => {
      const candidate = readJson('docs/engineering/evidence/E6-02/final-candidate.json');
      const record = readJson('docs/engineering/evidence/E6-02/package-upgrade-rollback-20261210.json')
        ?? readJson('docs/engineering/evidence/E6-02/package-upgrade-rollback-20261209.json')
        ?? readJson('docs/engineering/evidence/E6-02/package-upgrade-rollback-20261208.json')
        ?? readJson('docs/engineering/evidence/E6-02/package-upgrade-rollback-20261207.json');
      return validHostDrill(record)
        && record.artifact?.sha256 === candidate?.archive?.sha256
        && /package drill|file-level|file replacement/i.test(JSON.stringify(record.environment ?? {}));
    })(),
    evidence: 'docs/engineering/evidence/E6-02/package-upgrade-rollback-20261209.json（文件级，绑定候选归档）',
  },
  {
    id: 'host-upgrade-rollback-drill',
    label: '宿主级升级/回退演练绑定候选件',
    // Requires a real application host: environment.scope must say "host" and the steps
    // must include loading and rendering the build, plus a rollback leg.
    ok: (() => {
      const candidate = readJson('docs/engineering/evidence/E6-02/final-candidate.json');
      const records = [
        'docs/engineering/evidence/E6-02/host-upgrade-rollback-20261210.json',
        'docs/engineering/evidence/E6-02/host-upgrade-rollback-20261209.json',
        'docs/engineering/evidence/E6-02/host-upgrade-rollback-20261208b.json',
        'docs/engineering/evidence/E6-02/host-upgrade-rollback-20261208.json',
        'docs/engineering/evidence/E6-02/host-upgrade-rollback-20261207.json',
        'docs/engineering/evidence/E6-02/synthetic-upgrade-rollback-run.json',
      ];
      return records.some((path) => {
        const record = readJson(path);
        if (!validHostDrill(record)) return false;
        if (record.artifact?.sha256 !== candidate?.archive?.sha256) return false;
        if (String(record.environment?.scope ?? '') !== 'host') return false;
        const ids = (record.steps ?? []).map((step) => String(step.id ?? ''));
        return ids.some((id) => /render|load|launch/i.test(id)) && ids.some((id) => /rollback/i.test(id));
      });
    })(),
    evidence: '需要一份 environment.scope="host" 且绑定候选归档的宿主演练收据；目前没有，故如实为 MISS',
  },
  {
    id: 'candidate-archive',
    label: '已确认的最终候选归档记录',
    // The repository root keeps a frozen historical package.zip and a stale
    // dist/. Neither is a candidate, so presence alone must not count as ready.
    ok: validFinalCandidate(readJson('docs/engineering/evidence/E6-02/final-candidate.json')),
    evidence: 'docs/engineering/evidence/E6-02/final-candidate.json（记录归档摘要、文件数与验证收据）',
  },
];

const failing = checks.filter((check) => check.ok !== true);
const ready = failing.length === 0;

const report = {
  schema: 'typst-release-readiness/1',
  generatedAtNote: 'no timestamp on purpose: this report must be reproducible byte-for-byte',
  policy: {
    state: policy.state ?? null,
    publicReleaseApproved: policy.publicReleaseApproved ?? null,
    acceptedTasks: policy.acceptedTasks ?? null,
    exemptedTasks: policy.exemptedTasks ?? null,
    requiredTasks: policy.requiredTasks ?? null,
    openObligations: policy.openObligations ?? null,
  },
  ready,
  checks: checks.map(({ id, label, ok, evidence }) => ({ id, label, ok: ok === true, evidence })),
  failing: failing.map((check) => check.id),
};

if (json) {
  console.log(JSON.stringify(report, null, 2));
} else {
  console.log(`Release readiness: ${ready ? 'READY' : 'NOT READY'} (${checks.length - failing.length}/${checks.length})\n`);
  for (const check of checks) {
    console.log(`  ${check.ok === true ? 'ok  ' : 'MISS'} ${check.id.padEnd(30)} ${check.label}`);
    if (check.ok !== true) console.log(`       evidence: ${check.evidence}`);
  }
  if (!ready) {
    console.log('\n"Ready" still would not mean licensed, host-tested, or approved.');
  }
}

if (requireReady && !ready) process.exit(1);
