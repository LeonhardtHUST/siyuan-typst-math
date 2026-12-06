import assert from "node:assert/strict";
import test from "node:test";
import {
  changedMacros,
  locatePreambleLine,
  presetFingerprint,
  presetScopeOrder,
  resetScope,
  resetScopeInState,
  resolvePresets,
} from "../../src/features/presets/presets.ts";
import { referencedMacros } from "../../src/features/presets/invalidation.ts";

const layers = [
  { scope: "builtin", preamble: "#let b = 1", macros: { bb: "bold" } },
  { scope: "global", preamble: "#let g = 2", macros: { gg: "italic" } },
  { scope: "notebook", preamble: "#let n = 3" },
  { scope: "document", preamble: "#let d = 4" },
  { scope: "formula", preamble: "#let f = 5" },
];

test("覆盖顺序：由宽到窄拼接，宏后者覆盖前者", () => {
  const resolved = resolvePresets([
    ...layers,
    { scope: "formula", preamble: "#let f = 5", macros: { bb: "upright" } },
  ]);
  assert.deepEqual([...presetScopeOrder], ["builtin", "global", "notebook", "document", "formula"]);
  assert.equal(resolved.preamble.split("\n")[0], "#let b = 1");
  assert.equal(resolved.preamble.split("\n").at(-1), "#let f = 5");
  assert.equal(resolved.macros.bb, "upright", "窄层覆盖宽层");
  assert.equal(resolved.macros.gg, "italic");
});

test("每层的行范围正确，可用于错误定位", () => {
  const resolved = resolvePresets(layers);
  assert.deepEqual(resolved.segments.map((segment) => [segment.scope, segment.fromLine, segment.toLine]), [
    ["builtin", 1, 1],
    ["global", 2, 2],
    ["notebook", 3, 3],
    ["document", 4, 4],
    ["formula", 5, 5],
  ]);
  assert.deepEqual(locatePreambleLine(resolved, 3), { scope: "notebook", localLine: 1 });
  assert.deepEqual(locatePreambleLine(resolved, 5), { scope: "formula", localLine: 1 });
  assert.equal(locatePreambleLine(resolved, 0), null);
});

test("多层内容时行映射按真实行数累计", () => {
  const resolved = resolvePresets([
    { scope: "global", preamble: "#let a = 1\n#let b = 2" },
    { scope: "document", preamble: "#let c = 3" },
  ]);
  assert.deepEqual(resolved.segments, [
    { scope: "global", fromLine: 1, toLine: 2 },
    { scope: "document", fromLine: 3, toLine: 3 },
  ]);
  assert.deepEqual(locatePreambleLine(resolved, 2), { scope: "global", localLine: 2 });
  assert.deepEqual(locatePreambleLine(resolved, 3), { scope: "document", localLine: 1 });
});

test("重置：移除指定层，内置层不可重置", () => {
  const afterReset = resetScope(layers, "document");
  assert.equal(afterReset.some((layer) => layer.scope === "document"), false);
  assert.equal(afterReset.length, layers.length - 1);
  assert.equal(resetScope(layers, "builtin").length, layers.length, "内置层不可重置");
});

test("指纹只随 preamble 与宏变化（与 scope 顺序无关）", () => {
  const a = resolvePresets(layers);
  const b = resolvePresets([...layers].reverse());
  assert.equal(presetFingerprint(a), presetFingerprint(b), "层顺序不影响合并结果");

  const changed = resolvePresets([...layers.slice(0, 4), { scope: "formula", preamble: "#let f = 6" }]);
  assert.notEqual(presetFingerprint(a), presetFingerprint(changed));
});

test("宏变化检测：只报变化的宏名", () => {
  const before = resolvePresets(layers);
  const after = resolvePresets([
    ...layers.slice(0, 4),
    { scope: "formula", preamble: "#let f = 5", macros: { bb: "upright", newone: "x" } },
  ]);
  assert.deepEqual(changedMacros(before, after), ["bb", "newone"]);
  assert.deepEqual(changedMacros(before, before), []);
});

test("非法宏必须被丢弃并报告（否则静默永不生效或产出非法 Typst）", () => {
  const resolved = resolvePresets([
    {
      scope: "global",
      macros: {
        RR: "$RR$",
        "a b": "1",
        "1abc": "1",
        "": "1",
        "ok": "1\n2",
        "blank": "   ",
        "tabbed": "1\t2",
      },
    },
  ]);
  assert.deepEqual(Object.keys(resolved.macros).sort(), ["RR", "tabbed"], "只保留合法名字与单行值（制表符不是换行）");
  const reasons = Object.fromEntries(resolved.droppedMacros.map((entry) => [entry.name, entry.reason]));
  assert.equal(reasons["a b"], "invalid-name");
  assert.equal(reasons["1abc"], "invalid-name");
  assert.equal(reasons[""], "invalid-name");
  assert.equal(reasons.ok, "multi-line-value");
  assert.equal(reasons.blank, "empty-value");
  // 丢弃的宏不得进入指纹的宏部分（否则改一个无效宏会让所有公式失效）
  const withoutInvalid = resolvePresets([{ scope: "global", macros: { RR: "$RR$", tabbed: "1\t2" } }]);
  assert.equal(presetFingerprint(resolved), presetFingerprint(withoutInvalid));
});

test("E3-01：连字符宏名能被识别为「被引用」（否则永不下发 → unknown variable）", () => {
  assert.deepEqual(referencedMacros("#set text(size: base-size)", ["base-size"]), ["base-size"]);
  assert.deepEqual(referencedMacros("x + base-size", ["base-size"]), ["base-size"]);
  // 减法（带空格）不应被误连成一个标识符
  assert.deepEqual(referencedMacros("a - b", ["a-b"]), []);
  // 不带空格的 a-b 在 Typst 里就是一个标识符，应命中
  assert.deepEqual(referencedMacros("a-b", ["a-b"]), ["a-b"]);
});

test("resetScopeInState：只移除指定层，其它层原样保留（对象表示适配）", () => {
  const layers = {
    builtin: { preamble: "#let b = 1", macros: {} },
    global: { preamble: "#let g = 2", macros: { m: "3" } },
  };
  const reset = resetScopeInState(layers, "global");
  assert.deepEqual(Object.keys(reset).sort(), ["builtin"]);
  assert.equal(reset.builtin.preamble, "#let b = 1");
  // builtin 是保留层：reset 它应无效果
  assert.deepEqual(Object.keys(resetScopeInState(layers, "builtin")).sort(), ["builtin", "global"]);
});

test("宏名与模板依赖的内置同名时被拒（builtin-shadow，而不是静默注入）", () => {
  const resolved = resolvePresets([
    { scope: "global", preamble: "#set text(size: 11pt)", macros: { text: "11pt", size: "12pt" } },
  ]);
  const dropped = resolved.droppedMacros ?? [];
  assert.deepEqual(dropped.map((entry) => [entry.name, entry.reason]), [["text", "builtin-shadow"]]);
  assert.equal(resolved.macros.text, undefined, "内置同名宏绝不能进 resolved");
  assert.equal(resolved.macros.size, "12pt", "普通宏不受影响");
});
