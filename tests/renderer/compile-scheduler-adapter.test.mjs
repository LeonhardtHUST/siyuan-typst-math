import assert from "node:assert/strict";
import test from "node:test";
import {
  CompileSchedulerAdapterError,
  createCompileSchedulerAdapter,
} from "../../src/renderer/compile-scheduler-adapter.ts";
import { measureTypstCompileOutput } from "../../src/typst/worker-service.ts";

function createDeferred() {
  let resolveOutcome;
  let rejectOutcome;
  const promise = new Promise((resolve, reject) => {
    resolveOutcome = resolve;
    rejectOutcome = reject;
  });
  return { promise, resolve: resolveOutcome, reject: rejectOutcome };
}

async function flushMicrotasks(runs = 12) {
  for (let index = 0; index < runs; index += 1) await Promise.resolve();
}

function envelope(value, bytes = value.length) {
  return { value, bytes };
}

/**
 * 手工延迟执行器：对齐真实 worker compile 入口的 signal 语义，但不启动 Worker/WASM。
 * 调用方明确决定何时完成，便于观察排队、共享、取消和迟到结果。
 */
function createManualExecutor() {
  const calls = [];
  return {
    calls,
    execute(signal) {
      const deferred = createDeferred();
      const call = { signal, deferred, aborted: false };
      if (signal.aborted) call.aborted = true;
      else signal.addEventListener("abort", () => { call.aborted = true; }, { once: true });
      calls.push(call);
      return deferred.promise;
    },
  };
}

function createAdapter(options = {}) {
  return createCompileSchedulerAdapter({ now: () => 0, ...options });
}

function request(target, overrides) {
  return {
    target,
    revision: 1,
    key: "key-a",
    source: "source-a",
    priority: "visible",
    ...overrides,
  };
}

test("gate revision supersedes the old key and never attaches its result to the new key", async () => {
  const backend = createManualExecutor();
  const adapter = createAdapter();
  const target = {};

  const old = adapter.compile(request(target, {
    revision: 1, key: "old-key", source: "old-source", execute: backend.execute,
  }));
  await flushMicrotasks();
  assert.equal(backend.calls.length, 1);
  assert.equal(backend.calls[0].signal.aborted, false);

  const fresh = adapter.compile(request(target, {
    revision: 2, key: "new-key", source: "new-source", execute: backend.execute,
  }));
  const oldOutcome = await old;
  assert.equal(oldOutcome.status, "superseded");
  assert.equal(oldOutcome.reason, "newer-revision");
  assert.equal(backend.calls[0].aborted, true, "the stale job must stop when its last subscriber is superseded");

  backend.calls[0].deferred.resolve(envelope("old-result"));
  await flushMicrotasks();
  assert.equal(backend.calls.length, 2);
  assert.equal(backend.calls[1].signal.aborted, false);
  backend.calls[1].deferred.resolve(envelope("new-result"));

  const freshOutcome = await fresh;
  assert.equal(freshOutcome.status, "success");
  assert.equal(freshOutcome.result, "new-result");
  assert.equal(freshOutcome.jobId, 2);
  assert.notEqual(freshOutcome.jobId, oldOutcome.jobId);
});

test("stale revision and same-revision key conflicts never reach the executor", async () => {
  const backend = createManualExecutor();
  const adapter = createAdapter();
  const target = {};

  const current = adapter.compile(request(target, {
    revision: 2, key: "current-key", source: "current-source", execute: backend.execute,
  }));
  await flushMicrotasks();
  assert.equal(backend.calls.length, 1);

  const stale = await adapter.compile(request(target, {
    revision: 1, key: "stale-key", source: "stale-source", execute: backend.execute,
  }));
  assert.equal(stale.status, "superseded");
  assert.equal(stale.reason, "revision");
  assert.equal(stale.jobId, null);

  const conflict = await adapter.compile(request(target, {
    revision: 2, key: "other-key", source: "other-source", execute: backend.execute,
  }));
  assert.equal(conflict.status, "superseded");
  assert.equal(conflict.reason, "revision-key-conflict");
  assert.equal(backend.calls.length, 1, "rejected revisions must not start a second compile");

  backend.calls[0].deferred.resolve(envelope("current-result"));
  const currentOutcome = await current;
  assert.equal(currentOutcome.status, "success");
  assert.equal(currentOutcome.result, "current-result");
});

test("same key and source across nodes shares one execution and keeps cancellation isolated", async () => {
  const backend = createManualExecutor();
  const ignored = createManualExecutor();
  const adapter = createAdapter();
  const first = {};
  const second = {};
  const firstAbort = new AbortController();

  const sharedA = adapter.compile(request(first, {
    key: "shared-key", source: "shared-source", execute: backend.execute,
  }), firstAbort.signal);
  const sharedB = adapter.compile(request(second, {
    key: "shared-key", source: "shared-source", execute: ignored.execute,
  }));
  await flushMicrotasks();
  assert.equal(backend.calls.length, 1, "same key/source across nodes must execute once");
  assert.equal(ignored.calls.length, 0, "only the first registered executor runs a shared job");
  assert.equal(adapter.counts.subscriptions, 2);

  firstAbort.abort();
  const outcomeA = await sharedA;
  assert.equal(outcomeA.status, "cancelled");
  assert.equal(outcomeA.reason, "caller-aborted");
  assert.equal(backend.calls[0].aborted, false, "one subscriber leaving must not abort the shared job");
  assert.equal(adapter.counts.subscriptions, 1);

  backend.calls[0].deferred.resolve(envelope("shared-svg"));
  const outcomeB = await sharedB;
  assert.equal(outcomeB.status, "success");
  assert.equal(outcomeB.result, "shared-svg");
  assert.equal(backend.calls.length, 1);
});

test("same consumer, revision and key are idempotent instead of starting a second compile", async () => {
  const backend = createManualExecutor();
  const adapter = createAdapter();
  const target = {};

  const first = adapter.compile(request(target, {
    revision: 1, key: "same-key", source: "same-source", execute: backend.execute,
  }));
  const retry = adapter.compile(request(target, {
    revision: 1, key: "same-key", source: "same-source", execute: backend.execute,
  }));
  await flushMicrotasks();
  assert.equal(backend.calls.length, 1);
  assert.equal(adapter.counts.subscriptions, 1, "duplicate requests share one subscriber record");

  backend.calls[0].deferred.resolve(envelope("same-result"));
  const [firstOutcome, retryOutcome] = await Promise.all([first, retry]);
  assert.equal(firstOutcome.status, "success");
  assert.equal(retryOutcome.status, "success");
  assert.equal(firstOutcome.result, "same-result");
  assert.equal(retryOutcome.result, "same-result");
  assert.equal(backend.calls.length, 1);
});

test("aborting the last subscriber aborts the real worker execution", async () => {
  const backend = createManualExecutor();
  const adapter = createAdapter();
  const abort = new AbortController();

  const pending = adapter.compile(request({}, {
    key: "solo-key", source: "solo-source", execute: backend.execute,
  }), abort.signal);
  await flushMicrotasks();
  assert.equal(backend.calls.length, 1);

  abort.abort();
  const outcome = await pending;
  assert.equal(outcome.status, "cancelled");
  assert.equal(outcome.reason, "caller-aborted");
  assert.equal(backend.calls[0].aborted, true);
  assert.equal(adapter.counts.subscriptions, 0);

  // 执行器忽略 abort 的迟到结果也必须被调度器丢弃。
  backend.calls[0].deferred.resolve(envelope("late-result"));
  await flushMicrotasks();
  assert.deepEqual(adapter.counts, { generation: 1, queued: 0, active: 0, subscriptions: 0 });
});

test("execution failure is rethrown unchanged and the next queued job still runs", async () => {
  const backend = createManualExecutor();
  const adapter = createAdapter();
  const failure = new Error("worker transport failed");

  const failed = adapter.compile(request({}, {
    key: "failing-key", source: "failing-source", execute: backend.execute,
  }));
  await flushMicrotasks();
  backend.calls[0].deferred.reject(failure);
  await assert.rejects(failed, (error) => error === failure);

  const following = adapter.compile(request({}, {
    key: "following-key", source: "following-source", execute: backend.execute,
  }));
  await flushMicrotasks();
  assert.equal(backend.calls.length, 2);
  backend.calls[1].deferred.resolve(envelope("following-result"));
  const outcome = await following;
  assert.equal(outcome.status, "success");
  assert.equal(outcome.result, "following-result");
});

test("every waiter on a shared job receives the original execution failure", async () => {
  const backend = createManualExecutor();
  const adapter = createAdapter();
  const first = request({}, { execute: backend.execute });
  const original = new Error("shared worker transport failed");
  const waiters = [adapter.compile(first), adapter.compile({ ...first }),
    adapter.compile({ ...first, target: {} })];
  const settled = Promise.allSettled(waiters);
  await flushMicrotasks();
  assert.equal(backend.calls.length, 1);
  backend.calls[0].deferred.reject(original);
  for (const outcome of await settled) {
    assert.equal(outcome.status, "rejected");
    assert.equal(outcome.reason, original);
  }
});

test("the original rejection may be undefined", async () => {
  const adapter = createAdapter();
  const [outcome] = await Promise.allSettled([
    adapter.compile(request({}, { execute: () => Promise.reject(undefined) })),
  ]);
  assert.equal(outcome.status, "rejected");
  assert.equal(outcome.reason, undefined);
});

test("late rejection after the last cancellation leaves no per-job records", async () => {
  const backend = createManualExecutor();
  const adapter = createAdapter();
  const abort = new AbortController();
  const pending = adapter.compile(request({}, { execute: backend.execute }), abort.signal);
  await flushMicrotasks();
  abort.abort();
  assert.equal((await pending).status, "cancelled");
  backend.calls[0].deferred.reject(new Error("late cancelled worker"));
  await flushMicrotasks();
  assert.equal(adapter.counts.active, 0);
  assert.equal(adapter.executions.size, 0);
  assert.equal(adapter.counts.active, 0);
  assert.equal(adapter.counts.subscriptions, 0);
});

test("dispose settles pending subscriptions, aborts the active execution and refuses new work", async () => {
  const backend = createManualExecutor();
  const adapter = createAdapter();
  const activeTarget = {};
  const queuedTarget = {};

  const active = adapter.compile(request(activeTarget, {
    revision: 1, key: "active-key", source: "active-source", execute: backend.execute,
  }));
  const queued = adapter.compile(request(queuedTarget, {
    revision: 1, key: "queued-key", source: "queued-source", execute: backend.execute,
  }));
  await flushMicrotasks();
  assert.equal(backend.calls.length, 1);
  assert.equal(adapter.counts.queued, 1);

  adapter.dispose();
  assert.equal(backend.calls[0].aborted, true);
  assert.equal((await active).status, "cancelled");
  assert.equal((await queued).status, "cancelled");
  assert.equal((await active).reason, "disposed");
  assert.equal((await queued).reason, "disposed");
  assert.equal(adapter.counts.subscriptions, 0);
  assert.equal(adapter.counts.queued, 0);

  const refused = await adapter.compile(request({}, {
    key: "late-key", source: "late-source", execute: backend.execute,
  }));
  assert.equal(refused.status, "cancelled");
  assert.equal(refused.reason, "disposed");
  assert.equal(backend.calls.length, 1, "disposed adapter must not call the executor again");

  backend.calls[0].deferred.resolve(envelope("late-result"));
  await flushMicrotasks();
  assert.equal(adapter.counts.active, 0);
});

test("released temporary targets do not accumulate scheduler records or ID markers", async () => {
  const adapter = createAdapter();
  for (let i = 0; i < 1_000; i++) {
    const target = {};
    const result = await adapter.compile(request(target, { execute: () => envelope("image") }));
    assert.equal(result.status, "success");
    assert.equal(adapter.releaseConsumer(target), true);
  }
  assert.equal(adapter.scheduler.consumers.size, 0);
  assert.equal(adapter.scheduler.releasedConsumers.size, 0);
  assert.equal(adapter.counts.subscriptions, 0);
});

test("a synchronous release during supersession cannot queue a request for the retired target ID", async () => {
  const adapter = createAdapter();
  const target = {};
  const first = adapter.compile(request(target, {
    execute(signal) {
      return new Promise(resolve => signal.addEventListener("abort", () => {
        adapter.releaseConsumer(target);
        resolve(envelope("late"));
      }, { once: true }));
    },
  }));
  await flushMicrotasks();
  const second = await adapter.compile(request(target, { revision: 2, execute: () => envelope("unexpected") }));
  assert.equal((await first).status, "superseded");
  assert.equal(second.status, "superseded");
  assert.equal(second.reason, "consumer-released");
  assert.equal(adapter.counts.queued, 0);
  assert.equal(adapter.scheduler.releasedConsumers.size, 0);
});

test("releaseConsumer cancels only that node and assigns it a fresh consumer afterwards", async () => {
  const backend = createManualExecutor();
  const adapter = createAdapter();
  const released = {};
  const survivor = {};

  const first = adapter.compile(request(released, {
    key: "shared-key", source: "shared-source", execute: backend.execute,
  }));
  const second = adapter.compile(request(survivor, {
    key: "shared-key", source: "shared-source", execute: backend.execute,
  }));
  await flushMicrotasks();
  assert.equal(backend.calls.length, 1);

  assert.equal(adapter.releaseConsumer(released), true);
  assert.equal(adapter.releaseConsumer(released), false);
  assert.equal(adapter.releaseConsumer({}), false);
  const firstOutcome = await first;
  assert.equal(firstOutcome.status, "cancelled");
  assert.equal(firstOutcome.reason, "consumer-released");
  assert.equal(backend.calls[0].aborted, false, "the surviving subscriber keeps the shared job alive");

  backend.calls[0].deferred.resolve(envelope("shared-result"));
  const secondOutcome = await second;
  assert.equal(secondOutcome.status, "success");

  const afterRelease = adapter.compile(request(released, {
    revision: 7, key: "after-release", source: "after-release-source", execute: backend.execute,
  }));
  await flushMicrotasks();
  assert.equal(backend.calls.length, 2, "a released node must be able to compile under a new consumer");
  backend.calls[1].deferred.resolve(envelope("after-release-result"));
  const afterOutcome = await afterRelease;
  assert.equal(afterOutcome.status, "success");
  assert.equal(afterOutcome.result, "after-release-result");
});

test("reset invalidates the old generation, cancels queued work and keeps the new generation usable", async () => {
  const backend = createManualExecutor();
  const adapter = createAdapter();
  const activeTarget = {};
  const queuedTarget = {};

  const active = adapter.compile(request(activeTarget, {
    revision: 1, key: "active-key", source: "active-source", execute: backend.execute,
  }));
  const queued = adapter.compile(request(queuedTarget, {
    revision: 1, key: "queued-key", source: "queued-source", execute: backend.execute,
  }));
  await flushMicrotasks();
  assert.equal(adapter.generation, 1);

  adapter.reset("worker-restart");
  assert.equal(adapter.generation, 2);
  assert.equal(backend.calls[0].aborted, true);
  assert.equal((await active).reason, "worker-restart");
  assert.equal((await queued).reason, "worker-restart");
  // 旧的执行器不会因 reset 而消失；让它结束，调度器才会释放活动槽位。
  backend.calls[0].deferred.resolve(envelope("stale-result"));
  await flushMicrotasks();

  const stale = await adapter.compile(request({}, {
    generation: 1, key: "stale-generation", source: "stale-generation", execute: backend.execute,
  }));
  assert.equal(stale.status, "superseded");
  assert.equal(stale.reason, "generation");
  assert.equal(backend.calls.length, 1);

  const fresh = adapter.compile(request({}, {
    generation: 2, key: "fresh-generation", source: "fresh-generation", execute: backend.execute,
  }));
  await flushMicrotasks();
  assert.equal(backend.calls.length, 2);
  backend.calls[1].deferred.resolve(envelope("fresh-result"));
  const freshOutcome = await fresh;
  assert.equal(freshOutcome.status, "success");
  assert.equal(freshOutcome.result, "fresh-result");
});

test("a pre-reset success is dropped instead of committing to the new generation", async () => {
  const backend = createManualExecutor();
  const adapter = createAdapter();
  const active = adapter.compile(request({}, {
    revision: 1, key: "stale-key", source: "stale-source", execute: backend.execute,
  }));
  await flushMicrotasks();
  assert.equal(backend.calls.length, 1);
  adapter.reset("worker-session-initialization-failed");
  assert.equal(adapter.generation, 2);
  // 旧执行器迟到成功：只能以旧代际的取消返回，不能作为 success 提交给调用方。
  backend.calls[0].deferred.resolve(envelope("stale-success"));
  await flushMicrotasks();
  const outcome = await active;
  assert.equal(outcome.status, "cancelled");
  assert.equal(outcome.reason, "worker-session-initialization-failed");
  assert.equal(outcome.generation, 1);
  assert.notEqual(outcome.status, "success");
  assert.equal(adapter.counts.active, 0);

  // 新代际照常提交自己的结果。
  const fresh = adapter.compile(request({}, {
    generation: 2, key: "fresh-key", source: "fresh-source", execute: backend.execute,
  }));
  await flushMicrotasks();
  assert.equal(backend.calls.length, 2);
  backend.calls[1].deferred.resolve(envelope("fresh-success"));
  const freshOutcome = await fresh;
  assert.equal(freshOutcome.status, "success");
  assert.equal(freshOutcome.result, "fresh-success");
  assert.equal(freshOutcome.generation, 2);
});

test("a TypstCompileService-shaped double proves the injectable executor entry", async () => {
  const calls = [];
  const service = {
    compileSvg(compileRequest, signal) {
      const deferred = createDeferred();
      const call = { request: compileRequest, signal, deferred };
      calls.push(call);
      if (signal !== undefined) {
        const onAbort = () => deferred.resolve({ kind: "cancelled" });
        if (signal.aborted) onAbort();
        else signal.addEventListener("abort", onAbort, { once: true });
      }
      return deferred.promise;
    },
  };
  const adapter = createAdapter({ measureOutput: () => 24 });
  const target = {};

  const compiling = adapter.compile(request(target, {
    revision: 1,
    key: "service-key",
    source: "prepared program",
    execute: (signal) => service.compileSvg({
      source: "prepared program",
      display: "inline",
      baseline: true,
    }, signal),
  }));
  await flushMicrotasks();
  assert.equal(calls.length, 1);
  assert.deepEqual(calls[0].request, {
    source: "prepared program",
    display: "inline",
    baseline: true,
  });
  calls[0].deferred.resolve({ kind: "success", svg: "<svg/>", inlineBaselineEm: 0.5 });
  const success = await compiling;
  assert.equal(success.status, "success");
  assert.equal(success.result.kind, "success");
  assert.equal(success.bytes, 24);

  const abort = new AbortController();
  const cancelled = adapter.compile(request({}, {
    revision: 1,
    key: "service-cancel-key",
    source: "prepared program",
    execute: (signal) => service.compileSvg({
      source: "prepared program",
      display: "block",
      baseline: false,
    }, signal),
  }), abort.signal);
  await flushMicrotasks();
  abort.abort();
  const cancelledOutcome = await cancelled;
  assert.equal(cancelledOutcome.status, "cancelled");
  assert.equal(cancelledOutcome.reason, "caller-aborted");
  assert.equal(calls[1].signal.aborted, true);
});

test("adapter validates targets, executors and scheduler rejections", async () => {
  const adapter = createAdapter({ maxSourceBytes: 4 });
  const backend = createManualExecutor();

  await assert.rejects(
    adapter.compile({ target: null, revision: 1, key: "k", source: "s", execute: backend.execute }),
    /request\.target/,
  );
  await assert.rejects(
    adapter.compile({ target: {}, revision: 1, key: "k", source: "s", execute: "not-a-function" }),
    /request\.execute/,
  );
  await assert.rejects(
    adapter.compile({ target: {}, revision: -1, key: "k", source: "s", execute: backend.execute }),
    (error) => error instanceof CompileSchedulerAdapterError && error.code === "invalid-request",
  );
  await assert.rejects(
    adapter.compile({ target: {}, revision: 1, key: "k", source: "s", priority: "urgent", execute: backend.execute }),
    (error) => error instanceof CompileSchedulerAdapterError && error.code === "invalid-request",
  );
  await assert.rejects(
    adapter.compile({ target: {}, revision: 1, key: "k", source: "too-long", execute: backend.execute }),
    (error) => error instanceof CompileSchedulerAdapterError && error.code === "source-too-large",
  );
  assert.equal(backend.calls.length, 0);
  adapter.dispose();
});

test("a live key cannot be reused for a different source", async () => {
  const backend = createManualExecutor();
  const adapter = createAdapter();
  const target = {};

  const live = adapter.compile(request(target, {
    key: "shared-key", source: "first-source", execute: backend.execute,
  }));
  await flushMicrotasks();
  assert.equal(backend.calls.length, 1);

  await assert.rejects(
    adapter.compile(request({}, {
      key: "shared-key", source: "second-source", execute: backend.execute,
    })),
    (error) => error instanceof CompileSchedulerAdapterError && error.code === "key-source-mismatch",
  );
  assert.equal(backend.calls.length, 1, "a mismatched source must not start a second execution");

  backend.calls[0].deferred.resolve(envelope("first-result"));
  assert.equal((await live).status, "success");
  adapter.dispose();
});

test("the production measure contract budgets success SVG UTF-8 bytes only", async () => {
  const svg = "<svg>✓</svg>";
  assert.equal(
    measureTypstCompileOutput({ kind: "success", svg, inlineBaselineEm: null }),
    Buffer.byteLength(svg, "utf8"),
    "success SVG is measured in UTF-8 bytes, not UTF-16 code units",
  );
  assert.notEqual(Buffer.byteLength(svg, "utf8"), svg.length);
  assert.equal(
    measureTypstCompileOutput({ kind: "compile-error", outcome: { status: "compile-error" } }),
    0,
    "diagnostics are not successful output",
  );
  assert.equal(measureTypstCompileOutput({ kind: "cancelled" }), 0);

  const calls = [];
  const service = {
    compileSvg(compileRequest, signal) {
      const deferred = createDeferred();
      calls.push({ request: compileRequest, signal, deferred });
      return deferred.promise;
    },
  };
  const adapter = createAdapter({ measureOutput: measureTypstCompileOutput });
  const pending = adapter.compile(request({}, {
    key: "measured-svg-key",
    source: "prepared program",
    execute: (signal) => service.compileSvg({
      source: "prepared program",
      display: "block",
      baseline: false,
    }, signal),
  }));
  await flushMicrotasks();
  assert.equal(calls.length, 1);
  calls[0].deferred.resolve({ kind: "success", svg, inlineBaselineEm: null });
  const outcome = await pending;
  assert.equal(outcome.status, "success");
  assert.equal(outcome.bytes, Buffer.byteLength(svg, "utf8"));
  adapter.dispose();
});

test("a queued export starts within three aging levels under continuous visible work", async () => {
  const clock = { value: 0 };
  const calls = [];
  const executeFor = (key) => (signal) => {
    const deferred = createDeferred();
    calls.push({ key, signal, deferred });
    return deferred.promise;
  };
  const adapter = createAdapter({
    now: () => clock.value,
    agingMs: 1000,
    measureOutput: measureTypstCompileOutput,
  });
  const active = adapter.compile(request({}, {
    revision: 1,
    key: "visible-active",
    source: "visible-active",
    priority: "visible",
    execute: executeFor("visible-active"),
  }));
  await flushMicrotasks();
  assert.deepEqual(calls.map((call) => call.key), ["visible-active"]);

  const exported = adapter.compile(request({}, {
    revision: 1,
    key: "export-queued",
    source: "export-queued",
    priority: "export",
    execute: executeFor("export-queued"),
  }));
  for (let index = 0; index < 5; index += 1) {
    const priority = index % 2 === 0 ? "visible" : "edit";
    adapter.compile(request({}, {
      revision: 1,
      key: `${priority}-${index}`,
      source: `${priority}-${index}`,
      priority,
      execute: executeFor(`${priority}-${index}`),
    }));
  }
  await flushMicrotasks();
  assert.equal(calls.length, 1, "only the active job may execute while edit/visible work accumulates");

  // 持续 edit/visible 队列：aging 边界到期后仍有新鲜的最高优先级 edit 任务入队。
  clock.value = 3000;
  adapter.compile(request({}, {
    revision: 1,
    key: "edit-fresh",
    source: "edit-fresh",
    priority: "edit",
    execute: executeFor("edit-fresh"),
  }));
  assert.equal(calls.length, 1);

  calls[0].deferred.resolve({ kind: "success", svg: "active", inlineBaselineEm: null });
  assert.equal((await active).status, "success");
  await flushMicrotasks();
  assert.deepEqual(
    calls.map((call) => call.key),
    ["visible-active", "export-queued"],
    "export reaches effective rank 0 at 3 x agingMs and overtakes newer edit/visible work",
  );

  calls[1].deferred.resolve({ kind: "success", svg: "export", inlineBaselineEm: null });
  assert.equal((await exported).status, "success");
  adapter.dispose();
});

test("queue, byte and measurement limits fail closed with their scheduler codes", async () => {
  const pendingExecution = () => new Promise(() => {});

  const jobsLimited = createAdapter({ maxQueuedJobs: 1, measureOutput: measureTypstCompileOutput });
  const active = jobsLimited.compile(request({}, {
    revision: 1, key: "active", source: "a", priority: "visible", execute: pendingExecution,
  }));
  await flushMicrotasks();
  const queued = jobsLimited.compile(request({}, {
    revision: 1, key: "queued", source: "q", priority: "visible", execute: pendingExecution,
  }));
  await flushMicrotasks();
  assert.equal(jobsLimited.counts.queued, 1);
  await assert.rejects(
    jobsLimited.compile(request({}, {
      revision: 1, key: "overflow", source: "o", priority: "export", execute: pendingExecution,
    })),
    (error) => error instanceof CompileSchedulerAdapterError && error.code === "queue-full",
  );
  jobsLimited.dispose();
  assert.equal((await active).reason, "disposed");
  assert.equal((await queued).reason, "disposed");

  const bytesLimited = createAdapter({ maxQueuedBytes: 8, measureOutput: measureTypstCompileOutput });
  bytesLimited.compile(request({}, {
    revision: 1, key: "active", source: "a", priority: "visible", execute: pendingExecution,
  }));
  await flushMicrotasks();
  await assert.rejects(
    bytesLimited.compile(request({}, {
      revision: 1, key: "long-key", source: "too-many-bytes", priority: "visible", execute: pendingExecution,
    })),
    (error) => error instanceof CompileSchedulerAdapterError && error.code === "queued-bytes-full",
  );
  bytesLimited.dispose();

  const measured = createAdapter({ measureOutput: () => Number.NaN });
  await assert.rejects(
    measured.compile(request({}, {
      key: "measured",
      source: "s",
      execute: () => ({ kind: "success", svg: "<svg/>", inlineBaselineEm: null }),
    })),
    (error) => error instanceof CompileSchedulerAdapterError && error.code === "measurement-failed",
  );
  measured.dispose();

  const unmeasured = createAdapter();
  await assert.rejects(
    unmeasured.compile(request({}, {
      key: "unmeasured",
      source: "s",
      execute: () => ({ kind: "success", svg: "<svg/>" }),
    })),
    (error) => error instanceof CompileSchedulerAdapterError && error.code === "unmeasured-output",
  );
  unmeasured.dispose();
});

test("compile-error results consume no success output budget", async () => {
  const calls = [];
  const service = {
    compileSvg(compileRequest, signal) {
      const deferred = createDeferred();
      calls.push({ request: compileRequest, signal, deferred });
      return deferred.promise;
    },
  };
  // 预算只有 4 字节：compile-error 若被误算成成功输出就会直接失败。
  const diagnosticAdapter = createAdapter({
    measureOutput: measureTypstCompileOutput,
    maxOutputBytes: 4,
  });
  const pending = diagnosticAdapter.compile(request({}, {
    key: "diagnostic-key",
    source: "prepared program",
    execute: (signal) => service.compileSvg({
      source: "prepared program",
      display: "block",
      baseline: false,
    }, signal),
  }));
  await flushMicrotasks();
  calls[0].deferred.resolve({ kind: "compile-error", outcome: { status: "compile-error" } });
  const outcome = await pending;
  assert.equal(outcome.status, "success");
  assert.equal(outcome.result.kind, "compile-error");
  assert.equal(outcome.bytes, 0);
  diagnosticAdapter.dispose();

  // 同样的 4 字节预算对真实 success SVG 生效，证明上面的 0 不是预算被跳过。
  const svgAdapter = createAdapter({ measureOutput: measureTypstCompileOutput, maxOutputBytes: 4 });
  await assert.rejects(
    svgAdapter.compile(request({}, {
      key: "oversized-svg-key",
      source: "prepared program",
      execute: async () => ({ kind: "success", svg: "<svg/>", inlineBaselineEm: null }),
    })),
    (error) => error instanceof CompileSchedulerAdapterError && error.code === "output-too-large",
  );
  svgAdapter.dispose();
});
