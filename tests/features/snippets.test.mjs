import assert from "node:assert/strict";
import test from "node:test";
import { readFile } from "node:fs/promises";
import {
  advanceSnippetSession,
  createSnippetSession,
  expandSnippet,
  findShortcutConflicts,
  jumpPlaceholder,
  resolveShortcuts,
  snippetIds,
  undoSnippetSession,
} from "../../src/features/snippets/snippets.ts";

test("mat(3,3)：9 个占位符、行列结构正确（typst / katex）", () => {
  const typst = expandSnippet("mat", "typst", { rows: 3, cols: 3 });
  assert.equal(typst.placeholders.length, 9);
  assert.equal(typst.text, "mat(11, 12, 13; 21, 22, 23; 31, 32, 33)");
  assert.equal(typst.text.split(";").length, 3, "三行");

  const katex = expandSnippet("mat", "katex", { rows: 2, cols: 2 });
  assert.equal(katex.placeholders.length, 4);
  assert.match(katex.text, /^\\begin\{pmatrix\} .* \\\\ .* \\end\{pmatrix\}$/);
  assert.equal(katex.text.split("\\\\").length, 2, "两行");
});

test("casesn(3)：三分支、6 个占位符", () => {
  const typst = expandSnippet("casesn", "typst", { count: 3 });
  assert.equal(typst.placeholders.length, 6);
  assert.match(typst.text, /^cases\(.*, .*, .*\)$/);

  const katex = expandSnippet("casesn", "katex", { count: 3 });
  assert.equal(katex.placeholders.length, 6);
  assert.match(katex.text, /^\\begin\{cases\} /);
});

test("对齐式与向量：两种方言都有内容与占位符", () => {
  for (const id of ["aligned", "vector"]) {
    for (const dialect of ["typst", "katex"]) {
      const expansion = expandSnippet(id, dialect);
      assert.ok(expansion.text.length > 0, `${id}/${dialect} 应有内容`);
      assert.ok(expansion.placeholders.length > 0, `${id}/${dialect} 应有占位符`);
    }
  }
});

test("参数非法时回落到默认值，且有上限", () => {
  assert.equal(expandSnippet("mat", "typst", { rows: 0, cols: -1 }).placeholders.length, 4, "回落 2x2");
  assert.equal(expandSnippet("mat", "typst", { rows: 1.5, cols: 2 }).placeholders.length, 4);
  assert.equal(expandSnippet("mat", "typst", { rows: 999, cols: 999 }).placeholders.length, 400, "上限 20x20");
  assert.equal(expandSnippet("casesn", "typst", { count: 999 }).placeholders.length, 40);
});

test("Tab/Shift-Tab 环绕移动", () => {
  assert.equal(jumpPlaceholder(0, 1, 3), 1);
  assert.equal(jumpPlaceholder(2, 1, 3), 0);
  assert.equal(jumpPlaceholder(0, -1, 3), 2);
  assert.equal(jumpPlaceholder(0, 1, 0), -1);
});

test("嵌套撤销：逐级回到上一个焦点，最终回到插入前", () => {
  const expansion = expandSnippet("mat", "typst", { rows: 2, cols: 2 });
  let session = createSnippetSession("x + ", expansion);
  assert.equal(session.activeIndex, 0);
  session = advanceSnippetSession(session, 1);
  session = advanceSnippetSession(session, 1);
  assert.equal(session.activeIndex, 2);
  session = undoSnippetSession(session);
  assert.equal(session.activeIndex, 1);
  session = undoSnippetSession(session);
  assert.equal(session.activeIndex, 0);
  const back = undoSnippetSession(session);
  assert.equal(back.activeIndex, -1, "最终回到插入前的无焦点状态");
  assert.equal(back.source, "x + ", "最终回到插入前原文");
  assert.equal(back.history.length, 0);
});

test("快捷键冲突：重复绑定被识别，保留首个", () => {
  const bindings = [
    { keys: "Ctrl+M", snippetId: "mat" },
    { keys: "ctrl+m", snippetId: "casesn" },
    { keys: "Ctrl+J", snippetId: "vector" },
  ];
  const conflicts = findShortcutConflicts(bindings);
  assert.equal(conflicts.length, 1);
  assert.deepEqual(conflicts[0].snippetIds.sort(), ["casesn", "mat"]);
  const { effective } = resolveShortcuts(bindings);
  assert.deepEqual(effective.map((binding) => binding.snippetId), ["mat", "vector"]);
});

test("片段 id 列表稳定（UI 依赖它渲染菜单）", () => {
  assert.deepEqual([...snippetIds], ["mat", "casesn", "aligned", "vector"]);
});

test("安全：模块源码里不出现 eval / new Function / window", async () => {
  const source = await readFile(new URL("../../src/features/snippets/snippets.ts", import.meta.url), "utf8");
  for (const forbidden of ["eval(", "new Function", "window.", "globalThis"]) {
    assert.equal(source.includes(forbidden), false, `片段模块不得使用 ${forbidden}`);
  }
});
