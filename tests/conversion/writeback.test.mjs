import assert from "node:assert/strict";
import test from "node:test";
import {
  writeConversion,
  writeConversionBatch,
} from "../../src/features/conversion/writeback.ts";

const makeDeps = (initial, options = {}) => {
  const store = new Map(Object.entries(initial));
  const calls = [];
  return {
    store,
    calls,
    deps: {
      async readSource(id) {
        calls.push(["read", id]);
        return store.has(id) ? store.get(id) : null;
      },
      async writeSource(id, source) {
        calls.push(["write", id, source]);
        if (options.failWrite === id) throw new Error("transaction rejected");
        if (options.ignoreWrite === id) return;
        store.set(id, source);
      },
    },
  };
};

test("成功路径：读 → 核对 → 写 → 读回验证", async () => {
  const { deps, store, calls } = makeDeps({ a: "\\frac{1}{2}" });
  const result = await writeConversion({ id: "a", source: "\\frac{1}{2}", target: "frac(1, 2)" }, deps);
  assert.deepEqual(result, { status: "written", id: "a", target: "frac(1, 2)" });
  assert.deepEqual(calls, [["read", "a"], ["write", "a", "frac(1, 2)"], ["read", "a"]]);
  assert.equal(store.get("a"), "frac(1, 2)");
});

test("源已变：stale 且绝不写入", async () => {
  const { deps, store, calls } = makeDeps({ a: "x + 1" });
  const result = await writeConversion({ id: "a", source: "x", target: "y" }, deps);
  assert.equal(result.status, "stale");
  assert.equal(result.expected, "x");
  assert.equal(result.actual, "x + 1");
  assert.equal(store.get("a"), "x + 1", "stale 时不能覆盖");
  assert.deepEqual(calls, [["read", "a"]]);
});

test("目标不存在：missing，不尝试写", async () => {
  const { deps, calls } = makeDeps({});
  const result = await writeConversion({ id: "gone", source: "x", target: "y" }, deps);
  assert.deepEqual(result, { status: "missing", id: "gone" });
  assert.deepEqual(calls, [["read", "gone"]]);
});

test("写入抛错：write-failed，不当成功", async () => {
  const { deps, store } = makeDeps({ a: "x" }, { failWrite: "a" });
  const result = await writeConversion({ id: "a", source: "x", target: "y" }, deps);
  assert.equal(result.status, "write-failed");
  assert.match(result.message, /transaction rejected/);
  assert.equal(store.get("a"), "x");
});

test("写入未生效：读回不一致 → verify-failed", async () => {
  const { deps } = makeDeps({ a: "x" }, { ignoreWrite: "a" });
  const result = await writeConversion({ id: "a", source: "x", target: "y" }, deps);
  assert.equal(result.status, "verify-failed");
  assert.equal(result.expected, "y");
  assert.equal(result.actual, "x");
});

test("无变化项直接 unchanged，不做任何 I/O", async () => {
  const { deps, calls } = makeDeps({ a: "x" });
  const result = await writeConversion({ id: "a", source: "x", target: "x" }, deps);
  assert.deepEqual(result, { status: "unchanged", id: "a" });
  assert.deepEqual(calls, []);
});

test("读取抛错映射为 write-failed（含 read 前缀）", async () => {
  const deps = {
    async readSource() { throw new Error("boom"); },
    async writeSource() { throw new Error("should not be called"); },
  };
  const result = await writeConversion({ id: "a", source: "x", target: "y" }, deps);
  assert.equal(result.status, "write-failed");
  assert.match(result.message, /read failed/);
});

test("批量：单项失败不中断后续，失败列表完整", async () => {
  const { deps, store } = makeDeps({ a: "x", b: "y", c: "z" }, { failWrite: "b" });
  const result = await writeConversionBatch(
    [
      { id: "a", source: "x", target: "x1" },
      { id: "b", source: "y", target: "y1" },
      { id: "c", source: "z", target: "z1" },
    ],
    deps,
  );
  assert.deepEqual(result.written, ["a", "c"]);
  assert.equal(result.failures.length, 1);
  assert.equal(result.failures[0].id, "b");
  assert.equal(result.ok, false);
  assert.equal(store.get("a"), "x1");
  assert.equal(store.get("c"), "z1");
  assert.equal(store.get("b"), "y");
});

test("批量：混合 stale/missing/unchanged 都进失败列表并带状态", async () => {
  const { deps } = makeDeps({ a: "changed", c: "z" });
  const result = await writeConversionBatch(
    [
      { id: "a", source: "x", target: "x1" },
      { id: "b", source: "y", target: "y1" },
      { id: "c", source: "z", target: "z" },
    ],
    deps,
  );
  assert.deepEqual(result.written, []);
  assert.deepEqual(result.failures.map((failure) => [failure.id, failure.status]), [
    ["a", "stale"],
    ["b", "missing"],
    ["c", "unchanged"],
  ]);
  assert.equal(result.ok, false);
});

test("批量：空批次视为成功；重复/空 id 抛错", async () => {
  const { deps } = makeDeps({});
  assert.deepEqual(await writeConversionBatch([], deps), { written: [], failures: [], ok: true });
  await assert.rejects(
    writeConversionBatch([{ id: "a", source: "x", target: "y" }, { id: "a", source: "x", target: "z" }], deps),
    /duplicate/,
  );
  await assert.rejects(writeConversionBatch([{ id: "", source: "x", target: "y" }], deps), /non-empty id/);
});

test("批量按顺序执行，不并发争用同一文档", async () => {
  const { deps, calls } = makeDeps({ a: "x", b: "y" });
  await writeConversionBatch(
    [
      { id: "a", source: "x", target: "x1" },
      { id: "b", source: "y", target: "y1" },
    ],
    deps,
  );
  const order = calls.map((call) => `${call[0]}:${call[1]}`);
  assert.deepEqual(order, ["read:a", "write:a", "read:a", "read:b", "write:b", "read:b"]);
});

test("宿主把内容包了一层引号时，stale 判定按归一化比较（不误判）", async () => {
  const writes = [];
  let stored = '"\\frac{1}{2}"'; // 宿主原始内容带引号
  const deps = {
    readSource: async () => stored,
    // 宿主写入后仍以**带引号**的形式回读——表示层差异，不应算写入失败
    writeSource: async (id, source) => { writes.push([id, source]); stored = `"${source}"`; },
  };
  const item = { id: "b1", source: "\\frac{1}{2}", target: "frac(1, 2)" };
  // writeConversion 是对单条的；批量由调用方循环
  const result = await writeConversion(item, deps);
  assert.equal(result.status, "written", "归一化后不应误判 stale");
  assert.deepEqual(writes, [["b1", "frac(1, 2)"]]);
});
