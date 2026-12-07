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

test("plain · 普通数学子集不触发任何保守规则", () => {
  const cases = [
    "x^2 + y^2 = z^2",
    "(a+b)/2",
    "mat(1,2;3,4)",
    "sum_(i=1)^n i",
    "integral_0^infinity e^(-x^2) dif x = sqrt(pi)/2",
    "sqrt(x) + root(3, y)",
    "hat(x) + dot(y)",
    "upright(A)",
  ];
  for (const source of cases) {
    const result = expectKind(source, "plain");
    assert.deepEqual(result.constructs, []);
  }
});

test("plain · 白名单内的 # 代码插值（结构型数学函数）不升级", () => {
  for (const source of ["#text(\"hi\")", "#frac(1, 2)", "#mat(1, 2; 3, 4)", "#sqrt(x)"]) {
    expectKind(source, "plain");
  }
});

test("unsupported · #for / #while（Typlet 明确拒绝循环）", () => {
  const result = expectKind("#for i in range(3) [#i]", "unsupported");
  assert.ok(result.constructs.includes("#for"));
  assert.match(result.reason, /循环/);
  expectKind("#while true []", "unsupported");
});

test("unsupported · #show / #set（规则需要文档级样式链）", () => {
  expectKind("#show math.equation: it => it.body", "unsupported");
  expectKind("#set text(size: 1em)", "unsupported");
});

test("unsupported · #let 定义（契约 F-3 明确列为本段预筛项）", () => {
  const result = expectKind("#let a = 1", "unsupported");
  assert.ok(result.constructs.includes("#let"));
});

test("unsupported · 文档状态与 IO 读取", () => {
  const cases = [
    "#counter(\"a\")",
    "#state(\"k\", 0)",
    "#read(\"f.txt\")",
    "#include \"x.typ\"",
    "#image(\"a.png\")",
    "#import \"m.typ\": *",
    "#query(selector)",
    "#regex(\"a\")",
    "#cbor(\"x\")",
    "#plugin(\"p\")",
    "#sys.version",
    "#here()",
  ];
  for (const source of cases) {
    expectKind(source, "unsupported");
  }
});

test("unsupported 优先于 uncertain（同一份源文里两类同时出现）", () => {
  const result = expectKind("scr(L) + #for i in range(2) [#i]", "unsupported");
  assert.ok(result.constructs.includes("scr("), "命中构造应完整记录");
  assert.ok(result.constructs.includes("#for"));
});

test("uncertain · 版本偏斜：scr( / cal( / frak( 在 Typlet 里成功、在 0.13.1 里失败", () => {
  // 钉死点 1：scr(L) 必须是 uncertain，绝不能被当成 plain 抢先呈现成功。
  const scr = expectKind("scr(L)", "uncertain");
  assert.ok(scr.constructs.includes("scr("));
  assert.match(scr.reason, /版本偏斜/);
  // 钉死点 2：cal(L) 同理。
  const cal = expectKind("cal(L)", "uncertain");
  assert.ok(cal.constructs.includes("cal("));
  expectKind("frak(g)", "uncertain");
  expectKind("sect(x)", "uncertain");
});

test("uncertain · 文档级引用 / 标签能力", () => {
  for (const source of ["ref(x)", "cite(x)", "label(x)", "outline()", "bibliography(\"b.bib\")", "footnote(x)"]) {
    expectKind(source, "uncertain");
  }
});

test("uncertain · 无法确认跨版本语义的 # 代码插值", () => {
  const sym = expectKind("#sym.arrow.r", "uncertain");
  assert.ok(sym.constructs.includes("#sym"));
  assert.match(sym.reason, /0\.13\.1/);
  expectKind("#link(\"https://example.com\")[a]", "uncertain");
  expectKind("#(1 + 2)", "uncertain");
  expectKind("#[text]", "uncertain");
});

test("注释内的构造不误判（行注释 / 块注释）", () => {
  expectKind("x // #for i in range(2)", "plain");
  expectKind("x /* #while true [] */ + y", "plain");
  expectKind("// #show: x\nx^2", "plain");
});

test("字符串内的构造不误判", () => {
  expectKind("text(\"#for i in range(2)\")", "plain");
  expectKind("x + \"#let a = 1\"", "plain");
  expectKind("text(\"/* not a comment */ #import\")", "plain");
});

test("raw 文本内的构造不误判", () => {
  expectKind("x + `#for i in range(2)`", "plain");
  expectKind("```\n#while true []\n```", "plain");
});

test("字符串里的引号转义不会让后续真实构造被吞掉", () => {
  // 字符串先闭合，后面的真实 #for 必须仍被识别。
  expectKind("text(\"a\\\"b\") + #for i in range(2) [#i]", "unsupported");
});

test("裸关键词不当作代码（数学模式里 for 是文本）", () => {
  expectKind("for + while", "plain");
});

test("非字符串与空串的边界", () => {
  assert.equal(classifySource("").kind, "plain");
  assert.equal(classifySource(null).kind, "uncertain");
  assert.equal(classifySource(undefined).kind, "uncertain");
  assert.equal(classifySource(42).kind, "uncertain");
});

test("同一份源文的重复命中会去重，constructs 不重复", () => {
  const result = classifySource("#for i in range(2) [#i] #for j in range(2) [#j]");
  const forCount = result.constructs.filter((entry) => entry === "#for").length;
  assert.equal(forCount, 1);
});

// 产品决定（D1 + CJK 策略）：含中文的公式一律交完整编译器，保住内嵌 Noto CJK 的精确字形。
// 判定必须落在"有意义的文本"上：字符串与 raw 文本算，注释不算。
test("CJK 策略：字符串/raw 里的中文判 uncertain，注释里的中文不算", () => {
  const cases = [
    ['"酉空间" U', "uncertain", ["cjk"]],
    ['f: "阈值" -> RR', "uncertain", ["cjk"]],
    ["raw: `酉空间`", "uncertain", ["cjk"]],
    ["x = 2 // 中文注释", "plain", []],
    ["x = 2 /* 阈值 */", "plain", []],
    ["x^2 + y^2 = z^2", "plain", []],
  ];
  for (const [source, kind, constructs] of cases) {
    const result = classifySource(source);
    assert.equal(result.kind, kind, `${source} 应为 ${kind}，实际 ${result.kind}`);
    assert.deepEqual([...result.constructs], constructs, `${source} 的 constructs 不符`);
  }
});

test("CJK 与 unsupported 同时出现时，unsupported 优先（升级理由更强）", () => {
  const result = classifySource('#for i in range(3) ["酉"]');
  assert.equal(result.kind, "unsupported");
  assert.ok(result.constructs.includes("#for"));
});
