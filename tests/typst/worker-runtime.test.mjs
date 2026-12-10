import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { LOCATE_JOB_SOURCE_PATH_PATTERN } from "../../src/renderer/diagnostic-source-map.ts";
import { setImmediate as immediate } from "node:timers/promises";
import {
  createTypstWorkerRuntime,
} from "../../src/typst/worker-runtime.ts";
import {
  getRuntimeEngineIdentity,
  runtimeAssetVirtualPath,
  sha256Hex,
} from "../../src/typst/runtime-assets.ts";
import { validateMainMessage, validateWorkerMessage } from "../../src/typst/worker-protocol.ts";

const origin = "http://127.0.0.1:6806";
const pluginName = "siyuan-typst-math";
const assetBaseUrl = `${origin}/plugins/${pluginName}/`;
const deploymentAssetBaseUrl = `${origin}/deployment/plugins/${pluginName}/`;
const digestA = "a".repeat(64);
const digestB = "b".repeat(64);
const fullBudgets = {
  maxSourceBytes: 262144,
  maxOutputBytes: 33554432,
  maxResources: 512,
  maxResourceBytes: 67108864,
  maxTotalResourceBytes: 134217728,
};
const fakeAssetBytes = {
  "fonts/Fake-Regular.ttf": [1, 2, 3, 4],
  "fonts/Fake-Bold.ttf": [5, 6, 7],
};
const runtimeIdentity = await getRuntimeEngineIdentity();
const fakeAssets = await Promise.all(
  Object.entries(fakeAssetBytes).map(async ([path, values]) => {
    const buffer = Uint8Array.from(values).buffer;
    return { path, size: buffer.byteLength, sha256: await sha256Hex(buffer) };
  }),
);
const defaultSvg = '<svg class="typst-svg" viewBox="0 0 138 13" data-width="138" data-height="13"><g></g></svg>';
const mainFilePath = "/project/.jobs/job-0.typ";

let nextJobId = 1;

function fakeAssetEntries(transform = (entry) => entry) {
  return fakeAssets.map((asset) => {
    const entry = {
      virtualPath: runtimeAssetVirtualPath(asset),
      role: "font",
      sizeBytes: asset.size,
      sha256: asset.sha256,
      payload: { type: "bytes", bytes: Uint8Array.from(fakeAssetBytes[asset.path]).buffer },
    };
    return transform(entry, asset);
  });
}

function initializeMessage(overrides = {}) {
  const message = {
    protocolVersion: 1,
    kind: "initialize",
    workerInstanceId: "worker-1",
    generation: 1,
    engine: runtimeIdentity,
    assetBaseUrl,
    budgets: { ...fullBudgets },
    ...overrides,
  };
  if (!("assets" in overrides)) message.assets = fakeAssetEntries();
  if (message.assets === undefined) delete message.assets;
  return message;
}

function compileContext(overrides = {}) {
  return {
    source: "#set page(width: auto, height: auto, margin: 0pt)\nprepared body",
    inputs: { "sys-input": "value" },
    mode: "document",
    display: "block",
    format: "svg",
    templateVersion: "prepared-v1",
    preambleDigest: digestA,
    presetDigest: digestA,
    fontDigest: runtimeIdentity.fontDigest,
    dependencyDigest: digestA,
    hostPostProcessVersion: "host-1",
    textSize: 13,
    displayScale: 1,
    colorMode: "original",
    baselinePolicy: "none",
    maxWidth: null,
    resources: [],
    ...overrides,
  };
}

function compileMessage({ context = {}, jobId = nextJobId++, ...overrides } = {}) {
  return {
    protocolVersion: 1,
    kind: "compile",
    workerInstanceId: "worker-1",
    generation: 1,
    ...overrides,
    job: { jobId, context: compileContext(context) },
  };
}

function deferred() {
  let resolvePromise = () => undefined;
  const promise = new Promise((resolve) => {
    resolvePromise = resolve;
  });
  return { promise, resolve: resolvePromise };
}

function createFakeEngine(behaviors = {}) {
  const calls = { compile: [], query: [], renders: [], unmapped: [], mapped: [], sources: [], sessions: [], manipulates: [] };
  const session = {};
  const compiler = {
    addSource(path, source) {
      calls.sources.push({ path, source });
    },
    mapShadow(path, content) {
      // E3-03：资源 VFS 挂载（记录路径与字节数即可，替身不需要真的存内容）
      calls.mapped.push({ path, bytes: typeof content === "string" ? content.length : content.byteLength });
    },
    unmapShadow(path) {
      calls.unmapped.push(path);
      if (behaviors.onUnmap !== undefined) behaviors.onUnmap(path);
    },
    async compile(options) {
      calls.compile.push(options);
      if (behaviors.compile !== undefined) return await behaviors.compile(options, calls);
      return { result: new Uint8Array([9, 8, 7]), diagnostics: [] };
    },
    async query(options) {
      calls.query.push(options);
      if (behaviors.query !== undefined) return await behaviors.query(options, calls);
      return [{ value: "5.5pt" }];
    },
  };
  const renderer = {
    async runWithSession(operation) {
      calls.sessions.push(session);
      try { return await operation(session); }
      finally { behaviors.onSessionExit?.(session); }
    },
    manipulateData(options) {
      calls.manipulates.push(options);
    },
    async renderSvg(options) {
      calls.renders.push(options);
      if (behaviors.renderSvg !== undefined) return await behaviors.renderSvg(options, calls);
      return defaultSvg;
    },
    retrievePagesInfoFromSession() {
      if (behaviors.pageInfo !== undefined) return behaviors.pageInfo();
      return [{ pageOffset: 0, width: 138, height: 13 }];
    },
  };
  const factory = async (request) => {
    calls.request = request;
    if (behaviors.factory !== undefined) return await behaviors.factory(request);
    return {
      identity: request.identity,
      compiler,
      renderer,
      ...(behaviors.engineDispose === undefined ? {} : { dispose: behaviors.engineDispose }),
    };
  };
  return { calls, factory, compiler, renderer };
}

function createHarness(options = {}) {
  const fake = createFakeEngine(options.behaviors);
  const posted = [];
  const runtime = createTypstWorkerRuntime({
    postMessage: options.postMessage ?? ((message, transfer) => {
      posted.push({ message, transfer: transfer ?? [] });
    }),
    trustedOrigin: origin,
    assetBaseUrl: options.assetBaseUrl ?? assetBaseUrl,
    pluginName,
    engineFactory: options.useSdk ? undefined : (options.engineFactory ?? fake.factory),
    expectedAssets: options.productionAssets ? undefined : (options.expectedAssets ?? fakeAssets),
    ...(options.assetStorageMode === undefined ? {} : { assetStorageMode: options.assetStorageMode }),
    ...(options.assetsVerifier === undefined ? {} : { assetsVerifier: options.assetsVerifier }),
    ...(options.onFatalTransportError === undefined ? {} : { onFatalTransportError: options.onFatalTransportError }),
  });
  const messages = () => posted.map((entry) => entry.message);
  const ofKind = (kind) => messages().filter((message) => message.kind === kind);
  const lastOfKind = (kind) => [...ofKind(kind)].reverse()[0];
  const results = () => ofKind("result");
  const resultFor = (jobId) => results().find((message) => message.jobId === jobId);
  return { runtime, fake, posted, messages, ofKind, lastOfKind, results, resultFor };
}

async function readyHarness(options = {}) {
  const harness = createHarness(options);
  await harness.runtime.receive(initializeMessage(options.initializeOverrides));
  return harness;
}

async function waitForResult(harness, jobId) {
  for (let attempt = 0; attempt < 400; attempt += 1) {
    const result = harness.resultFor(jobId);
    if (result !== undefined) return result;
    await immediate();
  }
  throw new Error(`job ${jobId} did not settle`);
}

async function waitForRecordedResult(posted, jobId) {
  for (let attempt = 0; attempt < 400; attempt += 1) {
    const result = posted
      .map((entry) => entry.message)
      .find((message) => message.kind === "result" && message.jobId === jobId);
    if (result !== undefined) return result;
    await immediate();
  }
  throw new Error(`job ${jobId} did not post a result`);
}

function assertRuntimeMessages(harness) {
  for (const message of harness.messages()) {
    const validated = validateWorkerMessage(message, {
      trustedOrigin: origin,
      trustedPluginName: pluginName,
      assetBaseUrl,
      budgets: fullBudgets,
    });
    assert.equal(validated.ok, true, `outgoing message ${message.kind} must validate`);
  }
}

async function settleCompile(overrides = {}, options = {}) {
  const harness = await readyHarness(options);
  const message = compileMessage(overrides);
  await harness.runtime.receive(message);
  return { harness, message, jobId: message.job.jobId, result: await waitForResult(harness, message.job.jobId) };
}

test("initialize reports ready with the anchored engine identity", async () => {
  const harness = await readyHarness();
  const ready = harness.lastOfKind("ready");
  assert.equal(ready.workerInstanceId, "worker-1");
  assert.equal(ready.generation, 1);
  assert.deepEqual(ready.engine, runtimeIdentity);
  assert.equal(harness.fake.calls.request.identity.sdkVersion, "0.6.1-rc3");
  assert.equal(harness.fake.calls.request.assetBaseUrl, assetBaseUrl);
  assert.deepEqual(harness.fake.calls.request.budgets, fullBudgets);
  assert.equal(harness.fake.calls.request.fonts.length, fakeAssets.length);
  assert.equal(harness.fake.calls.request.totalAssetBytes, 7);
  assert.equal(harness.fake.calls.request.compilerWasm, null);
  assert.equal(harness.fake.calls.request.rendererWasm, null);
  assertRuntimeMessages(harness);
});

test("initialize rejects an engine identity that differs from the compiled anchor", async () => {
  const harness = createHarness();
  const message = initializeMessage({ engine: { ...runtimeIdentity, compilerSha256: digestB } });
  await harness.runtime.receive(message);
  const error = harness.lastOfKind("error");
  assert.equal(error.code, "engine-mismatch");
  assert.equal(harness.ofKind("ready").length, 0);
  assert.equal(harness.fake.calls.request, undefined);
});

test("initialize rejects a mismatched trusted deployment prefix", async () => {
  const harness = createHarness({ assetBaseUrl: deploymentAssetBaseUrl });
  await harness.runtime.receive(initializeMessage({ assetBaseUrl }));
  assert.equal(harness.lastOfKind("error").code, "protocol-invalid");
  assert.equal(harness.ofKind("ready").length, 0);
});

test("initialize accepts a trusted deployment prefix when the payload matches", async () => {
  const harness = createHarness({ assetBaseUrl: deploymentAssetBaseUrl });
  await harness.runtime.receive(initializeMessage({ assetBaseUrl: deploymentAssetBaseUrl }));
  assert.equal(harness.ofKind("ready").length, 1);
  assert.equal(harness.fake.calls.request.assetBaseUrl, deploymentAssetBaseUrl);
});

test("runtime construction rejects decorated or credentialed asset bases up front", () => {
  // task-6：带凭据的 base 曾在构造期通过，随后 initialize 静默 fatal；空 ?/# 由原文检查拒绝。
  const host = new URL(origin).host;
  for (const base of [
    `${assetBaseUrl}?`,
    `${assetBaseUrl}#`,
    `${assetBaseUrl}?a`,
    `http://user:pass@${host}/plugins/${pluginName}/`,
    `http://user@${host}/plugins/${pluginName}/`,
  ]) {
    assert.throws(
      () => createHarness({ assetBaseUrl: base }),
      (error) => error?.code === "invalid-options",
      `expected ${base} to be rejected as invalid-options`,
    );
  }
  assert.doesNotThrow(() => createHarness({ assetBaseUrl: deploymentAssetBaseUrl }));
});

test("initialize rejects an advertised asset size that differs from the pinned size", async () => {
  const harness = createHarness();
  const assets = fakeAssetEntries((entry) => {
    if (entry.virtualPath.endsWith("Fake-Regular.ttf")) {
      return { ...entry, sizeBytes: 5, payload: { type: "bytes", bytes: new ArrayBuffer(5) } };
    }
    return entry;
  });
  await harness.runtime.receive(initializeMessage({ assets }));
  assert.equal(harness.lastOfKind("error").code, "assets-mismatch");
  assert.equal(harness.ofKind("ready").length, 0);
});

test("initialize rejects a declared digest that differs from the pinned digest", async () => {
  const harness = createHarness();
  const assets = fakeAssetEntries((entry) => entry.virtualPath.endsWith("Fake-Bold.ttf") ? { ...entry, sha256: digestB } : entry);
  await harness.runtime.receive(initializeMessage({ assets }));
  assert.equal(harness.lastOfKind("error").code, "assets-mismatch");
});

test("initialize rejects tampered asset bytes that keep the pinned declared digest", async () => {
  const harness = createHarness();
  const assets = fakeAssetEntries((entry) => entry.virtualPath.endsWith("Fake-Regular.ttf")
    ? { ...entry, payload: { type: "bytes", bytes: Uint8Array.from([4, 3, 2, 1]).buffer } }
    : entry);
  await harness.runtime.receive(initializeMessage({ assets }));
  const error = harness.lastOfKind("error");
  assert.equal(error.code, "assets-mismatch");
  assert.match(error.detail, /pinned digest/);
});

test("initialize rejects missing, extra, wrong-role, and non-byte bootstrap assets", async () => {
  const missing = fakeAssetEntries().slice(0, 1);
  const missingHarness = createHarness();
  await missingHarness.runtime.receive(initializeMessage({ assets: missing }));
  assert.equal(missingHarness.lastOfKind("error").code, "assets-mismatch");

  const extraHarness = createHarness();
  const extra = [...fakeAssetEntries(), {
    virtualPath: "/project/.typst-assets/fonts/Fake-Extra.ttf",
    role: "font",
    sizeBytes: 1,
    sha256: digestA,
    payload: { type: "bytes", bytes: new ArrayBuffer(1) },
  }];
  await extraHarness.runtime.receive(initializeMessage({ assets: extra }));
  assert.equal(extraHarness.lastOfKind("error").code, "assets-mismatch");

  const roleHarness = createHarness();
  const wrongRole = fakeAssetEntries((entry) => ({ ...entry, role: "asset" }));
  await roleHarness.runtime.receive(initializeMessage({ assets: wrongRole }));
  assert.equal(roleHarness.lastOfKind("error").code, "assets-mismatch");

  const textHarness = createHarness();
  const textPayload = fakeAssetEntries((entry) => entry.virtualPath.endsWith("Fake-Regular.ttf")
    ? { ...entry, payload: { type: "text", text: "abcd" } }
    : entry);
  await textHarness.runtime.receive(initializeMessage({ assets: textPayload }));
  assert.equal(textHarness.lastOfKind("error").code, "assets-mismatch");

  const urlHarness = createHarness();
  const urlPayload = fakeAssetEntries((entry) => entry.virtualPath.endsWith("Fake-Regular.ttf")
    ? { ...entry, payload: { type: "bundled-url", url: `${assetBaseUrl}fonts/Fake-Regular.ttf` } }
    : entry);
  await urlHarness.runtime.receive(initializeMessage({ assets: urlPayload }));
  assert.equal(urlHarness.lastOfKind("error").code, "assets-mismatch");
});

test("initialize rejects duplicate virtual paths and over-budget bootstrap assets", async () => {
  const duplicateHarness = createHarness();
  const entries = fakeAssetEntries();
  await duplicateHarness.runtime.receive(initializeMessage({ assets: [entries[0], { ...entries[0] }] }));
  assert.equal(duplicateHarness.lastOfKind("error").code, "protocol-invalid");

  const budgetHarness = createHarness();
  await budgetHarness.runtime.receive(initializeMessage({ budgets: { ...fullBudgets, maxTotalResourceBytes: 6 } }));
  const error = budgetHarness.lastOfKind("error");
  assert.equal(error.code, "protocol-invalid");
  assert.match(error.detail, /total declared bytes/);
});

test("production bootstrap anchor rejects a smaller untrusted bootstrap set", async () => {
  const harness = createHarness({ productionAssets: true });
  await harness.runtime.receive(initializeMessage());
  const error = harness.lastOfKind("error");
  assert.equal(error.code, "assets-mismatch");
  assert.equal(harness.ofKind("ready").length, 0);
});

test("fallback bootstrap loads only pinned same-origin asset URLs and verifies bytes", async () => {
  const requested = [];
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async (url, init) => {
    requested.push({ url, init });
    const path = fakeAssets.find((asset) => String(url).endsWith(asset.path));
    if (path === undefined) return { ok: false, status: 404, arrayBuffer: async () => new ArrayBuffer(0) };
    return { ok: true, status: 200, arrayBuffer: async () => Uint8Array.from(fakeAssetBytes[path.path]).buffer };
  };
  try {
    const harness = await readyHarness({ initializeOverrides: { assets: undefined } });
    assert.equal(harness.ofKind("ready").length, 1);
    assert.deepEqual(requested.map((entry) => String(entry.url)), fakeAssets.map((asset) => `${assetBaseUrl}${asset.path}`));
    for (const entry of requested) {
      assert.equal(entry.init.redirect, "error");
      assert.equal(entry.init.credentials, "same-origin");
      assert.equal(entry.init.cache, "no-store");
    }
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("fallback bootstrap reports a load failure for a digest mismatch", async () => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async () => ({ ok: true, status: 200, arrayBuffer: async () => new ArrayBuffer(4) });
  try {
    const harness = createHarness({ initializeOverrides: { assets: undefined } });
    await harness.runtime.receive(initializeMessage({ assets: undefined }));
    const error = harness.lastOfKind("error");
    assert.equal(error.code, "assets-load-failed");
    assert.equal(harness.ofKind("ready").length, 0);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("fallback bootstrap rejects out-of-prefix and non-canonical asset paths before any fetch", async () => {
  const attempts = [];
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async (...args) => {
    attempts.push(args);
    return { ok: true, status: 200, arrayBuffer: async () => new ArrayBuffer(4) };
  };
  try {
    for (const path of [
      "../evil.ttf",
      "/fonts/Fake-Regular.ttf",
      "fonts/Fake-Regular.ttf?download=1",
      "https://evil.test/fonts/Fake-Regular.ttf",
    ]) {
      const harness = createHarness({ expectedAssets: [{ path, size: 4, sha256: digestA }] });
      await harness.runtime.receive(initializeMessage({ assets: undefined }));
      assert.equal(harness.lastOfKind("error").code, "assets-load-failed", `expected ${path} to fail before fetch`);
      assert.equal(harness.ofKind("ready").length, 0);
    }
    assert.equal(attempts.length, 0);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("an injected bootstrap verifier is used as the trusted test seam", async () => {
  const seen = [];
  const harness = await readyHarness({
    assetsVerifier: async (input) => {
      seen.push(input);
      return { compilerWasm: null, rendererWasm: null, fonts: [], totalAssetBytes: 0 };
    },
  });
  assert.equal(seen.length, 1);
  assert.equal(seen[0].assets.length, fakeAssets.length);
  assert.equal(seen[0].trustedOrigin, origin);
  assert.deepEqual(seen[0].expectedAssets, fakeAssets);
  assert.equal(harness.ofKind("ready").length, 1);
});

test("an initialization failure is terminal until a new worker instance replaces it", async () => {
  const harness = createHarness();
  await harness.runtime.receive(initializeMessage({ engine: { ...runtimeIdentity, fontDigest: digestB } }));
  assert.equal(harness.lastOfKind("error").code, "engine-mismatch");
  await harness.runtime.receive(initializeMessage());
  assert.equal(harness.lastOfKind("error").code, "runtime-failed");
  await harness.runtime.receive(compileMessage());
  assert.equal(harness.lastOfKind("error").code, "runtime-failed");
  assert.equal(harness.ofKind("ready").length, 0);
});

test("an engine factory failure reports initialize-failed without ready", async () => {
  const harness = createHarness({ behaviors: { factory: async () => { throw new Error("sdk bootstrap failed"); } } });
  await harness.runtime.receive(initializeMessage());
  const error = harness.lastOfKind("error");
  assert.equal(error.code, "initialize-failed");
  assert.match(error.detail, /sdk bootstrap failed/);
});

test("an engine factory identity mismatch is rejected", async () => {
  const harness = createHarness({
    behaviors: {
      factory: async (request) => ({
        identity: { ...request.identity, rendererSha256: digestB },
        compiler: {},
        renderer: {},
      }),
    },
  });
  await harness.runtime.receive(initializeMessage());
  assert.equal(harness.lastOfKind("error").code, "engine-mismatch");
});

test("missing WebCrypto produces a clear initialization failure", async () => {
  const descriptor = Object.getOwnPropertyDescriptor(globalThis, "crypto");
  delete globalThis.crypto;
  try {
    const harness = createHarness();
    await harness.runtime.receive(initializeMessage());
    const error = harness.lastOfKind("error");
    assert.equal(error.code, "initialize-failed");
    assert.match(error.detail, /WebCrypto/);
  } finally {
    if (descriptor !== undefined) Object.defineProperty(globalThis, "crypto", descriptor);
  }
});

test("compile before initialize is rejected without touching the engine", async () => {
  const harness = createHarness();
  const message = compileMessage();
  await harness.runtime.receive(message);
  const error = harness.lastOfKind("error");
  assert.equal(error.code, "not-initialized");
  assert.equal(error.jobId, message.job.jobId);
  assert.equal(error.workerInstanceId, "worker-1");
  assert.equal(harness.fake.calls.compile.length, 0);
});

test("compile rejects stale instances, stale generations, and reused job ids", async () => {
  const harness = await readyHarness();
  const jobId = nextJobId++;
  await harness.runtime.receive(compileMessage({ jobId, workerInstanceId: "worker-2" }));
  assert.equal(harness.lastOfKind("error").code, "invalid-instance");
  await harness.runtime.receive(compileMessage({ jobId, generation: 2 }));
  assert.equal(harness.lastOfKind("error").code, "stale-generation");
  await harness.runtime.receive(compileMessage({ jobId }));
  const firstResult = await waitForResult(harness, jobId);
  assert.equal(firstResult.outcome.type, "success");
  await harness.runtime.receive(compileMessage({ jobId }));
  assert.equal(harness.lastOfKind("error").code, "duplicate-job");
  assert.equal(harness.fake.calls.compile.length, 1);
});

test("compile only executes one job at a time and keeps input records per job", async () => {
  const gate = deferred();
  const compileCalls = [];
  const harness = await readyHarness({
    behaviors: {
      compile: async (options) => {
        compileCalls.push(options);
        if (compileCalls.length === 1) await gate.promise;
        return { result: new Uint8Array([1]), diagnostics: [] };
      },
    },
  });
  const firstMessage = compileMessage({ context: { inputs: { first: "1" } } });
  const secondMessage = compileMessage({ context: { inputs: { second: "2" } } });
  await harness.runtime.receive(firstMessage);
  await harness.runtime.receive(secondMessage);
  await immediate();
  assert.equal(compileCalls.length, 1);
  gate.resolve();
  await waitForResult(harness, firstMessage.job.jobId);
  await waitForResult(harness, secondMessage.job.jobId);
  assert.equal(compileCalls.length, 2);
  assert.deepEqual(compileCalls[0].inputs, { first: "1" });
  assert.deepEqual(compileCalls[1].inputs, { second: "2" });
  assert.notEqual(compileCalls[0].inputs, compileCalls[1].inputs);
});

test("compiled svg results use the fixed static render options and root metadata", async () => {
  const { harness, result } = await settleCompile();
  assert.equal(result.outcome.type, "success");
  const page = result.outcome.artifact.pages[0];
  assert.equal(page.pageIndex, 0);
  assert.equal(page.svg, defaultSvg);
  assert.deepEqual(page.viewBox, { x: 0, y: 0, width: 138, height: 13 });
  assert.deepEqual(page.naturalSizePt, { width: 138, height: 13 });
  assert.equal(page.inkBounds, null);
  assert.equal("inlineBaselineEm" in page, false);
  assert.deepEqual(result.outcome.cache, { hit: false });
  assert.equal(harness.fake.calls.renders.length, 1);
  assert.deepEqual(harness.fake.calls.renders[0].data_selection, { body: true, defs: true, css: false, js: false });
  assert.equal(harness.fake.calls.manipulates[0].action, "reset");
  assert.deepEqual([...harness.fake.calls.manipulates[0].data], [9, 8, 7]);
  assert.deepEqual(harness.fake.calls.renders[0].renderSession, harness.fake.calls.sessions[0]);
  assert.deepEqual(harness.fake.calls.sources.map((entry) => entry.path), [mainFilePath]);
  assert.deepEqual(harness.fake.calls.unmapped, [mainFilePath]);
  assert.match(mainFilePath, LOCATE_JOB_SOURCE_PATH_PATTERN);
  assert.equal(Number.isFinite(result.outcome.timings.compileMs), true);
  assert.equal(Number.isFinite(result.outcome.timings.renderMs), true);
  assert.equal(Number.isFinite(result.outcome.timings.queryMs), true);
  assertRuntimeMessages(harness);
});

test("inline baseline policy queries the fixed label selector and converts points", async () => {
  const { harness, result } = await settleCompile({ context: { baselinePolicy: "inline-metadata", inputs: { baseline: "on" } } });
  assert.equal(result.outcome.type, "success");
  assert.equal(result.outcome.artifact.pages[0].inlineBaselineEm, 0.5);
  assert.equal(harness.fake.calls.query.length, 1);
  assert.equal(harness.fake.calls.query[0].selector, "<label>");
  assert.deepEqual(harness.fake.calls.query[0].inputs, { baseline: "on" });
  assert.equal(harness.fake.calls.query[0].mainFilePath, mainFilePath);
});

test("invalid inline baseline metadata returns a typed infrastructure error", async () => {
  const harness = await readyHarness({ behaviors: { query: async () => [{ value: "5.5" }] } });
  const message = compileMessage({ context: { baselinePolicy: "inline-metadata" } });
  await harness.runtime.receive(message);
  const result = await waitForResult(harness, message.job.jobId);
  assert.equal(result.outcome.type, "infrastructure-error");
  assert.equal(result.outcome.code, "baseline-query-failed");
});

test("pdf compilation returns exact bytes and never renders svg", async () => {
  const { harness, result } = await settleCompile({ context: { format: "pdf" } });
  assert.equal(result.outcome.type, "success");
  const artifact = result.outcome.artifact;
  assert.equal(artifact.format, "pdf");
  assert.equal(artifact.mediaType, "application/pdf");
  assert.equal(artifact.pageCount, null);
  assert.deepEqual([...new Uint8Array(artifact.bytes)], [9, 8, 7]);
  assert.equal(harness.fake.calls.renders.length, 0);
  assert.equal(harness.fake.calls.sessions.length, 0);
  const posted = harness.posted.find((entry) => entry.message.kind === "result");
  assert.equal(posted.transfer.includes(artifact.bytes), true);
});

test("unsupported contexts and font digests fail before compiling", async () => {
  const harness = await readyHarness();
  const cases = [
    { context: { mode: "math" }, code: "unsupported-context" },
    { context: { templateVersion: "v1" }, code: "unsupported-context" },
    { context: { fontDigest: digestB }, code: "font-digest-mismatch" },
  ];
  for (const testCase of cases) {
    const message = compileMessage({ context: testCase.context });
    await harness.runtime.receive(message);
    const result = await waitForResult(harness, message.job.jobId);
    assert.equal(result.outcome.type, "infrastructure-error");
    assert.equal(result.outcome.code, testCase.code);
  }
  assert.equal(harness.fake.calls.compile.length, 0);
  assert.equal(harness.fake.calls.unmapped.length, 0);
});

test("多页**显式拒绝**（页数写进 detail，避免静默只渲染第一页）；零页与非有限尺寸也是结构化错误", async () => {
  // 实测：typst.ts 的 renderSvg 没有按页渲染选项（只有栅格 render_page_to_canvas），
  // 放行多页等于只画第一页 → 静默截断。因此保留结构化错误，并把页数说清楚。
  const multi = await settleCompile({}, { behaviors: { pageInfo: () => [{ pageOffset: 0, width: 10, height: 10 }, { pageOffset: 10, width: 10, height: 10 }] } });
  assert.equal(multi.result.outcome.type, "infrastructure-error");
  assert.equal(multi.result.outcome.code, "unsupported-multipage");
  assert.match(String(multi.result.outcome.detail ?? ""), /2 pages/, "detail 必须写明页数，便于给出可操作提示");

  const zero = await settleCompile({}, { behaviors: { pageInfo: () => [] } });
  assert.equal(zero.result.outcome.type, "infrastructure-error");
  assert.equal(zero.result.outcome.code, "invalid-page-info");

  const invalid = await settleCompile({}, { behaviors: { pageInfo: () => [{ pageOffset: 0, width: 0, height: 10 }] } });
  assert.equal(invalid.result.outcome.type, "infrastructure-error");
  assert.equal(invalid.result.outcome.code, "invalid-page-info");
});

test("invalid svg root metadata is rejected without inventing geometry", async () => {
  const harness = await readyHarness({ behaviors: { renderSvg: async () => '<svg viewBox="0 0 10 10" data-width="10"><g></g></svg>' } });
  const message = compileMessage();
  await harness.runtime.receive(message);
  const result = await waitForResult(harness, message.job.jobId);
  assert.equal(result.outcome.type, "infrastructure-error");
  assert.equal(result.outcome.code, "invalid-svg-metadata");
});

test("compile-error diagnostics are passed through as error outcomes", async () => {
  const harness = await readyHarness({
    behaviors: {
      compile: async () => ({
        diagnostics: [{ severity: "error", message: "unknown variable", package: null, path: "main.typ", range: "1:2-1:5" }],
      }),
    },
  });
  const message = compileMessage();
  await harness.runtime.receive(message);
  const result = await waitForResult(harness, message.job.jobId);
  assert.equal(result.outcome.type, "compile-error");
  assert.deepEqual(result.outcome.diagnostics, [{
    severity: "error",
    message: "unknown variable",
    package: null,
    path: "main.typ",
    range: "1:2-1:5",
  }]);
});

test("warning diagnostics keep the successful artifact and stay minimal", async () => {
  const harness = await readyHarness({
    behaviors: {
      compile: async () => ({
        result: new Uint8Array([1, 1]),
        diagnostics: [{ severity: "warning", message: "deprecated", package: "cetz", path: "lib.typ", range: "2:1", messageLength: 999, messageTruncated: false }],
      }),
    },
  });
  const message = compileMessage();
  await harness.runtime.receive(message);
  const result = await waitForResult(harness, message.job.jobId);
  assert.equal(result.outcome.type, "success");
  assert.deepEqual(result.outcome.diagnostics, [{
    severity: "warning",
    message: "deprecated",
    package: "cetz",
    path: "lib.typ",
    range: "2:1",
  }]);
  assert.equal("messageLength" in result.outcome.diagnostics[0], false);
});

test("invalid and missing compile results become infrastructure errors", async () => {
  const invalidHarness = await settleCompile({}, { behaviors: { compile: async () => ({ result: "not-bytes", diagnostics: [] }) } });
  assert.equal(invalidHarness.result.outcome.type, "infrastructure-error");
  assert.equal(invalidHarness.result.outcome.code, "invalid-result");

  const missingHarness = await settleCompile({}, { behaviors: { compile: async () => ({ diagnostics: [] }) } });
  assert.equal(missingHarness.result.outcome.type, "infrastructure-error");
  assert.equal(missingHarness.result.outcome.code, "missing-result");
});

test("temporary source cleanup always unmaps and reports cleanup failures", async () => {
  const cleanupHarness = createHarness({ behaviors: { onUnmap: () => { throw new Error("unmap failed"); } } });
  await cleanupHarness.runtime.receive(initializeMessage());
  const message = compileMessage();
  await cleanupHarness.runtime.receive(message);
  const result = await waitForResult(cleanupHarness, message.job.jobId);
  assert.equal(result.outcome.type, "infrastructure-error");
  assert.equal(result.outcome.code, "temporary-source-cleanup");
  assert.deepEqual(cleanupHarness.fake.calls.unmapped, [mainFilePath]);
});

test("a queued cancel settles immediately while the active job continues", async () => {
  const gate = deferred();
  const compileCalls = [];
  const harness = await readyHarness({
    behaviors: {
      compile: async (options) => {
        compileCalls.push(options);
        if (compileCalls.length === 1) await gate.promise;
        return { result: new Uint8Array([2]), diagnostics: [] };
      },
    },
  });
  const activeMessage = compileMessage();
  const queuedMessage = compileMessage();
  await harness.runtime.receive(activeMessage);
  await harness.runtime.receive(queuedMessage);
  await harness.runtime.receive({
    protocolVersion: 1,
    kind: "cancel",
    workerInstanceId: "worker-1",
    generation: 1,
    jobId: queuedMessage.job.jobId,
    deadlineMs: Date.now() + 60000,
  });
  const queuedResult = harness.resultFor(queuedMessage.job.jobId);
  assert.equal(queuedResult.outcome.type, "cancelled");
  assert.equal(queuedResult.outcome.reason, "consumer");
  assert.equal(queuedResult.outcome.settledBy, "queue");
  gate.resolve();
  const activeResult = await waitForResult(harness, activeMessage.job.jobId);
  assert.equal(activeResult.outcome.type, "success");
  assert.equal(compileCalls.length, 1);
});

test("an active cancel is cooperative and settles only after the synchronous compile", async () => {
  const gate = deferred();
  const harness = await readyHarness({
    behaviors: {
      compile: async () => {
        await gate.promise;
        return { result: new Uint8Array([3]), diagnostics: [] };
      },
    },
  });
  const message = compileMessage();
  await harness.runtime.receive(message);
  await harness.runtime.receive({
    protocolVersion: 1,
    kind: "cancel",
    workerInstanceId: "worker-1",
    generation: 1,
    jobId: message.job.jobId,
    deadlineMs: Date.now() + 60000,
  });
  assert.equal(harness.resultFor(message.job.jobId), undefined);
  gate.resolve();
  const result = await waitForResult(harness, message.job.jobId);
  assert.equal(result.outcome.type, "cancelled");
  assert.equal(result.outcome.reason, "consumer");
  assert.equal(result.outcome.settledBy, "worker");
});

test("a cancel with an elapsed deadline settles as a timeout", async () => {
  const gate = deferred();
  const harness = await readyHarness({
    behaviors: {
      compile: async () => {
        await gate.promise;
        return { result: new Uint8Array([4]), diagnostics: [] };
      },
    },
  });
  const message = compileMessage();
  await harness.runtime.receive(message);
  await harness.runtime.receive({
    protocolVersion: 1,
    kind: "cancel",
    workerInstanceId: "worker-1",
    generation: 1,
    jobId: message.job.jobId,
    deadlineMs: Date.now() - 1,
  });
  gate.resolve();
  const result = await waitForResult(harness, message.job.jobId);
  assert.equal(result.outcome.reason, "timeout");
});

test("dispose settles queued jobs, cancels the active job, and stops new work", async () => {
  const gate = deferred();
  let engineDisposals = 0;
  const compileCalls = [];
  const harness = await readyHarness({
    behaviors: {
      engineDispose: async () => {
        engineDisposals += 1;
      },
      compile: async () => {
        compileCalls.push(1);
        await gate.promise;
        return { result: new Uint8Array([5]), diagnostics: [] };
      },
    },
  });
  const activeMessage = compileMessage();
  const queuedMessage = compileMessage();
  await harness.runtime.receive(activeMessage);
  await harness.runtime.receive(queuedMessage);
  await harness.runtime.receive({
    protocolVersion: 1,
    kind: "dispose",
    workerInstanceId: "worker-1",
    generation: 1,
  });
  const queuedResult = harness.resultFor(queuedMessage.job.jobId);
  assert.equal(queuedResult.outcome.type, "cancelled");
  assert.equal(queuedResult.outcome.reason, "disposed");
  assert.equal(queuedResult.outcome.settledBy, "dispose");
  gate.resolve();
  const activeResult = await waitForResult(harness, activeMessage.job.jobId);
  assert.equal(activeResult.outcome.type, "cancelled");
  assert.equal(activeResult.outcome.reason, "disposed");
  await immediate();
  assert.equal(engineDisposals, 1);
  await harness.runtime.receive(compileMessage());
  assert.equal(harness.lastOfKind("error").code, "disposed");
  assert.equal(compileCalls.length, 1);
});

test("a local dispose settles queued jobs without posting further results", async () => {
  const gate = deferred();
  const harness = await readyHarness({
    behaviors: {
      compile: async () => {
        await gate.promise;
        return { result: new Uint8Array([6]), diagnostics: [] };
      },
    },
  });
  const activeMessage = compileMessage();
  const queuedMessage = compileMessage();
  await harness.runtime.receive(activeMessage);
  await harness.runtime.receive(queuedMessage);
  harness.runtime.dispose();
  assert.equal(harness.resultFor(queuedMessage.job.jobId).outcome.reason, "disposed");
  gate.resolve();
  const activeResult = await waitForResult(harness, activeMessage.job.jobId);
  assert.equal(activeResult.outcome.type, "cancelled");
  assert.equal(activeResult.outcome.reason, "disposed");
});

test("invalid initialize messages fail closed with the raw header when available", async () => {
  const harness = createHarness();
  await harness.runtime.receive({ protocolVersion: 1, kind: "initialize", workerInstanceId: "worker-9", generation: 3 });
  const error = harness.lastOfKind("error");
  assert.equal(error.code, "protocol-invalid");
  assert.equal(error.workerInstanceId, "worker-9");
  assert.equal(error.generation, 3);
  assert.equal(harness.ofKind("ready").length, 0);
});

test("postMessage failures are contained and never reject receive", async () => {
  const harness = createHarness({ postMessage: () => { throw new Error("clone failed"); } });
  await assert.doesNotReject(harness.runtime.receive(initializeMessage()));
  await assert.doesNotReject(harness.runtime.receive(compileMessage()));
});

test("counts expose bounded runtime state", async () => {
  const { harness, jobId } = await settleCompile();
  await waitForResult(harness, jobId);
  const counts = harness.runtime.counts;
  assert.equal(counts.completedJobs, 1);
  assert.equal(counts.activeJobs, 0);
  assert.equal(counts.receivedMessages >= 2, true);
});

test("oversized utf8 warning diagnostics are visibly truncated and keep the artifact", async () => {
  const longMessage = "中".repeat(3000);
  const harness = await readyHarness({
    behaviors: {
      compile: async () => ({
        result: new Uint8Array([1, 2]),
        diagnostics: [{ severity: "warning", message: longMessage, package: null, path: "main.typ", range: "1:1" }],
      }),
    },
  });
  const message = compileMessage();
  await harness.runtime.receive(message);
  const result = await waitForResult(harness, message.job.jobId);
  assert.equal(result.outcome.type, "success");
  const diagnostic = result.outcome.diagnostics[0];
  assert.equal(diagnostic.severity, "warning");
  assert.equal(diagnostic.message.startsWith("中"), true);
  assert.equal(diagnostic.message.endsWith("[truncated]"), true);
  assert.equal(new TextEncoder().encode(diagnostic.message).byteLength <= 4096, true);
  assert.equal(diagnostic.message.isWellFormed(), true);
  assertRuntimeMessages(harness);
});

test("overlong utf8 diagnostic locations terminate without slicing the location", async () => {
  const longRange = `1:${"中".repeat(1400)}`;
  const harness = await readyHarness({
    behaviors: {
      compile: async () => ({
        result: new Uint8Array([1]),
        diagnostics: [{ severity: "warning", message: "short", package: null, path: "main.typ", range: longRange }],
      }),
    },
  });
  const message = compileMessage();
  await harness.runtime.receive(message);
  const result = await waitForResult(harness, message.job.jobId);
  assert.equal(result.outcome.type, "infrastructure-error");
  assert.equal(result.outcome.code, "diagnostic-location-too-long");
  assert.equal(harness.results().filter((entry) => entry.jobId === message.job.jobId).length, 1);
  assert.equal(JSON.stringify(harness.messages()).includes("[truncated]"), false);
  assertRuntimeMessages(harness);
});

test("diagnostic count overflow and total text overflow terminate as bounded infrastructure", async () => {
  const manyDiagnostics = Array.from({ length: 1001 }, () => ({
    severity: "warning", message: "warn", package: null, path: "main.typ", range: null,
  }));
  const countHarness = await readyHarness({
    behaviors: { compile: async () => ({ result: new Uint8Array([1]), diagnostics: manyDiagnostics }) },
  });
  const countMessage = compileMessage();
  await countHarness.runtime.receive(countMessage);
  const countResult = await waitForResult(countHarness, countMessage.job.jobId);
  assert.equal(countResult.outcome.type, "infrastructure-error");
  assert.equal(countResult.outcome.code, "diagnostics-overflow");

  const longText = "x".repeat(4096);
  const longLocation = "p".repeat(512);
  const heavyDiagnostics = Array.from({ length: 1000 }, () => ({
    severity: "warning", message: longText, package: null, path: longLocation, range: null,
  }));
  const totalHarness = await readyHarness({
    behaviors: { compile: async () => ({ result: new Uint8Array([1]), diagnostics: heavyDiagnostics }) },
  });
  const totalMessage = compileMessage();
  await totalHarness.runtime.receive(totalMessage);
  const totalResult = await waitForResult(totalHarness, totalMessage.job.jobId);
  assert.equal(totalResult.outcome.type, "infrastructure-error");
  assert.equal(totalResult.outcome.code, "diagnostics-budget-exceeded");
});

test("svg output above the initialized output budget terminates as infrastructure", async () => {
  const budgets = { ...fullBudgets, maxOutputBytes: 32 };
  const harness = await readyHarness({ initializeOverrides: { budgets } });
  const message = compileMessage();
  await harness.runtime.receive(message);
  const result = await waitForResult(harness, message.job.jobId);
  assert.equal(result.outcome.type, "infrastructure-error");
  assert.equal(result.outcome.code, "output-budget-exceeded");
  assert.equal(harness.results().filter((entry) => entry.jobId === message.job.jobId).length, 1);
  assert.equal(harness.runtime.state, "ready");
  assertRuntimeMessages(harness);
});

test("the first failed post is replaced by one bounded transport error", async () => {
  let postCalls = 0;
  const delivered = [];
  const harness = await readyHarness({
    postMessage: (message, transfer) => {
      postCalls += 1;
      if (postCalls === 1) throw new Error("clone failed");
      delivered.push({ message, transfer: transfer ?? [] });
    },
  });
  assert.equal(delivered.length, 1);
  const fallback = delivered[0].message;
  assert.equal(fallback.kind, "error");
  assert.equal(fallback.code, "post-message-failed");
  assert.equal(fallback.workerInstanceId, "worker-1");
  assert.equal(fallback.generation, 1);
  assert.equal("jobId" in fallback, false);
  assert.equal(harness.runtime.state, "ready");
  const message = compileMessage();
  await harness.runtime.receive(message);
  const result = await waitForRecordedResult(delivered, message.job.jobId);
  assert.equal(result.outcome.type, "success");
  assert.equal(result.workerInstanceId, "worker-1");
  assert.equal(result.generation, 1);
});

test("a permanently failing post marks the runtime failed and notifies fatal once", async () => {
  const fatalEvents = [];
  const harness = createHarness({
    postMessage: () => {
      throw new Error("broken pipe");
    },
    onFatalTransportError: (failure) => fatalEvents.push(failure),
  });
  await assert.doesNotReject(harness.runtime.receive(initializeMessage()));
  assert.equal(harness.runtime.state, "failed");
  assert.equal(harness.runtime.fatal.code, "post-message-failed");
  assert.equal(fatalEvents.length, 1);
  await assert.doesNotReject(harness.runtime.receive(compileMessage()));
  assert.equal(fatalEvents.length, 1);
  assert.equal(harness.runtime.fatal.code, "post-message-failed");
  assert.equal(harness.runtime.counts.receivedMessages, 2);
  assert.equal(harness.runtime.counts.completedJobs, 0);
  assert.equal(harness.runtime.counts.failedJobs, 0);
  assert.equal(harness.ofKind("result").length, 0);
});

test("a failed result post settles once and later benign jobs still finish", async () => {
  let failResultOnce = true;
  const delivered = [];
  const harness = await readyHarness({
    postMessage: (message, transfer) => {
      if (message.kind === "result" && failResultOnce) {
        failResultOnce = false;
        throw new Error("clone failed");
      }
      delivered.push({ message, transfer: transfer ?? [] });
    },
  });
  const firstMessage = compileMessage();
  await harness.runtime.receive(firstMessage);
  const firstResult = await waitForRecordedResult(delivered, firstMessage.job.jobId);
  assert.equal(firstResult.outcome.type, "infrastructure-error");
  assert.equal(firstResult.outcome.code, "post-message-failed");
  assert.equal(firstResult.workerInstanceId, "worker-1");
  assert.equal(firstResult.generation, 1);
  assert.equal(delivered.filter((entry) => entry.message.kind === "result" && entry.message.jobId === firstMessage.job.jobId).length, 1);
  assert.equal(harness.runtime.counts.failedJobs, 1);
  assert.equal(harness.runtime.counts.completedJobs, 0);
  const secondMessage = compileMessage();
  await harness.runtime.receive(secondMessage);
  const secondResult = await waitForRecordedResult(delivered, secondMessage.job.jobId);
  assert.equal(secondResult.outcome.type, "success");
  assert.equal(harness.runtime.counts.failedJobs, 1);
  assert.equal(harness.runtime.counts.completedJobs, 1);
});

test("duplicate job rejection carries the active worker header", async () => {
  const harness = await readyHarness();
  const jobId = nextJobId++;
  await harness.runtime.receive(compileMessage({ jobId }));
  assert.equal((await waitForResult(harness, jobId)).outcome.type, "success");
  await harness.runtime.receive(compileMessage({ jobId }));
  const error = harness.lastOfKind("error");
  assert.equal(error.code, "duplicate-job");
  assert.equal(error.workerInstanceId, "worker-1");
  assert.equal(error.generation, 1);
  assert.equal(Number.isSafeInteger(error.jobId), true);
  const nextMessage = compileMessage();
  await harness.runtime.receive(nextMessage);
  assert.equal((await waitForResult(harness, nextMessage.job.jobId)).outcome.type, "success");
});

test("infrastructure error details never end on a split surrogate pair", async () => {
  // T114R 非阻断项：describeError 在 480 个 UTF-16 单元处截断，不得把代理对劈开。
  const message = `${"a".repeat(479)}\u{1F600}tail`;
  const harness = await settleCompile({}, { behaviors: { compile: async () => { throw new Error(message); } } });
  const outcome = harness.result.outcome;
  assert.equal(outcome.type, "infrastructure-error");
  assert.equal(outcome.detail.isWellFormed(), true);
  assert.equal(outcome.detail, "a".repeat(479));
});

test("资源 VFS：挂到 job 目录下，编译结束后卸载（E3-03）", async () => {
  const harness = await readyHarness();
  const message = compileMessage({
    context: {
      resources: [{
        virtualPath: "/project/assets/figure.png",
        role: "asset",
        sizeBytes: 3,
        sha256: digestA,
        payload: { type: "bytes", bytes: new Uint8Array([1, 2, 3]).buffer },
      }],
    },
  });
  await harness.runtime.receive(message);
  await waitForResult(harness, message.job.jobId);

  const expectedPath = "/project/.jobs/assets/figure.png";
  const mappedPaths = harness.fake.calls.mapped.map((entry) => entry.path);
  assert.ok(mappedPaths.includes(expectedPath), `资源应挂到 ${expectedPath}，实际 ${JSON.stringify(mappedPaths)}`);
  assert.ok(harness.fake.calls.unmapped.includes(expectedPath), "编译结束后必须卸载资源，避免跨 job 残留");
});

async function resourceFile(path, text) {
  const bytes = new TextEncoder().encode(text).buffer;
  return { virtualPath: `/project/${path}`, role: "asset", sizeBytes: bytes.byteLength,
    sha256: await sha256Hex(bytes), payload: { type: "bytes", bytes } };
}

test("E1-05: compile, render, and query failures release source, resource mounts and entered render sessions", async (t) => {
  const file = await resourceFile("assets/phase-check.txt", "E1-05 per-job resource");
  const mounted = "/project/.jobs/assets/phase-check.txt";
  for (const phase of ["compile", "render", "query"]) {
    await t.test(phase, async () => {
      let first = true;
      let releasedSessions = 0;
      const fail = () => { throw new Error(`controlled ${phase} rejection`); };
      const harness = await readyHarness({ behaviors: {
        compile: async () => first && phase === "compile" ? fail() : { result: new Uint8Array([9, 8, 7]), diagnostics: [] },
        renderSvg: async () => first && phase === "render" ? fail() : defaultSvg,
        query: async () => first && phase === "query" ? fail() : [{ value: "5.5pt" }],
        onSessionExit: () => { releasedSessions++; },
      } });
      await harness.runtime.receive(compileMessage({ jobId: 1, context: { baselinePolicy: "inline-metadata", resources: [file] } }));
      const failure = (await waitForResult(harness, 1)).outcome;
      assert.equal(failure.type, "infrastructure-error");
      assert.match(failure.detail, new RegExp(`controlled ${phase} rejection`));
      assert.ok(!("artifact" in failure));
      const { calls } = harness.fake;
      assert.deepEqual(calls.mapped.map(({ path }) => path), [mounted]);
      assert.deepEqual(calls.unmapped, [mainFilePath, mounted]);
      assert.equal(calls.sessions.length, phase === "compile" ? 0 : 1);
      assert.equal(releasedSessions, calls.sessions.length);
      assert.equal(calls.query.length, phase === "query" ? 1 : 0);

      first = false;
      await harness.runtime.receive(compileMessage({ jobId: 2, context: { baselinePolicy: "inline-metadata" } }));
      const success = (await waitForResult(harness, 2)).outcome;
      assert.equal(success.type, "success");
      assert.equal(success.artifact.pages[0].svg, defaultSvg);
      assert.equal(success.artifact.pages[0].inlineBaselineEm, 0.5);
      assert.deepEqual(calls.unmapped, [mainFilePath, mounted, mainFilePath]);
      assert.deepEqual(calls.mapped.map(({ path }) => path), [mounted]);
      assert.equal(releasedSessions, calls.sessions.length);
      assertRuntimeMessages(harness);
    });
  }
});

test("the Worker reserves the exact main slot before adding sources or mounting resources", async () => {
  const harness = await readyHarness();
  const ordinary = await resourceFile("nested/job-0.typ", "ordinary resource");
  const reserved = await resourceFile("job-0.typ", "must not mount");
  await harness.runtime.receive(compileMessage({ jobId: 1, context: { resources: [ordinary, reserved] } }));
  const { outcome } = await waitForResult(harness, 1);
  assert.equal(outcome.type, "infrastructure-error");
  assert.equal(outcome.code, "reserved-source-path");
  assert.deepEqual(harness.fake.calls.mapped, []);
  assert.deepEqual(harness.fake.calls.sources, []);
  assert.deepEqual(harness.fake.calls.compile, []);
  assert.deepEqual(harness.fake.calls.unmapped, []);

  await harness.runtime.receive(compileMessage({ jobId: 2, context: { resources: [ordinary] } }));
  assert.equal((await waitForResult(harness, 2)).outcome.type, "success");
  assert.deepEqual(harness.fake.calls.mapped.map(({ path }) => path), ["/project/.jobs/nested/job-0.typ"]);
  assert.deepEqual(harness.fake.calls.unmapped, [mainFilePath, "/project/.jobs/nested/job-0.typ"]);
});

test("real SDK reads old job-ID names as resources regardless of job ID or prior mounts", async () => {
  // Match the public locked bytes used by the packaged Worker, not the original
  // upstream npm binary that may differ from a source-rebuilt compiler.
  const readWasm = async (name) => Uint8Array.from(await readFile(new URL(`../../public/wasm/${name}`, import.meta.url))).buffer;
  const [compilerWasm, rendererWasm] = await Promise.all([
    readWasm("typst_ts_web_compiler_bg.wasm"),
    readWasm("typst_ts_renderer_bg.wasm"),
  ]);
  const harness = await readyHarness({
    useSdk: true,
    assetsVerifier: async () => ({
      compilerWasm, rendererWasm, fonts: [], totalAssetBytes: compilerWasm.byteLength + rendererWasm.byteLength,
    }),
  });
  assert.equal(harness.runtime.state, "ready");
  const source = '#set page(width: auto, height: auto, margin: 0pt)\n'
    + '#let w = int(read("job-2.typ"))\n#rect(width: w * 1pt, height: 4pt)\n#metadata(repr(w * 1pt)) <label>';
  const inertReferences = [
    '// read("job-0.typ")',
    '#set page(width: auto, height: auto, margin: 0pt)',
    '#let example = `read("job-0.typ")`',
    '#rect(width: 7pt, height: 4pt)',
    '#metadata("7pt") <label>',
  ].join("\n");
  const eleven = await resourceFile("job-2.typ", "11");
  const twentyTwo = await resourceFile("job-2.typ", "22");
  const outcomes = [];
  try {
    for (const [jobId, resources, preparedSource] of [
      [1, [eleven], source], [2, [eleven], source], [3, [], source],
      [4, [twentyTwo], source], [5, [], source],
      // With no resource, old code could read its own source and render successfully.
      [6, [], '#metadata(read("job-6.typ"))'],
      [7, [], inertReferences],
    ]) {
      await harness.runtime.receive(compileMessage({ jobId, context: {
        source: preparedSource, display: "inline", baselinePolicy: "inline-metadata", resources,
      } }));
      outcomes.push((await waitForResult(harness, jobId)).outcome);
    }
    for (const [index, width] of [[0, 11], [1, 11], [3, 22], [6, 7]]) {
      const outcome = outcomes[index];
      assert.equal(outcome.type, "success", JSON.stringify(outcome));
      assert.deepEqual(outcome.cache, { hit: false });
      assert.equal(outcome.artifact.pages[0].naturalSizePt.width, width);
      assert.equal(outcome.artifact.pages[0].inlineBaselineEm, width / 11);
    }
    assert.deepEqual(outcomes[0].artifact, outcomes[1].artifact);
    assert.notEqual(outcomes[0].artifact.pages[0].svg, outcomes[3].artifact.pages[0].svg);
    for (const index of [2, 4, 5]) {
      const outcome = outcomes[index];
      assert.equal(outcome.type, "compile-error", JSON.stringify(outcome));
      assert.equal(outcome.diagnostics[0].path, mainFilePath);
      assert.match(outcome.diagnostics[0].message, /failed to load file/);
    }
    assert.deepEqual(outcomes[2], outcomes[4]);
  } finally {
    harness.runtime.dispose();
  }
});

test("E3-05 额外字体：可与 pinned 集分开下发，但必须是 role=font 且带字节", async () => {
  const bytes = new Uint8Array([1, 2, 3, 4]).buffer;
  const digest = await sha256Hex(bytes);
  const extraFont = {
    virtualPath: "/project/custom-fonts/MyFont.ttf",
    role: "font",
    sizeBytes: 4,
    sha256: digest,
    payload: { type: "bytes", bytes },
  };

  const trusted = { trustedOrigin: origin, trustedPluginName: pluginName, assetBaseUrl, budgets: { ...fullBudgets } };
  const accepted = validateMainMessage(initializeMessage({ extraFonts: [extraFont] }), trusted);
  assert.equal(accepted.ok, true, JSON.stringify(accepted));
  assert.equal(accepted.message.extraFonts.length, 1);
  assert.equal(accepted.message.extraFonts[0].role, "font");

  // 违规：role 不是 font
  const wrongRole = validateMainMessage(initializeMessage({ extraFonts: [{ ...extraFont, role: "asset" }] }), trusted);
  assert.equal(wrongRole.ok, false);
  assert.match(String(wrongRole.detail ?? ""), /role must be "font"/);
});


// --- packed bootstrap transport ---------------------------------------------
import { createHash } from "node:crypto";
import { gzipSync } from "node:zlib";
import { transportPathFor } from "../../src/typst/asset-storage.ts";

const syncSha256 = (bytes) => createHash("sha256").update(Buffer.from(bytes)).digest("hex");
const packedFake = ["fonts/Packed-Regular.ttf", "fonts/Packed-Bold.ttf"].map((path, index) => {
  const raw = Buffer.from(`打包字体 ${index} ∫ x² 龘 𠮷\n`.repeat(300));
  const transport = gzipSync(raw, { level: 9 });
  return { path, raw, transport };
});
const packedFakeAssets = packedFake.map((asset) => ({ path: asset.path, size: asset.raw.length, sha256: syncSha256(asset.raw) }));
const packedStorage = {
  schema: 1,
  assets: packedFake.map((asset, index) => ({
    path: asset.path,
    rawSize: asset.raw.length,
    rawSha256: syncSha256(asset.raw),
    transport: {
      path: transportPathFor(asset.path, syncSha256(asset.transport)),
      codec: "gzip",
      size: asset.transport.length,
      sha256: syncSha256(asset.transport),
    },
  })),
};

test("packed bootstrap fetches the manifest and reconstructs the pinned bytes", async () => {
  const requested = [];
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async (url) => {
    const href = String(url);
    requested.push(href);
    if (href.includes("asset-storage.json")) {
      return { ok: true, status: 200, arrayBuffer: async () => Uint8Array.from(Buffer.from(JSON.stringify(packedStorage))).buffer };
    }
    const entry = packedStorage.assets.find((candidate) => href.endsWith(candidate.transport.path));
    if (entry === undefined) return { ok: false, status: 404, arrayBuffer: async () => new ArrayBuffer(0) };
    return { ok: true, status: 200, arrayBuffer: async () => Uint8Array.from(packedFake.find((asset) => asset.path === entry.path).transport).buffer };
  };
  try {
    const harness = createHarness({ assetStorageMode: "packed", expectedAssets: packedFakeAssets });
    await harness.runtime.receive(initializeMessage({ assets: undefined }));
    assert.equal(harness.ofKind("ready").length, 1, JSON.stringify(harness.lastOfKind("error")));
    assert.equal(requested.length, 3, "manifest plus two transports");
    for (const expected of packedFakeAssets) {
      assert.equal(requested.some((href) => href.endsWith(expected.path)), false, "raw asset path must not be fetched");
    }
    harness.runtime.dispose();
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("packed bootstrap fails closed when the storage manifest is missing", async () => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async () => ({ ok: false, status: 404, arrayBuffer: async () => new ArrayBuffer(0) });
  try {
    const harness = createHarness({ assetStorageMode: "packed", expectedAssets: packedFakeAssets });
    await harness.runtime.receive(initializeMessage({ assets: undefined }));
    const error = harness.lastOfKind("error");
    assert.equal(error.code, "assets-load-failed");
    assert.match(error.detail, /asset storage/);
    assert.equal(harness.ofKind("ready").length, 0);
    harness.runtime.dispose();
  } finally {
    globalThis.fetch = originalFetch;
  }
});
