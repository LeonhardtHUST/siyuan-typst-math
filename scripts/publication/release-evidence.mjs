import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync, statSync } from 'node:fs';
import { resolve } from 'node:path';

const LEGACY_VERSION = '0.1.9';
const LEGACY_DIR = 'docs/engineering/evidence/E6-02';
const VERSION = /^(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)$/;

/** Select evidence only from matching, canonical marketplace manifest versions. */
export function releaseEvidenceLayout(pkg, plugin) {
  const version = pkg?.version;
  if (typeof version !== 'string' || version !== plugin?.version) return null;
  const match = VERSION.exec(version);
  // The final `$` in a JS regex can also match before a final newline.
  if (!match || match[0] !== version) return null;
  const legacy = version === LEGACY_VERSION;
  const [, major, minor, patch] = match;
  if (!legacy && major === '0' && (minor === '0' || (minor === '1' && patch.length < 2))) return null;
  const root = legacy ? LEGACY_DIR : `docs/engineering/evidence/releases/${version}`;
  return {
    version,
    legacy,
    candidate: `${root}/final-candidate.json`,
    pair: `${root}/source-offer-pair.json`,
    sbom: legacy ? 'docs/licenses/sbom-final-candidate.json' : `${root}/sbom.json`,
    packageDrills: legacy
      ? ['20261210', '20261209', '20261208', '20261207'].map((date) => `${root}/package-upgrade-rollback-${date}.json`)
      : [`${root}/package-upgrade-rollback.json`],
    hostDrills: legacy
      ? [
          ...['20261210', '20261209', '20261208b', '20261208', '20261207'].map((date) => `${root}/host-upgrade-rollback-${date}.json`),
          `${root}/synthetic-upgrade-rollback-run.json`,
        ]
      : [`${root}/host-upgrade-rollback.json`],
  };
}

/** Keep the final candidate last, so a partial copy cannot attest to missing receipts. */
export function candidateEvidenceDestinations(layout) {
  if (!layout || layout.legacy) throw new Error('only a versioned 0.1.10+ evidence layout may receive candidate receipts');
  return [
    ['source-offer-pair.json', layout.pair],
    ['sbom.json', layout.sbom],
    ['final-candidate.json', layout.candidate],
  ];
}

export const sha256 = (bytes) => createHash('sha256').update(bytes).digest('hex');

/** Receipt paths are repository-relative; CLI path overrides are resolved separately. */
export function evidenceFilePath(repo, path) {
  return typeof path === 'string' && path.length > 0 ? resolve(repo, path) : null;
}

export function isRegularFile(path) {
  try {
    return typeof path === 'string' && statSync(path).isFile();
  } catch {
    return false;
  }
}

export function readEvidenceJson(path) {
  if (!isRegularFile(path)) return null;
  try {
    const bytes = readFileSync(path);
    return { record: JSON.parse(bytes.toString('utf8')), sha256: sha256(bytes) };
  } catch {
    return null;
  }
}

export function isCommitId(commit, legacy = false) {
  return typeof commit === 'string' && !/[^0-9a-f]/.test(commit)
    && (commit.length === 40 || commit.length === 64 || (legacy && commit.length >= 7 && commit.length < 40));
}

/** Bind the candidate's recorded commit to manifests in Git, not merely an asserted version. */
export function releasePluginDigestAtCommit(repo, commit, version, legacy, expectedName) {
  if (!isCommitId(commit, legacy)) return null;
  try {
    const options = { cwd: repo, stdio: ['ignore', 'pipe', 'pipe'] };
    const pkg = JSON.parse(execFileSync('git', ['show', `${commit}:package.json`], options).toString('utf8'));
    const pluginBytes = execFileSync('git', ['show', `${commit}:plugin.json`], options);
    const plugin = JSON.parse(pluginBytes.toString('utf8'));
    return pkg.version === version && plugin.version === version
      && typeof expectedName === 'string' && pkg.name === expectedName && plugin.name === expectedName
      ? sha256(pluginBytes) : null;
  } catch {
    return null;
  }
}
