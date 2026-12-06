import assert from "node:assert/strict";
import test from "node:test";
import { CompileScheduler } from "../../src/renderer/scheduler.ts";

function createClock(start = 0) {
  let value = start;
  return {
    now: () => value,
    advance(amount) {
      value += amount;
    },
    set(next) {
      value = next;
    },
  };
}

function createDeferred() {
  let resolveOutcome;
  let rejectOutcome;
  const promise = new Promise((resolve, reject) => {
    resolveOutcome = resolve;
    rejectOutcome = reject;
  });
  return { promise, resolve: resolveOutcome, reject: rejectOutcome };
}

async function flushMicrotasks(runs = 8) {
  for (let index = 0; index < runs; index += 1) await Promise.resolve();
}

function createManualBackend() {
  const calls = [];
  return {
    calls,
    execute(job, signal) {
      const deferred = createDeferred();
      calls.push({ job, signal, deferred });
      return deferred.promise;
    },
    resolve(index, payload) {
      calls[index].deferred.resolve(payload);
    },
    reject(index, error) {
      calls[index].deferred.reject(error);
    },
  };
}

function envelope(value, bytes = 1) {
  return { value, bytes };
}

function baseRequest(overrides = {}) {
  return {
    consumerId: "consumer-a",
    revision: 1,
    key: "key-a",
    source: "source-a",
    priority: "visible",
    ...overrides,
  };
}

function createScheduler(backend, options = {}) {
  return new CompileScheduler({ execute: backend.execute, now: () => 0, ...options });
}

async function activateBlocker(backend, scheduler) {
  const blocker = scheduler.request(baseRequest({ consumerId: "blocker", key: "blocker", source: "blocker", priority: "edit" }));
  await flushMicrotasks();
  assert.equal(backend.calls.length, 1);
  return blocker;
}

test("runs one execution at a time and keeps FIFO within one priority", async () => {
  const backend = createManualBackend();
  const scheduler = createScheduler(backend);
  const first = scheduler.request(baseRequest({ consumerId: "one", key: "first", source: "first", priority: "edit" }));
  const second = scheduler.request(baseRequest({ consumerId: "two", key: "second", source: "second", priority: "edit" }));
  await flushMicrotasks();
  assert.equal(backend.calls.length, 1);
  assert.equal(backend.calls[0].job.key, "first");
  assert.equal(scheduler.counts.active, 1);
  assert.equal(scheduler.counts.queued, 1);
  backend.resolve(0, envelope("first-svg"));
  assert.equal((await first.promise).status, "success");
  await flushMicrotasks();
  assert.equal(backend.calls.length, 2);
  assert.equal(backend.calls[1].job.key, "second");
  backend.resolve(1, envelope("second-svg"));
  assert.equal((await second.promise).status, "success");
});

test("orders edit before visible before preload before export", async () => {
  const backend = createManualBackend();
  const scheduler = createScheduler(backend);
  const requests = new Map();
  for (const priority of ["export", "preload", "visible", "edit"]) {
    const key = `${priority}-key`;
    requests.set(key, scheduler.request(baseRequest({ consumerId: priority, key, source: priority, priority })));
  }
  await flushMicrotasks();
  const executionOrder = [];
  for (let index = 0; index < 4; index += 1) {
    const call = backend.calls[index];
    assert.ok(call);
    executionOrder.push(call.job.key);
    backend.resolve(index, envelope(call.job.key));
    assert.equal((await requests.get(call.job.key).promise).status, "success");
    await flushMicrotasks();
  }
  assert.deepEqual(executionOrder, ["edit-key", "visible-key", "preload-key", "export-key"]);
});

test("aging lets a waiting export overtake fresh higher-priority work", async () => {
  const clock = createClock();
  const backend = createManualBackend();
  const scheduler = createScheduler(backend, { now: clock.now, agingMs: 1000 });
  const exported = scheduler.request(baseRequest({ consumerId: "export", key: "export-key", source: "export-source", priority: "export" }));
  const firstEdit = scheduler.request(baseRequest({ consumerId: "edit-one", key: "edit-one", source: "edit-one", priority: "edit" }));
  await flushMicrotasks();
  assert.deepEqual(backend.calls.map((call) => call.job.key), ["edit-one"]);
  const secondEdit = scheduler.request(baseRequest({ consumerId: "edit-two", key: "edit-two", source: "edit-two", priority: "edit" }));
  clock.advance(3000);
  const thirdEdit = scheduler.request(baseRequest({ consumerId: "edit-three", key: "edit-three", source: "edit-three", priority: "edit" }));
  backend.resolve(0, envelope("edit-one-svg"));
  assert.equal((await firstEdit.promise).status, "success");
  await flushMicrotasks();
  assert.equal(backend.calls[1].job.key, "export-key");
  backend.resolve(1, envelope("export-svg"));
  assert.equal((await exported.promise).status, "success");
  await flushMicrotasks();
  assert.equal(backend.calls[2].job.key, "edit-two");
  backend.resolve(2, envelope("edit-two-svg"));
  assert.equal((await secondEdit.promise).status, "success");
  await flushMicrotasks();
  assert.equal(backend.calls[3].job.key, "edit-three");
  backend.resolve(3, envelope("edit-three-svg"));
  assert.equal((await thirdEdit.promise).status, "success");
});

test("shares one execution for the same key and source across consumers", async () => {
  const backend = createManualBackend();
  const scheduler = createScheduler(backend);
  const viewer = scheduler.request(baseRequest({ consumerId: "viewer", key: "shared", source: "shared-source", priority: "visible" }));
  const exporter = scheduler.request(baseRequest({ consumerId: "exporter", key: "shared", source: "shared-source", priority: "export" }));
  await flushMicrotasks();
  assert.equal(backend.calls.length, 1);
  assert.equal(backend.calls[0].job.priority, "visible");
  assert.equal(viewer.jobId, exporter.jobId);
  assert.notEqual(viewer.subscriberId, exporter.subscriberId);
  backend.resolve(0, envelope("shared-svg", 12));
  const viewerOutcome = await viewer.promise;
  const exporterOutcome = await exporter.promise;
  assert.equal(viewerOutcome.status, "success");
  assert.equal(exporterOutcome.status, "success");
  assert.equal(viewerOutcome.result, "shared-svg");
  assert.equal(exporterOutcome.result, "shared-svg");
  assert.equal(viewerOutcome.bytes, 12);
  assert.equal(backend.calls.length, 1);
});

test("raises a shared job priority when a better subscriber attaches", async () => {
  const backend = createManualBackend();
  const scheduler = createScheduler(backend);
  const sharedExport = scheduler.request(baseRequest({ consumerId: "export", key: "shared", source: "shared", priority: "export" }));
  const visible = scheduler.request(baseRequest({ consumerId: "visible", key: "other", source: "other", priority: "visible" }));
  const sharedEdit = scheduler.request(baseRequest({ consumerId: "editor", key: "shared", source: "shared", priority: "edit" }));
  await flushMicrotasks();
  assert.equal(backend.calls.length, 1);
  assert.equal(backend.calls[0].job.key, "shared");
  assert.equal(backend.calls[0].job.priority, "edit");
  assert.equal(sharedExport.jobId, sharedEdit.jobId);
  backend.resolve(0, envelope("shared-svg"));
  assert.equal((await sharedExport.promise).status, "success");
  assert.equal((await sharedEdit.promise).status, "success");
  await flushMicrotasks();
  assert.equal(backend.calls[1].job.key, "other");
  backend.resolve(1, envelope("other-svg"));
  assert.equal((await visible.promise).status, "success");
});

test("rejects a key already bound to a different source", async () => {
  const backend = createManualBackend();
  const scheduler = createScheduler(backend);
  const original = scheduler.request(baseRequest({ consumerId: "one", key: "same-key", source: "source-one" }));
  const mismatch = scheduler.request(baseRequest({ consumerId: "two", key: "same-key", source: "source-two" }));
  const outcome = await mismatch.promise;
  assert.equal(outcome.status, "infrastructure-error");
  assert.equal(outcome.code, "key-source-mismatch");
  assert.equal(outcome.jobId, null);
  await flushMicrotasks();
  assert.equal(backend.calls.length, 1);
  assert.equal(backend.calls[0].job.source, "source-one");
  backend.resolve(0, envelope("ok"));
  assert.equal((await original.promise).status, "success");
});

test("rejects a changed source at the same consumer revision", async () => {
  const backend = createManualBackend();
  const scheduler = createScheduler(backend);
  const blocker = await activateBlocker(backend, scheduler);
  const original = scheduler.request(baseRequest({ consumerId: "document", revision: 1, key: "same-key", source: "source-one" }));
  const mismatch = scheduler.request(baseRequest({ consumerId: "document", revision: 1, key: "same-key", source: "source-two" }));
  const mismatchOutcome = await mismatch.promise;
  assert.equal(mismatchOutcome.status, "infrastructure-error");
  assert.equal(mismatchOutcome.code, "key-source-mismatch");
  assert.equal(scheduler.counts.queued, 1);
  backend.resolve(0, envelope("blocker"));
  assert.equal((await blocker.promise).status, "success");
  await flushMicrotasks();
  assert.equal(backend.calls[1].job.source, "source-one");
  backend.resolve(1, envelope("original"));
  assert.equal((await original.promise).status, "success");
});

test("returns the same subscription for an in-flight duplicate", async () => {
  const backend = createManualBackend();
  const scheduler = createScheduler(backend);
  const request = baseRequest({ consumerId: "same", key: "same", source: "same", priority: "export" });
  const first = scheduler.request(request);
  const duplicate = scheduler.request({ ...request, priority: "edit" });
  assert.equal(duplicate, first);
  assert.equal(scheduler.counts.queued, 1);
  assert.equal(scheduler.counts.subscriptions, 1);
  await flushMicrotasks();
  assert.equal(backend.calls.length, 1);
  assert.equal(backend.calls[0].job.priority, "edit");
  backend.resolve(0, envelope("same-svg"));
  assert.equal((await first.promise).status, "success");
});

test("accepts a retry of the same revision after the first attempt settled", async () => {
  const backend = createManualBackend();
  const scheduler = createScheduler(backend);
  const request = baseRequest({ consumerId: "retry", key: "retry-key", source: "retry-source" });
  const first = scheduler.request(request);
  await flushMicrotasks();
  backend.resolve(0, envelope("first"));
  assert.equal((await first.promise).status, "success");
  await flushMicrotasks();
  const retry = scheduler.request(request);
  assert.notEqual(retry.subscriberId, first.subscriberId);
  assert.notEqual(retry.jobId, first.jobId);
  await flushMicrotasks();
  assert.equal(backend.calls.length, 2);
  backend.resolve(1, envelope("second"));
  assert.equal((await retry.promise).status, "success");
});

test("supersedes an older revision of the same consumer", async () => {
  const backend = createManualBackend();
  const scheduler = createScheduler(backend);
  const blocker = await activateBlocker(backend, scheduler);
  const previous = scheduler.request(baseRequest({ consumerId: "document", revision: 1, key: "old", source: "old" }));
  const next = scheduler.request(baseRequest({ consumerId: "document", revision: 2, key: "new", source: "new" }));
  const previousOutcome = await previous.promise;
  assert.equal(previousOutcome.status, "superseded");
  assert.equal(previousOutcome.reason, "newer-revision");
  assert.equal(typeof previousOutcome.jobId, "number");
  assert.notEqual(next.jobId, previous.jobId);
  assert.equal(scheduler.counts.queued, 1);
  backend.resolve(0, envelope("blocker"));
  assert.equal((await blocker.promise).status, "success");
  await flushMicrotasks();
  assert.equal(backend.calls[1].job.key, "new");
  backend.resolve(1, envelope("new"));
  assert.equal((await next.promise).status, "success");
});

test("ignores a superseded active revision result", async () => {
  const backend = createManualBackend();
  const scheduler = createScheduler(backend);
  const previous = scheduler.request(baseRequest({ consumerId: "document", revision: 1, key: "old-key", source: "old-source", priority: "edit" }));
  await flushMicrotasks();
  const next = scheduler.request(baseRequest({ consumerId: "document", revision: 2, key: "new-key", source: "new-source", priority: "edit" }));
  const previousOutcome = await previous.promise;
  assert.equal(previousOutcome.status, "superseded");
  assert.equal(previousOutcome.reason, "newer-revision");
  assert.equal(backend.calls[0].signal.aborted, true);
  assert.equal(scheduler.counts.active, 1);
  assert.equal(scheduler.counts.queued, 1);
  backend.resolve(0, envelope("old-late-result"));
  await flushMicrotasks();
  assert.equal(backend.calls.length, 2);
  assert.equal(backend.calls[1].job.key, "new-key");
  backend.resolve(1, envelope("new-result"));
  const nextOutcome = await next.promise;
  assert.equal(nextOutcome.status, "success");
  assert.equal(nextOutcome.result, "new-result");
});

test("rejects a stale revision without disturbing the current request", async () => {
  const backend = createManualBackend();
  const scheduler = createScheduler(backend);
  const blocker = await activateBlocker(backend, scheduler);
  const current = scheduler.request(baseRequest({ consumerId: "document", revision: 5, key: "current", source: "current" }));
  const stale = scheduler.request(baseRequest({ consumerId: "document", revision: 4, key: "stale", source: "stale" }));
  const staleOutcome = await stale.promise;
  assert.equal(staleOutcome.status, "superseded");
  assert.equal(staleOutcome.reason, "revision");
  assert.equal(staleOutcome.jobId, null);
  assert.equal(scheduler.counts.queued, 1);
  backend.resolve(0, envelope("blocker"));
  assert.equal((await blocker.promise).status, "success");
  await flushMicrotasks();
  assert.equal(backend.calls[1].job.key, "current");
  backend.resolve(1, envelope("current"));
  assert.equal((await current.promise).status, "success");
});

test("rejects a different key at the same revision", async () => {
  const backend = createManualBackend();
  const scheduler = createScheduler(backend);
  const blocker = await activateBlocker(backend, scheduler);
  const first = scheduler.request(baseRequest({ consumerId: "document", revision: 3, key: "first", source: "first" }));
  const conflict = scheduler.request(baseRequest({ consumerId: "document", revision: 3, key: "second", source: "second" }));
  const conflictOutcome = await conflict.promise;
  assert.equal(conflictOutcome.status, "superseded");
  assert.equal(conflictOutcome.reason, "revision-key-conflict");
  assert.equal(scheduler.counts.queued, 1);
  backend.resolve(0, envelope("blocker"));
  assert.equal((await blocker.promise).status, "success");
  await flushMicrotasks();
  assert.equal(backend.calls[1].job.key, "first");
  backend.resolve(1, envelope("first"));
  assert.equal((await first.promise).status, "success");
});

test("rejects requests stamped with a stale generation", async () => {
  const backend = createManualBackend();
  const scheduler = createScheduler(backend);
  scheduler.reset();
  assert.equal(scheduler.counts.generation, 2);
  const stale = scheduler.request(baseRequest({ consumerId: "stale", generation: 1 }));
  const staleOutcome = await stale.promise;
  assert.equal(staleOutcome.status, "superseded");
  assert.equal(staleOutcome.reason, "generation");
  assert.equal(staleOutcome.jobId, null);
  const current = scheduler.request(baseRequest({ consumerId: "current", generation: 2, key: "current", source: "current" }));
  await flushMicrotasks();
  assert.equal(backend.calls.length, 1);
  assert.equal(backend.calls[0].job.generation, 2);
  backend.resolve(0, envelope("current"));
  assert.equal((await current.promise).status, "success");
});

test("cancels only the cancelling subscriber of a shared job", async () => {
  const backend = createManualBackend();
  const scheduler = createScheduler(backend);
  const first = scheduler.request(baseRequest({ consumerId: "one", key: "shared", source: "shared" }));
  const second = scheduler.request(baseRequest({ consumerId: "two", key: "shared", source: "shared" }));
  await flushMicrotasks();
  assert.equal(first.cancel(), true);
  const cancelledOutcome = await first.promise;
  assert.equal(cancelledOutcome.status, "cancelled");
  assert.equal(cancelledOutcome.reason, "cancelled");
  assert.equal(backend.calls[0].signal.aborted, false);
  assert.equal(scheduler.counts.subscriptions, 1);
  backend.resolve(0, envelope("shared"));
  assert.equal((await second.promise).status, "success");
  assert.equal(first.cancel(), false);
});

test("releases a queued job when its last subscriber cancels", async () => {
  const backend = createManualBackend();
  const scheduler = createScheduler(backend);
  const blocker = await activateBlocker(backend, scheduler);
  const queued = scheduler.request(baseRequest({ consumerId: "queued", key: "queued", source: "queued" }));
  assert.equal(scheduler.counts.queued, 1);
  assert.equal(queued.cancel(), true);
  assert.equal((await queued.promise).status, "cancelled");
  assert.equal(scheduler.counts.queued, 0);
  assert.equal(scheduler.counts.subscriptions, 1);
  backend.resolve(0, envelope("blocker"));
  assert.equal((await blocker.promise).status, "success");
  await flushMicrotasks();
  assert.equal(backend.calls.length, 1);
});

test("aborts an active job on last cancel and waits for backend settlement", async () => {
  const backend = createManualBackend();
  const scheduler = createScheduler(backend);
  const active = scheduler.request(baseRequest({ consumerId: "one", key: "active", source: "active" }));
  await flushMicrotasks();
  assert.equal(active.cancel(), true);
  const cancelledOutcome = await active.promise;
  assert.equal(cancelledOutcome.status, "cancelled");
  assert.equal(backend.calls[0].signal.aborted, true);
  assert.equal(backend.calls[0].signal.reason, "no-subscribers");
  assert.equal(scheduler.counts.active, 1);
  const retry = scheduler.request(baseRequest({ consumerId: "two", key: "active", source: "active" }));
  assert.notEqual(retry.jobId, active.jobId);
  assert.equal(scheduler.counts.queued, 1);
  await flushMicrotasks();
  assert.equal(backend.calls.length, 1);
  backend.resolve(0, envelope("old-result"));
  await flushMicrotasks();
  assert.equal(backend.calls.length, 2);
  assert.equal(backend.calls[1].job.jobId, retry.jobId);
  backend.resolve(1, envelope("new-result"));
  const retryOutcome = await retry.promise;
  assert.equal(retryOutcome.status, "success");
  assert.equal(retryOutcome.result, "new-result");
});

test("does not claim to preempt a hung backend", async () => {
  const backend = createManualBackend();
  const scheduler = createScheduler(backend);
  const hung = scheduler.request(baseRequest({ consumerId: "one", key: "hung", source: "hung" }));
  await flushMicrotasks();
  hung.cancel();
  assert.equal((await hung.promise).status, "cancelled");
  const waiting = scheduler.request(baseRequest({ consumerId: "two", key: "waiting", source: "waiting" }));
  await flushMicrotasks();
  assert.equal(backend.calls.length, 1);
  assert.equal(scheduler.counts.active, 1);
  assert.equal(scheduler.counts.queued, 1);
  backend.resolve(0, envelope("late"));
  await flushMicrotasks();
  assert.equal(backend.calls.length, 2);
  assert.equal(backend.calls[1].job.key, "waiting");
  backend.resolve(1, envelope("waiting"));
  assert.equal((await waiting.promise).status, "success");
});

test("reset settles subscriptions, advances generation and ignores the old result", async () => {
  const backend = createManualBackend();
  const scheduler = createScheduler(backend);
  const active = scheduler.request(baseRequest({ consumerId: "one", key: "active", source: "active" }));
  const queued = scheduler.request(baseRequest({ consumerId: "two", key: "queued", source: "queued" }));
  await flushMicrotasks();
  assert.equal(backend.calls.length, 1);
  scheduler.reset("worker-restart");
  assert.equal(scheduler.counts.generation, 2);
  const activeOutcome = await active.promise;
  const queuedOutcome = await queued.promise;
  assert.equal(activeOutcome.status, "cancelled");
  assert.equal(activeOutcome.reason, "worker-restart");
  assert.equal(queuedOutcome.status, "cancelled");
  assert.equal(backend.calls[0].signal.aborted, true);
  assert.equal(scheduler.counts.queued, 0);
  assert.equal(scheduler.counts.active, 1);
  assert.equal(scheduler.counts.subscriptions, 0);
  const fresh = scheduler.request(baseRequest({ consumerId: "fresh", generation: 2, key: "fresh", source: "fresh" }));
  await flushMicrotasks();
  assert.equal(backend.calls.length, 1);
  backend.resolve(0, envelope("stale-result"));
  await flushMicrotasks();
  assert.equal(backend.calls.length, 2);
  assert.equal(backend.calls[1].job.generation, 2);
  backend.resolve(1, envelope("fresh"));
  const freshOutcome = await fresh.promise;
  assert.equal(freshOutcome.status, "success");
  assert.equal(freshOutcome.result, "fresh");
});

test("reset cancels queued work without executing it", async () => {
  const backend = createManualBackend();
  const scheduler = createScheduler(backend);
  const blocker = await activateBlocker(backend, scheduler);
  const queued = scheduler.request(baseRequest({ consumerId: "queued", key: "queued", source: "queued" }));
  scheduler.reset("test-reset");
  const queuedOutcome = await queued.promise;
  assert.equal(queuedOutcome.status, "cancelled");
  assert.equal(queuedOutcome.reason, "test-reset");
  assert.equal(scheduler.counts.queued, 0);
  backend.resolve(0, envelope("blocker"));
  await blocker.promise;
  await flushMicrotasks();
  assert.equal(backend.calls.length, 1);
});

test("dispose settles everything, stops accepting and is idempotent", async () => {
  const backend = createManualBackend();
  const scheduler = createScheduler(backend);
  const active = scheduler.request(baseRequest({ consumerId: "one", key: "active", source: "active" }));
  const queued = scheduler.request(baseRequest({ consumerId: "two", key: "queued", source: "queued" }));
  await flushMicrotasks();
  scheduler.dispose();
  assert.equal((await active.promise).status, "cancelled");
  assert.equal((await queued.promise).status, "cancelled");
  assert.equal(backend.calls[0].signal.aborted, true);
  assert.equal(scheduler.counts.queued, 0);
  assert.equal(scheduler.counts.subscriptions, 0);
  assert.equal(scheduler.counts.active, 1);
  const rejected = scheduler.request(baseRequest({ consumerId: "late", key: "late", source: "late" }));
  const rejectedOutcome = await rejected.promise;
  assert.equal(rejectedOutcome.status, "infrastructure-error");
  assert.equal(rejectedOutcome.code, "disposed");
  scheduler.dispose();
  assert.equal(scheduler.counts.active, 1);
  backend.resolve(0, envelope("ignored"));
  await flushMicrotasks();
  assert.equal(scheduler.counts.active, 0);
  assert.equal(backend.calls.length, 1);
});

test("releaseConsumer cancels its subscriptions and refuses reuse", async () => {
  const backend = createManualBackend();
  const scheduler = createScheduler(backend);
  const first = scheduler.request(baseRequest({ consumerId: "one", key: "shared", source: "shared" }));
  const second = scheduler.request(baseRequest({ consumerId: "two", key: "shared", source: "shared" }));
  await flushMicrotasks();
  scheduler.releaseConsumer("one");
  const releasedOutcome = await first.promise;
  assert.equal(releasedOutcome.status, "cancelled");
  assert.equal(releasedOutcome.reason, "consumer-released");
  assert.equal(backend.calls[0].signal.aborted, false);
  assert.equal(scheduler.counts.subscriptions, 1);
  backend.resolve(0, envelope("shared"));
  assert.equal((await second.promise).status, "success");
  const reuse = scheduler.request(baseRequest({ consumerId: "one", key: "shared", source: "shared" }));
  const reuseOutcome = await reuse.promise;
  assert.equal(reuseOutcome.status, "superseded");
  assert.equal(reuseOutcome.reason, "consumer-released");
});

test("enforces maxQueuedJobs and accepts the retry after capacity frees", async () => {
  const backend = createManualBackend();
  const scheduler = createScheduler(backend, { maxQueuedJobs: 1, maxQueuedBytes: 1024 * 1024 });
  const blocker = await activateBlocker(backend, scheduler);
  const queued = scheduler.request(baseRequest({ consumerId: "queued", key: "queued", source: "queued" }));
  const rejected = scheduler.request(baseRequest({ consumerId: "overflow", key: "overflow", source: "overflow" }));
  const rejectedOutcome = await rejected.promise;
  assert.equal(rejectedOutcome.status, "infrastructure-error");
  assert.equal(rejectedOutcome.code, "queue-full");
  assert.equal(rejectedOutcome.jobId, null);
  assert.equal(scheduler.counts.queued, 1);
  queued.cancel();
  await queued.promise;
  const retry = scheduler.request(baseRequest({ consumerId: "overflow", key: "overflow", source: "overflow" }));
  assert.equal(scheduler.counts.queued, 1);
  backend.resolve(0, envelope("blocker"));
  assert.equal((await blocker.promise).status, "success");
  await flushMicrotasks();
  assert.equal(backend.calls[1].job.key, "overflow");
  backend.resolve(1, envelope("overflow"));
  assert.equal((await retry.promise).status, "success");
});

test("enforces maxSourceBytes with UTF-8 lengths", async () => {
  const backend = createManualBackend();
  const scheduler = createScheduler(backend, { maxSourceBytes: 3 });
  const ascii = scheduler.request(baseRequest({ consumerId: "ascii", key: "ascii", source: "abcd" }));
  const multibyte = scheduler.request(baseRequest({ consumerId: "multibyte", key: "multibyte", source: "éé" }));
  assert.equal((await ascii.promise).code, "source-too-large");
  assert.equal((await multibyte.promise).code, "source-too-large");
  const accepted = scheduler.request(baseRequest({ consumerId: "accepted", key: "accepted", source: "é" }));
  await flushMicrotasks();
  assert.equal(backend.calls.length, 1);
  backend.resolve(0, envelope("accepted"));
  assert.equal((await accepted.promise).status, "success");
});

test("counts queued bytes once for a shared job and rejects overflow", async () => {
  const backend = createManualBackend();
  const scheduler = createScheduler(backend, { maxQueuedBytes: 2, maxQueuedJobs: 10 });
  const blocker = scheduler.request(baseRequest({ consumerId: "blocker", key: "b", source: "b", priority: "edit" }));
  await flushMicrotasks();
  assert.equal(backend.calls.length, 1);
  const first = scheduler.request(baseRequest({ consumerId: "one", key: "k", source: "s" }));
  const shared = scheduler.request(baseRequest({ consumerId: "two", key: "k", source: "s" }));
  assert.equal(scheduler.counts.queued, 1);
  const overflow = scheduler.request(baseRequest({ consumerId: "three", key: "kk", source: "s" }));
  const overflowOutcome = await overflow.promise;
  assert.equal(overflowOutcome.code, "queued-bytes-full");
  backend.resolve(0, envelope("blocker"));
  assert.equal((await blocker.promise).status, "success");
  await flushMicrotasks();
  assert.equal(backend.calls[1].job.key, "k");
  backend.resolve(1, envelope("shared"));
  assert.equal((await first.promise).status, "success");
  assert.equal((await shared.promise).status, "success");
  const otherBackend = createManualBackend();
  const keyCounted = createScheduler(otherBackend, { maxQueuedBytes: 1, maxQueuedJobs: 10 });
  const keyOutcome = await keyCounted.request(baseRequest({ consumerId: "key", key: "k", source: "s" })).promise;
  assert.equal(keyOutcome.code, "queued-bytes-full");
  assert.equal(otherBackend.calls.length, 0);
});

test("rejects output over maxOutputBytes for every subscriber and continues", async () => {
  const backend = createManualBackend();
  const scheduler = createScheduler(backend, { maxOutputBytes: 4, maxQueuedJobs: 10 });
  const first = scheduler.request(baseRequest({ consumerId: "one", key: "over", source: "over" }));
  const second = scheduler.request(baseRequest({ consumerId: "two", key: "over", source: "over" }));
  const next = scheduler.request(baseRequest({ consumerId: "three", key: "next", source: "next" }));
  await flushMicrotasks();
  backend.resolve(0, envelope("oversize", 5));
  const firstOutcome = await first.promise;
  const secondOutcome = await second.promise;
  assert.equal(firstOutcome.status, "infrastructure-error");
  assert.equal(firstOutcome.code, "output-too-large");
  assert.equal(secondOutcome.code, "output-too-large");
  await flushMicrotasks();
  assert.equal(backend.calls[1].job.key, "next");
  backend.resolve(1, envelope("next", 4));
  assert.equal((await next.promise).status, "success");
});

test("accepts output exactly at maxOutputBytes", async () => {
  const backend = createManualBackend();
  const scheduler = createScheduler(backend, { maxOutputBytes: 4 });
  const subscription = scheduler.request(baseRequest());
  await flushMicrotasks();
  backend.resolve(0, envelope("boundary", 4));
  const outcome = await subscription.promise;
  assert.equal(outcome.status, "success");
  assert.equal(outcome.bytes, 4);
});

test("uses injected measureOutput and fails closed on bad measurements", async () => {
  const measuredBackend = createManualBackend();
  const measured = createScheduler(measuredBackend, { maxOutputBytes: 3, measureOutput: (result) => result.length });
  const measuredSubscription = measured.request(baseRequest());
  await flushMicrotasks();
  measuredBackend.resolve(0, "abcd");
  assert.equal((await measuredSubscription.promise).code, "output-too-large");
  const throwingBackend = createManualBackend();
  const throwing = createScheduler(throwingBackend, {
    measureOutput: () => {
      throw new Error("measure-boom");
    },
  });
  const throwingSubscription = throwing.request(baseRequest());
  await flushMicrotasks();
  throwingBackend.resolve(0, "payload");
  const throwingOutcome = await throwingSubscription.promise;
  assert.equal(throwingOutcome.status, "infrastructure-error");
  assert.equal(throwingOutcome.code, "measurement-failed");
  for (const invalidValue of [Number.NaN, -1, 1.5, Number.POSITIVE_INFINITY]) {
    const invalidBackend = createManualBackend();
    const invalid = createScheduler(invalidBackend, { measureOutput: () => invalidValue });
    const invalidSubscription = invalid.request(baseRequest());
    await flushMicrotasks();
    invalidBackend.resolve(0, "payload");
    assert.equal((await invalidSubscription.promise).code, "measurement-failed");
  }
});

test("fails closed for an unmeasured plain result", async () => {
  const backend = createManualBackend();
  const scheduler = createScheduler(backend);
  const subscription = scheduler.request(baseRequest());
  await flushMicrotasks();
  backend.resolve(0, "plain-string");
  const outcome = await subscription.promise;
  assert.equal(outcome.status, "infrastructure-error");
  assert.equal(outcome.code, "unmeasured-output");
  const objectBackend = createManualBackend();
  const objectScheduler = createScheduler(objectBackend);
  const objectSubscription = objectScheduler.request(baseRequest({ consumerId: "object" }));
  await flushMicrotasks();
  objectBackend.resolve(0, { value: "no-bytes" });
  assert.equal((await objectSubscription.promise).code, "unmeasured-output");
});

test("measureOutput takes precedence over a measured envelope", async () => {
  const backend = createManualBackend();
  const scheduler = createScheduler(backend, { measureOutput: () => 1 });
  const subscription = scheduler.request(baseRequest());
  await flushMicrotasks();
  const payload = envelope("wrapped", 999);
  backend.resolve(0, payload);
  const outcome = await subscription.promise;
  assert.equal(outcome.status, "success");
  assert.equal(outcome.bytes, 1);
  assert.deepEqual(outcome.result, payload);
});

test("maps backend rejection to infrastructure-error and continues the queue", async () => {
  const backend = createManualBackend();
  const scheduler = createScheduler(backend);
  const failing = scheduler.request(baseRequest({ consumerId: "one", key: "failing", source: "failing" }));
  const following = scheduler.request(baseRequest({ consumerId: "two", key: "following", source: "following" }));
  await flushMicrotasks();
  backend.reject(0, new Error("boom"));
  const failureOutcome = await failing.promise;
  assert.equal(failureOutcome.status, "infrastructure-error");
  assert.equal(failureOutcome.code, "execute-failed");
  assert.equal(failureOutcome.message, "boom");
  await flushMicrotasks();
  assert.equal(backend.calls[1].job.key, "following");
  backend.resolve(1, envelope("following"));
  assert.equal((await following.promise).status, "success");
});

test("maps a synchronous backend throw to infrastructure-error", async () => {
  let executionCount = 0;
  const scheduler = new CompileScheduler({
    now: () => 0,
    execute(job) {
      executionCount += 1;
      if (job.key === "bad") throw new Error("sync-boom");
      return Promise.resolve(envelope(job.key));
    },
  });
  const bad = scheduler.request(baseRequest({ consumerId: "one", key: "bad", source: "bad" }));
  const good = scheduler.request(baseRequest({ consumerId: "two", key: "good", source: "good" }));
  const badOutcome = await bad.promise;
  assert.equal(badOutcome.status, "infrastructure-error");
  assert.equal(badOutcome.code, "execute-failed");
  assert.equal(badOutcome.message, "sync-boom");
  const goodOutcome = await good.promise;
  assert.equal(goodOutcome.status, "success");
  assert.equal(executionCount, 2);
});

test("settles invalid requests without throwing or executing", async () => {
  const backend = createManualBackend();
  const scheduler = createScheduler(backend);
  const invalidInputs = [
    null,
    [],
    {},
    baseRequest({ consumerId: "" }),
    baseRequest({ key: "" }),
    baseRequest({ source: 12 }),
    baseRequest({ revision: -1 }),
    baseRequest({ revision: 1.5 }),
    baseRequest({ revision: Number.NaN }),
    baseRequest({ generation: -1 }),
    baseRequest({ generation: null }),
    baseRequest({ priority: "urgent" }),
  ];
  for (const invalidInput of invalidInputs) {
    const subscription = scheduler.request(invalidInput);
    const outcome = await subscription.promise;
    assert.equal(outcome.status, "infrastructure-error");
    assert.equal(outcome.code, "invalid-request");
    assert.equal(outcome.jobId, null);
    assert.equal(subscription.jobId, null);
  }
  await flushMicrotasks();
  assert.equal(backend.calls.length, 0);
});

test("validates scheduler options", () => {
  const execute = () => Promise.resolve(envelope("ok"));
  const invalidOptions = [
    undefined,
    null,
    [],
    {},
    { execute: "not-a-function" },
    { execute, now: "not-a-function" },
    { execute, measureOutput: "not-a-function" },
    { execute, maxQueuedJobs: 0 },
    { execute, maxQueuedJobs: -1 },
    { execute, maxQueuedJobs: 1.5 },
    { execute, maxQueuedJobs: Number.NaN },
    { execute, maxQueuedJobs: Number.POSITIVE_INFINITY },
    { execute, maxQueuedJobs: "8" },
    { execute, maxQueuedBytes: 0 },
    { execute, maxSourceBytes: 0 },
    { execute, maxOutputBytes: 0 },
    { execute, agingMs: 0 },
  ];
  for (const options of invalidOptions) assert.throws(() => new CompileScheduler(options));
  assert.throws(() => new CompileScheduler({ execute, now: () => Number.NaN }));
});

test("fails closed when the clock turns invalid after construction", async () => {
  const clock = createClock();
  const backend = createManualBackend();
  const scheduler = createScheduler(backend, { now: clock.now });
  clock.set(Number.NaN);
  const subscription = scheduler.request(baseRequest());
  const outcome = await subscription.promise;
  assert.equal(outcome.status, "infrastructure-error");
  assert.equal(outcome.code, "clock-invalid");
  assert.equal(backend.calls.length, 0);
});

test("settles every queued subscriber if the clock becomes invalid before pumping", async () => {
  const clock = createClock();
  const backend = createManualBackend();
  const scheduler = createScheduler(backend, { now: clock.now, maxQueuedBytes: 32 });
  const first = scheduler.request(baseRequest({ consumerId: "first", key: "shared", source: "data" }));
  const shared = scheduler.request(baseRequest({ consumerId: "second", key: "shared", source: "data" }));
  const other = scheduler.request(baseRequest({ consumerId: "third", key: "other", source: "data" }));
  clock.set(Number.NaN);
  await flushMicrotasks();
  for (const subscription of [first, shared, other]) {
    const outcome = await subscription.promise;
    assert.equal(outcome.status, "infrastructure-error");
    assert.equal(outcome.code, "clock-invalid");
  }
  assert.equal(backend.calls.length, 0);
  assert.deepEqual(scheduler.counts, { generation: 1, queued: 0, active: 0, subscriptions: 0 });
  clock.set(100);
  const retry = scheduler.request(baseRequest({ consumerId: "first", key: "shared", source: "data" }));
  await flushMicrotasks();
  assert.equal(backend.calls.length, 1);
  backend.resolve(0, envelope("recovered"));
  assert.equal((await retry.promise).result, "recovered");
});

test("preserves the active result while failing jobs queued under a now-invalid clock", async () => {
  const clock = createClock();
  const backend = createManualBackend();
  const scheduler = createScheduler(backend, { now: clock.now });
  const active = await activateBlocker(backend, scheduler);
  const waiting = scheduler.request(baseRequest({ consumerId: "waiting", key: "waiting", source: "waiting" }));
  const shared = scheduler.request(baseRequest({ consumerId: "shared", key: "waiting", source: "waiting" }));
  clock.set(Number.NaN);
  backend.resolve(0, envelope("active-success"));
  assert.equal((await active.promise).result, "active-success");
  await flushMicrotasks();
  assert.equal((await waiting.promise).code, "clock-invalid");
  assert.equal((await shared.promise).code, "clock-invalid");
  assert.equal(backend.calls.length, 1);
  assert.deepEqual(scheduler.counts, { generation: 1, queued: 0, active: 0, subscriptions: 0 });
});

test("allocates independent monotonic job and subscriber identities", async () => {
  const backend = createManualBackend();
  const scheduler = createScheduler(backend);
  const first = scheduler.request(baseRequest({ consumerId: "alpha", key: "first", source: "first" }));
  const invalid = scheduler.request({});
  const second = scheduler.request(baseRequest({ consumerId: "beta", key: "second", source: "second" }));
  assert.equal(first.jobId, 1);
  assert.equal(first.subscriberId, 1);
  assert.equal(invalid.jobId, null);
  assert.equal(invalid.subscriberId, 2);
  assert.equal(second.jobId, 2);
  assert.equal(second.subscriberId, 3);
  await flushMicrotasks();
  backend.resolve(0, envelope("first"));
  assert.equal((await first.promise).status, "success");
  await flushMicrotasks();
  backend.resolve(1, envelope("second"));
  assert.equal((await second.promise).status, "success");
  scheduler.reset("test-reset");
  const afterReset = scheduler.request(baseRequest({ consumerId: "three", key: "third", source: "third" }));
  assert.equal(afterReset.jobId, 3);
  assert.equal(afterReset.subscriberId, 4);
  await flushMicrotasks();
  backend.resolve(2, envelope("third"));
  assert.equal((await afterReset.promise).status, "success");
});

/**
 * 白盒保留量探针：拒绝请求不得把 key/source 写进 consumer 记录。
 * 字符串是原始值，无法用 WeakRef/GC 稳定观测；直接读调度器自有的 consumer 记录，
 * 与 compile-scheduler-adapter.test.mjs 读取 adapter.executions.size 的先例一致。
 */
function retainedConsumerText(scheduler, consumerId) {
  const consumer = scheduler.consumers.get(consumerId);
  assert.ok(consumer, `consumer ${consumerId} must keep its revision watermark`);
  return Object.values(consumer).filter((value) => typeof value === "string").join("");
}

test("rejected requests keep the revision watermark without retaining key or source text", async () => {
  const clock = createClock();
  const backend = createManualBackend();
  const scheduler = createScheduler(backend, {
    now: clock.now,
    maxSourceBytes: 8,
    maxQueuedJobs: 1,
    maxQueuedBytes: 4096,
  });
  const largeSource = "x".repeat(1024);
  for (let index = 0; index < 40; index += 1) {
    const outcome = await scheduler.request(baseRequest({
      consumerId: `large-${index}`,
      key: `large-${index}`,
      source: largeSource,
    })).promise;
    assert.equal(outcome.status, "infrastructure-error");
    assert.equal(outcome.code, "source-too-large");
  }
  const retainedLarge = [...scheduler.consumers.keys()]
    .filter((consumerId) => consumerId.startsWith("large-"))
    .reduce((total, consumerId) => total + retainedConsumerText(scheduler, consumerId).length, 0);
  assert.equal(retainedLarge, 0, "40 rejected 1024-byte sources must not retain 40960 characters");

  const blocker = await activateBlocker(backend, scheduler);
  const queued = scheduler.request(baseRequest({ consumerId: "queued", key: "queued", source: "queued" }));
  const full = await scheduler.request(baseRequest({ consumerId: "full", key: "full", source: "full" })).promise;
  assert.equal(full.code, "queue-full");
  assert.equal(retainedConsumerText(scheduler, "full"), "");
  queued.cancel();
  await queued.promise;
  clock.set(Number.NaN);
  const clockRejected = await scheduler.request(baseRequest({ consumerId: "clock", key: "clock", source: "clock" })).promise;
  assert.equal(clockRejected.code, "clock-invalid");
  assert.equal(retainedConsumerText(scheduler, "clock"), "");

  const stale = await scheduler.request(baseRequest({
    consumerId: "large-0",
    revision: 0,
    key: "small",
    source: "small",
  })).promise;
  assert.equal(stale.status, "superseded");
  assert.equal(stale.reason, "revision");
  assert.equal(backend.calls.length, 1);

  scheduler.releaseConsumer("large-0");
  scheduler.dispose();
  assert.equal((await blocker.promise).status, "cancelled");
  assert.equal(scheduler.consumers.size, 0);
  assert.equal(scheduler.releasedConsumers.size, 0);
});

test("a rejected newer revision still supersedes and stays retryable at that revision", async () => {
  const backend = createManualBackend();
  const scheduler = createScheduler(backend, { maxSourceBytes: 8, maxQueuedJobs: 4, maxQueuedBytes: 4096 });
  const blocker = await activateBlocker(backend, scheduler);
  const previous = scheduler.request(baseRequest({ consumerId: "doc", revision: 1, key: "v1", source: "v1" }));
  const rejected = await scheduler.request(baseRequest({
    consumerId: "doc",
    revision: 2,
    key: "v2",
    source: "x".repeat(1024),
  })).promise;
  assert.equal(rejected.status, "infrastructure-error");
  assert.equal(rejected.code, "source-too-large");
  assert.equal(rejected.jobId, null);
  const previousOutcome = await previous.promise;
  assert.equal(previousOutcome.status, "superseded");
  assert.equal(previousOutcome.reason, "newer-revision");
  assert.equal(scheduler.counts.queued, 0);
  assert.equal(retainedConsumerText(scheduler, "doc"), "");

  // 同 revision 从未接纳过任何 key/source：按“重新准入”处理，而不是身份冲突或复用旧源。
  const retried = scheduler.request(baseRequest({ consumerId: "doc", revision: 2, key: "v2", source: "v2" }));
  await flushMicrotasks();
  backend.resolve(0, envelope("blocker"));
  assert.equal((await blocker.promise).status, "success");
  await flushMicrotasks();
  assert.equal(backend.calls.length, 2);
  assert.equal(backend.calls[1].job.key, "v2");
  backend.resolve(1, envelope("v2"));
  assert.equal((await retried.promise).status, "success");

  const stale = await scheduler.request(baseRequest({ consumerId: "doc", revision: 1, key: "v1", source: "v1" })).promise;
  assert.equal(stale.status, "superseded");
  assert.equal(stale.reason, "revision");
});

test("a revision rejected for queue capacity leaves no accepted identity behind", async () => {
  const backend = createManualBackend();
  const scheduler = createScheduler(backend, { maxQueuedJobs: 1, maxQueuedBytes: 4096 });
  const blocker = await activateBlocker(backend, scheduler);
  const queued = scheduler.request(baseRequest({ consumerId: "queued", key: "queued", source: "queued" }));
  const rejected = await scheduler.request(baseRequest({
    consumerId: "retry",
    revision: 1,
    key: "first-attempt",
    source: "first",
  })).promise;
  assert.equal(rejected.code, "queue-full");
  queued.cancel();
  await queued.promise;
  const retried = scheduler.request(baseRequest({
    consumerId: "retry",
    revision: 1,
    key: "second-attempt",
    source: "second",
  }));
  assert.equal(scheduler.counts.queued, 1);
  backend.resolve(0, envelope("blocker"));
  assert.equal((await blocker.promise).status, "success");
  await flushMicrotasks();
  assert.equal(backend.calls.length, 2);
  assert.equal(backend.calls[1].job.key, "second-attempt");
  backend.resolve(1, envelope("second"));
  assert.equal((await retried.promise).status, "success");
});

test("dispose drops consumer watermarks and released markers", async () => {
  const backend = createManualBackend();
  const scheduler = createScheduler(backend, { maxSourceBytes: 16 });
  const blocker = await activateBlocker(backend, scheduler);
  const accepted = scheduler.request(baseRequest({ consumerId: "accepted", key: "accepted", source: "accepted" }));
  const rejected = await scheduler.request(baseRequest({
    consumerId: "rejected",
    key: "rejected",
    source: "x".repeat(1024),
  })).promise;
  assert.equal(rejected.code, "source-too-large");
  scheduler.releaseConsumer("released");
  assert.equal(scheduler.consumers.size, 3);
  assert.equal(scheduler.releasedConsumers.size, 1);
  scheduler.dispose();
  assert.equal((await accepted.promise).status, "cancelled");
  assert.equal(scheduler.consumers.size, 0);
  assert.equal(scheduler.releasedConsumers.size, 0);
  assert.equal((await blocker.promise).status, "cancelled");
});

test("a synchronous releaseConsumer from an abort listener is still honored", async () => {
  let scheduler;
  let released = false;
  const calls = [];
  scheduler = new CompileScheduler({
    now: () => 0,
    execute(job, signal) {
      const deferred = createDeferred();
      calls.push({ job, deferred });
      signal.addEventListener("abort", () => {
        scheduler.releaseConsumer("doc");
        released = true;
      }, { once: true });
      return deferred.promise;
    },
  });
  const previous = scheduler.request(baseRequest({ consumerId: "doc", revision: 1, key: "old", source: "old" }));
  await flushMicrotasks();
  assert.equal(calls.length, 1);
  // 推进 revision 会同步中止活动任务，中止监听器在本次 request 内同步释放 consumer。
  const superseded = scheduler.request(baseRequest({ consumerId: "doc", revision: 2, key: "new", source: "new" }));
  assert.equal(released, true);
  assert.equal((await previous.promise).status, "superseded");
  const outcome = await superseded.promise;
  assert.equal(outcome.status, "superseded");
  assert.equal(outcome.reason, "consumer-released");
  assert.equal(outcome.jobId, null);
  assert.equal(scheduler.counts.queued, 0);
  const reuse = await scheduler.request(baseRequest({ consumerId: "doc", revision: 2, key: "new", source: "new" })).promise;
  assert.equal(reuse.reason, "consumer-released");
});

test("a synchronous request from an abort listener sees the advanced revision watermark", async () => {
  let scheduler;
  const calls = [];
  let nested;
  scheduler = new CompileScheduler({
    now: () => 0,
    execute(job, signal) {
      const deferred = createDeferred();
      calls.push({ job, deferred });
      signal.addEventListener("abort", () => {
        nested = scheduler.request(baseRequest({ consumerId: "doc", revision: 2, key: "nested", source: "nested" }));
      }, { once: true });
      return deferred.promise;
    },
  });
  const previous = scheduler.request(baseRequest({ consumerId: "doc", revision: 1, key: "old", source: "old" }));
  await flushMicrotasks();
  assert.equal(calls.length, 1);
  const outer = scheduler.request(baseRequest({ consumerId: "doc", revision: 2, key: "outer", source: "outer" }));
  assert.ok(nested, "the abort listener must already be able to admit revision 2");
  assert.equal((await previous.promise).status, "superseded");
  // 同一 revision 已被重入请求接纳：外层请求按既有身份检查被拒，不放宽为“先到先得”。
  // 先让旧活动任务收尾并核对真正被准入的任务，避免回归时把 await 变成悬挂而不是断言失败。
  calls[0].deferred.resolve(envelope("old-late"));
  await flushMicrotasks();
  assert.equal(calls.length, 2);
  assert.equal(calls[1].job.key, "nested");
  calls[1].deferred.resolve(envelope("nested"));
  const outerOutcome = await outer.promise;
  assert.equal(outerOutcome.status, "superseded");
  assert.equal(outerOutcome.reason, "revision-key-conflict");
  assert.equal((await nested.promise).status, "success");
  const stale = await scheduler.request(baseRequest({ consumerId: "doc", revision: 1, key: "old", source: "old" })).promise;
  assert.equal(stale.reason, "revision");
});

test("a generation reset from an abort listener invalidates the in-flight admission", async () => {
  let scheduler;
  const calls = [];
  scheduler = new CompileScheduler({
    now: () => 0,
    execute(job, signal) {
      const deferred = createDeferred();
      calls.push({ job, deferred });
      signal.addEventListener("abort", () => {
        scheduler.reset("worker-restart");
      }, { once: true });
      return deferred.promise;
    },
  });
  const previous = scheduler.request(baseRequest({ consumerId: "doc", revision: 1, key: "old", source: "old", generation: 1 }));
  await flushMicrotasks();
  assert.equal(calls.length, 1);
  const outer = scheduler.request(baseRequest({ consumerId: "doc", revision: 2, key: "new", source: "new", generation: 1 }));
  assert.equal(scheduler.counts.generation, 2);
  const outcome = await outer.promise;
  assert.equal(outcome.status, "superseded");
  assert.equal(outcome.reason, "generation");
  assert.equal(outcome.jobId, null);
  assert.equal(scheduler.counts.queued, 0);
  assert.equal(scheduler.counts.subscriptions, 0);
  calls[0].deferred.resolve(envelope("late"));
  await flushMicrotasks();
  const fresh = scheduler.request(baseRequest({ consumerId: "doc", revision: 2, key: "new", source: "new", generation: 2 }));
  await flushMicrotasks();
  assert.equal(calls.length, 2);
  assert.equal(calls[1].job.generation, 2);
  calls[1].deferred.resolve(envelope("fresh"));
  assert.equal((await fresh.promise).status, "success");
});

test("releaseConsumer after dispose cannot repopulate released markers", async () => {
  const backend = createManualBackend();
  const scheduler = createScheduler(backend, { maxSourceBytes: 16 });
  const blocker = await activateBlocker(backend, scheduler);
  scheduler.releaseConsumer("before-dispose");
  scheduler.dispose();
  assert.equal(scheduler.releasedConsumers.size, 0);
  scheduler.releaseConsumer("after-dispose");
  assert.equal(scheduler.releasedConsumers.size, 0);
  assert.equal(scheduler.consumers.size, 0);
  const rejected = await scheduler.request(baseRequest({ consumerId: "after-dispose", key: "k", source: "s" })).promise;
  assert.equal(rejected.code, "disposed");
  assert.equal((await blocker.promise).status, "cancelled");
});

test("exposes frozen counts snapshots", async () => {
  const backend = createManualBackend();
  const scheduler = createScheduler(backend);
  const initial = scheduler.counts;
  assert.deepEqual(initial, { generation: 1, queued: 0, active: 0, subscriptions: 0 });
  assert.equal(Object.isFrozen(initial), true);
  assert.deepEqual(Object.keys(initial).sort(), ["active", "generation", "queued", "subscriptions"]);
  const first = scheduler.request(baseRequest({ consumerId: "one", key: "first", source: "first", priority: "edit" }));
  scheduler.request(baseRequest({ consumerId: "two", key: "second", source: "second" }));
  assert.equal(scheduler.counts.queued, 2);
  assert.equal(scheduler.counts.subscriptions, 2);
  await flushMicrotasks();
  assert.equal(scheduler.counts.active, 1);
  assert.equal(scheduler.counts.queued, 1);
  assert.equal(scheduler.counts.subscriptions, 2);
  backend.resolve(0, envelope("first"));
  assert.equal((await first.promise).status, "success");
  await flushMicrotasks();
  backend.resolve(1, envelope("second"));
  await flushMicrotasks();
  assert.deepEqual(scheduler.counts, { generation: 1, queued: 0, active: 0, subscriptions: 0 });
  assert.deepEqual(initial, { generation: 1, queued: 0, active: 0, subscriptions: 0 });
});
