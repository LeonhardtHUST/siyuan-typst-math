import assert from "node:assert/strict";
import test from "node:test";
import {
  collectTransferables,
  copyForTransfer,
  protocolLimits,
  protocolVersion,
  validateMainMessage,
  validateWorkerMessage,
} from "../../src/typst/worker-protocol.ts";

const origin = "http://127.0.0.1:6806";
const options = { trustedOrigin: origin };
const assetBaseUrl = `${origin}/plugins/siyuan-typst-math/`;
const digest = "a".repeat(64);
const otherDigest = "b".repeat(64);
const engine = {
  sdkVersion: "0.6.1-rc3",
  compilerSha256: digest,
  rendererSha256: otherDigest,
  fontDigest: digest,
  resourceLockDigest: otherDigest,
};
const fullBudgets = {
  maxSourceBytes: 262144,
  maxOutputBytes: 33554432,
  maxResources: 512,
  maxResourceBytes: 67108864,
  maxTotalResourceBytes: 134217728,
};
const baseContext = {
  source: "$ a $",
  inputs: {},
  mode: "math",
  display: "inline",
  format: "svg",
  templateVersion: "v1",
  preambleDigest: digest,
  presetDigest: digest,
  fontDigest: digest,
  dependencyDigest: digest,
  hostPostProcessVersion: "host-1",
  textSize: 13,
  displayScale: 1,
  colorMode: "theme",
  baselinePolicy: "none",
  maxWidth: null,
  resources: [],
};

function initialize(overrides = {}) {
  return {
    protocolVersion: 1,
    kind: "initialize",
    workerInstanceId: "worker-1",
    generation: 1,
    engine,
    assetBaseUrl,
    budgets: { ...fullBudgets },
    ...overrides,
  };
}

function context(overrides = {}) {
  return { ...baseContext, ...overrides };
}

function compile(contextOverrides = {}, overrides = {}) {
  return {
    protocolVersion: 1,
    kind: "compile",
    workerInstanceId: "worker-1",
    generation: 3,
    job: { jobId: 5, context: context(contextOverrides) },
    ...overrides,
  };
}

function svgPage(overrides = {}) {
  return {
    pageIndex: 0,
    svg: "<svg/>",
    viewBox: { x: 0, y: -1, width: 10, height: 10 },
    naturalSizePt: { width: 10, height: 10 },
    inkBounds: null,
    ...overrides,
  };
}

function artifact(overrides = {}) {
  return { format: "svg", pages: [svgPage()], ...overrides };
}

function success(overrides = {}) {
  return {
    type: "success",
    artifact: artifact(),
    diagnostics: [],
    timings: { compileMs: 1, renderMs: 2, queryMs: 0 },
    cache: { hit: false },
    ...overrides,
  };
}

function result(outcome = success(), overrides = {}) {
  return {
    protocolVersion: 1,
    kind: "result",
    workerInstanceId: "worker-1",
    generation: 3,
    jobId: 5,
    outcome,
    ...overrides,
  };
}

test('document PNG wire enforces page options and matching PNG header geometry',()=>{
  const doc={mode:'document',display:'block',format:'png',raster:{page:2,scale:3}};
  const request=validateMainMessage(compile(doc),options);assert.equal(request.ok,true);
  assert.deepEqual(request.message.job.context.raster,{page:2,scale:3});
  for(const bad of [{raster:undefined},{raster:{page:0,scale:2}},{raster:{page:33,scale:2}},{raster:{page:1,scale:4}},
    {display:'inline'},{mode:'raw'},{baselinePolicy:'inline-metadata'},{format:'svg'}])assert.equal(validateMainMessage(compile({...doc,...bad}),options).ok,false);
  const bytes=new ArrayBuffer(33);new Uint8Array(bytes).set([137,80,78,71,13,10,26,10]);
  const header=new DataView(bytes);header.setUint32(8,13);header.setUint32(12,0x49484452);header.setUint32(16,384);header.setUint32(20,216);
  const artifact={format:'png',page:2,pageCount:2,scale:3,width:384,height:216,bytes};
  const valid=validateWorkerMessage(result(success({artifact})),options);
  assert.equal(valid.ok,true);assert.deepEqual(valid.message.outcome.artifact,artifact);
  assert.equal(collectTransferables(valid.message).length,1);
  for(const bad of [{page:3},{pageCount:33},{width:385},{height:9999},{bytes:new ArrayBuffer(33)},
    {bytes:new ArrayBuffer(0)},{scale:1.5}])assert.equal(validateWorkerMessage(result(success({artifact:{...artifact,...bad}})),options).ok,false);
});

function resource(overrides = {}) {
  return {
    virtualPath: "/project/assets/font.woff2",
    role: "font",
    sizeBytes: 0,
    sha256: digest,
    payload: { type: "text", text: "" },
    ...overrides,
  };
}

function accept(resultValue) {
  assert.equal(resultValue.ok, true, resultValue.ok ? "" : resultValue.detail);
  return resultValue.message;
}

function reject(resultValue, code) {
  assert.equal(resultValue.ok, false);
  if (code !== undefined) assert.equal(resultValue.code, code);
  return resultValue;
}

test("exports protocol version and documented hard default limits", () => {
  assert.equal(protocolVersion, 1);
  assert.equal(protocolLimits.maxSourceBytes, 256 * 1024);
  assert.equal(protocolLimits.maxSvgOutputBytes, 8 * 1024 * 1024);
  assert.equal(protocolLimits.maxPdfOutputBytes, 32 * 1024 * 1024);
  assert.equal(protocolLimits.maxSvgPages, 32);
  assert.equal(protocolLimits.maxResources, 512);
  assert.equal(protocolLimits.maxResourceBytes, 64 * 1024 * 1024);
  assert.equal(protocolLimits.maxTotalResourceBytes, 128 * 1024 * 1024);
  assert.equal(protocolLimits.maxDiagnostics, 1000);
  assert.equal(protocolLimits.maxInputs, 128);
});

test("accepts initialize and rebuilds a plain message", () => {
  const message = accept(validateMainMessage(initialize(), options));
  assert.equal(Object.getPrototypeOf(message), Object.prototype);
  assert.deepEqual(message.engine, engine);
  assert.deepEqual(message.budgets, fullBudgets);
  assert.equal(message.assetBaseUrl, assetBaseUrl);
});

test("both directions enforce object shape, version, kind and known fields", () => {
  for (const [validate, sample] of [[validateMainMessage, initialize()], [validateWorkerMessage, result()]]) {
    for (const input of [null, undefined, 1, "text", [], [sample]])
      reject(validate(input, options), "invalid-message");
    for (const protocolVersion of [2, "1", undefined])
      reject(validate({...sample, protocolVersion}, options), "protocol-mismatch");
    reject(validate({...sample, kind:"shutdown"}, options), "protocol-mismatch");
    reject(validate({...sample, kind:undefined}, options), "invalid-message");
    reject(validate({...sample, consumerId:"view-1"}, options), "invalid-message");
  }
  reject(validateMainMessage(compile({}, {revision:2}), options), "invalid-message");
  reject(validateMainMessage(compile({extra:true}), options), "invalid-message");
  reject(validateWorkerMessage(result(success({note:"extra"})), options), "invalid-message");
});

test("compilation requires explicit inputs and preserves source and special input keys exactly", () => {
  const missing = context();
  delete missing.inputs;
  reject(validateMainMessage(compile({}, {job:{jobId:5, context:missing}}), options), "invalid-message");
  reject(validateMainMessage(compile({inputs:null}), options), "invalid-message");
  const source = "line 1\r\nline 2\r\né😀\u0301\r\n";
  for (const inputs of [{}, {["__proto__"]:"kept", "a b":"line\r\n😀"}]) {
    const message = accept(validateMainMessage(compile({source, inputs}), options));
    assert.equal(message.job.context.source, source);
    assert.deepEqual(message.job.context.inputs, inputs);
    assert.equal(Object.getPrototypeOf(message.job.context.inputs), Object.prototype);
  }
});

test("requires the canonical same-origin plugin asset base", () => {
  const wrongOrigin = initialize({ assetBaseUrl: "https://evil.example/plugins/siyuan-typst-math/" });
  reject(validateMainMessage(wrongOrigin, options), "invalid-message");
  const wrongName = initialize({ assetBaseUrl: `${origin}/plugins/other/` });
  reject(validateMainMessage(wrongName, options), "invalid-message");
  const noSlash = initialize({ assetBaseUrl: `${origin}/plugins/siyuan-typst-math` });
  reject(validateMainMessage(noSlash, options), "invalid-message");
  const custom = initialize({ assetBaseUrl: `${origin}/plugins/custom-plugin/` });
  accept(validateMainMessage(custom, { trustedOrigin: origin, trustedPluginName: "custom-plugin" }));
});

test("option and message budgets can only narrow the protocol limits", () => {
  for (const config of [null, [], {}, {...options, extra:1}, {...options, budgets:{maxSourceBytes:NaN}},
    {...options, budgets:{maxSourceBytes:262145}}, {...options, assetBaseUrl:origin + "/plugins/wrong/"}])
    assert.throws(() => validateMainMessage(initialize(), config), TypeError);
  const reduced = {...options, budgets:{maxSourceBytes:4}};
  const message = accept(validateMainMessage(initialize({budgets:{...fullBudgets,maxSourceBytes:4}}), reduced));
  assert.equal(message.budgets.maxSourceBytes, 4);
  reject(validateMainMessage(compile({source:"12345"}), reduced), "limit-exceeded");
  const incomplete = { ...fullBudgets };
  delete incomplete.maxResources;
  reject(validateMainMessage(initialize({ budgets: incomplete }), options), "invalid-message");
  reject(validateMainMessage(initialize({ budgets: { ...fullBudgets, maxSourceBytes: 0 } }), options), "invalid-message");
  reject(validateMainMessage(initialize({ budgets: { ...fullBudgets, maxSourceBytes: 262145 } }), options), "limit-exceeded");
});

test("validates project virtual paths", () => {
  for (const virtualPath of [
    "/project/main.typ",
    "/project/assets/diagram-1.png",
    "/project/a/b/c.txt",
  ]) {
    accept(validateMainMessage(compile({ resources: [resource({ virtualPath })] }), options));
  }
  for (const virtualPath of [
    "project/main.typ",
    "/project/",
    "/project/a/",
    "/project//a",
    "/project/a//b",
    "/project/a/./b",
    "/project/a/../b",
    "/project/../secret",
    "/project/C:/Windows/a",
    "C:\\project\\a",
    "/project/a\\b",
    "/project/a:b",
    "/project/a%2fb",
    "/project/a?x",
    "/project/a#x",
  ]) {
    reject(validateMainMessage(compile({ resources: [resource({ virtualPath })] }), options), "invalid-message");
  }
});

test("accepts only same-origin canonical bundled URLs", () => {
  const withUrl = (url) =>
    compile({ resources: [resource({ sizeBytes: 123, payload: { type: "bundled-url", url } })] });
  const good = `${assetBaseUrl}fonts/NotoSerifCJKsc-Regular.otf`;
  const message = accept(validateMainMessage(withUrl(good), options));
  assert.equal(message.job.context.resources[0].payload.url, good);
  for (const url of [
    `${assetBaseUrl}fonts/%2e%2e/secret.otf`,
    `${assetBaseUrl}fonts/a%2fb.otf`,
    `${assetBaseUrl}fonts//a.otf`,
    `${assetBaseUrl}fonts/a.otf?download=1`,
    `${assetBaseUrl}fonts/a.otf#fragment`,
    // 空 query/fragment：解析后 search/hash 为空串，href 仍等于原文（task-6 发现）。
    `${assetBaseUrl}fonts/a.otf?`, `${assetBaseUrl}fonts/a.otf#`, `${assetBaseUrl}fonts/a.otf?#`,
    `http://user:pass@127.0.0.1:6806/plugins/siyuan-typst-math/a.otf`,
    `https://127.0.0.1:6806/plugins/siyuan-typst-math/a.otf`,
    "https://evil.example/plugins/siyuan-typst-math/a.otf",
    `${origin}/plugins/other/a.otf`,
    `${origin}/plugins/siyuan-typst-math/`,
    "data:text/plain,hello",
    `${assetBaseUrl}fonts\\a.otf`,
  ]) {
    reject(validateMainMessage(withUrl(url), options), "invalid-message");
  }
});

test("bootstrap, compile and PDF transfers detach only normalized buffers, never the caller's copy", () => {
  const original = Uint8Array.of(1,2,3).buffer;
  const file = resource({role:"asset", sizeBytes:3, payload:{type:"bytes", bytes:original}});
  const artifact = {format:"pdf", mediaType:"application/pdf", bytes:original, pageCount:null};
  assert.deepEqual(collectTransferables(compile()), []);
  assert.deepEqual(collectTransferables({bytes:original}), []);
  assert.equal("assets" in accept(validateMainMessage(initialize(), options)), false);
  const init = accept(validateMainMessage(initialize({assets:[file]}), options));
  const job = accept(validateMainMessage(compile({resources:[file]}), options));
  const pdf = accept(validateWorkerMessage(result(success({artifact})), options));
  const owned = copyForTransfer(original);
  assert.equal(init.assets.length, 1);
  assert.equal(job.job.context.resources[0].payload.type, "bytes");
  assert.equal(pdf.outcome.type, "success");
  new Uint8Array(original)[0] = 9;
  for (const [message, bytes] of [
    [init, init.assets[0].payload.bytes],
    [job, job.job.context.resources[0].payload.bytes],
    [pdf, pdf.outcome.artifact.bytes],
    [{original, owned, duplicate:owned}, owned],
  ]) {
    const transfer = collectTransferables(message);
    assert.equal(transfer.length, 1);
    assert.equal(transfer[0], bytes);
    assert.notEqual(bytes, original);
    const clone = structuredClone({message, bytes}, {transfer});
    assert.equal(bytes.byteLength, 0);
    assert.deepEqual([...new Uint8Array(clone.bytes)], [1,2,3]);
    assert.deepEqual([...new Uint8Array(original)], [9,2,3]);
  }
});

test("rejects SharedArrayBuffer and detached ArrayBuffer payloads", () => {
  const shared = new SharedArrayBuffer(2);
  reject(
    validateMainMessage(
      compile({ resources: [resource({ sizeBytes: 2, payload: { type: "bytes", bytes: shared } })] }),
      options,
    ),
    "invalid-message",
  );
  const detached = new ArrayBuffer(2);
  detached.transfer(1);
  reject(
    validateMainMessage(
      compile({ resources: [resource({ sizeBytes: 2, payload: { type: "bytes", bytes: detached } })] }),
      options,
    ),
    "invalid-message",
  );
  assert.throws(() => copyForTransfer(shared), TypeError);
  assert.throws(() => copyForTransfer(detached), TypeError);
});

test("enforces source, resource, and total byte budgets", () => {
  const smallSource = { trustedOrigin: origin, budgets: { maxSourceBytes: 4 } };
  reject(validateMainMessage(compile({ source: "12345" }), smallSource), "limit-exceeded");
  reject(
    validateMainMessage(
      compile({ resources: [resource({ role: "asset", sizeBytes: 5, payload: { type: "text", text: "abc" } })] }),
      options,
    ),
    "invalid-message",
  );
  const smallResource = { trustedOrigin: origin, budgets: { maxResourceBytes: 2 } };
  reject(
    validateMainMessage(
      compile({ resources: [resource({ role: "asset", sizeBytes: 3, payload: { type: "text", text: "abc" } })] }),
      smallResource,
    ),
    "limit-exceeded",
  );
  const smallTotal = { trustedOrigin: origin, budgets: { maxTotalResourceBytes: 4 } };
  reject(
    validateMainMessage(
      compile({
        resources: [
          resource({ virtualPath: "/project/a.typ", role: "source", sizeBytes: 3, payload: { type: "text", text: "abc" } }),
          resource({ virtualPath: "/project/b.typ", role: "source", sizeBytes: 3, payload: { type: "text", text: "def" } }),
        ],
      }),
      smallTotal,
    ),
    "limit-exceeded",
  );
  const oneResource = { trustedOrigin: origin, budgets: { maxResources: 1 } };
  reject(
    validateMainMessage(
      compile({ resources: [resource({ virtualPath: "/project/a.typ" }), resource({ virtualPath: "/project/b.typ" })] }),
      oneResource,
    ),
    "limit-exceeded",
  );
});

test("enforces input dictionary budgets", () => {
  const many = Object.fromEntries(Array.from({ length: 129 }, (unusedValue, index) => [`k${index}`, "v"]));
  reject(validateMainMessage(compile({ inputs: many }), options), "limit-exceeded");
  reject(validateMainMessage(compile({ inputs: { ["k".repeat(257)]: "v" } }), options), "limit-exceeded");
  reject(validateMainMessage(compile({ inputs: { key: "v".repeat(4097) } }), options), "limit-exceeded");
  const large = Object.fromEntries(Array.from({ length: 128 }, (unusedValue, index) => [`k${index}`, "v".repeat(2050)]));
  reject(validateMainMessage(compile({ inputs: large }), options), "limit-exceeded");
});

test("bounds worker instance, generation, job, and deadline identities", () => {
  reject(validateMainMessage(initialize({ workerInstanceId: "ü" }), options), "invalid-message");
  reject(validateMainMessage(initialize({ workerInstanceId: "x".repeat(129) }), options), "invalid-message");
  for (const generation of [0, -1, 1.5, Number.NaN]) {
    reject(validateMainMessage(initialize({ generation }), options), "invalid-message");
  }
  reject(validateMainMessage(compile({}, { job: { jobId: "5", context: context() } }), options), "invalid-message");
  reject(
    validateMainMessage(
      { protocolVersion: 1, kind: "cancel", workerInstanceId: "worker-1", generation: 1, jobId: 1, deadlineMs: 0 },
      options,
    ),
    "invalid-message",
  );
});

test("validates digest and engine identity formats", () => {
  reject(validateMainMessage(initialize({ engine: { ...engine, compilerSha256: "A".repeat(64) } }), options), "invalid-message");
  reject(validateMainMessage(initialize({ engine: { ...engine, rendererSha256: digest.slice(1) } }), options), "invalid-message");
  reject(validateMainMessage(initialize({ engine: { ...engine, sdkVersion: "0.6.1" } }), options), "invalid-message");
  reject(validateMainMessage(compile({ presetDigest: 42 }), options), "invalid-message");
});

test("rejects non-finite timing and geometry values", () => {
  for (const timings of [
    { compileMs: Number.NaN, renderMs: 1, queryMs: 1 },
    { compileMs: 1, renderMs: Number.POSITIVE_INFINITY, queryMs: 1 },
    { compileMs: 1, renderMs: 1, queryMs: -1 },
  ]) {
    reject(validateWorkerMessage(result(success({ timings })), options), "invalid-message");
  }
  for (const page of [
    svgPage({ viewBox: { x: 0, y: 0, width: -1, height: 10 } }),
    svgPage({ viewBox: { x: 0, y: 0, width: 10, height: Number.NaN } }),
    svgPage({ naturalSizePt: { width: 0, height: 10 } }),
    svgPage({ inkBounds: { x: 0, y: 0, width: -1, height: 10 } }),
    svgPage({ pageIndex: -1 }),
    svgPage({ inlineBaselineEm: Number.NaN }),
  ]) {
    reject(validateWorkerMessage(result(success({ artifact: artifact({ pages: [page] }) })), options), "invalid-message");
  }
});

test("accepts null ink bounds and optional inline baseline", () => {
  const page = svgPage({ inkBounds: null, inlineBaselineEm: 0.75 });
  const message = accept(validateWorkerMessage(result(success({ artifact: artifact({ pages: [page] }) })), options));
  assert.equal(message.outcome.type, "success");
  assert.equal(message.outcome.artifact.pages[0].inkBounds, null);
  assert.equal(message.outcome.artifact.pages[0].inlineBaselineEm, 0.75);
});

test("validates SVG page count, uniqueness, and output budget", () => {
  reject(validateWorkerMessage(result(success({ artifact: artifact({ pages: [] }) })), options), "invalid-message");
  reject(
    validateWorkerMessage(result(success({ artifact: artifact({ pages: [svgPage({ pageIndex: 32 })] }) })), options),
    "limit-exceeded",
  );
  const duplicate = [svgPage({ pageIndex: 1 }), svgPage({ pageIndex: 1 })];
  reject(validateWorkerMessage(result(success({ artifact: artifact({ pages: duplicate }) })), options), "invalid-message");
  const many = Array.from({ length: 33 }, (unusedValue, index) => svgPage({ pageIndex: index }));
  reject(validateWorkerMessage(result(success({ artifact: artifact({ pages: many }) })), options), "limit-exceeded");
  const tiny = { trustedOrigin: origin, budgets: { maxOutputBytes: 4 } };
  reject(validateWorkerMessage(result(success({ artifact: artifact({ pages: [svgPage({ svg: "12345" })] }) })), tiny), "limit-exceeded");
});

test("rejects missing, wrong-format, and bare-string artifacts", () => {
  reject(validateWorkerMessage(result(success({ artifact: undefined })), options), "invalid-message");
  reject(validateWorkerMessage(result(success({ artifact: "<svg/>" })), options), "invalid-message");
  reject(validateWorkerMessage(result(success({ artifact: { format: "png" } })), options), "invalid-message");
  reject(
    validateWorkerMessage(
      result(success({ artifact: { format: "pdf", mediaType: "application/pdf", bytes: new ArrayBuffer(1), pageCount: null, svg: "x" } })),
      options,
    ),
    "invalid-message",
  );
  reject(
    validateWorkerMessage(
      result(success({ artifact: { format: "pdf", mediaType: "text/plain", bytes: new ArrayBuffer(1), pageCount: null } })),
      options,
    ),
    "invalid-message",
  );
});

test("validates PDF page counts and output budget", () => {
  const pdf = (bytes, pageCount) => ({ format: "pdf", mediaType: "application/pdf", bytes, pageCount });
  const valid = accept(validateWorkerMessage(result(success({ artifact: pdf(new ArrayBuffer(1), 1) })), options));
  assert.equal(valid.outcome.type, "success");
  reject(validateWorkerMessage(result(success({ artifact: pdf(new ArrayBuffer(1), 0) })), options), "invalid-message");
  const tiny = { trustedOrigin: origin, budgets: { maxOutputBytes: 4 } };
  reject(validateWorkerMessage(result(success({ artifact: pdf(new ArrayBuffer(5), null) })), tiny), "limit-exceeded");
});

test("diagnostics preserve raw ranges and enforce shape, count and aggregate UTF-8 limits", () => {
  const check = diagnostics => validateWorkerMessage(result(success({diagnostics})), options);
  const diagnostic = {severity:"info", message:"ok", package:null, path:null, range:null};
  const ranges = [null, "", "1:2-3:4", "中文😀\r\n1:2-3:4"];
  const valid = accept(check(ranges.map(range => ({...diagnostic, range}))));
  assert.deepEqual(valid.outcome.diagnostics.map(item => item.range), ranges);
  for (const invalid of [{severity:"fatal"}, {range:{start:0,end:3}}, {range:3}])
    reject(check([{...diagnostic, ...invalid}]), "invalid-message");
  const long = "x".repeat(4096);
  for (const [count, fields] of [
    [1, {message:long+"x"}], [1, {range:long+"x"}], [1, {range:"汉".repeat(1366)}],
    [1001, {}], [400, {message:long, package:long, path:long}], [1000, {message:"m".repeat(200), range:long}],
  ]) {
    const entries = Array.from({length:count}, () => ({...diagnostic, ...fields}));
    reject(check(entries), "limit-exceeded");
  }
});

test("validates success dependencies and known outcome types", () => {
  const dependency = { virtualPath: "/project/main.typ", sha256: digest };
  accept(validateWorkerMessage(result(success({ dependencies: [dependency] })), options));
  reject(
    validateWorkerMessage(result(success({ dependencies: [dependency, dependency] })), options),
    "invalid-message",
  );
  reject(validateWorkerMessage(result(success({ dependencies: [{ virtualPath: "/project/../a", sha256: digest }] })), options), "invalid-message");
  reject(validateWorkerMessage(result({ type: "superseded", byRevision: 2 }), options), "invalid-message");
  reject(validateWorkerMessage(result({ type: "success", artifact: artifact() }), options), "invalid-message");
});

test("validates compile-error, infrastructure-error, and cancelled outcomes", () => {
  const failure = { severity: "error", message: "boom", package: null, path: "main.typ", range: null };
  const compileError = accept(validateWorkerMessage(result({ type: "compile-error", diagnostics: [failure] }), options));
  assert.equal(compileError.outcome.type, "compile-error");
  const infrastructure = accept(
    validateWorkerMessage(result({ type: "infrastructure-error", code: "resource-missing", detail: "missing font" }), options),
  );
  assert.equal(infrastructure.outcome.type, "infrastructure-error");
  const cancelled = accept(validateWorkerMessage(result({ type: "cancelled", reason: "disposed", settledBy: "worker-1" }), options));
  assert.equal(cancelled.outcome.type, "cancelled");
  reject(validateWorkerMessage(result({ type: "cancelled", reason: "unknown", settledBy: "worker-1" }), options), "invalid-message");
});

test("validates ready, progress, and error worker messages", () => {
  const ready = accept(
    validateWorkerMessage(
      { protocolVersion: 1, kind: "ready", workerInstanceId: "worker-1", generation: 1, engine },
      options,
    ),
  );
  assert.equal(ready.kind, "ready");
  const progress = accept(
    validateWorkerMessage(
      { protocolVersion: 1, kind: "progress", workerInstanceId: "worker-1", generation: 1, jobId: 5, phase: "querying" },
      options,
    ),
  );
  assert.equal(progress.phase, "querying");
  reject(
    validateWorkerMessage(
      { protocolVersion: 1, kind: "progress", workerInstanceId: "worker-1", generation: 1, jobId: 5, phase: "done" },
      options,
    ),
    "invalid-message",
  );
  const error = accept(
    validateWorkerMessage(
      { protocolVersion: 1, kind: "error", workerInstanceId: "worker-1", generation: 1, code: "worker-crashed", detail: "restart" },
      options,
    ),
  );
  assert.equal(error.code, "worker-crashed");
  reject(
    validateWorkerMessage(
      { protocolVersion: 1, kind: "error", workerInstanceId: "worker-1", generation: 1, code: "x", detail: "y", extra: 1 },
      options,
    ),
    "invalid-message",
  );
});

test("never invokes getters and rejects accessor properties", () => {
  let getterCalls = 0;
  const input = {};
  for (const [key, value] of Object.entries(initialize())) {
    Object.defineProperty(input, key, {
      enumerable: true,
      configurable: true,
      get() {
        getterCalls += 1;
        return value;
      },
    });
  }
  reject(validateMainMessage(input, options), "invalid-message");
  assert.equal(getterCalls, 0);
});

test("rejects non-enumerable and symbol keys but accepts null prototypes", () => {
  const nonEnumerable = initialize();
  Object.defineProperty(nonEnumerable, "generation", { value: 1, enumerable: false, configurable: true });
  reject(validateMainMessage(nonEnumerable, options), "invalid-message");
  const symbolKey = { ...initialize(), [Symbol("extra")]: true };
  reject(validateMainMessage(symbolKey, options), "invalid-message");
  const nullPrototype = Object.assign(Object.create(null), initialize());
  accept(validateMainMessage(nullPrototype, options));
  class Message {}
  const instance = Object.assign(new Message(), initialize());
  reject(validateMainMessage(instance, options), "invalid-message");
});

test("catches proxy trap failures without claiming a proxy sandbox", () => {
  const throwing = new Proxy({}, {
    ownKeys() {
      throw new Error("trap failure");
    },
  });
  reject(validateMainMessage(throwing, options), "invalid-message");
  let getCalls = 0;
  const observed = new Proxy(initialize(), {
    get() {
      getCalls += 1;
      throw new Error("get must not run");
    },
  });
  accept(validateMainMessage(observed, options));
  assert.equal(getCalls, 0);
});

test("validates worker message header identity separately from job identity", () => {
  reject(validateWorkerMessage(result(success(), { workerInstanceId: "ü" }), options), "invalid-message");
  reject(validateWorkerMessage(result(success(), { generation: 0 }), options), "invalid-message");
  reject(validateWorkerMessage(result(success(), { jobId: "5" }), options), "invalid-message");
  reject(validateWorkerMessage({ ...result(), jobId: undefined }, options), "invalid-message");
});

test("does not require SubtleCrypto for format and size guards", () => {
  const descriptor = Object.getOwnPropertyDescriptor(globalThis, "crypto");
  try {
    Object.defineProperty(globalThis, "crypto", { value: undefined, configurable: true });
    accept(validateMainMessage(compile(), options));
    accept(validateWorkerMessage(result(), options));
  } finally {
    if (descriptor) Object.defineProperty(globalThis, "crypto", descriptor);
  }
});

test("trusted deployment prefix permits exact initialize and bundled URLs only", () => {
  const prefix = `${origin}/deployment/team/plugins/siyuan-typst-math/`;
  const trusted = { ...options, assetBaseUrl: prefix };
  accept(validateMainMessage(initialize({ assetBaseUrl: prefix }), trusted));
  reject(validateMainMessage(initialize(), trusted));
  accept(validateMainMessage(compile({ resources: [resource({ payload: { type: "bundled-url", url: `${prefix}fonts/test.ttf` } })] }), trusted));
  reject(validateMainMessage(compile({ resources: [resource({ payload: { type: "bundled-url", url: `${assetBaseUrl}fonts/test.ttf` } })] }), trusted));
});

test("trusted prefix rejects traversal encoding credentials and URL decorations", () => {
  for (const base of [
    `${origin}/../plugins/siyuan-typst-math/`,
    `${origin}/%2e/plugins/siyuan-typst-math/`,
    `${origin}/a%2fb/plugins/siyuan-typst-math/`,
    `${origin}//plugins/siyuan-typst-math/`,
    `${assetBaseUrl}?query`, `${assetBaseUrl}#fragment`,
    // 空 query/fragment：WHATWG 解析后 search/hash 为空串，必须按原文拒绝（task-1 反例）。
    `${assetBaseUrl}?`, `${assetBaseUrl}#`,
    `http://user@127.0.0.1:6806/plugins/siyuan-typst-math/`,
    `${origin}/deployment/plugins/other/`,
  ]) assert.throws(() => validateMainMessage(initialize(), { ...options, assetBaseUrl: base }), TypeError);
});

test("bootstrap uses advertised initialization budgets and rejects unrelated fields", () => {
  reject(validateMainMessage(initialize({ budgets: { ...fullBudgets, maxResourceBytes: 1 }, assets: [resource({ sizeBytes: 2, payload: { type: "bytes", bytes: new ArrayBuffer(2) } })] }), options), "limit-exceeded");
  reject(validateMainMessage(initialize({ assets: [resource(), resource()] }), options));
  reject(validateMainMessage(initialize({ assets: [], revision: 1 }), options));
});
