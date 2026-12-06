import assert from "node:assert/strict";
import test from "node:test";
import {
  TemporarySourceCleanupError,
  withTemporarySource,
} from "../../src/typst/temporary-source.ts";

function createCompiler(overrides = {}) {
  const events = [];
  const compiler = {
    events,
    addSource(path, source) {
      events.push({ type: "add", path, source });
    },
    unmapShadow(path) {
      events.push({ type: "unmap", path });
    },
    ...overrides,
  };
  return compiler;
}

test("adds the source before the operation and unmaps once after success", async () => {
  const compiler = createCompiler();
  const result = await withTemporarySource(
    compiler,
    "/tmp/block.typ",
    "block source",
    async () => {
      compiler.events.push({ type: "operation" });
      return 42;
    },
  );
  assert.equal(result, 42);
  assert.deepEqual(
    compiler.events.map((event) => event.type),
    ["add", "operation", "unmap"],
  );
  assert.equal(compiler.events.filter((event) => event.type === "unmap").length, 1);
});

test("passes the exact path and source to the compiler interface", async () => {
  const compiler = createCompiler();
  await withTemporarySource(compiler, "/tmp/exact.typ", "exact source", () => undefined);
  assert.deepEqual(compiler.events[0], {
    type: "add",
    path: "/tmp/exact.typ",
    source: "exact source",
  });
  assert.deepEqual(compiler.events[1], { type: "unmap", path: "/tmp/exact.typ" });
});

test("returns the expected compile error value and still unmaps", async () => {
  const compiler = createCompiler();
  const expectedOutcome = { status: "compile-error", result: null };
  const result = await withTemporarySource(
    compiler,
    "/tmp/error.typ",
    "error source",
    () => expectedOutcome,
  );
  assert.equal(result, expectedOutcome);
  assert.deepEqual(
    compiler.events.map((event) => event.type),
    ["add", "unmap"],
  );
});

test("releases the source when a compile-like operation throws", async () => {
  const compiler = createCompiler();
  const compileFailure = new Error("compile failed");
  await assert.rejects(
    withTemporarySource(compiler, "/tmp/compile.typ", "source", () => {
      throw compileFailure;
    }),
    (failure) => failure === compileFailure,
  );
  assert.deepEqual(
    compiler.events.map((event) => event.type),
    ["add", "unmap"],
  );
});

test("releases the source when a render-like operation throws", async () => {
  const compiler = createCompiler();
  const renderFailure = new Error("render failed");
  await assert.rejects(
    withTemporarySource(compiler, "/tmp/render.typ", "source", async () => {
      throw renderFailure;
    }),
    (failure) => failure === renderFailure,
  );
  assert.deepEqual(
    compiler.events.map((event) => event.type),
    ["add", "unmap"],
  );
});

test("releases the source when a query-like operation throws", async () => {
  const compiler = createCompiler();
  const queryFailure = new Error("query failed");
  await assert.rejects(
    withTemporarySource(compiler, "/tmp/query.typ", "source", () => {
      throw queryFailure;
    }),
    (failure) => failure === queryFailure,
  );
  assert.equal(compiler.events.filter((event) => event.type === "unmap").length, 1);
});

test("does not unmap when addSource throws", async () => {
  const addFailure = new Error("add failed");
  const compiler = createCompiler({
    addSource() {
      throw addFailure;
    },
  });
  await assert.rejects(
    withTemporarySource(compiler, "/tmp/add.typ", "source", () => undefined),
    (failure) => failure === addFailure,
  );
  assert.deepEqual(compiler.events, []);
});

test("surfaces an unmap failure after a successful operation", async () => {
  const cleanupFailure = new Error("unmap failed");
  const compiler = createCompiler({
    unmapShadow() {
      throw cleanupFailure;
    },
  });
  await assert.rejects(
    withTemporarySource(compiler, "/tmp/cleanup.typ", "source", () => "rendered"),
    (failure) => failure === cleanupFailure,
  );
});

test("exposes both operation and cleanup failures when both throw", async () => {
  const operationFailure = new Error("compile failed");
  const cleanupFailure = new Error("unmap failed");
  const compiler = createCompiler({
    unmapShadow() {
      throw cleanupFailure;
    },
  });
  await assert.rejects(
    withTemporarySource(compiler, "/tmp/both.typ", "source", () => {
      throw operationFailure;
    }),
    (failure) => {
      assert.equal(failure instanceof TemporarySourceCleanupError, true);
      assert.equal(failure.path, "/tmp/both.typ");
      assert.equal(failure.operationFailure, operationFailure);
      assert.equal(failure.cleanupFailure, cleanupFailure);
      assert.match(failure.message, /could not be unmapped/);
      return true;
    },
  );
});

test("awaits an asynchronous operation before unmapping", async () => {
  const compiler = createCompiler();
  const result = await withTemporarySource(
    compiler,
    "/tmp/async.typ",
    "source",
    async () => {
      await new Promise((resolve) => setTimeout(resolve, 5));
      compiler.events.push({ type: "operation-complete" });
      return "svg";
    },
  );
  assert.equal(result, "svg");
  assert.deepEqual(
    compiler.events.map((event) => event.type),
    ["add", "operation-complete", "unmap"],
  );
});
