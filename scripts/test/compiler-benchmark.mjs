import { createHash } from "node:crypto";
import { lstat, readFile, realpath, writeFile } from "node:fs/promises";
import { dirname, isAbsolute, join, relative, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { loadManifest, verifyAssets } from "../verify-assets.mjs";
import { createLargeRepeatDataset, createLargeUniqueDataset } from "./fixtures.mjs";

export const BENCHMARK_SCHEMA = "compiler-benchmark/v1";
export const BENCHMARK_DATASETS = Object.freeze(["large-unique", "large-repeat"]);
export const BENCHMARK_CACHE_MODES = Object.freeze(["off", "context"]);
export const BENCHMARK_PACKAGE_VERSION = "0.6.1-rc3";
export const BENCHMARK_PACKAGES = Object.freeze(["@myriaddreamin/typst.ts", "@myriaddreamin/typst-ts-web-compiler", "@myriaddreamin/typst-ts-renderer", "@myriaddreamin/typst-all-in-one.ts"]);
export const BENCHMARK_LIMITS = Object.freeze({
  countMinimum: 1, countMaximum: 3200, runsMinimum: 1, runsMaximum: 5,
  repeatContextCount: 100, maximumSourceBytes: 64 * 1024, maximumSvgBytes: 8 * 1024 * 1024,
  expectedAssetCount: 25, deadlineMs: 120000, progressInterval: 50,
  maximumFailureRecords: 5, contextCacheEntries: 256,
});
export const BLOCK_MATH_TEMPLATE = Object.freeze({
  templateId: "benchmark-block-math", templateVersion: 1, scope: "block-math-only",
  textSizePt: 13, displayMath: true, inlineTemplateApplied: false, protyleHostScope: false, rawPassthrough: true,
  fontFamilies: Object.freeze(["Libertinus Serif", "Noto Serif CJK SC"]),
});
export const BLOCK_MATH_TEMPLATE_PREFIX = [
  "#set page(height: auto, width: auto, margin: 0pt)",
  "#set text(size: 13pt)",
  '#set text(font: ("Libertinus Serif", "Noto Serif CJK SC"))',
  '#show math.text: set text(font: ("Libertinus Serif", "Noto Serif CJK SC"))',
  "",
].join("\n");
export const DEFAULT_BENCHMARK_OPTIONS = Object.freeze({ dataset: "large-unique", count: 10, runs: 1, cache: "off", out: null });

const USAGE = [
  "usage: node scripts/test/compiler-benchmark.mjs [options]",
  "  --dataset <large-unique|large-repeat>  corpus selection (default large-unique)",
  "  --count <1..3200>                      cases per run (default 10, never 3200 implicitly)",
  "  --runs <1..5>                          sequential runs in this process (default 1)",
  "  --cache <off|context>                   off is the E0 baseline (default off)",
  "  --out <tmp/new.json>                   new JSON inside repo tmp; default is stdout JSON",
  "  --help                                 print this help without loading the engine",
  "a bare invocation prints this help; later runs are warm and synchronous WASM cannot be preempted",
].join("\n");
const NOTES = [
  "synchronous WASM compilation is not preemptible; the deadline is checked only between cases and runs",
  "SVG text is hashed and released per case; svgTotalBytes counts produced output and svgReusedBytes counts cache reuse, never retained bytes",
  "one engine instance is initialised per process; later runs are warm and engine init is excluded from case timings, so cold-process numbers need separate invocations",
  "cache=off is the E0 baseline; cache=context only verifies repeat deduplication",
  "the fixed template is block math with 13pt and CJK; fixture display and mode variance lives in the canonical context key, so inline and protyle host behaviour is not covered",
  "raw fixture contexts are passed through as Typst documents without the block math template",
  "memory samples are rss observations, not a guaranteed peak; fixture corpora are proposed design data, not user notes",
];
const KNOWN_DIAGNOSTIC_SHAPES = new Set(["none", "array", "map"]);
const ALLOWED_ASSET_EXTENSIONS = Object.freeze([".ttf", ".otf", ".wasm"]);
const REPOSITORY_ROOT = resolve(import.meta.dirname, "..", "..");
let engineLoadCount = 0;

export function getEngineLoadCount() { return engineLoadCount; }
class UsageError extends Error {
  constructor(message) {
    super(message);
    this.name = "UsageError";
  }
}
function describeError(error) { return error instanceof Error ? error.message : String(error); }
function sha256Hex(value) { return createHash("sha256").update(value).digest("hex"); }
function logProgress(message) { console.error(`[compiler-benchmark] ${message}`); }
function isInsideDirectory(rootDirectory, targetPath) {
  const relativePath = relative(rootDirectory, targetPath);
  return relativePath.length > 0 && !relativePath.startsWith("..") && !isAbsolute(relativePath);
}

function stableSerialize(value) {
  if (value === null) return "null";
  const valueType = typeof value;
  if (valueType === "string") return JSON.stringify(value);
  if (valueType === "boolean") return value ? "true" : "false";
  if (valueType === "number") {
    if (!Number.isFinite(value)) throw new TypeError("context numbers must be finite");
    return JSON.stringify(value);
  }
  if (valueType !== "object") throw new TypeError(`context value of type ${valueType} is not serialisable`);
  if (Array.isArray(value)) return `[${value.map((element) => stableSerialize(element)).join(",")}]`;
  if (Object.getPrototypeOf(value) !== Object.prototype && Object.getPrototypeOf(value) !== null) throw new TypeError("context value must be a plain object");
  return `{${Object.keys(value).sort().map((key) => `${JSON.stringify(key)}:${stableSerialize(value[key])}`).join(",")}}`;
}

export function renderBlockMathSource(mathSource) { return `${BLOCK_MATH_TEMPLATE_PREFIX}$ ${mathSource} $\n`; }
export function createBenchmarkSourceText(context) { return context.mode === "raw" ? context.source : renderBlockMathSource(context.source); }
export function createBenchmarkContextKey(context) {
  const templateDescriptor = context.mode === "raw" ? { templateId: "raw-passthrough", templateVersion: 0, scope: "raw-document" } : BLOCK_MATH_TEMPLATE;
  return stableSerialize({ context, template: templateDescriptor });
}

export function summarizeLatency(samples) {
  if (!Array.isArray(samples)) throw new TypeError("latency samples must be an array");
  const orderedValues = samples.map((value) => {
    if (typeof value !== "number" || !Number.isFinite(value) || value < 0) throw new TypeError("latency samples must be finite non-negative numbers");
    return value;
  }).sort((left, right) => left - right);
  const sampleCount = orderedValues.length;
  const nearestRank = (fraction) => orderedValues[Math.min(sampleCount - 1, Math.max(0, Math.ceil(fraction * sampleCount) - 1))] ?? null;
  const totalMs = orderedValues.reduce((total, value) => total + value, 0);
  return {
    count: sampleCount, totalMs, minimumMs: orderedValues[0] ?? null, maximumMs: orderedValues[sampleCount - 1] ?? null,
    meanMs: sampleCount === 0 ? null : totalMs / sampleCount, medianMs: nearestRank(0.5), p95Ms: nearestRank(0.95),
    method: "nearest-rank", medianMethod: "nearest-rank(0.50)", p95Method: "nearest-rank(0.95)",
  };
}

export function summarizeBenchmarkRuns(input) {
  if (input === null || typeof input !== "object") throw new TypeError("benchmark summary input must be an object");
  const runs = input.runs;
  if (!Array.isArray(runs)) throw new TypeError("benchmark summary runs must be an array");
  const totals = { processed: 0, success: 0, error: 0, cacheHits: 0, compiled: 0, svgTotalBytes: 0, svgReusedBytes: 0, svgMaxBytes: 0, sourcesAdded: 0, sourcesUnmapped: 0 };
  let expectedCompiledContexts = 0;
  for (const run of runs) {
    if (!Number.isSafeInteger(run.compiledContexts)) throw new TypeError("run records need an integer compiledContexts");
    totals.processed += run.processedCases;
    totals.success += run.success;
    totals.error += run.error;
    totals.cacheHits += run.cacheHits;
    totals.compiled += run.compiled;
    totals.svgTotalBytes += run.svgTotalBytes;
    totals.svgReusedBytes += run.svgReusedBytes;
    totals.svgMaxBytes = Math.max(totals.svgMaxBytes, run.svgMaxBytes);
    totals.sourcesAdded += run.sourcesAdded;
    totals.sourcesUnmapped += run.sourcesUnmapped;
    expectedCompiledContexts += run.compiledContexts;
  }
  const reconciliation = {
    processedSplitsCleanly: totals.processed === totals.success + totals.error,
    processedMatchesCompiledOrCacheHit: totals.compiled + totals.cacheHits === totals.processed,
    uniqueCompiledMatchesContexts: input.uniqueCompiledContexts === input.uniqueContexts,
    sourceAddMatchesUnmap: totals.sourcesAdded === totals.sourcesUnmapped,
    cacheModeAccountingHolds: input.cacheMode === "off"
      ? totals.cacheHits === 0 && totals.compiled === totals.processed
      : totals.compiled === expectedCompiledContexts && totals.cacheHits === totals.processed - totals.compiled,
  };
  return {
    runs: runs.length, expectedCaseCount: input.expectedCaseCount,
    processedCases: totals.processed, compiledCases: totals.compiled, cacheHits: totals.cacheHits,
    success: totals.success, error: totals.error, runsWithErrors: runs.filter((run) => run.error > 0).length,
    uniqueContexts: input.uniqueContexts, uniqueCompiledContexts: input.uniqueCompiledContexts, expectedCompiledContexts,
    svgTotalBytes: totals.svgTotalBytes, svgReusedBytes: totals.svgReusedBytes, svgMaxBytes: totals.svgMaxBytes,
    sourcesAdded: totals.sourcesAdded, sourcesUnmapped: totals.sourcesUnmapped,
    runDuration: summarizeLatency(runs.map((run) => run.durationMs)), caseLatency: summarizeLatency(input.caseLatencySamples ?? []),
    stoppedByDeadline: runs.some((run) => run.stoppedByDeadline), reconciliation,
  };
}

export function benchmarkSummarySucceeds(summary, expectedCaseCount) {
  return summary.error === 0 && summary.processedCases === expectedCaseCount && Object.values(summary.reconciliation).every(Boolean);
}

export function createContextDigestCache(maximumEntries) {
  const entryLimit = maximumEntries === undefined ? BENCHMARK_LIMITS.contextCacheEntries : maximumEntries;
  if (!Number.isSafeInteger(entryLimit) || entryLimit < 1) throw new RangeError("context cache maximumEntries must be a positive safe integer");
  const entries = new Map();
  const counters = { hits: 0, misses: 0 };
  const requireKey = (key) => {
    if (typeof key !== "string" || key.length === 0) throw new TypeError("context key must be a non-empty string");
  };
  return {
    lookup(key) {
      requireKey(key);
      const cachedRecord = entries.get(key);
      counters[cachedRecord === undefined ? "misses" : "hits"] += 1;
      if (cachedRecord === undefined) return null;
      entries.delete(key);
      entries.set(key, cachedRecord);
      return { ...cachedRecord };
    },
    remember(key, record) {
      requireKey(key);
      if (record === null || typeof record !== "object" || typeof record.svgSha256 !== "string" || !/^[0-9a-f]{64}$/.test(record.svgSha256) || !Number.isSafeInteger(record.svgBytes) || record.svgBytes <= 0) {
        throw new TypeError("cached context record needs a sha256 digest and positive svg bytes");
      }
      entries.delete(key);
      entries.set(key, { svgSha256: record.svgSha256, svgBytes: record.svgBytes });
      while (entries.size > entryLimit) entries.delete(entries.keys().next().value);
    },
    size() { return entries.size; },
    statistics() { return { ...counters, size: entries.size, maximumEntries: entryLimit }; },
  };
}

function readArgumentValue(argv, index, argumentName) {
  const value = argv[index + 1];
  if (value === undefined || value.length === 0 || value.startsWith("--")) throw new UsageError(`${argumentName} requires a value`);
  return value;
}
function readBoundedInteger(value, argumentName, minimum, maximum) {
  if (!/^(?:0|[1-9][0-9]*)$/.test(value)) throw new UsageError(`${argumentName} must be a decimal integer`);
  const parsedValue = Number(value);
  if (!Number.isSafeInteger(parsedValue)) throw new UsageError(`${argumentName} must be a safe integer`);
  if (parsedValue < minimum || parsedValue > maximum) throw new UsageError(`${argumentName} must be between ${minimum} and ${maximum}`);
  return parsedValue;
}
export function describeOutArgumentProblem(value) {
  if (typeof value !== "string" || value.length === 0) return "must be a non-empty string";
  if (value.includes("\0")) return "must not contain a NUL byte";
  if (isAbsolute(value)) return "must be relative to the repository";
  if (/^[A-Za-z]:/.test(value)) return "must not carry a drive prefix";
  if (value.includes("\\")) return "must use forward slashes";
  if (!value.endsWith(".json")) return "must end with .json";
  const segments = value.split("/");
  if (segments.length < 2 || segments[0] !== "tmp") return "must be a file under tmp";
  if (segments.some((segment) => segment.length === 0 || segment === "." || segment === "..")) return "must not contain empty, '.' or '..' segments";
  return null;
}
const INTEGER_ARGUMENTS = {
  "--count": { optionName: "count", minimum: BENCHMARK_LIMITS.countMinimum, maximum: BENCHMARK_LIMITS.countMaximum },
  "--runs": { optionName: "runs", minimum: BENCHMARK_LIMITS.runsMinimum, maximum: BENCHMARK_LIMITS.runsMaximum },
};
const CHOICE_ARGUMENTS = {
  "--dataset": { optionName: "dataset", allowedValues: BENCHMARK_DATASETS },
  "--cache": { optionName: "cache", allowedValues: BENCHMARK_CACHE_MODES },
};
export function parseBenchmarkArguments(argv) {
  if (!Array.isArray(argv)) throw new TypeError("argv must be an array");
  const options = { ...DEFAULT_BENCHMARK_OPTIONS };
  if (argv.length === 0) return { ...options, help: true };
  let help = false;
  for (let index = 0; index < argv.length; index += 1) {
    const argument = argv[index];
    if (argument === "--help" || argument === "-h") {
      help = true;
    } else if (Object.hasOwn(INTEGER_ARGUMENTS, argument)) {
      const specification = INTEGER_ARGUMENTS[argument];
      options[specification.optionName] = readBoundedInteger(readArgumentValue(argv, index, argument), argument, specification.minimum, specification.maximum);
      index += 1;
    } else if (Object.hasOwn(CHOICE_ARGUMENTS, argument)) {
      const specification = CHOICE_ARGUMENTS[argument];
      const value = readArgumentValue(argv, index, argument);
      if (!specification.allowedValues.includes(value)) throw new UsageError(`${argument} must be one of ${specification.allowedValues.join(", ")}`);
      options[specification.optionName] = value;
      index += 1;
    } else if (argument === "--out") {
      const value = readArgumentValue(argv, index, "--out");
      const problem = describeOutArgumentProblem(value);
      if (problem !== null) throw new UsageError(`--out ${problem}`);
      options.out = value;
      index += 1;
    } else {
      throw new UsageError(`unknown argument: ${argument}`);
    }
  }
  return { ...options, help };
}

export function createBenchmarkPlan(options) {
  let fixture = null;
  if (options.dataset === "large-unique") fixture = createLargeUniqueDataset({ count: options.count });
  else if (options.dataset === "large-repeat") fixture = createLargeRepeatDataset({ positions: options.count, contexts: Math.min(BENCHMARK_LIMITS.repeatContextCount, options.count) });
  if (fixture === null) throw new TypeError(`unknown benchmark dataset ${String(options.dataset)}`);
  const contextsById = new Map((fixture.contexts ?? []).map((contextEntry) => [contextEntry.contextId, contextEntry.context]));
  const cases = (fixture.cases ?? fixture.positions).map((fixtureEntry) => ({ caseId: fixtureEntry.caseId ?? fixtureEntry.positionId, contextId: fixtureEntry.contextId ?? null, context: fixtureEntry.context ?? contextsById.get(fixtureEntry.contextId) }));
  const uniqueContextCount = new Set(cases.map((caseEntry) => createBenchmarkContextKey(caseEntry.context))).size;
  const uniqueSourceCount = new Set(cases.map((caseEntry) => sha256Hex(caseEntry.context.source))).size;
  const displayCounts = {};
  const modeCounts = {};
  for (const caseEntry of cases) {
    displayCounts[caseEntry.context.display] = (displayCounts[caseEntry.context.display] ?? 0) + 1;
    modeCounts[caseEntry.context.mode] = (modeCounts[caseEntry.context.mode] ?? 0) + 1;
  }
  const contextCount = options.dataset === "large-repeat" ? fixture.contexts.length : cases.length;
  return { datasetId: options.dataset, fixture, cases, positionCount: cases.length, contextCount, uniqueContextCount, uniqueSourceCount, displayCounts, modeCounts };
}

function summarizeDiagnostics(compilation) {
  const container = compilation == null ? null : compilation.diagnostics;
  const entries = container === undefined || container === null ? [] : Array.isArray(container) ? container : container instanceof Map ? [...container.values()] : typeof container !== "string" && typeof container[Symbol.iterator] === "function" ? [...container] : [container];
  const severities = {};
  for (const entry of entries) {
    const severity = entry !== null && typeof entry === "object" && typeof entry.severity === "string" ? entry.severity.toLowerCase() : "unknown";
    severities[severity] = (severities[severity] ?? 0) + 1;
  }
  const shape = container === null || container === undefined ? "none" : Array.isArray(container) ? "array" : container instanceof Map ? "map" : typeof container;
  return { shape, shapeValid: KNOWN_DIAGNOSTIC_SHAPES.has(shape), count: entries.length, severities };
}

function createFileFetchBridge(assetRoot, manifestIndex, fetchStats) {
  return async function fileFetchBridge(target) {
    const rawTarget = typeof target === "string" ? target : target instanceof URL ? target.href : target && typeof target.url === "string" ? target.url : String(target);
    let parsedTarget = null;
    try {
      parsedTarget = new URL(rawTarget);
    } catch {
      fetchStats.blocked += 1;
      throw new Error(`blocked invalid fetch target: ${rawTarget}`);
    }
    if (parsedTarget.protocol !== "file:") {
      if (parsedTarget.protocol === "http:" || parsedTarget.protocol === "https:") fetchStats.http += 1;
      else fetchStats.blocked += 1;
      throw new Error(`blocked non-file fetch: ${parsedTarget.protocol}`);
    }
    const requestedPath = fileURLToPath(parsedTarget);
    const requestedEntry = await lstat(requestedPath);
    const resolvedPath = await realpath(requestedPath);
    if (requestedEntry.isSymbolicLink()) throw new Error(`blocked symlink fetch: ${requestedPath}`);
    if (!isInsideDirectory(assetRoot, resolvedPath)) throw new Error(`blocked fetch outside asset root: ${resolvedPath}`);
    const declaredAsset = manifestIndex.get(resolvedPath);
    if (declaredAsset === undefined || !ALLOWED_ASSET_EXTENSIONS.some((extension) => declaredAsset.path.endsWith(extension))) {
      fetchStats.blocked += 1;
      throw new Error(`blocked fetch outside whitelisted fonts and wasm: ${resolvedPath}`);
    }
    if (requestedEntry.size !== declaredAsset.size) throw new Error(`fetch size changed: ${declaredAsset.path}`);
    const assetBytes = new Uint8Array(await readFile(resolvedPath));
    fetchStats.local += 1;
    fetchStats.bytes += assetBytes.length;
    fetchStats.files.add(declaredAsset.path);
    return new Response(assetBytes, { headers: { "content-type": declaredAsset.path.endsWith(".wasm") ? "application/wasm" : "application/octet-stream" } });
  };
}

async function executeCase(engine, caseEntry, runState) {
  const caseStartedAt = performance.now();
  const sourceText = createBenchmarkSourceText(caseEntry.context);
  const sourceBytes = Buffer.byteLength(sourceText);
  const virtualPath = `/compiler-benchmark/${runState.runIndex}/${caseEntry.caseId}.typ`;
  const caseRecord = {
    caseId: caseEntry.caseId, contextId: caseEntry.contextId, status: "error", sourceBytes, sourceSha256: sha256Hex(caseEntry.context.source),
    durationMs: 0, compileMs: 0, renderMs: 0, svgBytes: 0, svgSha256: null, diagnosticSeverities: {}, failure: null,
  };
  let sourceAdded = false;
  try {
    if (sourceBytes >= BENCHMARK_LIMITS.maximumSourceBytes) throw new Error("source exceeds byte limit");
    const compileStartedAt = performance.now();
    engine.compiler.addSource(virtualPath, sourceText);
    sourceAdded = true;
    runState.sourcesAdded += 1;
    const compilation = await engine.compiler.compile({ mainFilePath: virtualPath, inputs: {}, format: "vector", diagnostics: "full" });
    caseRecord.compileMs = performance.now() - compileStartedAt;
    const diagnostics = summarizeDiagnostics(compilation);
    caseRecord.diagnosticSeverities = diagnostics.severities;
    if (!diagnostics.shapeValid || (diagnostics.severities.unknown ?? 0) > 0) throw new Error("unrecognized diagnostics");
    if ((diagnostics.severities.error ?? 0) > 0) throw new Error("error diagnostics");
    const resultBytes = compilation?.result instanceof Uint8Array ? compilation.result : null;
    if (resultBytes === null || resultBytes.length === 0) throw new Error("missing result bytes");
    const renderStartedAt = performance.now();
    const svgText = await engine.renderer.runWithSession(async (renderSession) => {
      engine.renderer.manipulateData({ renderSession, action: "reset", data: resultBytes });
      return engine.renderer.renderSvg({ renderSession });
    });
    caseRecord.renderMs = performance.now() - renderStartedAt;
    if (typeof svgText !== "string" || svgText.length === 0) throw new Error("empty svg");
    const svgBytes = Buffer.byteLength(svgText);
    if (svgBytes >= BENCHMARK_LIMITS.maximumSvgBytes) throw new Error("svg exceeds byte limit");
    caseRecord.svgBytes = svgBytes;
    caseRecord.svgSha256 = sha256Hex(svgText);
    caseRecord.status = "success";
  } catch (error) {
    caseRecord.status = "error";
    caseRecord.failure = describeError(error);
  } finally {
    if (sourceAdded) {
      try {
        engine.compiler.unmapShadow(virtualPath);
        runState.sourcesUnmapped += 1;
      } catch (error) {
        caseRecord.status = "error";
        caseRecord.failure = `unmapShadow: ${describeError(error)}`;
      }
    }
    caseRecord.durationMs = performance.now() - caseStartedAt;
  }
  return caseRecord;
}

async function prepareReportTarget(requestedPath) {
  const problem = describeOutArgumentProblem(requestedPath);
  if (problem !== null) throw new UsageError(`--out ${problem}`);
  const tmpRealPath = await realpath(join(REPOSITORY_ROOT, "tmp"));
  const targetPath = resolve(REPOSITORY_ROOT, requestedPath);
  const parentRealPath = await realpath(dirname(targetPath));
  if (!isInsideDirectory(tmpRealPath, targetPath) || (parentRealPath !== tmpRealPath && !isInsideDirectory(tmpRealPath, parentRealPath))) {
    throw new Error("--out must resolve inside tmp");
  }
  if (await lstat(targetPath).then(() => true, () => false)) throw new Error(`--out already exists: ${requestedPath}`);
  return { targetPath, tmpRealPath };
}

export async function runBenchmark(options) {
  const benchmarkStartedAt = performance.now();
  const report = {
    schema: BENCHMARK_SCHEMA, generatedAt: new Date().toISOString(), node: process.version, platform: process.platform, arch: process.arch,
    arguments: { ...options }, limits: BENCHMARK_LIMITS, template: BLOCK_MATH_TEMPLATE, engine: null, assets: null,
    network: { http: 0, blocked: 0, local: 0, bytes: 0, uniqueFiles: 0, files: [] }, dataset: null, initialization: null,
    deadline: { totalMs: BENCHMARK_LIMITS.deadlineMs, checkedAt: "case-and-run-boundaries", preemptible: false, exceeded: false },
    memory: { start: null, afterInit: null, end: null, samples: [], peakGuaranteed: false }, cache: null, runs: [],
    summary: null, failures: [], notes: NOTES, output: null, error: null, ok: false,
  };
  let previousFetch = null;
  let outputTarget = null;
  try {
    if (options.out !== null) outputTarget = await prepareReportTarget(options.out);
    const manifest = await loadManifest();
    const assetVerification = await verifyAssets({ manifest });
    report.assets = { root: assetVerification.root, checked: assetVerification.checked, passed: assetVerification.passed, failed: assetVerification.failed, declaredTotal: assetVerification.declaredTotal };
    if (!assetVerification.ok || assetVerification.checked !== BENCHMARK_LIMITS.expectedAssetCount || assetVerification.passed !== BENCHMARK_LIMITS.expectedAssetCount) {
      throw new Error(`asset verification failed: ${assetVerification.passed}/${assetVerification.checked}`);
    }
    logProgress(`assets verified ${assetVerification.passed}/${assetVerification.checked}`);
    const packageVersions = {};
    for (const packageName of BENCHMARK_PACKAGES) {
      const packageJson = JSON.parse(await readFile(join(REPOSITORY_ROOT, "node_modules", packageName, "package.json"), "utf8"));
      if (packageJson.version !== BENCHMARK_PACKAGE_VERSION) throw new Error(`unexpected ${packageName} version ${packageJson.version}`);
      packageVersions[packageName] = packageJson.version;
    }
    const wasmAssets = {};
    let fontAssetCount = 0;
    for (const assetResult of assetVerification.results) {
      if (assetResult.path.endsWith(".wasm")) wasmAssets[assetResult.path] = { size: assetResult.size, sha256: assetResult.sha256 };
      else if (assetResult.path.endsWith(".ttf") || assetResult.path.endsWith(".otf")) fontAssetCount += 1;
    }
    report.engine = {
      expectedVersion: BENCHMARK_PACKAGE_VERSION, packages: packageVersions, wasm: wasmAssets, fonts: fontAssetCount,
      templatePrefixBytes: Buffer.byteLength(BLOCK_MATH_TEMPLATE_PREFIX), templatePrefixSha256: sha256Hex(BLOCK_MATH_TEMPLATE_PREFIX),
      initialization: "single-instance-per-process",
    };
    const plan = createBenchmarkPlan(options);
    report.dataset = {
      datasetId: plan.datasetId, requestedCount: options.count, caseCount: plan.cases.length, positionCount: plan.positionCount,
      contextCount: plan.contextCount, uniqueContextCount: plan.uniqueContextCount, uniqueSourceCount: plan.uniqueSourceCount,
      displayCounts: plan.displayCounts, modeCounts: plan.modeCounts, repeatContextLimit: BENCHMARK_LIMITS.repeatContextCount,
      fixtureSchemaVersion: plan.fixture.schemaVersion, fixtureValidationState: plan.fixture.validationState,
      fixtureCompilerValidation: plan.fixture.compilerValidation, deduplicationKey: "full-context-plus-applied-template", sourceOnlyDeduplication: false,
    };
    logProgress(`dataset ${plan.datasetId} cases=${plan.cases.length} contexts=${plan.contextCount} uniqueContexts=${plan.uniqueContextCount}`);
    report.cache = {
      mode: options.cache, lifecycle: "reset-per-run", stores: "svg-sha256-and-bytes-on-success-only",
      errorsCached: false, maximumEntries: BENCHMARK_LIMITS.contextCacheEntries, baselineMode: "off",
    };
    report.memory.start = process.memoryUsage().rss;
    const manifestIndex = new Map();
    for (const asset of manifest.assets) manifestIndex.set(join(assetVerification.root, ...asset.path.split("/")), asset);
    const fetchStats = report.network;
    fetchStats.files = new Set();
    const fetchBridge = createFileFetchBridge(assetVerification.root, manifestIndex, fetchStats);
    const compilerModuleUrl = pathToFileURL(join(assetVerification.root, "wasm/typst_ts_web_compiler_bg.wasm")).href;
    const rendererModuleUrl = pathToFileURL(join(assetVerification.root, "wasm/typst_ts_renderer_bg.wasm")).href;
    const fontAssetPrefix = pathToFileURL(join(assetVerification.root, "fonts") + "/").href;
    previousFetch = globalThis.fetch;
    globalThis.fetch = fetchBridge;
    const engineInitStartedAt = performance.now();
    engineLoadCount += 1;
    const compilerModule = await import("@myriaddreamin/typst.ts/dist/esm/compiler.mjs");
    const rendererModule = await import("@myriaddreamin/typst.ts/dist/esm/renderer.mjs");
    const optionsModule = await import("@myriaddreamin/typst.ts/dist/esm/options.init.mjs");
    const engine = { compiler: compilerModule.createTypstCompiler(), renderer: rendererModule.createTypstRenderer() };
    await Promise.all([
      engine.compiler.init({ getModule: () => compilerModuleUrl, beforeBuild: [optionsModule.preloadFontAssets({ assets: ["text", "cjk"], assetUrlPrefix: fontAssetPrefix, fetcher: fetchBridge })] }),
      engine.renderer.init({ getModule: () => rendererModuleUrl }),
    ]);
    const engineInitMs = performance.now() - engineInitStartedAt;
    report.initialization = {
      mode: "single-instance-per-process", packagesImportedDynamically: true, engineInitMs, coldStartIncludedInCaseTimings: false,
      warmReuseAcrossRuns: true, separateProcessPerRun: false, synchronousWasmPreemptible: false, engineDisposeSupported: false,
    };
    report.memory.afterInit = process.memoryUsage().rss;
    report.memory.samples.push({ phase: "start", rss: report.memory.start }, { phase: "after-init", rss: report.memory.afterInit });
    logProgress(`engine initialised in ${engineInitMs.toFixed(1)}ms`);
    const expectedCaseCount = options.count * options.runs;
    const uniqueCompiled = new Set();
    const caseLatencySamples = [];
    let contextCache = options.cache === "context" ? createContextDigestCache() : null;
    for (let runIndex = 1; runIndex <= options.runs; runIndex += 1) {
      if (contextCache !== null) contextCache = createContextDigestCache();
      const runStartedAt = performance.now();
      const runMemoryStart = process.memoryUsage().rss;
      const runCompiledContexts = new Set();
      const runState = { runIndex, sourcesAdded: 0, sourcesUnmapped: 0 };
      const runTotals = { processed: 0, success: 0, error: 0, cacheHits: 0, compiled: 0, svgTotalBytes: 0, svgReusedBytes: 0, svgMaxBytes: 0, latencySamples: [], failureRecords: [] };
      let runStoppedByDeadline = false;
      for (let caseIndex = 0; caseIndex < plan.cases.length; caseIndex += 1) {
        const caseEntry = plan.cases[caseIndex];
        const contextKey = createBenchmarkContextKey(caseEntry.context);
        const cachedContext = contextCache === null ? null : contextCache.lookup(contextKey);
        runTotals.processed += 1;
        const caseRecord = cachedContext === null ? await executeCase(engine, caseEntry, runState) : null;
        if (caseRecord === null || caseRecord.status === "success") {
          runTotals.success += 1;
          if (caseRecord === null) {
            runTotals.cacheHits += 1;
            runTotals.svgReusedBytes += cachedContext.svgBytes;
          } else {
            runTotals.compiled += 1;
            runTotals.svgTotalBytes += caseRecord.svgBytes;
            runTotals.svgMaxBytes = Math.max(runTotals.svgMaxBytes, caseRecord.svgBytes);
            runTotals.latencySamples.push(caseRecord.durationMs);
            caseLatencySamples.push(caseRecord.durationMs);
            uniqueCompiled.add(contextKey);
            runCompiledContexts.add(contextKey);
            if (contextCache !== null) contextCache.remember(contextKey, { svgSha256: caseRecord.svgSha256, svgBytes: caseRecord.svgBytes });
          }
        } else {
          runTotals.error += 1;
          if (runTotals.failureRecords.length < BENCHMARK_LIMITS.maximumFailureRecords) {
            runTotals.failureRecords.push({
              caseId: caseRecord.caseId, contextId: caseRecord.contextId, contextKeySha256: sha256Hex(contextKey),
              sourceSha256: caseRecord.sourceSha256, sourceBytes: caseRecord.sourceBytes, reason: caseRecord.failure,
            });
          }
        }
        if (runTotals.processed % BENCHMARK_LIMITS.progressInterval === 0 || runTotals.processed === plan.cases.length) {
          logProgress(`run ${runIndex}/${options.runs} case ${runTotals.processed}/${plan.cases.length} success=${runTotals.success} error=${runTotals.error} cacheHits=${runTotals.cacheHits}`);
        }
        if (performance.now() - benchmarkStartedAt > BENCHMARK_LIMITS.deadlineMs) {
          runStoppedByDeadline = true;
          report.deadline.exceeded = true;
          logProgress(`deadline ${BENCHMARK_LIMITS.deadlineMs}ms reached after ${runTotals.processed} cases in run ${runIndex}`);
          break;
        }
      }
      const runDurationMs = performance.now() - runStartedAt;
      report.memory.samples.push({ phase: `run-${runIndex}`, rss: process.memoryUsage().rss });
      report.runs.push({
        runIndex, durationMs: runDurationMs, processedCases: runTotals.processed, success: runTotals.success, error: runTotals.error,
        cacheHits: runTotals.cacheHits, compiled: runTotals.compiled, compiledContexts: runCompiledContexts.size,
        svgTotalBytes: runTotals.svgTotalBytes, svgReusedBytes: runTotals.svgReusedBytes, svgMaxBytes: runTotals.svgMaxBytes,
        sourcesAdded: runState.sourcesAdded, sourcesUnmapped: runState.sourcesUnmapped,
        casesPerSecond: runTotals.processed === 0 ? 0 : runTotals.processed / (runDurationMs / 1000),
        latency: summarizeLatency(runTotals.latencySamples), memory: { startRss: runMemoryStart, endRss: process.memoryUsage().rss },
        cache: contextCache === null ? null : contextCache.statistics(), stoppedByDeadline: runStoppedByDeadline, failureRecords: runTotals.failureRecords,
      });
      for (const failureRecord of runTotals.failureRecords) report.failures.push({ runIndex, ...failureRecord });
      if (runStoppedByDeadline) break;
    }
    report.summary = Object.assign(
      summarizeBenchmarkRuns({ runs: report.runs, cacheMode: options.cache, expectedCaseCount, uniqueContexts: plan.uniqueContextCount, uniqueCompiledContexts: uniqueCompiled.size, caseLatencySamples }),
      { requestedRuns: options.runs, requestedCasesPerRun: options.count },
    );
    report.ok = report.error === null && report.network.http === 0 && !report.deadline.exceeded && benchmarkSummarySucceeds(report.summary, expectedCaseCount);
  } catch (error) {
    report.error = describeError(error);
    logProgress(`aborted: ${report.error}`);
  } finally {
    if (previousFetch !== null) globalThis.fetch = previousFetch;
  }
  report.network.files = [...report.network.files].sort();
  report.network.uniqueFiles = report.network.files.length;
  report.memory.end = process.memoryUsage().rss;
  report.memory.samples.push({ phase: "end", rss: report.memory.end });
  if (report.error !== null) report.ok = false;
  if (outputTarget !== null) {
    try {
      await writeFile(outputTarget.targetPath, JSON.stringify(report, null, 2), { flag: "wx" });
      const writtenEntry = await lstat(outputTarget.targetPath);
      if (!writtenEntry.isFile() || writtenEntry.isSymbolicLink()) throw new Error("--out is not a plain file");
      const writtenRealPath = await realpath(outputTarget.targetPath);
      if (writtenRealPath !== outputTarget.tmpRealPath && !isInsideDirectory(outputTarget.tmpRealPath, writtenRealPath)) throw new Error("--out escaped tmp");
      report.output = { path: writtenRealPath, requested: options.out, written: true };
    } catch (error) {
      report.output = { path: outputTarget.targetPath, requested: options.out, written: false, error: describeError(error) };
      report.ok = false;
    }
  }
  logProgress(`finished ok=${report.ok} processed=${report.summary === null ? 0 : report.summary.processedCases} totalMs=${(performance.now() - benchmarkStartedAt).toFixed(1)}`);
  return report;
}

const invokedPath = process.argv[1] === undefined ? "" : resolve(process.argv[1]);
if (invokedPath.length > 0 && invokedPath === resolve(fileURLToPath(import.meta.url))) {
  let options = null;
  try {
    options = parseBenchmarkArguments(process.argv.slice(2));
  } catch (error) {
    console.error(describeError(error));
    console.error(USAGE);
    process.exit(2);
  }
  if (options.help) {
    console.log(USAGE);
    process.exit(0);
  }
  try {
    const report = await runBenchmark(options);
    console.log(JSON.stringify(report, null, 2));
    if (!report.ok) {
      for (const failure of report.failures) console.error(`FAIL run ${failure.runIndex} ${failure.caseId}: ${failure.reason}`);
      if (report.error !== null) console.error(`FAIL ${report.error}`);
      process.exitCode = 1;
    }
  } catch (error) {
    console.error(error instanceof Error ? error.stack : String(error));
    process.exitCode = 2;
  }
}
