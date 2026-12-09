import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import {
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
  LEGAL_TEXT_PATHS,
  LICENSE_METADATA_PATHS,
  OPTIONAL_ASSET_DIRECTORIES,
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
    'wasm/typst_ts_web_compiler_bg.wasm',
    'fonts/InriaSerif-Regular.ttf',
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

function makeFixture({ sourceManifest = makeSourceManifest(), plugin = makePlugin(), omit = [] } = {}) {
  const root = mkdtempSync(join(tmpdir(), 'npm-stage-fixture-'));
  const dist = join(root, 'dist');
  writeFile(root, 'package.json', `${JSON.stringify(sourceManifest, null, 2)}\n`);
  const files = fixtureFiles(plugin);
  for (const [relativePath, content] of files) {
    if (omit.includes(relativePath)) continue;
    writeFile(dist, relativePath, content);
  }
  return { root, dist, outDir: join(root, 'npm-stage'), sourceManifest, files };
}

function stageFixture(fixture, outName = 'npm-stage') {
  const outDir = join(fixture.root, outName);
  const result = stageNpmPackage({
    distDir: fixture.dist,
    outDir,
    packageManifest: fixture.sourceManifest,
  });
  return { result, outDir };
}

function cleanup(fixture) {
  rmSync(fixture.root, { recursive: true, force: true });
}

test('stages only the whitelisted build files and writes an npm allowlist', () => {
  const fixture = makeFixture();
  try {
    // Unrelated build output must never reach the package.
    writeFile(fixture.dist, 'debug-map.txt', 'internal\n');
    writeFile(fixture.dist, 'src/index.ts', 'internal\n');
    writeFile(fixture.dist, '.env', 'SECRET=1\n');
    writeFile(fixture.dist, 'licenses/extra-notice.txt', 'allowed licenses payload\n');

    const { result, outDir } = stageFixture(fixture);
    const manifest = JSON.parse(readFileSync(join(outDir, 'package.json'), 'utf8'));

    assert.equal(result.files.includes('debug-map.txt'), false);
    assert.equal(result.files.includes('src/index.ts'), false);
    assert.equal(result.files.includes('.env'), false);
    assert.equal(result.files.includes('licenses/extra-notice.txt'), true);
    // Both JSON files are fetched at runtime from the plugin asset base.
    for (const runtimeAsset of RUNTIME_ROOT_ASSETS) assert.equal(result.files.includes(runtimeAsset), true, runtimeAsset);
    assert.deepEqual(result.files, [...result.files].sort());
    assert.deepEqual(manifest.files, result.files);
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
    verifyNpmStage(outDir);
  } finally {
    cleanup(fixture);
  }
});

test('the staged file list covers runtime, legal, WASM and font assets', () => {
  const fixture = makeFixture();
  try {
    const { result } = stageFixture(fixture);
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

test('identity drift between package.json, plugin.json and the target is rejected', () => {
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
      assert.throws(
        () => stageNpmPackage({
          distDir: fixture.dist,
          outDir: fixture.outDir,
          packageManifest: fixture.sourceManifest,
        }),
        pattern,
        label,
      );
      assert.equal(readdirSync(fixture.root).includes('npm-stage'), false, label);
    } finally {
      cleanup(fixture);
    }
  }
});

test('missing required build files fail the stage instead of shipping a partial package', () => {
  for (const omitted of ['index.js', 'LICENSE', 'plugin.json', 'wasm/typst_ts_web_compiler_bg.wasm', 'fonts/InriaSerif-Regular.ttf']) {
    const fixture = makeFixture({ omit: [omitted] });
    try {
      assert.throws(
        () => stageNpmPackage({
          distDir: fixture.dist,
          outDir: fixture.outDir,
          packageManifest: fixture.sourceManifest,
        }),
        /missing|empty/,
        omitted,
      );
    } finally {
      cleanup(fixture);
    }
  }
});

test('forbidden files inside copied directories fail the stage', () => {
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
      assert.throws(
        () => stageNpmPackage({
          distDir: fixture.dist,
          outDir: fixture.outDir,
          packageManifest: fixture.sourceManifest,
        }),
        pattern,
        relativePath,
      );
    } finally {
      cleanup(fixture);
    }
  }
});

test('symbolic links inside dist are rejected', (t) => {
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
    assert.throws(
      () => stageNpmPackage({
        distDir: fixture.dist,
        outDir: fixture.outDir,
        packageManifest: fixture.sourceManifest,
      }),
      /symbolic link/,
    );
  } finally {
    cleanup(fixture);
  }
});

test('the stage refuses a non-empty output directory', () => {
  const fixture = makeFixture();
  try {
    mkdirSync(fixture.outDir, { recursive: true });
    writeFile(fixture.outDir, 'stale.txt', 'stale\n');
    assert.throws(
      () => stageNpmPackage({
        distDir: fixture.dist,
        outDir: fixture.outDir,
        packageManifest: fixture.sourceManifest,
      }),
      /not empty/,
    );
  } finally {
    cleanup(fixture);
  }
});

test('verifyNpmStage rejects forbidden files added after staging', () => {
  const fixture = makeFixture();
  try {
    const { outDir } = stageFixture(fixture);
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
      assert.throws(() => verifyNpmStage(outDir), /not allowed/, relativePath);
      rmSync(join(outDir, relativePath.split('/')[0]), { recursive: true, force: true });
    }
    verifyNpmStage(outDir);
  } finally {
    cleanup(fixture);
  }
});

test('verifyNpmStage rejects an empty stage and a missing generated package.json', () => {
  const root = mkdtempSync(join(tmpdir(), 'npm-stage-verify-'));
  try {
    const empty = join(root, 'empty');
    mkdirSync(empty);
    assert.throws(() => verifyNpmStage(empty), /contains no files/);

    const partial = join(root, 'partial');
    writeFile(partial, 'index.js', 'x\n');
    assert.throws(() => verifyNpmStage(partial), /missing its generated package\.json/);

    assert.throws(() => verifyNpmStage(join(root, 'absent')), /does not exist/);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('verifyNpmStage rejects files-list drift and shell hooks in package.json', () => {
  const fixture = makeFixture();
  try {
    const { outDir } = stageFixture(fixture);
    const manifestPath = join(outDir, 'package.json');
    const original = JSON.parse(readFileSync(manifestPath, 'utf8'));

    writeFileSync(manifestPath, `${JSON.stringify({ ...original, files: [] })}\n`);
    assert.throws(() => verifyNpmStage(outDir), /non-empty array/);

    writeFileSync(manifestPath, `${JSON.stringify({ ...original, files: original.files.slice(1) })}\n`);
    assert.throws(() => verifyNpmStage(outDir), /does not match the staged files/);

    writeFileSync(
      manifestPath,
      `${JSON.stringify({ ...original, files: [...original.files, 'unlisted.js'] })}\n`,
    );
    assert.throws(() => verifyNpmStage(outDir), /does not match the staged files/);

    writeFileSync(
      manifestPath,
      `${JSON.stringify({ ...original, files: [...original.files, original.files[0]] })}\n`,
    );
    assert.throws(() => verifyNpmStage(outDir), /duplicate/);

    writeFileSync(manifestPath, `${JSON.stringify({ ...original, scripts: { postinstall: 'node evil.js' } })}\n`);
    assert.throws(() => verifyNpmStage(outDir), /scripts or devDependencies/);

    writeFileSync(manifestPath, `${JSON.stringify({ ...original, devDependencies: { evil: '1.0.0' } })}\n`);
    assert.throws(() => verifyNpmStage(outDir), /scripts or devDependencies/);
  } finally {
    cleanup(fixture);
  }
});

test('verifyNpmStage requires the runtime, legal, WASM and font assets', () => {
  const fixture = makeFixture();
  try {
    const { outDir } = stageFixture(fixture);
    const required = [
      'typst-worker.mjs',
      'wasm/typst_ts_web_compiler_bg.wasm',
      'fonts/InriaSerif-Regular.ttf',
      'licenses/wasm-third-party/THIRD-PARTY-LICENSES.txt',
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
        assert.throws(() => verifyNpmStage(outDir), /missing a required file|WASM|fonts/, relativePath);
      } finally {
        writeFileSync(absolutePath, backup);
        writeFileSync(manifestPath, `${JSON.stringify(manifest)}\n`);
      }
    }
    verifyNpmStage(outDir);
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
  assert.deepEqual(REQUIRED_ASSET_DIRECTORIES, ['licenses', 'fonts', 'wasm']);
});

test('the script imports only node builtins and the reviewed planner', () => {
  const source = readFileSync(SCRIPT, 'utf8');
  const modules = [...source.matchAll(/from '([^']+)';/g)].map((match) => match[1]);
  assert.ok(modules.length >= 4);
  for (const moduleName of modules) {
    assert.ok(
      moduleName.startsWith('node:') || moduleName === './release-plan.mjs',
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
  const fixture = makeFixture();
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

test('the stage digest changes when staged bytes change', () => {
  // A structural verify cannot see this: the file list and manifest are unchanged.
  const fixture = makeFixture();
  try {
    const first = stageFixture(fixture).result;
    const digestBefore = verifyNpmStage(first.outDir).stageDigest;
    assert.match(digestBefore, /^[0-9a-f]{64}$/);
    // Same inputs staged again in the same fixture must give the same digest.
    const again = stageFixture(fixture, 'npm-stage-again').result;
    assert.equal(verifyNpmStage(again.outDir).stageDigest, digestBefore);
    // Changing one byte changes the digest.
    const indexPath = join(first.outDir, 'index.js');
    writeFileSync(indexPath, `${readFileSync(indexPath, 'utf8')}\n// tampered\n`);
    assert.notEqual(verifyNpmStage(first.outDir).stageDigest, digestBefore);
  } finally {
    cleanup(fixture);
  }
});

test('the stage digest covers the generated package.json', () => {
  // A reviewer found the digest skipped package.json — which is published. Injecting a
  // dependency left both the structural verify and the digest untouched.
  const fixture = makeFixture();
  try {
    const staged = stageFixture(fixture).result;
    const before = verifyNpmStage(staged.outDir).stageDigest;
    const manifestPath = join(staged.outDir, 'package.json');
    const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'));
    manifest.dependencies = { 'evil-package': '1.0.0' };
    writeFileSync(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`);
    assert.notEqual(verifyNpmStage(staged.outDir).stageDigest, before, 'a changed manifest must change the digest');
  } finally {
    cleanup(fixture);
  }
});
