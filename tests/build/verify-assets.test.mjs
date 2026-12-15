import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import test from "node:test";
import {
  digestOf, comparePaths, makeLock, writeContents, createTemporaryDirectory,
  removeTemporaryDirectory, withSandbox, createFileLink, createDirectoryLink,
} from "./asset-fixture.mjs";

import {
  DEFAULT_MANIFEST,
  DEFAULT_ROOT,
  LOCK_SCHEMA_VERSION,
  ManifestError,
  loadManifest,
  parseArguments,
  validateManifest,
  verifyAssets,
} from "../../scripts/verify-assets.mjs";

const scriptPath = fileURLToPath(new URL("../../scripts/verify-assets.mjs", import.meta.url));
const lockPath = fileURLToPath(new URL("../../scripts/assets-lock.json", import.meta.url));
test("verify a snapshot, then identify every local change without scanning unrelated directories", async () => {
  await withSandbox(async root => {
    const contents = { "fonts/alpha.otf": "alpha-bytes", "wasm/beta.wasm": "beta-bytes" };
    const manifest = makeLock(contents);
    await writeContents(root, { ...contents, "licenses/note.txt": "legal text" });
    const verify = () => verifyAssets({ root, manifest });
    const good = await verify();
    assert.equal(good.ok, true);
    assert.equal(good.checked, 2);
    assert.equal(good.passed, 2);
    assert.equal(good.failed, 0);
    assert.deepEqual(good.failures, []);
    assert.deepEqual(good.results.map(row => row.path), Object.keys(contents));
    assert.deepEqual(good.results.map(row => row.status), ["ok", "ok"]);
    assert.equal(good.results[0].sha256, digestOf("alpha-bytes"));

    const font = join(root, "fonts", "alpha.otf");
    await writeFile(font, "alpha-BYTES");
    const [mismatch] = (await verify()).failures;
    assert.equal(mismatch.status, "hash-mismatch");
    assert.equal(mismatch.expectedSha256, digestOf("alpha-bytes"));
    assert.equal(mismatch.actualSha256, digestOf("alpha-BYTES"));
    await writeFile(font, "short");
    const [size] = (await verify()).failures;
    assert.equal(size.status, "size-mismatch");
    assert.equal(size.expectedSize, 11);
    assert.equal(size.actualSize, 5);
    await rm(font);
    const missing = await verify();
    assert.equal(missing.ok, false);
    assert.equal(missing.failed, 1);
    assert.equal(missing.failures[0].status, "missing");
    assert.equal(missing.failures[0].path, "fonts/alpha.otf");
    await mkdir(font);
    assert.equal((await verify()).failures[0].status, "not-file");
    await rm(font, { recursive: true });
    const partial = "fonts/.alpha.otf.1234.abcd.tmp";
    await writeContents(root, { ...contents, [partial]: "partial" });
    assert.deepEqual((await verify()).failures, [{ path: partial, status: "unexpected" }]);
  });
});

test("reject invalid lock metadata, digest, size and ambiguous asset paths", () => {
  const lock = makeLock({ "fonts/a.otf": "a" });
  const [asset] = lock.assets;
  const reject = (patch, pattern) => assert.throws(
    () => validateManifest({ ...lock, ...patch }),
    error => error instanceof ManifestError && pattern.test(error.message),
    JSON.stringify(patch),
  );
  reject({ schemaVersion: 2 }, /schemaVersion/);
  reject({ sourceObservation: "upstream-authenticated" }, /sourceObservation/);
  reject({ totalBytes: 99 }, /totalBytes/);
  for (const sha256 of ["", "abc", asset.sha256.toUpperCase(), asset.sha256 + "0"]) {
    reject({ assets: [{ ...asset, sha256 }] }, /sha256/);
  }
  for (const size of [-1, 1.5, "8", Number.MAX_SAFE_INTEGER + 2, null]) {
    reject({ assets: [{ ...asset, size }] }, /size/);
  }
  reject({ assets: [asset, asset], totalBytes: 2 }, /duplicated/);
  reject({ assets: [asset, { ...asset, path: "fonts/A.otf" }], totalBytes: 2 }, /ignoring case/);
  for (const path of [
    "../secret.otf", "fonts/../../secret.otf", "fonts/./a.otf", "fonts//a.otf",
    "/etc/passwd", "C:/Windows/win.ini", "c:win.ini", "fonts\\alpha.otf", "fonts/alpha.otf/",
  ]) {
    reject({ assets: [{ ...asset, path }] }, /path is unsafe/);
  }
});

test("rejects unknown command line arguments", () => {
  assert.throws(
    () => parseArguments(["--root"]),
    (error) => error instanceof ManifestError && /requires a value/.test(error.message),
  );
  assert.throws(
    () => parseArguments(["--depth", "2"]),
    (error) => error instanceof ManifestError && /unknown argument/.test(error.message),
  );
  assert.deepEqual(parseArguments(["--json"]).json, true);
});

test("rejects a symlinked asset file", async (context) => {
  await withSandbox(async (sandbox) => {
    const outside = await createTemporaryDirectory();
    try {
      await writeFile(join(outside, "secret.otf"), "secret-bytes");
      await mkdir(join(sandbox, "fonts"), { recursive: true });
      const linked = await createFileLink(join(outside, "secret.otf"), join(sandbox, "fonts", "alpha.otf"));
      if (!linked) {
        context.skip("file symlinks are unavailable on this platform");
        return;
      }
      const manifest = {
        schemaVersion: LOCK_SCHEMA_VERSION,
        sourceObservation: "local-snapshot",
        assets: [{ path: "fonts/alpha.otf", size: 12, sha256: digestOf("secret-bytes") }],
      };
      const report = await verifyAssets({ root: sandbox, manifest });
      assert.equal(report.ok, false);
      assert.equal(report.failures[0].status, "symlink");
    } finally {
      await removeTemporaryDirectory(outside);
    }
  });
});

test("rejects a linked directory that escapes the asset root", async (context) => {
  await withSandbox(async (sandbox) => {
    const outside = await createTemporaryDirectory();
    try {
      await writeFile(join(outside, "secret.otf"), "secret-bytes");
      const linked = await createDirectoryLink(outside, join(sandbox, "linked"));
      if (!linked) {
        context.skip("directory links are unavailable on this platform");
        return;
      }
      const manifest = {
        schemaVersion: LOCK_SCHEMA_VERSION,
        sourceObservation: "local-snapshot",
        assets: [{ path: "linked/secret.otf", size: 12, sha256: digestOf("secret-bytes") }],
      };
      const report = await verifyAssets({ root: sandbox, manifest });
      assert.equal(report.ok, false);
      assert.equal(report.failures[0].status, "escape");
      assert.equal(existsSync(join(outside, "secret.otf")), true);
    } finally {
      await rm(join(sandbox, "linked"), { recursive: true, force: true });
      await removeTemporaryDirectory(outside);
    }
  });
});

test("reports a missing asset root as a manifest error", async () => {
  await withSandbox(async (sandbox) => {
    const manifest = {
      schemaVersion: LOCK_SCHEMA_VERSION,
      sourceObservation: "local-snapshot",
      assets: [{ path: "a.otf", size: 1, sha256: digestOf("a") }],
    };
    await assert.rejects(
      verifyAssets({ root: join(sandbox, "absent"), manifest }),
      (error) => error instanceof ManifestError && /asset root/.test(error.message),
    );
  });
});

test("importing the module does not run the cli", () => {
  const result = spawnSync(
    process.execPath,
    ["--input-type=module", "-e", `await import(${JSON.stringify(pathToFileURL(scriptPath).href)});`],
    { encoding: "utf8" },
  );
  assert.equal(result.status, 0, result.stderr);
  assert.equal(result.stdout, "");
  assert.equal(result.stderr, "");
});

test("repository lock is sorted, versioned and locally observed", async () => {
  const manifest = await loadManifest(lockPath);
  assert.equal(manifest.schemaVersion, LOCK_SCHEMA_VERSION);
  assert.equal(manifest.sourceObservation, "local-snapshot");
  assert.equal(manifest.assets.length, 25);
  assert.equal(manifest.declaredTotal, 56614470);
  const paths = manifest.assets.map((asset) => asset.path);
  assert.deepEqual([...paths].sort(comparePaths), paths);
  assert.equal(new Set(paths.map((assetPath) => assetPath.toLowerCase())).size, 25);
  assert.equal(
    manifest.assets.filter((asset) => asset.path.startsWith("wasm/")).length,
    2,
  );
  assert.equal(
    manifest.assets.filter((asset) => asset.path.startsWith("fonts/")).length,
    23,
  );
});

test("repository lock carries exactly one verified upstream identity", async () => {
  const raw = JSON.parse(await readFile(lockPath, "utf8"));
  assert.equal(Array.isArray(raw.verifiedIdentities), true);
  assert.equal(raw.verifiedIdentities.length, 1);
  const identity = raw.verifiedIdentities[0];
  assert.equal(identity.path, "fonts/NotoSerifCJKsc-Regular.otf");
  assert.equal(identity.sha256, "2a2eae2628df83556c54018c41e20fa532c1b862c5256ae8b3f23feb918d12ca");
  assert.equal(identity.spdxLicense, "OFL-1.1");
  assert.equal(identity.upstreamCommit, "f8d157532fbfaeda587e826d4cd5b21a49186f7c");
  const locked = JSON.parse(await readFile(lockPath, "utf8")).assets.find(
    (asset) => asset.path === identity.path,
  );
  assert.equal(locked.sha256, identity.sha256);
  assert.equal(locked.size, identity.size);
});

test("validates the repository's real assets offline", async (context) => {
  const probes = [
    join(DEFAULT_ROOT, "wasm", "typst_ts_web_compiler_bg.wasm"),
    join(DEFAULT_ROOT, "wasm", "typst_ts_renderer_bg.wasm"),
    join(DEFAULT_ROOT, "fonts", "NotoSerifCJKsc-Regular.otf"),
  ];
  if (!probes.every((probe) => existsSync(probe))) {
    context.skip("local assets are absent, so only synthetic fixtures were exercised");
    return;
  }
  const manifest = await loadManifest(DEFAULT_MANIFEST);
  const report = await verifyAssets({ root: DEFAULT_ROOT, manifest });
  assert.equal(report.checked, 25);
  assert.equal(report.failed, 0);
  assert.equal(report.declaredTotal, 56614470);
});
