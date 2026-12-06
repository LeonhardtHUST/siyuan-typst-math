import assert from "node:assert/strict";
import test from "node:test";
import { applyGlobalLayer, parseMacroLines } from "../../src/features/presets/editor-form.ts";
import { presetSchemaVersion } from "../../src/features/presets/storage.ts";

test("解析宏行：忽略空行与注释、按第一个等号切分", () => {
  const parsed = parseMacroLines([
    "RR = $RR$",
    "  NN = $NN$  ",
    "",
    "# 这是注释",
    "eq = a = b",
    "noEquals",
    "= 无名字",
  ].join("\n"));
  assert.deepEqual(parsed, { RR: "$RR$", NN: "$NN$", eq: "a = b" });
});

test("解析宏行：非法输入不抛错", () => {
  assert.deepEqual(parseMacroLines(""), {});
  assert.deepEqual(parseMacroLines(null), {});
});

test("应用 global 层：保留其它层、不改入参", () => {
  const state = {
    version: 2,
    layers: {
      document: { preamble: "#let d = 1" },
      formula: { macros: { f: "2" } },
    },
  };
  const next = applyGlobalLayer(state, "#let g = 1", { RR: "$RR$" });
  assert.deepEqual(next.layers.document, { preamble: "#let d = 1" }, "其它层必须保留");
  assert.deepEqual(next.layers.formula, { macros: { f: "2" } });
  assert.deepEqual(next.layers.global, { preamble: "#let g = 1", macros: { RR: "$RR$" } });
  assert.deepEqual(state.layers, { document: { preamble: "#let d = 1" }, formula: { macros: { f: "2" } } }, "入参不能被改");
});

test("应用 global 层：两个字段都空时删除 global", () => {
  const state = { version: 2, layers: { global: { preamble: "x" }, document: { preamble: "y" } } };
  const next = applyGlobalLayer(state, "   ", {});
  assert.equal("global" in next.layers, false);
  assert.deepEqual(next.layers.document, { preamble: "y" });
});

test("应用 global 层：版本号写回当前 schema", () => {
  const next = applyGlobalLayer({ version: 1, layers: {} }, "x", {});
  assert.equal(next.version, presetSchemaVersion);
});
