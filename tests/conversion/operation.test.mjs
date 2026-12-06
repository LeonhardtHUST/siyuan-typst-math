import assert from "node:assert/strict";
import test from "node:test";
import {
  describeFailure,
  describeRun,
  runConversion,
} from "../../src/features/conversion/operation.ts";

const makeDeps = (initial) => {
  const store = new Map(Object.entries(initial));
  return {
    store,
    deps: {
      async readSource(id) {
        return store.has(id) ? store.get(id) : null;
      },
      async writeSource(id, source) {
        store.set(id, source);
      },
    },
  };
};

test("端到端：默认只接受可逆项，拒绝项不写入", async () => {
  const { store, deps } = makeDeps({
    a: "\\frac{1}{2}",
    b: "\\unknowncmd",
    c: "\\left( x \\right)",
  });
  const result = await runConversion(
    [
      { id: "a", source: "\\frac{1}{2}" },
      { id: "b", source: "\\unknowncmd" },
      { id: "c", source: "\\left( x \\right)" },
    ],
    deps,
    { direction: "latex-to-typst" },
  );
  assert.deepEqual(result.accepted, ["a"]);
  assert.deepEqual(result.writes.map((write) => write.id), ["a"]);
  assert.equal(store.get("a"), "frac(1, 2)");
  assert.equal(store.get("b"), "\\unknowncmd", "拒绝项必须保持原文");
  assert.equal(store.get("c"), "\\left( x \\right)", "未接受项不能写");
  assert.equal(result.ok, false, "存在拒绝项时 ok=false");
  assert.match(describeRun(result), /已写入 1 条，失败 0 条/);
});

test("显式接受不可逆项：写入成功，但 ok 仍为 true（无拒绝无失败）", async () => {
  const { store, deps } = makeDeps({ c: "\\left( x \\right)" });
  const result = await runConversion(
    [{ id: "c", source: "\\left( x \\right)" }],
    deps,
    { direction: "latex-to-typst", acceptedIds: ["c"] },
  );
  assert.deepEqual(result.writes.map((write) => write.id), ["c"]);
  assert.equal(store.get("c"), "(x)");
  assert.equal(result.ok, true);
});

test("写回阶段 stale：源在计划后被改，拒绝覆盖并给出可读原因", async () => {
  const store = new Map([["a", "\\frac{1}{2}"]]);
  const deps = {
    async readSource(id) { return store.has(id) ? store.get(id) : null; },
    async writeSource(id, source) { store.set(id, source); },
  };
  // 计划仍基于旧源，但块已被外部改成 \frac{1}{3}
  store.set("a", "\\frac{1}{3}");
  const result = await runConversion([{ id: "a", source: "\\frac{1}{2}" }], deps, {
    direction: "latex-to-typst",
  });
  assert.equal(result.writeback.written.length, 0);
  assert.equal(result.writeback.failures.length, 1);
  assert.equal(result.writeback.failures[0].status, "stale");
  assert.equal(store.get("a"), "\\frac{1}{3}", "不能被覆盖");
  assert.equal(result.ok, false);
  assert.match(describeFailure(result.writeback.failures[0]), /源已变化/);
});

test("写回阶段 missing：块不存在，明确失败", async () => {
  const { deps } = makeDeps({});
  const result = await runConversion([{ id: "gone", source: "\\frac{1}{2}" }], deps, {
    direction: "latex-to-typst",
  });
  assert.equal(result.writeback.failures[0].status, "missing");
  assert.equal(result.ok, false);
  assert.match(describeFailure(result.writeback.failures[0]), /不存在/);
});

test("写回阶段 verify-failed：写入未生效时不得声称成功", async () => {
  const store = new Map([["a", "\\frac{1}{2}"]]);
  const deps = {
    async readSource(id) { return store.has(id) ? store.get(id) : null; },
    async writeSource() { /* 假装写了，实际没生效 */ },
  };
  const result = await runConversion([{ id: "a", source: "\\frac{1}{2}" }], deps, {
    direction: "latex-to-typst",
  });
  assert.equal(result.writeback.failures[0].status, "verify-failed");
  assert.equal(result.ok, false);
  assert.match(describeFailure(result.writeback.failures[0]), /校验不一致/);
});

test("全部成功时 ok 为 true，摘要口径正确", async () => {
  const { deps } = makeDeps({ a: "\\frac{1}{2}", b: "\\sqrt{x}" });
  const result = await runConversion(
    [
      { id: "a", source: "\\frac{1}{2}" },
      { id: "b", source: "\\sqrt{x}" },
    ],
    deps,
    { direction: "latex-to-typst" },
  );
  assert.deepEqual(result.writeback.written.sort(), ["a", "b"]);
  assert.equal(result.ok, true);
  assert.match(describeRun(result), /共 2 条/);
  assert.match(describeRun(result), /已写入 2 条，失败 0 条/);
});

test("反方向也能一次跑完", async () => {
  const { store, deps } = makeDeps({ m: "mat(a, b; c, d)" });
  const result = await runConversion([{ id: "m", source: "mat(a, b; c, d)" }], deps, {
    direction: "typst-to-latex",
  });
  assert.equal(result.ok, true);
  assert.equal(store.get("m"), "\\begin{pmatrix} a & b \\\\ c & d \\end{pmatrix}");
});

test("describeFailure 覆盖所有状态，不返回 undefined", async () => {
  const samples = [
    { status: "stale", id: "x", expected: "a", actual: "b" },
    { status: "missing", id: "x" },
    { status: "unchanged", id: "x" },
    { status: "write-failed", id: "x", message: "boom" },
    { status: "verify-failed", id: "x", expected: "a", actual: "b" },
  ];
  for (const sample of samples) {
    const text = describeFailure(sample);
    assert.equal(typeof text, "string");
    assert.ok(text.startsWith("x:"), `unexpected: ${text}`);
  }
});
