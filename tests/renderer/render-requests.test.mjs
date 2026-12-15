import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import {
  parseInlineBaselineQuery,
  RenderRequestGate,
} from "../../src/renderer/render-requests.ts";

const createDeferred = () => Promise.withResolvers();

test("reentrant and concurrent observers share one live job until settlement", async () => {
  const gate = new RenderRequestGate(() => "key-a");
  const target = {};
  const deferred = createDeferred();
  const calls = [];
  const observe = () => gate.run(target, "key-a", () => assert.fail("duplicate job"));
  let signal;
  const first = gate.run(target, "key-a", request => {
    signal = request.signal;
    assert.equal(gate.pendingKey(target), "key-a");
    calls.push(observe());
    return deferred.promise;
  });
  calls.push(...Array.from({length:5}, observe));
  assert.ok(calls.every(call => call === first));
  assert.equal(signal.aborted, false);
  deferred.resolve();
  await first;
  assert.equal(gate.pendingKey(target), null);
  assert.equal(gate.revision(target), 1);
  await gate.run(target, "key-a", request => assert.equal(request.revision, 2));
  gate.invalidate(target);
  assert.equal(signal.aborted, false);
  assert.equal(gate.pendingKey(target), null);
});

test("new key supersedes stale request and only current key commits", async () => {
  const gate = new RenderRequestGate((target) => target.currentKey);
  const target = { currentKey: "key-a", commits: [] };
  const firstDeferred = createDeferred();
  let firstCurrent = null;
  const first = gate.run(target, "key-a", async (request) => {
    assert.equal(request.revision, 1);
    await firstDeferred.promise;
    firstCurrent = request.isCurrent();
    if (request.isCurrent()) {
      target.commits.push("key-a");
    }
  });
  target.currentKey = "key-b";
  let secondCurrent = null;
  const second = gate.run(target, "key-b", async (request) => {
    assert.equal(request.revision, 2);
    secondCurrent = request.isCurrent();
    if (request.isCurrent()) {
      target.commits.push("key-b");
    }
  });
  await second;
  firstDeferred.resolve();
  await first;
  assert.equal(firstCurrent, false);
  assert.equal(secondCurrent, true);
  assert.deepEqual(target.commits, ["key-b"]);
  assert.equal(gate.revision(target), 2);
});

test("old settle does not clear a newer in-flight key", async () => {
  const gate = new RenderRequestGate(() => "key-a");
  const target = {};
  const firstDeferred = createDeferred();
  const secondDeferred = createDeferred();
  const first = gate.run(target, "key-a", () => firstDeferred.promise);
  const second = gate.run(target, "key-b", () => secondDeferred.promise);
  firstDeferred.resolve();
  await first;
  assert.equal(gate.pendingKey(target), "key-b");
  secondDeferred.resolve();
  await second;
  assert.equal(gate.pendingKey(target), null);
});

test("same key retries after sync and asynchronous failure without aborting settled jobs", async () => {
  const gate = new RenderRequestGate(() => "key-a");
  const target = {};
  const signals = [];
  const run = job => gate.run(target, "key-a", request => {
    signals.push(request.signal);
    return job();
  });
  await assert.rejects(run(() => { throw new Error("invalid query"); }), /invalid query/);
  assert.equal(gate.pendingKey(target), null);
  const deferred = createDeferred();
  const pending = run(() => deferred.promise);
  deferred.reject(new Error("compile exploded"));
  await assert.rejects(pending, /compile exploded/);
  assert.equal(gate.pendingKey(target), null);
  await run(() => undefined);
  assert.equal(signals.length, 3);
  gate.invalidate(target);
  assert.ok(signals.every(signal => !signal.aborted));
});

test("new key aborts the superseded request with a recognizable reason", async () => {
  const gate = new RenderRequestGate((target) => target.currentKey);
  const target = { currentKey: "key-a" };
  const firstDeferred = createDeferred();
  let firstSignal = null;
  let abortReason = null;
  const first = gate.run(target, "key-a", (request) => {
    firstSignal = request.signal;
    request.signal.addEventListener("abort", () => {
      abortReason = request.signal.reason;
    });
    return firstDeferred.promise;
  });
  assert.equal(firstSignal.aborted, false);
  target.currentKey = "key-b";
  let secondSignal = null;
  const second = gate.run(target, "key-b", (request) => {
    secondSignal = request.signal;
  });
  assert.equal(firstSignal.aborted, true);
  assert.equal(secondSignal.aborted, false);
  assert.ok(abortReason instanceof DOMException);
  assert.equal(abortReason.name, "AbortError");
  assert.match(abortReason.message, /superseded/);
  assert.doesNotMatch(abortReason.message, /invalidated/);
  firstDeferred.resolve();
  await Promise.all([first, second]);
  assert.equal(gate.revision(target), 2);
});

test("superseded abort listeners already observe the replacement as current", async () => {
  // task-9 H 项：resolver 不变时，只有"先登记新记录、再 abort 旧记录"才能让监听器看到 isCurrent()==false。
  const gate = new RenderRequestGate((target) => target.currentKey);
  const target = { currentKey: "key-a" };
  const firstDeferred = createDeferred();
  let observed = null;
  const first = gate.run(target, "key-a", (request) => {
    request.signal.addEventListener("abort", () => {
      observed = { current: request.isCurrent(), pending: gate.pendingKey(target) };
    });
    return firstDeferred.promise;
  });
  const second = gate.run(target, "key-b", () => undefined);
  assert.deepEqual(observed, { current: false, pending: "key-b" });
  firstDeferred.resolve();
  await Promise.all([first, second]);
});

test("invalidate aborts the in-flight request with a distinct reason", async () => {
  const gate = new RenderRequestGate(() => "key-a");
  const target = {};
  const deferred = createDeferred();
  let signal = null;
  let abortReason = null;
  const promise = gate.run(target, "key-a", async (request) => {
    signal = request.signal;
    request.signal.addEventListener("abort", () => {
      abortReason = request.signal.reason;
    });
    await deferred.promise;
    assert.equal(request.isCurrent(), false);
  });
  assert.equal(gate.invalidate(target), 2);
  assert.equal(gate.pendingKey(target), null);
  assert.equal(signal.aborted, true);
  assert.ok(abortReason instanceof DOMException);
  assert.equal(abortReason.name, "AbortError");
  assert.match(abortReason.message, /invalidated/);
  assert.doesNotMatch(abortReason.message, /superseded/);
  deferred.resolve();
  await promise;
});

test("an aborted signal always comes with a stale request", async () => {
  const gate = new RenderRequestGate((target) => target.currentKey);
  const target = { currentKey: "key-a" };
  const firstDeferred = createDeferred();
  let handle = null;
  let observed = null;
  const first = gate.run(target, "key-a", async (request) => {
    handle = request;
    await firstDeferred.promise;
    observed = {
      aborted: request.signal.aborted,
      current: request.isCurrent(),
    };
  });
  assert.equal(handle.signal.aborted, false);
  assert.equal(handle.isCurrent(), true);
  target.currentKey = "key-b";
  const second = gate.run(target, "key-b", () => undefined);
  await second;
  assert.equal(handle.signal.aborted, true);
  assert.equal(handle.isCurrent(), false);
  firstDeferred.resolve();
  await first;
  assert.deepEqual(observed, { aborted: true, current: false });
});

test("index wiring forwards the request signal to both compile service calls", async () => {
  const source = await readFile(
    new URL("../../src/index.ts", import.meta.url),
    "utf8",
  );
  // 编译只剩一个漏斗；启动器的信号转发由 run_compile 的调用点负责。
  assert.match(source,/scoped_worker_pool\.compileSvg\(route,request,signal\)/);
  const calls = source.split("compile_service.compileSvg(").slice(1);
  assert.equal(calls.length, 1);
  assert.match(calls[0].slice(0, 400), /signal/, "compileSvg 必须收到 signal");
  const runners = source.split("run_compile(").slice(1);
  assert.equal(runners.length, 6, "块级/行内/预览/轻量公式导出/文档导出/Copilot 对话");
  const chat = runners.filter(call => call.startsWith('source, display, display === "inline", "math", owned)'));
  assert.equal(chat.length, 1, "聊天只使用调度器信号，不加载文档资源或私有包");
  const detached=runners.filter(call=>call.slice(0,160).includes(",ownedSignal,resources,packageRoute)"));
  assert.equal(detached.length,1,"独立文档导出使用已调度信号和依赖快照");
  const lightExport = runners.filter(call => call.startsWith('source, display, display === "inline", "math", signal, undefined, packageRoute)'));
  assert.equal(lightExport.length, 1, "轻量公式无附件，导出仍要传递调度信号和文档包作用域");
  for (const call of runners.filter(call=>!chat.includes(call) && !detached.includes(call) && !lightExport.includes(call))) {
    assert.match(call.slice(0, 120), /,\s*signal, snapshot\?\.resources,packageRoute\)/, "每次执行都要把 signal 和该请求资源快照传进漏斗");
  }
});

test("resolver fingerprint change marks handle stale without a new request", async () => {
  const gate = new RenderRequestGate((target) => target.currentKey);
  const target = { currentKey: "key-a" };
  const deferred = createDeferred();
  let current = null;
  const request = gate.run(target, "key-a", async (handle) => {
    await deferred.promise;
    current = handle.isCurrent();
  });
  target.currentKey = "key-b";
  assert.equal(gate.pendingKey(target), "key-a");
  deferred.resolve();
  await request;
  assert.equal(current, false);
});

test("same key on different targets is not shared", async () => {
  const gate = new RenderRequestGate(() => "key-a");
  const targetA = {};
  const targetB = {};
  const deferredA = createDeferred();
  const deferredB = createDeferred();
  let jobCount = 0;
  const first = gate.run(targetA, "key-a", () => {
    jobCount += 1;
    return deferredA.promise;
  });
  const second = gate.run(targetB, "key-a", () => {
    jobCount += 1;
    return deferredB.promise;
  });
  assert.notEqual(first, second);
  assert.equal(jobCount, 2);
  assert.equal(gate.pendingKey(targetA), "key-a");
  assert.equal(gate.pendingKey(targetB), "key-a");
  deferredA.resolve();
  deferredB.resolve();
  await Promise.all([first, second]);
});

test("resolver throw is treated as stale instead of escaping", async () => {
  const gate = new RenderRequestGate(() => {
    throw new Error("resolver failed");
  });
  const target = {};
  let current = null;
  await gate.run(target, "key-a", (handle) => {
    current = handle.isCurrent();
  });
  assert.equal(current, false);
});

test("stale old rejection does not clear the newer request", async () => {
  const gate = new RenderRequestGate((target) => target.currentKey);
  const target = { currentKey: "key-a" };
  const firstDeferred = createDeferred();
  const first = gate.run(target, "key-a", () => firstDeferred.promise);
  target.currentKey = "key-b";
  const secondDeferred = createDeferred();
  let secondCurrent = null;
  const second = gate.run(target, "key-b", async (handle) => {
    await secondDeferred.promise;
    secondCurrent = handle.isCurrent();
  });
  firstDeferred.reject(new Error("stale failure"));
  await assert.rejects(first, /stale failure/);
  assert.equal(gate.pendingKey(target), "key-b");
  secondDeferred.resolve();
  await second;
  assert.equal(secondCurrent, true);
});

test("inline baseline accepts nonnegative points and diagnoses malformed queries", () => {
  for (const [value, points] of [["13pt", 13], [" 12.5pt ", 12.5], ["+0.75pt", .75], ["0pt", 0]]) {
    assert.equal(parseInlineBaselineQuery([{value}]), points, value);
  }
  for (const [query, reason] of [
    [{value:"12pt"}, /must be an array/], [[], /is empty/], [[null], /must be an object/],
    [[{value:12}], /string value/], [[{}], /string value/],
    [[{value:"9".repeat(400) + "pt"}], /is not finite/], [[{value:"-1pt"}], /must not be negative/],
    ...["12.5px", "12ptx", "Infinitypt"].map(value => [[{value}], /must use the pt unit/]),
  ]) assert.throws(() => parseInlineBaselineQuery(query), reason, JSON.stringify(query));
});

test("index wiring gates render jobs with the request gate", async () => {
  const source = await readFile(
    new URL("../../src/index.ts", import.meta.url),
    "utf8",
  );
  assert.match(source, /new RenderRequestGate<RenderAttempt>/);
  assert.match(source, /render_gate\.invalidate\(element\)/);
  assert.match(source, /render_gate\.run\(element, gateKey, \(request\) =>/);
  // Both displays use one revision gate; unknown dependencies never use the shared base key.
  assert.match(source, /awaiting-dependencies:\$\{\+\+unkeyed_render_sequence\}/);
  assert.match(source, /active_render_requests\.set\(element, request\)/);
  for (const display of ["block", "inline"]) {
    assert.ok(source.includes(`start_formula_render(element, "${display}", resolved, options, render_${display}_request)`));
  }
  assert.match(source, /return render\(element, request, ready, resolved, options, indexedSource\);/);
  const currentChecks = source.match(/request\.isCurrent\(\)/g) ?? [];
  assert.ok(
    currentChecks.length >= 10,
    `expected at least ten current checks, received ${currentChecks.length}`,
  );
});

test("index wiring converts the worker baseline and keeps cleanup paths", async () => {
  const source = await readFile(
    new URL("../../src/index.ts", import.meta.url),
    "utf8",
  );
  assert.doesNotMatch(source, /parseInlineBaselineQuery/);
  assert.doesNotMatch(source, /value\.slice\(0, -2\)/);
  assert.match(source, /run_compile\(template, "inline", !is_raw_typst, is_raw_typst \? "raw" : "math", signal, snapshot\?\.resources,packageRoute\)/);
  assert.match(source, /compiled\.inlineBaselineEm \* blockPresentationUnitsPerEm/);
  assert.match(
    source,
    /apply_inline_svg_size\(svgElem, is_raw_typst, baseline_position_pt\)/,
  );
  // 编译收敛为单一漏斗（run_compile），块级/行内/预览都经它。
  const serviceCalls = source.match(/compile_service\.compileSvg\(/g) ?? [];
  assert.equal(serviceCalls.length, 1);
  const failurePresentations =
    source.match(/presentInfrastructureFailure\(/g) ?? [];
  assert.equal(failurePresentations.length, 2);
  const renderRegion=source.slice(source.indexOf('const start_formula_render ='),source.indexOf('const render_inline_once ='));
  const rethrows = renderRegion.match(/throw error;/g) ?? [];
  // 两处呈现、调度重排及可取消预处理均保留非取消错误。
  assert.equal(rethrows.length, 4);
});
