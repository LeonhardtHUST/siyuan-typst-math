import assert from "node:assert/strict";
import test from "node:test";
import {
  captureKey,
  captureSignature,
  createHistoryCapture,
  digestText,
  validateCaptureRequest,
} from "../../src/features/formula-history/capture.ts";

const context = (overrides = {}) => ({
  title: "Doc",
  headingPath: "Intro",
  before: "before text",
  after: "after text",
  blockText: "x + 1",
  ...overrides,
});

const request = (overrides = {}) => ({
  docId: "doc-1",
  blockId: "block-1",
  display: "block",
  slot: null,
  source: "\\t{x + 1}",
  mode: "typst",
  context: context(),
  ...overrides,
});

const fakeClock = (start = 1_000_000) => {
  let current = start;
  const timers = new Map();
  let nextId = 1;
  return {
    now: () => current,
    advance(ms) {
      current += ms;
      for (const [id, timer] of [...timers]) {
        if (timer.at <= current) {
          timers.delete(id);
          timer.callback();
        }
      }
    },
    setTimer(callback, ms) {
      const id = nextId++;
      timers.set(id, { callback, at: current + Math.max(0, ms) });
      return id;
    },
    clearTimer(id) { timers.delete(id); },
    pendingTimers: () => timers.size,
  };
};

test("digest and key helpers are deterministic and distinguish slots/context", () => {
  assert.equal(digestText("abc"), digestText("abc"));
  assert.notEqual(digestText("abc"), digestText("abd"));
  assert.equal(captureKey(request()), captureKey(request()));
  assert.notEqual(captureKey(request()), captureKey(request({ slot: 0, display: "inline" })));
  assert.notEqual(captureSignature(request()), captureSignature(request({ source: "\\t{y}" })));
  assert.notEqual(captureSignature(request()), captureSignature(request({ context: context({ blockText: "changed" }) })));
});

test("invalid requests are rejected without touching storage", () => {
  assert.equal(validateCaptureRequest(request({ docId: "" })), "invalid-doc-id");
  assert.equal(validateCaptureRequest(request({ blockId: "" })), "invalid-block-id");
  assert.equal(validateCaptureRequest(request({ source: "   " })), "empty-source");
  assert.equal(validateCaptureRequest(request({ source: "x".repeat(9000) })), "source-too-large");
  assert.equal(validateCaptureRequest(request({ display: "inline", slot: null })), "invalid-slot");
  assert.equal(validateCaptureRequest(request({ display: "block", slot: 0 })), "invalid-slot");
  assert.equal(validateCaptureRequest(request()), null);
  assert.equal(validateCaptureRequest(request({ display: "inline", slot: 2 })), null);
});

test("settings disabled skips capture and records why", async () => {
  const clock = fakeClock();
  const saved = [];
  const capture = createHistoryCapture(
    () => ({ enabled: false, intervalSec: 30 }),
    { now: clock.now, setTimer: clock.setTimer, clearTimer: clock.clearTimer, sink: { appendCheckpoint: async (checkpoint) => { saved.push(checkpoint); return { ok: true }; } } },
  );
  capture.offer(request());
  clock.advance(60_000);
  await capture.flush();
  assert.equal(saved.length, 0);
  assert.equal(capture.stats().skippedDisabled, 1);
  capture.dispose();
});

test("interval capture keeps only the latest source and writes once", async () => {
  const clock = fakeClock();
  const saved = [];
  const capture = createHistoryCapture(
    () => ({ enabled: true, intervalSec: 30 }),
    { now: clock.now, setTimer: clock.setTimer, clearTimer: clock.clearTimer, sink: { appendCheckpoint: async (checkpoint) => { saved.push(checkpoint); return { ok: true }; } } },
  );
  capture.offer(request({ source: "\\t{a}" }));
  clock.advance(10_000);
  capture.offer(request({ source: "\\t{a + b}" }));
  clock.advance(10_000);
  capture.offer(request({ source: "\\t{a + b + c}" }));
  assert.equal(clock.pendingTimers(), 1, "same formula keeps at most one pending timer");
  clock.advance(30_000);
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(saved.length, 1);
  assert.equal(saved[0].source, "\\t{a + b + c}");
  assert.equal(saved[0].context.headingPath, "Intro");
  capture.dispose();
});

test("immediate capture bypasses the interval and duplicate signatures are skipped", async () => {
  const clock = fakeClock();
  const saved = [];
  const capture = createHistoryCapture(
    () => ({ enabled: true, intervalSec: 300 }),
    { now: clock.now, setTimer: clock.setTimer, clearTimer: clock.clearTimer, sink: { appendCheckpoint: async (checkpoint) => { saved.push(checkpoint); return { ok: true }; } } },
  );
  capture.offer(request({ source: "\\t{same}" }), { immediate: true });
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(saved.length, 1);
  capture.offer(request({ source: "\\t{same}" }));
  capture.offer(request({ source: "\\t{same}" }), { immediate: true });
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(saved.length, 1, "unchanged source is not written again");
  assert.ok(capture.stats().deduped >= 1);
  capture.dispose();
});

test("different formulas are independent and failures are counted, not thrown", async () => {
  const clock = fakeClock();
  const saved = [];
  let fail = false;
  const capture = createHistoryCapture(
    () => ({ enabled: true, intervalSec: 30 }),
    {
      now: clock.now,
      setTimer: clock.setTimer,
      clearTimer: clock.clearTimer,
      sink: {
        appendCheckpoint: async (checkpoint) => {
          if (fail) return { ok: false, reason: "shard-full" };
          saved.push(checkpoint);
          return { ok: true };
        },
      },
    },
  );
  capture.offer(request({ blockId: "a" }));
  capture.offer(request({ blockId: "b" }));
  clock.advance(30_000);
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(saved.length, 2);
  fail = true;
  capture.offer(request({ blockId: "c" }));
  clock.advance(30_000);
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(capture.stats().errors, 1);
  assert.equal(capture.stats().lastError, "shard-full");
  capture.dispose();
});

test("flush writes all pending checkpoints and dispose stops later timers", async () => {
  const clock = fakeClock();
  const saved = [];
  const capture = createHistoryCapture(
    () => ({ enabled: true, intervalSec: 30 }),
    { now: clock.now, setTimer: clock.setTimer, clearTimer: clock.clearTimer, sink: { appendCheckpoint: async (checkpoint) => { saved.push(checkpoint); return { ok: true }; } } },
  );
  capture.offer(request({ blockId: "a", source: "\\t{a}" }));
  capture.offer(request({ blockId: "b", source: "\\t{b}" }));
  await capture.flush();
  assert.equal(saved.length, 2);
  assert.equal(clock.pendingTimers(), 0);
  capture.dispose();
  capture.offer(request({ blockId: "c" }));
  clock.advance(60_000);
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(saved.length, 2, "dispose prevents new captures");
});

test("pending queue is bounded and drops the oldest formula", async () => {
  const clock = fakeClock();
  const saved = [];
  const capture = createHistoryCapture(
    () => ({ enabled: true, intervalSec: 300 }),
    { now: clock.now, setTimer: clock.setTimer, clearTimer: clock.clearTimer, sink: { appendCheckpoint: async (checkpoint) => { saved.push(checkpoint); return { ok: true }; } } },
  );
  for (let index = 0; index < 40; index += 1) {
    clock.advance(1);
    capture.offer(request({ blockId: `b-${index}`, source: `\\t{${index}}` }));
  }
  assert.ok(clock.pendingTimers() <= 32);
  await capture.flush();
  assert.ok(saved.length <= 32);
  capture.dispose();
});

test("reverting a pending edit cancels its timer, and disabling or resetting cancels queued drafts", async () => {
  const clock = fakeClock();
  const saved = [];
  let enabled = true;
  const capture = createHistoryCapture(
    () => ({ enabled, intervalSec: 5 }),
    { ...clock, sink: { appendCheckpoint: async (cp) => { saved.push(cp.source); return { ok: true }; } } },
  );
  capture.offer(request({ source: "A" }));
  await capture.flush();
  capture.offer(request({ source: "B" }));
  capture.offer(request({ source: "A" }));
  assert.equal(clock.pendingTimers(), 0);
  capture.offer(request({ source: "B" }));
  capture.offer(request({ source: "" }));
  assert.equal(clock.pendingTimers(), 0);
  capture.offer(request({ source: "pending" }));
  enabled = false;
  clock.advance(5_000);
  await capture.flush();
  assert.equal(capture.stats().skippedDisabled, 1);
  enabled = true;
  capture.offer(request({ source: "stale" }));
  capture.reset();
  clock.advance(5_000);
  capture.offer(request({ source: "A" }));
  await capture.flush();
  assert.deepEqual(saved, ["A", "A"]);
});

test("immediate drafts and flush wait for in-flight writes and retain only the latest draft", async () => {
  const clock = fakeClock();
  const saved = [];
  const hold = Promise.withResolvers();
  const capture = createHistoryCapture(
    () => ({ enabled: true, intervalSec: 5 }),
    { ...clock, sink: { appendCheckpoint: async (cp) => {
      saved.push(cp.source);
      if (saved.length === 1) await hold.promise;
      return { ok: true };
    } } },
  );
  capture.offer(request({ source: "first" }), { immediate: true });
  capture.offer(request({ source: "intermediate" }));
  clock.advance(5_000);
  capture.offer(request({ source: "final" }), { immediate: true });
  let finished = false;
  const flushing = capture.flush().then(() => { finished = true; });
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(finished, false);
  assert.deepEqual(saved, ["first"]);
  capture.offer(request({ blockId: "other", source: "another" }));
  hold.resolve();
  await flushing;
  assert.deepEqual(saved, ["first", "final", "another"]);
  assert.equal(capture.stats().saved, 3);
  assert.equal(clock.pendingTimers(), 0);
});

test("reset invalidates a queued successor and ignores the result of a previous generation", async () => {
  const clock = fakeClock();
  const saved = [];
  const hold = Promise.withResolvers();
  const capture = createHistoryCapture(
    () => ({ enabled: true, intervalSec: 5 }),
    { ...clock, sink: { appendCheckpoint: async (cp, offeredAt) => {
      saved.push([cp.source, cp.context.inlineSiblings, offeredAt]);
      await hold.promise;
      return { ok: true };
    } } },
  );
  const draft = request({ display: "inline", slot: 0, source: "A", context: context({ inlineSiblings: '["b  c"]' }) });
  capture.offer(draft, { immediate: true });
  capture.offer({ ...draft, source: "B" }, { immediate: true });
  capture.reset();
  clock.advance(10);
  capture.offer({ ...draft, source: "C" });
  clock.advance(10);
  capture.offer(draft);
  clock.advance(5_000);
  hold.resolve();
  await capture.flush();
  assert.deepEqual(saved, [["A", '["b  c"]', 1_000_000], ["A", '["b  c"]', 1_000_020]]);
  assert.equal(capture.stats().saved, 1);
});

test("storage preserves the nearest context without splitting a surrogate pair", async () => {
  const saved = [];
  const capture = createHistoryCapture(
    () => ({ enabled: true, intervalSec: 30 }),
    { now: Date.now, sink: { appendCheckpoint: async cp => { saved.push(cp); return { ok: true }; } } },
  );
  const side = "文".repeat(255);
  capture.offer(request({ context: context({ before: "远😀" + side, after: side + "😀远" }) }), { immediate: true });
  await capture.flush();
  assert.equal(saved[0].context.before, side);
  assert.equal(saved[0].context.after, side);
  capture.dispose();
});
