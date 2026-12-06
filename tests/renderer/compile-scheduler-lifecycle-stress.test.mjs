import assert from "node:assert/strict";
import test from "node:test";
import { setImmediate as nextTurn } from "node:timers/promises";
import { createCompileSchedulerAdapter } from "../../src/renderer/compile-scheduler-adapter.ts";

const CYCLES = 100;
const REPEATED_STARTS = 8;
const SOURCE = "synthetic source";
const SHARED_KEY = "share";
const QUEUE_BYTES = Buffer.byteLength(SHARED_KEY + SOURCE); // All fixture keys are five ASCII bytes.

function holdExecution() {
  const started = Promise.withResolvers();
  const completion = Promise.withResolvers();
  return {
    started: started.promise,
    finish: completion.resolve,
    execute(signal) {
      started.resolve(signal);
      return completion.promise;
    },
  };
}

// Synthetic preparation for the lifecycle row in ENGINEERING_MASTER_PLAN §5.2.
// The adapter exposes jobs and subscriptions, not byte or result-cache counters.
// Probe the queue byte budget and live-key reuse via requests; this does not
// measure OS memory, timer leaks, real Workers, or the host's caches/lifecycle.
test("compile scheduler drains across 100 synthetic create/dispose cycles", { timeout: 30_000 }, async () => {
  let executorStarts = 0;
  const counted = (execute) => (signal) => {
    executorStarts += 1;
    return execute(signal);
  };

  for (let cycle = 1; cycle <= CYCLES; cycle += 1) {
    let measuredOutputs = 0;
    const adapter = createCompileSchedulerAdapter({
      now: () => 0,
      maxQueuedBytes: QUEUE_BYTES,
      measureOutput(result) {
        measuredOutputs += 1;
        return Buffer.byteLength(result);
      },
    });
    const checkCounts = (stage, live = {}) => {
      assert.deepEqual(adapter.counts, {
        generation: 1, queued: 0, active: 0, subscriptions: 0, ...live,
      }, `cycle ${cycle}: ${stage}`);
    };
    const request = (key, execute, target = {}) => ({ target, revision: 1, key, source: SOURCE, execute });
    const startsBefore = executorStarts;
    checkCounts("fresh adapter");

    const shared = holdExecution();
    const sharedExecute = counted(shared.execute);
    const caller = new AbortController();
    const leaving = adapter.compile(request(SHARED_KEY, sharedExecute), caller.signal);
    const staying = adapter.compile(request(SHARED_KEY, sharedExecute));
    const sharedSignal = await shared.started;
    checkCounts("shared execution", { active: 1, subscriptions: 2 });
    assert.equal(executorStarts - startsBefore, 1);

    caller.abort();
    const left = await leaving;
    assert.equal(left.status, "cancelled");
    assert.equal(left.reason, "caller-aborted");
    assert.equal(sharedSignal.aborted, false, "one subscriber must not abort shared work");
    checkCounts("remaining shared subscriber", { active: 1, subscriptions: 1 });
    shared.finish("shared result");
    const stayed = await staying;
    assert.equal(stayed.status, "success");
    assert.equal(stayed.jobId, left.jobId);
    assert.equal(stayed.result, "shared result");
    checkCounts("shared execution completed");

    // Reuse the same completed key/source: live deduplication must not suppress fresh execution.
    let serial = 0;
    const repeat = request("fresh", counted(() => `result ${++serial}`));
    for (let index = 1; index <= REPEATED_STARTS; index += 1) {
      const outcome = await adapter.compile(repeat);
      assert.equal(outcome.status, "success");
      assert.equal(outcome.result, `result ${index}`);
      assert.equal(outcome.bytes, Buffer.byteLength(outcome.result));
      checkCounts(`repeat ${index} completed`);
    }

    const late = holdExecution();
    const active = adapter.compile(request("later", counted(late.execute)));
    const lateSignal = await late.started;
    const queuedRequest = request("queue", counted(() => "unexpected queued result"));
    const queueCaller = new AbortController();
    const queuedBeforeCancel = adapter.compile(queuedRequest, queueCaller.signal);
    checkCounts("queue byte budget occupied", { active: 1, queued: 1, subscriptions: 2 });
    await assert.rejects(adapter.compile(request("extra", queuedRequest.execute)), { code: "queued-bytes-full" });

    queueCaller.abort();
    const cancelled = await queuedBeforeCancel;
    assert.equal(cancelled.status, "cancelled");
    assert.equal(cancelled.reason, "caller-aborted");
    checkCounts("queue cancelled", { active: 1, subscriptions: 1 });
    const queued = adapter.compile(queuedRequest);
    checkCounts("full byte budget reusable after cancellation", { active: 1, queued: 1, subscriptions: 2 });
    assert.equal(lateSignal.aborted, false);

    adapter.dispose();
    assert.equal(lateSignal.aborted, true, "dispose must abort the signal seen by the executor");
    assert.equal(lateSignal.reason, "disposed");
    for (const outcome of await Promise.all([active, queued])) {
      assert.equal(outcome.status, "cancelled");
      assert.equal(outcome.reason, "disposed");
    }
    checkCounts("subscriptions settled but executor has not returned", { active: 1 });

    // Deliberately ignore the abort and resolve successfully. Yield one event-loop
    // turn for the adapter/scheduler promise reactions, not a timed sleep.
    late.finish("late success");
    await nextTurn();
    checkCounts("late execution settled after dispose");
    assert.equal(measuredOutputs, 1 + REPEATED_STARTS, "the disposed result must not reach measurement");
    assert.equal(executorStarts - startsBefore, 2 + REPEATED_STARTS, `cycle ${cycle}: actual executor starts`);
  }

  assert.equal(executorStarts, 1_000);
});
