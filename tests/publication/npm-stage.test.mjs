import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { gzipSync, gunzipSync } from 'node:zlib';
import {
  chmodSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  ASSET_STORAGE_FILE,
  PACKED_ASSET_DIRECTORY,
  transportPathFor,
} from '../../src/typst/asset-storage.ts';
import {
  LEGAL_TEXT_PATHS,
  LICENSE_METADATA_PATHS,
  OPTIONAL_ASSET_DIRECTORIES,
  PACKED_ASSET_DIRECTORIES,
  RAW_ASSET_DIRECTORIES,
  REQUIRED_ASSET_DIRECTORIES,
  REQUIRED_ROOT_FILES,
  REQUIRED_STYLESHEETS,
  RUNTIME_ENTRY_FILES,
  RUNTIME_VENDOR_FILES,
  RUNTIME_ROOT_ASSETS,
  stageNpmPackage,
  verifyNpmStage,
} from '../../scripts/publication/npm-stage.mjs';

const PACKAGE = 'siyuan-typst-math';
const REPOSITORY_URL = 'https://github.com/LeonhardtHUST/siyuan-typst-math';
const VERSION = '0.2.0';
const SCRIPT = fileURLToPath(new URL('../../scripts/publication/npm-stage.mjs', import.meta.url));
const CHECK_RELEASE_SCRIPT = fileURLToPath(new URL('../../scripts/check-release.mjs', import.meta.url));
const REPOSITORY_ROOT = fileURLToPath(new URL('../../', import.meta.url));
// The two locked assets every fixture ships; packed fixtures turn both into
// gzip transports with their own manifest instead of writing raw files.
const ASSET_PATHS = ['wasm/typst_ts_web_compiler_bg.wasm', 'fonts/InriaSerif-Regular.ttf'];
const PRINT_PDF_LEGAL_PATHS = ['licenses/siyuan-print-pdf/LICENSE', 'licenses/siyuan-print-pdf/SOURCE.json'];

const sha256 = (bytes) => createHash('sha256').update(bytes).digest('hex');

function writeFile(root, relativePath, content) {
  const absolutePath = join(root, ...relativePath.split('/'));
  mkdirSync(dirname(absolutePath), { recursive: true });
  writeFileSync(absolutePath, content);
}

function makeSourceManifest(overrides = {}) {
  return {
    name: PACKAGE,
    version: VERSION,
    description: 'Typst math rendering for SiYuan.',
    repository: REPOSITORY_URL,
    license: 'GPL-3.0-only',
    scripts: { build: 'vite build' },
    devDependencies: { vite: '^5.0.0' },
    ...overrides,
  };
}

function makePlugin(overrides = {}) {
  return {
    name: PACKAGE,
    author: 'LeonhardtHUST',
    url: REPOSITORY_URL,
    version: VERSION,
    icon: 'icon.png',
    preview: 'preview.png',
    readme: { default: 'README.md', 'en-GB': 'README.en.md', en: 'README.en.md' },
    ...overrides,
  };
}

function fixtureFiles(plugin) {
  const files = new Map();
  for (const relativePath of [
    ...REQUIRED_ROOT_FILES,
    ...RUNTIME_ROOT_ASSETS,
    ...RUNTIME_ENTRY_FILES,
    ...RUNTIME_VENDOR_FILES,
    ...REQUIRED_STYLESHEETS,
    ...LEGAL_TEXT_PATHS,
    ...LICENSE_METADATA_PATHS,
    plugin.icon,
    plugin.preview,
    ...Object.values(plugin.readme),
    ...ASSET_PATHS,
    'asset/typst_showcase.png',
    'i18n/en_US.yaml',
    'CHANGELOG.md',
  ]) {
    files.set(relativePath, `content of ${relativePath}\n`);
  }
  // check-release.mjs accepts an empty index.css; staging must preserve it.
  files.set('index.css', '');
  for (const metadataPath of LICENSE_METADATA_PATHS) files.set(metadataPath, '{"source":"fixture"}\n');
  files.set('plugin.json', `${JSON.stringify(plugin, null, 2)}\n`);
  return files;
}

// The real verifier binds the staged tree to the asset lock, so every fixture
// carries the lock that describes its own bytes instead of the repository lock.
function assetLockFor(files) {
  return {
    schemaVersion: 1,
    sourceObservation: 'local-snapshot',
    assets: ASSET_PATHS.map((path) => {
      const content = files.get(path);
      const bytes = Buffer.isBuffer(content) ? content : Buffer.from(content);
      return { path, size: bytes.length, sha256: sha256(bytes) };
    }),
  };
}

function makeFixture({ sourceManifest = makeSourceManifest(), plugin = makePlugin(), omit = [] } = {}) {
  const root = mkdtempSync(join(tmpdir(), 'npm-stage-fixture-'));
  const dist = join(root, 'dist');
  writeFile(root, 'package.json', `${JSON.stringify(sourceManifest, null, 2)}\n`);
  const files = fixtureFiles(plugin);
  for (const [relativePath, content] of files) {
    if (omit.includes(relativePath)) continue;
    writeFile(dist, relativePath, content);
  }
  return { root, dist, outDir: join(root, 'npm-stage'), sourceManifest, files, manifest: assetLockFor(files) };
}

function packedAssetBundle() {
  const files = new Map();
  const entries = [];
  for (const path of ASSET_PATHS) {
    // Compressible content on purpose: gzip must be smaller than the raw asset,
    // which the storage schema enforces for every transport.
    const raw = Buffer.from(`packed content of ${path}\n`.repeat(64));
    const transport = gzipSync(raw, { level: 9 });
    const transportSha = sha256(transport);
    const transportPath = transportPathFor(path, transportSha);
    entries.push({
      path,
      rawSize: raw.length,
      rawSha256: sha256(raw),
      transport: { path: transportPath, codec: 'gzip', size: transport.length, sha256: transportSha },
    });
    files.set(transportPath, transport);
  }
  return { storage: { schema: 1, assets: entries }, files };
}

function makePackedFixture({ omit = [] } = {}) {
  const root = mkdtempSync(join(tmpdir(), 'npm-stage-packed-fixture-'));
  const dist = join(root, 'dist');
  const sourceManifest = makeSourceManifest();
  const plugin = makePlugin();
  writeFile(root, 'package.json', `${JSON.stringify(sourceManifest, null, 2)}\n`);
  const files = fixtureFiles(plugin);
  for (const path of ASSET_PATHS) files.delete(path);
  const packed = packedAssetBundle();
  files.set(ASSET_STORAGE_FILE, `${JSON.stringify(packed.storage, null, 2)}\n`);
  for (const [relativePath, content] of packed.files) files.set(relativePath, content);
  for (const [relativePath, content] of files) {
    if (omit.includes(relativePath)) continue;
    writeFile(dist, relativePath, content);
  }
  const manifest = {
    schemaVersion: 1,
    sourceObservation: 'local-snapshot',
    assets: packed.storage.assets.map((entry) => ({ path: entry.path, size: entry.rawSize, sha256: entry.rawSha256 })),
  };
  return { root, dist, outDir: join(root, 'npm-stage'), sourceManifest, files, manifest, storage: packed.storage };
}

// The CLI resolves the asset lock itself, so its fixture must ship the real
// locked bytes. This is the only test that copies the full public asset tree.
function makeCliFixture() {
  const fixture = makeFixture();
  const lock = JSON.parse(readFileSync(join(REPOSITORY_ROOT, 'scripts', 'assets-lock.json'), 'utf8'));
  for (const asset of lock.assets) {
    const bytes = readFileSync(join(REPOSITORY_ROOT, 'public', ...asset.path.split('/')));
    writeFileSync(join(fixture.dist, ...asset.path.split('/')), bytes);
  }
  fixture.manifest = lock;
  return fixture;
}

const stageOptions = (fixture) => ({
  distDir: fixture.dist,
  outDir: fixture.outDir,
  packageManifest: fixture.sourceManifest,
  manifest: fixture.manifest,
});

async function stageFixture(fixture, outName = 'npm-stage') {
  const outDir = join(fixture.root, outName);
  const result = await stageNpmPackage({
    distDir: fixture.dist,
    outDir,
    packageManifest: fixture.sourceManifest,
    manifest: fixture.manifest,
  });
  return { result, outDir };
}

function cleanup(fixture) {
  rmSync(fixture.root, { recursive: true, force: true });
}

test('stages only the whitelisted build files and writes an npm allowlist', async () => {
  const fixture = makeFixture();
  try {
    // Unrelated build output must never reach the package.
    writeFile(fixture.dist, 'debug-map.txt', 'internal\n');
    writeFile(fixture.dist, 'src/index.ts', 'internal\n');
    writeFile(fixture.dist, '.env', 'SECRET=1\n');
    writeFile(fixture.dist, 'licenses/extra-notice.txt', 'allowed licenses payload\n');

    const { result, outDir } = await stageFixture(fixture);
    const manifest = JSON.parse(readFileSync(join(outDir, 'package.json'), 'utf8'));

    assert.equal(result.files.includes('debug-map.txt'), false);
    assert.equal(result.files.includes('src/index.ts'), false);
    assert.equal(result.files.includes('.env'), false);
    assert.equal(result.files.includes('licenses/extra-notice.txt'), true);
    // Both JSON files are fetched at runtime from the plugin asset base.
    for (const runtimeAsset of RUNTIME_ROOT_ASSETS) assert.equal(result.files.includes(runtimeAsset), true, runtimeAsset);
    assert.deepEqual(result.files, [...result.files].sort());
    assert.deepEqual(manifest.files, result.files);
    for (const path of PRINT_PDF_LEGAL_PATHS) {
      assert.ok(manifest.files.includes(path), path);
      assert.deepEqual(readFileSync(join(outDir, path)), readFileSync(join(fixture.dist, path)), path);
    }
    assert.equal(manifest.files.includes('package.json'), false);
    for (const relativePath of result.files) {
      assert.equal(readFileSync(join(outDir, ...relativePath.split('/'))).length >= 0, true, relativePath);
    }
    // Empty index.css is part of the release, so it must survive the copy.
    assert.equal(readFileSync(join(outDir, 'index.css')).length, 0);
    assert.equal(readFileSync(join(outDir, 'index.js'), 'utf8'), fixture.files.get('index.js'));
    assert.equal(manifest.name, PACKAGE);
    assert.equal(manifest.version, VERSION);
    assert.equal(manifest.repository, REPOSITORY_URL);
    assert.equal(manifest.license, 'GPL-3.0-only');
    assert.equal(manifest.description, 'Typst math rendering for SiYuan.');
    assert.equal('scripts' in manifest, false);
    assert.equal('devDependencies' in manifest, false);
    assert.equal('dependencies' in manifest, false);
    assert.equal(manifest.repository, 'https://github.com/LeonhardtHUST/siyuan-typst-math');
    const report = await verifyNpmStage(outDir, { manifest: fixture.manifest });
    assert.equal(report.assetStorage, 'raw');
  } finally {
    cleanup(fixture);
  }
});

test('the staged file list covers runtime, legal, WASM and font assets', async () => {
  const fixture = makeFixture();
  try {
    const { result } = await stageFixture(fixture);
    for (const relativePath of [
      'index.js',
      'typst-worker.mjs',
      'plugin.json',
      'index.css',
      'README.md',
      'README.en.md',
      'CREDITS.md',
      'LICENSE',
      'MARKETPLACE.md',
      'RELEASE_NOTES.md',
      'wasm/typst_ts_web_compiler_bg.wasm',
      'fonts/InriaSerif-Regular.ttf',
      'licenses/wasm-third-party/THIRD-PARTY-LICENSES.txt',
      'licenses/SOURCES.json',
      ...LEGAL_TEXT_PATHS,
      ...LICENSE_METADATA_PATHS,
    ]) {
      assert.equal(result.files.includes(relativePath), true, relativePath);
    }
    for (const relativeDir of OPTIONAL_ASSET_DIRECTORIES) {
      assert.equal(result.files.some((relativePath) => relativePath.startsWith(`${relativeDir}/`)), true, relativeDir);
    }
  } finally {
    cleanup(fixture);
  }
});

test('identity drift between package.json, plugin.json and the target is rejected', async () => {
  const cases = [
    ['plugin version', { plugin: makePlugin({ version: '0.2.1' }) }, /must match package\.json version/],
    ['plugin name', { plugin: makePlugin({ name: 'other-plugin' }) }, /dist\/plugin\.json name must be/],
    ['plugin url', { plugin: makePlugin({ url: 'https://github.com/Evil/fork' }) }, /dist\/plugin\.json url must be/],
    ['package name', { sourceManifest: makeSourceManifest({ name: 'other-plugin' }) }, /packageManifest\.name must be/],
    ['package repository', { sourceManifest: makeSourceManifest({ repository: 'https://example.test/repo' }) }, /repository must be/],
    ['package version', { sourceManifest: makeSourceManifest({ version: 'v0.2.0' }) }, /semantic version/],
    ['package license', { sourceManifest: makeSourceManifest({ license: '' }) }, /license must be a non-empty/],
    ['icon nested', { plugin: makePlugin({ icon: 'assets/icon.png' }) }, /plain file name/],
    ['readme missing', { plugin: makePlugin({ readme: {} }) }, /readme must be a non-empty/],
  ];
  for (const [label, options, pattern] of cases) {
    const fixture = makeFixture(options);
    try {
      await assert.rejects(() => stageNpmPackage(stageOptions(fixture)), pattern, label);
      assert.equal(readdirSync(fixture.root).includes('npm-stage'), false, label);
    } finally {
      cleanup(fixture);
    }
  }
});

test('missing required build files fail the stage instead of shipping a partial package', async () => {
  for (const omitted of [
    'index.js', 'LICENSE', 'plugin.json', 'wasm/typst_ts_web_compiler_bg.wasm', 'fonts/InriaSerif-Regular.ttf',
    ...PRINT_PDF_LEGAL_PATHS,
  ]) {
    const fixture = makeFixture({ omit: [omitted] });
    try {
      await assert.rejects(() => stageNpmPackage(stageOptions(fixture)), /missing|empty/, omitted);
    } finally {
      cleanup(fixture);
    }
  }
});

test('forbidden files inside copied directories fail the stage', async () => {
  const cases = [
    ['licenses/.workbuddy/state.json', /not allowed/],
    ['licenses/tmp/cache.bin', /not allowed/],
    ['licenses/node_modules/evil/index.js', /not allowed/],
    ['licenses/.env', /not allowed/],
    ['licenses/private.pem', /not allowed/],
    ['licenses/auth/token.txt', /not allowed/],
  ];
  for (const [relativePath, pattern] of cases) {
    const fixture = makeFixture();
    try {
      writeFile(fixture.dist, relativePath, 'secret\n');
      await assert.rejects(() => stageNpmPackage(stageOptions(fixture)), pattern, relativePath);
    } finally {
      cleanup(fixture);
    }
  }
});

test('symbolic links inside dist are rejected', async (t) => {
  const fixture = makeFixture();
  try {
    try {
      symlinkSync(join(fixture.dist, 'index.js'), join(fixture.dist, 'licenses', 'linked.js'));
    } catch (error) {
      if (['EPERM', 'EACCES', 'UNKNOWN'].includes(error.code)) {
        t.skip('creating symbolic links is not permitted here');
        return;
      }
      throw error;
    }
    await assert.rejects(() => stageNpmPackage(stageOptions(fixture)), /symbolic link/);
  } finally {
    cleanup(fixture);
  }
});

test('the stage refuses a non-empty output directory', async () => {
  const fixture = makeFixture();
  try {
    mkdirSync(fixture.outDir, { recursive: true });
    writeFile(fixture.outDir, 'stale.txt', 'stale\n');
    await assert.rejects(() => stageNpmPackage(stageOptions(fixture)), /not empty/);
  } finally {
    cleanup(fixture);
  }
});

test('verifyNpmStage rejects forbidden files added after staging', async () => {
  const fixture = makeFixture();
  try {
    const { outDir } = await stageFixture(fixture);
    const forbidden = [
      '.workbuddy/state.json',
      'tmp/cache.bin',
      'node_modules/evil/index.js',
      '.env',
      'secrets/private.pem',
      'auth/token.txt',
    ];
    for (const relativePath of forbidden) {
      writeFile(outDir, relativePath, 'secret\n');
      await assert.rejects(() => verifyNpmStage(outDir, { manifest: fixture.manifest }), /not allowed/, relativePath);
      rmSync(join(outDir, relativePath.split('/')[0]), { recursive: true, force: true });
    }
    await verifyNpmStage(outDir, { manifest: fixture.manifest });
  } finally {
    cleanup(fixture);
  }
});

test('verifyNpmStage rejects an empty stage and a missing generated package.json', async () => {
  const root = mkdtempSync(join(tmpdir(), 'npm-stage-verify-'));
  try {
    const empty = join(root, 'empty');
    mkdirSync(empty);
    await assert.rejects(() => verifyNpmStage(empty), /contains no files/);

    const partial = join(root, 'partial');
    writeFile(partial, 'index.js', 'x\n');
    await assert.rejects(() => verifyNpmStage(partial), /missing its generated package\.json/);

    await assert.rejects(() => verifyNpmStage(join(root, 'absent')), /does not exist/);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('verifyNpmStage rejects files-list drift and shell hooks in package.json', async () => {
  const fixture = makeFixture();
  try {
    const { outDir } = await stageFixture(fixture);
    const manifestPath = join(outDir, 'package.json');
    const original = JSON.parse(readFileSync(manifestPath, 'utf8'));

    writeFileSync(manifestPath, `${JSON.stringify({ ...original, files: [] })}\n`);
    await assert.rejects(() => verifyNpmStage(outDir, { manifest: fixture.manifest }), /non-empty array/);

    writeFileSync(manifestPath, `${JSON.stringify({ ...original, files: original.files.slice(1) })}\n`);
    await assert.rejects(() => verifyNpmStage(outDir, { manifest: fixture.manifest }), /does not match the staged files/);

    writeFileSync(
      manifestPath,
      `${JSON.stringify({ ...original, files: [...original.files, 'unlisted.js'] })}\n`,
    );
    await assert.rejects(() => verifyNpmStage(outDir, { manifest: fixture.manifest }), /does not match the staged files/);

    writeFileSync(
      manifestPath,
      `${JSON.stringify({ ...original, files: [...original.files, original.files[0]] })}\n`,
    );
    await assert.rejects(() => verifyNpmStage(outDir, { manifest: fixture.manifest }), /duplicate/);

    writeFileSync(manifestPath, `${JSON.stringify({ ...original, scripts: { postinstall: 'node evil.js' } })}\n`);
    await assert.rejects(() => verifyNpmStage(outDir, { manifest: fixture.manifest }), /scripts or devDependencies/);

    writeFileSync(manifestPath, `${JSON.stringify({ ...original, devDependencies: { evil: '1.0.0' } })}\n`);
    await assert.rejects(() => verifyNpmStage(outDir, { manifest: fixture.manifest }), /scripts or devDependencies/);
  } finally {
    cleanup(fixture);
  }
});

test('verifyNpmStage requires the runtime, legal, WASM and font assets', async () => {
  const fixture = makeFixture();
  try {
    const { outDir } = await stageFixture(fixture);
    const required = [
      'typst-worker.mjs',
      'wasm/typst_ts_web_compiler_bg.wasm',
      'fonts/InriaSerif-Regular.ttf',
      'licenses/wasm-third-party/THIRD-PARTY-LICENSES.txt',
      ...PRINT_PDF_LEGAL_PATHS,
    ];
    for (const relativePath of required) {
      const absolutePath = join(outDir, ...relativePath.split('/'));
      const backup = readFileSync(absolutePath);
      rmSync(absolutePath);
      const manifestPath = join(outDir, 'package.json');
      const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'));
      const edited = {
        ...manifest,
        files: manifest.files.filter((entry) => entry !== relativePath),
      };
      writeFileSync(manifestPath, `${JSON.stringify(edited)}\n`);
      try {
        await assert.rejects(
          () => verifyNpmStage(outDir, { manifest: fixture.manifest }),
          /missing a required file|WASM|fonts|asset content verification/,
          relativePath,
        );
      } finally {
        writeFileSync(absolutePath, backup);
        writeFileSync(manifestPath, `${JSON.stringify(manifest)}\n`);
      }
    }
    await verifyNpmStage(outDir, { manifest: fixture.manifest });
  } finally {
    cleanup(fixture);
  }
});

test('a packed dist stages the transport tree instead of raw font and WASM files', async () => {
  const fixture = makePackedFixture();
  try {
    const { result, outDir } = await stageFixture(fixture);
    const manifest = JSON.parse(readFileSync(join(outDir, 'package.json'), 'utf8'));
    assert.equal(result.files.includes(ASSET_STORAGE_FILE), true);
    assert.equal(result.files.some((relativePath) => relativePath.startsWith(`${PACKED_ASSET_DIRECTORY}/`)), true);
    assert.equal(result.files.some((relativePath) => relativePath.startsWith('fonts/')), false);
    assert.equal(result.files.some((relativePath) => relativePath.startsWith('wasm/')), false);
    assert.deepEqual(manifest.files, result.files);
    // The staged bytes are exactly the dist bytes, manifest included.
    assert.deepEqual(
      readFileSync(join(outDir, ASSET_STORAGE_FILE)),
      readFileSync(join(fixture.dist, ASSET_STORAGE_FILE)),
    );
    const report = await verifyNpmStage(outDir, { manifest: fixture.manifest });
    assert.equal(report.assetStorage, 'packed');
    assert.equal(report.files.length, result.files.length);
    // The default repository lock must reject this fixture: the manifest is bound
    // to the exact lock it declares, not to "any well-formed manifest".
    await assert.rejects(() => verifyNpmStage(outDir), /asset content verification failed/);
  } finally {
    cleanup(fixture);
  }
});

test('a packed dist without asset-storage.json is rejected instead of guessed at', async () => {
  const fixture = makePackedFixture({ omit: [ASSET_STORAGE_FILE] });
  try {
    await assert.rejects(() => stageNpmPackage(stageOptions(fixture)), /asset layout is inconsistent/);
  } finally {
    cleanup(fixture);
  }
});

test('a packed dist with a corrupt transport fails content verification', async () => {
  const fixture = makePackedFixture();
  try {
    const transportPath = [...fixture.files.keys()].find((relativePath) => relativePath.startsWith(`${PACKED_ASSET_DIRECTORY}/`));
    assert.ok(transportPath, 'the packed fixture must carry at least one transport');
    const absolutePath = join(fixture.dist, ...transportPath.split('/'));
    const bytes = readFileSync(absolutePath);
    const corrupted = Buffer.from(bytes);
    corrupted[0] ^= 0xff;
    writeFileSync(absolutePath, corrupted);
    await assert.rejects(
      () => stageNpmPackage(stageOptions(fixture)),
      /asset content verification failed/,
    );
  } finally {
    cleanup(fixture);
  }
});

test('a packed dist that still ships raw asset copies is rejected', async () => {
  const fixture = makePackedFixture();
  try {
    writeFile(fixture.dist, 'fonts/InriaSerif-Regular.ttf', 'stale raw copy\n');
    await assert.rejects(
      () => stageNpmPackage(stageOptions(fixture)),
      /packed dist still ships a raw asset directory: fonts\//,
    );
  } finally {
    cleanup(fixture);
  }
});

test('verifyNpmStage rejects a packed stage that also carries a raw duplicate', async () => {
  const fixture = makePackedFixture();
  try {
    const { outDir } = await stageFixture(fixture);
    const rawPath = 'fonts/InriaSerif-Regular.ttf';
    const entry = fixture.storage.assets.find((candidate) => candidate.path === rawPath);
    assert.ok(entry, 'the packed fixture must declare the font transport');
    // The duplicate must be the exact locked raw bytes, otherwise the verifier
    // only sees a mismatching stray file instead of the packed/raw collision.
    const raw = gunzipSync(readFileSync(join(outDir, ...entry.transport.path.split('/'))));
    writeFile(outDir, rawPath, raw);
    const manifestPath = join(outDir, 'package.json');
    const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'));
    writeFileSync(manifestPath, `${JSON.stringify({ ...manifest, files: [...manifest.files, rawPath].sort() })}\n`);
    await assert.rejects(
      () => verifyNpmStage(outDir, { manifest: fixture.manifest }),
      /asset content verification failed.*duplicate-storage/,
    );
  } finally {
    cleanup(fixture);
  }
});

test('verifyNpmStage rejects a packed stage whose manifest disappeared', async () => {
  const fixture = makePackedFixture();
  try {
    const { outDir } = await stageFixture(fixture);
    const manifestPath = join(outDir, 'package.json');
    const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'));
    rmSync(join(outDir, ASSET_STORAGE_FILE));
    writeFileSync(
      manifestPath,
      `${JSON.stringify({ ...manifest, files: manifest.files.filter((entry) => entry !== ASSET_STORAGE_FILE) })}\n`,
    );
    await assert.rejects(
      () => verifyNpmStage(outDir, { manifest: fixture.manifest }),
      /packed-assets\/ but no asset-storage\.json/,
    );
  } finally {
    cleanup(fixture);
  }
});

test('the whitelist mirrors scripts/check-release.mjs', () => {
  const source = readFileSync(CHECK_RELEASE_SCRIPT, 'utf8');
  const extractArray = (name) => {
    const match = new RegExp(`const ${name} = \\[([\\s\\S]*?)\\];`).exec(source);
    assert.ok(match, `check-release.mjs declares ${name}`);
    return [...match[1].matchAll(/"([^"]+)"/g)].map((entry) => entry[1]);
  };
  assert.deepEqual(REQUIRED_ROOT_FILES, extractArray('REQUIRED_ROOT_FILES'));
  assert.deepEqual(LEGAL_TEXT_PATHS, extractArray('LEGAL_TEXT_PATHS'));
  assert.deepEqual(LICENSE_METADATA_PATHS, extractArray('LICENSE_METADATA_PATHS'));
  // licenses/ is always required; the runtime assets are one of two layouts, so
  // they cannot be forced here without breaking packed releases.
  assert.deepEqual(REQUIRED_ASSET_DIRECTORIES, ['licenses']);
  assert.deepEqual(RAW_ASSET_DIRECTORIES, ['fonts', 'wasm']);
  assert.deepEqual(PACKED_ASSET_DIRECTORIES, [PACKED_ASSET_DIRECTORY]);
});

test('the script imports only node builtins and reviewed modules', () => {
  const source = readFileSync(SCRIPT, 'utf8');
  const modules = [...source.matchAll(/from '([^']+)';/g)].map((match) => match[1]);
  assert.ok(modules.length >= 4);
  const allowed = new Set([
    './release-plan.mjs',
    '../verify-assets.mjs',
    '../../src/typst/asset-storage.ts',
  ]);
  for (const moduleName of modules) {
    assert.ok(
      moduleName.startsWith('node:') || allowed.has(moduleName),
      `${moduleName} is not an allowed import`,
    );
  }
  for (const forbidden of ['fetch(', 'child_process', 'node:http', 'node:https', 'npm publish', 'gh ']) {
    assert.equal(source.includes(forbidden), false, forbidden);
  }
});

test('CLI --help prints usage and rejects missing arguments with exit code 2', () => {
  const help = spawnSync(process.execPath, [SCRIPT, '--help'], { encoding: 'utf8' });
  assert.equal(help.status, 0);
  assert.match(help.stdout, /--dist <dir> --out <dir>/);
  assert.match(help.stdout, /never builds/);
  assert.match(help.stdout, /publishes, or touches the network/);

  for (const args of [[], ['--dist', 'dist'], ['--out', 'out'], ['--dist', 'dist', '--verify', 'x'], ['--unknown']]) {
    const result = spawnSync(process.execPath, [SCRIPT, ...args], { encoding: 'utf8' });
    assert.equal(result.status, 2, args.join(' '));
    assert.match(result.stderr, /error:/);
  }
});

test('CLI stages from --dist and verifies the result', () => {
  const fixture = makeCliFixture();
  try {
    const outDir = join(fixture.root, 'cli-stage');
    const staged = spawnSync(
      process.execPath,
      [SCRIPT, '--dist', fixture.dist, '--out', outDir],
      { encoding: 'utf8' },
    );
    assert.equal(staged.status, 0, staged.stderr);
    assert.match(staged.stdout, /staged \d+ files into/);
    assert.equal(JSON.parse(readFileSync(join(outDir, 'package.json'), 'utf8')).name, PACKAGE);

    const verified = spawnSync(process.execPath, [SCRIPT, '--verify', outDir], { encoding: 'utf8' });
    assert.equal(verified.status, 0, verified.stderr);
    assert.match(verified.stdout, /npm stage verified: \d+ files, \d+ bytes/);

    const failed = spawnSync(
      process.execPath,
      [SCRIPT, '--dist', join(fixture.root, 'absent'), '--out', join(fixture.root, 'never')],
      { encoding: 'utf8' },
    );
    assert.equal(failed.status, 1);
    assert.match(failed.stderr, /error: distDir does not exist/);
  } finally {
    cleanup(fixture);
  }
});

test('the stage digest changes when staged bytes change', async () => {
  // A structural verify cannot see this: the file list and manifest are unchanged.
  const fixture = makeFixture();
  try {
    const first = (await stageFixture(fixture)).result;
    const digestBefore = (await verifyNpmStage(first.outDir, { manifest: fixture.manifest })).stageDigest;
    assert.match(digestBefore, /^[0-9a-f]{64}$/);
    // Same inputs staged again in the same fixture must give the same digest.
    const again = (await stageFixture(fixture, 'npm-stage-again')).result;
    assert.equal((await verifyNpmStage(again.outDir, { manifest: fixture.manifest })).stageDigest, digestBefore);
    // Changing one byte changes the digest.
    const indexPath = join(first.outDir, 'index.js');
    writeFileSync(indexPath, `${readFileSync(indexPath, 'utf8')}\n// tampered\n`);
    assert.notEqual((await verifyNpmStage(first.outDir, { manifest: fixture.manifest })).stageDigest, digestBefore);
  } finally {
    cleanup(fixture);
  }
});

test('staging canonicalizes non-executable permissions but verification still detects a mode-only change',
  {skip:process.platform==='win32' && 'POSIX file modes are not represented on Windows'}, async () => {
    const fixture=makeFixture();
    try {
      const file='licenses/siyuan-print-pdf/SOURCE.json';
      const source=join(fixture.dist,file);
      chmodSync(source,0o600);
      const local=(await stageFixture(fixture,'private-source-stage')).result;
      const digest=async stage=>(await verifyNpmStage(stage.outDir,{manifest:fixture.manifest})).stageDigest;
      const original=await digest(local);
      chmodSync(source,0o644);
      const clean=(await stageFixture(fixture,'clean-source-stage')).result;
      assert.equal(await digest(clean),original,'private and clean-checkout source modes yield the same stage');
      chmodSync(join(clean.outDir,file),0o600);
      assert.notEqual(await digest(clean),original,'a mode-only change after staging is still detected');
      chmodSync(source,0o700);
      const executable=(await stageFixture(fixture,'executable-source-stage')).result;
      assert.notEqual(await digest(executable),original,'maintain the source executable bit in canonical form');
    } finally {
      cleanup(fixture);
    }
  });

test('the stage digest covers the generated package.json', async () => {
  // A reviewer found the digest skipped package.json — which is published. Injecting a
  // dependency left both the structural verify and the digest untouched.
  const fixture = makeFixture();
  try {
    const staged = (await stageFixture(fixture)).result;
    const before = (await verifyNpmStage(staged.outDir, { manifest: fixture.manifest })).stageDigest;
    const manifestPath = join(staged.outDir, 'package.json');
    const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'));
    manifest.dependencies = { 'evil-package': '1.0.0' };
    writeFileSync(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`);
    assert.notEqual(
      (await verifyNpmStage(staged.outDir, { manifest: fixture.manifest })).stageDigest,
      before,
      'a changed manifest must change the digest',
    );
  } finally {
    cleanup(fixture);
  }
});
