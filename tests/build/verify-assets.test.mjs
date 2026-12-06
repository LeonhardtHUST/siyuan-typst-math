import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import { mkdir, mkdtemp, readFile, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, isAbsolute, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import test from "node:test";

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
const temporaryPrefix = join(resolve(tmpdir()), "siyuan-typst-assets-");

function digestOf(content) {
  return createHash("sha256").update(content).digest("hex");
}

function comparePaths(left, right) {
  if (left < right) return -1;
  if (left > right) return 1;
  return 0;
}

function lockFromContents(contents) {
  const assets = Object.entries(contents)
    .map(([assetPath, content]) => ({
      path: assetPath,
      size: Buffer.byteLength(content),
      sha256: digestOf(content),
    }))
    .sort((left, right) => comparePaths(left.path, right.path));
  return {
    schemaVersion: LOCK_SCHEMA_VERSION,
    sourceObservation: "local-snapshot",
    totalBytes: assets.reduce((sum, asset) => sum + asset.size, 0),
    assets,
  };
}

async function writeContents(rootDirectory, contents) {
  for (const [assetPath, content] of Object.entries(contents)) {
    const destination = join(rootDirectory, ...assetPath.split("/"));
    await mkdir(dirname(destination), { recursive: true });
    await writeFile(destination, content);
  }
}

function assertTemporaryPath(directory) {
  assert.equal(isAbsolute(directory), true, `temporary path must be absolute: ${directory}`);
  assert.equal(
    directory.startsWith(temporaryPrefix),
    true,
    `temporary path must stay under ${temporaryPrefix}: ${directory}`,
  );
}

async function createTemporaryDirectory() {
  const directory = resolve(await mkdtemp(join(tmpdir(), "siyuan-typst-assets-")));
  assertTemporaryPath(directory);
  return directory;
}

async function removeTemporaryDirectory(directory) {
  assertTemporaryPath(directory);
  await rm(directory, { recursive: true, force: true });
}

async function withSandbox(run) {
  const sandbox = await createTemporaryDirectory();
  try {
    return await run(sandbox);
  } finally {
    await removeTemporaryDirectory(sandbox);
  }
}

async function createDirectoryLink(targetDirectory, linkPath) {
  try {
    await symlink(targetDirectory, linkPath, process.platform === "win32" ? "junction" : "dir");
    return true;
  } catch (error) {
    if (["EPERM", "EACCES", "EINVAL", "ENOSYS", "UNKNOWN"].includes(error.code)) return false;
    throw error;
  }
}

async function createFileLink(targetFile, linkPath) {
  try {
    await symlink(targetFile, linkPath, "file");
    return true;
  } catch (error) {
    if (["EPERM", "EACCES", "EINVAL", "ENOSYS", "UNKNOWN"].includes(error.code)) return false;
    throw error;
  }
}

test("verifies a matching local snapshot", async () => {
  await withSandbox(async (sandbox) => {
    const contents = { "fonts/alpha.otf": "alpha-bytes", "wasm/beta.wasm": "beta-bytes" };
    await writeContents(sandbox, contents);
    const report = await verifyAssets({ root: sandbox, manifest: lockFromContents(contents) });
    assert.equal(report.ok, true);
    assert.equal(report.checked, 2);
    assert.equal(report.passed, 2);
    assert.equal(report.failed, 0);
    assert.deepEqual(report.failures, []);
    assert.deepEqual(
      report.results.map((result) => result.path),
      ["fonts/alpha.otf", "wasm/beta.wasm"],
    );
    assert.deepEqual(
      report.results.map((result) => result.status),
      ["ok", "ok"],
    );
    assert.equal(report.results[0].sha256, digestOf("alpha-bytes"));
  });
});

test("reports a missing asset without throwing", async () => {
  await withSandbox(async (sandbox) => {
    const contents = { "fonts/alpha.otf": "alpha-bytes" };
    await writeContents(sandbox, contents);
    const manifest = lockFromContents(contents);
    manifest.assets.push({
      path: "fonts/missing.otf",
      size: 12,
      sha256: digestOf("twelve bytes"),
    });
    manifest.totalBytes = manifest.assets.reduce((sum, asset) => sum + asset.size, 0);
    const report = await verifyAssets({ root: sandbox, manifest });
    assert.equal(report.ok, false);
    assert.equal(report.failed, 1);
    const missing = report.failures.find((result) => result.path === "fonts/missing.otf");
    assert.equal(missing.status, "missing");
  });
});

test("rejects an undeclared file that sits inside a locked directory", async () => {
  await withSandbox(async (sandbox) => {
    const contents = { "fonts/alpha.otf": "abcdefgh" };
    await writeContents(sandbox, contents);
    const manifest = lockFromContents(contents);
    // A crashed download leaves its hidden temporary file next to the target; the
    // build copies and ships whatever sits in a locked directory.
    await writeFile(join(sandbox, "fonts", ".alpha.otf.1234.abcd.tmp"), "partial");
    const report = await verifyAssets({ root: sandbox, manifest });
    assert.equal(report.ok, false);
    assert.deepEqual(report.failures, [
      { path: "fonts/.alpha.otf.1234.abcd.tmp", status: "unexpected" },
    ]);
  });
});

test("accepts directories the lock does not cover", async () => {
  await withSandbox(async (sandbox) => {
    const contents = { "fonts/alpha.otf": "abcdefgh" };
    await writeContents(sandbox, contents);
    // licenses/ is a legal-text directory, not an asset-lock directory.
    await writeContents(sandbox, { "licenses/note.txt": "legal text" });
    const report = await verifyAssets({ root: sandbox, manifest: lockFromContents(contents) });
    assert.equal(report.ok, true);
    assert.equal(report.failed, 0);
  });
});

test("detects tampering that keeps the byte count", async () => {
  await withSandbox(async (sandbox) => {
    const contents = { "fonts/alpha.otf": "abcdefgh" };
    await writeContents(sandbox, contents);
    const manifest = lockFromContents(contents);
    await writeFile(join(sandbox, "fonts", "alpha.otf"), "abcdXfgh");
    const report = await verifyAssets({ root: sandbox, manifest });
    assert.equal(report.ok, false);
    const mismatch = report.failures[0];
    assert.equal(mismatch.status, "hash-mismatch");
    assert.equal(mismatch.expectedSha256, digestOf("abcdefgh"));
    assert.equal(mismatch.actualSha256, digestOf("abcdXfgh"));
    assert.equal(mismatch.actualSha256.length, 64);
  });
});

test("detects a declared size that differs from the local file", async () => {
  await withSandbox(async (sandbox) => {
    await writeContents(sandbox, { "fonts/alpha.otf": "abcdefgh" });
    const manifest = {
      schemaVersion: LOCK_SCHEMA_VERSION,
      sourceObservation: "local-snapshot",
      assets: [{ path: "fonts/alpha.otf", size: 7, sha256: digestOf("abcdefgh") }],
    };
    const report = await verifyAssets({ root: sandbox, manifest });
    assert.equal(report.ok, false);
    assert.equal(report.failures[0].status, "size-mismatch");
    assert.equal(report.failures[0].expectedSize, 7);
    assert.equal(report.failures[0].actualSize, 8);
  });
});

test("rejects a directory that stands in for a file", async () => {
  await withSandbox(async (sandbox) => {
    await mkdir(join(sandbox, "fonts", "alpha.otf"), { recursive: true });
    const manifest = {
      schemaVersion: LOCK_SCHEMA_VERSION,
      sourceObservation: "local-snapshot",
      assets: [{ path: "fonts/alpha.otf", size: 8, sha256: digestOf("abcdefgh") }],
    };
    const report = await verifyAssets({ root: sandbox, manifest });
    assert.equal(report.ok, false);
    assert.equal(report.failures[0].status, "not-file");
  });
});

test("rejects an unsupported schema version", () => {
  assert.throws(
    () =>
      validateManifest({
        schemaVersion: 2,
        sourceObservation: "local-snapshot",
        assets: [{ path: "a.otf", size: 1, sha256: digestOf("a") }],
      }),
    (error) => error instanceof ManifestError && /schemaVersion/.test(error.message),
  );
});

test("rejects an unverified source observation", () => {
  assert.throws(
    () =>
      validateManifest({
        schemaVersion: LOCK_SCHEMA_VERSION,
        sourceObservation: "upstream-authenticated",
        assets: [{ path: "a.otf", size: 1, sha256: digestOf("a") }],
      }),
    (error) => error instanceof ManifestError && /sourceObservation/.test(error.message),
  );
});

test("rejects an invalid sha256", () => {
  for (const invalidSha of ["", "abc", digestOf("a").toUpperCase(), `${digestOf("a")}0`]) {
    assert.throws(
      () =>
        validateManifest({
          schemaVersion: LOCK_SCHEMA_VERSION,
          sourceObservation: "local-snapshot",
          assets: [{ path: "a.otf", size: 1, sha256: invalidSha }],
        }),
      (error) => error instanceof ManifestError && /sha256/.test(error.message),
      `sha256 ${JSON.stringify(invalidSha)} must be rejected`,
    );
  }
});

test("rejects invalid sizes", () => {
  for (const invalidSize of [-1, 1.5, "8", Number.MAX_SAFE_INTEGER + 2, null]) {
    assert.throws(
      () =>
        validateManifest({
          schemaVersion: LOCK_SCHEMA_VERSION,
          sourceObservation: "local-snapshot",
          assets: [{ path: "a.otf", size: invalidSize, sha256: digestOf("a") }],
        }),
      (error) => error instanceof ManifestError && /size/.test(error.message),
      `size ${String(invalidSize)} must be rejected`,
    );
  }
});

test("rejects duplicate asset paths", () => {
  assert.throws(
    () =>
      validateManifest({
        schemaVersion: LOCK_SCHEMA_VERSION,
        sourceObservation: "local-snapshot",
        assets: [
          { path: "fonts/a.otf", size: 1, sha256: digestOf("a") },
          { path: "fonts/a.otf", size: 1, sha256: digestOf("a") },
        ],
      }),
    (error) => error instanceof ManifestError && /duplicated/.test(error.message),
  );
});

test("rejects case-insensitive path collisions", () => {
  assert.throws(
    () =>
      validateManifest({
        schemaVersion: LOCK_SCHEMA_VERSION,
        sourceObservation: "local-snapshot",
        assets: [
          { path: "fonts/Alpha.otf", size: 1, sha256: digestOf("a") },
          { path: "fonts/alpha.otf", size: 1, sha256: digestOf("a") },
        ],
      }),
    (error) => error instanceof ManifestError && /ignoring case/.test(error.message),
  );
});

test("rejects parent-directory traversal", () => {
  for (const unsafePath of ["../secret.otf", "fonts/../../secret.otf", "fonts/./a.otf", "fonts//a.otf"]) {
    assert.throws(
      () =>
        validateManifest({
          schemaVersion: LOCK_SCHEMA_VERSION,
          sourceObservation: "local-snapshot",
          assets: [{ path: unsafePath, size: 1, sha256: digestOf("a") }],
        }),
      (error) => error instanceof ManifestError && /path is unsafe/.test(error.message),
      `path ${unsafePath} must be rejected`,
    );
  }
});

test("rejects absolute and windows-style paths", () => {
  for (const unsafePath of ["/etc/passwd", "C:/Windows/win.ini", "c:win.ini", "fonts\\alpha.otf", "fonts/alpha.otf/"]) {
    assert.throws(
      () =>
        validateManifest({
          schemaVersion: LOCK_SCHEMA_VERSION,
          sourceObservation: "local-snapshot",
          assets: [{ path: unsafePath, size: 1, sha256: digestOf("a") }],
        }),
      (error) => error instanceof ManifestError && /path is unsafe/.test(error.message),
      `path ${unsafePath} must be rejected`,
    );
  }
});

test("rejects a total byte count that disagrees with the entries", () => {
  assert.throws(
    () =>
      validateManifest({
        schemaVersion: LOCK_SCHEMA_VERSION,
        sourceObservation: "local-snapshot",
        totalBytes: 99,
        assets: [{ path: "a.otf", size: 1, sha256: digestOf("a") }],
      }),
    (error) => error instanceof ManifestError && /totalBytes/.test(error.message),
  );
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

test("cli exits zero and reports every asset when the snapshot matches", async () => {
  await withSandbox(async (sandbox) => {
    const contents = { "fonts/alpha.otf": "alpha-bytes", "wasm/beta.wasm": "beta-bytes" };
    await writeContents(sandbox, contents);
    const manifestPath = join(sandbox, "lock.json");
    await writeFile(manifestPath, JSON.stringify(lockFromContents(contents)));
    const result = spawnSync(
      process.execPath,
      [scriptPath, "--root", sandbox, "--manifest", manifestPath, "--json"],
      { encoding: "utf8" },
    );
    assert.equal(result.status, 0, result.stderr);
    const report = JSON.parse(result.stdout);
    assert.equal(report.ok, true);
    assert.equal(report.checked, 2);
    assert.deepEqual(
      report.results.map((entry) => entry.status),
      ["ok", "ok"],
    );
  });
});

test("cli exits non-zero with an itemized report when verification fails", async () => {
  await withSandbox(async (sandbox) => {
    const contents = { "fonts/alpha.otf": "alpha-bytes", "wasm/beta.wasm": "beta-bytes" };
    await writeContents(sandbox, contents);
    const manifestPath = join(sandbox, "lock.json");
    await writeFile(manifestPath, JSON.stringify(lockFromContents(contents)));
    await writeFile(join(sandbox, "wasm", "beta.wasm"), "beta-BYTES");
    const result = spawnSync(
      process.execPath,
      [scriptPath, "--root", sandbox, "--manifest", manifestPath],
      { encoding: "utf8" },
    );
    assert.equal(result.status, 1);
    assert.match(result.stdout, /hash-mismatch wasm\/beta\.wasm/);
    assert.match(result.stdout, /failed 1\/2 assets/);
    const jsonResult = spawnSync(
      process.execPath,
      [scriptPath, "--root", sandbox, "--manifest", manifestPath, "--json"],
      { encoding: "utf8" },
    );
    assert.equal(jsonResult.status, 1);
    const report = JSON.parse(jsonResult.stdout);
    assert.equal(report.ok, false);
    assert.equal(report.failed, 1);
  });
});

test("cli exits with code two for an unsafe manifest", async () => {
  await withSandbox(async (sandbox) => {
    const manifestPath = join(sandbox, "lock.json");
    await writeFile(
      manifestPath,
      JSON.stringify({
        schemaVersion: LOCK_SCHEMA_VERSION,
        sourceObservation: "local-snapshot",
        assets: [{ path: "../escape.otf", size: 1, sha256: digestOf("a") }],
      }),
    );
    const result = spawnSync(
      process.execPath,
      [scriptPath, "--root", sandbox, "--manifest", manifestPath],
      { encoding: "utf8" },
    );
    assert.equal(result.status, 2);
    assert.match(result.stderr, /path is unsafe/);
    const missingManifest = spawnSync(
      process.execPath,
      [scriptPath, "--root", sandbox, "--manifest", join(sandbox, "absent.json")],
      { encoding: "utf8" },
    );
    assert.equal(missingManifest.status, 2);
    assert.match(missingManifest.stderr, /cannot read manifest/);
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
