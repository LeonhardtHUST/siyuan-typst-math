import assert from "node:assert/strict";
import test from "node:test";
import { removeLayerForTarget, selectLayersForContext } from "../../src/features/presets/targets.ts";

const layer = (scope, preamble, target) => ({ scope, preamble, macros: {}, ...(target ? { target } : {}) });

test("不同文档互不污染：只选中匹配的文档层", () => {
  const layers = [
    layer("global", "G"),
    layer("document", "DOC-A", { kind: "document", id: "docA" }),
    layer("document", "DOC-B", { kind: "document", id: "docB" }),
  ];
  const forA = selectLayersForContext(layers, { documentId: "docA" }).map((entry) => entry.preamble);
  const forB = selectLayersForContext(layers, { documentId: "docB" }).map((entry) => entry.preamble);
  const forNone = selectLayersForContext(layers, {}).map((entry) => entry.preamble);
  assert.deepEqual(forA, ["G", "DOC-A"]);
  assert.deepEqual(forB, ["G", "DOC-B"]);
  assert.deepEqual(forNone, ["G"], "没有文档上下文时只能拿到全局层");
});

test("叠加顺序：内置 → 全局 → 笔记本 → 文档 → 公式", () => {
  const layers = [
    layer("formula", "F", { kind: "formula", id: "b1" }),
    layer("document", "D", { kind: "document", id: "docA" }),
    layer("global", "G"),
    layer("builtin", "B"),
    layer("notebook", "N", { kind: "notebook", id: "nb1" }),
  ];
  const ordered = selectLayersForContext(layers, { notebookId: "nb1", documentId: "docA", formulaId: "b1" })
    .map((entry) => entry.preamble);
  assert.deepEqual(ordered, ["B", "G", "N", "D", "F"]);
});

test("同 scope 同 target 后者覆盖前者；不同 target 各自独立", () => {
  const layers = [
    layer("document", "old", { kind: "document", id: "docA" }),
    layer("document", "new", { kind: "document", id: "docA" }),
    layer("document", "other", { kind: "document", id: "docB" }),
  ];
  const selected = selectLayersForContext(layers, { documentId: "docA" }).map((entry) => entry.preamble);
  assert.deepEqual(selected, ["new"]);
});

test("移除某一层：只删目标层，其它层保留", () => {
  const layers = [
    layer("global", "G"),
    layer("document", "DOC-A", { kind: "document", id: "docA" }),
    layer("document", "DOC-B", { kind: "document", id: "docB" }),
  ];
  const removed = removeLayerForTarget(layers, "document", { kind: "document", id: "docA" });
  assert.deepEqual(removed.map((entry) => entry.preamble), ["G", "DOC-B"]);
  // 移除不存在的目标：原样返回
  assert.equal(removeLayerForTarget(layers, "document", { kind: "document", id: "nope" }).length, 3);
});
