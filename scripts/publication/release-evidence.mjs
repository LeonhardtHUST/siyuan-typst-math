import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync, statSync } from 'node:fs';
import { resolve } from 'node:path';

const LEGACY_VERSION = '0.1.9';
const LEGACY_DIR = 'docs/engineering/evidence/E6-02';
const VERSION = /^(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)$/;

const versionParts = (value) => {
  if (typeof value !== 'string') return null;
  const match = VERSION.exec(value);
  // `$` can match before a final newline; the match must cover the entire input.
  return match?.[0] === value ? match.slice(1) : null;
};

export function compareReleaseVersions(a, b) {
  const left = versionParts(a), right = versionParts(b);
  if (!left || !right) return null;
  for (let i = 0; i < 3; i += 1) {
    if (left[i].length !== right[i].length) return left[i].length < right[i].length ? -1 : 1;
    if (left[i] !== right[i]) return left[i] < right[i] ? -1 : 1;
  }
  return 0;
}

/** Select evidence only from matching, canonical marketplace manifest versions. */
export function releaseEvidenceLayout(pkg, plugin) {
  const version = pkg?.version;
  if (version !== plugin?.version) return null;
  const sinceLegacy = compareReleaseVersions(version, LEGACY_VERSION);
  if (sinceLegacy === null || sinceLegacy < 0) return null;
  const legacy = sinceLegacy === 0;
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
    // The Web PDF release specifically claims this tested host/locale matrix.
    // An unrelated release does not inherit it or this release's exact drill schema.
    drillProfile: version === '0.1.10' ? 'web-pdf-0.1.10' : null,
    previousReleaseVersion: version === '0.1.10' ? LEGACY_VERSION : null,
    browserMenus: version === '0.1.10'
      ? [['3.8.12', 'en'], ['3.8.12', 'zh-CN'], ['3.8.10', 'en']]
        .map(([stock, locale]) => ({ stock, locale, path: `${root}/browser-menu-${stock}-${locale}.json` }))
      : [],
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

// A later scheduled host update must not invalidate a previously published ZIP.
export function matchesStockTarget(repo, candidate, environment) {
  const order = compareReleaseVersions(candidate?.releaseVersion, '0.3.0');
  if (order === null || !environment) return false;
  if (order < 0) return true;
  if (!isCommitId(candidate.commit)) return false;
  try {
    const target = JSON.parse(execFileSync('git', ['show', candidate.commit + ':siyuan-target.json'],
      { cwd: repo, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }));
    return versionParts(target.version) !== null && /^[a-f0-9]{64}$/.test(target.linuxSha256)
      && environment.stockVersion === target.version && environment.stockArchiveSha256 === target.linuxSha256;
  } catch {
    return false;
  }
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
