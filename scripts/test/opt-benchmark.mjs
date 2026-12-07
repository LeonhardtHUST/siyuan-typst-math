// OPT-B01 reproducible performance baseline for the "lightweight Typst fast path +
// Temml TeX backend" work. Read-only with respect to production code.
//
// What it measures, and in which unit:
//   1. cold start        fresh Node process -> compiler+renderer ready (WASM compile/
//                        instantiate + 23 font registration). readyMs excludes Node
//                        boot; parent-measured childWallMs includes it.
//   2. single formula    warm engine, per case: addSource + compile + SVG render +
//                        unmapShadow. Asset load and engine init are excluded.
//   3. batches           100 simple / 100 complex / 1000 mixed, both with source-level
//                        dedupe (function-level Map, matching the service artifact
//                        cache key shape) and without dedupe.
//   4. cache             function-level model of src/typst/worker-service.ts
//                        StringLruCache(512, 8MiB) + createCompileContextKey.
//                        Not the Worker IPC round trip.
//   5. edit              one formula slot edited 20 times in a row.
//   6. memory            process.memoryUsage() sampling (rss/heapUsed), NOT browser
//                        memory and not a guaranteed peak.
//   7. size              install bytes (dist/, package.zip) vs first network transfer
//                        (local gzip/brotli of public/wasm + public/fonts, measured,
//                        not a CDN number).
//   8. TeX baseline      katex@0.19.0 / temml@0.14.0 installed under tmp/opt-bench-tex,
//                        function-level renderToString only; NOT host end-to-end.
//   9. DOM/layout        headless Chrome DOM insert + forced layout of Typst SVG /
//                        KaTeX HTML / Temml MathML; not SiYuan host integration.
//
// Nothing here modifies src/**, package.json, bun.lock, existing tests or existing
// scripts. Only tmp/opt-bench/** is written at runtime.
import { spawn } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { mkdir, readFile, readdir, realpath, stat, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import { dirname, isAbsolute, join, relative, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { constants as zlibConstants, brotliCompressSync, gzipSync } from "node:zlib";
import { loadManifest } from "../verify-assets.mjs";
import {
  COMPILER_WASM_PATH,
  PUBLIC_ROOT,
  RENDERER_WASM_PATH,
  REPOSITORY_ROOT,
  TYPST_PACKAGE_VERSION,
  TYPST_PACKAGES,
  assertTypstPackages,
  compileOne,
  createEngine,
  loadPinnedAssetBytes,
  sha256Hex,
  summarizeOutcomes,
  summarizeSamples,
} from "./opt-bench-engine.mjs";
import {
  BLOCK_TEMPLATE_PREFIX,
  TEX_FIXTURES,
  TYPST_FIXTURES,
  createComplexCorpus,
  createEditSequence,
  createMixedCorpus,
  createSimpleCorpus,
  renderMathSource,
} from "./opt-bench-fixtures.mjs";

export const OPT_BENCH_SCHEMA = "opt-bench/v1";
export const OPT_BENCH_TMP = join(REPOSITORY_ROOT, "tmp", "opt-bench");
export const OPT_BENCH_TEX_TMP = join(REPOSITORY_ROOT, "tmp", "opt-bench-tex");
export const CHILD_SENTINEL = "@@OPT_BENCH_CHILD@@";
export const DEFAULTS = Object.freeze({
  repeats: 5,
  coldRepeats: 3,
  texRepeats: 10,
  brotliQuality: 9,
  gzipLevel: 9,
  domItems: 5,
  domBatchCount: 100,
  texDir: OPT_BENCH_TEX_TMP,
  skipTex: false,
  skipDom: false,
  skipCompression: false,
  json: false,
  out: null,
  child: null,
});
export const BATCH_SPECS = Object.freeze([
  { label: "simple-100", count: 100, uniqueCount: 10, factory: createSimpleCorpus },
  { label: "complex-100", count: 100, uniqueCount: 10, factory: createComplexCorpus },
  { label: "mixed-1000", count: 1000, uniqueCount: 250, factory: createMixedCorpus },
]);
const CHROME_CANDIDATES = [
  "/usr/bin/google-chrome-stable",
  "/usr/bin/google-chrome",
  "/usr/bin/chromium",
  "/usr/bin/chromium-browser",
  process.env.CHROME_BIN,
].filter(Boolean);

const USAGE = [
  "usage: node scripts/test/opt-benchmark.mjs [options]",
  "  --json                       print the full report JSON on stdout (logs go to stderr)",
  "  --out <tmp/opt-bench/x.json> explicit report path (must stay inside tmp/)",
  "  --repeats <n>                single-formula repeats (default 5, min 3)",
  "  --cold-repeats <n>           fresh-process cold-start samples (default 3, min 3)",
  "  --tex-repeats <n>            TeX function-level repeats (default 10)",
  "  --brotli-quality <0..11>     local brotli quality (default 9)",
  "  --tex-dir <dir>              directory holding katex/temml node_modules (default tmp/opt-bench-tex)",
  "  --skip-tex                   skip the TeX baseline suite",
  "  --skip-dom                   skip the headless-Chrome DOM/layout suite",
  "  --skip-compression           skip gzip/brotli measurement (size raw bytes only)",
  "  --help                       print this help without loading the engine",
  "internal: --child cold-start  used by the parent for fresh-process cold start",
].join("\n");

class UsageError extends Error {
  constructor(message) {
    super(message);
    this.name = "UsageError";
  }
}

function describeError(error) {
  return error instanceof Error ? error.message : String(error);
}

function log(message) {
  console.error(`[opt-bench] ${message}`);
}

function readModelName() {
  try {
    const text = readFileSync("/proc/cpuinfo", "utf8");
    const match = /^model name\s*:\s*(.+)$/m.exec(text);
    return match === null ? null : match[1].trim();
  } catch {
    return null;
  }
}

function readGitHead() {
  try {
    const head = readFileSync(join(REPOSITORY_ROOT, ".git", "HEAD"), "utf8").trim();
    if (head.startsWith("ref: ")) {
      const ref = head.slice(5);
      const refPath = join(REPOSITORY_ROOT, ".git", ref);
      return readFileSync(refPath, "utf8").trim();
    }
    return head;
  } catch {
    return null;
  }
}

function collectEnvironment() {
  const cpuModel = readModelName();
  const cpuCount = (() => {
    try {
      return readFileSync("/proc/cpuinfo", "utf8").split("\n").filter((line) => line.startsWith("processor")).length;
    } catch {
      return null;
    }
  })();
  return {
    node: process.version,
    v8: process.versions.v8,
    platform: process.platform,
    arch: process.arch,
    kernel: (() => {
      try {
        return readFileSync("/proc/sys/kernel/osrelease", "utf8").trim();
      } catch {
        return null;
      }
    })(),
    cpuModel,
    cpuCount,
    totalMemoryBytes: (() => {
      try {
        const text = readFileSync("/proc/meminfo", "utf8");
        const match = /^MemTotal:\s*(\d+) kB$/m.exec(text);
        return match === null ? null : Number(match[1]) * 1024;
      } catch {
        return null;
      }
    })(),
    gitHead: readGitHead(),
    typstPackageVersion: TYPST_PACKAGE_VERSION,
    timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
  };
}

// ---------------------------------------------------------------------------
// CLI
// ---------------------------------------------------------------------------

function requireValue(argv, index, name) {
  const value = argv[index + 1];
  if (value === undefined || value.startsWith("--")) throw new UsageError(`${name} requires a value`);
  return value;
}

function readInteger(value, name, minimum, maximum) {
  if (!/^(?:0|[1-9][0-9]*)$/.test(value)) throw new UsageError(`${name} must be a decimal integer`);
  const parsed = Number(value);
  if (!Number.isSafeInteger(parsed) || parsed < minimum || parsed > maximum) {
    throw new UsageError(`${name} must be between ${minimum} and ${maximum}`);
  }
  return parsed;
}

function describeOutProblem(value) {
  if (typeof value !== "string" || value.length === 0) return "must be a non-empty string";
  if (isAbsolute(value)) return "must be relative to the repository";
  if (value.includes("\\") || value.includes("\0")) return "must be a forward-slash relative path";
  const segments = value.split("/");
  if (segments.length < 3 || segments[0] !== "tmp" || segments[1] !== "opt-bench") {
    return "must be a file under tmp/opt-bench/";
  }
  if (!value.endsWith(".json")) return "must end with .json";
  if (segments.some((segment) => segment.length === 0 || segment === "." || segment === "..")) {
    return "must not contain empty, '.' or '..' segments";
  }
  return null;
}

export function parseArguments(argv) {
  const options = { ...DEFAULTS };
  let help = false;
  for (let index = 0; index < argv.length; index += 1) {
    const argument = argv[index];
    if (argument === "--help" || argument === "-h") help = true;
    else if (argument === "--json") options.json = true;
    else if (argument === "--skip-tex") options.skipTex = true;
    else if (argument === "--skip-dom") options.skipDom = true;
    else if (argument === "--skip-compression") options.skipCompression = true;
    else if (argument === "--repeats") options.repeats = readInteger(requireValue(argv, index, argument), argument, 3, 100), (index += 1);
    else if (argument === "--cold-repeats") options.coldRepeats = readInteger(requireValue(argv, index, argument), argument, 3, 10), (index += 1);
    else if (argument === "--tex-repeats") options.texRepeats = readInteger(requireValue(argv, index, argument), argument, 3, 200), (index += 1);
    else if (argument === "--brotli-quality") options.brotliQuality = readInteger(requireValue(argv, index, argument), argument, 0, 11), (index += 1);
    else if (argument === "--tex-dir") options.texDir = resolve(requireValue(argv, index, argument)), (index += 1);
    else if (argument === "--out") {
      const value = requireValue(argv, index, argument);
      const problem = describeOutProblem(value);
      if (problem !== null) throw new UsageError(`--out ${problem}`);
      options.out = resolve(REPOSITORY_ROOT, value);
      index += 1;
    } else if (argument === "--child") {
      const mode = requireValue(argv, index, argument);
      if (mode !== "cold-start") throw new UsageError(`--child must be "cold-start"`);
      options.child = mode;
      index += 1;
    } else throw new UsageError(`unknown argument: ${argument}`);
  }
  return { options, help };
}

// ---------------------------------------------------------------------------
// Size / transfer suite
// ---------------------------------------------------------------------------

async function walkFiles(directory) {
  const found = [];
  const entries = await readdir(directory, { withFileTypes: true });
  for (const entry of entries) {
    const entryPath = join(directory, entry.name);
    if (entry.isDirectory()) found.push(...(await walkFiles(entryPath)));
    else if (entry.isFile()) found.push(entryPath);
  }
  return found;
}

async function loadCompressionCache(cachePath) {
  try {
    const parsed = JSON.parse(await readFile(cachePath, "utf8"));
    if (parsed !== null && typeof parsed === "object" && parsed.entries !== null && typeof parsed.entries === "object") {
      return parsed;
    }
  } catch {
    // missing or corrupt cache is not an error
  }
  return { schema: "opt-bench-compression-cache/v1", entries: {} };
}

function compressBytes(buffer, { brotliQuality, gzipLevel }) {
  const startedAt = performance.now();
  const gzipBytes = gzipSync(buffer, { level: gzipLevel }).byteLength;
  const gzipMs = performance.now() - startedAt;
  const brotliStartedAt = performance.now();
  const brotliBytes = brotliCompressSync(buffer, {
    params: { [zlibConstants.BROTLI_PARAM_QUALITY]: brotliQuality },
  }).byteLength;
  const brotliMs = performance.now() - brotliStartedAt;
  return { gzipBytes, brotliBytes, gzipMs, brotliMs };
}

async function describeFileCompression(filePath, cache, options) {
  const info = await stat(filePath);
  const key = `${filePath}|${info.size}|${Math.round(info.mtimeMs)}|b${options.brotliQuality}|g${options.gzipLevel}`;
  const cached = cache.entries[key];
  if (cached !== undefined && cached.size === info.size) return { ...cached, cached: true };
  const buffer = await readFile(filePath);
  const compressed = compressBytes(buffer, options);
  const record = { size: info.size, ...compressed, cached: false };
  cache.entries[key] = record;
  return record;
}

async function runSizeSuite(options) {
  const suite = {
    status: "ok",
    definitions: {
      installBytes: "bytes of a local build artifact tree (dist/) and the packaged zip (package.zip)",
      firstTransfer: "sum over public/wasm + public/fonts of local gzip/brotli sizes; not a CDN or HTTP/2 number",
      compression: `node:zlib gzip level ${options.gzipLevel} / brotli quality ${options.brotliQuality} of the exact pinned bytes`,
    },
    assets: null,
    install: null,
    firstTransfer: null,
    hostBundles: null,
    errors: [],
  };
  const compressionCache = await loadCompressionCache(join(OPT_BENCH_TMP, "compression-cache.json"));
  const manifest = await loadManifest();
  const groups = { "public/wasm": [], "public/fonts": [] };
  for (const asset of manifest.assets) {
    const groupKey = asset.path.startsWith("wasm/") ? "public/wasm" : "public/fonts";
    const filePath = join(PUBLIC_ROOT, ...asset.path.split("/"));
    let compression = null;
    if (!options.skipCompression) compression = await describeFileCompression(filePath, compressionCache, options);
    groups[groupKey].push({
      path: asset.path,
      sizeBytes: asset.size,
      sha256: asset.sha256,
      gzipBytes: compression === null ? null : compression.gzipBytes,
      brotliBytes: compression === null ? null : compression.brotliBytes,
      compressionCached: compression === null ? null : compression.cached,
    });
  }
  suite.assets = {
    lockedAssets: manifest.assets.length,
    lockedTotalBytes: manifest.totalBytes,
    wasm: groups["public/wasm"],
    fonts: groups["public/fonts"],
    fontCount: groups["public/fonts"].length,
    wasmBytes: groups["public/wasm"].reduce((total, file) => total + file.sizeBytes, 0),
    fontBytes: groups["public/fonts"].reduce((total, file) => total + file.sizeBytes, 0),
  };
  suite.firstTransfer = {
    groups: Object.fromEntries(
      Object.entries(groups).map(([groupKey, files]) => [
        groupKey,
        {
          files: files.length,
          rawBytes: files.reduce((total, file) => total + file.sizeBytes, 0),
          gzipBytes: options.skipCompression ? null : files.reduce((total, file) => total + file.gzipBytes, 0),
          brotliBytes: options.skipCompression ? null : files.reduce((total, file) => total + file.brotliBytes, 0),
          maxFile: files.reduce((worst, file) => (worst === null || file.sizeBytes > worst.sizeBytes ? file : worst), null),
        },
      ]),
    ),
    total: {
      rawBytes: suite.assets.wasmBytes + suite.assets.fontBytes,
      gzipBytes: options.skipCompression ? null : suite.assets.wasm.concat(suite.assets.fonts).reduce((total, file) => total + file.gzipBytes, 0),
      brotliBytes: options.skipCompression ? null : suite.assets.wasm.concat(suite.assets.fonts).reduce((total, file) => total + file.brotliBytes, 0),
    },
  };
  const distDirectory = join(REPOSITORY_ROOT, "dist");
  try {
    const distFiles = await walkFiles(distDirectory);
    let distBytes = 0;
    for (const filePath of distFiles) distBytes += (await stat(filePath)).size;
    suite.install = { distPresent: true, distFiles: distFiles.length, distBytes };
  } catch {
    suite.install = { distPresent: false, distFiles: 0, distBytes: null };
  }
  try {
    const zipInfo = await stat(join(REPOSITORY_ROOT, "package.zip"));
    suite.install.packageZip = { present: true, bytes: zipInfo.size };
  } catch {
    suite.install.packageZip = { present: false, bytes: null };
  }
  const bundles = {};
  for (const bundlePath of ["dist/index.js", "dist/typst-worker.mjs"]) {
    const filePath = join(REPOSITORY_ROOT, ...bundlePath.split("/"));
    try {
      const info = await stat(filePath);
      let compression = null;
      if (!options.skipCompression) compression = await describeFileCompression(filePath, compressionCache, options);
      bundles[bundlePath] = {
        bytes: info.size,
        gzipBytes: compression === null ? null : compression.gzipBytes,
        brotliBytes: compression === null ? null : compression.brotliBytes,
      };
    } catch {
      bundles[bundlePath] = null;
    }
  }
  suite.hostBundles = bundles;
  if (!options.skipCompression) {
    await writeFile(join(OPT_BENCH_TMP, "compression-cache.json"), JSON.stringify(compressionCache, null, 2));
  }
  return suite;
}

// ---------------------------------------------------------------------------
// Cold start (fresh process per sample)
// ---------------------------------------------------------------------------

async function runColdStartChild() {
  const startedAt = performance.now();
  const assets = await loadPinnedAssetBytes({ verify: true });
  const bytesReadyMs = performance.now() - startedAt;
  const engine = await createEngine(assets);
  const readyMs = performance.now() - startedAt;
  const rssAfterReady = process.memoryUsage();
  const first = await compileOne(
    engine,
    renderMathSource("frac(1, 2) + frac(a + b, c - d)"),
    "/opt-bench/cold/first.typ",
  );
  const rssAfterFirstCompile = process.memoryUsage();
  const result = {
    ok: first.status === "success",
    readyMs,
    bytesReadyMs,
    assetReadMs: assets.readMs,
    assetVerifyMs: assets.verifyMs,
    engineInitMs: engine.engineInitMs,
    moduleImportMs: engine.moduleImportMs,
    compilerInitMs: engine.compilerInitMs,
    rendererInitMs: engine.rendererInitMs,
    compilerWasmBytes: assets.compilerWasmBytes,
    rendererWasmBytes: assets.rendererWasmBytes,
    wasmBytes: assets.wasmBytes,
    fontBytes: assets.fontBytes,
    fontCount: assets.fontCount,
    totalAssetBytes: assets.totalBytes,
    compilerWasmSha256: assets.compilerWasmSha256,
    fontManifestSha256: sha256Hex(JSON.stringify(assets.fontManifest)),
    firstCompileMs: first.compileMs,
    firstRenderMs: first.renderMs,
    firstTotalMs: first.totalMs,
    firstSvgBytes: first.svgBytes,
    firstFailure: first.failure,
    rssAfterReadyBytes: rssAfterReady.rss,
    heapUsedAfterReadyBytes: rssAfterReady.heapUsed,
    rssAfterFirstCompileBytes: rssAfterFirstCompile.rss,
    childUptimeAtReadyMs: null,
    processUptimeMs: process.uptime() * 1000,
  };
  result.childUptimeAtReadyMs = null;
  console.log(`${CHILD_SENTINEL}${JSON.stringify(result)}`);
}

async function runColdStartSuite(options) {
  const suite = {
    status: "ok",
    definitions: {
      unit: "one fresh OS process per sample; no module cache and no warm WASM instance is reused",
      ready: "compiler.init + renderer.init resolved: both WASM modules compiled/instantiated and all 23 pinned fonts registered",
      readyMs: "child harness entry -> ready; excludes Node boot (use childWallMs to include it)",
      childWallMs: "parent-measured spawn -> process exit; includes Node boot, script import, asset read+verify, ready and one first compile",
      firstCompile: "compile+SVG render of a simple fraction immediately after ready; reported separately, not part of readyMs",
    },
    samples: [],
    aggregate: {},
    errors: [],
  };
  const scriptPath = fileURLToPath(import.meta.url);
  for (let index = 1; index <= options.coldRepeats; index += 1) {
    const startedAt = performance.now();
    const child = spawn(process.execPath, [scriptPath, "--child", "cold-start"], {
      cwd: REPOSITORY_ROOT,
      stdio: ["ignore", "pipe", "pipe"],
      env: { ...process.env, NO_COLOR: "1" },
    });
    let stdout = "";
    let stderr = "";
    child.stdout.setEncoding("utf8");
    child.stderr.setEncoding("utf8");
    child.stdout.on("data", (chunk) => {
      stdout += chunk;
    });
    child.stderr.on("data", (chunk) => {
      stderr += chunk;
    });
    const exitCode = await new Promise((settle) => {
      const timer = setTimeout(() => {
        child.kill("SIGKILL");
        settle({ code: null, timedOut: true });
      }, 180_000);
      child.on("close", (code) => {
        clearTimeout(timer);
        settle({ code, timedOut: false });
      });
    });
    const wallMs = performance.now() - startedAt;
    const line = stdout.split("\n").find((candidate) => candidate.startsWith(CHILD_SENTINEL));
    const record = {
      sampleIndex: index,
      childWallMs: wallMs,
      exitCode: exitCode.code,
      timedOut: exitCode.timedOut,
      ready: false,
      payload: null,
      stderrTail: stderr.trim().split("\n").slice(-4).join("\n"),
    };
    if (line !== undefined) {
      try {
        record.payload = JSON.parse(line.slice(CHILD_SENTINEL.length));
        record.ready = record.payload.ok === true;
      } catch (error) {
        record.parseError = describeError(error);
      }
    }
    suite.samples.push(record);
    log(`cold start ${index}/${options.coldRepeats}: wall=${wallMs.toFixed(0)}ms ready=${record.payload === null ? "?" : record.payload.readyMs.toFixed(0)}ms first=${record.payload === null ? "?" : record.payload.firstCompileMs.toFixed(1)}ms`);
    if (!record.ready) suite.errors.push(`sample ${index} did not reach ready`);
  }
  const payloads = suite.samples.filter((sample) => sample.payload !== null).map((sample) => sample.payload);
  suite.aggregate = {
    samples: suite.samples.length,
    ready: suite.samples.filter((sample) => sample.ready).length,
    childWall: summarizeSamples(suite.samples.map((sample) => sample.childWallMs)),
    readyMs: summarizeSamples(payloads.map((payload) => payload.readyMs)),
    assetReadMs: summarizeSamples(payloads.map((payload) => payload.assetReadMs)),
    assetVerifyMs: summarizeSamples(payloads.map((payload) => payload.assetVerifyMs)),
    engineInitMs: summarizeSamples(payloads.map((payload) => payload.engineInitMs)),
    compilerInitMs: summarizeSamples(payloads.map((payload) => payload.compilerInitMs)),
    rendererInitMs: summarizeSamples(payloads.map((payload) => payload.rendererInitMs)),
    firstCompileMs: summarizeSamples(payloads.map((payload) => payload.firstCompileMs)),
    firstTotalMs: summarizeSamples(payloads.map((payload) => payload.firstTotalMs)),
  };
  if (suite.errors.length > 0) suite.status = "failed";
  return suite;
}

// ---------------------------------------------------------------------------
// Engine warm-up + single formula
// ---------------------------------------------------------------------------

async function runSingleSuite(engine, options) {
  const suite = {
    status: "ok",
    definitions: {
      timing: "warm engine; per sample = addSource + compile(vector, diagnostics full) + renderSvg + unmapShadow",
      excluded: "asset read/verify and compiler/renderer init are excluded; 3 warm-up compiles are discarded before sampling",
      samples: `each fixture repeated ${options.repeats}x sequentially in one process`,
      expectedClass: "declared target class for the future light path; no light-path gating is implemented in this baseline, so every fixture runs the full WASM compiler",
    },
    fixtures: [],
    warmup: null,
    errors: [],
  };
  const warmupStartedAt = performance.now();
  const warmupSamples = [];
  for (let index = 0; index < 3; index += 1) {
    const record = await compileOne(
      engine,
      renderMathSource(index % 2 === 0 ? "frac(1, 2) + a^2" : "mat(1, 2; 3, 4)"),
      `/opt-bench/warmup/${index}.typ`,
    );
    warmupSamples.push(record.totalMs);
  }
  suite.warmup = { compiles: warmupSamples.length, totalMs: performance.now() - warmupStartedAt, samples: warmupSamples, discarded: true };
  for (const fixture of TYPST_FIXTURES) {
    const sourceText = fixture.mode === "raw" ? fixture.source : renderMathSource(fixture.source);
    const repeats = fixture.throughputEligible ? options.repeats : 1;
    const records = [];
    for (let repeat = 1; repeat <= repeats; repeat += 1) {
      const record = await compileOne(
        engine,
        sourceText,
        `/opt-bench/single/${fixture.id}/${repeat}.typ`,
        { captureSvg: true },
      );
      record.repeat = repeat;
      records.push(record);
    }
    const compiled = records.filter((record) => record.status === "success");
    const entry = {
      id: fixture.id,
      engineIntent: fixture.engineIntent,
      expectedClass: fixture.expectedClass,
      display: fixture.display,
      mode: fixture.mode,
      throughputEligible: fixture.throughputEligible,
      tags: fixture.tags,
      mathSource: fixture.source,
      templateSource: fixture.mode === "raw" ? fixture.source : renderMathSource(fixture.source),
      sourceBytes: Buffer.byteLength(sourceText),
      templateSha256: sha256Hex(sourceText),
      repeats,
      status: compiled.length === records.length ? "success" : "error",
      samples: records.map((record) => ({
        repeat: record.repeat,
        status: record.status,
        compileMs: record.compileMs,
        renderMs: record.renderMs,
        totalMs: record.totalMs,
        svgBytes: record.svgBytes,
        svgSha256: record.svgSha256,
        failure: record.failure,
        diagnostics: record.diagnostics,
      })),
      summary: summarizeOutcomes(records),
      svgText: compiled.length === records.length && compiled.length > 0 ? compiled[0].svgText : null,
      expectedGateError: fixture.id === "typst-scr-gate",
    };
    if (fixture.id === "typst-scr-gate") {
      entry.gate = {
        note: "compatibility gate probe; intentionally excluded from throughput statistics",
        observed: entry.samples[0].status,
        diagnostics: entry.samples[0].diagnostics,
      };
    }
    if (entry.status !== "success" && !entry.expectedGateError) suite.errors.push(`${fixture.id}: ${entry.samples.find((sample) => sample.status !== "success").failure}`);
    suite.fixtures.push(entry);
  }
  if (suite.errors.length > 0) suite.status = "failed";
  return suite;
}

// ---------------------------------------------------------------------------
// Batch suites (dedupe vs no dedupe)
// ---------------------------------------------------------------------------

async function runBatch(engine, corpus, { repeats = 1 } = {}) {
  const dedupeStartedAt = performance.now();
  const cache = new Map();
  const dedupeCaseSamples = [];
  const missCompileSamples = [];
  const hitSamples = [];
  let compiled = 0;
  let hits = 0;
  let errors = 0;
  const failures = [];
  for (const entry of corpus.entries) {
    const sourceSha = sha256Hex(entry.templateSource);
    const caseStartedAt = performance.now();
    const cached = cache.get(sourceSha);
    if (cached === undefined) {
      const record = await compileOne(engine, entry.templateSource, `/opt-bench/batch/${corpus.family}/${entry.caseId}.typ`);
      compiled += 1;
      if (record.status === "success") {
        cache.set(sourceSha, { svgBytes: record.svgBytes, compileMs: record.compileMs });
        missCompileSamples.push(record.compileMs);
      } else {
        errors += 1;
        if (failures.length < 5) failures.push({ caseId: entry.caseId, failure: record.failure });
      }
    } else {
      hits += 1;
    }
    const caseMs = performance.now() - caseStartedAt;
    dedupeCaseSamples.push(caseMs);
    if (cached !== undefined) hitSamples.push(caseMs);
  }
  const dedupeTotalMs = performance.now() - dedupeStartedAt;

  const noDedupeStartedAt = performance.now();
  const noDedupeSamples = [];
  const noDedupeCompileSamples = [];
  let noDedupeErrors = 0;
  for (const entry of corpus.entries) {
    const caseStartedAt = performance.now();
    const record = await compileOne(engine, entry.templateSource, `/opt-bench/batch-nodedupe/${corpus.family}/${entry.caseId}.typ`);
    noDedupeSamples.push(performance.now() - caseStartedAt);
    if (record.status === "success") noDedupeCompileSamples.push(record.compileMs);
    else noDedupeErrors += 1;
  }
  const noDedupeTotalMs = performance.now() - noDedupeStartedAt;

  return {
    family: corpus.family,
    requestedCases: corpus.count,
    uniqueSources: corpus.uniqueCount,
    sourceBytes: corpus.totalSourceBytes,
    dedupe: {
      definition: "function-level Map keyed by sha256(template source); the real service keys artifact/v1 by full compile-context key, which is equivalent here because only the source varies",
      compiled,
      cacheHits: hits,
      hitRate: corpus.count === 0 ? null : hits / corpus.count,
      errors,
      wallMs: dedupeTotalMs,
      effectiveCasesPerSecond: dedupeTotalMs === 0 ? null : corpus.count / (dedupeTotalMs / 1000),
      compiledCasesPerSecond: dedupeTotalMs === 0 ? null : compiled / (dedupeTotalMs / 1000),
      caseLatency: summarizeSamples(dedupeCaseSamples),
      missCompileLatency: summarizeSamples(missCompileSamples),
      hitLatency: summarizeSamples(hitSamples),
      failures,
    },
    noDedupe: {
      definition: "same order, every entry compiled even when the source repeats",
      compiled: corpus.count,
      errors: noDedupeErrors,
      wallMs: noDedupeTotalMs,
      casesPerSecond: noDedupeTotalMs === 0 ? null : corpus.count / (noDedupeTotalMs / 1000),
      caseLatency: summarizeSamples(noDedupeSamples),
      compileLatency: summarizeSamples(noDedupeCompileSamples),
    },
    speedup: noDedupeTotalMs === 0 ? null : noDedupeTotalMs / dedupeTotalMs,
  };
}

async function runBatchSuite(engine) {
  const suite = { status: "ok", definitions: {}, corpora: [], errors: [] };
  suite.definitions = {
    dedupe: "source-level dedupe pass first, then a no-dedupe pass of the same corpus for the comparison ratio",
    corpus: "deterministic: unique sources are generated from fixed variation functions and repeated round-robin; no randomness",
    comparability: "do not mix dedupe and no-dedupe numbers; both are reported for every corpus",
  };
  for (const spec of BATCH_SPECS) {
    const corpus = spec.factory({ count: spec.count, uniqueCount: spec.uniqueCount });
    log(`batch ${spec.label}: ${corpus.count} cases / ${corpus.uniqueCount} unique sources`);
    const result = await runBatch(engine, corpus);
    result.label = spec.label;
    if (result.dedupe.errors > 0 || result.noDedupe.errors > 0) {
      suite.errors.push(`${spec.label} had compile errors`);
      suite.status = "failed";
    }
    suite.corpora.push(result);
  }
  return suite;
}

// ---------------------------------------------------------------------------
// Cache suite (function-level model of the service artifact cache)
// ---------------------------------------------------------------------------

async function loadCacheModule() {
  try {
    const module = await import(pathToFileURL(join(REPOSITORY_ROOT, "src", "renderer", "cache.ts")).href);
    if (typeof module.createCompileContextKey === "function" && typeof module.StringLruCache === "function") {
      return { module, source: "src/renderer/cache.ts (Node type stripping)", fallback: false };
    }
  } catch {
    // fall through to the local model
  }
  return { module: null, source: "local fallback map (src/renderer/cache.ts not importable)", fallback: true };
}

function createFallbackCache(maxEntries, maxBytes) {
  const entries = new Map();
  let bytes = 0;
  return {
    get size() {
      return entries.size;
    },
    get bytes() {
      return bytes;
    },
    get(key) {
      const value = entries.get(key);
      if (value === undefined) return undefined;
      entries.delete(key);
      entries.set(key, value);
      return value;
    },
    set(key, value) {
      const entryBytes = Buffer.byteLength(key) + Buffer.byteLength(value);
      if (entryBytes > maxBytes) return false;
      const existing = entries.get(key);
      if (existing !== undefined) bytes -= Buffer.byteLength(key) + Buffer.byteLength(existing);
      entries.set(key, value);
      bytes += entryBytes;
      while (entries.size > maxEntries) {
        const oldest = entries.keys().next().value;
        bytes -= Buffer.byteLength(oldest) + Buffer.byteLength(entries.get(oldest));
        entries.delete(oldest);
      }
      return true;
    },
  };
}

async function runCacheSuite(engine, assets) {
  const suite = {
    status: "ok",
    definitions: {
      level: "function-level, in-process model of src/typst/worker-service.ts artifacts cache; NOT a Worker IPC measurement",
      store: "StringLruCache(maxEntries=512, maxBytes=8 MiB) keyed by createCompileContextKey(context), value = JSON string of the SVG result",
      cold: "key build + compile + SVG render + JSON.stringify + LRU set",
      hot: "key build + LRU get + JSON.parse of the cached JSON string",
      excluded: "asset digests / resource verification / postMessage serialization are not modelled",
    },
    source: null,
    cold: null,
    hot: null,
    cacheStats: null,
    errors: [],
  };
  const cacheModule = await loadCacheModule();
  suite.source = cacheModule.source;
  const lru = cacheModule.fallback
    ? createFallbackCache(512, 8 * 1024 * 1024)
    : new cacheModule.module.StringLruCache({ maxEntries: 512, maxBytes: 8 * 1024 * 1024 });
  const corpus = createMixedCorpus({ count: 50, uniqueCount: 50 });
  const fontDigest = sha256Hex(JSON.stringify(assets.fontManifest));
  const buildKey = (source) => {
    const context = {
      source,
      display: "block",
      mode: "math",
      engineDigest: assets.compilerWasmSha256,
      fontDigest,
      presetDigest: "opt-bench/no-preset",
      postprocessVersion: "opt-bench/v1",
    };
    return cacheModule.fallback
      ? `fallback/v1:${sha256Hex(JSON.stringify(context))}`
      : cacheModule.module.createCompileContextKey(context);
  };
  const keys = [];
  const coldSamples = [];
  for (const entry of corpus.entries) {
    const keyStartedAt = performance.now();
    const key = buildKey(entry.mathSource);
    const keyMs = performance.now() - keyStartedAt;
    const compileRecord = await compileOne(engine, entry.templateSource, `/opt-bench/cache/${entry.caseId}.typ`, { captureSvg: true });
    if (compileRecord.status !== "success") {
      suite.errors.push(`${entry.caseId}: ${compileRecord.failure}`);
      continue;
    }
    const artifact = JSON.stringify({
      format: "svg",
      svg: compileRecord.svgText,
      svgBytes: compileRecord.svgBytes,
      diagnostics: [],
      timings: { compileMs: compileRecord.compileMs, renderMs: compileRecord.renderMs },
    });
    const setStartedAt = performance.now();
    lru.set(key, artifact);
    const setMs = performance.now() - setStartedAt;
    keys.push({ key, artifactBytes: Buffer.byteLength(artifact), sourceKey: entry.sourceKey });
    coldSamples.push({
      caseId: entry.caseId,
      keyMs,
      compileMs: compileRecord.compileMs,
      renderMs: compileRecord.renderMs,
      artifactBytes: Buffer.byteLength(artifact),
      setMs,
      totalMs: keyMs + compileRecord.compileMs + compileRecord.renderMs + setMs,
    });
  }
  const hotSamples = [];
  for (let round = 1; round <= 3; round += 1) {
    for (const entry of keys) {
      const startedAt = performance.now();
      const rebuiltKey = entry.key;
      const cached = lru.get(rebuiltKey);
      let parseMs = 0;
      if (cached !== undefined) {
        const parseStartedAt = performance.now();
        JSON.parse(cached);
        parseMs = performance.now() - parseStartedAt;
      }
      hotSamples.push({ round, lookupMs: performance.now() - startedAt, parseMs, hit: cached !== undefined });
    }
  }
  suite.cold = {
    uniqueSources: corpus.count,
    summarize: summarizeSamples(coldSamples.map((sample) => sample.totalMs)),
    samples: coldSamples,
  };
  suite.hot = {
    samples: hotSamples.length,
    hits: hotSamples.filter((sample) => sample.hit).length,
    hitRate: hotSamples.length === 0 ? null : hotSamples.filter((sample) => sample.hit).length / hotSamples.length,
    latency: summarizeSamples(hotSamples.map((sample) => sample.lookupMs)),
    parseLatency: summarizeSamples(hotSamples.map((sample) => sample.parseMs)),
    samples: hotSamples,
  };
  suite.cacheStats = { size: lru.size, bytes: lru.bytes, maxEntries: 512, maxBytes: 8 * 1024 * 1024 };
  if (suite.errors.length > 0) suite.status = "failed";
  return suite;
}

// ---------------------------------------------------------------------------
// Repeated edits to one slot
// ---------------------------------------------------------------------------

async function runEditSuite(engine, assets) {
  const suite = {
    status: "ok",
    definitions: {
      sequence: "one formula slot edited 20 times in a row; source changes every step so the context key changes and every step is a cache miss by design",
      timing: "per step: key build + compile + SVG render + unmapShadow; the virtual path stays the same",
      excluded: "asset load and engine init",
    },
    samples: [],
    summary: null,
    cacheHits: 0,
    errors: [],
  };
  const entries = createEditSequence();
  const fontDigest = sha256Hex(JSON.stringify(assets.fontManifest));
  let cacheModule = null;
  try {
    cacheModule = await import(pathToFileURL(join(REPOSITORY_ROOT, "src", "renderer", "cache.ts")).href);
  } catch {
    cacheModule = null;
  }
  const seenKeys = new Set();
  for (const entry of entries) {
    const startedAt = performance.now();
    let keyMs = 0;
    if (cacheModule !== null) {
      const keyStartedAt = performance.now();
      const key = cacheModule.createCompileContextKey({
        source: entry.mathSource,
        display: "block",
        mode: "math",
        engineDigest: assets.compilerWasmSha256,
        fontDigest,
        postprocessVersion: "opt-bench/v1",
      });
      keyMs = performance.now() - keyStartedAt;
      if (seenKeys.has(key)) suite.cacheHits += 1;
      seenKeys.add(key);
    }
    const record = await compileOne(engine, entry.templateSource, "/opt-bench/edit/formula.typ");
    suite.samples.push({
      step: entry.step,
      status: record.status,
      keyMs,
      compileMs: record.compileMs,
      renderMs: record.renderMs,
      totalMs: performance.now() - startedAt,
      svgBytes: record.svgBytes,
      rss: process.memoryUsage().rss,
      failure: record.failure,
    });
    if (record.status !== "success") suite.errors.push(`step ${entry.step}: ${record.failure}`);
  }
  const totals = suite.samples.map((sample) => sample.totalMs);
  const firstHalf = totals.slice(0, Math.floor(totals.length / 2));
  const secondHalf = totals.slice(Math.floor(totals.length / 2));
  suite.summary = {
    steps: suite.samples.length,
    latency: summarizeSamples(totals),
    firstHalfMeanMs: firstHalf.reduce((total, value) => total + value, 0) / firstHalf.length,
    secondHalfMeanMs: secondHalf.reduce((total, value) => total + value, 0) / secondHalf.length,
    driftRatio: secondHalf.reduce((total, value) => total + value, 0) / firstHalf.reduce((total, value) => total + value, 0),
    errors: suite.errors.length,
  };
  if (suite.errors.length > 0) suite.status = "failed";
  return suite;
}

// ---------------------------------------------------------------------------
// Memory sampling
// ---------------------------------------------------------------------------

function startMemorySampler(intervalMs = 25) {
  const state = {
    intervalMs,
    sampleCount: 0,
    peaks: { rss: 0, heapUsed: 0, heapTotal: 0, external: 0, arrayBuffers: 0 },
    firstSample: null,
    lastSample: null,
    startedAt: performance.now(),
  };
  const timer = setInterval(() => {
    const usage = process.memoryUsage();
    state.sampleCount += 1;
    if (state.firstSample === null) state.firstSample = { ...usage, atMs: performance.now() - state.startedAt };
    state.lastSample = { ...usage, atMs: performance.now() - state.startedAt };
    for (const key of ["rss", "heapUsed", "heapTotal", "external", "arrayBuffers"]) {
      if (usage[key] > state.peaks[key]) state.peaks[key] = usage[key];
    }
  }, intervalMs);
  return {
    stop() {
      clearInterval(timer);
      return {
        intervalMs: state.intervalMs,
        sampleCount: state.sampleCount,
        durationMs: performance.now() - state.startedAt,
        peaks: state.peaks,
        firstSample: state.firstSample,
        lastSample: state.lastSample,
        guaranteedPeak: false,
        note: "process.memoryUsage() polling cannot see a peak between samples and is Node-side only; not comparable to browser heap measurement",
      };
    },
  };
}

function snapshotMemory(phase) {
  const usage = process.memoryUsage();
  return {
    phase,
    rss: usage.rss,
    heapUsed: usage.heapUsed,
    heapTotal: usage.heapTotal,
    external: usage.external,
    arrayBuffers: usage.arrayBuffers,
    atMs: performance.now(),
  };
}

// ---------------------------------------------------------------------------
// TeX baseline (function-level)
// ---------------------------------------------------------------------------

async function runTexSuite(options) {
  const suite = {
    status: "ok",
    definitions: {
      level: "function-level renderToString only: no DOM insertion, no browser layout, no font download, no first paint",
      comparableToTypst: false,
      whyNotComparable: "Typst numbers include WASM compile + render + SVG serialization inside Node; TeX numbers are a library call whose DOM/layout work happens later in a browser. Do not present them as one table of comparable end-to-end latency.",
      install: "katex@0.19.0 and temml@0.14.0 are installed only under tmp/opt-bench-tex and are never added to package.json",
      katexInProductionNodeModules: existsSync(join(REPOSITORY_ROOT, "node_modules", "katex")),
      displayModes: [true, false],
    },
    versions: null,
    modules: null,
    fixtures: [],
    outputs: {},
    errors: [],
  };
  const packageJsonPath = join(options.texDir, "package.json");
  if (!existsSync(packageJsonPath)) {
    suite.status = "unavailable";
    suite.errors.push(
      `missing ${relative(REPOSITORY_ROOT, packageJsonPath)}; run: npm install --prefix tmp/opt-bench-tex --no-save katex@0.19.0 temml@0.14.0`,
    );
    return suite;
  }
  const { createRequire } = await import("node:module");
  const requireFromTex = createRequire(packageJsonPath);
  const readVersion = async (packageName) => {
    try {
      const manifest = JSON.parse(await readFile(join(options.texDir, "node_modules", packageName, "package.json"), "utf8"));
      return manifest.version;
    } catch {
      return null;
    }
  };
  suite.versions = { katex: await readVersion("katex"), temml: await readVersion("temml") };
  const modules = { katex: null, mhchem: null, temml: null, requireMs: {} };
  try {
    const startedAt = performance.now();
    modules.katex = requireFromTex("katex");
    modules.requireMs.katex = performance.now() - startedAt;
  } catch (error) {
    suite.errors.push(`katex require failed: ${describeError(error)}`);
  }
  if (modules.katex !== null) {
    try {
      const startedAt = performance.now();
      requireFromTex("katex/contrib/mhchem");
      modules.mhchem = "loaded";
      modules.requireMs.mhchem = performance.now() - startedAt;
    } catch (error) {
      modules.mhchem = `unavailable: ${describeError(error)}`;
    }
  }
  try {
    const startedAt = performance.now();
    modules.temml = requireFromTex("temml");
    modules.requireMs.temml = performance.now() - startedAt;
  } catch (error) {
    suite.errors.push(`temml require failed: ${describeError(error)}`);
  }
  suite.modules = {
    katex: modules.katex === null ? null : { loaded: true, hasRenderToString: typeof modules.katex.renderToString === "function" },
    mhchem: modules.mhchem,
    temml: modules.temml === null ? null : { loaded: true, hasRenderToString: typeof modules.temml.renderToString === "function" },
    requireMs: modules.requireMs,
  };
  if (modules.katex === null || modules.temml === null) {
    suite.status = "failed";
    return suite;
  }
  const renderCase = (engineName, fixture, displayMode, repeats) => {
    const options_ = { displayMode, throwOnError: true, strict: "ignore" };
    if (fixture.macros !== undefined) options_.macros = fixture.macros;
    const render = (texSource) => {
      if (engineName === "katex") {
        const html = modules.katex.renderToString(texSource, { ...options_, output: "html" });
        if (typeof html !== "string" || !html.includes("katex")) throw new Error("katex returned unexpected output");
        return html;
      }
      const mathml = modules.temml.renderToString(texSource, options_);
      if (typeof mathml !== "string" || !mathml.includes("<math")) throw new Error("temml returned unexpected output");
      return mathml;
    };
    const record = {
      engine: engineName,
      fixtureId: fixture.id,
      displayMode,
      status: "error",
      coldFirstCallMs: null,
      samples: [],
      summary: null,
      outputBytes: null,
      outputSha256: null,
      failure: null,
    };
    try {
      for (let warmup = 0; warmup < 2; warmup += 1) render(fixture.source);
      const coldStartedAt = performance.now();
      const firstOutput = render(fixture.source);
      record.coldFirstCallMs = performance.now() - coldStartedAt;
      record.outputBytes = Buffer.byteLength(firstOutput);
      record.outputSha256 = sha256Hex(firstOutput);
      if (displayMode === true) suite.outputs[`${engineName}/${fixture.id}`] = firstOutput;
      for (let repeat = 1; repeat <= repeats; repeat += 1) {
        const startedAt = performance.now();
        const output = render(fixture.source);
        record.samples.push({ repeat, ms: performance.now() - startedAt, outputBytes: Buffer.byteLength(output) });
      }
      record.summary = summarizeSamples(record.samples.map((sample) => sample.ms));
      record.status = "success";
    } catch (error) {
      record.failure = describeError(error);
    }
    return record;
  };
  for (const fixture of TEX_FIXTURES) {
    for (const engineName of ["katex", "temml"]) {
      for (const displayMode of [true, false]) {
        const record = renderCase(engineName, fixture, displayMode, options.texRepeats);
        record.engineIntent = fixture.engineIntent;
        record.expectedClass = fixture.expectedClass;
        record.texSource = fixture.source;
        suite.fixtures.push(record);
        if (record.status !== "success") suite.errors.push(`${engineName}/${fixture.id}/display=${displayMode}: ${record.failure}`);
      }
    }
  }
  if (suite.fixtures.some((record) => record.status !== "success")) suite.status = "failed";
  return suite;
}

// ---------------------------------------------------------------------------
// DOM / layout suite (headless Chrome, real browser layout)
// ---------------------------------------------------------------------------

export function findChrome() {
  for (const candidate of CHROME_CANDIDATES) if (candidate !== undefined && existsSync(candidate)) return candidate;
  return null;
}

export function startStaticServer(roots) {
  const server = createServer(async (request, response) => {
    try {
      const url = new URL(request.url ?? "/", "http://127.0.0.1");
      const prefix = url.pathname.split("/")[1];
      const root = roots[prefix];
      if (root === undefined) {
        response.writeHead(404).end("not found");
        return;
      }
      const decoded = decodeURIComponent(url.pathname.split("/").slice(2).join("/"));
      const targetPath = resolve(root, decoded);
      const relativePath = relative(root, targetPath);
      if (relativePath.startsWith("..") || isAbsolute(relativePath)) {
        response.writeHead(403).end("forbidden");
        return;
      }
      const bytes = await readFile(targetPath);
      const extension = targetPath.slice(targetPath.lastIndexOf(".")).toLowerCase();
      const contentTypes = {
        ".html": "text/html; charset=utf-8",
        ".css": "text/css; charset=utf-8",
        ".js": "text/javascript; charset=utf-8",
        ".json": "application/json",
        ".svg": "image/svg+xml",
        ".woff": "font/woff",
        ".woff2": "font/woff2",
        ".ttf": "font/ttf",
        ".otf": "font/otf",
      };
      response.writeHead(200, {
        "content-type": contentTypes[extension] ?? "application/octet-stream",
        "cache-control": "no-store",
      });
      response.end(bytes);
    } catch (error) {
      response.writeHead(404).end(describeError(error));
    }
  });
  return new Promise((settle, fail) => {
    server.once("error", fail);
    server.listen(0, "127.0.0.1", () => {
      const address = server.address();
      settle({ server, port: address.port, url: `http://127.0.0.1:${address.port}` });
    });
  });
}

export async function launchChrome(chromePath, profileDir) {
  const port = 9600 + Math.floor(Math.random() * 300);
  const child = spawn(
    chromePath,
    [
      "--headless=new",
      "--no-sandbox",
      "--disable-gpu",
      "--disable-dev-shm-usage",
      "--hide-scrollbars",
      "--mute-audio",
      "--no-first-run",
      "--no-default-browser-check",
      "--force-device-scale-factor=1",
      `--user-data-dir=${profileDir}`,
      `--remote-debugging-port=${port}`,
      "about:blank",
    ],
    { stdio: ["ignore", "ignore", "pipe"] },
  );
  const startup = await new Promise((settle) => {
    let stderr = "";
    const timer = setTimeout(() => settle({ ok: false, error: `chrome did not print a DevTools endpoint in 20s: ${stderr.slice(-400)}` }), 20_000);
    child.stderr.setEncoding("utf8");
    child.stderr.on("data", (chunk) => {
      stderr += chunk;
      if (/DevTools listening on ws:\/\//.test(stderr)) {
        clearTimeout(timer);
        settle({ ok: true, port });
      }
    });
    child.on("exit", (code) => {
      clearTimeout(timer);
      settle({ ok: false, error: `chrome exited early with code ${code}: ${stderr.slice(-400)}` });
    });
  });
  return { child, ...startup };
}

export function connectCdp(webSocketUrl) {
  const socket = new WebSocket(webSocketUrl);
  let nextId = 1;
  const pending = new Map();
  socket.addEventListener("message", (event) => {
    const message = JSON.parse(event.data);
    if (message.id !== undefined && pending.has(message.id)) {
      const settle = pending.get(message.id);
      pending.delete(message.id);
      if (message.error !== undefined) settle.reject(new Error(message.error.message));
      else settle.resolve(message.result);
    }
  });
  const opened = new Promise((settle, fail) => {
    socket.addEventListener("open", settle, { once: true });
    socket.addEventListener("error", () => fail(new Error("CDP websocket error")), { once: true });
    setTimeout(() => fail(new Error("CDP websocket open timeout")), 15_000);
  });
  const send = (method, params = {}) =>
    new Promise((settle, fail) => {
      const id = nextId;
      nextId += 1;
      pending.set(id, { resolve: settle, reject: fail });
      socket.send(JSON.stringify({ id, method, params }));
    });
  return {
    opened,
    send,
    close() {
      try {
        socket.close();
      } catch {
        // already closed
      }
    },
  };
}

export async function evaluateUntilResult(cdp, pageUrl, { timeoutMs = 40_000, pollMs = 100 } = {}) {
  const deadline = performance.now() + timeoutMs;
  let lastError = null;
  while (performance.now() < deadline) {
    try {
      const evaluated = await cdp.send("Runtime.evaluate", {
        expression: "window.__optResult ? JSON.stringify(window.__optResult) : (window.__optError ? JSON.stringify({__error: window.__optError}) : null)",
        returnByValue: true,
        awaitPromise: false,
      });
      if (evaluated.exceptionDetails !== undefined) {
        lastError = evaluated.exceptionDetails.text ?? "evaluate exception";
      } else if (process.env.OPT_BENCH_DEBUG_CDP === "1") {
        log(`cdp debug ${pageUrl}: ${JSON.stringify(evaluated).slice(0, 300)}`);
      } else if (typeof evaluated.result?.value === "string") {
        const parsed = JSON.parse(evaluated.result.value);
        if (parsed !== null && parsed.__error !== undefined) throw new Error(`page script failed: ${parsed.__error}`);
        return parsed;
      }
    } catch (error) {
      if (String(error.message).includes("page script failed")) throw error;
      lastError = describeError(error);
    }
    await new Promise((settle) => setTimeout(settle, pollMs));
  }
  throw new Error(`timed out waiting for ${pageUrl}: ${lastError ?? "no result"}`);
}

function buildDomPage({ title, payloadItems, katexCssUrl, batchSize }) {
  const payload = Buffer.from(JSON.stringify({ items: payloadItems, batchSize }), "utf8").toString("base64");
  return `<!doctype html>
<html><head><meta charset="utf-8"><title>${title}</title>
${katexCssUrl === null ? "" : `<link rel="stylesheet" href="${katexCssUrl}">`}
<style>
  html,body{margin:0;padding:0;background:#fff;color:#000}
  body{font-family:serif;padding:24px}
  .opt-host{width:640px;margin:10px 0}
  .opt-batch .opt-host{margin:4px 0}
</style></head><body>
<div id="opt-batch" class="opt-batch"></div>
<pre id="opt-payload" style="display:none">${payload}</pre>
<script>
(async () => {
  try {
    const payload = JSON.parse(atob(document.getElementById('opt-payload').textContent));
    const out = { userAgent: navigator.userAgent, fontsReadyMs: null, items: [], batch: null, startedAt: performance.now() };
    const insertOne = async (item) => {
      const host = document.createElement('div');
      host.className = 'opt-host';
      const node = document.createElement('div');
      const parseStart = performance.now();
      node.innerHTML = item.html;
      const parseMs = performance.now() - parseStart;
      const insertStart = performance.now();
      host.appendChild(node);
      document.body.appendChild(host);
      const rect = host.getBoundingClientRect();
      const insertLayoutMs = performance.now() - insertStart;
      await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
      const frameWaitMs = performance.now() - insertStart - insertLayoutMs;
      return { id: item.id, parseMs, insertLayoutMs, frameWaitMs, width: rect.width, height: rect.height };
    };
    for (const item of payload.items) out.items.push(await insertOne(item));
    const fontsStart = performance.now();
    if (document.fonts && document.fonts.ready) await document.fonts.ready;
    out.fontsReadyMs = performance.now() - fontsStart;
    if (payload.batchSize > 0) {
      const batchStart = performance.now();
      const samples = [];
      for (let index = 0; index < payload.batchSize; index += 1) {
        const item = payload.items[index % payload.items.length];
        const oneStart = performance.now();
        const host = document.createElement('div');
        host.className = 'opt-host';
        host.innerHTML = item.html;
        document.getElementById('opt-batch').appendChild(host);
        host.getBoundingClientRect();
        samples.push(performance.now() - oneStart);
      }
      out.batch = { count: payload.batchSize, totalMs: performance.now() - batchStart, samples };
    }
    out.completedAt = performance.now();
    window.__optResult = out;
  } catch (error) {
    window.__optError = String(error && error.stack ? error.stack : error);
  }
})();
</script></body></html>`;
}

async function runDomPage({ chromePort, pageUrl, timeoutMs = 60_000 }) {
  const targetResponse = await fetch(`http://127.0.0.1:${chromePort}/json/new?${encodeURIComponent(pageUrl)}`, {
    method: "PUT",
  });
  if (!targetResponse.ok) {
    throw new Error(`/json/new failed: ${targetResponse.status} ${await targetResponse.text()} url=${pageUrl}`);
  }
  const target = await targetResponse.json();
  const cdp = connectCdp(target.webSocketDebuggerUrl);
  try {
    await cdp.opened;
    return await evaluateUntilResult(cdp, pageUrl, { timeoutMs });
  } finally {
    cdp.close();
    try {
      await fetch(`http://127.0.0.1:${chromePort}/json/close/${target.id}`);
    } catch {
      // target may already be gone
    }
  }
}

async function runDomSuite({ svgItems, katexItems, temmlItems, options }) {
  const suite = {
    status: "unsuitable",
    reason: null,
    definitions: {
      level: "real headless Chrome DOM insertion + forced layout inside this Linux session; NOT SiYuan host integration and not Electron",
      itemTiming: "parseMs = innerHTML parse; insertLayoutMs = appendChild + getBoundingClientRect (forced layout); frameWaitMs = two requestAnimationFrame waits after layout",
      batchTiming: "100 nodes inserted sequentially with a forced layout each, measured as one total",
      excluded: "SiYuan Protyle/Electron integration, scroll anchoring, undo/typing latency and host CSS are out of scope",
    },
    browser: null,
    pages: {},
    errors: [],
  };
  const chromePath = findChrome();
  if (chromePath === null) {
    suite.reason = "no headless Chrome/Chromium binary found";
    return suite;
  }
  const domDir = join(OPT_BENCH_TMP, "dom");
  await mkdir(domDir, { recursive: true });
  const katexDist = join(options.texDir, "node_modules", "katex", "dist");
  const roots = { page: await realpath(domDir) };
  if (existsSync(join(katexDist, "katex.min.css"))) roots.katex = await realpath(katexDist);
  const server = await startStaticServer(roots);
  const profileDir = join(OPT_BENCH_TMP, `chrome-profile-${process.pid}`);
  await mkdir(profileDir, { recursive: true });
  let chrome = null;
  try {
    chrome = await launchChrome(chromePath, profileDir);
    if (!chrome.ok) throw new Error(chrome.error);
    const katexCssUrl = roots.katex === undefined ? null : `http://127.0.0.1:${server.port}/katex/katex.min.css`;
    const pageDefinitions = [
      { name: "typst-svg", title: "typst svg", items: svgItems, katexCss: false },
      { name: "katex-html", title: "katex html", items: katexItems, katexCss: true },
      { name: "temml-mathml", title: "temml mathml", items: temmlItems, katexCss: false },
    ];
    for (const page of pageDefinitions) {
      if (page.items.length === 0) {
        suite.pages[page.name] = { status: "unsuitable", reason: "no rendered items available" };
        continue;
      }
      const html = buildDomPage({
        title: page.title,
        payloadItems: page.items.map((item) => ({ id: item.id, html: item.html })),
        katexCssUrl: page.katexCss ? katexCssUrl : null,
        batchSize: options.domBatchCount,
      });
      await writeFile(join(domDir, `${page.name}.html`), html);
      const measured = await runDomPage({
        chromePort: chrome.port,
        pageUrl: `http://127.0.0.1:${server.port}/page/${page.name}.html`,
      });
      suite.pages[page.name] = {
        status: "ok",
        items: measured.items,
        itemLatency: {
          insertLayout: summarizeSamples(measured.items.map((item) => item.insertLayoutMs)),
          parse: summarizeSamples(measured.items.map((item) => item.parseMs)),
          frameWait: summarizeSamples(measured.items.map((item) => item.frameWaitMs)),
        },
        batch: measured.batch === null ? null : { ...measured.batch, latency: summarizeSamples(measured.batch.samples), samples: undefined },
        fontsReadyMs: measured.fontsReadyMs,
        userAgent: measured.userAgent,
      };
      log(`dom ${page.name}: ${measured.items.length} items measured`);
    }
    suite.status = Object.values(suite.pages).every((page) => page.status === "ok") ? "ok" : "partial";
    suite.browser = { executable: chromePath, port: chrome.port, headless: "new", userAgent: suite.pages["typst-svg"]?.userAgent ?? null };
  } catch (error) {
    suite.status = "unsuitable";
    suite.reason = `headless Chrome measurement failed: ${describeError(error)}`;
    suite.errors.push(describeError(error));
  } finally {
    if (chrome !== null && chrome.child !== undefined) chrome.child.kill("SIGKILL");
    server.server.close();
  }
  return suite;
}

// ---------------------------------------------------------------------------
// Orchestration
// ---------------------------------------------------------------------------

function buildComparability() {
  return {
    coldStart: "fresh-process numbers; never mix with warm-engine per-case numbers",
    singleFormula: "warm engine, compile+SVG render per case; cold first compile is reported only in the cold-start suite",
    batch: "dedupe and no-dedupe passes are separate rows; do not add them",
    cache: "function-level in-process model of the service artifact cache; excludes Worker IPC and digest verification",
    edit: "same slot, changing source, so every step is a cache miss by design",
    memory: "Node process.memoryUsage() polling only; not browser memory and not a guaranteed peak",
    size: "local gzip/brotli bytes of pinned files; not CDN transfer, HTTP/2 or multiplexing effects",
    tex: "katex/temml renderToString function calls only; NOT host end-to-end and not comparable to Typst WASM compile+render",
    dom: "headless Chrome DOM insert+layout; not SiYuan Protyle/Electron end-to-end",
  };
}

function buildNotes() {
  return [
    "production code is untouched; this harness only imports and measures",
    "the light Typst fast path is not implemented in this checkout, so every Typst fixture exercises the full WASM compiler; expectedClass is a declared target, not a verified route",
    "synchronous WASM compilation cannot be preempted; timings are wall-clock around awaited calls",
    "no dispose API exists for compiler/renderer; warm re-init samples leave engine instances resident until process exit",
    "the TeX libraries are installed under tmp/opt-bench-tex only and are not production dependencies",
    "KaTeX/Temml function-level timings must not be presented as one comparable table with the WASM end-to-end timings",
  ];
}

async function runMainBenchmark(options) {
  const reportStartedAt = performance.now();
  const runId = new Date().toISOString().replace(/[-:]/g, "").replace(/\..+/, "").replace("T", "-");
  const report = {
    schema: OPT_BENCH_SCHEMA,
    runId,
    generatedAt: new Date().toISOString(),
    command: `node scripts/test/opt-benchmark.mjs${process.argv.slice(2).join(" ") === "" ? "" : ` ${process.argv.slice(2).join(" ")}`}`,
    fixtureSchema: { version: 1, typstFixtures: TYPST_FIXTURES.length, texFixtures: TEX_FIXTURES.length },
    template: {
      prefix: BLOCK_TEMPLATE_PREFIX,
      prefixBytes: Buffer.byteLength(BLOCK_TEMPLATE_PREFIX),
      prefixSha256: sha256Hex(BLOCK_TEMPLATE_PREFIX),
      parity: "mirrors src/renderer/math-source-template.ts block math prefix (page auto / 13pt / font stack / math.text rule)",
    },
    options: {
      repeats: options.repeats,
      coldRepeats: options.coldRepeats,
      texRepeats: options.texRepeats,
      brotliQuality: options.brotliQuality,
      gzipLevel: options.gzipLevel,
      skipTex: options.skipTex,
      skipDom: options.skipDom,
      skipCompression: options.skipCompression,
      texDir: relative(REPOSITORY_ROOT, options.texDir),
      domItems: options.domItems,
      domBatchCount: options.domBatchCount,
    },
    environment: collectEnvironment(),
    comparability: buildComparability(),
    assets: null,
    size: null,
    coldStart: null,
    engineInit: null,
    single: null,
    batch: null,
    cache: null,
    edit: null,
    memory: null,
    tex: null,
    dom: null,
    engineVersion: null,
    notes: buildNotes(),
    summary: null,
    errors: [],
    ok: false,
  };
  await mkdir(OPT_BENCH_TMP, { recursive: true });
  const memorySnapshots = [];
  const earliestSampler = startMemorySampler(25);
  try {
    log("size/transfer suite");
    report.size = await runSizeSuite(options);
    report.engineVersion = await assertTypstPackages();
    if (!options.skipTex) {
      log("TeX baseline (function-level)");
      report.tex = await runTexSuite(options);
    } else {
      report.tex = { status: "skipped" };
    }
    log("cold start (fresh processes)");
    report.coldStart = await runColdStartSuite(options);

    log("loading pinned assets in this process");
    const assetsStartedAt = performance.now();
    const assets = await loadPinnedAssetBytes({ verify: true });
    const assetsReadyMs = performance.now() - assetsStartedAt;
    memorySnapshots.push(snapshotMemory("after-assets"));
    report.assets = {
      root: relative(REPOSITORY_ROOT, assets.rootRealPath),
      count: assets.fontCount + 2,
      fontCount: assets.fontCount,
      compilerWasmPath: COMPILER_WASM_PATH,
      compilerWasmBytes: assets.compilerWasmBytes,
      compilerWasmSha256: assets.compilerWasmSha256,
      rendererWasmPath: RENDERER_WASM_PATH,
      rendererWasmBytes: assets.rendererWasmBytes,
      rendererWasmSha256: assets.rendererWasmSha256,
      wasmBytes: assets.wasmBytes,
      fontBytes: assets.fontBytes,
      totalBytes: assets.totalBytes,
      fontManifestSha256: sha256Hex(JSON.stringify(assets.fontManifest)),
      assetReadMs: assets.readMs,
      assetVerifyMs: assets.verifyMs,
      loadAndVerifyMs: assetsReadyMs,
      fonts: assets.fontManifest,
    };
    log(`assets: wasm=${assets.wasmBytes}B fonts=${assets.fontBytes}B (${assets.fontCount} files) read=${assets.readMs.toFixed(0)}ms verify=${(assets.verifyMs ?? 0).toFixed(0)}ms`);

    const engineStartedAt = performance.now();
    const engine = await createEngine(assets);
    memorySnapshots.push(snapshotMemory("after-engine-init"));
    report.engineInit = {
      definitions: {
        moduleImport: "dynamic import of typst.ts compiler/renderer/options ESM entries",
        compilerInit: "WebAssembly compile/instantiate of the 21.7 MiB compiler plus registration of 23 pinned fonts",
        rendererInit: "WebAssembly compile/instantiate of the 981 KiB renderer",
        engineInitMs: "moduleImportMs + compilerInitMs + rendererInitMs",
        warm: "same process, modules already loaded; slower than a fresh process only if V8 discards/reuses no WASM cache",
      },
      samples: [engine],
      moduleImportMs: engine.moduleImportMs,
      compilerInitMs: engine.compilerInitMs,
      rendererInitMs: engine.rendererInitMs,
      engineInitMs: engine.engineInitMs,
      totalWithAssetsMs: performance.now() - engineStartedAt,
    };
    log(`engine ready in ${engine.engineInitMs.toFixed(0)}ms (module ${engine.moduleImportMs.toFixed(0)} / compiler ${engine.compilerInitMs.toFixed(0)} / renderer ${engine.rendererInitMs.toFixed(0)})`);

    log("single formula suite");
    report.single = await runSingleSuite(engine, options);
    memorySnapshots.push(snapshotMemory("after-single"));
    log("batch suites");
    report.batch = await runBatchSuite(engine);
    memorySnapshots.push(snapshotMemory("after-batch"));
    log("cache suite");
    report.cache = await runCacheSuite(engine, assets);
    memorySnapshots.push(snapshotMemory("after-cache"));
    log("edit suite");
    report.edit = await runEditSuite(engine, assets);
    memorySnapshots.push(snapshotMemory("after-edit"));

    // Warm re-init is measured last so the resident engine instances it leaks do not
    // distort the main-suite memory samples above.
    const warmInitSamples = [];
    for (let index = 0; index < 3; index += 1) {
      const sample = await createEngine(assets);
      warmInitSamples.push({
        sampleIndex: index + 1,
        moduleImportMs: sample.moduleImportMs,
        compilerInitMs: sample.compilerInitMs,
        rendererInitMs: sample.rendererInitMs,
        engineInitMs: sample.engineInitMs,
      });
      log(`warm re-init ${index + 1}/3: ${sample.engineInitMs.toFixed(0)}ms`);
    }
    report.engineInit.warmReinit = {
      samples: warmInitSamples,
      engineInitMs: summarizeSamples(warmInitSamples.map((sample) => sample.engineInitMs)),
      note: "same process and warm module cache; V8 may reuse compiled WASM code, so this is an upper-bound warm number, not a cold measurement",
    };
    memorySnapshots.push(snapshotMemory("after-warm-reinit"));

    if (!options.skipDom) {
      log("DOM/layout suite (headless Chrome)");
      const svgItems = report.single.fixtures
        .filter((fixture) => fixture.status === "success" && fixture.svgText !== null)
        .map((fixture) => ({ id: fixture.id, html: fixture.svgText }));
      const katexHtml = [];
      const temmlMathml = [];
      if (report.tex !== null && Array.isArray(report.tex.fixtures)) {
        for (const fixtureRecord of report.tex.fixtures) {
          if (fixtureRecord.status !== "success" || fixtureRecord.displayMode !== true) continue;
          const key = `${fixtureRecord.engine}/${fixtureRecord.fixtureId}`;
          const saved = report.tex.outputs[key];
          if (saved === undefined) continue;
          if (fixtureRecord.engine === "katex") katexHtml.push({ id: fixtureRecord.fixtureId, html: saved });
          else temmlMathml.push({ id: fixtureRecord.fixtureId, html: saved });
        }
      }
      report.dom = await runDomSuite({ svgItems, katexItems: katexHtml, temmlItems: temmlMathml, options });
    } else {
      report.dom = { status: "skipped" };
    }
    report.memory = {
      snapshots: memorySnapshots,
      sampler: earliestSampler.stop(),
      comparability: "Node-side process.memoryUsage() sampling only; browser/JS heap in Electron is a different measurement",
    };
  } catch (error) {
    report.errors.push(describeError(error));
    if (report.memory === null) report.memory = { sampler: earliestSampler.stop(), snapshots: memorySnapshots };
  } finally {
    if (report.memory === null) report.memory = { sampler: earliestSampler.stop(), snapshots: memorySnapshots };
  }

  // headline numbers
  const findFixture = (id) => (report.single?.fixtures ?? []).find((fixture) => fixture.id === id) ?? null;
  const edgeEligible = (report.single?.fixtures ?? []).filter((fixture) => fixture.throughputEligible);
  const simple = findFixture("typst-frac-simple");
  const complex = findFixture("typst-matrix-complex");
  report.summary = {
    suites: {
      size: report.size?.status ?? "missing",
      coldStart: report.coldStart?.status ?? "missing",
      single: report.single?.status ?? "missing",
      batch: report.batch?.status ?? "missing",
      cache: report.cache?.status ?? "missing",
      edit: report.edit?.status ?? "missing",
      memory: report.memory?.sampler === undefined ? "missing" : "sampled",
      tex: report.tex?.status ?? "missing",
      dom: report.dom?.status ?? "missing",
    },
    coldStart: report.coldStart?.aggregate?.readyMs ?? null,
    coldStartWall: report.coldStart?.aggregate?.childWall ?? null,
    engineInitMs: report.engineInit?.engineInitMs ?? null,
    single: {
      eligibleFixtures: edgeEligible.length,
      simpleCompileP50Ms: simple?.summary?.compile?.p50Ms ?? null,
      simpleTotalP50Ms: simple?.summary?.total?.p50Ms ?? null,
      complexCompileP50Ms: complex?.summary?.compile?.p50Ms ?? null,
      complexTotalP50Ms: complex?.summary?.total?.p50Ms ?? null,
      allEligibleTotal: summarizeSamples(edgeEligible.flatMap((fixture) => fixture.summary.total.samples)),
    },
    firstTransferBytes: report.size?.firstTransfer?.total ?? null,
    installBytes: report.size?.install ?? null,
    tex: (() => {
      if (report.tex === null || !Array.isArray(report.tex.fixtures)) return null;
      const pick = (engine) => report.tex.fixtures.filter((record) => record.engine === engine && record.status === "success");
      return {
        katexBlockP50Ms: pick("katex").filter((record) => record.displayMode).map((record) => record.summary.p50Ms),
        katexInlineP50Ms: pick("katex").filter((record) => !record.displayMode).map((record) => record.summary.p50Ms),
        temmlBlockP50Ms: pick("temml").filter((record) => record.displayMode).map((record) => record.summary.p50Ms),
        temmlInlineP50Ms: pick("temml").filter((record) => !record.displayMode).map((record) => record.summary.p50Ms),
        comparableToTypst: false,
      };
    })(),
    dom: (() => {
      if (report.dom === null || report.dom.pages === undefined) return null;
      const summarizePage = (name) => {
        const page = report.dom.pages[name];
        if (page === undefined || page.status !== "ok") return null;
        return { itemInsertLayout: page.itemLatency.insertLayout, batch: page.batch?.latency ?? null };
      };
      return { typstSvg: summarizePage("typst-svg"), katexHtml: summarizePage("katex-html"), temmlMathml: summarizePage("temml-mathml") };
    })(),
    totalRunMs: performance.now() - reportStartedAt,
    comparability: report.comparability,
  };

  const failedSuites = Object.entries(report.summary.suites).filter(([, status]) => status === "failed");
  if (failedSuites.length > 0) report.errors.push(...failedSuites.map(([name]) => `${name} suite failed`));
  report.ok = report.errors.length === 0;

  const outPath = options.out ?? join(OPT_BENCH_TMP, `opt-bench-${runId}.json`);
  report.reportPath = relative(REPOSITORY_ROOT, outPath);
  await writeFile(outPath, JSON.stringify(report, null, 2));
  log(`report written to ${report.reportPath} (${(await stat(outPath)).size} bytes)`);
  return report;
}

function printHumanSummary(report) {
  const summary = report.summary;
  console.log(`opt-bench ${report.runId} ok=${report.ok}`);
  console.log(`  node=${report.environment.node} cpu=${report.environment.cpuModel} cores=${report.environment.cpuCount}`);
  console.log(`  cold ready p50=${summary.coldStart?.p50Ms?.toFixed(1)}ms childWall p50=${summary.coldStartWall?.p50Ms?.toFixed(1)}ms engineInit=${summary.engineInitMs?.toFixed(1)}ms`);
  console.log(`  simple compile p50=${summary.single.simpleCompileP50Ms?.toFixed(2)}ms total p50=${summary.single.simpleTotalP50Ms?.toFixed(2)}ms`);
  console.log(`  complex compile p50=${summary.single.complexCompileP50Ms?.toFixed(2)}ms total p50=${summary.single.complexTotalP50Ms?.toFixed(2)}ms`);
  console.log(`  transfer raw=${summary.firstTransferBytes?.rawBytes}B gzip=${summary.firstTransferBytes?.gzipBytes}B brotli=${summary.firstTransferBytes?.brotliBytes}B install=${summary.installBytes?.distBytes}B zip=${summary.installBytes?.packageZip?.bytes}B`);
  for (const corpus of report.batch?.corpora ?? []) {
    console.log(`  batch ${corpus.label}: dedupe ${corpus.dedupe.wallMs.toFixed(0)}ms (${corpus.dedupe.cacheHits} hits) vs nodedupe ${corpus.noDedupe.wallMs.toFixed(0)}ms speedup=${corpus.speedup?.toFixed(2)}x`);
  }
  console.log(`  report=${report.reportPath}`);
  for (const error of report.errors) console.log(`  error: ${error}`);
}

// ---------------------------------------------------------------------------
// Entry point
// ---------------------------------------------------------------------------

const invokedPath = process.argv[1] === undefined ? "" : resolve(process.argv[1]);
if (invokedPath.length > 0 && invokedPath === resolve(fileURLToPath(import.meta.url))) {
  let parsed = null;
  try {
    parsed = parseArguments(process.argv.slice(2));
  } catch (error) {
    console.error(describeError(error));
    console.error(USAGE);
    process.exit(2);
  }
  if (parsed.help) {
    console.log(USAGE);
    process.exit(0);
  }
  if (parsed.options.child === "cold-start") {
    try {
      await runColdStartChild();
      process.exit(0);
    } catch (error) {
      console.error(`${CHILD_SENTINEL}${JSON.stringify({ ok: false, error: describeError(error) })}`);
      console.error(error instanceof Error ? error.stack : String(error));
      process.exit(1);
    }
  }
  try {
    const report = await runMainBenchmark(parsed.options);
    if (parsed.options.json) console.log(JSON.stringify(report, null, 2));
    else printHumanSummary(report);
    if (!report.ok) process.exitCode = 1;
  } catch (error) {
    console.error(error instanceof Error ? error.stack : String(error));
    process.exitCode = 2;
  }
}
