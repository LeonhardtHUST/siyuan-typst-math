import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import { mkdir, mkdtemp, readFile, readdir, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, isAbsolute, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import test from "node:test";

import { ASSET_SOURCES, SourceTableError, validateSourceTable } from "../../scripts/asset-sources.mjs";
import { DEFAULT_TIMEOUT_MS, FetchError, fetchAssets, parseArguments } from "../../scripts/fetch-assets.mjs";
import { LOCK_SCHEMA_VERSION, ManifestError, loadManifest } from "../../scripts/verify-assets.mjs";

const scriptPath = fileURLToPath(new URL("../../scripts/fetch-assets.mjs", import.meta.url));
const lockPath = fileURLToPath(new URL("../../scripts/assets-lock.json", import.meta.url));
const temporaryPrefix = join(resolve(tmpdir()), "siyuan-typst-fetch-");

function digestOf(content) {
  return createHash("sha256").update(content).digest("hex");
}

function comparePaths(left, right) {
  if (left < right) return -1;
  if (left > right) return 1;
  return 0;
}

function makeLock(contents) {
  const assets = Object.entries(contents)
    .map(([assetPath, content]) => ({ path: assetPath, size: Buffer.byteLength(content), sha256: digestOf(content) }))
    .sort((left, right) => comparePaths(left.path, right.path));
  return {
    schemaVersion: LOCK_SCHEMA_VERSION,
    sourceObservation: "local-snapshot",
    totalBytes: assets.reduce((sum, asset) => sum + asset.size, 0),
    assets,
  };
}

function sourcesFor(lock) {
  return lock.assets.map((asset) => ({ path: asset.path, url: `https://example.test/${asset.path}` }));
}

async function writeContents(rootDirectory, contents) {
  for (const [assetPath, content] of Object.entries(contents)) {
    const destination = join(rootDirectory, ...assetPath.split("/"));
    await mkdir(dirname(destination), { recursive: true });
    await writeFile(destination, content);
  }
}

function forbiddenFetch() {
  const calls = [];
  const implementation = (url, options) => {
    calls.push({ url, options });
    throw new Error("network access is forbidden");
  };
  implementation.calls = calls;
  return implementation;
}

function respondWith(responses) {
  const calls = [];
  const implementation = async (url, options) => {
    calls.push({ url, options });
    if (responses.length === 0) throw new Error("unexpected download");
    return responses.shift();
  };
  implementation.calls = calls;
  return implementation;
}

function responseOf(content, status = 200) {
  return new Response(content, { status });
}

function streamResponse(chunks) {
  return new Response(
    new ReadableStream({
      start(controller) {
        for (const chunk of chunks) controller.enqueue(Buffer.from(chunk));
        controller.close();
      },
    }),
  );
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
  const directory = resolve(await mkdtemp(join(tmpdir(), "siyuan-typst-fetch-")));
  assertTemporaryPath(directory);
  return directory;
}

async function removeTemporaryDirectory(directory) {
  assertTemporaryPath(directory);
  await rm(directory, { recursive: true, force: true });
  assert.equal(existsSync(directory), false, `temporary path must be removed: ${directory}`);
}

async function withSandbox(run) {
  const sandbox = await createTemporaryDirectory();
  try {
    return await run(sandbox);
  } finally {
    await removeTemporaryDirectory(sandbox);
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

async function createDirectoryLink(targetDirectory, linkPath) {
  try {
    await symlink(targetDirectory, linkPath, process.platform === "win32" ? "junction" : "dir");
    return true;
  } catch (error) {
    if (["EPERM", "EACCES", "EINVAL", "ENOSYS", "UNKNOWN"].includes(error.code)) return false;
    throw error;
  }
}

function sortedNames(names) {
  return [...names].sort(comparePaths);
}

test("offline verifies every present asset without fetching", async () => {
  await withSandbox(async (sandbox) => {
    const contents = { "fonts/alpha.otf": "alpha-bytes", "wasm/beta.wasm": "beta-bytes" };
    await writeContents(sandbox, contents);
    const fetchImpl = forbiddenFetch();
    const report = await fetchAssets({
      root: sandbox,
      manifest: makeLock(contents),
      sources: [],
      offline: true,
      fetchImpl,
      timeoutMs: 100,
    });
    assert.equal(report.ok, true);
    assert.equal(report.offline, true);
    assert.equal(report.checked, 2);
    assert.equal(report.reused, 2);
    assert.equal(report.downloaded, 0);
    assert.equal(report.failed, 0);
    assert.equal(fetchImpl.calls.length, 0);
    assert.deepEqual(
      report.results.map((result) => result.status),
      ["reused", "reused"],
    );
  });
});

test("offline reports missing and corrupt assets without writing", async () => {
  await withSandbox(async (sandbox) => {
    const contents = {
      "fonts/alpha.otf": "alpha-bytes",
      "fonts/beta.otf": "beta-bytes",
      "fonts/gamma.otf": "gamma-bytes",
    };
    await writeContents(sandbox, { "fonts/alpha.otf": "alpha-bytes", "fonts/beta.otf": "beta-BYTES" });
    const fetchImpl = forbiddenFetch();
    const report = await fetchAssets({
      root: sandbox,
      manifest: makeLock(contents),
      offline: true,
      fetchImpl,
      timeoutMs: 100,
    });
    assert.equal(report.ok, false);
    assert.equal(report.reused, 1);
    assert.equal(report.failed, 2);
    assert.equal(fetchImpl.calls.length, 0);
    const beta = report.failures.find((result) => result.path === "fonts/beta.otf");
    const gamma = report.failures.find((result) => result.path === "fonts/gamma.otf");
    assert.equal(beta.localStatus, "hash-mismatch");
    assert.equal(gamma.localStatus, "missing");
    assert.equal(await readFile(join(sandbox, "fonts", "beta.otf"), "utf8"), "beta-BYTES");
    assert.equal(existsSync(join(sandbox, "fonts", "gamma.otf")), false);
    assert.deepEqual(sortedNames(await readdir(join(sandbox, "fonts"))), ["alpha.otf", "beta.otf"]);
  });
});

test("default mode reuses correct local files without touching the network", async () => {
  await withSandbox(async (sandbox) => {
    const contents = { "fonts/alpha.otf": "alpha-bytes", "wasm/beta.wasm": "beta-bytes" };
    await writeContents(sandbox, contents);
    const fetchImpl = forbiddenFetch();
    const report = await fetchAssets({
      root: sandbox,
      manifest: makeLock(contents),
      sources: sourcesFor(makeLock(contents)),
      fetchImpl,
    });
    assert.equal(report.ok, true);
    assert.equal(report.reused, 2);
    assert.equal(report.downloaded, 0);
    assert.equal(fetchImpl.calls.length, 0);
    assert.equal(await readFile(join(sandbox, "fonts", "alpha.otf"), "utf8"), "alpha-bytes");
  });
});

test("downloads a missing asset atomically and verifies it", async () => {
  await withSandbox(async (sandbox) => {
    const contents = { "fonts/alpha.otf": "alpha-bytes" };
    const lock = makeLock(contents);
    const sources = sourcesFor(lock);
    const fetchImpl = respondWith([responseOf("alpha-bytes")]);
    const report = await fetchAssets({ root: sandbox, manifest: lock, sources, fetchImpl, timeoutMs: 500 });
    assert.equal(report.ok, true);
    assert.equal(report.reused, 0);
    assert.equal(report.downloaded, 1);
    assert.equal(fetchImpl.calls.length, 1);
    assert.equal(fetchImpl.calls[0].url, sources[0].url);
    assert.equal(fetchImpl.calls[0].options.redirect, "error");
    assert.equal(fetchImpl.calls[0].options.signal instanceof AbortSignal, true);
    assert.equal(await readFile(join(sandbox, "fonts", "alpha.otf"), "utf8"), "alpha-bytes");
    assert.deepEqual(sortedNames(await readdir(join(sandbox, "fonts"))), ["alpha.otf"]);
  });
});

test("downloads over a corrupt file only after byte verification", async () => {
  await withSandbox(async (sandbox) => {
    const contents = { "fonts/alpha.otf": "abcdefgh" };
    await writeContents(sandbox, { "fonts/alpha.otf": "abcdXfgh" });
    const lock = makeLock(contents);
    const fetchImpl = respondWith([responseOf("abcdefgh")]);
    const report = await fetchAssets({ root: sandbox, manifest: lock, sources: sourcesFor(lock), fetchImpl });
    assert.equal(report.ok, true);
    assert.equal(report.downloaded, 1);
    assert.equal(await readFile(join(sandbox, "fonts", "alpha.otf"), "utf8"), "abcdefgh");
    assert.deepEqual(sortedNames(await readdir(join(sandbox, "fonts"))), ["alpha.otf"]);
  });
});

test("a short response is rejected and never lands on disk", async () => {
  await withSandbox(async (sandbox) => {
    const contents = { "fonts/alpha.otf": "abcdefgh" };
    const lock = makeLock(contents);
    const fetchImpl = respondWith([responseOf("abc")]);
    const report = await fetchAssets({ root: sandbox, manifest: lock, sources: sourcesFor(lock), fetchImpl });
    assert.equal(report.ok, false);
    assert.equal(report.failed, 1);
    assert.match(report.results[0].detail, /size mismatch/);
    assert.equal(existsSync(join(sandbox, "fonts", "alpha.otf")), false);
    assert.deepEqual(await readdir(join(sandbox, "fonts")), []);
  });
});

test("a same-length wrong hash is rejected and keeps the original bytes", async () => {
  await withSandbox(async (sandbox) => {
    const contents = { "fonts/alpha.otf": "abcdefgh" };
    await writeContents(sandbox, { "fonts/alpha.otf": "abcdXfgh" });
    const lock = makeLock(contents);
    const fetchImpl = respondWith([responseOf("ABCDEFGH")]);
    const report = await fetchAssets({ root: sandbox, manifest: lock, sources: sourcesFor(lock), fetchImpl });
    assert.equal(report.ok, false);
    assert.match(report.results[0].detail, /sha256 mismatch/);
    assert.equal(await readFile(join(sandbox, "fonts", "alpha.otf"), "utf8"), "abcdXfgh");
    assert.deepEqual(sortedNames(await readdir(join(sandbox, "fonts"))), ["alpha.otf"]);
  });
});

test("a stream longer than the locked size is rejected", async () => {
  await withSandbox(async (sandbox) => {
    const contents = { "fonts/alpha.otf": "abcdefgh" };
    const lock = makeLock(contents);
    const fetchImpl = respondWith([streamResponse(["123456789", "0"])]);
    const report = await fetchAssets({ root: sandbox, manifest: lock, sources: sourcesFor(lock), fetchImpl });
    assert.equal(report.ok, false);
    assert.match(report.results[0].detail, /exceeds the locked size/);
    assert.equal(existsSync(join(sandbox, "fonts", "alpha.otf")), false);
    assert.deepEqual(await readdir(join(sandbox, "fonts")), []);
  });
});

test("a non-ok response is rejected before any write", async () => {
  await withSandbox(async (sandbox) => {
    const contents = { "fonts/alpha.otf": "alpha-bytes" };
    const lock = makeLock(contents);
    const fetchImpl = respondWith([responseOf("missing", 404)]);
    const report = await fetchAssets({ root: sandbox, manifest: lock, sources: sourcesFor(lock), fetchImpl });
    assert.equal(report.ok, false);
    assert.match(report.results[0].detail, /HTTP 404/);
    assert.equal(existsSync(join(sandbox, "fonts", "alpha.otf")), false);
  });
});

test("a fetch that never settles is aborted by the timeout", async () => {
  await withSandbox(async (sandbox) => {
    const contents = { "fonts/alpha.otf": "alpha-bytes" };
    const lock = makeLock(contents);
    let observedSignal = null;
    const fetchImpl = (url, options) => {
      observedSignal = options.signal;
      return new Promise(() => {});
    };
    const startedAt = Date.now();
    const report = await fetchAssets({
      root: sandbox,
      manifest: lock,
      sources: sourcesFor(lock),
      fetchImpl,
      timeoutMs: 40,
    });
    assert.equal(report.ok, false);
    assert.match(report.results[0].detail, /timed out/);
    assert.equal(observedSignal.aborted, true);
    assert.equal(Date.now() - startedAt < 5000, true);
    assert.equal(existsSync(join(sandbox, "fonts", "alpha.otf")), false);
  });
});

test("a body that never settles is aborted by the timeout", async () => {
  await withSandbox(async (sandbox) => {
    const contents = { "fonts/alpha.otf": "alpha-bytes" };
    const lock = makeLock(contents);
    let observedSignal = null;
    const fetchImpl = async (url, options) => {
      observedSignal = options.signal;
      return new Response(new ReadableStream({ start() {} }));
    };
    const report = await fetchAssets({
      root: sandbox,
      manifest: lock,
      sources: sourcesFor(lock),
      fetchImpl,
      timeoutMs: 40,
    });
    assert.equal(report.ok, false);
    assert.match(report.results[0].detail, /timed out/);
    assert.equal(observedSignal.aborted, true);
    assert.equal(existsSync(join(sandbox, "fonts", "alpha.otf")), false);
  });
});

test("rejects a source table that is missing entries, extra entries or insecure URLs", async () => {
  await withSandbox(async (sandbox) => {
    const contents = { "fonts/alpha.otf": "alpha-bytes" };
    const lock = makeLock(contents);
    const valid = sourcesFor(lock);
    const cases = [
      [],
      [...valid, { path: "fonts/extra.otf", url: "https://example.test/fonts/extra.otf" }],
      [{ ...valid[0], url: "http://example.test/fonts/alpha.otf" }],
      [{ ...valid[0], size: 8 }],
      [{ ...valid[0], path: "fonts/other.otf" }],
    ];
    for (const sources of cases) {
      await assert.rejects(
        fetchAssets({ root: sandbox, manifest: lock, sources, fetchImpl: forbiddenFetch() }),
        SourceTableError,
      );
    }
    assert.deepEqual(await readdir(sandbox), []);
  });
});

test("a lock entry without a digest fails closed before any download", async () => {
  await withSandbox(async (sandbox) => {
    const lock = makeLock({ "fonts/alpha.otf": "alpha-bytes" });
    delete lock.assets[0].sha256;
    await assert.rejects(
      fetchAssets({ root: sandbox, manifest: lock, sources: [], fetchImpl: forbiddenFetch() }),
      (error) => error instanceof ManifestError && /sha256/.test(error.message),
    );
  });
});

test("a traversal path fails closed before any write", async () => {
  await withSandbox(async (sandbox) => {
    const lock = {
      schemaVersion: LOCK_SCHEMA_VERSION,
      sourceObservation: "local-snapshot",
      assets: [{ path: "../escape.otf", size: 1, sha256: digestOf("a") }],
    };
    await assert.rejects(
      fetchAssets({ root: sandbox, manifest: lock, sources: [], fetchImpl: forbiddenFetch() }),
      (error) => error instanceof ManifestError && /path is unsafe/.test(error.message),
    );
  });
});

test("refuses a symlinked asset target and never follows it", async (context) => {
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
      const lock = makeLock({ "fonts/alpha.otf": "public-bytes" });
      const fetchImpl = respondWith([responseOf("public-bytes")]);
      const report = await fetchAssets({ root: sandbox, manifest: lock, sources: sourcesFor(lock), fetchImpl });
      assert.equal(report.ok, false);
      assert.equal(report.results[0].localStatus, "symlink");
      assert.equal(fetchImpl.calls.length, 0);
      assert.equal(await readFile(join(outside, "secret.otf"), "utf8"), "secret-bytes");
    } finally {
      await removeTemporaryDirectory(outside);
    }
  });
});

test("refuses a symlinked parent directory and never writes through it", async (context) => {
  await withSandbox(async (sandbox) => {
    const outside = await createTemporaryDirectory();
    try {
      const linked = await createDirectoryLink(outside, join(sandbox, "fonts"));
      if (!linked) {
        context.skip("directory links are unavailable on this platform");
        return;
      }
      const lock = makeLock({ "fonts/alpha.otf": "alpha-bytes" });
      const fetchImpl = respondWith([responseOf("alpha-bytes")]);
      const report = await fetchAssets({ root: sandbox, manifest: lock, sources: sourcesFor(lock), fetchImpl });
      assert.equal(report.ok, false);
      assert.equal(report.failed, 1);
      assert.equal(fetchImpl.calls.length, 0);
      assert.equal(existsSync(join(outside, "alpha.otf")), false);
    } finally {
      await rm(join(sandbox, "fonts"), { recursive: true, force: true });
      await removeTemporaryDirectory(outside);
    }
  });
});

test("refuses a root that is itself a symbolic link", async (context) => {
  await withSandbox(async (sandbox) => {
    const outside = await createTemporaryDirectory();
    try {
      const rootLink = join(sandbox, "public-link");
      const linked = await createDirectoryLink(outside, rootLink);
      if (!linked) {
        context.skip("directory links are unavailable on this platform");
        return;
      }
      await assert.rejects(
        fetchAssets({ root: rootLink, manifest: makeLock({ "fonts/alpha.otf": "alpha-bytes" }), offline: true }),
        (error) => error instanceof FetchError && /symbolic link/.test(error.message),
      );
    } finally {
      await rm(join(sandbox, "public-link"), { recursive: true, force: true });
      await removeTemporaryDirectory(outside);
    }
  });
});

test("preserves unrelated temporary files and correct assets", async () => {
  await withSandbox(async (sandbox) => {
    const contents = { "fonts/alpha.otf": "alpha-bytes", "fonts/beta.otf": "beta-bytes" };
    await writeContents(sandbox, { "fonts/alpha.otf": "alpha-bytes", "fonts/beta.otf.keep.tmp": "keep-me" });
    const lock = makeLock(contents);
    const fetchImpl = respondWith([responseOf("beta-")]);
    const report = await fetchAssets({ root: sandbox, manifest: lock, sources: sourcesFor(lock), fetchImpl });
    assert.equal(report.ok, false);
    assert.equal(report.reused, 1);
    assert.equal(report.failed, 1);
    assert.equal(await readFile(join(sandbox, "fonts", "alpha.otf"), "utf8"), "alpha-bytes");
    assert.equal(await readFile(join(sandbox, "fonts", "beta.otf.keep.tmp"), "utf8"), "keep-me");
    assert.equal(existsSync(join(sandbox, "fonts", "beta.otf")), false);
    assert.deepEqual(
      sortedNames(await readdir(join(sandbox, "fonts"))),
      ["alpha.otf", "beta.otf.keep.tmp"],
    );
  });
});

test("rejects an invalid timeout and reports the shared default", async () => {
  assert.equal(Number.isSafeInteger(DEFAULT_TIMEOUT_MS) && DEFAULT_TIMEOUT_MS > 0, true);
  await assert.rejects(
    fetchAssets({ root: "/", manifest: makeLock({ "fonts/alpha.otf": "alpha-bytes" }), timeoutMs: 0 }),
    (error) => error instanceof ManifestError && /timeoutMs/.test(error.message),
  );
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

test("cli offline exits zero for a complete synthetic snapshot", async () => {
  await withSandbox(async (sandbox) => {
    const contents = { "fonts/alpha.otf": "alpha-bytes" };
    await writeContents(sandbox, contents);
    const manifestPath = join(sandbox, "lock.json");
    await writeFile(manifestPath, JSON.stringify(makeLock(contents)));
    const result = spawnSync(
      process.execPath,
      [scriptPath, "--offline", "--root", sandbox, "--manifest", manifestPath],
      { encoding: "utf8" },
    );
    assert.equal(result.status, 0, result.stderr);
    assert.match(result.stdout, /passed 1\/1 assets/);
    assert.match(result.stdout, /reused/);
  });
});

test("cli offline exits non-zero for missing assets and writes nothing", async () => {
  await withSandbox(async (sandbox) => {
    const lock = makeLock({ "fonts/alpha.otf": "alpha-bytes" });
    const manifestPath = join(sandbox, "lock.json");
    await writeFile(manifestPath, JSON.stringify(lock));
    const result = spawnSync(
      process.execPath,
      [scriptPath, "--offline", "--root", sandbox, "--manifest", manifestPath],
      { encoding: "utf8" },
    );
    assert.equal(result.status, 1);
    assert.match(result.stdout, /failed/);
    assert.match(result.stdout, /missing fonts\/alpha\.otf/);
    assert.equal(existsSync(join(sandbox, "fonts")), false);
  });
});

test("cli rejects malformed arguments with exit code two", () => {
  assert.throws(
    () => parseArguments(["--root"]),
    (error) => error instanceof ManifestError && /requires a value/.test(error.message),
  );
  assert.throws(
    () => parseArguments(["--offline-typo"]),
    (error) => error instanceof ManifestError && /unknown argument/.test(error.message),
  );
  assert.equal(parseArguments(["--offline"]).offline, true);
  const result = spawnSync(process.execPath, [scriptPath, "--unknown"], { encoding: "utf8" });
  assert.equal(result.status, 2);
  assert.match(result.stderr, /unknown argument/);
});

test("the exact rebuilt compiler is recovered from the checkout, never the upstream CDN", async () => {
  await withSandbox(async (root) => {
    const path = "wasm/typst_ts_web_compiler_bg.wasm";
    const asset = (await loadManifest(lockPath)).assets.find((item) => item.path === path);
    const sources = [ASSET_SOURCES.find((item) => item.path === path)];
    assert.deepEqual(sources, [{ path, url: null }]);
    const manifest = { schemaVersion: LOCK_SCHEMA_VERSION, sourceObservation: "local-snapshot", assets: [asset], totalBytes: asset.size };
    const fetchImpl = forbiddenFetch();
    const readback = () => readFile(join(root, ...path.split("/")));
    const offline = await fetchAssets({ root, manifest, sources, fetchImpl, offline: true });
    assert.equal(offline.ok, false);
    assert.equal(offline.failures[0].localStatus, "missing");
    for (const status of ["missing", "size-mismatch"]) {
      if (status === "size-mismatch") await writeContents(root, { [path]: "old compiler bytes" });
      const provisioned = await fetchAssets({ root, manifest, sources, fetchImpl });
      assert.equal(provisioned.ok, true, JSON.stringify(provisioned.failures));
      assert.equal(provisioned.results[0].localStatus, status);
      assert.equal(provisioned.results[0].source, "checked-in");
      const bytes = await readback();
      assert.equal(digestOf(bytes), asset.sha256);
      assert.equal(bytes.length, asset.size);
    }
    assert.deepEqual(fetchImpl.calls, []);
    assert.throws(() => validateSourceTable([{ path: "fonts/other.ttf" }], [{ path: "fonts/other.ttf", url: null }]), SourceTableError);
  });
});

test("repository source table covers the lock one-to-one", async () => {
  const manifest = await loadManifest(lockPath);
  const entries = validateSourceTable(manifest.assets, ASSET_SOURCES);
  assert.equal(entries.length, 25);
  assert.equal(ASSET_SOURCES.length, 25);
  assert.deepEqual(
    entries.map((entry) => entry.path),
    manifest.assets.map((asset) => asset.path),
  );
  const noto = entries.find((entry) => entry.path === "fonts/NotoSerifCJKsc-Regular.otf");
  assert.equal(
    noto.url,
    "https://raw.githubusercontent.com/notofonts/noto-cjk/f8d157532fbfaeda587e826d4cd5b21a49186f7c/Serif/OTF/SimplifiedChinese/NotoSerifCJKsc-Regular.otf",
  );
  const fonts = entries.filter(
    (entry) => entry.path.startsWith("fonts/") && entry.path !== "fonts/NotoSerifCJKsc-Regular.otf",
  );
  assert.equal(fonts.length, 22);
  for (const entry of fonts) assert.match(entry.url, /@v0\.13\.1\/files\/fonts\//);
  const wasm = entries.filter((entry) => entry.path.startsWith("wasm/"));
  assert.equal(wasm.length, 2);
  assert.equal(wasm.find((entry) => entry.path.includes("web_compiler")).url, null);
  assert.match(wasm.find((entry) => entry.path.includes("renderer")).url, /@0\.6\.1-rc3\/pkg\//);
  for (const entry of entries.filter(({ url }) => url !== null)) {
    assert.equal(entry.url.startsWith("https://"), true);
    assert.equal(entry.url.includes("gh-proxy"), false);
    assert.equal(entry.url.endsWith(`/${entry.path.split("/").pop()}`), true);
  }
});
