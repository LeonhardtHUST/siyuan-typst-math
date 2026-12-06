import assert from "node:assert/strict";
import test from "node:test";
import { convertLatexToTypst } from "../../src/features/conversion/latex-to-typst.ts";
import {
  excludedLatex,
  structuralSubset,
  supportedDelimiters,
  supportedEnvironments,
  symbolTable,
} from "../../src/features/conversion/subset.ts";

const converted = (source) => {
  const outcome = convertLatexToTypst(source);
  assert.equal(outcome.status, "converted", `expected convert to succeed for ${JSON.stringify(source)}: ${outcome.reason ?? ""}`);
  return outcome;
};
const refused = (source) => {
  const outcome = convertLatexToTypst(source);
  assert.equal(outcome.status, "refused", `expected refusal for ${JSON.stringify(source)}, got ${JSON.stringify(outcome.source)}`);
  return outcome;
};

test("E3-02 必测构造各自的失败语料：不合规时一律拒绝并保留原文", () => {
  const perConstruct = [
    // pmatrix：单元格里出现不支持的宏；行分隔符出现在环境外；括号不配
    ["\\begin{pmatrix} \\unknowncmd & b \\\\ c & d \\end{pmatrix}", "不在声明的子集内"],
    // cases：条件里出现不支持的宏
    ["\\begin{cases} a & \\unknowncmd \\\\ b & y \\end{cases}", "不在声明的子集内"],
    // left-right：只有左没有右
    ["\\left( x", "没有对应的 \\right"],
    // overset / underset：参数不支持的宏
    ["\\overset{\\unknowncmd}{b}", "不在声明的子集内"],
    ["\\underset{a}{\\unknowncmd}", "不在声明的子集内"],
  ];
  for (const [source, hint] of perConstruct) {
    const outcome = convertLatexToTypst(source);
    assert.equal(outcome.status, "refused", `应拒绝：${source}`);
    assert.equal(outcome.source, source, "拒绝时原样返回");
    if (hint !== null) {
      assert.ok(outcome.reason.includes(hint), `原因应包含「${hint}」，实际：${outcome.reason}`);
    }
  }
});

test("E3-02 必测构造：pmatrix / bmatrix / cases", () => {
  assert.equal(converted("\\begin{pmatrix} a & b \\\\ c & d \\end{pmatrix}").source, "mat(a, b; c, d)");
  assert.equal(converted("\\begin{bmatrix} 1 & 2 \\\\ 3 & 4 \\end{bmatrix}").source, 'mat(delim: "[", 1, 2; 3, 4)');
  assert.equal(
    converted("\\begin{cases} a & x > 0 \\\\ b & x \\le 0 \\end{cases}").source,
    "cases(a & x > 0, b & x lt.eq 0)",
  );
});

test("E3-02 必测构造：left-right 会转换但标记不可逆", () => {
  const paren = converted("\\left( x + 1 \\right)");
  assert.equal(paren.source, "(x + 1)");
  assert.deepEqual(paren.notes.map((note) => note.id), ["left-right-paren"]);
  const bracket = converted("\\left[ y \\right]");
  assert.equal(bracket.source, "[y]");
  assert.equal(converted("\\left| z \\right|").source, "|z|");
});

test("E3-02 必测构造：overset / underset 映射到 attach", () => {
  assert.equal(converted("\\overset{a}{b}").source, "attach(b, t: a)");
  assert.equal(converted("\\underset{a}{b}").source, "attach(b, b: a)");
});

test("frac / sqrt / root / text / 上下标", () => {
  assert.equal(converted("\\frac{1}{2}").source, "frac(1, 2)");
  assert.equal(converted("\\sqrt{x}").source, "sqrt(x)");
  assert.equal(converted("\\sqrt[3]{x}").source, "root(3, x)");
  assert.equal(converted("\\text{abc}").source, '"abc"');
  assert.equal(converted("x^2").source, "x^2");
  assert.equal(converted("x_i").source, "x_i");
  assert.equal(converted("x^{a+b}").source, "x^(a+b)");
  assert.equal(converted("x_i^2").source, "x_i^2");
});

test("符号按声明表映射，且记录 changes", () => {
  for (const [latexName, typstName] of symbolTable) {
    const outcome = converted(`\\${latexName}`);
    assert.equal(outcome.source, typstName, `\\${latexName} 应映射为 ${typstName}`);
    assert.equal(outcome.changes.length, 1);
    assert.equal(outcome.changes[0].id, `symbol:${latexName}`);
  }
});

test("text 内的引号会被转义，语义保持", () => {
  assert.equal(converted('\\text{a"b}').source, '"a\\"b"');
});

test("失败语料：拒绝并保留原文", () => {
  const cases = [
    ["\\frac{1}", "第二个参数"],
    ["\\begin{array}{c} a \\end{array}", "不支持的环境"],
    ["\\newcommand{\\foo}{1}", "宏定义"],
    ["$a+b$", "不接受 $$"],
    ["a#b", "# 有特殊语义"],
    ["\\frac{1}{2", "未闭合"],
    ["\\left( x", "没有对应的 right"],
    ["x^2^3", "重复的上标"],
    ["&", "不允许的字符"],
    ["a \\\\ b", "行分隔"],
    ["\\unknowncmd", "不在声明的子集内"],
  ];
  for (const [source, reasonHint] of cases) {
    const outcome = refused(source);
    assert.equal(outcome.source, source, "拒绝时必须原样返回输入，供『失败留原文』使用");
    if (reasonHint !== null) {
      // 不是"有理由就行"：必须命中该用例的关键词，否则等于没断言。
      const keyword = reasonHint.split(" ")[0];
      assert.ok(
        outcome.reason.includes(keyword),
        `拒绝原因应包含「${keyword}」，实际为：${outcome.reason}`,
      );
    }
  }
});

test("\\int_0^1 属于子集（integral + 上下标），不应被拒", () => {
  const outcome = converted("\\int_0^1 f");
  assert.equal(outcome.source, "integral_0^1 f");
});

test("被明确排除的写法给出具体理由", () => {
  for (const name of excludedLatex.keys()) {
    const outcome = refused(`\\${name}`);
    assert.ok(outcome.reason.includes("不支持"), `\\${name} 的拒绝原因应说明不支持：${outcome.reason}`);
  }
  assert.ok(refused("\\epsilon").reason.includes("epsilon"));
});

test("空输入与非字符串输入被拒绝", () => {
  assert.equal(convertLatexToTypst("").status, "refused");
  assert.equal(convertLatexToTypst("   ").status, "refused");
  assert.equal(convertLatexToTypst(42).status, "refused");
});

test("子集清单自身自洽：声明支持的都能转换", () => {
  for (const entry of structuralSubset) {
    // cases 的 typst 形态里用 lt.eq 表达，与 latex 源一致；其余条目应能成功转换
    assert.ok(["left-right-paren", "left-right-bracket", "left-right-bar", "left-right-brace"].includes(entry.id) || converted(entry.latex).status === "converted");
  }
  for (const env of supportedEnvironments) {
    assert.equal(converted(`\\begin{${env}} a \\end{${env}}`).status, "converted");
  }
  const delimiterPairs = [["(", ")"], ["[", "]"], ["|", "|"], ["\\{", "\\}"]];
  for (const [open, close] of delimiterPairs) {
    const outcome = convertLatexToTypst(`\\left${open} x \\right${close}`);
    assert.equal(outcome.status, "converted", `\\left${open} 应可转换：${outcome.reason ?? ""}`);
  }
});

test("overset/underset 的空参数必须拒绝（否则会写出 attach(b, t: ) 这种非法 Typst）", () => {
  for (const source of ["\\overset{}{b}", "\\underset{a}{}", "\\overset{ }{ }", "\\overset{}{}"]) {
    const outcome = convertLatexToTypst(source);
    assert.equal(outcome.status, "refused", `应拒绝：${source}`);
    assert.equal(outcome.source, source, "拒绝时原样返回");
    assert.match(outcome.reason, /不能为空/);
  }
  // 正常参数仍可转换
  assert.equal(convertLatexToTypst("\\overset{a}{b}").source, "attach(b, t: a)");
  assert.equal(convertLatexToTypst("\\underset{a}{b}").source, "attach(b, b: a)");
});

test("失败语料：pmatrix 的构造特有拒绝（未闭合、结束标记错配）", () => {
  const unclosed = convertLatexToTypst("\\begin{pmatrix} 1 & 2");
  assert.equal(unclosed.status, "refused");
  assert.match(unclosed.reason, /pmatrix.*未闭合/);
  assert.equal(unclosed.source, "\\begin{pmatrix} 1 & 2", "拒绝时原样返回");

  const mismatched = convertLatexToTypst("\\begin{pmatrix} 1 \\end{bmatrix}");
  assert.equal(mismatched.status, "refused");
  assert.match(mismatched.reason, /begin\{pmatrix\}.*end\{bmatrix\}.*不匹配/);
});

test("失败语料：cases 的构造特有拒绝（未闭合）", () => {
  const unclosed = convertLatexToTypst("\\begin{cases} a & b");
  assert.equal(unclosed.status, "refused");
  assert.match(unclosed.reason, /cases.*未闭合/);
});

test("失败语料：left/right 的三种构造特有拒绝", () => {
  const leftOnly = convertLatexToTypst("\\left( x");
  assert.equal(leftOnly.status, "refused");
  assert.match(leftOnly.reason, /\\left.*没有对应的 \\right/);

  const rightOnly = convertLatexToTypst("x \\right)");
  assert.equal(rightOnly.status, "refused");
  assert.match(rightOnly.reason, /\\right.*没有对应的 \\left/);

  const mismatched = convertLatexToTypst("\\left( x \\right]");
  assert.equal(mismatched.status, "refused");
  assert.match(mismatched.reason, /定界符/);
});

test("失败语料：子集外的命令与结构错误的提示各不相同", () => {
  const unknown = convertLatexToTypst("\\unknowncmd{x}");
  assert.equal(unknown.status, "refused");
  assert.match(unknown.reason, /不支持的 LaTeX 命令 \\unknowncmd/);

  const unclosedBrace = convertLatexToTypst("\\frac{1}{2");
  assert.equal(unclosedBrace.status, "refused");
  assert.match(unclosedBrace.reason, /花括号未闭合/);

  const missingArg = convertLatexToTypst("\\frac{1}");
  assert.equal(missingArg.status, "refused");
  assert.match(missingArg.reason, /需要花括号参数/);
});

test("行不齐矩阵与无条件 cases 属于可转换（已用真引擎确认能编译）", () => {
  // 这两条曾被怀疑是缺陷；实测 mat(1, 2; 3) 与 cases(a, b) 都能编译，因此不做拒绝。
  assert.equal(convertLatexToTypst("\\begin{pmatrix} 1 & 2 \\\\ 3 \\end{pmatrix}").source, "mat(1, 2; 3)");
  assert.equal(convertLatexToTypst("\\begin{cases} a \\\\ b \\end{cases}").source, "cases(a, b)");
});
