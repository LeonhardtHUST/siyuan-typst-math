import assert from "node:assert/strict";
import test from "node:test";
import { readFile } from "node:fs/promises";
import {
  createCompileContextKey,
  StringLruCache,
} from "../../src/renderer/cache.ts";
import { classifyCompileOutcome } from "../../src/renderer/compile-outcome.ts";
import {
  parseInlineBaselineQuery,
  RenderRequestGate,
} from "../../src/renderer/render-requests.ts";
import {
  SerialContextDisposedError,
  SerialContextExecutor,
  SerialContextQueueFullError,
} from "../../src/typst/serial-context.ts";
import { withTemporarySource } from "../../src/typst/temporary-source.ts";
import {
  cjkTextRule,
  mathSourceContentOffset,
  prepareMathSource,
} from "../../src/renderer/math-source-template.ts";
import { locateCompileOutcome } from "../../src/renderer/diagnostic-source-map.ts";
import { presentCompileDiagnostic } from "../../src/renderer/diagnostic-view.ts";

const templateVersion = "template-v1";
const postprocessVersion = "svg-ink-v1-static-safe";
const presentationPolicyVersion = "static-v2";
const fontVersion = "fonts-v0.13.1";
const engineVersion = "0.6.1-rc3";
const preambleVersion = cjkTextRule;

function createTestRenderKey(display, raw, source) {
  return createCompileContextKey({
    source,
    display,
    mode: raw ? "raw" : "math",
    templateVersion,
    engineVersion,
    fontVersion,
    preambleVersion,
    style: {
      textSizePt: 13,
      unitsPerEm: 11,
      postprocessVersion,
      presentationPolicyVersion,
    },
    output: "svg",
    dependencies: {
      "font-assets": fontVersion,
      "web-compiler": `typst-ts-web-compiler@${engineVersion}`,
      renderer: `typst-ts-renderer@${engineVersion}`,
    },
  });
}

function createDeferred() {
  let resolvePromise;
  let rejectPromise;
  const promise = new Promise((resolve, reject) => {
    resolvePromise = resolve;
    rejectPromise = reject;
  });
  return { promise, resolve: resolvePromise, reject: rejectPromise };
}

function flushMicrotasks() {
  return new Promise((resolve) => setImmediate(resolve));
}

function createFakeSdk() {
  const state = {
    createCount: 0,
    initCount: 0,
    compileCount: 0,
    renderCount: 0,
    queryCount: 0,
    manipulateCount: 0,
    activeOperations: 0,
    maxActiveOperations: 0,
    mappedSources: new Map(),
    unmappedPaths: [],
    compileInputs: [],
    queryInputs: [],
    queryMappedSourceCount: 0,
    compileGate: null,
    renderGate: null,
    compileFailure: null,
    renderFailure: null,
    queryFailure: null,
    replacementFailureCount: 0,
  };
  const enterOperation = () => {
    state.activeOperations += 1;
    state.maxActiveOperations = Math.max(
      state.maxActiveOperations,
      state.activeOperations,
    );
  };
  const leaveOperation = () => {
    state.activeOperations -= 1;
  };
  const compiler = {
    addSource(path, source) {
      state.mappedSources.set(path, source);
    },
    unmapShadow(path) {
      state.mappedSources.delete(path);
      state.unmappedPaths.push(path);
    },
    async compile(options) {
      enterOperation();
      try {
        state.compileCount += 1;
        state.compileInputs.push(options.inputs);
        if (state.compileGate !== null) {
          await state.compileGate.promise;
        }
        if (state.compileFailure !== null) {
          throw state.compileFailure;
        }
        return { result: new Uint8Array([1, 2, 3, 4]), diagnostics: [] };
      } finally {
        leaveOperation();
      }
    },
    async query(options) {
      enterOperation();
      try {
        state.queryCount += 1;
        state.queryInputs.push(options.inputs);
        state.queryMappedSourceCount = state.mappedSources.size;
        if (state.queryFailure !== null) {
          throw state.queryFailure;
        }
        return [{ value: "2.5pt" }];
      } finally {
        leaveOperation();
      }
    },
  };
  const renderer = {
    async runWithSession(operation) {
      return await operation({ session: "fake-session" });
    },
    manipulateData() {
      state.manipulateCount += 1;
    },
    async renderSvg() {
      enterOperation();
      try {
        state.renderCount += 1;
        if (state.renderGate !== null) {
          await state.renderGate.promise;
        }
        if (state.renderFailure !== null) {
          throw state.renderFailure;
        }
        return '<svg data-width="40" data-height="20"><g></g></svg>';
      } finally {
        leaveOperation();
      }
    },
  };
  return { state, compiler, renderer };
}

function createExecutor(sdk, options = {}) {
  return new SerialContextExecutor({
    create: async () => {
      sdk.state.createCount += 1;
      if (sdk.state.replacementFailureCount > 0) {
        sdk.state.replacementFailureCount -= 1;
        throw new Error("replacement failed");
      }
      sdk.state.initCount += 1;
      return { compiler: sdk.compiler, renderer: sdk.renderer };
    },
    rotateAfter: options.rotateAfter ?? 0,
    maxQueued: options.maxQueued,
    onRotationError: options.onRotationError,
  });
}

function createRuntimeState() {
  return { disposed: false, currentKeys: new Map() };
}

function createGate(runtimeState) {
  return new RenderRequestGate((target) =>
    runtimeState.disposed ? null : (runtimeState.currentKeys.get(target) ?? null),
  );
}

function createPipeline(sdk, executor, cache, gate, runtimeState) {
  let temporarySourceCounter = 0;
  const render = async (target, source, display, raw) => {
    const renderKey = createTestRenderKey(display, raw, source);
    runtimeState.currentKeys.set(target, renderKey);
    const commit = { status: "none", value: null, baseline: null };
    return await gate.run(target, renderKey, async (request) => {
      if (runtimeState.disposed || !request.isCurrent()) {
        commit.status = "stale";
        return commit;
      }
      const cached = cache.has(renderKey) ? cache.get(renderKey) : undefined;
      if (cached !== undefined) {
        if (runtimeState.disposed || !request.isCurrent()) {
          commit.status = "stale";
          return commit;
        }
        commit.status = "cache-hit";
        commit.value = cached;
        return commit;
      }
      const compiled = await executor.run(async (runtime) => {
        if (runtimeState.disposed || !request.isCurrent()) {
          return null;
        }
        temporarySourceCounter += 1;
        const path = `/tmp/render-${temporarySourceCounter}.typ`;
        return await withTemporarySource(
          runtime.compiler,
          path,
          source,
          async () => {
            const compileResult = await runtime.compiler.compile({
              mainFilePath: path,
              diagnostics: "full",
              inputs: {},
            });
            const outcome = classifyCompileOutcome(compileResult);
            if (outcome.status !== "success") {
              return { outcome, svg: null, baseline: null };
            }
            const svg = await runtime.renderer.runWithSession(
              async (session) => {
                runtime.renderer.manipulateData({
                  renderSession: session,
                  action: "reset",
                  data: outcome.result,
                });
                return await runtime.renderer.renderSvg({
                  renderSession: session,
                });
              },
            );
            let baseline = null;
            if (display === "inline" && raw === false) {
              baseline = parseInlineBaselineQuery(
                await runtime.compiler.query({
                  selector: "<label>",
                  mainFilePath: path,
                  inputs: {},
                }),
              );
            }
            return { outcome, svg, baseline };
          },
        );
      });
      if (compiled === null || runtimeState.disposed || !request.isCurrent()) {
        commit.status = "stale";
        return commit;
      }
      if (compiled.outcome.status !== "success" || compiled.svg === null) {
        commit.status = "diagnostics";
        return commit;
      }
      commit.status = "compiled";
      commit.value = compiled.svg;
      commit.baseline = compiled.baseline;
      cache.set(renderKey, compiled.svg);
      return commit;
    });
  };
  return { render };
}

test("does not create or initialize a context before the first compiled render", async () => {
  const sdk = createFakeSdk();
  const executor = createExecutor(sdk);
  const runtimeState = createRuntimeState();
  const cache = new StringLruCache({ maxEntries: 1024, maxBytes: 1024 * 1024 });
  const pipeline = createPipeline(
    sdk,
    executor,
    cache,
    createGate(runtimeState),
    runtimeState,
  );
  assert.equal(sdk.state.createCount, 0);
  assert.equal(executor.snapshot().generation, 0);
  const result = await pipeline.render({}, "$x$", "block", false);
  assert.equal(result.status, "compiled");
  assert.equal(sdk.state.createCount, 1);
  assert.equal(sdk.state.initCount, 1);
  assert.equal(executor.snapshot().generation, 1);
  assert.equal(sdk.state.mappedSources.size, 0);
  await executor.dispose();
});

test("composes executor, cache and temporary source with one active lease", async () => {
  const sdk = createFakeSdk();
  const executor = createExecutor(sdk);
  const runtimeState = createRuntimeState();
  const cache = new StringLruCache({ maxEntries: 1024, maxBytes: 1024 * 1024 });
  const pipeline = createPipeline(
    sdk,
    executor,
    cache,
    createGate(runtimeState),
    runtimeState,
  );
  sdk.state.compileGate = createDeferred();
  const first = pipeline.render({ name: "first" }, "$a$", "block", false);
  await flushMicrotasks();
  assert.equal(executor.snapshot().active, 1);
  const second = pipeline.render({ name: "second" }, "$b$", "block", false);
  const third = pipeline.render({ name: "third" }, "$c$", "inline", false);
  await flushMicrotasks();
  assert.equal(executor.snapshot().active, 1);
  assert.equal(executor.snapshot().queued, 2);
  sdk.state.compileGate.resolve();
  sdk.state.compileGate = null;
  const results = await Promise.all([first, second, third]);
  assert.deepEqual(
    results.map((entry) => entry.status),
    ["compiled", "compiled", "compiled"],
  );
  assert.equal(sdk.state.compileCount, 3);
  assert.equal(sdk.state.renderCount, 3);
  assert.equal(sdk.state.queryCount, 1);
  assert.equal(sdk.state.maxActiveOperations, 1);
  assert.equal(sdk.state.mappedSources.size, 0);
  assert.equal(sdk.state.unmappedPaths.length, 3);
  assert.equal(cache.size, 3);
  await executor.dispose();
});

test("serves a repeated render key from cache without creating another context", async () => {
  const sdk = createFakeSdk();
  const executor = createExecutor(sdk);
  const runtimeState = createRuntimeState();
  const cache = new StringLruCache({ maxEntries: 1024, maxBytes: 1024 * 1024 });
  const pipeline = createPipeline(
    sdk,
    executor,
    cache,
    createGate(runtimeState),
    runtimeState,
  );
  const target = { name: "cached" };
  const first = await pipeline.render(target, "$x$", "block", false);
  const second = await pipeline.render(target, "$x$", "block", false);
  assert.equal(first.status, "compiled");
  assert.equal(second.status, "cache-hit");
  assert.equal(second.value, first.value);
  assert.equal(sdk.state.createCount, 1);
  assert.equal(sdk.state.compileCount, 1);
  assert.equal(sdk.state.renderCount, 1);
  await executor.dispose();
});

test("continues the lease lane after a compile throw and unmaps the source", async () => {
  const sdk = createFakeSdk();
  const executor = createExecutor(sdk);
  const runtimeState = createRuntimeState();
  const cache = new StringLruCache({ maxEntries: 1024, maxBytes: 1024 * 1024 });
  const pipeline = createPipeline(
    sdk,
    executor,
    cache,
    createGate(runtimeState),
    runtimeState,
  );
  sdk.state.compileFailure = new Error("compile exploded");
  await assert.rejects(
    pipeline.render({ name: "broken" }, "$broken$", "block", false),
    /compile exploded/,
  );
  assert.equal(sdk.state.mappedSources.size, 0);
  assert.equal(sdk.state.unmappedPaths.length, 1);
  assert.equal(executor.snapshot().active, 0);
  assert.equal(executor.snapshot().queued, 0);
  assert.equal(cache.size, 0);
  sdk.state.compileFailure = null;
  const recovered = await pipeline.render(
    { name: "recovered" },
    "$recovered$",
    "block",
    false,
  );
  assert.equal(recovered.status, "compiled");
  assert.equal(sdk.state.createCount, 1);
  assert.equal(sdk.state.compileCount, 2);
  await executor.dispose();
});

test("continues the lease lane after a render throw and unmaps the source", async () => {
  const sdk = createFakeSdk();
  const executor = createExecutor(sdk);
  const runtimeState = createRuntimeState();
  const cache = new StringLruCache({ maxEntries: 1024, maxBytes: 1024 * 1024 });
  const pipeline = createPipeline(
    sdk,
    executor,
    cache,
    createGate(runtimeState),
    runtimeState,
  );
  sdk.state.renderFailure = new Error("render exploded");
  await assert.rejects(
    pipeline.render({ name: "broken" }, "$broken$", "block", false),
    /render exploded/,
  );
  assert.equal(sdk.state.mappedSources.size, 0);
  assert.equal(sdk.state.unmappedPaths.length, 1);
  assert.equal(cache.size, 0);
  sdk.state.renderFailure = null;
  const recovered = await pipeline.render(
    { name: "recovered" },
    "$recovered$",
    "inline",
    false,
  );
  assert.equal(recovered.status, "compiled");
  assert.equal(recovered.baseline, 2.5);
  await executor.dispose();
});

test("queries the inline baseline inside the same lease with explicit inputs", async () => {
  const sdk = createFakeSdk();
  const executor = createExecutor(sdk);
  const runtimeState = createRuntimeState();
  const cache = new StringLruCache({ maxEntries: 1024, maxBytes: 1024 * 1024 });
  const pipeline = createPipeline(
    sdk,
    executor,
    cache,
    createGate(runtimeState),
    runtimeState,
  );
  const result = await pipeline.render({ name: "inline" }, "$x^2$", "inline", false);
  assert.equal(result.status, "compiled");
  assert.equal(result.baseline, 2.5);
  assert.deepEqual(sdk.state.compileInputs, [{}]);
  assert.deepEqual(sdk.state.queryInputs, [{}]);
  assert.equal(sdk.state.queryMappedSourceCount, 1);
  assert.equal(sdk.state.mappedSources.size, 0);
  assert.equal(sdk.state.unmappedPaths.length, 1);
  await executor.dispose();
});

test("rejects a stale queued request when its source changes before the lease", async () => {
  const sdk = createFakeSdk();
  const executor = createExecutor(sdk);
  const runtimeState = createRuntimeState();
  const cache = new StringLruCache({ maxEntries: 1024, maxBytes: 1024 * 1024 });
  const pipeline = createPipeline(
    sdk,
    executor,
    cache,
    createGate(runtimeState),
    runtimeState,
  );
  const target = { name: "edited" };
  const compileGate = createDeferred();
  sdk.state.compileGate = compileGate;
  const staleRender = pipeline.render(target, "$old$", "block", false);
  await flushMicrotasks();
  assert.equal(executor.snapshot().active, 1);
  const currentRender = pipeline.render(target, "$new$", "block", false);
  await flushMicrotasks();
  assert.equal(executor.snapshot().queued, 1);
  compileGate.resolve();
  sdk.state.compileGate = null;
  const staleResult = await staleRender;
  const currentResult = await currentRender;
  assert.equal(staleResult.status, "stale");
  assert.equal(staleResult.value, null);
  assert.equal(currentResult.status, "compiled");
  assert.equal(sdk.state.compileCount, 2);
  assert.equal(cache.size, 1);
  assert.ok(currentResult.value.includes("svg"));
  await executor.dispose();
});

test("dispose rejects queued jobs and blocks the active request from committing", async () => {
  const sdk = createFakeSdk();
  const executor = createExecutor(sdk);
  const runtimeState = createRuntimeState();
  const cache = new StringLruCache({ maxEntries: 1024, maxBytes: 1024 * 1024 });
  const pipeline = createPipeline(
    sdk,
    executor,
    cache,
    createGate(runtimeState),
    runtimeState,
  );
  const compileGate = createDeferred();
  sdk.state.compileGate = compileGate;
  const activeRender = pipeline.render(
    { name: "active" },
    "$active$",
    "block",
    false,
  );
  await flushMicrotasks();
  const queuedRender = pipeline.render(
    { name: "queued" },
    "$queued$",
    "block",
    false,
  );
  await flushMicrotasks();
  assert.equal(executor.snapshot().active, 1);
  assert.equal(executor.snapshot().queued, 1);
  runtimeState.disposed = true;
  const disposal = executor.dispose();
  const queuedFailure = await queuedRender.catch((failure) => failure);
  assert.ok(queuedFailure instanceof SerialContextDisposedError);
  compileGate.resolve();
  sdk.state.compileGate = null;
  const activeResult = await activeRender;
  assert.equal(activeResult.status, "stale");
  assert.equal(activeResult.value, null);
  await disposal;
  assert.equal(executor.snapshot().disposed, true);
  await assert.rejects(
    executor.run(() => "late"),
    SerialContextDisposedError,
  );
  assert.equal(cache.size, 0);
  assert.equal(sdk.state.mappedSources.size, 0);
});

test("blocks an old runtime from committing after a new runtime starts", async () => {
  const oldSdk = createFakeSdk();
  const oldExecutor = createExecutor(oldSdk);
  const oldRuntimeState = createRuntimeState();
  const oldCache = new StringLruCache({
    maxEntries: 1024,
    maxBytes: 1024 * 1024,
  });
  const oldPipeline = createPipeline(
    oldSdk,
    oldExecutor,
    oldCache,
    createGate(oldRuntimeState),
    oldRuntimeState,
  );
  const compileGate = createDeferred();
  oldSdk.state.compileGate = compileGate;
  const staleRender = oldPipeline.render(
    { name: "old-runtime" },
    "$old$",
    "block",
    false,
  );
  await flushMicrotasks();
  assert.equal(oldExecutor.snapshot().active, 1);
  oldRuntimeState.disposed = true;
  const disposal = oldExecutor.dispose();
  oldCache.clear();

  const newSdk = createFakeSdk();
  const newExecutor = createExecutor(newSdk);
  const newRuntimeState = createRuntimeState();
  const newCache = new StringLruCache({
    maxEntries: 1024,
    maxBytes: 1024 * 1024,
  });
  const newPipeline = createPipeline(
    newSdk,
    newExecutor,
    newCache,
    createGate(newRuntimeState),
    newRuntimeState,
  );
  const currentResult = await newPipeline.render(
    { name: "new-runtime" },
    "$new$",
    "block",
    false,
  );
  assert.equal(currentResult.status, "compiled");
  assert.equal(newSdk.state.createCount, 1);
  assert.equal(newCache.size, 1);

  compileGate.resolve();
  oldSdk.state.compileGate = null;
  const staleResult = await staleRender;
  await disposal;
  assert.equal(staleResult.status, "stale");
  assert.equal(staleResult.value, null);
  assert.equal(oldCache.size, 0);
  assert.equal(oldSdk.state.compileCount, 1);
  assert.equal(oldSdk.state.mappedSources.size, 0);
  assert.equal(oldExecutor.snapshot().disposed, true);
  await newExecutor.dispose();
});

test("rotates contexts at a task boundary and keeps the old context on failure", async () => {
  const sdk = createFakeSdk();
  const rotationFailures = [];
  const executor = createExecutor(sdk, {
    rotateAfter: 2,
    onRotationError: (failure) => rotationFailures.push(failure.message),
  });
  const runtimeState = createRuntimeState();
  const cache = new StringLruCache({ maxEntries: 1024, maxBytes: 1024 * 1024 });
  const pipeline = createPipeline(
    sdk,
    executor,
    cache,
    createGate(runtimeState),
    runtimeState,
  );
  sdk.state.replacementFailureCount = 0;
  await pipeline.render({ name: "first" }, "$first$", "block", false);
  assert.equal(sdk.state.createCount, 1);
  sdk.state.replacementFailureCount = 1;
  await pipeline.render({ name: "second" }, "$second$", "block", false);
  await flushMicrotasks();
  assert.deepEqual(rotationFailures, ["replacement failed"]);
  assert.equal(executor.snapshot().generation, 1);
  assert.equal(sdk.state.compileCount, 2);
  const thirdResult = await pipeline.render(
    { name: "third" },
    "$third$",
    "block",
    false,
  );
  assert.equal(thirdResult.status, "compiled");
  assert.equal(sdk.state.initCount, 1);
  await pipeline.render({ name: "fourth" }, "$fourth$", "block", false);
  await flushMicrotasks();
  assert.equal(sdk.state.createCount, 3);
  assert.equal(sdk.state.initCount, 2);
  assert.equal(executor.snapshot().generation, 2);
  assert.equal(sdk.state.compileCount, 4);
  assert.equal(sdk.state.mappedSources.size, 0);
  await executor.dispose();
});

test("bounds the serial queue and rejects overflow without growing forever", async () => {
  const sdk = createFakeSdk();
  const executor = createExecutor(sdk, { maxQueued: 2 });
  const runtimeState = createRuntimeState();
  const cache = new StringLruCache({ maxEntries: 1024, maxBytes: 1024 * 1024 });
  const pipeline = createPipeline(
    sdk,
    executor,
    cache,
    createGate(runtimeState),
    runtimeState,
  );
  const compileGate = createDeferred();
  sdk.state.compileGate = compileGate;
  const first = pipeline.render({ name: "first" }, "$first$", "block", false);
  await flushMicrotasks();
  const second = pipeline.render({ name: "second" }, "$second$", "block", false);
  const third = pipeline.render({ name: "third" }, "$third$", "block", false);
  await flushMicrotasks();
  assert.equal(executor.snapshot().queued, 2);
  const overflow = await pipeline
    .render({ name: "overflow" }, "$overflow$", "block", false)
    .catch((failure) => failure);
  assert.ok(overflow instanceof SerialContextQueueFullError);
  assert.equal(overflow.maxQueued, 2);
  assert.equal(executor.snapshot().queued, 2);
  compileGate.resolve();
  sdk.state.compileGate = null;
  const results = await Promise.all([first, second, third]);
  assert.deepEqual(
    results.map((entry) => entry.status),
    ["compiled", "compiled", "compiled"],
  );
  assert.equal(sdk.state.compileCount, 3);
  await executor.dispose();
});

test("derives distinct keys from display, mode and exact source bytes", () => {
  const source = "a\r\nb\u00a0c";
  const blockMath = createTestRenderKey("block", false, source);
  const inlineMath = createTestRenderKey("inline", false, source);
  const blockRaw = createTestRenderKey("block", true, source);
  const changedSource = createTestRenderKey("block", false, "a\nb c");
  assert.ok(blockMath.startsWith("typst-compile-context/v1:"));
  assert.notEqual(blockMath, inlineMath);
  assert.notEqual(blockMath, blockRaw);
  assert.notEqual(blockMath, changedSource);
  assert.ok(blockMath.includes(JSON.stringify(source)));
  const cache = new StringLruCache({ maxEntries: 8, maxBytes: 4096 });
  cache.set(blockMath, "block-svg");
  cache.set(inlineMath, "inline-svg");
  assert.equal(cache.get(blockMath), "block-svg");
  assert.equal(cache.get(inlineMath), "inline-svg");
  assert.equal(cache.get(blockRaw), undefined);
});

test("index wiring keeps one serial execution path and an owned shutdown", async () => {
  const source = await readFile(
    new URL("../../src/index.ts", import.meta.url),
    "utf8",
  );
  const count = (pattern) => (source.match(pattern) ?? []).length;
  assert.doesNotMatch(source, /QuickLRU/);
  assert.doesNotMatch(source, /ensure_wasm/);
  assert.doesNotMatch(source, /maybe_swap_context/);
  assert.doesNotMatch(source, /_backup_context/);
  for (const removed of [
    /@myriaddreamin\/typst\.ts/,
    /\bcreateTypstCompiler\b/,
    /\bcreateTypstRenderer\b/,
    /\bpreloadFontAssets\b/,
    /\bSerialContextExecutor\b/,
    /\bwithTemporarySource\b/,
    /\bcompiler_executor\b/,
    /\binit_context\b/,
    /\bclassifyCompileOutcome\b/,
    /\bparseInlineBaselineQuery\b/,
    /runtime\.compiler\.(compile|query)\(/,
    /\.renderSvg\(/,
    /\bdata_selection\b/,
  ]) {
    assert.doesNotMatch(source, removed);
  }
  assert.equal(count(/createTypstCompileService\(/g), 2);
  // 默认和文档私有包集在同一个 dispatch 调用点分流。
  assert.equal(count(/compile_service\.compileSvg\(/g), 1);
  assert.equal(count(/scoped_worker_pool\.compileSvg\(route,request,signal\)/g), 1);
  assert.equal(count(/run_compile\(/g), 5, "块级/行内/编辑器预览/轻量公式导出/文档导出都走 run_compile");
  assert.equal(count(/compile_service\.dispose\(\)/g), 1);
  assert.equal(count(/new StringLruCache\(/g), 1);
  assert.match(source, /maxEntries: 1024/);
  assert.match(source, /maxBytes: 16 \* 1024 \* 1024/);
  assert.match(source, /trustedOrigin: location\.origin/);
  assert.match(source, /workerUrl: `\$\{getTypstWorkerUrl\(asset_base_url\)\}\$\{asset_version_query\}`/);
  const keyStart = source.indexOf("const RENDER_TEMPLATE_VERSION");
  const keyEnd = source.indexOf("const compile_service");
  assert.ok(keyStart >= 0 && keyEnd > keyStart);
  const keyBlock = source.slice(keyStart, keyEnd);
  for (const field of [
    "source",
    "display",
    "mode",
    "templateVersion",
    "engineVersion",
    "fontVersion",
    "preambleVersion",
    "style",
    "output",
    "dependencies",
  ]) {
    assert.match(keyBlock, new RegExp(`${field}:`));
  }
  assert.match(keyBlock, /mode: raw \? "raw" : "math"/);
  assert.match(keyBlock, /preambleVersion: cjkTextRule/);
  assert.match(keyBlock, /textSizePt: 13/);
  assert.match(keyBlock, /unitsPerEm: 11/);
  assert.match(keyBlock, /postprocessVersion: RENDER_POSTPROCESS_VERSION/);
  assert.match(keyBlock, /output: RENDER_OUTPUT_FORMAT/);
  assert.match(source, /preambleVersion: cjkTextRule/);
  assert.match(source, /createCompileContextKey\(\{/);
  assert.match(source, /presentationPolicyVersion: svgPresentationPolicyVersion/);
  // 呈现入口：块级/行内/编辑器预览/编辑中恢复 last-good/缓存重放/空输出占位/代码块预览等；
  // 编辑恢复与空输出恢复共用一个带主题映射的 mount 包装，悬停定位另在离屏容器中清洗探测结果。
  assert.equal(count(/mountSanitizedSvg\(/g), 8);
  assert.equal(count(/secureExistingSvg\(/g), 1);
  assert.equal(count(/prepareExistingPreview\(/g), 2);
  assert.equal(count(/finalizeBlockPresentation\(/g), 2);
  assert.equal(count(/guardBlockPresentationPreview\(/g), 2);
  const prepareStart = source.indexOf("const prepareExistingPreview");
  assert.ok(prepareStart >= 0);
  const prepareBlock = source.slice(prepareStart, prepareStart + 400);
  assert.ok(
    prepareBlock.indexOf("secureExistingSvg(shadowRoot);") <
      prepareBlock.indexOf("applyBlockPresentationTheme("),
  );
  assert.match(
    prepareBlock,
    /existing !== null && existing\.tagName\.toLowerCase\(\) === "svg"/,
  );
  assert.match(
    source,
    /mountSanitizedSvg\(shadowRoot, cached_svg\);[\s\S]{0,400}finalizeBlockPresentation\([\s\S]{0,400}guardBlockPresentationPreview\(shadowRoot, previousSvg, presentation\);/,
  );
  assert.match(
    source,
    /const svgElem = mountSanitizedSvg\(commit_shadow_root, compiled\.svg\);[\s\S]{0,400}finalizeBlockPresentation\([\s\S]{0,400}guardBlockPresentationPreview\(commit_shadow_root, previousSvg, presentation\);[\s\S]{0,700}cache_presented_svg/,
  );
  assert.match(source, /lru_cache\.set\(render_key, serializePresentedSvg\(svgElem\)\)/);
  // 两处呈现失败才删共享键；资源变化选择新键，不驱逐其他文档仍有效的快照。
  assert.equal(count(/lru_cache\.delete\(render_key\)/g), 2);
  assert.equal(count(/render_key = apply_resource_render_key\(element, render_key, snapshot\.resources\)/g), 2);
  assert.doesNotMatch(source, /shadowRoot\.innerHTML\s*=/);
  assert.doesNotMatch(source, /commit_shadow_root\.innerHTML/);
  assert.doesNotMatch(source, /svgElem\.firstElementChild\.innerHTML/);
  assert.match(source, /private runtimeStop: \(\(\) => void\) \| null = null/);
  assert.match(source, /private disposed = false/);
  assert.match(
    source,
    /onunload\(\) \{\s*if \(this\.disposed\) \{\s*return;\s*\}\s*this\.disposed = true;/,
  );
  assert.match(source, /let stopped = false;/);
  assert.match(source, /const previous_stop = this\.runtimeStop;/);
  const shutdown = /    const stop_runtime = \(\) => \{\n([\s\S]*?)\n    \};/.exec(source)?.[1];
  assert.ok(shutdown?.includes("compile_service.dispose();"));
  assert.ok(count(/if \(stopped\)/g) >= 10);
  assert.ok(count(/if \(stopped \|\| !request\.isCurrent\(\)\)/g) >= 2);
  assert.match(source, /if \(stopped \|\| !context\?\.element\) \{/);
  assert.match(source, /resolve_typst\(context\.element, context\)/);
  assert.match(
    source,
    // 档位写入走权威读合并（保留 fonts 等字段），写不确认就不切换档位。
    /await write_settings_patch\(\{ mode \}\);[\s\S]{0,220}if \(stopped\) \{/,
  );
  assert.match(source, /const next = \{ \.\.\.\(before\.missing === true \? \{\} : before\.data as Record<string, unknown>\), \.\.\.patch \};/);
  assert.match(source, /release_claims\(\{ removeHostClaim: true, rerender: true, clearFallbackExemption: true \}\);/);
  assert.match(source, /compile_service\.dispose\(\)/);
  assert.match(source, /lru_cache\.clear\(\)/);
  assert.match(source, /observer\.disconnect\(\)/);
  assert.match(source, /style\?\.remove\(\)/);
  assert.match(source, /__typstNextRenderMode === render_mode_api/);
  assert.match(source, /pending_timers\.add\(/);
  assert.ok(source.includes("clearTimeout(timer)"));
  assert.ok(
    source.indexOf("stop_runtime();") <
      source.lastIndexOf('unregisterMathRenderer("siyuan-typst-math")'),
  );
  const registryStart = source.indexOf('registerMathRenderer("siyuan-typst-math"');
  assert.ok(registryStart >= 0);
  assert.match(
    source.slice(registryStart, registryStart + 400),
    /canRender: \(context: MathRenderContext\) => \{[\s\S]{0,200}if \(stopped \|\| !context\?\.element\) \{[\s\S]{0,300}resolve_typst\(context\.element, context\)/,
  );
});

// ---- E1-05：诊断位置映射回用户公式源码 -------------------------------------

// index.ts 依赖宿主 DOM，无法在 node 测试里整体加载；这里用最小假目标复现
// presentCompileDiagnostic 的呈现面，并另外用源码断言固定 index 的接线形状。
class DiagnosticFakeNode {
  constructor(documentRef, tagName) {
    this.ownerDocument = documentRef;
    this.tagName = tagName.toUpperCase();
    this.children = [];
    this.attributes = new Map();
    this.text = "";
  }

  get firstElementChild() {
    return this.children[0] ?? null;
  }

  get textContent() {
    return this.text + this.children.map((child) => child.textContent).join("");
  }

  set textContent(value) {
    this.text = String(value ?? "");
    this.children = [];
  }

  set innerHTML(value) {
    throw new Error("diagnostic view must never write innerHTML");
  }

  append(...nodes) {
    this.children.push(...nodes);
  }

  replaceChildren(...nodes) {
    this.children = [];
    this.append(...nodes);
  }

  setAttribute(name, value) {
    this.attributes.set(name, String(value));
  }
}

function createDiagnosticTarget() {
  const documentRef = {
    createdTags: [],
    createElement(tagName) {
      this.createdTags.push(tagName);
      return new DiagnosticFakeNode(this, tagName);
    },
  };
  return { documentRef, target: new DiagnosticFakeNode(documentRef, "shadow-root") };
}

// 测试侧独立换算引擎坐标（worker 原样透传的模板内坐标：
// 0 基行号 + 0 基 Unicode 代码点列，见 docs/engineering/evidence/E1-05/
// engine-range-convention.json）。用户侧显示仍是 1 基代码点列。
function absolutePositionOf(source, offset) {
  const before = source.slice(0, offset).split("\n");
  return `${before.length - 1}:${[...before.at(-1)].length}`;
}

function userPositionOf(content, offset) {
  const before = content.slice(0, offset).split("\n");
  return `${before.length}:${[...before.at(-1)].length + 1}`;
}

for (const [display, raw] of [
  ["block", false],
  ["inline", false],
]) {
  test(`compile errors in ${display} math surface user-relative positions through the index wiring`, () => {
    const content = "a + b\nc";
    const prepared = prepareMathSource({ content, raw, display });
    // 与 index 相同的接线：source 进 Worker，偏移只从变体取一次。
    const context = {
      composedSource: prepared.source,
      userOffset: mathSourceContentOffset({ raw, display }),
      userLength: content.length,
    };
    assert.equal(context.userOffset, prepared.userOffset);

    const errorAt = content.indexOf("b");
    const errorEnd = errorAt + 1;
    const range = `${absolutePositionOf(prepared.source, context.userOffset + errorAt)}-${absolutePositionOf(prepared.source, context.userOffset + errorEnd)}`;
    const outcome = classifyCompileOutcome({
      diagnostics: [
        {
          severity: "error",
          message: "unknown variable: b",
          package: null,
          path: "/project/.jobs/job-7.typ",
          range,
        },
      ],
    });
    assert.equal(outcome.status, "compile-error");
    // classify 产物本身不带新字段，映射只在呈现前发生。
    assert.equal("origin" in outcome.diagnostics[0], false);

    const located = locateCompileOutcome(outcome, context);
    const expected = `${userPositionOf(content, errorAt)}-${userPositionOf(content, errorEnd)}`;
    assert.equal(located.diagnostics[0].origin, "user");
    assert.equal(located.diagnostics[0].userRange, expected);
    // worker 原始位置仍在数据结构里，保留给模板来源的显示路径。
    assert.equal(located.diagnostics[0].range, range);

    const { documentRef, target } = createDiagnosticTarget();
    presentCompileDiagnostic(target, located);
    assert.match(target.textContent, new RegExp(`\\[error\\] <${expected}>: unknown variable: b`), "no language-bearing prefix in the location");
    assert.doesNotMatch(target.textContent, /用户公式|Typst 编译失败/);
    assert.equal(target.textContent.includes("/project/.jobs/job-7.typ"), false);
    assert.equal(documentRef.createdTags.every((tagName) => tagName === "div"), true);
  });
}

test("template-region diagnostics keep the virtual path even when they look nearby", () => {
  const content = "a + b";
  const prepared = prepareMathSource({ content, raw: false, display: "block" });
  const context = {
    composedSource: prepared.source,
    userOffset: prepared.userOffset,
    userLength: content.length,
  };
  const outcome = classifyCompileOutcome({
    diagnostics: [
      {
        severity: "error",
        message: "unexpected token",
        package: null,
        path: "/project/.jobs/job-7.typ",
        range: "3:0-3:19",
      },
    ],
  });
  const located = locateCompileOutcome(outcome, context);
  assert.equal(located.diagnostics[0].origin, "template");
  assert.equal(located.diagnostics[0].userRange, null);
  const { target } = createDiagnosticTarget();
  presentCompileDiagnostic(target, located);
  assert.equal(target.textContent.includes("</project/.jobs/job-7.typ, 3:0-3:19>"), true);
  assert.doesNotMatch(target.textContent, /用户公式/);
});

test("index wiring maps diagnostics before presenting and keeps the pinned call shape", async () => {
  const source = await readFile(
    new URL("../../src/index.ts", import.meta.url),
    "utf8",
  );
  const count = (pattern) => (source.match(pattern) ?? []).length;
  assert.match(
    source,
    /import \{ locateCompileDiagnostic, locateCompileOutcome, type UserSourceContext \} from "\.\/renderer\/diagnostic-source-map\.ts";/,
  );
  assert.equal(count(/userOffset: prepared\.userOffset/g), 4, "diagnostics reuse the offset from the exact prepared source");
  assert.equal(count(/locateCompileOutcome\(compiled_result\.outcome, display_math_context\)/g), 1);
  assert.equal(count(/locateCompileOutcome\(compiled_result\.outcome, inline_math_context\)/g), 1);
  assert.equal(count(/const compiled_result = await compile_through_scheduler\(/g), 2);
  assert.match(source, /warnings\.map\(item => locateCompileDiagnostic\(item, context\)\);\s*native_editor\.diagnostics\?\.\(element, body, located\);/);
  assert.equal(count(/native_editor\.diagnostics\?\.\(element, typst_content, compiled\.outcome\.diagnostics\)/g), 2);
  // 错误定位保留原分支；成功 warning 只映射诊断，不改 SVG。
  assert.equal(count(/compiled_result\.kind === "compile-error"/g), 2);
  assert.equal(count(/presentCompileWarnings\(commit_shadow_root, editor_warnings\(element, typst_content, compiled\.diagnostics, (?:display|inline)_math_context\)(?:, \{ display: "inline" \})?\)/g), 2);
  // 行内必须显式声明 inline 呈现，否则块级面板会再次把行内公式撑成整行。
  assert.equal(count(/presentCompileWarnings\(commit_shadow_root, editor_warnings\(element, typst_content, compiled\.diagnostics, inline_math_context\), \{ display: "inline" \}\)/g), 1);
  // 既有呈现调用点与参数形状不变；E3-01 起诊断先经 annotate_preset_diagnostics 加工
  // （剔除内部 job 路径 + 命中预设时追加"哪一层第几行"），所以断言放宽到"仍调用 presentCompileDiagnostic
  // 且传入的是加工后的 outcome"。
  assert.equal(count(/presentCompileDiagnostic\(/g), 6);
  assert.equal(count(/annotate_preset_diagnostics\(compiled\.outcome, mapPreparedPreset\(/g), 2);
  // 行内、块级和编辑器预览共享同一模板计划；取同一个 .source 交给 Worker。
  assert.equal(count(/prepareMathSource\(/g), 2);
  assert.match(source, /const prepared=prepareMathSource\(\{content,raw:resolved\.raw,display,preamble:preset\.preamble,fonts,processor:preset\.processor\}\)/);
  assert.equal(count(/const (?:displayMathTemplate|template) = prepared\.source;/g), 2);
});
