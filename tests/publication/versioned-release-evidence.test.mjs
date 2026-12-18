import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import test from 'node:test';
import { buildPortableZip } from '../../src/features/formula-export/portable-zip.ts';
import { buildReadinessReport } from '../../scripts/publication/release-readiness.mjs';
import { candidateEvidenceDestinations, releaseEvidenceLayout, matchesStockTarget, sha256 } from '../../scripts/publication/release-evidence.mjs';

const name = 'siyuan-typst-math';
const legacyVersion = '0.1.9';
const webPdfVersion = '0.1.10';
const version = '0.1.11'; // exercises the generic policy without the Web PDF-only browser matrix
const manifest = (version) => ({ name, version });
const layoutFor = (version) => releaseEvidenceLayout(manifest(version), manifest(version));
const encode = (value) => Buffer.from(`${JSON.stringify(value, null, 2)}\n`);
const stageDigest = sha256('synthetic npm stage');
const technical = ['candidate-recomputable', 'source-offer', 'final-candidate-sbom', 'package-upgrade-rollback-drill', 'host-upgrade-rollback-drill', 'candidate-archive'];
const zip = (manifestBytes) => Buffer.from(buildPortableZip([
  { path: 'plugin.json', data: manifestBytes },
  { path: 'index.js', data: Buffer.from('/* test fixture */') },
]));

function fixture(t) {
  const repo = mkdtempSync(join(tmpdir(), 'typst-readiness-test-'));
  t.after(() => rmSync(repo, { recursive: true, force: true }));
  const put = (path, bytes) => {
    const full = join(repo, path);
    mkdirSync(dirname(full), { recursive: true });
    writeFileSync(full, bytes);
    return bytes;
  };
  const write = (path, value) => put(path, encode(value));
  const git = (...args) => execFileSync('git', ['-c', 'user.name=Readiness fixture', '-c', 'user.email=fixture@example.invalid', ...args], {
    cwd: repo, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'],
  }).trim();
  git('init', '--quiet', '--object-format=sha1');
  const commit = (label, parent, paths) => {
    git('add', ...paths);
    const oid = git('commit-tree', git('write-tree'), ...(parent ? ['-p', parent] : []), '-m', label);
    git('update-ref', 'HEAD', oid);
    return oid;
  };
  const selectVersion = (value, parent) => {
    write('package.json', manifest(value));
    const pluginBytes = write('plugin.json', manifest(value));
    const commitId = commit(`version ${value}`, parent, ['package.json', 'plugin.json']);
    return { commitId, pluginBytes };
  };
  const review = 'docs/engineering/evidence/baseline.json';
  write('docs/engineering/PUBLICATION_POLICY.json', {
    schemaVersion: 1, targetRepository: 'LeonhardtHUST/siyuan-typst-math', packageName: name,
    requiredTasks: 43, acceptedTasks: 43, openObligations: [], baselineReviewEvidence: review,
    publicReleaseApproved: true, trustedPublisherConfigured: true,
  });
  write(review, { conclusion: 'pass', reviewer: 'fixture', reviewedAt: '2026-01-01', scope: 'synthetic baseline check', findings: [] });
  write('docs/engineering/evidence/E6-02/obl14-independent-review.json', { conclusion: 'pass' });
  const licenses = 'licenses/wasm-third-party/csl-attribution';
  put(`public/${licenses}/ATTRIBUTION.md`, 'synthetic attribution');
  write(`public/${licenses}/SOURCE.json`, {});
  put('scripts/check-release.mjs', `${licenses}/ATTRIBUTION.md\n${licenses}/SOURCE.json`);

  const populate = (value, { commitId, pluginBytes }, options = {}) => {
    const layout = layoutFor(value);
    const releaseField = layout.legacy ? {} : { releaseVersion: value };
    const archiveBytes = zip(options.zipManifest ?? pluginBytes);
    const archive = {
      path: `scratch/${value}/package.zip`, bytes: archiveBytes.length, files: 2, sha256: sha256(archiveBytes),
    };
    put(archive.path, archiveBytes);
    const supplement = { path: 'scratch/source.tar.gz', sha256: sha256('synthetic corresponding source fixture') };
    put(supplement.path, 'synthetic corresponding source fixture');
    const gate = { ok: true };
    const reconcile = { ok: true, archiveSha256: archive.sha256 };
    const smoke = { ok: true };
    const receiptPath = `scratch/${value}/local-verify.json`;
    const receipt = write(receiptPath, { gate, reconcile, smoke, artifact: { archiveSha256: archive.sha256, files: archive.files } });
    const sbom = {
      spdxVersion: 'SPDX-2.3', packages: [{ name }],
      buildBinding: { ...releaseField, archive, localVerifyReceiptSha256: sha256(receipt), moduleLedgerSha256: sha256('fixture ledger'), gate, reconcile },
    };
    const candidate = {
      ...releaseField, schema: 'typst-final-candidate/1', commit: commitId, archive,
      npmStage: { files: 2 }, npmStageDigest: stageDigest, gate, reconcile, smoke,
      sbom: { path: layout.sbom, sha256: sha256(write(layout.sbom, sbom)), packages: 1 },
      localVerify: { path: receiptPath, sha256: sha256(receipt) },
    };
    const pair = {
      ...releaseField, schema: 'typst-source-offer-pair/1', candidate: { archive: archive.path, sha256: archive.sha256 }, supplement,
      verifier: { pass: true, packageSha256: archive.sha256, supplementSha256: supplement.sha256 },
    };
    const drill = (kind) => ({
      ...releaseField, schema: `typst-${kind}-upgrade-rollback-drill/1`, passed: true,
      artifact: { sha256: archive.sha256, version: value },
      ...(layout.legacy ? {} : { previousArtifact: { version: legacyVersion, sha256: sha256('synthetic previous package') } }),
      environment: kind === 'host' ? { host: 'synthetic host metadata', scope: 'host' }
        : { host: 'synthetic file-level package drill' },
      steps: ['baseline', 'install-old', 'upgrade-to-candidate', 'load-candidate', 'render-candidate', 'rollback'].map((id) => ({ id, ok: true })),
    });
    write(layout.candidate, candidate);
    write(layout.pair, pair);
    write(layout.packageDrills[0], drill('package'));
    write(layout.hostDrills[0], drill('host'));
    return { layout, candidate, pair, sbom, archiveBytes, receiptBytes: receipt, drill };
  };
  const report = (options = {}) => buildReadinessReport({ repo, stageDigest, ...options });
  return { repo, git, put, write, commit, selectVersion, populate, report };
}

const assertMissing = (report, ...ids) => {
  for (const id of ids) assert.ok(report.failing.includes(id), `expected missing ${id}: ${report.failing.join(', ')}`);
};

test('the shared layout is version-scoped and published paths are not apply destinations', () => {
  const versioned = layoutFor(webPdfVersion);
  assert.deepEqual(candidateEvidenceDestinations(versioned), [
    ['source-offer-pair.json', 'docs/engineering/evidence/releases/0.1.10/source-offer-pair.json'],
    ['sbom.json', 'docs/engineering/evidence/releases/0.1.10/sbom.json'],
    ['final-candidate.json', 'docs/engineering/evidence/releases/0.1.10/final-candidate.json'],
  ]);
  assert.deepEqual(versioned.packageDrills, ['docs/engineering/evidence/releases/0.1.10/package-upgrade-rollback.json']);
  assert.deepEqual(versioned.hostDrills, ['docs/engineering/evidence/releases/0.1.10/host-upgrade-rollback.json']);
  assert.deepEqual(versioned.browserMenus.map(({ stock, locale }) => [stock, locale]), [
    ['3.8.12', 'en'], ['3.8.12', 'zh-CN'], ['3.8.10', 'en'],
  ]);
  assert.deepEqual(layoutFor(version).browserMenus, []);
  const legacy = layoutFor(legacyVersion);
  assert.equal(legacy.candidate, 'docs/engineering/evidence/E6-02/final-candidate.json');
  assert.equal(legacy.sbom, 'docs/licenses/sbom-final-candidate.json');
  assert.throws(() => candidateEvidenceDestinations(legacy), /only a versioned/);
  assert.match(layoutFor('1.0.0').candidate, /releases\/1\.0\.0\//);
  assert.equal(releaseEvidenceLayout(manifest(legacyVersion), manifest(version)), null);
  for (const bad of ['0.1.8', '0.1.010', '0.1.10\n', 'v0.1.10', '0.1.10-rc1', '../0.1.10']) assert.equal(layoutFor(bad), null);
});

test('0.1.9 legacy evidence still passes with a different legal stage digest; newer releases never fall back', async (t) => {
  const fx = fixture(t);
  const old = fx.selectVersion(legacyVersion);
  const { layout: oldLayout } = fx.populate(legacyVersion, old);
  const oldBytes = readFileSync(join(fx.repo, oldLayout.candidate));
  const legacy = await fx.report({ stageDigest: null });
  assert.equal(legacy.releaseVersion, legacyVersion);
  assert.equal(legacy.evidenceLayout, 'legacy');
  assert.deepEqual(legacy.failing, []);
  assert.deepEqual((await fx.report({ stageDigest: sha256('historic CI stage differed from local') })).failing, []);

  const next = fx.selectVersion(version, old.commitId);
  const empty = await fx.report();
  assert.equal(empty.releaseVersion, version);
  assert.equal(empty.evidenceLayout, 'versioned');
  assert.equal(empty.checks.length, 15);
  assert.deepEqual(empty.failing, technical);
  for (const id of technical) assert.match(empty.checks.find((check) => check.id === id).evidence, /evidence\/releases\/0\.1\.11\//);

  fx.populate(version, next);
  const complete = await fx.report();
  assert.equal(complete.ready, true);
  assert.deepEqual(complete.failing, []);
  assert.deepEqual(readFileSync(join(fx.repo, oldLayout.candidate)), oldBytes);
  assertMissing(await fx.report({ stageDigest: null }), 'candidate-recomputable');
  assertMissing(await fx.report({ stageDigest: sha256('another stage') }), 'candidate-recomputable');

  fx.write('plugin.json', manifest(legacyVersion));
  const skewed = await fx.report();
  assert.equal(skewed.releaseVersion, null);
  assert.equal(skewed.evidenceLayout, null);
  assertMissing(skewed, 'policy-identity', ...technical);
});

test('same-version receipts cannot be cross-matched by path, claimed version, or digest', async (t) => {
  const fx = fixture(t);
  const current = fx.selectVersion(version);
  const { layout, candidate, pair, sbom, receiptBytes, drill } = fx.populate(version, current);
  const otherSha = sha256('unrelated package');
  fx.write(layout.pair, { ...pair, candidate: { ...pair.candidate, sha256: otherSha }, verifier: { ...pair.verifier, packageSha256: otherSha } });
  assertMissing(await fx.report(), 'source-offer');
  fx.write(layout.pair, { ...pair, releaseVersion: legacyVersion });
  assertMissing(await fx.report(), 'source-offer');
  fx.write(layout.pair, pair);
  fx.put(pair.supplement.path, 'bad supplement bytes');
  assertMissing(await fx.report(), 'source-offer');
  fx.put(pair.supplement.path, 'synthetic corresponding source fixture');

  fx.write(layout.sbom, { ...sbom, name: 'unrelated SBOM contents with the same archive binding' });
  assertMissing(await fx.report(), 'final-candidate-sbom');
  const wrongVersionSbom = { ...sbom, buildBinding: { ...sbom.buildBinding, releaseVersion: legacyVersion } };
  fx.write(layout.candidate, { ...candidate, sbom: { ...candidate.sbom, sha256: sha256(fx.write(layout.sbom, wrongVersionSbom)) } });
  assertMissing(await fx.report(), 'final-candidate-sbom');
  fx.write(layout.sbom, sbom);
  fx.write(layout.candidate, candidate);

  fx.write(layout.packageDrills[0], { ...drill('package'), artifact: { sha256: otherSha } });
  fx.write(layout.hostDrills[0], { ...drill('host'), releaseVersion: legacyVersion });
  assertMissing(await fx.report(), 'package-upgrade-rollback-drill', 'host-upgrade-rollback-drill');
  fx.write(layout.packageDrills[0], drill('host'));
  fx.write(layout.hostDrills[0], drill('package'));
  assertMissing(await fx.report(), 'package-upgrade-rollback-drill', 'host-upgrade-rollback-drill');

  fx.put(candidate.localVerify.path, Buffer.concat([receiptBytes, Buffer.from('\n')]));
  assertMissing(await fx.report(), 'candidate-archive');
  fx.put(candidate.localVerify.path, receiptBytes);
  fx.write(layout.candidate, { ...candidate, releaseVersion: legacyVersion });
  assertMissing(await fx.report(), ...technical);
});

test('artifact override is the single archive path and needs bytes, plugin identity, and reachable history', async (t) => {
  const fx = fixture(t);
  const old = fx.selectVersion(legacyVersion);
  const current = fx.selectVersion(version, old.commitId);
  // Evidence may arrive in a later commit, after the exact candidate version was built.
  fx.put('notes.txt', 'later evidence checkpoint');
  fx.commit('evidence checkpoint', current.commitId, ['notes.txt']);
  const { layout, candidate, pair, archiveBytes } = fx.populate(version, current);
  fx.put('downloaded.zip', archiveBytes);
  const artifactOverride = join(fx.repo, 'downloaded.zip');
  assert.deepEqual((await fx.report({ artifactOverride })).failing, []);
  for (const path of ['missing.zip', 'scratch']) {
    assertMissing(await fx.report({ artifactOverride: join(fx.repo, path) }), 'candidate-recomputable', 'source-offer');
  }
  fx.put('replacement.zip', zip(old.pluginBytes));
  assertMissing(await fx.report({ artifactOverride: join(fx.repo, 'replacement.zip') }), 'candidate-recomputable', 'source-offer');
  rmSync(join(fx.repo, candidate.archive.path));
  assertMissing(await fx.report(), 'candidate-recomputable');
  // A fake verifier in the fixture verifies the passed arguments and digest echoes,
  // not real license or corresponding source assertions.
  fx.write(layout.pair, { ...pair, candidate: { ...pair.candidate, archive: 'stale/wrong-path.zip' } });
  fx.put('scripts/publication/verify-source-offer.py', [
    'import hashlib, json, pathlib, sys',
    'package, supplement = map(pathlib.Path, sys.argv[1:])',
    'assert package.name == "downloaded.zip"',
    'hash_file = lambda path: hashlib.sha256(path.read_bytes()).hexdigest()',
    'print(json.dumps({"pass": True, "packageSha256": hash_file(package), "supplementSha256": hash_file(supplement)}))',
  ].join('\n'));
  assert.deepEqual((await fx.report({ artifactOverride, verifyPairing: true })).failing, []);
  fx.put('scripts/publication/verify-source-offer.py', 'print(\'{"pass":true}\')\n');
  assertMissing(await fx.report({ artifactOverride, verifyPairing: true }), 'source-offer');

  const orphan = fx.git('commit-tree', fx.git('write-tree'), '-m', 'unrelated history with the same manifest');
  fx.write(layout.candidate, { ...candidate, commit: orphan });
  assertMissing(await fx.report({ artifactOverride }), 'candidate-recomputable');
  const relabeled = fx.populate(version, current, { zipManifest: old.pluginBytes });
  assert.equal((await fx.report()).checks.find(({ id }) => id === 'candidate-archive').ok, true);
  assertMissing(await fx.report(), 'candidate-recomputable');
  assert.notEqual(relabeled.candidate.archive.sha256, candidate.archive.sha256);
});

const packageGate = 'package-upgrade-rollback-drill';
const hostGate = 'host-upgrade-rollback-drill';
const trivial = Array.from({ length: 5 }, () => ({ id: 'rollback-load', ok: true }));

test('generic versioned drills need independently named phases and agreement about the previous artifact', async (t) => {
  const fx = fixture(t);
  const { layout, candidate, drill } = fx.populate(version, fx.selectVersion(version));
  const packagePath = layout.packageDrills[0], hostPath = layout.hostDrills[0];
  const packageRecord = drill('package'), hostRecord = drill('host');
  assert.equal((await fx.report()).ready, true, 'a foreign version needs no browser-menu matrix');
  for (const [path, record] of [[packagePath, packageRecord], [hostPath, hostRecord]]) {
    fx.write(path, { ...record, steps: trivial });
    assertMissing(await fx.report(), path === packagePath ? packageGate : hostGate);
    fx.write(path, record);
  }
  for (const prior of [undefined, { version, sha256: candidate.archive.sha256 },
    { version: '0.1.90', sha256: sha256('a newer package') }, { version: legacyVersion, sha256: sha256('a different prior') }]) {
    fx.write(hostPath, { ...hostRecord, previousArtifact: prior });
    assertMissing(await fx.report(), packageGate, hostGate);
  }
  fx.write(hostPath, { ...hostRecord, steps: hostRecord.steps.filter(({ id }) => id !== 'render-candidate') });
  assertMissing(await fx.report(), hostGate);
  fx.write(hostPath, hostRecord);
  fx.write(packagePath, { ...packageRecord, steps: packageRecord.steps.map((step) => step.id === 'upgrade-to-candidate'
    ? { id: 'upgrade-load-candidate', ok: true } : step) });
  assertMissing(await fx.report(), packageGate);
});

function webPdfFixture(t) {
  const fx = fixture(t);
  fx.selectVersion(webPdfVersion);
  const release = layoutFor(webPdfVersion);
  const priorRelease = layoutFor(legacyVersion);
  const copy = (path) => JSON.parse(fx.put(path, readFileSync(new URL(`../../${path}`, import.meta.url))));
  return { ...fx, release, prior: copy(priorRelease.candidate), priorPath: priorRelease.candidate,
    candidate: copy(release.candidate), packageRecord: copy(release.packageDrills[0]), hostRecord: copy(release.hostDrills[0]),
    browser: release.browserMenus.map(({ path }) => ({ path, record: copy(path) })) };
}

const assertDrillsPass = (report) => {
  assert.equal(report.failing.includes(packageGate), false);
  assert.equal(report.failing.includes(hostGate), false);
};

test('tracked 0.1.10 6/6 package and 12/12 host drills retain their official rollback and distinct checked legs', async (t) => {
  const fx = webPdfFixture(t);
  const { release, packageRecord, hostRecord } = fx;
  const packagePath = release.packageDrills[0], hostPath = release.hostDrills[0];
  assertDrillsPass(await fx.report());
  for (const [path, record] of [[packagePath, packageRecord], [hostPath, hostRecord]]) {
    fx.write(path, { ...record, steps: trivial, previousArtifact: undefined });
    assertMissing(await fx.report(), packageGate, hostGate);
    fx.write(path, record);
  }
  const forgedPrevious = sha256('not the official 0.1.9 archive');
  fx.write(packagePath, { ...packageRecord, previousArtifact: { ...packageRecord.previousArtifact, sha256: forgedPrevious } });
  fx.write(hostPath, { ...hostRecord, previousArtifact: { ...hostRecord.previousArtifact, sha256: forgedPrevious } });
  assertMissing(await fx.report(), packageGate, hostGate);
  fx.write(packagePath, packageRecord);
  fx.write(hostPath, hostRecord);
  rmSync(join(fx.repo, fx.priorPath));
  assertMissing(await fx.report(), packageGate, hostGate);
  fx.write(fx.priorPath, fx.prior);
  const renamedRollbackRender = hostRecord.steps.map((step) => step.id === 'render-after-rollback' ? { ...step, id: 'unrelated' } : step);
  fx.write(hostPath, { ...hostRecord, steps: renamedRollbackRender });
  assertMissing(await fx.report(), hostGate);
  assert.equal((await fx.report()).failing.includes(packageGate), false);
});

test('0.1.10 requires three independent candidate-bound browser-menu receipts with native, peer, print and download evidence', async (t) => {
  const fx = webPdfFixture(t);
  assertDrillsPass(await fx.report());
  for (const { path, record } of fx.browser) {
    rmSync(join(fx.repo, path));
    const missing = await fx.report();
    assert.equal(missing.checks.length, 15);
    assertMissing(missing, hostGate);
    assert.equal(missing.failing.includes(packageGate), false);
    fx.write(path, record);
  }
  const [{ path, record }] = fx.browser;
  const variants = [
    (r) => { r.candidate.sha256 = sha256('different candidate'); },
    (r) => { r.candidate.version = legacyVersion; },
    (r) => { r.locale = 'zh-CN'; },
    (r) => { r.native.completedNativeZip = false; },
    (r) => { r.native.html[0].path[0] = 'plugin'; },
    (r) => { r.native.nativeResponses[1].status = 500; },
    (r) => { r.menu.leaves[2].path[1] = 'gate-peer-pdf-export'; },
    (r) => { r.menu.trusted[1].trusted = false; },
    (r) => { r.coexistence.independentSubmenus = false; },
    (r) => { r.coexistence.peerCountUnchangedByCandidateAB = false; },
    (r) => { r.print.realChooser = false; },
    (r) => { r.print.afterPrint.pop(); },
    (r) => { r.print.pdf.bytes = 0; },
    (r) => { r.direct.realDownload = 'attempted'; },
    (r) => { r.direct.pdf.sha256 = r.print.pdf.sha256; },
    (r) => { delete r.files.directPDF; },
    (r) => { r.files.peerPDF = r.files.directPDF; },
    (r) => { r.files = fx.browser[1].record.files; },
  ];
  for (const mutate of variants) {
    const clone = structuredClone(record);
    mutate(clone);
    fx.write(path, clone);
    assertMissing(await fx.report(), hostGate);
  }
  fx.write(path, record);
  assertDrillsPass(await fx.report());
});

test('host drill uses the stock target at candidate commit even after the next sync', t => {
  const fx = fixture(t);
  const target = { version:'3.9.0', linuxSha256:'a'.repeat(64) };
  fx.write('siyuan-target.json', target);
  const commit = fx.commit('stock target', null, ['siyuan-target.json']);
  const candidate = {releaseVersion:'0.3.0', commit};
  const env = {stockVersion:target.version, stockArchiveSha256:target.linuxSha256};
  fx.write('siyuan-target.json', {...target, version:'3.9.1'});
  assert.ok(matchesStockTarget(fx.repo, candidate, env));
  assert.ok(!matchesStockTarget(fx.repo, candidate, {...env, stockVersion:'3.9.1'}));
  assert.ok(!matchesStockTarget(fx.repo, candidate, {...env, stockArchiveSha256:'b'.repeat(64)}));
});
