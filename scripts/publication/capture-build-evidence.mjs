// @ts-check
// E6-02: opt-in build observation for one authorized private candidate build.
//
// Disabled unless TYPST_CAPTURE_BUILD_EVIDENCE points at an output file. When
// enabled it writes ONLY repo-relative names, byte sizes, SHA-256 digests and
// counts: no absolute paths, no raw module IDs, no sourcemaps and no logs.
// The capture is a claim about the bytes this build produced; it does not
// establish provenance, license compliance, or publication approval.
// The emitted object must carry exactly the five receipt fields the reconciler
// accepts (schema, bunLock, assetLock, outputs, assetsBefore); any extra key is
// rejected as invalid, so documentation belongs in the human receipt instead.
//
// The Worker sub-build runs `bundle.generate()` and its output is re-emitted as
// a main asset, so the Worker chunk hook and the main hook fire on different
// plugin instances in the same process. Both share one record per output path.

import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseLockPackages, summarizeModules } from './module-ledger.mjs';

const sha256 = (bytes) => createHash('sha256').update(bytes).digest('hex');
const fileDigest = (path) => {
  const bytes = readFileSync(path);
  return { size: bytes.length, sha256: sha256(bytes) };
};

const WORKER_FILE_NAME = 'typst-worker.mjs';
const MAIN_FILE_NAME = 'index.js';
const STAGES = ['main-chunk', 'worker-chunk', 'main-worker-asset'];

/** @type {Map<string, { capture: Record<string, unknown>, outputs: Map<string, { path: string, size: number, sha256: string, stage: string }>, assetLockPath: string, repoRoot: string }>} */
const records = new Map();

/**
 * @param {{ outPath: string, repoRoot: string, distDir: string, assetLockPath?: string }} options
 * @returns {import('vite').Plugin}
 */
export function buildEvidenceCapture(options) {
  const { outPath, repoRoot } = options;
  const assetLockPath = options.assetLockPath ?? join(repoRoot, 'scripts', 'assets-lock.json');
  const bunLockPath = join(repoRoot, 'bun.lock');
  let record = records.get(outPath);
  if (record === undefined) {
    record = { capture: { schema: 1 }, outputs: new Map(), assetLockPath, repoRoot };
    records.set(outPath, record);
  }
  const { capture, outputs } = record;
  const moduleGraphs = (record.moduleGraphs ??= new Map());

  const recordStage = (stage, fileName, bytes) => {
    outputs.set(stage, { path: fileName, size: bytes.length, sha256: sha256(bytes), stage });
  };

  return {
    name: 'typst-capture-build-evidence',
    apply: 'build',
    buildStart() {
      capture.bunLock = fileDigest(bunLockPath).sha256;
      capture.assetLock = fileDigest(assetLockPath).sha256;
    },
    generateBundle(_outputOptions, bundle) {
      for (const [fileName, item] of Object.entries(bundle)) {
        if (item.type === 'chunk' && fileName === MAIN_FILE_NAME) {
          recordStage('main-chunk', MAIN_FILE_NAME, Buffer.from(item.code, 'utf8'));
          if (item.modules !== undefined) moduleGraphs.set('main-chunk', item.modules);
        } else if (item.type === 'chunk' && fileName === WORKER_FILE_NAME) {
          recordStage('worker-chunk', WORKER_FILE_NAME, Buffer.from(item.code, 'utf8'));
          if (item.modules !== undefined) moduleGraphs.set('worker-chunk', item.modules);
        } else if (item.type === 'asset' && fileName === WORKER_FILE_NAME) {
          const source = item.source;
          const bytes = typeof source === 'string' ? Buffer.from(source, 'utf8') : Buffer.from(source);
          recordStage('main-worker-asset', WORKER_FILE_NAME, bytes);
        }
      }
    },
    closeBundle() {
      // The main build closes last; only it writes the combined capture.
      if (!outputs.has('main-chunk')) return;
      // Read the locked bytes from their pre-build source (`public/`), because the
      // static copy may not have finished when this hook runs. The release
      // inventory independently proves that the archive ships these same bytes.
      const lock = JSON.parse(readFileSync(assetLockPath, 'utf8'));
      const assetsBefore = [];
      for (const asset of lock.assets) {
        const digest = fileDigest(join(repoRoot, 'public', ...String(asset.path).split('/')));
        if (digest.size !== asset.size || digest.sha256 !== asset.sha256) {
          throw new Error(`captured asset does not match the lock: ${asset.path}`);
        }
        assetsBefore.push({ path: asset.path, size: digest.size, sha256: digest.sha256 });
      }
      const picked = STAGES.flatMap((stage) => {
        const row = outputs.get(stage);
        return row === undefined ? [] : [row];
      });
      writeFileSync(outPath, `${JSON.stringify({ ...capture, outputs: picked, assetsBefore }, null, 2)}\n`);
      // The module ledger is a separate artifact: the reconciler accepts exactly
      // five capture fields, and the ledger carries package names only.
      const lockPackages = parseLockPackages(readFileSync(bunLockPath, 'utf8'));
      const versions = new Map([...lockPackages.values()].map((row) => [row.name, row.version]));
      const stages = Object.fromEntries(
        [...moduleGraphs].map(([stage, modules]) => [stage, summarizeModules(modules, { versions })]),
      );
      const used = new Set(Object.values(stages).flatMap((stage) => stage.packages.map((row) => row.name)));
      const ledger = {
        schema: 1,
        bunLock: capture.bunLock,
        stages,
        packages: [...used].sort().map((name) => {
          const row = [...lockPackages.values()].find((item) => item.name === name) ?? null;
          return {
            name,
            version: row?.version ?? null,
            integrity: row?.integrity ?? null,
            inLock: row !== null,
          };
        }),
      };
      writeFileSync(`${outPath}.modules.json`, `${JSON.stringify(ledger, null, 2)}\n`);
    },
  };
}
