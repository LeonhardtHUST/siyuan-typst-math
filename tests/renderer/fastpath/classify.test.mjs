// OPT-FP-01 · classifySource 单测（契约 A / F-3 的静态预筛）。
//
// 判定口径见 src/renderer/fastpath/classify.ts 的模块注释与
// docs/engineering/OPT/reports/FASTPATH-SEMANTICS.md 的「版本偏斜清单」。
import assert from "node:assert/strict";
import test from "node:test";

import { classifySource } from "../../../src/renderer/fastpath/classify.ts";

function expectKind(source, kind) {
  const result = classifySource(source);
  assert.equal(result.kind, kind, `${JSON.stringify(source)} 应判为 ${kind}，实际 ${result.kind}（${result.reason ?? "no reason"}）`);
  assert.ok(Array.isArray(result.constructs), "constructs 必须是数组");
  if (kind === "plain") assert.equal(result.reason, undefined);
  else assert.equal(typeof result.reason, "string", "非 plain 必须给出理由");
  return result;
}

test("普通数学、白名单函数和非代码上下文走快速渲染", () => {
  for (const source of [
    "", "x^2 + y^2 = z^2", "(a+b)/2", "mat(1,2;3,4)", "sum_(i=1)^n i",
    "integral_0^infinity e^(-x^2) dif x = sqrt(pi)/2", "sqrt(x) + root(3, y)",
    "hat(x) + dot(y)", "upright(A)", '#text("hi")', "#frac(1, 2)", "#mat(1, 2; 3, 4)", "#sqrt(x)",
    "for + while", "x // #for i in range(2)", "x /* #while true [] */ + y", "// #show: x\nx^2",
    'text("#for i in range(2)")', 'x + "#let a = 1"', 'text("/* not a comment */ #import")',
    "x + `#for i in range(2)`", "```\n#while true []\n```", "x = 2 // 中文注释", "x = 2 /* 阈值 */",
  ]) assert.deepEqual(expectKind(source, "plain").constructs, [], source);
});

test("循环、定义、样式规则和文档状态需要完整编译器", () => {
  for (const source of [
    "#for i in range(3) [#i]", "#while true []", "#let a = 1", "#show math.equation: it => it.body",
    "#set text(size: 1em)", '#counter("a")', '#state("k", 0)', '#read("f.txt")', '#include "x.typ"',
    '#image("a.png")', '#import "m.typ": *', "#query(selector)", '#regex("a")', '#cbor("x")',
    '#plugin("p")', "#sys.version", "#here()", 'text("a\\"b") + #for i in range(2) [#i]',
  ]) {
    const result = expectKind(source, "unsupported");
    if (source.includes("#for")) {
      assert.ok(result.constructs.includes("#for"), source);
      assert.match(result.reason, /循环/);
    }
    if (source.startsWith("#let")) assert.ok(result.constructs.includes("#let"));
  }
});

test("无法确认跨版本语义、文档引用或字形时交给完整编译器", () => {
  for (const source of [
    "scr(L)", "cal(L)", "frak(g)", "sect(x)", "ref(x)", "cite(x)", "label(x)", "outline()",
    'bibliography("b.bib")', "footnote(x)", "#sym.arrow.r", '#link("https://example.com")[a]',
    "#(1 + 2)", "#[text]", '"酉空间" U', 'f: "阈值" -> RR', "raw: `酉空间`", null, undefined, 42,
  ]) {
    const result = expectKind(source, "uncertain");
    if (/^(scr|cal)\(/.test(source)) {
      assert.ok(result.constructs.includes(source.slice(0, 4)), source);
      assert.match(result.reason, source === "scr(L)" ? /版本偏斜/ : /语义对齐/);
    }
    if (source === "#sym.arrow.r") {
      assert.ok(result.constructs.includes("#sym"));
      assert.match(result.reason, /0\.13\.1/);
    }
    if (/酉|阈/.test(source)) assert.deepEqual(result.constructs, ["cjk"], source);
  }
});

test("重复命中去重，循环优先于版本和字形差异", () => {
  const result = expectKind('scr(L) + #for i in range(2) [#i] #for j in range(3) ["酉"]', "unsupported");
  assert.equal(result.constructs.filter(id => id === "#for").length, 1);
  assert.ok(result.constructs.includes("scr("));
  assert.ok(result.constructs.includes("cjk"));
});
