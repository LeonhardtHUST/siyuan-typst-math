import assert from "node:assert/strict";
import test from "node:test";
import {
  SerialContextDisposedError,
  SerialContextExecutor,
  SerialContextQueueFullError,
} from "../../src/typst/serial-context.ts";

function createDeferred() {
  let resolvePromise;
  let rejectPromise;
  const promise = new Promise((resolve, reject) => {
    resolvePromise = resolve;
    rejectPromise = reject;
  });
  return { promise, resolve: resolvePromise, reject: rejectPromise };
}

function flushMicrotasks() {
  return new Promise((resolve) => setImmediate(resolve));
}

test("does not create a context before the first run", async () => {
  let createCount = 0;
  const executor = new SerialContextExecutor({
    create: async () => {
      createCount += 1;
      return { id: createCount };
    },
  });
  assert.equal(executor.snapshot().generation, 0);
  await flushMicrotasks();
  assert.equal(createCount, 0);
  await executor.run(() => "first");
  assert.equal(createCount, 1);
  assert.equal(executor.snapshot().generation, 1);
  await executor.dispose();
});

test("reuses one context for sequential runs", async () => {
  const contexts = [];
  const executor = new SerialContextExecutor({
    create: async () => {
      const context = { id: contexts.length + 1 };
      contexts.push(context);
      return context;
    },
  });
  assert.equal(await executor.run((context) => context.id), 1);
  assert.equal(await executor.run((context) => context.id), 1);
  assert.equal(contexts.length, 1);
  assert.equal(executor.snapshot().generation, 1);
  await executor.dispose();
});

test("runs concurrent jobs one at a time in FIFO order", async () => {
  const executor = new SerialContextExecutor({
    create: async () => ({ id: 1 }),
  });
  const events = [];
  const firstGate = createDeferred();
  const secondGate = createDeferred();
  let running = 0;
  let maximumRunning = 0;
  const first = executor.run(async () => {
    running += 1;
    maximumRunning = Math.max(maximumRunning, running);
    events.push("first:start");
    await firstGate.promise;
    events.push("first:end");
    running -= 1;
    return "first-result";
  });
  const second = executor.run(async () => {
    running += 1;
    maximumRunning = Math.max(maximumRunning, running);
    events.push("second:start");
    await secondGate.promise;
    events.push("second:end");
    running -= 1;
    return "second-result";
  });
  await flushMicrotasks();
  assert.deepEqual(events, ["first:start"]);
  assert.equal(executor.snapshot().queued, 1);
  assert.equal(executor.snapshot().active, 1);
  firstGate.resolve();
  assert.equal(await first, "first-result");
  await flushMicrotasks();
  assert.deepEqual(events, ["first:start", "first:end", "second:start"]);
  secondGate.resolve();
  assert.equal(await second, "second-result");
  assert.equal(maximumRunning, 1);
});

test("creates one context for concurrent first runs", async () => {
  let createCount = 0;
  const executor = new SerialContextExecutor({
    create: async () => {
      createCount += 1;
      return { id: createCount };
    },
  });
  const results = await Promise.all([
    executor.run((context) => context.id),
    executor.run((context) => context.id + 1),
    executor.run((context) => context.id + 2),
  ]);
  assert.deepEqual(results, [1, 2, 3]);
  assert.equal(createCount, 1);
  assert.equal(executor.snapshot().generation, 1);
});

test("rejects only the first job when creation fails and the next job retries", async () => {
  let createCount = 0;
  const executor = new SerialContextExecutor({
    create: async () => {
      createCount += 1;
      if (createCount === 1) {
        throw new Error("first creation failed");
      }
      return { id: createCount };
    },
  });
  const first = executor.run(() => "first-result");
  const second = executor.run((context) => context.id);
  await assert.rejects(
    first,
    (failure) => failure.message === "first creation failed",
  );
  assert.equal(await second, 2);
  assert.equal(createCount, 2);
  assert.equal(executor.snapshot().generation, 1);
});

test("retries creation on a later run after a failed creation", async () => {
  let createCount = 0;
  const executor = new SerialContextExecutor({
    create: async () => {
      createCount += 1;
      if (createCount === 1) {
        throw new Error("initial failure");
      }
      return { id: createCount };
    },
  });
  await assert.rejects(executor.run(() => "unused"), /initial failure/);
  assert.equal(executor.snapshot().generation, 0);
  assert.equal(executor.snapshot().queued, 0);
  assert.equal(await executor.run((context) => context.id), 2);
  assert.equal(executor.snapshot().generation, 1);
});

test("keeps processing queued jobs after an operation throws", async () => {
  const executor = new SerialContextExecutor({
    create: async () => ({ id: 1 }),
  });
  const operationFailure = new Error("operation failed");
  const first = executor.run(() => {
    throw operationFailure;
  });
  const second = executor.run((context) => context.id);
  await assert.rejects(first, (failure) => failure === operationFailure);
  assert.equal(await second, 1);
  assert.equal(executor.snapshot().active, 0);
  assert.equal(executor.snapshot().queued, 0);
});

test("counts failed operations toward rotation", async () => {
  const operationFailure = new Error("operation failed");
  let createCount = 0;
  const executor = new SerialContextExecutor({
    rotateAfter: 2,
    create: async () => {
      createCount += 1;
      return { id: createCount };
    },
  });
  await assert.rejects(
    executor.run(async () => {
      throw operationFailure;
    }),
    (failure) => failure === operationFailure,
  );
  await executor.run(() => "second");
  await flushMicrotasks();
  assert.equal(createCount, 2);
  assert.equal(executor.snapshot().generation, 2);
  await executor.dispose();
});

test("creates a replacement and releases the old context at the rotation boundary", async () => {
  const events = [];
  let createCount = 0;
  const executor = new SerialContextExecutor({
    rotateAfter: 2,
    create: async () => {
      createCount += 1;
      events.push(`create:${createCount}`);
      return { id: createCount };
    },
    release: (context) => {
      events.push(`release:${context.id}`);
    },
  });
  await executor.run((context) => {
    events.push(`run:${context.id}:first`);
    return "first";
  });
  await executor.run((context) => {
    events.push(`run:${context.id}:second`);
    return "second";
  });
  await flushMicrotasks();
  assert.deepEqual(events, [
    "create:1",
    "run:1:first",
    "run:1:second",
    "create:2",
    "release:1",
  ]);
  assert.equal(executor.snapshot().generation, 2);
  await executor.dispose();
});

test("uses the replacement context for later runs", async () => {
  let createCount = 0;
  const executor = new SerialContextExecutor({
    rotateAfter: 1,
    create: async () => {
      createCount += 1;
      return { id: createCount };
    },
  });
  assert.equal(await executor.run((context) => context.id), 1);
  await flushMicrotasks();
  assert.equal(executor.snapshot().generation, 2);
  assert.equal(await executor.run((context) => context.id), 2);
  await executor.dispose();
});

test("keeps the old context usable when replacement creation fails", async () => {
  const rotationFailures = [];
  let createCount = 0;
  const executor = new SerialContextExecutor({
    rotateAfter: 1,
    create: async () => {
      createCount += 1;
      if (createCount === 2) {
        throw new Error("replacement failed");
      }
      return { id: createCount };
    },
    onRotationError: (failure) => rotationFailures.push(failure),
  });
  assert.equal(await executor.run((context) => context.id), 1);
  await flushMicrotasks();
  assert.equal(executor.snapshot().generation, 1);
  assert.equal(rotationFailures.length, 1);
  assert.equal(await executor.run((context) => context.id), 1);
  await executor.dispose();
});

test("reports replacement creation failures through onRotationError", async () => {
  const rotationFailures = [];
  let createCount = 0;
  const executor = new SerialContextExecutor({
    rotateAfter: 1,
    create: async () => {
      createCount += 1;
      if (createCount === 2) {
        throw new Error("replacement failed");
      }
      return { id: createCount };
    },
    onRotationError: (failure) => rotationFailures.push(failure),
  });
  await executor.run(() => undefined);
  await flushMicrotasks();
  assert.equal(rotationFailures.length, 1);
  assert.match(rotationFailures[0].message, /replacement failed/);
  assert.equal(executor.snapshot().generation, 1);
  await executor.dispose();
});

test("retries rotation only after another full threshold", async () => {
  const rotationFailures = [];
  let createCount = 0;
  const executor = new SerialContextExecutor({
    rotateAfter: 2,
    create: async () => {
      createCount += 1;
      if (createCount === 2) {
        throw new Error("replacement failed");
      }
      return { id: createCount };
    },
    onRotationError: (failure) => rotationFailures.push(failure),
  });
  await executor.run(() => undefined);
  await executor.run(() => undefined);
  await flushMicrotasks();
  assert.equal(createCount, 2);
  assert.equal(rotationFailures.length, 1);
  assert.equal(executor.snapshot().generation, 1);
  await executor.run(() => undefined);
  await flushMicrotasks();
  assert.equal(createCount, 2);
  await executor.run(() => undefined);
  await flushMicrotasks();
  assert.equal(createCount, 3);
  assert.equal(executor.snapshot().generation, 2);
  await executor.dispose();
});

test("reports a rotation release failure without retrying the release", async () => {
  const releaseFailure = new Error("release failed");
  const released = [];
  const rotationFailures = [];
  let createCount = 0;
  const executor = new SerialContextExecutor({
    rotateAfter: 1,
    create: async () => {
      createCount += 1;
      return { id: createCount };
    },
    release: (context) => {
      released.push(context.id);
      if (context.id === 1) {
        throw releaseFailure;
      }
    },
    onRotationError: (failure) => rotationFailures.push(failure),
  });
  assert.equal(await executor.run((context) => context.id), 1);
  await flushMicrotasks();
  assert.equal(executor.lastReleaseFailure(), releaseFailure);
  assert.deepEqual(rotationFailures, [releaseFailure]);
  assert.equal(executor.snapshot().generation, 2);
  assert.equal(await executor.run((context) => context.id), 2);
  await flushMicrotasks();
  assert.deepEqual(released, [1, 2]);
  await executor.dispose();
  assert.deepEqual(released, [1, 2, 3]);
});

test("continues queued jobs after a rotation release failure", async () => {
  const releaseFailure = new Error("release failed");
  let createCount = 0;
  const executor = new SerialContextExecutor({
    rotateAfter: 1,
    create: async () => {
      createCount += 1;
      return { id: createCount };
    },
    release: (context) => {
      if (context.id === 1) {
        throw releaseFailure;
      }
    },
  });
  const results = await Promise.all([
    executor.run((context) => context.id),
    executor.run((context) => context.id),
    executor.run((context) => context.id),
  ]);
  assert.deepEqual(results, [1, 2, 3]);
  assert.equal(executor.lastReleaseFailure(), releaseFailure);
  await executor.dispose();
});

test("dispose resolves when only a rotation release failed", async () => {
  const releaseFailure = new Error("release failed");
  let createCount = 0;
  const executor = new SerialContextExecutor({
    rotateAfter: 1,
    create: async () => {
      createCount += 1;
      return { id: createCount };
    },
    release: (context) => {
      if (context.id === 1) {
        throw releaseFailure;
      }
    },
  });
  await executor.run(() => "result");
  await flushMicrotasks();
  await executor.dispose();
  assert.equal(executor.lastReleaseFailure(), releaseFailure);
  assert.equal(executor.snapshot().disposed, true);
});

test("never releases a context while its operation is active", async () => {
  let active = false;
  const releaseChecks = [];
  let createCount = 0;
  const executor = new SerialContextExecutor({
    rotateAfter: 1,
    create: async () => {
      createCount += 1;
      return { id: createCount };
    },
    release: () => {
      releaseChecks.push(active);
    },
  });
  await executor.run(async () => {
    active = true;
    await Promise.resolve();
    await Promise.resolve();
    active = false;
  });
  await flushMicrotasks();
  await executor.dispose();
  assert.deepEqual(releaseChecks, [false, false]);
});

test("dispose rejects queued jobs without running them", async () => {
  const events = [];
  const createGate = createDeferred();
  const executor = new SerialContextExecutor({
    create: () => createGate.promise,
  });
  const first = executor.run(() => {
    events.push("first");
    return "first";
  });
  const second = executor.run(() => {
    events.push("second");
    return "second";
  });
  await flushMicrotasks();
  const disposing = executor.dispose();
  await assert.rejects(
    first,
    (failure) => failure instanceof SerialContextDisposedError,
  );
  await assert.rejects(
    second,
    (failure) => failure instanceof SerialContextDisposedError,
  );
  assert.equal(executor.snapshot().queued, 0);
  createGate.resolve({ id: 1 });
  await disposing;
  assert.deepEqual(events, []);
});

test("dispose lets the active operation finish before releasing", async () => {
  const events = [];
  const operationGate = createDeferred();
  let active = false;
  let releaseWhileActive = null;
  const executor = new SerialContextExecutor({
    create: async () => ({ id: 1 }),
    release: (context) => {
      releaseWhileActive = active;
      events.push(`release:${context.id}`);
    },
  });
  const running = executor.run(async (context) => {
    active = true;
    events.push(`start:${context.id}`);
    await operationGate.promise;
    events.push(`end:${context.id}`);
    active = false;
    return "done";
  });
  await flushMicrotasks();
  const disposing = executor.dispose();
  await assert.rejects(
    executor.run(() => "late"),
    (failure) => failure instanceof SerialContextDisposedError,
  );
  operationGate.resolve();
  assert.equal(await running, "done");
  await disposing;
  assert.deepEqual(events, ["start:1", "end:1", "release:1"]);
  assert.equal(releaseWhileActive, false);
});

test("releases a context created after disposal starts", async () => {
  const events = [];
  const createGate = createDeferred();
  const executor = new SerialContextExecutor({
    create: () => createGate.promise,
    release: (context) => {
      events.push(`release:${context.id}`);
    },
  });
  const running = executor.run(() => {
    events.push("operation");
    return "value";
  });
  await flushMicrotasks();
  const disposing = executor.dispose();
  createGate.resolve({ id: 7 });
  await assert.rejects(
    running,
    (failure) => failure instanceof SerialContextDisposedError,
  );
  await disposing;
  assert.deepEqual(events, ["release:7"]);
  assert.equal(executor.snapshot().generation, 0);
});

test("rejects a pending job with DisposedError when creation fails during disposal", async () => {
  const createGate = createDeferred();
  const executor = new SerialContextExecutor({
    create: () => createGate.promise,
  });
  const running = executor.run(() => "value");
  await flushMicrotasks();
  const disposing = executor.dispose();
  createGate.reject(new Error("creation failed"));
  await assert.rejects(
    running,
    (failure) => failure instanceof SerialContextDisposedError,
  );
  await disposing;
  assert.equal(executor.snapshot().generation, 0);
});

test("releases a replacement created after disposal starts during rotation", async () => {
  const events = [];
  const replacementGate = createDeferred();
  let createCount = 0;
  const executor = new SerialContextExecutor({
    rotateAfter: 1,
    create: async () => {
      createCount += 1;
      if (createCount === 1) {
        return { id: 1 };
      }
      return replacementGate.promise;
    },
    release: (context) => {
      events.push(`release:${context.id}`);
    },
  });
  await executor.run(() => undefined);
  await flushMicrotasks();
  assert.equal(createCount, 2);
  const disposing = executor.dispose();
  replacementGate.resolve({ id: 2 });
  await disposing;
  await flushMicrotasks();
  assert.deepEqual(events, ["release:2", "release:1"]);
  assert.equal(executor.snapshot().generation, 1);
});

test("repeated dispose calls share one promise and release once", async () => {
  let releaseCount = 0;
  const executor = new SerialContextExecutor({
    create: async () => ({ id: 1 }),
    release: () => {
      releaseCount += 1;
    },
  });
  await executor.run(() => undefined);
  const first = executor.dispose();
  const second = executor.dispose();
  assert.equal(first, second);
  await first;
  await second;
  assert.equal(releaseCount, 1);
  assert.equal(executor.snapshot().disposed, true);
});

test("dispose rejects with the original release failure and new runs reject", async () => {
  const releaseFailure = new Error("release failed");
  const executor = new SerialContextExecutor({
    create: async () => ({ id: 1 }),
    release: () => {
      throw releaseFailure;
    },
  });
  await executor.run(() => undefined);
  const disposing = executor.dispose();
  await assert.rejects(disposing, (failure) => failure === releaseFailure);
  await assert.rejects(
    executor.dispose(),
    (failure) => failure === releaseFailure,
  );
  await assert.rejects(
    executor.run(() => undefined),
    (failure) => failure instanceof SerialContextDisposedError,
  );
  assert.equal(executor.lastReleaseFailure(), releaseFailure);
  assert.equal(executor.snapshot().disposed, true);
});

test("rejects jobs beyond the default queue capacity", async () => {
  const createGate = createDeferred();
  const executor = new SerialContextExecutor({
    create: () => createGate.promise,
  });
  const running = [];
  for (let index = 0; index < 256; index += 1) {
    running.push(executor.run(() => index));
  }
  const overflow = executor.run(() => "overflow");
  await assert.rejects(
    overflow,
    (failure) => failure instanceof SerialContextQueueFullError,
  );
  assert.equal(executor.snapshot().queued, 256);
  createGate.resolve({ id: 1 });
  const results = await Promise.all(running);
  const expected = [];
  for (let index = 0; index < 256; index += 1) {
    expected.push(index);
  }
  assert.deepEqual(results, expected);
  assert.equal(executor.snapshot().generation, 1);
});

test("honours a configured queue capacity and skips rejected jobs", async () => {
  const createGate = createDeferred();
  const executed = [];
  const executor = new SerialContextExecutor({
    maxQueued: 2,
    create: () => createGate.promise,
  });
  const first = executor.run(() => {
    executed.push("first");
    return "first";
  });
  const second = executor.run(() => {
    executed.push("second");
    return "second";
  });
  await assert.rejects(
    executor.run(() => {
      executed.push("third");
      return "third";
    }),
    (failure) => failure instanceof SerialContextQueueFullError,
  );
  createGate.resolve({ id: 1 });
  assert.deepEqual(await Promise.all([first, second]), ["first", "second"]);
  assert.deepEqual(executed, ["first", "second"]);
});

test("rejects every job when the queue capacity is zero", async () => {
  const executor = new SerialContextExecutor({
    maxQueued: 0,
    create: async () => ({ id: 1 }),
  });
  const failure = await executor.run(() => "never").catch((error) => error);
  assert.equal(failure instanceof SerialContextQueueFullError, true);
  assert.equal(failure.maxQueued, 0);
  await executor.dispose();
});

test("reports queue, activity, generation and disposal without a context", async () => {
  const createGate = createDeferred();
  const operationGate = createDeferred();
  const executor = new SerialContextExecutor({
    create: () => createGate.promise,
  });
  assert.deepEqual(executor.snapshot(), {
    queued: 0,
    active: 0,
    generation: 0,
    disposed: false,
  });
  const first = executor.run(async () => {
    await operationGate.promise;
    return "first";
  });
  const second = executor.run(() => "second");
  await flushMicrotasks();
  assert.deepEqual(executor.snapshot(), {
    queued: 2,
    active: 0,
    generation: 0,
    disposed: false,
  });
  createGate.resolve({ secret: "context" });
  await flushMicrotasks();
  assert.deepEqual(executor.snapshot(), {
    queued: 1,
    active: 1,
    generation: 1,
    disposed: false,
  });
  operationGate.resolve();
  assert.equal(await first, "first");
  assert.equal(await second, "second");
  assert.deepEqual(executor.snapshot(), {
    queued: 0,
    active: 0,
    generation: 1,
    disposed: false,
  });
  await executor.dispose();
  assert.deepEqual(executor.snapshot(), {
    queued: 0,
    active: 0,
    generation: 1,
    disposed: true,
  });
});

test("keeps generation stable across runs and failed operations", async () => {
  const operationFailure = new Error("operation failed");
  const executor = new SerialContextExecutor({
    create: async () => ({ id: 1 }),
  });
  await executor.run(() => "first");
  await assert.rejects(
    executor.run(async () => {
      throw operationFailure;
    }),
    (failure) => failure === operationFailure,
  );
  await executor.run(() => "second");
  assert.equal(executor.snapshot().generation, 1);
  assert.equal(executor.lastReleaseFailure(), undefined);
  await executor.dispose();
});

test("raises no unhandled rejections for capacity and disposal failures", async () => {
  const unhandled = [];
  const listener = (failure) => unhandled.push(failure);
  process.on("unhandledRejection", listener);
  try {
    const createGate = createDeferred();
    const executor = new SerialContextExecutor({
      maxQueued: 1,
      create: () => createGate.promise,
    });
    const queued = executor.run(() => "queued");
    const overflow = executor.run(() => "overflow");
    await assert.rejects(
      overflow,
      (failure) => failure instanceof SerialContextQueueFullError,
    );
    const disposing = executor.dispose();
    await assert.rejects(
      queued,
      (failure) => failure instanceof SerialContextDisposedError,
    );
    createGate.resolve({ id: 1 });
    await disposing;
    await flushMicrotasks();
    assert.deepEqual(unhandled, []);
  } finally {
    process.off("unhandledRejection", listener);
  }
});

test("validates constructor options and operations", async () => {
  assert.throws(() => new SerialContextExecutor(null), TypeError);
  assert.throws(() => new SerialContextExecutor({}), TypeError);
  assert.throws(
    () =>
      new SerialContextExecutor({
        create: async () => ({}),
        release: "release",
      }),
    TypeError,
  );
  assert.throws(
    () =>
      new SerialContextExecutor({
        create: async () => ({}),
        onRotationError: 1,
      }),
    TypeError,
  );
  assert.throws(
    () =>
      new SerialContextExecutor({
        create: async () => ({}),
        rotateAfter: -1,
      }),
    RangeError,
  );
  assert.throws(
    () =>
      new SerialContextExecutor({
        create: async () => ({}),
        rotateAfter: 1.5,
      }),
    RangeError,
  );
  assert.throws(
    () =>
      new SerialContextExecutor({
        create: async () => ({}),
        maxQueued: -1,
      }),
    RangeError,
  );
  assert.throws(
    () =>
      new SerialContextExecutor({
        create: async () => ({}),
        rotateAfter: Number.MAX_SAFE_INTEGER + 2,
      }),
    RangeError,
  );
  assert.throws(
    () =>
      new SerialContextExecutor({
        create: async () => ({}),
        maxQueued: Number.MAX_SAFE_INTEGER + 2,
      }),
    RangeError,
  );
  const executor = new SerialContextExecutor({
    create: async () => ({}),
  });
  await assert.rejects(executor.run(null), TypeError);
  await executor.dispose();
});
