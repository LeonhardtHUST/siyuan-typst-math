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

test("CLI help and defaults never start a benchmark", () => {
  assert.deepEqual(DEFAULT_BENCHMARK_OPTIONS, {dataset:"large-unique", count:10, runs:1, cache:"off", out:null});
  assert.deepEqual(parseBenchmarkArguments([]), {...DEFAULT_BENCHMARK_OPTIONS, help:true});
  for (const argv of [["--help"], ["-h"], ["--dataset", "large-unique", "--help"]]) {
    assert.equal(parseBenchmarkArguments(argv).help, true);
  }
  assert.equal(getEngineLoadCount(), 0);
});

test("CLI rejects unknown arguments, missing values and unsupported modes", () => {
  for (const [message, cases] of [
    [/unknown argument/, [["--wat"], ["--dataset", "large-unique", "--watch"], ["large-unique"]]],
    [/requires a value/, [["--dataset"], ["--count"], ["--runs"], ["--cache"], ["--out"], ["--count", "--runs", "2"]]],
    [/--dataset must be one of/, [["--dataset", "small"]]],
    [/--cache must be one of/, [["--cache", "memory"]]],
  ]) {
    for (const argv of cases) assert.throws(() => parseBenchmarkArguments(argv), {name:"UsageError", message}, JSON.stringify(argv));
  }
});

test("CLI run and case counts must be bounded decimal integers", () => {
  for (const [key, max] of [["count", 3200], ["runs", 5]]) {
    const parse = value => parseBenchmarkArguments(["--" + key, String(value)])[key];
    for (const value of [1, max]) assert.equal(parse(value), value);
    for (const value of [0, max + 1, -1, -2, 1.5, 2.5, "five", "10e2", "0x10", " 10", "9007199254740992", ""]) {
      assert.throws(() => parse(value), {name:"UsageError"}, key + "=" + JSON.stringify(value));
    }
  }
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

test("CLI options produce deterministic unique or repeated benchmark plans", () => {
  for (const [dataset, count, contexts] of [["large-unique", 12, 12], ["large-repeat", 120, 100]]) {
    const options = parseBenchmarkArguments(["--dataset", dataset, "--count", String(count), "--runs", "2",
      "--cache", "context", "--out", "tmp/bench.json"]);
    assert.deepEqual(options, {dataset, count, runs:2, cache:"context", out:"tmp/bench.json", help:false});
    const plan = createBenchmarkPlan(options);
    assert.deepEqual(plan, createBenchmarkPlan(options), dataset);
    assert.equal(plan.cases.length, count);
    assert.equal(plan.positionCount, count);
    assert.equal(plan.contextCount, contexts);
    assert.equal(plan.uniqueContextCount, contexts);
    assert.equal(plan.uniqueSourceCount, contexts);
    assert.equal(plan.fixture.validationState, "uncompiled");
    assert.equal(plan.fixture.compilerValidation, "not-run");
    if (dataset === "large-repeat") {
      assert.equal(new Set(plan.cases.map(entry => entry.contextId)).size, contexts);
      assert.ok(plan.displayCounts.inline > 0 && plan.displayCounts.block > 0);
      assert.ok(plan.modeCounts.math > 0 && plan.modeCounts.raw > 0);
    }
  }
  for (const dataset of ["small", "cache-order"]) {
    assert.throws(() => createBenchmarkPlan({dataset, count:1}), /unknown benchmark dataset/);
  }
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

test("cache isolates sources and evicts only after storing valid SVG digests", () => {
  assert.throws(() => createContextDigestCache(0), RangeError);
  const cache = createContextDigestCache(2);
  assert.throws(() => cache.lookup(42), TypeError);
  const [a, b, c] = [1, 2, 3].map(n => createBenchmarkContextKey({...MATH_CONTEXT, source:"x + " + n}));
  const good = {svgSha256:"a".repeat(64), svgBytes:10};
  cache.remember(a, good);
  const record = cache.lookup(createBenchmarkContextKey(MATH_CONTEXT));
  assert.deepEqual(record, good);
  record.svgBytes = 999;
  assert.equal(cache.lookup(a).svgBytes, 10);
  for (const invalid of [null, {...good, svgBytes:0}, {...good, svgSha256:"bad"}]) {
    assert.throws(() => cache.remember(b, invalid), TypeError);
  }
  assert.equal(cache.lookup(b), null);
  cache.remember(b, {svgSha256:"b".repeat(64), svgBytes:20});
  cache.remember(c, {svgSha256:"c".repeat(64), svgBytes:30});
  assert.equal(cache.size(), 2);
  assert.equal(cache.lookup(a), null);
  const {maximumEntries, misses, hits} = cache.statistics();
  assert.deepEqual([maximumEntries, misses, hits], [2, 2, 2]);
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

test("five runs reconcile cache hits and fresh compiles per run and retain peak SVG size", () => {
  for (const [cacheMode, count, contexts, svgBytes] of [["context", 3000, 100, 120000], ["off", 3200, 3200, 1000000]]) {
    const runs = Array.from({length:5}, (_, i) => createSyntheticRun({
      runIndex:i + 1, processedCases:count, success:count, cacheHits:count - contexts,
      compiled:contexts, compiledContexts:contexts, svgTotalBytes:svgBytes,
      svgReusedBytes:(count - contexts) * 1000, sourcesAdded:contexts, sourcesUnmapped:contexts,
    }));
    const total = count * runs.length;
    const summary = summarizeBenchmarkRuns({runs, cacheMode, expectedCaseCount:total, uniqueContexts:contexts,
      uniqueCompiledContexts:contexts, caseLatencySamples:[]});
    assert.equal(summary.runs, 5);
    assert.equal(summary.processedCases, total);
    assert.equal(summary.success, total);
    assert.equal(summary.error, 0);
    assert.equal(summary.compiledCases, contexts * 5);
    assert.equal(summary.expectedCompiledContexts, contexts * 5);
    assert.equal(summary.cacheHits, total - contexts * 5);
    assert.equal(summary.uniqueContexts, contexts);
    assert.equal(summary.uniqueCompiledContexts, contexts);
    assert.equal(summary.svgMaxBytes, 18186);
    assert.equal(summary.svgTotalBytes, svgBytes * 5);
    assert.equal(summary.reconciliation.cacheModeAccountingHolds, true);
    assert.equal(summary.reconciliation.uniqueCompiledMatchesContexts, true);
    assert.equal(summary.reconciliation.processedMatchesCompiledOrCacheHit, true);
    assert.equal(benchmarkSummarySucceeds(summary, total), true, cacheMode);
  }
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
