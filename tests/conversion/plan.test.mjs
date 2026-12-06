import assert from "node:assert/strict";
import test from "node:test";
import {
  applyConversionPlan,
  buildConversionPlan,
  defaultAcceptance,
  describePlan,
} from "../../src/features/conversion/plan.ts";

const requests = [
  { id: "ok", source: "\\frac{1}{2}" },
  { id: "same", source: "x" },
  { id: "bad", source: "\\unknowncmd" },
  { id: "lossy", source: "\\left( x \\right)" },
];

test("计划按公式逐项转换，拒绝项保留原文", () => {
  const plan = buildConversionPlan(requests, "latex-to-typst");
  assert.equal(plan.summary.total, 4);
  assert.equal(plan.summary.converted, 2);
  assert.equal(plan.summary.refused, 1);
  assert.equal(plan.summary.unchanged, 1);
  assert.equal(plan.summary.lossy, 1);

  const byId = new Map(plan.items.map((item) => [item.id, item]));
  assert.equal(byId.get("ok").target, "frac(1, 2)");
  assert.deepEqual(byId.get("ok").subsetIds, ["frac"]);
  assert.equal(byId.get("same").status, "unchanged");
  assert.equal(byId.get("same").target, "x");
  assert.equal(byId.get("bad").status, "refused");
  assert.equal(byId.get("bad").target, "\\unknowncmd", "拒绝项必须原样保留");
  assert.ok(byId.get("bad").reason.includes("不支持"));
  assert.equal(byId.get("lossy").status, "converted");
  assert.deepEqual(byId.get("lossy").notes.map((note) => note.id), ["left-right-paren"]);
});

test("默认勾选只包含可转换且不丢信息的项", () => {
  const plan = buildConversionPlan(requests, "latex-to-typst");
  assert.deepEqual(defaultAcceptance(plan), ["ok"]);
});

test("逐项接受：只写入被接受的项，其余进 skipped 并说明原因", () => {
  const plan = buildConversionPlan(requests, "latex-to-typst");
  const result = applyConversionPlan(plan, ["ok", "bad", "same", "lossy"]);
  assert.deepEqual(result.writes.map((write) => write.id).sort(), ["lossy", "ok"]);
  const skipped = new Map(result.skipped.map((entry) => [entry.id, entry.reason]));
  assert.equal(skipped.get("bad").startsWith("refused:"), true, "拒绝项绝不能写入");
  assert.equal(skipped.get("same"), "unchanged");
});

test("未接受的项不会被写入", () => {
  const plan = buildConversionPlan(requests, "latex-to-typst");
  const result = applyConversionPlan(plan, ["ok"]);
  assert.deepEqual(result.writes.map((write) => write.id), ["ok"]);
  assert.equal(result.skipped.filter((entry) => entry.reason === "not-accepted").length, 3);
});

test("未知 id 出现在 skipped 里而不是被静默忽略", () => {
  const plan = buildConversionPlan(requests, "latex-to-typst");
  const result = applyConversionPlan(plan, ["ok", "does-not-exist"]);
  const unknown = result.skipped.find((entry) => entry.id === "does-not-exist");
  assert.ok(unknown);
  assert.equal(unknown.reason, "unknown-id");
  assert.deepEqual(result.writes.map((write) => write.id), ["ok"]);
});

test("空计划与空选择是安全的", () => {
  const empty = buildConversionPlan([], "latex-to-typst");
  assert.equal(empty.summary.total, 0);
  assert.deepEqual(applyConversionPlan(empty, []), { writes: [], skipped: [] });
  assert.equal(describePlan(empty).zh.includes("共 0 条"), true);
});

test("重复 id / 空 id / 非法方向直接报错（不能降级成跳过）", () => {
  assert.throws(() => buildConversionPlan([{ id: "a", source: "x" }, { id: "a", source: "y" }], "latex-to-typst"), /duplicate/);
  assert.throws(() => buildConversionPlan([{ id: "", source: "x" }], "latex-to-typst"), /non-empty id/);
  assert.throws(() => buildConversionPlan([{ id: "a" }], "latex-to-typst"), /string source/);
  assert.throws(() => buildConversionPlan([], "typst-to-latex!"), /unknown conversion direction/);
});

test("反方向同样适用：Typst 源逐项转 LaTeX", () => {
  const plan = buildConversionPlan(
    [
      { id: "m", source: "mat(a, b; c, d)" },
      { id: "bad", source: "bold(x)" },
    ],
    "typst-to-latex",
  );
  const byId = new Map(plan.items.map((item) => [item.id, item]));
  assert.equal(byId.get("m").target, "\\begin{pmatrix} a & b \\\\ c & d \\end{pmatrix}");
  assert.equal(byId.get("bad").status, "refused");
  const result = applyConversionPlan(plan, ["m", "bad"]);
  assert.deepEqual(result.writes.map((write) => write.id), ["m"]);
});

test("摘要文案两种语言口径一致", () => {
  const plan = buildConversionPlan(requests, "latex-to-typst");
  const described = describePlan(plan);
  assert.match(described.zh, /共 4 条/);
  assert.match(described.zh, /可替换 2/);
  assert.match(described.en, /4 item\(s\)/);
  assert.match(described.en, /2 convertible/);
});
