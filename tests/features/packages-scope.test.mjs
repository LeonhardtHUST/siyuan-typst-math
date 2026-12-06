import assert from "node:assert/strict";
import test from "node:test";
import { describeVisiblePackages, selectPackagesForDocument } from "../../src/features/packages/scope.ts";

test("全局包对所有文档可见；文档级包只对该文档可见（互不污染）", () => {
  const records = [
    { name: "cetz", version: "1.0.0" },
    { name: "extra", version: "0.1.0", documentId: "docA" },
  ];
  const forA = selectPackagesForDocument(records, "docA");
  assert.equal(forA.ok, true);
  assert.deepEqual(forA.visible.map((r) => `${r.name}@${r.version}`), ["cetz@1.0.0", "extra@0.1.0"]);

  const forB = selectPackagesForDocument(records, "docB");
  assert.equal(forB.ok, true);
  assert.deepEqual(forB.visible.map((r) => r.name), ["cetz"], "docB 看不到 docA 的文档级包");
});

test("同名时文档级覆盖全局，并记录被覆盖者", () => {
  const records = [
    { name: "cetz", version: "1.0.0" },
    { name: "cetz", version: "2.0.0", documentId: "docA" },
  ];
  const forA = selectPackagesForDocument(records, "docA");
  assert.equal(forA.ok, true);
  assert.deepEqual(forA.visible.map((r) => `${r.name}@${r.version}`), ["cetz@2.0.0"]);
  assert.deepEqual(forA.shadowed.map((r) => r.version), ["1.0.0"]);

  // 别的文档仍用全局版本
  const forB = selectPackagesForDocument(records, "docB");
  assert.equal(forB.ok, true);
  assert.deepEqual(forB.visible.map((r) => r.version), ["1.0.0"]);
});

test("同作用域内两个版本 → 冲突（不猜）", () => {
  const conflict = selectPackagesForDocument([
    { name: "cetz", version: "1.0.0" },
    { name: "cetz", version: "2.0.0" },
  ], null);
  assert.equal(conflict.ok, false);
  assert.equal(conflict.reason, "conflict");
  assert.match(conflict.detail, /1\.0\.0/);
  assert.deepEqual(conflict.conflicting, ["cetz@1.0.0", "cetz@2.0.0"]);

  const docConflict = selectPackagesForDocument([
    { name: "cetz", version: "1.0.0", documentId: "docA" },
    { name: "cetz", version: "2.0.0", documentId: "docA" },
  ], "docA");
  assert.equal(docConflict.ok, false);
});

test("提示文案：列出可见版本与被覆盖版本；无可见包与冲突都有明确说法", () => {
  const ok = selectPackagesForDocument([
    { name: "cetz", version: "2.0.0", documentId: "docA" },
    { name: "cetz", version: "1.0.0" },
  ], "docA");
  const text = describeVisiblePackages(ok, "docA");
  assert.match(text, /cetz@2\.0\.0/);
  assert.match(text, /被覆盖：cetz@1\.0\.0/);

  assert.match(describeVisiblePackages({ ok: true, visible: [], shadowed: [] }, null), /没有可见的包/);
  assert.match(describeVisiblePackages({ ok: false, reason: "conflict", detail: "x 两版本", conflicting: [] }, null), /冲突/);
});
