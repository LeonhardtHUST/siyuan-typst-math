// Local verification driver: run every check that is possible on a host that is
// not a loopback-only namespace, then write one consolidated receipt.
//
// This does NOT replace P0. `scripts/test/ci-p0.mjs` and
// `scripts/test/engine-capability-gate.mjs` require a private namespace and a
// `tmp/e108-ci-*/dist` layout; they are recorded as NOT RUN here rather than
// approximated, because faking their preconditions would falsify their
// isolation claim.
//
// The build is written to a temporary directory with TYPST_OUTPUT_DIR, so the
// repository `dist/` and the frozen `package.zip` are never touched.
//
// Usage:
//   node scripts/test/local-verify.mjs [--out <dir>] [--skip-tests]

import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, realpathSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { inventoryReleaseArchive, validateRelease } from '../check-release.mjs';
import { stageNpmPackage, verifyNpmStage } from '../publication/npm-stage.mjs';
import { reconcileWithAssetLock } from '../publication/reconcile-build-evidence.mjs';
import { readAssetStorage } from '../verify-assets.mjs';

const repo = realpathSync(fileURLToPath(new URL('../../', import.meta.url)));
const args = process.argv.slice(2);
const outIndex = args.indexOf('--out');
// The repository keeps scratch output under `tmp/`; several helper scripts
// enforce that (the smoke runner refuses an --out-dir outside it), so the default
// workspace lives there too. `--out` may point elsewhere, but the smoke directory
// is always created under `tmp/` for that reason.
const stamp = `${process.pid}-${Date.now()}`;
const workspace =
  outIndex === -1 || args[outIndex + 1] === undefined ? join(repo, 'tmp', `local-verify-${stamp}`) : args[outIndex + 1];
const skipTests = args.includes('--skip-tests');
// Optional: also measure what the real Worker runtime can do. It needs a private
// loopback-only namespace, so it is opt-in and reported as its own step.
const withCapability = args.includes('--with-capability');
// Fail fast on a reused workspace: otherwise a full build runs and only the npm
// staging step refuses, after minutes of work and with a confusing message.
if (existsSync(workspace)) {
  const existing = readdirSync(workspace);
  if (existing.length > 0) {
    console.error(`workspace is not empty: ${workspace}`);
    console.error('Refusing to reuse it: the receipt and every staged artifact would mix runs. Pass a new --out directory.');
    process.exit(2);
  }
}
mkdirSync(workspace, { recursive: true });

const sha256 = (bytes) => createHash('sha256').update(bytes).digest('hex');
const steps = [];
const run = (label, command, extraEnv = {}) => {
  const started = Date.now();
  const result = spawnSync(process.execPath, command, {
    cwd: repo,
    env: { ...process.env, ...extraEnv },
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
    timeout: 900_000,
  });
  const step = {
    label,
    command: [process.execPath, ...command].join(' '),
    status: result.status,
    signal: result.signal ?? null,
    elapsedMs: Date.now() - started,
    tail: `${result.stdout ?? ''}${result.stderr ?? ''}`.trim().split('\n').slice(-3),
  };
  steps.push(step);
  if (result.error) throw result.error;
  if (result.status !== 0) {
    const error = new Error(`${label} failed (exit ${String(result.status)}): ${step.tail.join(' | ')}`);
    error.step = step;
    throw error;
  }
  return result.stdout ?? '';
};

const receipt = {
  scope:
    'Local verification on a host that is not a loopback-only namespace. Complements P0; it does not replace it and grants no release approval.',
  workspace,
  node: process.version,
  steps,
  notRun: [
    {
      step: 'scripts/test/ci-p0.mjs',
      why: 'requires a private loopback-only network namespace; run it with unshare -n (see RELEASE-RUNBOOK)',
    },
    ...(withCapability
      ? []
      : [
          {
            step: 'scripts/test/engine-capability-gate.mjs',
            why: 'requires <repo>/tmp/e108-ci-*/dist and a loopback-only namespace; pass --with-capability to include it',
          },
        ]),
  ],
  artifact: null,
  assetsStorage: null,
  gate: null,
  npmStage: null,
  capture: null,
};

try {
  run('strict-types', ['node_modules/typescript/bin/tsc', '-p', 'tsconfig.strict.json', '--noEmit']);
  run('build-types', ['node_modules/typescript/bin/tsc', '-p', 'tsconfig.json', '--noEmit']);
  run('verify-assets', ['scripts/verify-assets.mjs']);
  const dist = join(workspace, 'dist');
  run('offline-build', ['node_modules/vite/bin/vite.js', 'build'], {
    TYPST_OUTPUT_DIR: dist,
    NODE_ENV: 'production',
  });
  run('check-abi', ['scripts/check-abi.mjs'], { TYPST_OUTPUT_DIR: dist });
  if (!skipTests) run('test-suite', ['--test', 'tests/**/*.test.mjs']);
  // The smoke runner creates this directory itself and refuses an existing one.
  const smokeDir = join(repo, 'tmp', `local-verify-smoke-${stamp}`);
  run('compiler-smoke', ['scripts/test/compiler-smoke.mjs', '--out-dir', smokeDir]);
  // The capability matrix insists on <repo>/tmp/e108-ci-*/dist and a loopback-only
  // namespace, so it runs in a throwaway tree of its own rather than this workspace.
  if (withCapability) {
    // The gate insists on <repo>/tmp/e108-ci-*/dist plus a loopback-only namespace,
    // so it gets its own tree and a private netns. `lo` starts DOWN inside a fresh
    // namespace, which makes the gate's own precondition fail if we forget it.
    const capabilityTree = join(repo, 'tmp', `e108-ci-local-${stamp}`);
    mkdirSync(join(capabilityTree, 'dist'), { recursive: true, mode: 0o700 });
    cpSync(dist, join(capabilityTree, 'dist'), { recursive: true });
    const gate = spawnSync(
      'unshare',
      ['-n', '--', 'sh', '-c', `ip link set lo up && exec "${process.execPath}" scripts/test/engine-capability-gate.mjs "${join('tmp', `e108-ci-local-${stamp}`, 'dist')}"`],
      { cwd: repo, env: process.env, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, timeout: 600_000 },
    );
    const step = {
      label: 'engine-capability',
      command: `unshare -n -- sh -c 'ip link set lo up && node scripts/test/engine-capability-gate.mjs ${join('tmp', `e108-ci-local-${stamp}`, 'dist')}'`,
      status: gate.status,
      signal: gate.signal ?? null,
      elapsedMs: 0,
      tail: `${gate.stdout ?? ''}${gate.stderr ?? ''}`.trim().split('\n').slice(-3),
      report: join(capabilityTree, 'engine-capability', 'report.json'),
    };
    steps.push(step);
    if (gate.status !== 0) {
      const error = new Error(`engine-capability failed (exit ${String(gate.status)}): ${step.tail.join(' | ')}`);
      error.step = step;
      throw error;
    }
  }

  const archivePath = join(workspace, 'package.zip');
  const archiveBytes = readFileSync(archivePath);
  const inventory = inventoryReleaseArchive(archiveBytes);
  const report = await validateRelease({ root: dist, sourceRoot: repo, archivePath });
  receipt.gate = { ok: report.ok, errors: report.errors, warnings: report.warnings.map((warning) => warning.check) };
  if (!report.ok) throw new Error(`release gate rejected the build: ${JSON.stringify(report.errors)}`);
  receipt.artifact = { archiveSha256: inventory.sha256, files: inventory.files, entries: inventory.entries };

  // A packed production build ships gzip transports plus this manifest instead of
  // the raw fonts/wasm tree. The reconciliation below must bind the archive to the
  // exact manifest bytes the gate validated; a raw build keeps the historic rules.
  const assetStorage = await readAssetStorage(dist);
  receipt.assetsStorage =
    assetStorage === null
      ? { mode: 'raw' }
      : {
          mode: 'packed',
          sha256: sha256(assetStorage.bytes),
          packedAssets: Array.isArray(assetStorage.parsed?.assets) ? assetStorage.parsed.assets.length : null,
        };

  const staged = await stageNpmPackage({
    distDir: dist,
    outDir: join(workspace, 'npm-stage'),
    packageManifest: JSON.parse(readFileSync(join(repo, 'package.json'), 'utf8')),
  });
  const stagedReport = await verifyNpmStage(staged.outDir);
  receipt.npmStage = { files: stagedReport.files.length, bytes: stagedReport.totalBytes, assets: stagedReport.assetStorage };

  // The capture build gets its own parent directory: each build writes
  // package.zip next to its TYPST_OUTPUT_DIR, so sharing would overwrite the
  // archive the gate above already validated.
  const captureRoot = join(workspace, 'capture');
  const capturePath = join(workspace, 'capture.json');
  run('capture-build', ['node_modules/vite/bin/vite.js', 'build'], {
    TYPST_OUTPUT_DIR: join(captureRoot, 'dist'),
    TYPST_CAPTURE_BUILD_EVIDENCE: capturePath,
    NODE_ENV: 'production',
  });
  const captured = JSON.parse(readFileSync(capturePath, 'utf8'));
  receipt.capture = {
    sha256: sha256(readFileSync(capturePath)),
    outputs: captured.outputs.map((output) => output.stage),
  };

  // E6-02: reconcile the captured bytes against the archive that same build produced.
  const captureInventory = inventoryReleaseArchive(readFileSync(join(captureRoot, 'package.zip')));
  const byStage = new Map(captured.outputs.map((output) => [output.stage, output]));
  const ci = {
    pass: true,
    artifact: {
      archive: captureInventory.sha256,
      entry: byStage.get('main-chunk').sha256,
      worker: byStage.get('worker-chunk').sha256,
    },
    inputs: { bunLock: captured.bunLock, assetLock: captured.assetLock },
  };
  const reconciled = reconcileWithAssetLock(
    captured,
    ci,
    { ok: true, archive: { sha256: captureInventory.sha256, fileMembers: captureInventory.fileMembers } },
    readFileSync(join(repo, 'scripts', 'assets-lock.json')),
    assetStorage?.bytes,
  );
  receipt.reconcile = {
    ok: reconciled.ok,
    code: reconciled.ok === true ? null : reconciled.code,
    archiveSha256: captureInventory.sha256,
    assetsStorage: receipt.assetsStorage.mode,
  };
  if (reconciled.ok !== true) throw new Error(`receipt reconciliation rejected the build: ${String(reconciled.code)}`);

  const smoke = JSON.parse(readFileSync(join(smokeDir, 'report.json'), 'utf8'));
  receipt.smoke = { ok: smoke.ok, cases: smoke.summary };
  writeFileSync(join(workspace, 'local-verify.json'), `${JSON.stringify(receipt, null, 2)}\n`);
  console.log(
    JSON.stringify({
      pass: true,
      workspace,
      artifact: receipt.artifact,
      assetsStorage: receipt.assetsStorage,
      gate: receipt.gate,
      npmStage: receipt.npmStage,
      smoke: receipt.smoke,
      reconcile: receipt.reconcile,
      notRun: receipt.notRun.map((entry) => entry.step),
    }),
  );
} catch (error) {
  receipt.error = String(error?.message ?? error);
  writeFileSync(join(workspace, 'local-verify.json'), `${JSON.stringify(receipt, null, 2)}\n`);
  console.error(JSON.stringify({ pass: false, workspace, error: receipt.error, failedStep: error?.step?.label ?? null }));
  process.exitCode = 1;
}
