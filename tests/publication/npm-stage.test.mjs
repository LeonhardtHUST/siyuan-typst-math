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

function makeFixture(t, { packed = false } = {}) {
  const root = mkdtempSync(join(tmpdir(), 'npm-stage-fixture-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const dist = join(root, 'dist');
  const outDir = join(root, 'npm-stage');
  const sourceManifest = makeSourceManifest();
  writeFile(root, 'package.json', JSON.stringify(sourceManifest));
  const files = fixtureFiles(makePlugin());
  const bundle = packed && packedAssetBundle();
  if (bundle) {
    for (const path of ASSET_PATHS) files.delete(path);
    files.set(ASSET_STORAGE_FILE, JSON.stringify(bundle.storage));
    for (const [path, bytes] of bundle.files) files.set(path, bytes);
  }
  for (const [path, bytes] of files) writeFile(dist, path, bytes);
  const manifest = bundle ? {
    schemaVersion: 1,
    sourceObservation: 'local-snapshot',
    assets: bundle.storage.assets.map(entry => ({ path: entry.path, size: entry.rawSize, sha256: entry.rawSha256 })),
  } : assetLockFor(files);
  const stage = (name = 'npm-stage', packageManifest = sourceManifest) =>
    stageNpmPackage({ distDir: dist, outDir: join(root, name), packageManifest, manifest });
  const verify = (dir = outDir) => verifyNpmStage(dir, { manifest });
  return { root, dist, outDir, files, storage: bundle?.storage, stage, verify };
}

// The CLI resolves the asset lock itself, so its fixture must ship the real
// locked bytes. This is the only test that copies the full public asset tree.
function makeCliFixture(t) {
  const fixture = makeFixture(t);
  const lock = JSON.parse(readFileSync(join(REPOSITORY_ROOT, 'scripts', 'assets-lock.json'), 'utf8'));
  for (const asset of lock.assets) {
    const bytes = readFileSync(join(REPOSITORY_ROOT, 'public', ...asset.path.split('/')));
    writeFileSync(join(fixture.dist, ...asset.path.split('/')), bytes);
  }
  return fixture;
}

test('stage only the allowlist and bind both the generated manifest and payload to the digest', async t => {
  const { dist, outDir, stage, verify } = makeFixture(t);
  for (const path of ['debug-map.txt', 'src/index.ts', '.env']) writeFile(dist, path, 'unlisted');
  writeFile(dist, 'licenses/extra-notice.txt', 'allowed');

  const { files } = await stage();
  const manifest = JSON.parse(readFileSync(join(outDir, 'package.json'), 'utf8'));
  assert.deepEqual(files, [...files].sort());
  assert.deepEqual(manifest.files, files);
  for (const path of ['debug-map.txt', 'src/index.ts', '.env', 'package.json']) assert.ok(!files.includes(path), path);
  for (const path of [
    'licenses/extra-notice.txt', 'index.js', 'typst-worker.mjs', 'plugin.json', 'index.css',
    'README.md', 'README.en.md', 'CREDITS.md', 'LICENSE', 'MARKETPLACE.md', 'RELEASE_NOTES.md',
    'licenses/wasm-third-party/THIRD-PARTY-LICENSES.txt', 'licenses/SOURCES.json',
    ...ASSET_PATHS, ...RUNTIME_ROOT_ASSETS, ...PRINT_PDF_LEGAL_PATHS, ...LEGAL_TEXT_PATHS, ...LICENSE_METADATA_PATHS,
  ]) assert.ok(files.includes(path), path);
  for (const dir of OPTIONAL_ASSET_DIRECTORIES) assert.ok(files.some(path => path.startsWith(dir + '/')), dir);
  for (const path of files) assert.deepEqual(readFileSync(join(outDir, path)), readFileSync(join(dist, path)), path);
  assert.equal(readFileSync(join(outDir, 'index.css')).length, 0);
  assert.equal(manifest.name, PACKAGE);
  assert.equal(manifest.version, VERSION);
  assert.equal(manifest.repository, REPOSITORY_URL);
  assert.equal(manifest.license, 'GPL-3.0-only');
  assert.equal(manifest.description, 'Typst math rendering for SiYuan.');
  for (const key of ['scripts', 'devDependencies', 'dependencies']) assert.ok(!(key in manifest), key);

  const { assetStorage, stageDigest } = await verify();
  assert.equal(assetStorage, 'raw');
  assert.match(stageDigest, /^[0-9a-f]{64}$/);
  await assert.rejects(stage(), /not empty/);
  const again = await stage('again');
  assert.equal((await verify(again.outDir)).stageDigest, stageDigest);
  // Independent copies isolate a payload edit from a manifest-only change.
  writeFile(outDir, 'index.js', readFileSync(join(outDir, 'index.js'), 'utf8') + '\n');
  assert.notEqual((await verify()).stageDigest, stageDigest, 'payload');
  writeFile(again.outDir, 'package.json', JSON.stringify({ ...manifest, dependencies: { extra: '1.0.0' } }, null, 2) + '\n');
  assert.notEqual((await verify(again.outDir)).stageDigest, stageDigest, 'manifest');
});

test('identity drift between package.json, plugin.json and the target is rejected', async t => {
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
  const { root, dist, files, stage } = makeFixture(t);
  for (const [label, { plugin, sourceManifest }, pattern] of cases) {
    writeFile(dist, 'plugin.json', plugin ? JSON.stringify(plugin) : files.get('plugin.json'));
    await assert.rejects(stage('npm-stage', sourceManifest), pattern, label);
    assert.equal(readdirSync(root).includes('npm-stage'), false, label);
  }
});

test('dist and generated stage enforce required files even if the npm file list is edited to match', async t => {
  const { dist, files, outDir, stage, verify } = makeFixture(t);
  for (const path of ['index.js', 'LICENSE', 'plugin.json', ...ASSET_PATHS, ...PRINT_PDF_LEGAL_PATHS]) {
    rmSync(join(dist, path));
    await assert.rejects(stage('missing-' + path.replaceAll('/', '-')), /missing|empty/, path);
    writeFile(dist, path, files.get(path));
  }
  const { packageManifest } = await stage();
  for (const path of ['typst-worker.mjs', ...ASSET_PATHS, 'licenses/wasm-third-party/THIRD-PARTY-LICENSES.txt', ...PRINT_PDF_LEGAL_PATHS]) {
    rmSync(join(outDir, path));
    writeFile(outDir, 'package.json', JSON.stringify({
      ...packageManifest, files: packageManifest.files.filter(file => file !== path),
    }));
    await assert.rejects(verify(), /missing a required file|WASM|fonts|asset content verification/, path);
    writeFile(outDir, path, files.get(path));
  }
  writeFile(outDir, 'package.json', JSON.stringify(packageManifest));
  await verify();
});

test('forbidden files are rejected at both entry points and a clean stage recovers', async t => {
  const { dist, outDir, stage, verify } = makeFixture(t);
  const forbidden = ['.workbuddy/state.json', 'tmp/cache.bin', 'node_modules/evil/index.js', '.env', 'private.pem', 'auth/token.txt'];
  const licenses = join(dist, 'licenses');
  for (const path of forbidden) {
    writeFile(licenses, path, 'unlisted');
    await assert.rejects(stage(), /not allowed/, path);
    rmSync(join(licenses, path.split('/')[0]), {recursive:true});
  }
  await stage();
  for (const path of [...forbidden, 'secrets/private.pem']) {
    writeFile(outDir, path, 'unlisted');
    await assert.rejects(verify(), /not allowed/, path);
    rmSync(join(outDir, path.split('/')[0]), {recursive:true});
  }
  await verify();
});

test('symbolic links inside dist are rejected', async t => {
  const { dist, stage } = makeFixture(t);
  try {
    symlinkSync(join(dist, 'index.js'), join(dist, 'licenses', 'linked.js'));
  } catch (error) {
    if (['EPERM', 'EACCES', 'UNKNOWN'].includes(error.code)) return t.skip('creating symbolic links is not permitted here');
    throw error;
  }
  await assert.rejects(stage(), /symbolic link/);
});

test('verification rejects partial stages, file-list drift and npm hooks', async t => {
  const { outDir, stage, verify } = makeFixture(t);
  await assert.rejects(verify(), /does not exist/);
  mkdirSync(outDir);
  await assert.rejects(verify(), /contains no files/);
  writeFile(outDir, 'index.js', 'x');
  await assert.rejects(verify(), /missing its generated package\.json/);
  rmSync(join(outDir, 'index.js'));
  const { packageManifest } = await stage();
  const { files } = packageManifest;
  for (const [label, change, error] of [
    ['empty', { files: [] }, /non-empty array/],
    ['missing', { files: files.slice(1) }, /does not match the staged files/],
    ['extra', { files: [...files, 'unlisted.js'] }, /does not match the staged files/],
    ['duplicate', { files: [...files, files[0]] }, /duplicate/],
    ['hook', { scripts: { postinstall: 'node evil.js' } }, /scripts or devDependencies/],
    ['development', { devDependencies: { evil: '1.0.0' } }, /scripts or devDependencies/],
  ]) {
    writeFile(outDir, 'package.json', JSON.stringify({ ...packageManifest, ...change }));
    await assert.rejects(verify(), error, label);
  }
});

test('packed assets must be intact, declared once and bound to the same lock before and after staging', async t => {
  const { dist, outDir, files, storage, stage, verify } = makeFixture(t, { packed:true });
  const font = storage.assets.find(entry => entry.path === ASSET_PATHS[1]);
  const transport = font.transport.path;
  const raw = gunzipSync(files.get(transport));
  rmSync(join(dist, ASSET_STORAGE_FILE));
  await assert.rejects(stage('missing'), /asset layout is inconsistent/);
  writeFile(dist, ASSET_STORAGE_FILE, files.get(ASSET_STORAGE_FILE));
  const corrupted = Buffer.from(files.get(transport));
  corrupted[0] ^= 0xff;
  writeFile(dist, transport, corrupted);
  await assert.rejects(stage('corrupt'), /asset content verification failed/);
  writeFile(dist, transport, files.get(transport));
  writeFile(dist, font.path, raw);
  await assert.rejects(stage('duplicate'), /packed dist still ships a raw asset directory: fonts\//);
  rmSync(join(dist, 'fonts'), { recursive:true });

  const result = await stage();
  assert.ok(result.files.includes(ASSET_STORAGE_FILE));
  assert.ok(result.files.includes(transport));
  assert.ok(transport.startsWith(PACKED_ASSET_DIRECTORY + '/'));
  assert.ok(!result.files.some(path => /^(fonts|wasm)\//.test(path)));
  const manifest = JSON.parse(readFileSync(join(outDir, 'package.json'), 'utf8'));
  assert.deepEqual(manifest.files, result.files);
  for (const path of result.files) assert.deepEqual(readFileSync(join(outDir, path)), readFileSync(join(dist, path)), path);
  const report = await verify();
  assert.equal(report.assetStorage, 'packed');
  assert.equal(report.files.length, result.files.length);
  await assert.rejects(verifyNpmStage(outDir), /asset content verification failed/);

  writeFile(outDir, font.path, raw);
  writeFile(outDir, 'package.json', JSON.stringify({ ...manifest, files:[...manifest.files, font.path].sort() }));
  await assert.rejects(verify(), /asset content verification failed.*duplicate-storage/);
  rmSync(join(outDir, 'fonts'), {recursive:true});
  rmSync(join(outDir, ASSET_STORAGE_FILE));
  writeFile(outDir, 'package.json', JSON.stringify({ ...manifest, files:manifest.files.filter(path => path !== ASSET_STORAGE_FILE) }));
  await assert.rejects(verify(), /packed-assets\/ but no asset-storage\.json/);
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

test('CLI stages from --dist and verifies the result', t => {
  const fixture = makeCliFixture(t);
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
});

test('staging normalizes source permissions but preserves executability and detects stage mode drift',
  {skip:process.platform === 'win32' && 'POSIX file modes are not represented on Windows'}, async t => {
    const { dist, stage, verify } = makeFixture(t);
    const file = PRINT_PDF_LEGAL_PATHS[1];
    const build = async mode => {
      chmodSync(join(dist, file), mode);
      const { outDir } = await stage('stage-' + mode);
      return { outDir, digest: (await verify(outDir)).stageDigest };
    };
    const original = await build(0o600);
    const clean = await build(0o644);
    assert.equal(clean.digest, original.digest);
    chmodSync(join(clean.outDir, file), 0o600);
    assert.notEqual((await verify(clean.outDir)).stageDigest, original.digest);
    assert.notEqual((await build(0o700)).digest, original.digest);
  });
