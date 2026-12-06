import assert from "node:assert/strict";
import test from "node:test";
import {
  BENCHMARK_CACHE_MODES,
  BENCHMARK_DATASETS,
  BENCHMARK_LIMITS,
  BENCHMARK_PACKAGES,
  BENCHMARK_PACKAGE_VERSION,
  BENCHMARK_SCHEMA,
  BLOCK_MATH_TEMPLATE,
  BLOCK_MATH_TEMPLATE_PREFIX,
  DEFAULT_BENCHMARK_OPTIONS,
  benchmarkSummarySucceeds,
  createBenchmarkContextKey,
  createBenchmarkPlan,
  createBenchmarkSourceText,
  createContextDigestCache,
  describeOutArgumentProblem,
  getEngineLoadCount,
  parseBenchmarkArguments,
  renderBlockMathSource,
  summarizeBenchmarkRuns,
  summarizeLatency,
} from "../../scripts/test/compiler-benchmark.mjs";

function createSyntheticRun(overrides) {
  return {
    runIndex: 1, durationMs: 100, processedCases: 3000, success: 3000, error: 0, cacheHits: 2900,
    compiled: 100, compiledContexts: 100, svgTotalBytes: 120000, svgReusedBytes: 2900000, svgMaxBytes: 18186,
    sourcesAdded: 100, sourcesUnmapped: 100, latency: {}, memory: {}, cache: null,
    stoppedByDeadline: false, failureRecords: [], ...overrides,
  };
}

const MATH_CONTEXT = Object.freeze({ source: "x + 1", mode: "math", display: "inline" });

test("exports the benchmark contract without loading the engine", () => {
  assert.equal(BENCHMARK_SCHEMA, "compiler-benchmark/v1");
  assert.deepEqual([...BENCHMARK_DATASETS], ["large-unique", "large-repeat"]);
  assert.deepEqual([...BENCHMARK_CACHE_MODES], ["off", "context"]);
  assert.equal(BENCHMARK_PACKAGE_VERSION, "0.6.1-rc3");
  assert.equal(BENCHMARK_PACKAGES.length, 4);
  assert.equal(BENCHMARK_LIMITS.expectedAssetCount, 25);
  assert.equal(BENCHMARK_LIMITS.countMaximum, 3200);
  assert.equal(BENCHMARK_LIMITS.runsMaximum, 5);
  assert.equal(getEngineLoadCount(), 0);
});

test("importing the module leaves fetch and engine state untouched", async () => {
  const fetchBefore = globalThis.fetch;
  const module = await import("../../scripts/test/compiler-benchmark.mjs");
  assert.equal(globalThis.fetch, fetchBefore);
  assert.equal(module.getEngineLoadCount(), 0);
  assert.equal(typeof module.runBenchmark, "function");
});

test("a bare invocation prints help instead of running the engine", () => {
  const options = parseBenchmarkArguments([]);
  assert.equal(options.help, true);
  assert.deepEqual({ dataset: options.dataset, count: options.count, runs: options.runs, cache: options.cache, out: options.out }, DEFAULT_BENCHMARK_OPTIONS);
});

test("--help and -h request help without other arguments", () => {
  assert.equal(parseBenchmarkArguments(["--help"]).help, true);
  assert.equal(parseBenchmarkArguments(["-h"]).help, true);
  assert.equal(parseBenchmarkArguments(["--dataset", "large-unique", "--help"]).help, true);
});

test("unknown arguments are rejected with a usage error", () => {
  assert.throws(() => parseBenchmarkArguments(["--wat"]), (error) => error.name === "UsageError" && /unknown argument/.test(error.message));
  assert.throws(() => parseBenchmarkArguments(["--dataset", "large-unique", "--watch"]), /unknown argument/);
  assert.throws(() => parseBenchmarkArguments(["large-unique"]), /unknown argument/);
});

test("options without a value are rejected", () => {
  for (const argv of [["--dataset"], ["--count"], ["--runs"], ["--cache"], ["--out"], ["--count", "--runs", "2"]]) {
    assert.throws(() => parseBenchmarkArguments(argv), (error) => error.name === "UsageError" && /requires a value/.test(error.message));
  }
});

test("--count accepts 1..3200 and rejects other integers", () => {
  assert.equal(parseBenchmarkArguments(["--count", "1"]).count, 1);
  assert.equal(parseBenchmarkArguments(["--count", "3200"]).count, 3200);
  for (const value of ["0", "3201", "-1", "1.5", "10e2", "0x10", " 10", "9007199254740992", ""]) {
    assert.throws(() => parseBenchmarkArguments(["--count", value]), (error) => error.name === "UsageError", `accepted ${value}`);
  }
});

test("--runs accepts 1..5 and rejects other integers", () => {
  assert.equal(parseBenchmarkArguments(["--runs", "1"]).runs, 1);
  assert.equal(parseBenchmarkArguments(["--runs", "5"]).runs, 5);
  for (const value of ["0", "6", "-2", "2.5", "five"]) {
    assert.throws(() => parseBenchmarkArguments(["--runs", value]), (error) => error.name === "UsageError", `accepted ${value}`);
  }
});

test("dataset and cache choices are validated", () => {
  assert.equal(parseBenchmarkArguments(["--dataset", "large-repeat"]).dataset, "large-repeat");
  assert.equal(parseBenchmarkArguments(["--cache", "context"]).cache, "context");
  assert.throws(() => parseBenchmarkArguments(["--dataset", "small"]), /--dataset must be one of/);
  assert.throws(() => parseBenchmarkArguments(["--cache", "memory"]), /--cache must be one of/);
});

test("--out must stay under tmp with forward slashes and a json extension", () => {
  assert.equal(describeOutArgumentProblem("tmp/benchmark.json"), null);
  assert.equal(describeOutArgumentProblem("tmp/sub/benchmark.json"), null);
  for (const value of ["benchmark.json", "tmp/benchmark.txt", "tmp/../benchmark.json", "tmp//benchmark.json", "tmp\\benchmark.json", "/tmp/benchmark.json", "C:/tmp/benchmark.json", "", "tmp/"]) {
    assert.notEqual(describeOutArgumentProblem(value), null, `accepted ${JSON.stringify(value)}`);
  }
  assert.throws(() => parseBenchmarkArguments(["--out", "tmp/benchmark.txt"]), /--out must end with \.json/);
  assert.equal(parseBenchmarkArguments(["--out", "tmp/benchmark.json"]).out, "tmp/benchmark.json");
});

test("large-unique plans are deterministic and keep one context per case", () => {
  const firstPlan = createBenchmarkPlan({ dataset: "large-unique", count: 12 });
  const secondPlan = createBenchmarkPlan({ dataset: "large-unique", count: 12 });
  assert.deepEqual(firstPlan.cases.map((caseEntry) => caseEntry.caseId), secondPlan.cases.map((caseEntry) => caseEntry.caseId));
  assert.equal(firstPlan.cases.length, 12);
  assert.equal(firstPlan.contextCount, 12);
  assert.equal(firstPlan.uniqueContextCount, 12);
  assert.equal(firstPlan.uniqueSourceCount, 12);
  assert.equal(firstPlan.fixture.validationState, "uncompiled");
  assert.equal(firstPlan.fixture.compilerValidation, "not-run");
});

test("large-repeat plans separate positions from contexts and keep the context limit", () => {
  const plan = createBenchmarkPlan({ dataset: "large-repeat", count: 120 });
  assert.equal(plan.cases.length, 120);
  assert.equal(plan.positionCount, 120);
  assert.equal(plan.contextCount, 100);
  assert.equal(plan.uniqueContextCount, 100);
  assert.equal(plan.uniqueSourceCount, 100);
  const contextIds = new Set(plan.cases.map((caseEntry) => caseEntry.contextId));
  assert.equal(contextIds.size, 100);
  assert.ok(plan.cases.every((caseEntry) => contextIds.has(caseEntry.contextId)));
  assert.ok(plan.displayCounts.inline > 0 && plan.displayCounts.block > 0);
  assert.ok(plan.modeCounts.math > 0 && plan.modeCounts.raw > 0);
});

test("plans reject unknown datasets instead of inventing defaults", () => {
  assert.throws(() => createBenchmarkPlan({ dataset: "small", count: 1 }), /unknown benchmark dataset/);
  assert.throws(() => createBenchmarkPlan({ dataset: "cache-order", count: 1 }), /unknown benchmark dataset/);
});

test("canonical context keys separate source, display and template", () => {
  const baseKey = createBenchmarkContextKey(MATH_CONTEXT);
  assert.equal(createBenchmarkContextKey({ ...MATH_CONTEXT }), baseKey);
  assert.notEqual(createBenchmarkContextKey({ ...MATH_CONTEXT, source: "x + 2" }), baseKey);
  assert.notEqual(createBenchmarkContextKey({ ...MATH_CONTEXT, display: "block" }), baseKey);
  const rawKey = createBenchmarkContextKey({ source: "x + 1", mode: "raw", display: "inline" });
  assert.notEqual(rawKey, baseKey);
  assert.match(baseKey, /block-math-only/);
  assert.ok(baseKey.includes('"source":"x + 1"'));
  assert.match(rawKey, /raw-document/);
});

test("raw sources bypass the block math template while math sources keep it", () => {
  const rawContext = { source: "#set page(width: auto, height: auto)\n$ x + 1 $", mode: "raw", display: "block" };
  assert.equal(createBenchmarkSourceText(rawContext), rawContext.source);
  const mathSource = createBenchmarkSourceText(MATH_CONTEXT);
  assert.ok(mathSource.startsWith(BLOCK_MATH_TEMPLATE_PREFIX));
  assert.ok(mathSource.includes("$ x + 1 $"));
  assert.equal(renderBlockMathSource("a + b"), `${BLOCK_MATH_TEMPLATE_PREFIX}$ a + b $\n`);
  assert.equal(BLOCK_MATH_TEMPLATE.scope, "block-math-only");
  assert.equal(BLOCK_MATH_TEMPLATE.textSizePt, 13);
  assert.equal(BLOCK_MATH_TEMPLATE.inlineTemplateApplied, false);
  assert.equal(BLOCK_MATH_TEMPLATE.protyleHostScope, false);
  assert.ok(BLOCK_MATH_TEMPLATE.fontFamilies.includes("Noto Serif CJK SC"));
});

test("the bounded context cache stores only successful svg digests", () => {
  const cache = createContextDigestCache(2);
  assert.equal(cache.lookup("context-a"), null);
  cache.remember("context-a", { svgSha256: "a".repeat(64), svgBytes: 10 });
  const cachedRecord = cache.lookup("context-a");
  assert.deepEqual(cachedRecord, { svgSha256: "a".repeat(64), svgBytes: 10 });
  cachedRecord.svgBytes = 999;
  assert.equal(cache.lookup("context-a").svgBytes, 10);
  assert.throws(() => cache.remember("context-b", { svgSha256: "not-a-digest", svgBytes: 10 }), TypeError);
  assert.throws(() => cache.remember("context-b", { svgSha256: "b".repeat(64), svgBytes: 0 }), TypeError);
  assert.throws(() => cache.remember("context-b", null), TypeError);
  cache.remember("context-b", { svgSha256: "b".repeat(64), svgBytes: 20 });
  cache.remember("context-c", { svgSha256: "c".repeat(64), svgBytes: 30 });
  assert.equal(cache.size(), 2);
  assert.equal(cache.lookup("context-a"), null);
  const statistics = cache.statistics();
  assert.equal(statistics.maximumEntries, 2);
  assert.equal(statistics.misses, 2);
  assert.ok(statistics.hits >= 2);
});

test("context cache identity separates different sources", () => {
  const cache = createContextDigestCache(8);
  cache.remember(createBenchmarkContextKey(MATH_CONTEXT), { svgSha256: "d".repeat(64), svgBytes: 12 });
  assert.equal(cache.lookup(createBenchmarkContextKey({ ...MATH_CONTEXT, source: "x + 2" })), null);
  assert.notEqual(cache.lookup(createBenchmarkContextKey(MATH_CONTEXT)), null);
  assert.throws(() => cache.lookup(42), TypeError);
  assert.throws(() => createContextDigestCache(0), RangeError);
});

test("latency summaries use nearest rank for median and p95", () => {
  const summary = summarizeLatency([1, 2, 3, 4]);
  assert.deepEqual({ count: summary.count, medianMs: summary.medianMs, p95Ms: summary.p95Ms, minimumMs: summary.minimumMs, maximumMs: summary.maximumMs }, { count: 4, medianMs: 2, p95Ms: 4, minimumMs: 1, maximumMs: 4 });
  const twenty = Array.from({ length: 20 }, (unusedValue, index) => index + 1);
  assert.equal(summarizeLatency(twenty).p95Ms, 19);
  assert.equal(summarizeLatency([]).count, 0);
  assert.equal(summarizeLatency([]).medianMs, null);
  assert.equal(summarizeLatency([]).p95Ms, null);
  assert.throws(() => summarizeLatency([1, -1]), TypeError);
  assert.throws(() => summarizeLatency([Number.NaN]), TypeError);
  assert.throws(() => summarizeLatency("samples"), TypeError);
  assert.equal(summarizeLatency([5]).p95Ms, 5);
});

test("option defaults stay small and cache off is the baseline", () => {
  assert.equal(DEFAULT_BENCHMARK_OPTIONS.dataset, "large-unique");
  assert.equal(DEFAULT_BENCHMARK_OPTIONS.count, 10);
  assert.equal(DEFAULT_BENCHMARK_OPTIONS.runs, 1);
  assert.equal(DEFAULT_BENCHMARK_OPTIONS.cache, "off");
  assert.equal(DEFAULT_BENCHMARK_OPTIONS.out, null);
  const parsed = parseBenchmarkArguments(["--dataset", "large-repeat", "--count", "120", "--runs", "2", "--cache", "context", "--out", "tmp/bench.json"]);
  assert.deepEqual({ dataset: parsed.dataset, count: parsed.count, runs: parsed.runs, cache: parsed.cache, out: parsed.out, help: parsed.help }, { dataset: "large-repeat", count: 120, runs: 2, cache: "context", out: "tmp/bench.json", help: false });
});

test("limits and package contract stay frozen", () => {
  assert.ok(Object.isFrozen(BENCHMARK_LIMITS));
  assert.ok(Object.isFrozen(BLOCK_MATH_TEMPLATE));
  assert.ok(Object.isFrozen(BLOCK_MATH_TEMPLATE.fontFamilies));
  assert.ok(Object.isFrozen(BENCHMARK_PACKAGES));
  assert.ok(Object.isFrozen(DEFAULT_BENCHMARK_OPTIONS));
  assert.equal(BENCHMARK_LIMITS.maximumSvgBytes, 8 * 1024 * 1024);
  assert.equal(BENCHMARK_LIMITS.maximumSourceBytes, 64 * 1024);
  assert.equal(BENCHMARK_LIMITS.deadlineMs, 120000);
  assert.equal(BENCHMARK_LIMITS.progressInterval, 50);
  assert.equal(BENCHMARK_LIMITS.maximumFailureRecords, 5);
});

test("five repeat runs reconcile per-run unique compiles instead of the global union", () => {
  const runs = Array.from({ length: 5 }, (unusedValue, runIndex) => createSyntheticRun({ runIndex: runIndex + 1 }));
  const summary = summarizeBenchmarkRuns({ runs, cacheMode: "context", expectedCaseCount: 15000, uniqueContexts: 100, uniqueCompiledContexts: 100, caseLatencySamples: [] });
  assert.equal(summary.runs, 5);
  assert.equal(summary.processedCases, 15000);
  assert.equal(summary.success, 15000);
  assert.equal(summary.error, 0);
  assert.equal(summary.compiledCases, 500);
  assert.equal(summary.expectedCompiledContexts, 500);
  assert.equal(summary.cacheHits, 14500);
  assert.equal(summary.uniqueContexts, 100);
  assert.equal(summary.uniqueCompiledContexts, 100);
  assert.equal(summary.reconciliation.cacheModeAccountingHolds, true);
  assert.equal(summary.reconciliation.uniqueCompiledMatchesContexts, true);
  assert.equal(summary.reconciliation.processedMatchesCompiledOrCacheHit, true);
  assert.equal(benchmarkSummarySucceeds(summary, 15000), true);
});

test("five unique runs keep svgMaxBytes as a maximum and never sum it", () => {
  const runs = Array.from({ length: 5 }, (unusedValue, runIndex) => createSyntheticRun({
    runIndex: runIndex + 1, processedCases: 3200, success: 3200, cacheHits: 0, compiled: 3200, compiledContexts: 3200,
    svgTotalBytes: 1000000, svgReusedBytes: 0, svgMaxBytes: 18186, sourcesAdded: 3200, sourcesUnmapped: 3200,
  }));
  const summary = summarizeBenchmarkRuns({ runs, cacheMode: "off", expectedCaseCount: 16000, uniqueContexts: 3200, uniqueCompiledContexts: 3200, caseLatencySamples: [] });
  assert.equal(summary.processedCases, 16000);
  assert.equal(summary.success, 16000);
  assert.equal(summary.compiledCases, 16000);
  assert.equal(summary.svgMaxBytes, 18186);
  assert.notEqual(summary.svgMaxBytes, 90930);
  assert.equal(summary.svgTotalBytes, 5000000);
  assert.equal(summary.reconciliation.cacheModeAccountingHolds, true);
  assert.equal(summary.reconciliation.uniqueCompiledMatchesContexts, true);
  assert.equal(benchmarkSummarySucceeds(summary, 16000), true);
});

test("failed cases are counted and never swallowed by aggregation", () => {
  const runs = [createSyntheticRun({ processedCases: 3000, success: 2998, error: 2, compiled: 2998, compiledContexts: 100, cacheHits: 2900 })];
  const summary = summarizeBenchmarkRuns({ runs, cacheMode: "context", expectedCaseCount: 3000, uniqueContexts: 100, uniqueCompiledContexts: 100, caseLatencySamples: [] });
  assert.equal(summary.error, 2);
  assert.equal(summary.runsWithErrors, 1);
  assert.equal(summary.reconciliation.processedSplitsCleanly, true);
  assert.equal(summary.reconciliation.processedMatchesCompiledOrCacheHit, false);
  assert.equal(benchmarkSummarySucceeds(summary, 3000), false);
  const passingSummary = summarizeBenchmarkRuns({ runs: [createSyntheticRun({ processedCases: 3000, success: 3000, error: 0, compiled: 100, compiledContexts: 100, cacheHits: 2900 })], cacheMode: "context", expectedCaseCount: 3000, uniqueContexts: 100, uniqueCompiledContexts: 100 });
  assert.equal(benchmarkSummarySucceeds(passingSummary, 3000), true);
});

test("an empty run list summarises to zeros without NaN", () => {
  const summary = summarizeBenchmarkRuns({ runs: [], cacheMode: "off", expectedCaseCount: 0, uniqueContexts: 0, uniqueCompiledContexts: 0 });
  assert.equal(summary.runs, 0);
  assert.equal(summary.processedCases, 0);
  assert.equal(summary.svgMaxBytes, 0);
  assert.equal(summary.runsWithErrors, 0);
  assert.equal(summary.runDuration.count, 0);
  assert.equal(summary.caseLatency.count, 0);
  assert.equal(summary.reconciliation.cacheModeAccountingHolds, true);
  assert.equal(benchmarkSummarySucceeds(summary, 0), true);
});

test("run records without compiledContexts are rejected instead of silently defaulting", () => {
  assert.throws(() => summarizeBenchmarkRuns({ runs: [createSyntheticRun({ compiledContexts: undefined })], cacheMode: "off", expectedCaseCount: 1, uniqueContexts: 1, uniqueCompiledContexts: 1 }), /compiledContexts/);
  assert.throws(() => summarizeBenchmarkRuns({ runs: null, cacheMode: "off", expectedCaseCount: 1, uniqueContexts: 1, uniqueCompiledContexts: 1 }), TypeError);
  assert.throws(() => summarizeBenchmarkRuns(null), TypeError);
});
