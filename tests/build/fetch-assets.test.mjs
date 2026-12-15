import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdir, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import test from "node:test";
import {
  digestOf, comparePaths, makeLock, sourcesFor, writeContents,
  createTemporaryDirectory, removeTemporaryDirectory, withSandbox, createFileLink, createDirectoryLink,
} from "./asset-fixture.mjs";

import { ASSET_SOURCES, SourceTableError, validateSourceTable } from "../../scripts/asset-sources.mjs";
import { DEFAULT_TIMEOUT_MS, FetchError, fetchAssets, parseArguments } from "../../scripts/fetch-assets.mjs";
import { LOCK_SCHEMA_VERSION, ManifestError, loadManifest } from "../../scripts/verify-assets.mjs";

const scriptPath = fileURLToPath(new URL("../../scripts/fetch-assets.mjs", import.meta.url));
const lockPath = fileURLToPath(new URL("../../scripts/assets-lock.json", import.meta.url));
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

function sortedNames(names) {
  return [...names].sort(comparePaths);
}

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

test("an empty cache survives bad replies, downloads atomically and repairs only verified bytes", async () => {
  await withSandbox(async root => {
    const manifest = makeLock({ "fonts/alpha.otf": "abcdefgh" });
    const sources = sourcesFor(manifest);
    const file = join(root, "fonts", "alpha.otf");
    const fetch = fetchImpl => fetchAssets({ root, manifest, sources, fetchImpl, timeoutMs: 500 });
    for (const [response, reason] of [
      [responseOf("missing", 404), /HTTP 404/],
      [responseOf("abc"), /size mismatch/],
      [streamResponse(["123456789", "0"]), /exceeds the locked size/],
    ]) {
      const failed = await fetch(respondWith([response]));
      assert.equal(failed.ok, false);
      assert.equal(failed.failed, 1);
      assert.match(failed.results[0].detail, reason);
      assert.equal(existsSync(file), false);
      assert.deepEqual(await readdir(join(root, "fonts")), []);
    }
    const download = async () => {
      const fetchImpl = respondWith([responseOf("abcdefgh")]);
      const report = await fetch(fetchImpl);
      assert.equal(report.ok, true);
      assert.equal(report.reused, 0);
      assert.equal(report.downloaded, 1);
      assert.equal(fetchImpl.calls.length, 1);
      assert.equal(fetchImpl.calls[0].url, sources[0].url);
      assert.equal(fetchImpl.calls[0].options.redirect, "error");
      assert.ok(fetchImpl.calls[0].options.signal instanceof AbortSignal);
      assert.equal(await readFile(file, "utf8"), "abcdefgh");
      assert.deepEqual(await readdir(join(root, "fonts")), ["alpha.otf"]);
    };
    await download();
    await writeFile(file, "abcdXfgh");
    const bad = await fetch(respondWith([responseOf("ABCDEFGH")]));
    assert.equal(bad.ok, false);
    assert.match(bad.results[0].detail, /sha256 mismatch/);
    assert.equal(await readFile(file, "utf8"), "abcdXfgh");
    assert.deepEqual(await readdir(join(root, "fonts")), ["alpha.otf"]);
    await download();
  });
});

test("timeouts abort both pending requests and stalled response streams", async () => {
  await withSandbox(async root => {
    const manifest = makeLock({ "fonts/alpha.otf": "alpha-bytes" });
    for (const phase of ["headers", "body"]) {
      let signal;
      const fetchImpl = async (_, options) => {
        signal = options.signal;
        return phase === "headers" ? new Promise(() => {}) : new Response(new ReadableStream());
      };
      const start = Date.now();
      const report = await fetchAssets({ root, manifest, sources: sourcesFor(manifest), fetchImpl, timeoutMs: 40 });
      assert.equal(report.ok, false, phase);
      assert.match(report.results[0].detail, /timed out/, phase);
      assert.equal(signal.aborted, true, phase);
      assert.ok(Date.now() - start < 5000, phase);
      assert.equal(existsSync(join(root, "fonts", "alpha.otf")), false, phase);
    }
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
