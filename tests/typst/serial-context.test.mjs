import assert from "node:assert/strict";
import test from "node:test";
import {
  SerialContextDisposedError,
  SerialContextExecutor,
  SerialContextQueueFullError,
} from "../../src/typst/serial-context.ts";

const tick = () => new Promise(resolve => setImmediate(resolve));
const identity = context => context;

test("first concurrent requests share lazy creation and run FIFO through failure and disposal", async () => {
  const create = Promise.withResolvers();
  const gate = Promise.withResolvers();
  const events = [];
  const executor = new SerialContextExecutor({
    create() { events.push("create"); return create.promise; },
    release(context) { events.push(context); },
  });
  const state = (queued, active, generation, disposed = false) =>
    assert.deepEqual(executor.snapshot(), {queued, active, generation, disposed});
  await tick();
  state(0, 0, 0);
  assert.deepEqual(events, []);
  const first = executor.run(async context => {
    events.push("first");
    await gate.promise;
    events.push("done");
    return context;
  });
  const failure = new Error("operation failed");
  const second = assert.rejects(executor.run(() => {
    events.push("second");
    throw failure;
  }), error => error === failure);
  const third = executor.run(context => { events.push("third"); return context; });
  await tick();
  state(3, 0, 0);
  const shared = {id:1};
  create.resolve(shared);
  await tick();
  state(2, 1, 1);
  assert.deepEqual(events, ["create", "first"]);
  gate.resolve();
  assert.equal(await first, shared);
  await second;
  assert.equal(await third, shared);
  assert.equal(await executor.run(identity), shared);
  state(0, 0, 1);
  assert.equal(executor.lastReleaseFailure(), undefined);
  await executor.dispose();
  state(0, 0, 1, true);
  assert.deepEqual(events, ["create", "first", "done", "second", "third", shared]);
});

test("creation failures reject only their request, allowing idle and queued retry", async () => {
  let attempts = 0;
  const executor = new SerialContextExecutor({
    async create() {
      if (++attempts < 3) throw new Error("creation failed");
      return attempts;
    },
  });
  await assert.rejects(executor.run(identity), /creation failed/);
  assert.equal(executor.snapshot().generation, 0);
  assert.equal(executor.snapshot().queued, 0);
  const failed = executor.run(identity);
  const next = executor.run(identity);
  await assert.rejects(failed, /creation failed/);
  assert.equal(await next, 3);
  assert.equal(executor.snapshot().generation, 1);
  await executor.dispose();
});

test("failed work counts toward rotation, failed replacement keeps old context for a full threshold", async () => {
  const events = [], errors = [];
  let attempts = 0;
  const failure = new Error("replacement failed");
  const executor = new SerialContextExecutor({
    rotateAfter: 2,
    async create() {
      events.push("create:" + ++attempts);
      if (attempts === 2) throw failure;
      return {id: attempts};
    },
    release(context) { events.push("release:" + context.id); },
    onRotationError: error => errors.push(error),
  });
  await assert.rejects(executor.run(async () => { throw new Error("compile"); }), /compile/);
  const first = await executor.run(identity);
  await tick();
  assert.deepEqual(errors, [failure]);
  assert.equal(executor.snapshot().generation, 1);
  assert.equal(await executor.run(identity), first);
  await tick();
  assert.equal(attempts, 2);
  assert.equal(await executor.run(identity), first);
  await tick();
  assert.deepEqual(events, ["create:1", "create:2", "create:3", "release:1"]);
  assert.equal(executor.snapshot().generation, 2);
  assert.equal((await executor.run(identity)).id, 3);
  await executor.dispose();
});

test("release failure during rotation is reported once without stopping queued work or disposal", async () => {
  const failure = new Error("release failed");
  const released = [], errors = [];
  let id = 0;
  const executor = new SerialContextExecutor({
    rotateAfter: 1,
    create: async () => ++id,
    release(context) {
      released.push(context);
      if (context === 1) throw failure;
    },
    onRotationError: error => errors.push(error),
  });
  assert.deepEqual(await Promise.all([executor.run(identity), executor.run(identity)]), [1, 2]);
  await tick();
  assert.deepEqual(released, [1, 2]);
  assert.equal(executor.lastReleaseFailure(), failure);
  assert.deepEqual(errors, [failure]);
  assert.equal(executor.snapshot().generation, 3);
  await executor.dispose();
  assert.deepEqual(released, [1, 2, 3]);
});

test("disposal drains an active operation exactly once, retaining the final release result", async () => {
  for (const failure of [null, new Error("release failed")]) {
    const events = [];
    const gate = Promise.withResolvers();
    const executor = new SerialContextExecutor({
      rotateAfter: 1,
      create: async () => ({}),
      release() {
        events.push("release");
        if (failure) throw failure;
      },
    });
    const active = executor.run(async () => {
      events.push("start");
      await gate.promise;
      events.push("end");
      return "done";
    });
    await tick();
    const disposing = executor.dispose();
    assert.equal(executor.dispose(), disposing);
    await assert.rejects(executor.run(identity), SerialContextDisposedError);
    gate.resolve();
    assert.equal(await active, "done");
    if (failure) {
      await assert.rejects(disposing, error => error === failure);
      await assert.rejects(executor.dispose(), error => error === failure);
      assert.equal(executor.lastReleaseFailure(), failure);
    } else await disposing;
    assert.deepEqual(events, ["start", "end", "release"]);
    assert.equal(executor.snapshot().disposed, true);
  }
});

test("disposal during initial creation rejects queued work and releases only a completed context", async () => {
  for (const succeeds of [true, false]) {
    const gate = Promise.withResolvers();
    const events = [];
    const executor = new SerialContextExecutor({
      maxQueued: 2,
      create: () => gate.promise,
      release: context => events.push(context),
    });
    const submit = () => executor.run(() => events.push("unexpected operation"));
    const pending = [submit(), submit()];
    await assert.rejects(submit(), SerialContextQueueFullError);
    const disposing = executor.dispose();
    await Promise.all(pending.map(job => assert.rejects(job, SerialContextDisposedError)));
    assert.equal(executor.snapshot().queued, 0);
    if (succeeds) gate.resolve(7);
    else gate.reject(new Error("creation failed"));
    await disposing;
    await tick();
    assert.equal(executor.snapshot().generation, 0);
    assert.deepEqual(events, succeeds ? [7] : []);
  }
});

test("disposal during rotation releases the late replacement before the original", async () => {
  const gate = Promise.withResolvers();
  const released = [];
  let attempts = 0;
  const executor = new SerialContextExecutor({
    rotateAfter: 1,
    create: async () => ++attempts === 1 ? 1 : gate.promise,
    release: context => released.push(context),
  });
  await executor.run(identity);
  await tick();
  assert.equal(attempts, 2);
  const disposing = executor.dispose();
  gate.resolve(2);
  await disposing;
  assert.deepEqual(released, [2, 1]);
  assert.equal(executor.snapshot().generation, 1);
});

test("default, custom and zero queue capacities reject overflow before dispatch", async () => {
  for (const options of [{}, {maxQueued: 2}, {maxQueued: 0}]) {
    const capacity = options.maxQueued ?? 256;
    const gate = Promise.withResolvers();
    const seen = [];
    const executor = new SerialContextExecutor({...options, create: () => gate.promise});
    const ids = Array.from({length: capacity}, (_, i) => i);
    const accepted = ids.map(id => executor.run(() => { seen.push(id); return id; }));
    await assert.rejects(executor.run(() => seen.push("overflow")),
      error => error instanceof SerialContextQueueFullError && error.maxQueued === capacity);
    assert.equal(executor.snapshot().queued, capacity);
    gate.resolve({});
    assert.deepEqual(await Promise.all(accepted), ids);
    assert.deepEqual(seen, ids);
    assert.equal(executor.snapshot().generation, capacity ? 1 : 0);
    await executor.dispose();
  }
});

test("validates constructor options and operations", async () => {
  const create = async () => ({});
  for (const options of [null, {}, {create, release: "release"}, {create, onRotationError: 1}])
    assert.throws(() => new SerialContextExecutor(options), TypeError);
  for (const key of ["maxQueued", "rotateAfter"])
    for (const value of [-1, 1.5, Number.MAX_SAFE_INTEGER + 2])
      assert.throws(() => new SerialContextExecutor({create, [key]: value}), RangeError);
  const executor = new SerialContextExecutor({create});
  await assert.rejects(executor.run(null), TypeError);
  await executor.dispose();
});
