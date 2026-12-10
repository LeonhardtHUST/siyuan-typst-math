import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import test from "node:test";
import {
  compileServiceCancelGraceMs,
  compileServiceInitializationTimeoutMs,
  compileServiceJobTimeoutMs,
  compileServicePostProcessVersion,
  createTypstCompileService,
  createTypstDocumentCompileService,
  createTypstNotePdfCompileService,
  TypstCompileServiceError,
} from "../../src/typst/worker-service.ts";
import { protocolLimits } from "../../src/typst/worker-protocol.ts";
import { captureExportSnapshot } from "../../src/features/formula-export/document-export-job.ts";
import { packageDocumentExport } from "../../src/features/formula-export/document-export-files.ts";
import { prepareNotePdfSource } from "../../src/features/formula-export/note-pdf-source.ts";

const digest = "a".repeat(64);
const engine = {
  sdkVersion: "0.6.1-rc3",
  compilerSha256: digest,
  rendererSha256: digest,
  fontDigest: digest,
  resourceLockDigest: digest,
};
const asset = { path: "fonts/test.ttf", size: 3, sha256: digest };
const pluginName = "siyuan-typst-math";
const base = `https://example.test/plugins/${pluginName}/`;
// 测试里的计时器不落盘：客户端在构造和排队时挂超时，ready/终态会清掉；
// 用惰性句柄避免真实 30s 定时器拖住测试进程。
const timers = {
  now: () => 0,
  setTimeout: () => 0,
  clearTimeout: () => {},
};

class FakeWorker {
  listeners = new Map();
  sent = [];
  terminated = 0;

  addEventListener(type, listener) {
    this.listeners.set(type, listener);
  }

  removeEventListener(type, listener) {
    if (this.listeners.get(type) === listener) {
      this.listeners.delete(type);
    }
  }

  terminate() {
    this.terminated += 1;
  }

  postMessage(message, transfer) {
    this.sent.push(structuredClone(message, { transfer }));
  }

  emit(data) {
    this.listeners.get("message")?.({ data });
  }

  init() {
    return this.sent.find((message) => message.kind === "initialize");
  }

  compile() {
    return this.sent.filter((message) => message.kind === "compile").at(-1);
  }

  envelope(kind, extra = {}) {
    const init = this.init();
    return {
      protocolVersion: 1,
      kind,
      workerInstanceId: init.workerInstanceId,
      generation: init.generation,
      ...extra,
    };
  }

  ready(extra = {}) {
    this.emit(this.envelope("ready", { engine: this.init().engine, ...extra }));
  }

  result(outcome, extra = {}) {
    this.emit(
      this.envelope("result", { jobId: this.compile().job.jobId, outcome, ...extra }),
    );
  }
}

function page(overrides = {}) {
  return {
    pageIndex: 0,
    svg: '<svg data-width="10" data-height="20" viewBox="0 0 10 20"></svg>',
    viewBox: { x: 0, y: 0, width: 10, height: 20 },
    naturalSizePt: { width: 10, height: 20 },
    inkBounds: null,
    ...overrides,
  };
}

function success(pages = [page()]) {
  return {
    type: "success",
    artifact: { format: "svg", pages },
    diagnostics: [],
    timings: { compileMs: 1, renderMs: 2, queryMs: 0 },
    cache: { hit: false },
  };
}

function harness(overrides = {}) {
  const workers = [];
  const service = (overrides.notePdf ? createTypstNotePdfCompileService :
    overrides.document ? createTypstDocumentCompileService : createTypstCompileService)({
    pluginName,
    assetBaseUrl: base,
    trustedOrigin: "https://example.test",
    hostPostProcessVersion: compileServicePostProcessVersion,
    workerFactory: () => {
      const worker = new FakeWorker();
      workers.push(worker);
      return worker;
    },
    clientOptions: {
      engineIdentity: engine,
      assets: [asset],
      digest: async () => digest,
      fetcher: async () => ({
        ok: true,
        arrayBuffer: async () => Uint8Array.of(1, 2, 3).buffer,
      }),
      timers,
      ...(overrides.clientOptions ?? {}),
    },
    ...(overrides.serviceOptions ?? {}),
    ...(overrides.assetBaseUrl === undefined
      ? {}
      : { assetBaseUrl: overrides.assetBaseUrl }),
    ...(overrides.trustedOrigin === undefined
      ? {}
      : { trustedOrigin: overrides.trustedOrigin }),
  });
  return { service, workers };
}

async function flush() {
  // 首次编译要等 WebCrypto 摘要与资产 fetch 落定；它们走事件循环而非纯微任务。
  for (let index = 0; index < 10; index += 1) {
    await new Promise((resolve) => setImmediate(resolve));
  }
}

// service 的上下文摘要走真实 WebCrypto，负载高时固定轮数不够（曾偶发失败）；
// 改为有上限的轮询，只等待可观察事实成立。
async function until(predicate, timeoutMs = 2000) {
  const deadline = Date.now() + timeoutMs;
  while (!predicate() && Date.now() < deadline) {
    await flush();
  }
  return predicate();
}

test('standalone document service dispatches unmodified PDF source without notebook assets', async t=>{
  const {service,workers}=harness({document:true,serviceOptions:{extraFonts:[{malformed:true}],extraPackages:[{malformed:true}]}});
  t.after(()=>service.dispose());
  const source='= Full document\n#pagebreak()\nSecond page';
  const pending=service.compilePdf(source);
  assert.ok(await until(()=>workers[0]?.init()));const worker=workers[0];
  assert.deepEqual(worker.init().extraPackages??[],[]);assert.deepEqual(worker.init().extraFonts??[],[]);
  worker.ready();assert.ok(await until(()=>worker.compile()));
  const context=worker.compile().job.context;
  assert.equal(context.source,source);assert.equal(context.mode,'document');assert.equal(context.format,'pdf');
  assert.equal(context.baselinePolicy,'none');assert.deepEqual(context.resources,[]);assert.equal(context.colorMode,'original');
  const bytes=new TextEncoder().encode('%PDF-test').buffer;
  const pdf=(buffer)=>({...success(),artifact:{format:'pdf',mediaType:'application/pdf',bytes:buffer,pageCount:null}});
  worker.result(pdf(bytes));assert.deepEqual(await pending,{kind:'success',bytes,diagnostics:[]});
  const falsePdf=service.compilePdf('another');assert.ok(await until(()=>compileCount(worker)===2));
  worker.result(pdf(new Uint8Array([65,65,65,65,65]).buffer));await assert.rejects(falsePdf,{code:'unsupported-artifact'});
  const failed=service.compilePdf('#broken');assert.ok(await until(()=>compileCount(worker)===3));
  worker.result({type:'compile-error',diagnostics:[{severity:'error',message:'unknown',package:null,path:'/project/.jobs/job-1.typ',range:'0:1-0:7'}]});
  assert.equal((await failed).outcome.diagnostics[0].message,'unknown');
  const signal=AbortSignal.abort();assert.deepEqual(await service.compilePdf('cancelled',signal),{kind:'cancelled'});
  assert.equal(compileCount(worker),3);
  const bytesForDep=new TextEncoder().encode('value\n');
  const sha=createHash('sha256').update(bytesForDep).digest('hex');
  const dep={path:'selected.csv',role:'asset',bytes:bytesForDep,sha256:sha};
  await assert.rejects(service.compilePdf(source,undefined,[{...dep,path:'../forbidden.csv'}]),{code:'invalid-document-dependency'});
  await assert.rejects(service.compilePdf(source,undefined,[{...dep,path:'pdf-assets/a1.svg'}]),{code:'invalid-document-dependency'});
  await assert.rejects(service.compilePdf(source,undefined,[{...dep,sha256:'0'.repeat(64)}]),{code:'document-dependency-mismatch'});
  assert.equal(compileCount(worker),3);
  const withDeps=service.compilePdf(source,undefined,[dep]);
  bytesForDep[0]=88;
  assert.ok(await until(()=>compileCount(worker)===4));
  const wire=worker.compile().job.context;
  assert.notEqual(wire.dependencyDigest,context.dependencyDigest);
  assert.deepEqual(wire.resources.map(x=>[x.virtualPath,x.sha256,new TextDecoder().decode(x.payload.bytes)]),[['/project/selected.csv',sha,'value\n']]);
  worker.result(pdf(bytes));assert.equal((await withDeps).kind,'success');
  const vector=service.compileDocumentSvg(source);assert.ok(await until(()=>compileCount(worker)===5));
  assert.equal(worker.compile().job.context.format,'document-svg');assert.equal(worker.compile().job.context.source,source);
  assert.equal(worker.compile().job.context.baselinePolicy,'none');
  const artifact={format:'document-svg',svg:'<svg/>',pages:[{width:128,height:72},{width:180,height:96}]};
  worker.result({...success(),artifact});assert.deepEqual((await vector).vector,artifact);
});

test('note PDF Worker only compiles the private generated layout and rejects a forged VFS credential', async t => {
  const {service,workers}=harness({notePdf:true,serviceOptions:{extraFonts:[{invalid:true}],extraPackages:[{invalid:true}]}});
  t.after(()=>service.dispose());
  await assert.rejects(service.compileNotePdf({source:'#import "https://invalid.test"',resources:[]}),{code:'invalid-document-dependency'});
  assert.deepEqual(await service.compileNotePdf({},AbortSignal.abort()),{kind:'cancelled'});
  assert.equal(workers.length,0);
  const snapshot=captureExportSnapshot({docId:'fixture',title:'Fixture',formulas:[]});
  const artifact=await packageDocumentExport({snapshot,parts:['<p>Safe note</p>'],assets:[],issues:[]},
    {snapshot,rows:[],images:[],failures:[],stats:{total:0,failed:0,rendered:0,reused:0}},
    {format:'portable',signal:new AbortController().signal});
  const node=(localName,textContent,childNodes=[])=>({nodeType:1,namespaceURI:'http://www.w3.org/1999/xhtml',localName,textContent,childNodes,
    hasAttribute:()=>false,getAttribute:()=>null});
  const doc={createElement(tag){assert.equal(tag,'template');return {content:{children:[node('title','Fixture'),
    node('main','Safe note',[node('p','Safe note',[{nodeType:3,nodeValue:'Safe note'}])])]}};}};
  const generated=await prepareNotePdfSource(doc,artifact,new AbortController().signal);
  await assert.rejects(service.compileNotePdf({...generated}),{code:'invalid-document-dependency'});
  assert.equal(workers.length,0);
  const pending=service.compileNotePdf(generated);
  assert.ok(await until(()=>workers[0]?.init()));
  const worker=workers[0];worker.ready();
  assert.ok(await until(()=>worker.compile()));
  assert.deepEqual(worker.init().extraPackages??[],[]);
  assert.deepEqual(worker.init().extraFonts??[],[]);
  const {context}=worker.compile().job;
  assert.equal(context.format,'pdf');
  assert.match(context.source,/#par\[#text\("Safe note"\)\]/);
  assert.deepEqual(context.resources,[]);
  const bytes=new TextEncoder().encode('%PDF-test').buffer;
  worker.result({...success(),artifact:{format:'pdf',mediaType:'application/pdf',bytes,pageCount:null}});
  assert.deepEqual(await pending,{kind:'success',bytes,diagnostics:[]});
});

function compileCount(worker) {
  return worker.sent.filter((message) => message.kind === "compile").length;
}

function jobResource(path, bytes, role) {
  return { path, bytes, sha256: createHash("sha256").update(bytes).digest("hex"), role };
}

async function expectArtifactHit(service, worker, request, expected) {
  const compileBefore = compileCount(worker);
  let settled = false;
  const pending = service.compileSvg(request);
  const markSettled = () => { settled = true; };
  pending.then(markSettled, markSettled);
  assert.ok(await until(() => settled || compileCount(worker) > compileBefore));
  assert.equal(compileCount(worker), compileBefore, "warm artifact must not dispatch a compile");
  const result = await pending;
  assert.deepEqual(result, expected);
  return result;
}

async function compiling(request = {}, overrides = {}) {
  const state = harness(overrides);
  state.promise = state.service.compileSvg(
    { source: "$x$", display: "block", baseline: false, ...request },
    overrides.signal,
  );
  assert.ok(await until(() => state.workers.length > 0), "first compile must create one Worker");
  state.worker = state.workers[0];
  assert.equal(state.workers.length, 1, "first compile must create exactly one Worker");
  assert.ok(await until(() => state.worker.init() !== undefined), "Worker must be initialized");
  state.worker.ready();
  assert.ok(await until(() => compileCount(state.worker) === 1), "ready Worker must receive the compile");
  return state;
}

test("settled success reuses a distinct artifact without another Worker compile", async () => {
  const input = { source: '$ "A酉" $', display: "inline", baseline: true, sourceKind: "math" };
  const { service, worker, promise } = await compiling(input);
  worker.result(success([page({ inlineBaselineEm: 0.25 })]));
  const first = await promise;
  const expected = { ...first };
  first.svg = "changed by caller";
  const next = service.compileSvg({ ...input });
  // A miss would stall this fake Worker until another result is supplied.
  let result;
  next.then((value) => { result = value; });
  assert.ok(await until(() => result !== undefined || compileCount(worker) > 1));
  assert.deepEqual(result, expected);
  assert.equal(compileCount(worker), 1);
  const cancelledHit = new AbortController();
  const cancelled = service.compileSvg(input, cancelledHit.signal);
  cancelledHit.abort();
  assert.deepEqual(await cancelled, { kind: "cancelled" });
  assert.equal(compileCount(worker), 1);
  service.dispose();
});

for (const order of [["math", "raw"], ["raw", "math"]]) {
  test(`artifact key isolates source kind, display, baseline and prepared source (${order.join(" then ")})`, async () => {
    const first = { source: "$x$", display: "block", baseline: false, sourceKind: order[0] };
    const { service, worker, promise } = await compiling(first);
    worker.result(success());
    await promise;
    const inputs = [
      { ...first, sourceKind: order[1] },
      { ...first, display: "inline" },
      { ...first, baseline: true },
      { ...first, source: '#let font = "custom"\n$x$' },
    ];
    for (const [index, input] of inputs.entries()) {
      const pending = service.compileSvg(input);
      assert.ok(await until(() => compileCount(worker) === index + 2));
      assert.equal(worker.compile().job.context.mode, "document");
      worker.result(success([page(input.baseline ? { inlineBaselineEm: 0.5 } : {})]));
      assert.equal((await pending).kind, "success");
    }
    assert.equal((await service.compileSvg(first)).svg, page().svg);
    assert.equal(compileCount(worker), 5);
    service.dispose();
  });
}

test("resource-bearing requests do not consume a warm resource-free artifact or cache declared bytes", async () => {
  const input = { source: "$x$", display: "block", baseline: false };
  const { service, worker, promise } = await compiling(input);
  worker.result(success());
  await promise;
  for (const [index, value] of [1, 2].entries()) {
    class ResourceRequest {
      source = input.source;
      display = input.display;
      baseline = input.baseline;
      get resources() { return [{ path: "local.csv", bytes: Uint8Array.of(value), sha256: digest }]; }
    }
    const pending = service.compileSvg(new ResourceRequest());
    assert.ok(await until(() => compileCount(worker) === index + 2));
    assert.deepEqual(new Uint8Array(worker.compile().job.context.resources[0].payload.bytes), Uint8Array.of(value));
    worker.result(success());
    await pending;
  }
  service.dispose();
});

test("verified resources warm the cache; forged old digests bypass reads and writes", async () => {
  const input = {
    source: "$x$", display: "block", baseline: false,
    resources: [jobResource("data/local.csv", Uint8Array.of(1, 2))],
  };
  const { service, worker, promise } = await compiling(input);
  worker.result(success());
  const first = await promise;
  await expectArtifactHit(service, worker, {
    ...input, resources: [jobResource("///data/local.csv", Uint8Array.of(1, 2), "asset")],
  }, first);

  const changed = jobResource("data/local.csv", Uint8Array.of(3, 4));
  const forged = { ...changed, sha256: input.resources[0].sha256 };
  const variations = [forged, forged, changed];
  const changedSvg = '<svg viewBox="0 0 10 20"><desc>changed</desc></svg>';
  for (const [index, entry] of variations.entries()) {
    const pending = service.compileSvg({ ...input, resources: [entry] });
    assert.ok(await until(() => compileCount(worker) === index + 2));
    const wire = worker.compile().job.context.resources[0];
    assert.deepEqual(new Uint8Array(wire.payload.bytes), entry.bytes);
    assert.equal(wire.sha256, entry.sha256, "cache verification must not rewrite the wire digest");
    worker.result(success([page({ svg: changedSvg })]));
    assert.equal((await pending).svg, changedSvg);
  }
  await expectArtifactHit(service, worker, input, first);
  await expectArtifactHit(service, worker, { ...input, resources: [changed] }, { ...first, svg: changedSvg });
  service.dispose();
});

test("resource role, path and order are isolated and invalid manifests cannot consume a warm artifact", async () => {
  const a = jobResource("a.csv", Uint8Array.of(1));
  const b = jobResource("b.csv", Uint8Array.of(2));
  const input = { source: "$x$", display: "block", baseline: false, resources: [a, b] };
  const { service, worker, promise } = await compiling(input);
  worker.result(success());
  const first = await promise;
  const variants = [[{ ...a, role: "source" }, b], [{ ...a, path: "c.csv" }, b], [b, a]];
  for (const [index, entries] of variants.entries()) {
    const pending = service.compileSvg({ ...input, resources: entries });
    assert.ok(await until(() => compileCount(worker) === index + 2));
    worker.result(success());
    const result = await pending;
    await expectArtifactHit(service, worker, { ...input, resources: entries }, result);
  }
  for (const resources of [
    [a, b, { ...a, path: "/a.csv", role: "source" }],
    [{ ...a, path: "./a.csv" }, b],
    [{ ...a, role: "unknown" }, b],
    [{ ...a, sha256: "not-a-digest" }, b],
    [a, , b],
  ]) {
    await assert.rejects(service.compileSvg({ ...input, resources }), { code: "invalid-message" });
  }
  assert.equal(compileCount(worker), 4);
  await expectArtifactHit(service, worker, input, first);
  service.dispose();
});

test("resource cache misses still obey protocol and client queue budgets", async () => {
  const input = {
    source: "$x$", display: "block", baseline: false,
    resources: [jobResource("data.csv", Uint8Array.of(1))],
  };
  const { service, worker, promise } = await compiling(input, { clientOptions: { maxQueuedBytes: 1024 } });
  worker.result(success());
  const first = await promise;
  await assert.rejects(service.compileSvg({
    ...input, resources: [jobResource("data.csv", new Uint8Array(1024))],
  }), { code: "queue-full" });
  await assert.rejects(service.compileSvg({
    ...input, resources: Array.from({ length: protocolLimits.maxResources + 1 }, (_, index) => ({
      ...input.resources[0], path: `data-${index}.csv`,
    })),
  }), { code: "limit-exceeded" });
  await assert.rejects(service.compileSvg({
    ...input, source: "酉".repeat(Math.ceil(protocolLimits.maxSourceBytes / 3)),
  }), { code: "limit-exceeded" });
  assert.equal(compileCount(worker), 1);
  await expectArtifactHit(service, worker, input, first);
  service.dispose();
});

test("legacy job-ID resources can cache, without masking an absent resource", async () => {
  const input = {
    source: '#read("job-2.typ")', display: "block", baseline: false,
    resources: [jobResource("job-2.typ", Uint8Array.of(1))],
  };
  const { service, worker, promise } = await compiling(input);
  assert.equal(worker.compile().job.context.resources[0].virtualPath, "/project/job-2.typ");
  worker.result(success());
  const first = await promise;
  await expectArtifactHit(service, worker, input, first);

  for (const count of [2, 3]) {
    const missing = service.compileSvg({ ...input, resources: [] });
    assert.ok(await until(() => compileCount(worker) === count));
    assert.deepEqual(worker.compile().job.context.resources, []);
    worker.result({ type: "compile-error", diagnostics: [
      { severity: "error", message: "failed to load file", package: "", path: "/project/.jobs/job-0.typ", range: "0:6-0:17" },
    ] });
    assert.equal((await missing).kind, "compile-error");
  }
  await expectArtifactHit(service, worker, input, first);
  service.dispose();
});

test("a resource cache key uses the exact owned subview and metadata sent to the Worker", async () => {
  const { service, workers } = harness();
  const backing = Uint8Array.of(255, 1, 2, 254);
  const resource = jobResource("local.csv", backing.subarray(1, 3));
  const input = { source: "$x$", display: "block", baseline: false, resources: [resource] };
  const pending = service.compileSvg(input);
  backing.fill(0);
  resource.path = "mutated.csv";
  resource.sha256 = digest;
  resource.role = "font";
  input.resources.length = 0;

  assert.ok(await until(() => workers[0]?.init()));
  const worker = workers[0];
  worker.ready();
  assert.ok(await until(() => compileCount(worker) === 1));
  const wire = worker.compile().job.context.resources[0];
  assert.equal(wire.virtualPath, "/project/local.csv");
  assert.equal(wire.role, "asset");
  assert.notEqual(wire.sha256, digest);
  assert.equal(wire.sizeBytes, 2);
  assert.deepEqual(new Uint8Array(wire.payload.bytes), Uint8Array.of(1, 2));
  assert.deepEqual(backing, Uint8Array.of(0, 0, 0, 0), "transfer cannot detach the caller's buffer");
  worker.result(success());
  const first = await pending;
  await expectArtifactHit(service, worker, {
    ...input, resources: [jobResource("local.csv", Uint8Array.of(1, 2))],
  }, first);
  service.dispose();
});

test("hash failure bypasses resource artifact reads and writes without changing Worker dispatch", async (t) => {
  const input = {
    source: "$x$", display: "block", baseline: false,
    resources: [jobResource("local.csv", Uint8Array.of(1))],
  };
  const { service, worker, promise } = await compiling(input);
  worker.result(success());
  const first = await promise;
  const mock = t.mock.method(crypto.subtle, "digest", async () => { throw new Error("cannot hash"); });
  const pending = service.compileSvg(input);
  assert.ok(await until(() => compileCount(worker) === 2));
  worker.result(success([page({ svg: '<svg viewBox="0 0 10 20"><desc>unverified</desc></svg>' })]));
  assert.notDeepEqual(await pending, first);
  mock.mock.restore();
  await expectArtifactHit(service, worker, input, first);
  service.dispose();
});

test("cancellation while hashing prevents both a warm hit and a cold Worker dispatch", async (t) => {
  const input = {
    source: "$x$", display: "block", baseline: false,
    resources: [jobResource("local.csv", Uint8Array.of(1))],
  };
  const { service, worker, promise } = await compiling(input);
  worker.result(success());
  const first = await promise;
  const realDigest = crypto.subtle.digest.bind(crypto.subtle);
  for (const source of [input.source, "$cold$"]) {
    const resume = Promise.withResolvers();
    const mock = t.mock.method(crypto.subtle, "digest", async (...args) => {
      await resume.promise;
      return await realDigest(...args);
    });
    const controller = new AbortController();
    const pending = service.compileSvg({ ...input, source }, controller.signal);
    assert.ok(await until(() => mock.mock.callCount() > 0));
    controller.abort();
    resume.resolve();
    assert.deepEqual(await pending, { kind: "cancelled" });
    assert.equal(compileCount(worker), 1);
    mock.mock.restore();
  }
  await expectArtifactHit(service, worker, input, first);
  service.dispose();
});

test("only successful artifacts are reusable; a compile error must dispatch again", async () => {
  const input = { source: "$a$", display: "block", baseline: false };
  const { service, worker, promise } = await compiling(input);
  worker.result({ type: "compile-error", diagnostics: [] });
  assert.equal((await promise).kind, "compile-error");
  const second = service.compileSvg(input);
  assert.ok(await until(() => compileCount(worker) === 2));
  worker.result(success());
  assert.equal((await second).kind, "success");
  assert.equal((await service.compileSvg(input)).kind, "success");
  assert.equal(compileCount(worker), 2);
  service.dispose();
});

test("E1-05: inline success carries only immutable non-error diagnostics on cold and warm paths", async () => {
  const input = { source: "$a$", display: "inline", baseline: true };
  const { service, worker, promise } = await compiling(input);
  const warning = {
    severity: "warning", message: "酉 [truncated]", package: "test-pkg",
    path: "/project/.jobs/job-1.typ", range: "2:9-3:15",
  };
  const info = { severity: "info", message: "test seam info", package: null, path: null, range: null };
  const rawDiagnostics = [warning, { ...info, severity: "error" }, info];
  const svgPage = page({ inlineBaselineEm: 0.5 });
  worker.result({ ...success([svgPage]), diagnostics: rawDiagnostics });
  const expected = {
    kind: "success",
    svg: svgPage.svg,
    inlineBaselineEm: 0.5,
    diagnostics: [
      { ...warning, messageLength: warning.message.length, messageTruncated: true },
      { ...info, messageLength: info.message.length, messageTruncated: false },
    ],
  };
  warning.message = "changed after validation";
  rawDiagnostics.length = 0;
  const cold = await promise;
  assert.deepEqual(cold, expected);
  const assertImmutable = (result) => {
    assert.throws(() => { result.diagnostics = []; }, TypeError);
    assert.throws(() => { result.diagnostics.push(info); }, TypeError);
    assert.throws(() => { result.diagnostics[0].message = "changed by consumer"; }, TypeError);
  };
  assertImmutable(cold);
  const warm = await expectArtifactHit(service, worker, input, expected);
  assertImmutable(warm);
  assert.notEqual(cold.diagnostics, warm.diagnostics);
  assert.notEqual(cold.diagnostics[0], warm.diagnostics[0]);
  await expectArtifactHit(service, worker, input, expected);
  service.dispose();
});

test("E1-05: success with only error diagnostics preserves the diagnostic-free shape", async () => {
  const { service, worker, promise } = await compiling();
  worker.result({ ...success(), diagnostics: [
    { severity: "error", message: "excluded", package: null, path: null, range: null },
  ] });
  assert.deepEqual(await promise, { kind: "success", svg: page().svg, inlineBaselineEm: null });
  service.dispose();
});

test("E1-05: a failed revision neither enters the success cache nor evicts a good warning artifact", async () => {
  const good = { source: "$a$", display: "block", baseline: false };
  const bad = { ...good, source: "$b$" };
  const { service, worker, promise } = await compiling(good);
  const warning = { severity: "warning", message: "test seam warning", package: null, path: null, range: null };
  worker.result({ ...success(), diagnostics: [warning] });
  const original = await promise;
  assert.equal(original.kind, "success");
  assert.equal(original.diagnostics[0].message, warning.message);
  for (const [i, code] of ["compile-failed", "baseline-query-failed"].entries()) {
    const rejected = service.compileSvg(bad);
    assert.ok(await until(() => compileCount(worker) === i + 2));
    worker.result({ type: "infrastructure-error", code, detail: "test seam rejection" });
    await assert.rejects(rejected, (error) => error instanceof TypstCompileServiceError && error.code === code);
    await expectArtifactHit(service, worker, good, original);
  }
  const recovered = service.compileSvg(bad);
  assert.ok(await until(() => compileCount(worker) === 4));
  worker.result(success());
  const replacement = await recovered;
  assert.deepEqual(replacement, { kind: "success", svg: page().svg, inlineBaselineEm: null });
  await expectArtifactHit(service, worker, good, original);
  await expectArtifactHit(service, worker, bad, replacement);
  assert.equal(compileCount(worker), 4);
  service.dispose();
});

test("artifact cache evicts by UTF-8 bytes rather than UTF-16 code units", async () => {
  const input = { source: "$a$", display: "block", baseline: false };
  const { service, worker, promise } = await compiling(input);
  const largeSvg = `<svg viewBox="0 0 10 20"><desc>${"酉".repeat(1_450_000)}</desc></svg>`;
  const payload = success([page({ svg: largeSvg })]);
  worker.result(payload);
  await promise;
  const second = service.compileSvg({ ...input, source: "$b$" });
  assert.ok(await until(() => compileCount(worker) === 2));
  worker.result(payload);
  await second;
  const third = service.compileSvg(input);
  assert.ok(await until(() => compileCount(worker) === 3), "two 4.35 MB artifacts cannot both fit in 8 MiB");
  worker.result(success());
  await third;
  service.dispose();
});

test("a Worker rotation and late success do not retain artifacts across session boundaries", async () => {
  const input = { source: "$a$", display: "block", baseline: false };
  const { service, workers, worker, promise } = await compiling(input, { clientOptions: { rotateAfter: 1 } });
  const next = service.compileSvg({ ...input, source: "$b$" });
  await flush();
  worker.result(success());
  await promise;
  assert.ok(await until(() => workers[1]?.init()));
  workers[1].ready();
  assert.ok(await until(() => compileCount(workers[1]) === 1));
  const repeat = service.compileSvg(input);
  workers[1].result(success());
  await next;
  assert.ok(await until(() => workers[2]?.init()), "old artifact must not bypass a compile after rotation");
  workers[2].ready();
  assert.ok(await until(() => compileCount(workers[2]) === 1));
  assert.equal(workers[2].compile().job.context.source, input.source);
  workers[2].result(success());
  await repeat;
  service.dispose();
});

test("rotation clears an already warm resource artifact", async () => {
  const input = {
    source: "$a$", display: "block", baseline: false,
    resources: [jobResource("data.csv", Uint8Array.of(1))],
  };
  const { service, workers, worker, promise } = await compiling(input, { clientOptions: { rotateAfter: 2 } });
  worker.result(success());
  await expectArtifactHit(service, worker, input, await promise);
  const fill = service.compileSvg({ ...input, source: "$b$" });
  assert.ok(await until(() => compileCount(worker) === 2));
  worker.result(success());
  await fill;
  const rotate = service.compileSvg({ ...input, source: "$c$" });
  assert.ok(await until(() => workers[1]?.init()));
  workers[1].ready();
  assert.ok(await until(() => compileCount(workers[1]) === 1));
  workers[1].result(success());
  await rotate;
  const repeat = service.compileSvg(input);
  assert.ok(await until(() => compileCount(workers[1]) === 2));
  assert.equal(worker.terminated, 1);
  assert.equal(workers[1].compile().job.context.source, input.source);
  workers[1].result(success());
  await repeat;
  service.dispose();
});

test("construction starts no Worker", () => {
  const state = harness();
  assert.equal(state.workers.length, 0);
  state.service.dispose();
});

test("block compile keeps the prepared document context and returns the svg", async () => {
  const source = '#set page(height: auto)\r\n$ "酉空间" $';
  const state = await compiling({ source, display: "block", baseline: false });
  state.worker.result(success());
  const result = await state.promise;
  assert.deepEqual(result, {
    kind: "success",
    svg: page().svg,
    inlineBaselineEm: null,
  });
  const context = state.worker.compile().job.context;
  assert.equal(context.source, source);
  assert.equal(context.mode, "document");
  assert.equal(context.templateVersion, "prepared-v1");
  assert.equal(context.display, "block");
  assert.equal(context.format, "svg");
  assert.equal(context.baselinePolicy, "none");
  assert.deepEqual(context.inputs, {});
  assert.deepEqual(context.resources, []);
  assert.equal(context.textSize, 13);
  assert.equal(context.displayScale, 1);
  assert.equal(context.colorMode, "theme");
  assert.equal(context.maxWidth, null);
  assert.equal(context.fontDigest, digest);
  assert.equal(context.hostPostProcessVersion, compileServicePostProcessVersion);
  for (const key of ["preambleDigest", "presetDigest", "dependencyDigest"]) {
    assert.match(context[key], /^[0-9a-f]{64}$/);
    assert.notEqual(context[key], digest);
  }
  state.service.dispose();
});

test("inline math requests inline metadata and returns the em baseline", async () => {
  const state = await compiling({ display: "inline", baseline: true });
  state.worker.result(success([page({ inlineBaselineEm: 0.5 })]));
  const result = await state.promise;
  assert.deepEqual(result, {
    kind: "success",
    svg: page().svg,
    inlineBaselineEm: 0.5,
  });
  const context = state.worker.compile().job.context;
  assert.equal(context.display, "inline");
  assert.equal(context.baselinePolicy, "inline-metadata");
  state.service.dispose();
});

test("inline raw ignores a baseline it did not request", async () => {
  const state = await compiling({ display: "inline", baseline: false });
  state.worker.result(success([page({ inlineBaselineEm: 0.75 })]));
  const result = await state.promise;
  assert.equal(result.kind, "success");
  assert.equal(result.inlineBaselineEm, null);
  assert.equal(state.worker.compile().job.context.baselinePolicy, "none");
  state.service.dispose();
});

test("requested but absent baseline fails closed as infrastructure", async () => {
  const state = await compiling({ display: "inline", baseline: true });
  state.worker.result(success());
  await assert.rejects(
    state.promise,
    (error) =>
      error instanceof TypstCompileServiceError && error.code === "baseline-missing",
  );
  state.service.dispose();
});

test("compile error maps diagnostics without fabricating result bytes", async () => {
  const longText = `公式编译失败：${"中文诊断".repeat(40)}`;
  const state = await compiling();
  state.worker.result({
    type: "compile-error",
    diagnostics: [
      {
        severity: "error",
        message: longText,
        package: null,
        path: "/project/.jobs/job-1.typ",
        range: "2:9-3:15",
      },
      { severity: "warning", message: "warning text", package: "pkg", path: null, range: null },
      { severity: "info", message: "info text", package: null, path: null, range: null },
    ],
  });
  const result = await state.promise;
  assert.equal(result.kind, "compile-error");
  const outcome = result.outcome;
  assert.equal(outcome.status, "compile-error");
  assert.equal(outcome.result, null);
  assert.equal(outcome.reason, "compile-error");
  assert.equal(outcome.diagnosticCount, 3);
  assert.equal(outcome.errorCount, 1);
  assert.equal(outcome.warningCount, 1);
  assert.equal(outcome.infoCount, 1);
  assert.equal(outcome.diagnostics.length, 3);
  assert.equal(outcome.diagnostics[0].severity, "error");
  assert.equal(outcome.diagnostics[0].message, longText);
  assert.equal(outcome.diagnostics[0].messageLength, longText.length);
  assert.equal(outcome.diagnostics[0].messageTruncated, false);
  assert.equal(outcome.diagnostics[0].package, null);
  assert.equal(outcome.diagnostics[0].path, "/project/.jobs/job-1.typ");
  assert.equal(outcome.diagnostics[0].range, "2:9-3:15");
  assert.equal(outcome.diagnostics[1].package, "pkg");
  assert.match(outcome.message, /1 error diagnostics/);
  state.service.dispose();
});

test("compile error without error diagnostics still keeps result null", async () => {
  const state = await compiling();
  state.worker.result({ type: "compile-error", diagnostics: [] });
  const result = await state.promise;
  assert.equal(result.kind, "compile-error");
  assert.equal(result.outcome.result, null);
  assert.equal(result.outcome.diagnosticCount, 0);
  assert.equal(result.outcome.errorCount, 0);
  assert.match(result.outcome.message, /0 error diagnostics/);
  state.service.dispose();
});

test("infrastructure error becomes a catchable coded service error", async () => {
  const state = await compiling();
  state.worker.result({
    type: "infrastructure-error",
    code: "compile-failed",
    detail: "worker engine unavailable",
  });
  await assert.rejects(state.promise, (error) => {
    assert.ok(error instanceof TypstCompileServiceError);
    assert.equal(error.name, "TypstCompileServiceError");
    assert.equal(error.code, "compile-failed");
    assert.equal(error.message, "worker engine unavailable");
    return true;
  });
  state.service.dispose();
});

test("worker-truncated diagnostics are flagged as truncated", async () => {
  // Worker 按 4096 UTF-8 字节截断并追加 "[truncated]"（task-3 复审：曾恒为 false）。
  const truncated = `${"错".repeat(1361)}[truncated]`;
  const state = await compiling();
  state.worker.result({
    type: "compile-error",
    diagnostics: [
      { severity: "error", message: truncated, package: null, path: null, range: null },
      { severity: "warning", message: "plain [truncated] inside", package: null, path: null, range: null },
    ],
  });
  const result = await state.promise;
  assert.equal(result.kind, "compile-error");
  assert.equal(result.outcome.diagnostics[0].messageTruncated, true);
  assert.equal(result.outcome.diagnostics[0].messageLength, truncated.length);
  assert.equal(result.outcome.diagnostics[0].message, truncated);
  assert.equal(result.outcome.diagnostics[1].messageTruncated, false);
  state.service.dispose();
});

test("worker missing-result maps back to the diagnostic panel instead of throwing", async () => {
  const state = await compiling();
  state.worker.result({
    type: "infrastructure-error",
    code: "missing-result",
    detail: "compile produced no result bytes",
  });
  const result = await state.promise;
  assert.equal(result.kind, "compile-error");
  assert.equal(result.outcome.status, "missing-result");
  assert.equal(result.outcome.reason, "missing-result");
  assert.equal(result.outcome.result, null);
  assert.equal(result.outcome.diagnosticCount, 0);
  assert.deepEqual(result.outcome.diagnostics, []);
  assert.equal(result.outcome.message, "compile produced no result bytes");
  state.service.dispose();
});

test("other classifier infrastructure codes still throw", async () => {
  const state = await compiling();
  state.worker.result({ type: "infrastructure-error", code: "result-too-large", detail: "too big" });
  await assert.rejects(
    state.promise,
    (error) => error instanceof TypstCompileServiceError && error.code === "result-too-large",
  );
  state.service.dispose();
});

test("initialization timeout defaults to the slow-network budget and stays overridable", async () => {
  const recordingTimers = () => {
    const delays = [];
    return {
      delays,
      timers: {
        now: () => 0,
        setTimeout: (_callback, delay) => {
          delays.push(delay);
          return delays.length;
        },
        clearTimeout: () => {},
      },
    };
  };
  assert.equal(compileServiceInitializationTimeoutMs, 180_000);
  const defaults = recordingTimers();
  const state = await compiling({}, { clientOptions: { timers: defaults.timers } });
  assert.ok(
    defaults.delays.includes(compileServiceInitializationTimeoutMs),
    `expected an initialization timer of ${compileServiceInitializationTimeoutMs}ms, saw ${defaults.delays}`,
  );
  // 单任务超时不随初始化预算放大，仍是 client 默认 30s。
  assert.ok(defaults.delays.includes(30000), `expected a 30000ms job timer, saw ${defaults.delays}`);
  state.service.dispose();

  const custom = recordingTimers();
  const overridden = await compiling(
    {},
    { clientOptions: { timers: custom.timers, initializationTimeoutMs: 1234 } },
  );
  assert.ok(custom.delays.includes(1234));
  assert.ok(!custom.delays.includes(compileServiceInitializationTimeoutMs));
  overridden.service.dispose();
});

test("aborting an active compile keeps the warm Worker within the service grace", async () => {
  // task-9：client 默认 500ms 宽限到期会硬杀热 Worker 并重传全部锁资产；服务默认 10s。
  assert.equal(compileServiceCancelGraceMs, 10_000);
  const delays = [];
  const pending = [];
  const timers = {
    now: () => 1_000,
    setTimeout: (callback, delay) => {
      delays.push(delay);
      pending.push({ callback, delay });
      return pending.length;
    },
    clearTimeout: () => {},
  };
  const controller = new AbortController();
  const request = {
    source: "$x$", display: "block", baseline: false,
    resources: [jobResource("data.csv", Uint8Array.of(1))],
  };
  const state = await compiling(request, { signal: controller.signal, clientOptions: { timers } });
  controller.abort();
  assert.ok(delays.includes(compileServiceCancelGraceMs), `expected a ${compileServiceCancelGraceMs}ms grace timer, saw ${delays}`);
  assert.ok(!delays.includes(500), "client default 500ms grace must not apply");
  const cancel = state.worker.sent.find((message) => message.kind === "cancel");
  assert.ok(cancel, "active abort must post a cooperative cancel");
  assert.equal(cancel.deadlineMs, 1_000 + compileServiceCancelGraceMs);
  assert.equal(state.worker.terminated, 0);
  // Worker 跑完后回包：结果被丢弃并映射为 cancelled，热 Worker 未被终止。
  state.worker.result(success());
  assert.deepEqual(await state.promise, { kind: "cancelled" });
  assert.equal(state.worker.terminated, 0);
  const repeat = state.service.compileSvg(request);
  assert.ok(await until(() => compileCount(state.worker) === 2), "cancelled result must not fill the artifact cache");
  state.worker.result(success());
  await repeat;
  state.service.dispose();
});

test("explicit undefined client timeouts still fall back to the service defaults", async () => {
  const delays = [];
  const timers = {
    now: () => 0,
    setTimeout: (_callback, delay) => {
      delays.push(delay);
      return delays.length;
    },
    clearTimeout: () => {},
  };
  const state = await compiling(
    {},
    { clientOptions: { timers, initializationTimeoutMs: undefined, cancelGraceMs: undefined } },
  );
  assert.ok(delays.includes(compileServiceInitializationTimeoutMs));
  // 初始化计时器若退回 client 默认，就会多出第二个 30000ms；这里只允许单任务计时器那一个。
  assert.equal(delays.filter((delay) => delay === 30000).length, 1, `saw ${delays}`);
  state.service.dispose();
});

test("pre-aborted signal cancels without creating a Worker", async () => {
  const controller = new AbortController();
  controller.abort();
  const state = harness();
  const result = await state.service.compileSvg(
    { source: "$x$", display: "block", baseline: false },
    controller.signal,
  );
  assert.deepEqual(result, { kind: "cancelled" });
  assert.equal(state.workers.length, 0);
  state.service.dispose();
});

test("worker cancelled terminal maps to a quiet cancelled result", async () => {
  const state = await compiling();
  state.worker.result({ type: "cancelled", reason: "superseded", settledBy: "worker" });
  assert.deepEqual(await state.promise, { kind: "cancelled" });
  state.service.dispose();
});

test("multipage and empty svg results are rejected as infrastructure", async () => {
  const multipage = await compiling();
  multipage.worker.result(success([page(), page({ pageIndex: 1 })]));
  await assert.rejects(
    multipage.promise,
    (error) =>
      error instanceof TypstCompileServiceError && error.code === "unsupported-multipage",
  );
  multipage.service.dispose();

  const empty = await compiling();
  empty.worker.result(success([page({ svg: "" })]));
  await assert.rejects(
    empty.promise,
    (error) => error instanceof TypstCompileServiceError && error.code === "empty-svg",
  );
  empty.service.dispose();
});

test("dispose is idempotent and cancels later compiles", async () => {
  const state = await compiling();
  state.worker.result(success());
  await state.promise;
  state.service.dispose();
  state.service.dispose();
  assert.equal(state.worker.terminated, 1);
  assert.equal(state.worker.listeners.size, 0);
  assert.deepEqual(
    await state.service.compileSvg({ source: "$x$", display: "block", baseline: false }),
    { kind: "cancelled" },
  );
  assert.equal(state.workers.length, 1);
});

test("site-relative assetBaseUrl resolves against the trusted origin", async () => {
  const state = await compiling(
    {},
    { assetBaseUrl: `/plugins/${pluginName}/`, trustedOrigin: "https://example.test" },
  );
  state.worker.result(success());
  await state.promise;
  assert.equal(state.worker.init().assetBaseUrl, base);
  state.service.dispose();
});

test("relative assetBaseUrl without an origin is rejected up front", () => {
  assert.throws(
    () => createTypstCompileService({ pluginName, assetBaseUrl: `/plugins/${pluginName}/` }),
    TypeError,
  );
});

test("service keeps initialization, job and cancel-grace timeouts explicit and distinct", async () => {
  assert.equal(compileServiceInitializationTimeoutMs, 180_000);
  assert.equal(compileServiceJobTimeoutMs, 30_000);
  assert.equal(compileServiceCancelGraceMs, 10_000);
  assert.equal(
    new Set([
      compileServiceInitializationTimeoutMs,
      compileServiceJobTimeoutMs,
      compileServiceCancelGraceMs,
    ]).size,
    3,
    "the three service timeouts must not collapse into one value",
  );

  const scheduled = [];
  const fakeTimers = {
    now: () => 1_000,
    setTimeout: (_callback, delay) => {
      scheduled.push(delay);
      return scheduled.length;
    },
    clearTimeout: () => {},
  };
  const state = harness({ clientOptions: { timers: fakeTimers } });
  const controller = new AbortController();
  const promise = state.service.compileSvg(
    { source: "$x$", display: "block", baseline: false },
    controller.signal,
  );
  assert.ok(await until(() => state.workers.length > 0));
  const worker = state.workers[0];
  assert.ok(await until(() => worker.init() !== undefined), "Worker must be initialized");
  assert.equal(scheduled[0], compileServiceInitializationTimeoutMs);
  worker.ready();
  assert.ok(await until(() => compileCount(worker) === 1), "ready Worker must receive the compile");
  assert.ok(scheduled.includes(compileServiceJobTimeoutMs));
  controller.abort();
  assert.ok(
    scheduled.includes(compileServiceCancelGraceMs),
    "active abort must use the 10s service grace, not the client 500ms default",
  );
  assert.equal(worker.terminated, 0);
  worker.result({ type: "cancelled", reason: "superseded", settledBy: "worker" });
  assert.deepEqual(await promise, { kind: "cancelled" });
  state.service.dispose();
});

test("service forwards session generation events and unsubscribes cleanly", async () => {
  const events = [];
  const otherEvents = [];
  const state = harness({ clientOptions: { rotateAfter: 1 } });
  const unsubscribe = state.service.subscribeSessionEvents((event) => events.push(event));
  const unsubscribeOther = state.service.subscribeSessionEvents((event) => otherEvents.push(event));
  assert.throws(() => state.service.subscribeSessionEvents(null), TypeError);

  const first = state.service.compileSvg({ source: "$a$", display: "block", baseline: false });
  assert.ok(await until(() => state.workers.length > 0));
  assert.deepEqual(events[0], { type: "session-started", generation: 1, attempt: 1 });
  assert.deepEqual(otherEvents[0], events[0]);
  state.workers[0].ready();
  assert.ok(await until(() => compileCount(state.workers[0]) === 1));
  state.workers[0].result(success());
  await first;

  const second = state.service.compileSvg({ source: "$b$", display: "block", baseline: false });
  assert.ok(await until(
    () => state.workers.length === 2 && state.workers[1].init() !== undefined,
  ));
  const closed = events.find((event) => event.type === "session-closed");
  assert.equal(closed.generation, 1);
  assert.equal(closed.reason, "rotated");
  assert.equal(closed.recoverable, true);
  const started = events.filter((event) => event.type === "session-started").at(-1);
  assert.equal(started.generation, 2);
  assert.equal(started.attempt, 1);

  unsubscribe();
  unsubscribeOther();
  const delivered = events.length;
  assert.equal(otherEvents.length, delivered);
  state.service.dispose();
  // dispose 的 session-closed 不应再送达到已取消的订阅者。
  assert.equal(events.length, delivered);
  assert.equal(otherEvents.length, delivered);
  assert.deepEqual(await second, { kind: "cancelled" });
});

test("context digests stay stable across compiles while source changes", async () => {
  const state = await compiling({ source: "$a$" });
  state.worker.result(success());
  await state.promise;
  const first = state.worker.compile().job.context;
  const secondPromise = state.service.compileSvg({
    source: "$b$",
    display: "inline",
    baseline: true,
  });
  assert.ok(await until(() => compileCount(state.worker) === 2), "second compile must reach the Worker");
  state.worker.result(success([page({ inlineBaselineEm: 0.25 })]));
  const second = await secondPromise;
  assert.equal(second.kind, "success");
  const other = state.worker.compile().job.context;
  assert.notEqual(other.source, first.source);
  assert.equal(other.preambleDigest, first.preambleDigest);
  assert.equal(other.presetDigest, first.presetDigest);
  assert.equal(other.dependencyDigest, first.dependencyDigest);
  state.service.dispose();
});

// OPT-ARCH-01 预算门禁：只有 KaTeX 公式的笔记不得因为插件就位而初始化完整 Typst。
// 这里钉死"构造即惰性"：构造 service 不创建 Worker、不读 pinned WASM/字体资产；
// 只有真正提交一条编译请求才允许加载（冷启动成本证据见 OPT-B01）。
test("constructing a compile service creates no Worker and fetches no pinned asset", async () => {
  let fetches = 0;
  const state = harness({
    clientOptions: {
      fetcher: async () => {
        fetches += 1;
        return { ok: true, arrayBuffer: async () => Uint8Array.of(1, 2, 3).buffer };
      },
    },
  });
  try {
    await flush();
    assert.equal(state.workers.length, 0, "构造阶段不得创建 Worker");
    assert.equal(fetches, 0, "构造阶段不得读取 pinned 资产");
  } finally {
    state.service.dispose();
  }
});

test("a cancelled-before-start compile still leaves the service lazy", async () => {
  const controller = new AbortController();
  controller.abort();
  let fetches = 0;
  const state = harness({
    clientOptions: {
      fetcher: async () => {
        fetches += 1;
        return { ok: true, arrayBuffer: async () => Uint8Array.of(1, 2, 3).buffer };
      },
    },
  });
  try {
    const result = await state.service.compileSvg(
      { source: "$x$", display: "inline", baseline: false },
      controller.signal,
    );
    assert.deepEqual(result, { kind: "cancelled" });
    await flush();
    assert.equal(state.workers.length, 0);
    assert.equal(fetches, 0);
  } finally {
    state.service.dispose();
  }
});
