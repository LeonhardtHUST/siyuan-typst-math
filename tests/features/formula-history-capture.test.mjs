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
