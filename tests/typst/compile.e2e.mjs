// Only adapt the browser Worker port and asset transport. Both ends of the
// protocol, structured transfers, compiler, renderer and fonts are real.
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { Worker, parentPort } from "node:worker_threads";
import { createTypstWorkerRuntime } from "../../src/typst/worker-runtime.ts";
import { createTypstCompileService, compileServicePostProcessVersion } from "../../src/typst/worker-service.ts";
import { runtimeAssets, runtimePluginName, getRuntimeEngineIdentity } from "../../src/typst/runtime-assets.ts";

const trustedOrigin = "https://example.invalid";
const path = "/plugins/" + runtimePluginName + "/";
const assetBaseUrl = trustedOrigin + path;

if (parentPort) {
  const runtime = createTypstWorkerRuntime({
    trustedOrigin, assetBaseUrl, pluginName: runtimePluginName,
    postMessage: (message, transfer) => parentPort.postMessage(message, transfer),
  });
  parentPort.on("message", message => runtime.receive(message));
} else {
  const jobs = [], reads = [], threads = [], bases = [];
  let terminated = 0;
  const service = createTypstCompileService({
    trustedOrigin, assetBaseUrl: path,
    clientOptions: {
      assetStorageMode: "raw",
      async fetcher(url) {
        const pin = runtimeAssets.find(asset => assetBaseUrl + asset.path === url);
        assert.ok(pin, "only pinned server assets may be read");
        reads.push(pin.path);
        return new Response(await readFile(new URL("../../public/" + pin.path, import.meta.url)));
      },
    },
    workerFactory() {
      const thread = new Worker(new URL(import.meta.url));
      threads.push(thread);
      const handlers = new Map();
      return {
        addEventListener(type, fn) {
          const handler = type === "message" ? data => fn({ data }) : fn;
          handlers.set(fn, handler);
          thread.on(type, handler);
        },
        removeEventListener(type, fn) { thread.off(type, handlers.get(fn)); },
        postMessage(message, transfer) {
          if (message.kind === "initialize") bases.push(message.assetBaseUrl);
          if (message.kind === "compile") jobs.push(message.job.context);
          thread.postMessage(message, transfer);
        },
        terminate() { terminated++; thread.terminate(); },
      };
    },
  });
  const block = { source: '#set page(height: auto)\r\n$ "酉空间" $', display: "block", baseline: false };
  const inline = { source: '$ "A酉" $\n#metadata("5.5pt") <label>', display: "inline", baseline: true, sourceKind: "math" };
  const cancelled = { kind: "cancelled" };
  try {
    assert.deepEqual(await service.compileSvg(block, AbortSignal.abort()), cancelled);
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(threads.length + reads.length, 0);
    // Two cold requests share the same initial session and preserve order.
    const [first, math] = await Promise.all([service.compileSvg(block), service.compileSvg(inline)]);
    assert.equal(first.kind, "success");
    assert.match(first.svg, /<svg/);
    assert.equal(first.inlineBaselineEm, null);
    const context = jobs[0];
    const expected = {
      source: block.source, display: block.display, format: "svg", mode: "document", templateVersion: "prepared-v1",
      inputs: {}, resources: [], baselinePolicy: "none", textSize: 13, displayScale: 1,
      colorMode: "theme", maxWidth: null, fontDigest: (await getRuntimeEngineIdentity()).fontDigest,
      hostPostProcessVersion: compileServicePostProcessVersion,
    };
    for (const [key, value] of Object.entries(expected)) assert.deepEqual(context[key], value, key);

    assert.equal(jobs[1].source, inline.source);
    assert.equal(math.kind, "success");
    assert.equal(math.inlineBaselineEm, 0.5);
    assert.match(math.svg, /<svg/);
    assert.equal(jobs[1].baselinePolicy, "inline-metadata");
    const copy = { ...math };
    math.svg = "edited by caller";
    assert.deepEqual(await service.compileSvg({ ...inline }), copy);
    const abort = new AbortController();
    const pending = service.compileSvg(inline, abort.signal);
    abort.abort();
    assert.deepEqual(await pending, cancelled);
    assert.equal(jobs.length, 2);

    const bad = { ...block, source: "#unknownFunction()" };
    for (let i = 0; i < 2; i++) {
      const error = await service.compileSvg(bad);
      assert.equal(error.kind, "compile-error");
      assert.equal(error.outcome.result, null);
      assert.ok(error.outcome.diagnosticCount > 0);
    }
    assert.deepEqual(await service.compileSvg(block), first);
    assert.equal(jobs.length, 4, "errors must retry without evicting earlier successes");
    for (const key of ["preambleDigest", "presetDigest", "dependencyDigest"]) {
      assert.match(context[key], /^[0-9a-f]{64}$/);
      for (const job of jobs) assert.equal(job[key], context[key]);
    }
  } finally {
    service.dispose();
  }
  service.dispose();
  assert.deepEqual(await service.compileSvg(block), cancelled);
  assert.equal(threads.length, 1);
  assert.deepEqual(bases, [assetBaseUrl]);
  assert.deepEqual(reads.sort(), runtimeAssets.map(a => a.path).sort());
  assert.equal(terminated, 1);
  for (const type of ["message", "error", "messageerror"]) assert.equal(threads[0].listenerCount(type), 0);
}
