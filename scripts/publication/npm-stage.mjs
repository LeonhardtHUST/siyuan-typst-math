// Stage the built SiYuan plugin for npm publication.
//
// The staged tree is assembled from an explicit whitelist instead of globbing
// all of dist, so build caches, editor state and other unrelated output can
// never leak into a published package. verifyNpmStage re-checks the finished
// tree and fails closed on forbidden paths, symbolic links, an empty file
// list, or drift between package.json "files" and the staged files.
//
// The whitelist mirrors scripts/check-release.mjs, which remains the source of
// truth for a releasable dist tree; tests/publication/npm-stage.test.mjs fails
// if the two lists drift apart.
import {
  chmodSync,
  copyFileSync,
  existsSync,
  lstatSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  writeFileSync,
} from 'node:fs';
import { createHash } from 'node:crypto';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { ASSET_STORAGE_FILE, PACKED_ASSET_DIRECTORY } from '../../src/typst/asset-storage.ts';
import {
  ManifestError,
  loadManifest,
  readAssetStorage,
  validateManifest,
  verifyAssetStorage,
  verifyAssets,
} from '../verify-assets.mjs';
import { TARGET_PACKAGE, TARGET_REPOSITORY_URL } from './release-plan.mjs';

// Files check-release.mjs requires at the package root.
export const REQUIRED_ROOT_FILES = ['index.js', 'LICENSE', 'CREDITS.md', 'MARKETPLACE.md', 'RELEASE_NOTES.md'];
// Fetched at runtime from the plugin asset base (E3-05 missing-glyph checks and the
// license/budget panel); omitting them from the npm package breaks both silently.
export const RUNTIME_ROOT_ASSETS = ['font-coverage.json', 'font-manifest.json'];
// Built runtime entries: index.js loads typst-worker.mjs as its worker.
const copilotFiles = plugin => plugin.kernels?.length
  ? ['kernel.js', 'skills/formula_context/SKILL.md', 'skills/formula_edit/SKILL.md', 'skills/formula_number/SKILL.md'] : [];
export const RUNTIME_ENTRY_FILES = ['typst-worker.mjs'];
// OPT-TYPLET-01：轻量数学路径的同源发行文件（typlet mathml-only，运行期按需 import）。
// 不放进 assets-lock（那张表是 Worker 的字体+WASM 运行资产），但必须随包，
// 否则开启轻量路径时拿到 404。
export const RUNTIME_VENDOR_FILES = ['vendor/typlet-mathml.js'];
// Vendored Brotli decoder; required exactly when a packed stage has br transports.
export const BROTLI_DECODER_FILE = 'vendor/brotli-dec.wasm';
// check-release.mjs requires an index.css entry even when it is empty.
export const REQUIRED_STYLESHEETS = ['index.css'];
// Present in the release line but not required by check-release.mjs.
export const OPTIONAL_ROOT_FILES = ['CHANGELOG.md'];

// Copied verbatim from scripts/check-release.mjs (LEGAL_TEXT_PATHS).
export const LEGAL_TEXT_PATHS = [
  'licenses/noto-cjk/COPYRIGHT',
  'licenses/noto-cjk/LICENSE',
  'licenses/noto-cjk/upstream/LICENSE',
  'licenses/typst-assets/LICENSE',
  'licenses/typst-assets/NOTICE',
  'licenses/typst-dev-assets/LICENSE',
  'licenses/typst-dev-assets/NOTICE',
  'licenses/typst-sdk/LICENSE',
  'licenses/idb/LICENSE',
  'licenses/typst/LICENSE',
  'licenses/typst/NOTICE',
  'licenses/wasm-third-party/THIRD-PARTY-LICENSES.txt',
  'licenses/wasm-third-party/supplemental/hypher-0.1.5-pattern-notices.txt',
  'licenses/wasm-third-party/supplemental/numerals-0.1.4-LICENCE',
  'licenses/wasm-third-party/supplemental/qcms-0.3.0-COPYING',
  'licenses/wasm-third-party/supplemental/seahash-4.1.0-LICENSE',
  'licenses/wasm-third-party/csl-attribution/ATTRIBUTION.md',
  'licenses/typlet/LICENSE',
  'licenses/typlet/THIRD_PARTY_NOTICES.md',
  'licenses/typlet/Apache-2.0.txt',
  'licenses/typlet/W3C-2023.txt',
  'licenses/brotli-dec-wasm/LICENSE-MIT.txt',
  'licenses/brotli-dec-wasm/LICENSE-Apache.txt',
  'licenses/siyuan-print-pdf/LICENSE',
];

// Copied verbatim from scripts/check-release.mjs (LICENSE_METADATA_PATHS).
export const LICENSE_METADATA_PATHS = [
  'licenses/SOURCES.json',
  'licenses/noto-cjk/SOURCE.json',
  'licenses/typst-sdk/SOURCE.json',
  'licenses/idb/SOURCE.json',
  'licenses/typst/SOURCE.json',
  'licenses/wasm-third-party/SOURCE.json',
  'licenses/wasm-third-party/supplemental/SOURCE.json',
  'licenses/wasm-third-party/csl-attribution/SOURCE.json',
  'licenses/typlet/SOURCE.json',
  'licenses/brotli-dec-wasm/SOURCE.json',
  'licenses/siyuan-print-pdf/SOURCE.json',
];

// Directories copied wholesale. `licenses/` is always required; the runtime
// assets are shipped either as the historic raw tree (`fonts/` + `wasm/`) or as
// the packed layout (`packed-assets/` + root `asset-storage.json`). Which one a
// dist carries is detected from the tree itself, never assumed.
export const REQUIRED_ASSET_DIRECTORIES = ['licenses'];
export const RAW_ASSET_DIRECTORIES = ['fonts', 'wasm'];
export const PACKED_ASSET_DIRECTORIES = [PACKED_ASSET_DIRECTORY];
// asset/ and i18n/ only exist for some build configurations.
export const OPTIONAL_ASSET_DIRECTORIES = ['asset', 'i18n'];

const SEMVER_PATTERN =
  /^(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)(?:-[0-9A-Za-z](?:[0-9A-Za-z.-]*[0-9A-Za-z])?)?(?:\+[0-9A-Za-z](?:[0-9A-Za-z.-]*[0-9A-Za-z])?)?$/;
const FLAT_NAME_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._-]*$/;
const PATH_SEGMENT_PATTERN = /^[A-Za-z0-9._-]+$/;
const MAX_RELATIVE_PATH_LENGTH = 256;

// Path components that must never appear in a published npm package.
const FORBIDDEN_SEGMENTS = new Set(['.workbuddy', '.git', 'node_modules', 'tmp', 'temp', '.tmp']);
// Word-level matches for credential material in file names.
const FORBIDDEN_WORDS = new Set([
  'auth',
  'authentication',
  'authorization',
  'token',
  'tokens',
  'bearer',
  'secret',
  'secrets',
  'credential',
  'credentials',
  'password',
  'passwd',
  'privatekey',
  'apikey',
]);

class NpmStageError extends Error {
  constructor(message) {
    super(message);
    this.name = 'NpmStageError';
  }
}

const hasOwn = (value, key) => Object.prototype.hasOwnProperty.call(value, key);

function isObject(value) {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function normalizeRepositoryUrl(value) {
  const raw = isObject(value) ? value.url : value;
  if (typeof raw !== 'string') return '';
  let normalized = raw.trim();
  if (normalized.endsWith('/')) normalized = normalized.slice(0, -1);
  if (normalized.endsWith('.git')) normalized = normalized.slice(0, -4);
  if (normalized.endsWith('/')) normalized = normalized.slice(0, -1);
  return normalized;
}

function assertFlatName(value, label) {
  if (typeof value !== 'string' || !FLAT_NAME_PATTERN.test(value) || value === '.' || value === '..') {
    throw new NpmStageError(`${label} must be a plain file name at the package root: ${JSON.stringify(value)}`);
  }
  return value;
}

// Returns the canonical relative path or throws when the path is unsafe.
function normalizeRelativePath(value, label = 'path') {
  if (typeof value !== 'string' || value.length === 0 || value.length > MAX_RELATIVE_PATH_LENGTH) {
    throw new NpmStageError(`${label} must be a non-empty relative path: ${JSON.stringify(value)}`);
  }
  if (value.includes('\0') || value.includes('\\') || value.startsWith('/') || /^[A-Za-z]:/.test(value)) {
    throw new NpmStageError(`${label} must be a relative forward-slash path: ${JSON.stringify(value)}`);
  }
  if (value.endsWith('/')) throw new NpmStageError(`${label} must not end with a slash: ${JSON.stringify(value)}`);
  for (const segment of value.split('/')) {
    if (segment.length === 0 || segment === '.' || segment === '..' || !PATH_SEGMENT_PATTERN.test(segment)) {
      throw new NpmStageError(`${label} contains an unsafe segment: ${JSON.stringify(value)}`);
    }
  }
  return value;
}

// Returns a short reason when a path may not ship, or null when it is fine.
export function describeForbiddenPath(relativePath) {
  for (const segment of relativePath.split('/')) {
    const lower = segment.toLowerCase();
    if (lower === '.env' || lower.startsWith('.env.')) return 'environment file';
    if (lower.endsWith('.pem')) return 'private key file';
    if (lower.endsWith('.tmp')) return 'temporary file';
    if (FORBIDDEN_SEGMENTS.has(lower)) return 'forbidden path segment';
    for (const word of lower.split(/[^a-z0-9]+/)) {
      if (FORBIDDEN_WORDS.has(word)) return `credential-like file name (${word})`;
    }
  }
  return null;
}

function assertNotForbidden(relativePath) {
  const reason = describeForbiddenPath(relativePath);
  if (reason !== null) {
    throw new NpmStageError(`npm package path is not allowed: ${JSON.stringify(relativePath)} (${reason})`);
  }
}

function assertRegularFile(info, relativePath) {
  if (info.isSymbolicLink()) {
    throw new NpmStageError(`refusing to stage a symbolic link: ${relativePath}`);
  }
  if (!info.isFile()) {
    throw new NpmStageError(`refusing to stage a non-regular file: ${relativePath}`);
  }
}

function readJsonFile(absolutePath, label) {
  let raw;
  try {
    raw = readFileSync(absolutePath, 'utf8');
  } catch (error) {
    throw new NpmStageError(`cannot read ${label} at ${absolutePath}: ${error.code ?? error.message}`);
  }
  try {
    return JSON.parse(raw);
  } catch (error) {
    throw new NpmStageError(`${label} at ${absolutePath} is not valid JSON: ${error.message}`);
  }
}

function readPluginManifest(distDir) {
  const absolutePath = join(distDir, 'plugin.json');
  let raw;
  try {
    raw = readFileSync(absolutePath, 'utf8');
  } catch (error) {
    if (error.code === 'ENOENT' || error.code === 'ENOTDIR') {
      throw new NpmStageError('required dist file is missing: plugin.json');
    }
    throw new NpmStageError(`cannot read dist/plugin.json at ${absolutePath}: ${error.code ?? error.message}`);
  }
  let plugin;
  try {
    plugin = JSON.parse(raw);
  } catch (error) {
    throw new NpmStageError(`dist/plugin.json is not valid JSON: ${error.message}`);
  }
  if (!isObject(plugin)) throw new NpmStageError('dist/plugin.json must contain a JSON object');
  return plugin;
}

function validateIdentity(packageManifest, plugin) {
  if (!isObject(packageManifest)) {
    throw new NpmStageError('packageManifest must be the source package.json object');
  }
  if (packageManifest.name !== TARGET_PACKAGE) {
    throw new NpmStageError(`packageManifest.name must be ${TARGET_PACKAGE}: ${JSON.stringify(packageManifest.name)}`);
  }
  if (plugin.name !== TARGET_PACKAGE) {
    throw new NpmStageError(`dist/plugin.json name must be ${TARGET_PACKAGE}: ${JSON.stringify(plugin.name)}`);
  }
  if (typeof packageManifest.version !== 'string' || !SEMVER_PATTERN.test(packageManifest.version)) {
    throw new NpmStageError(`packageManifest.version must be a semantic version: ${JSON.stringify(packageManifest.version)}`);
  }
  if (plugin.version !== packageManifest.version) {
    throw new NpmStageError(
      `dist/plugin.json version ${JSON.stringify(plugin.version)} must match package.json ` +
        `version ${JSON.stringify(packageManifest.version)}`,
    );
  }
  if (normalizeRepositoryUrl(packageManifest.repository) !== TARGET_REPOSITORY_URL) {
    throw new NpmStageError(`packageManifest.repository must be ${TARGET_REPOSITORY_URL}`);
  }
  if (normalizeRepositoryUrl(plugin.url) !== TARGET_REPOSITORY_URL) {
    throw new NpmStageError(`dist/plugin.json url must be ${TARGET_REPOSITORY_URL}`);
  }
  if (typeof packageManifest.license !== 'string' || packageManifest.license.trim().length === 0) {
    throw new NpmStageError('packageManifest.license must be a non-empty SPDX identifier');
  }
  if (!isObject(plugin.readme) || Object.keys(plugin.readme).length === 0) {
    throw new NpmStageError('dist/plugin.json readme must be a non-empty language map');
  }
  const readmeNames = Object.entries(plugin.readme).map(([language, name]) => {
    if (typeof language !== 'string' || language.length === 0) {
      throw new NpmStageError('dist/plugin.json readme keys must be language tags');
    }
    return assertFlatName(name, `dist/plugin.json readme.${language}`);
  });
  assertFlatName(plugin.icon, 'dist/plugin.json icon');
  assertFlatName(plugin.preview, 'dist/plugin.json preview');
  return readmeNames;
}

// A dist is either the historic raw asset tree or the packed transport tree.
// Half-migrated trees are rejected rather than guessed at, because the npm
// package must match what the runtime and the release gate inspect.
function detectAssetLayout(distDir) {
  const hasStorage = existsSync(join(distDir, ASSET_STORAGE_FILE));
  const hasPacked = existsSync(join(distDir, PACKED_ASSET_DIRECTORY));
  if (hasStorage && hasPacked) return 'packed';
  if (!hasStorage && !hasPacked) return 'raw';
  throw new NpmStageError(
    `dist asset layout is inconsistent: ${ASSET_STORAGE_FILE} ` +
      `${hasStorage ? 'exists' : 'is missing'} but ${PACKED_ASSET_DIRECTORY}/ ` +
      `${hasPacked ? 'exists' : 'is missing'}`,
  );
}

async function resolveAssetManifest(manifest) {
  if (manifest === undefined || manifest === null) {
    try {
      return await loadManifest();
    } catch (error) {
      if (error instanceof ManifestError) throw new NpmStageError(`cannot load the asset lock: ${error.message}`);
      throw error;
    }
  }
  try {
    return validateManifest(manifest);
  } catch (error) {
    if (error instanceof ManifestError) throw new NpmStageError(`asset lock is invalid: ${error.message}`);
    throw error;
  }
}

function assertAssetContentPassed(report) {
  if (report.ok) return;
  const sample = report.failures
    .slice(0, 5)
    .map((failure) => `${failure.status} ${failure.path}`)
    .join(', ');
  throw new NpmStageError(
    `npm stage asset content verification failed (${report.failed}/${report.checked}): ${sample}`,
  );
}

function collectSourceFiles(distDir, plugin, readmeNames) {
  const files = new Map();

  const addFile = (relativePath, { optional = false } = {}) => {
    const relative = normalizeRelativePath(relativePath, 'staged path');
    const absolutePath = join(distDir, ...relative.split('/'));
    let info;
    try {
      info = lstatSync(absolutePath);
    } catch (error) {
      if (error.code === 'ENOENT' || error.code === 'ENOTDIR') {
        if (optional) return false;
        throw new NpmStageError(`required dist file is missing: ${relative}`);
      }
      throw new NpmStageError(`cannot inspect dist file ${relative}: ${error.code ?? error.message}`);
    }
    assertRegularFile(info, relative);
    assertNotForbidden(relative);
    files.set(relative, absolutePath);
    return true;
  };

  const addDirectory = (relativeDir, { optional = false } = {}) => {
    const relative = normalizeRelativePath(relativeDir, 'staged directory');
    const absolutePath = join(distDir, ...relative.split('/'));
    let rootInfo;
    try {
      rootInfo = lstatSync(absolutePath);
    } catch (error) {
      if (error.code === 'ENOENT' || error.code === 'ENOTDIR') {
        if (optional) return 0;
        throw new NpmStageError(`required dist directory is missing: ${relative}/`);
      }
      throw new NpmStageError(`cannot inspect dist directory ${relative}: ${error.code ?? error.message}`);
    }
    if (rootInfo.isSymbolicLink() || !rootInfo.isDirectory()) {
      throw new NpmStageError(`required dist directory is not a real directory: ${relative}/`);
    }
    let count = 0;
    const visit = (directory, prefix) => {
      const entries = readdirSync(directory, { withFileTypes: true });
      entries.sort((left, right) => left.name.localeCompare(right.name));
      for (const entry of entries) {
        const childRelative = `${prefix}/${entry.name}`;
        const childAbsolute = join(directory, entry.name);
        const childInfo = lstatSync(childAbsolute);
        assertNotForbidden(childRelative);
        if (childInfo.isSymbolicLink()) {
          throw new NpmStageError(`refusing to stage a symbolic link: ${childRelative}`);
        }
        if (childInfo.isDirectory()) {
          visit(childAbsolute, childRelative);
          continue;
        }
        if (!childInfo.isFile()) {
          throw new NpmStageError(`refusing to stage a non-regular file: ${childRelative}`);
        }
        files.set(childRelative, childAbsolute);
        count += 1;
      }
    };
    visit(absolutePath, relative);
    return count;
  };

  for (const relativePath of REQUIRED_ROOT_FILES) addFile(relativePath);
  for (const relativePath of RUNTIME_ROOT_ASSETS) addFile(relativePath);
  for (const relativePath of copilotFiles(plugin)) addFile(relativePath);
  for (const relativePath of RUNTIME_ENTRY_FILES) addFile(relativePath);
  for (const relativePath of RUNTIME_VENDOR_FILES) addFile(relativePath);
  addFile(BROTLI_DECODER_FILE, { optional: true });
  for (const relativePath of REQUIRED_STYLESHEETS) addFile(relativePath);
  for (const relativePath of OPTIONAL_ROOT_FILES) addFile(relativePath, { optional: true });
  addFile('plugin.json');
  for (const readmeName of readmeNames) addFile(readmeName);
  addFile(assertFlatName(plugin.icon, 'dist/plugin.json icon'));
  addFile(assertFlatName(plugin.preview, 'dist/plugin.json preview'));
  for (const relativePath of LEGAL_TEXT_PATHS) addFile(relativePath);
  for (const relativePath of LICENSE_METADATA_PATHS) addFile(relativePath);
  for (const relativeDir of REQUIRED_ASSET_DIRECTORIES) {
    if (addDirectory(relativeDir) === 0) {
      throw new NpmStageError(`required dist directory is empty: ${relativeDir}/`);
    }
  }
  if (detectAssetLayout(distDir) === 'packed') {
    addFile(ASSET_STORAGE_FILE);
    for (const relativeDir of PACKED_ASSET_DIRECTORIES) {
      if (addDirectory(relativeDir) === 0) {
        throw new NpmStageError(`required dist directory is empty: ${relativeDir}/`);
      }
    }
    // A packed tree must not also carry raw copies: shipping both doubles the
    // package and makes the Worker/verifier disagree about which layout is live.
    for (const relativeDir of RAW_ASSET_DIRECTORIES) {
      if (existsSync(join(distDir, relativeDir))) {
        throw new NpmStageError(
          `packed dist still ships a raw asset directory: ${relativeDir}/; remove it before staging`,
        );
      }
    }
  } else {
    for (const relativeDir of RAW_ASSET_DIRECTORIES) {
      if (addDirectory(relativeDir) === 0) {
        throw new NpmStageError(`required dist directory is empty: ${relativeDir}/`);
      }
    }
  }
  for (const relativeDir of OPTIONAL_ASSET_DIRECTORIES) addDirectory(relativeDir, { optional: true });
  return files;
}

function prepareOutDir(outDir) {
  if (typeof outDir !== 'string' || outDir.trim().length === 0) {
    throw new NpmStageError('outDir must be a non-empty directory path');
  }
  const destination = resolve(outDir);
  if (existsSync(destination)) {
    const info = lstatSync(destination);
    if (info.isSymbolicLink() || !info.isDirectory()) {
      throw new NpmStageError(`outDir is not a real directory: ${destination}`);
    }
    if (readdirSync(destination).length > 0) {
      throw new NpmStageError(`outDir is not empty; remove it before staging: ${destination}`);
    }
  } else {
    mkdirSync(destination, { recursive: true });
  }
  return destination;
}

function buildNpmManifest(packageManifest, filesList) {
  const description = typeof packageManifest.description === 'string' ? packageManifest.description.trim() : '';
  const manifest = { name: packageManifest.name, version: packageManifest.version };
  if (description.length > 0) manifest.description = description;
  manifest.repository = normalizeRepositoryUrl(packageManifest.repository);
  manifest.license = packageManifest.license.trim();
  manifest.files = filesList;
  return manifest;
}

export async function stageNpmPackage({ distDir, outDir, packageManifest, manifest } = {}) {
  if (typeof distDir !== 'string' || distDir.trim().length === 0) {
    throw new NpmStageError('distDir must be a non-empty directory path');
  }
  const source = resolve(distDir);
  let sourceInfo;
  try {
    sourceInfo = lstatSync(source);
  } catch (error) {
    if (error.code === 'ENOENT' || error.code === 'ENOTDIR') {
      throw new NpmStageError(`distDir does not exist: ${source}`);
    }
    throw error;
  }
  if (sourceInfo.isSymbolicLink() || !sourceInfo.isDirectory()) {
    throw new NpmStageError(`distDir is not a real directory: ${source}`);
  }
  const plugin = readPluginManifest(source);
  const readmeNames = validateIdentity(packageManifest, plugin);
  const files = collectSourceFiles(source, plugin, readmeNames);
  const filesList = [...files.keys()].sort();
  const destination = prepareOutDir(outDir);
  for (const [relativePath, absolutePath] of files) {
    const target = join(destination, ...relativePath.split('/'));
    mkdirSync(dirname(target), { recursive: true });
    copyFileSync(absolutePath, target);
    // Match Git's regular-file modes. Local editor permissions and umask must
    // not make an otherwise identical stage diverge from a clean CI checkout.
    // Verify still hashes the actual mode to catch drift after staging.
    chmodSync(target, lstatSync(absolutePath).mode & 0o100 ? 0o755 : 0o644);
  }
  const npmManifest = buildNpmManifest(packageManifest, filesList);
  const manifestPath = join(destination, 'package.json');
  writeFileSync(manifestPath, `${JSON.stringify(npmManifest, null, 2)}\n`);
  chmodSync(manifestPath, 0o644);
  const report = await verifyNpmStage(destination, { manifest });
  return { outDir: destination, files: report.files, packageManifest: npmManifest, totalBytes: report.totalBytes };
}

function walkStage(root) {
  const files = new Map();
  const visit = (directory, prefix) => {
    const entries = readdirSync(directory, { withFileTypes: true });
    entries.sort((left, right) => left.name.localeCompare(right.name));
    for (const entry of entries) {
      const relativePath = prefix.length === 0 ? entry.name : `${prefix}/${entry.name}`;
      const absolutePath = join(directory, entry.name);
      assertNotForbidden(relativePath);
      if (entry.isSymbolicLink()) {
        throw new NpmStageError(`npm stage contains a symbolic link: ${relativePath}`);
      }
      if (entry.isDirectory()) {
        visit(absolutePath, relativePath);
        continue;
      }
      if (!entry.isFile()) {
        throw new NpmStageError(`npm stage contains an unsupported filesystem entry: ${relativePath}`);
      }
      const stat = lstatSync(absolutePath);
      // Modes are part of the digest on purpose (npm records the executable bit). The
      // workflow transfers the stage as a tar archive with `--same-permissions`, because
      // actions/upload-artifact drops modes: 0666 arrives as 0644 and the digest changes.
      files.set(relativePath, { absolutePath, size: stat.size, mode: stat.mode & 0o777 });
    }
  };
  visit(root, '');
  return files;
}

export async function verifyNpmStage(outDir, { manifest } = {}) {
  if (typeof outDir !== 'string' || outDir.trim().length === 0) {
    throw new NpmStageError('outDir must be a non-empty directory path');
  }
  const root = resolve(outDir);
  let info;
  try {
    info = lstatSync(root);
  } catch (error) {
    if (error.code === 'ENOENT' || error.code === 'ENOTDIR') {
      throw new NpmStageError(`npm stage directory does not exist: ${root}`);
    }
    throw error;
  }
  if (info.isSymbolicLink() || !info.isDirectory()) {
    throw new NpmStageError(`npm stage root is not a real directory: ${root}`);
  }
  const files = walkStage(root);
  if (files.size === 0) throw new NpmStageError('npm stage contains no files');

  if (!files.has('package.json')) {
    throw new NpmStageError('npm stage is missing its generated package.json');
  }
  const npmManifest = readJsonFile(files.get('package.json').absolutePath, 'npm stage package.json');
  if (!isObject(npmManifest)) throw new NpmStageError('npm stage package.json must contain a JSON object');
  if (npmManifest.name !== TARGET_PACKAGE) {
    throw new NpmStageError(`npm stage package.json name must be ${TARGET_PACKAGE}: ${JSON.stringify(npmManifest.name)}`);
  }
  if (typeof npmManifest.version !== 'string' || !SEMVER_PATTERN.test(npmManifest.version)) {
    throw new NpmStageError(`npm stage package.json version is not a semantic version: ${JSON.stringify(npmManifest.version)}`);
  }
  if (normalizeRepositoryUrl(npmManifest.repository) !== TARGET_REPOSITORY_URL) {
    throw new NpmStageError(`npm stage package.json repository must be ${TARGET_REPOSITORY_URL}`);
  }
  if (typeof npmManifest.license !== 'string' || npmManifest.license.trim().length === 0) {
    throw new NpmStageError('npm stage package.json license must be a non-empty SPDX identifier');
  }
  if (hasOwn(npmManifest, 'scripts') || hasOwn(npmManifest, 'devDependencies')) {
    throw new NpmStageError('npm stage package.json must not declare scripts or devDependencies');
  }

  if (!Array.isArray(npmManifest.files) || npmManifest.files.length === 0) {
    throw new NpmStageError('npm stage package.json "files" must be a non-empty array');
  }
  const listed = new Set();
  for (const entry of npmManifest.files) {
    const relativePath = normalizeRelativePath(entry, 'npm package.json files entry');
    if (relativePath !== entry) {
      throw new NpmStageError(`npm package.json files entry is not canonical: ${JSON.stringify(entry)}`);
    }
    if (listed.has(relativePath)) {
      throw new NpmStageError(`npm package.json files contains a duplicate: ${relativePath}`);
    }
    listed.add(relativePath);
  }

  const stagedFiles = [...files.keys()].filter((relativePath) => relativePath !== 'package.json').sort();
  const listedFiles = [...listed].sort();
  const drift = stagedFiles.length !== listedFiles.length ||
    stagedFiles.some((relativePath, index) => relativePath !== listedFiles[index]);
  if (drift) {
    throw new NpmStageError(
      'npm package.json "files" does not match the staged files; regenerate the stage instead of editing it',
    );
  }

  if (!files.has('plugin.json')) {
    throw new NpmStageError('npm stage is missing a required file: plugin.json');
  }
  const plugin = readJsonFile(files.get('plugin.json').absolutePath, 'npm stage plugin.json');
  if (!isObject(plugin)) throw new NpmStageError('npm stage plugin.json must contain a JSON object');
  if (plugin.name !== npmManifest.name || plugin.version !== npmManifest.version) {
    throw new NpmStageError('npm stage plugin.json identity does not match its package.json');
  }
  const icon = assertFlatName(plugin.icon, 'npm stage plugin.json icon');
  const preview = assertFlatName(plugin.preview, 'npm stage plugin.json preview');
  if (!isObject(plugin.readme) || Object.keys(plugin.readme).length === 0) {
    throw new NpmStageError('npm stage plugin.json readme must be a non-empty language map');
  }
  const readmeNames = Object.values(plugin.readme).map((name) => assertFlatName(name, 'npm stage plugin.json readme'));

  const requiredFiles = [
    ...REQUIRED_ROOT_FILES,
    ...RUNTIME_ENTRY_FILES,
    ...copilotFiles(plugin),
    ...RUNTIME_VENDOR_FILES,
    ...REQUIRED_STYLESHEETS,
    'plugin.json',
    icon,
    preview,
    ...readmeNames,
    ...LEGAL_TEXT_PATHS,
    ...LICENSE_METADATA_PATHS,
  ];
  for (const relativePath of requiredFiles) {
    if (!files.has(relativePath)) {
      throw new NpmStageError(`npm stage is missing a required file: ${relativePath}`);
    }
  }
  const relativePaths = [...files.keys()];
  if (!relativePaths.some((relativePath) => relativePath.startsWith('licenses/'))) {
    throw new NpmStageError('npm stage is missing the licenses/ directory');
  }
  // The package must ship the same asset layout as dist: either the raw fonts/
  // and wasm/ tree, or the packed transports plus their manifest. The content is
  // re-verified against the asset lock byte for byte; structure alone would let a
  // corrupted transport or a raw/packed duplicate publish silently.
  const assetManifest = await resolveAssetManifest(manifest);
  const packedPresent = relativePaths.some((relativePath) => relativePath.startsWith(`${PACKED_ASSET_DIRECTORY}/`));
  let storage = null;
  try {
    storage = await readAssetStorage(root);
  } catch (error) {
    throw new NpmStageError(
      `npm stage ${ASSET_STORAGE_FILE} is not a readable manifest: ${error instanceof Error ? error.message : String(error)}`,
    );
  }
  let assetReport;
  try {
    if (storage !== null) {
      if (!packedPresent) {
        throw new NpmStageError(`npm stage has ${ASSET_STORAGE_FILE} but no ${PACKED_ASSET_DIRECTORY}/ files`);
      }
      assetReport = await verifyAssetStorage({ root, manifest: assetManifest, storage: storage.parsed });
    } else {
      if (packedPresent) {
        throw new NpmStageError(`npm stage has ${PACKED_ASSET_DIRECTORY}/ but no ${ASSET_STORAGE_FILE}`);
      }
      if (!relativePaths.some((relativePath) => relativePath.startsWith('wasm/') && relativePath.endsWith('.wasm'))) {
        throw new NpmStageError('npm stage is missing the Typst WASM assets (wasm/*.wasm)');
      }
      if (!relativePaths.some((relativePath) => relativePath.startsWith('fonts/') && /\.(?:ttf|otf)$/i.test(relativePath))) {
        throw new NpmStageError('npm stage is missing the bundled fonts (fonts/*.ttf or fonts/*.otf)');
      }
      assetReport = await verifyAssets({ root, manifest: assetManifest });
    }
  } catch (error) {
    if (error instanceof NpmStageError) throw error;
    throw new NpmStageError(
      `npm stage asset content verification failed: ${error instanceof Error ? error.message : String(error)}`,
    );
  }
  assertAssetContentPassed(assetReport);
  // The decoder is only needed for Brotli transports; shipping it in a
  // gzip/raw tree (or omitting it from a Brotli tree) is a mixed artifact.
  const hasBrotli = storage !== null && (assetReport.codecs?.br ?? 0) > 0;
  if (hasBrotli && !files.has(BROTLI_DECODER_FILE)) {
    throw new NpmStageError(`npm stage is missing the Brotli decoder: ${BROTLI_DECODER_FILE}`);
  }
  if (!hasBrotli && files.has(BROTLI_DECODER_FILE)) {
    throw new NpmStageError(`npm stage ships ${BROTLI_DECODER_FILE} without any Brotli transport`);
  }

  const totalBytes = [...files.values()].reduce((total, file) => total + file.size, 0);
  // A structural pass is not a content guarantee: without a digest, a stage whose
  // bytes changed after verification would still publish. The digest is deterministic
  // so a later download can be compared against the value recorded at staging time.
  // package.json is generated here and published, so it must be covered too: a
  // digest that skipped it would not notice an injected dependency.
  const digests = [...stagedFiles, 'package.json'].sort().map((relativePath) => {
    const entry = files.get(relativePath);
    const fileDigest = createHash('sha256').update(readFileSync(entry.absolutePath)).digest('hex');
    // npm tarballs record the executable bit, so a mode-only change is a real change.
    return `${fileDigest}  ${entry.mode.toString(8)}  ${relativePath}`;
  });
  const stageDigest = createHash('sha256').update(`${digests.join('\n')}\n`).digest('hex');
  return {
    outDir: root, files: stagedFiles, totalBytes, stageDigest,
    assetStorage: storage === null ? 'raw' : 'packed',
    codecs: assetReport.codecs ?? null,
  };
}

const USAGE = [
  'usage: node scripts/publication/npm-stage.mjs --dist <dir> --out <dir>',
  '       node scripts/publication/npm-stage.mjs --verify <dir>',
  '',
  'Stages an explicit whitelist of built release files for npm, writes the npm',
  'package.json "files" allowlist, and verifies the result. It never builds,',
  'downloads, publishes, or touches the network.',
].join('\n');

function parseArguments(argv) {
  const options = { distDir: null, outDir: null, verifyDir: null, help: false };
  for (let index = 0; index < argv.length; index += 1) {
    const argument = argv[index];
    if (argument === '--help' || argument === '-h') {
      options.help = true;
      continue;
    }
    if (argument === '--dist' || argument === '--out' || argument === '--verify') {
      const value = argv[index + 1];
      if (value === undefined || value.length === 0 || value.startsWith('--')) {
        throw new NpmStageError(`${argument} requires a value`);
      }
      if (argument === '--dist') options.distDir = value;
      else if (argument === '--out') options.outDir = value;
      else options.verifyDir = value;
      index += 1;
      continue;
    }
    throw new NpmStageError(`unknown argument: ${argument}`);
  }
  if (options.help) return options;
  if (options.verifyDir !== null) {
    if (options.distDir !== null || options.outDir !== null) {
      throw new NpmStageError('--verify cannot be combined with --dist or --out');
    }
    return options;
  }
  if (options.distDir === null || options.outDir === null) {
    throw new NpmStageError('expected --dist <dir> --out <dir>');
  }
  return options;
}

async function runCli(argv) {
  let options;
  try {
    options = parseArguments(argv);
  } catch (error) {
    process.stderr.write(`error: ${error.message}\n${USAGE}\n`);
    return 2;
  }
  if (options.help) {
    process.stdout.write(`${USAGE}\n`);
    return 0;
  }
  try {
    if (options.verifyDir !== null) {
      const report = await verifyNpmStage(options.verifyDir);
      process.stdout.write(`npm stage verified: ${report.files.length} files, ${report.totalBytes} bytes, stageDigest ${report.stageDigest}\n`);
      return 0;
    }
    const sourceManifestPath = join(dirname(resolve(options.distDir)), 'package.json');
    const packageManifest = readJsonFile(sourceManifestPath, 'source package.json');
    const report = await stageNpmPackage({
      distDir: options.distDir,
      outDir: options.outDir,
      packageManifest,
    });
    process.stdout.write(`staged ${report.files.length} files into ${report.outDir}\n`);
    return 0;
  } catch (error) {
    process.stderr.write(`error: ${error instanceof Error ? error.message : String(error)}\n`);
    return 1;
  }
}

const invokedPath = process.argv[1] === undefined ? '' : resolve(process.argv[1]);
if (invokedPath.length > 0 && invokedPath === resolve(fileURLToPath(import.meta.url))) {
  runCli(process.argv.slice(2)).then(
    (exitCode) => {
      process.exitCode = exitCode;
    },
    (error) => {
      process.stderr.write(`error: ${error instanceof Error ? error.message : String(error)}\n`);
      process.exitCode = 1;
    },
  );
}

export { NpmStageError, parseArguments, USAGE };
