// Only adapt the browser Worker port and asset transport. Both ends of the
// protocol, structured transfers, compiler, renderer and fonts are real.
import { prepareMathSource } from "../../src/renderer/math-source-template.ts";
import { mapDiagnosticRange } from "../../src/renderer/diagnostic-source-map.ts";
import { verifyRoundTrip } from "../conversion/roundtrip.mjs";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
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
  let terminated = 0, lastJobId = 0;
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
          if (message.kind === "compile") {
            lastJobId = message.job.jobId;
            jobs.push(message.job.context);
          }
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
    await verifyJobResources(service, threads[0], jobs, lastJobId);
    // Compare actual Worker ranges with the user-facing location, including
    // astral characters and all three line endings.
    for (const [content, engineRange, userRange] of [
      ["a 𝕏 nopeF", "6:6-6:11", "1:5-1:10"],
      ["a\rb + nopeZ", "7:4-7:9", "2:5-2:10"],
      ["a\r\nb + nopeY", "7:4-7:9", "2:5-2:10"],
      ["a + b\nc + 𝕏 + nope4", "7:8-7:13", "2:9-2:14"],
    ]) {
      const {source, userOffset} = prepareMathSource({content, raw:false, display:"block"});
      const result = await service.compileSvg({...block, source});
      assert.equal(result.kind, "compile-error", content);
      const error = result.outcome.diagnostics.find(d => d.severity === "error");
      assert.equal(error?.range, engineRange, content);
      assert.deepEqual(mapDiagnosticRange({composedSource:source, userOffset, userLength:content.length, range:error.range}),
        {origin:"user", userRange}, content);
    }
    await verifyRoundTrip(source => service.compileSvg({ ...block, source }));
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

// Reuse the live compiler and observe both the service cache and the raw Worker replies.
// The second cold request deliberately collides with the historical job filename.
async function verifyJobResources(service, thread, jobs, lastJobId) {
  const path = "job-" + (lastJobId + 2) + ".typ";
  const resource = value => {
    const bytes = new TextEncoder().encode(String(value));
    return {path, bytes, sha256:createHash("sha256").update(bytes).digest("hex")};
  };
  const source = '#set page(width: auto, height: auto, margin: 0pt)\n'
    + '#let w = int(read("' + path + '"))\n#rect(width: w * 1pt, height: 4pt)\n#metadata(repr(w * 1pt)) <label>';
  const inertReferences = [
    '// read("job-0.typ")',
    '#set page(width: auto, height: auto, margin: 0pt)',
    '#let example = `read("job-0.typ")`',
    '#rect(width: 7pt, height: 4pt)',
    '#metadata("7pt") <label>',
  ].join("\n");

  const request = {source, display:"inline", baseline:true, resources:[resource(11)]};
  const replies = [];
  const collect = message => { if (message.kind === "result") replies.push(message); };
  thread.on("message", collect);
  try {
    const start = jobs.length;
    const first = await service.compileSvg(request);
    assert.equal(first.kind, "success");
    assert.equal(jobs.at(-1).resources[0].virtualPath, "/project/" + path);
    assert.deepEqual(await service.compileSvg(request), first);
    assert.equal(jobs.length, start + 1, "repeated resource request should hit service cache");
    // Switch only the cache key so the same source and bytes reach the runtime again.
    const repeated = await service.compileSvg({...request, sourceKind:"math"});
    assert.deepEqual(repeated, first);
    assert.equal("job-" + replies[1].jobId + ".typ", path);
    const missing = () => service.compileSvg({...request, resources:[]});
    const before = await missing();
    assert.equal(before.kind, "compile-error");
    const changed = await service.compileSvg({...request, resources:[resource(22)]});
    assert.equal(changed.kind, "success");
    assert.notEqual(changed.svg, first.svg);
    assert.deepEqual(await missing(), before);
    const self = "job-" + (replies.at(-1).jobId + 1) + ".typ";
    const absent = await service.compileSvg({...request, source:'#metadata(read("' + self + '"))', resources:[]});
    assert.equal(absent.kind, "compile-error");
    assert.equal("job-" + replies.at(-1).jobId + ".typ", self);
    const inert = await service.compileSvg({...request, source:inertReferences, resources:[]});
    assert.equal(inert.kind, "success");
    assert.deepEqual(await service.compileSvg(request), first);
    assert.equal(jobs.length, start + 7);
    const outcomes = replies.map(reply => reply.outcome);
    for (const [index, width] of [[0,11], [1,11], [3,22], [6,7]]) {
      const outcome = outcomes[index];
      assert.equal(outcome.type, "success");
      assert.deepEqual(outcome.cache, {hit:false});
      assert.equal(outcome.artifact.pages[0].naturalSizePt.width, width);
      assert.equal(outcome.artifact.pages[0].inlineBaselineEm, width / 11);
    }
    assert.deepEqual(outcomes[0].artifact, outcomes[1].artifact);
    for (const index of [2,4,5]) {
      const outcome = outcomes[index];
      assert.equal(outcome.type, "compile-error");
      assert.equal(outcome.diagnostics[0].path, "/project/.jobs/job-0.typ");
      assert.match(outcome.diagnostics[0].message, /failed to load file/);
    }
    assert.deepEqual(outcomes[2], outcomes[4]);
  } finally {
    thread.off("message", collect);
  }
}
