import assert from "node:assert/strict";
import test from "node:test";
import { convertLatexToTypst } from "../../src/features/conversion/latex-to-typst.ts";
import { convertTypstToLatex } from "../../src/features/conversion/typst-to-latex.ts";
import { structuralSubset, symbolTable } from "../../src/features/conversion/subset.ts";

const toLatex = (source) => {
  const outcome = convertTypstToLatex(source);
  assert.equal(outcome.status, "converted", `expected typst→latex to succeed for ${JSON.stringify(source)}: ${outcome.reason ?? ""}`);
  return outcome;
};
const refused = (source) => {
  const outcome = convertTypstToLatex(source);
  assert.equal(outcome.status, "refused", `expected refusal for ${JSON.stringify(source)}, got ${JSON.stringify(outcome.source)}`);
  return outcome;
};

test("Environment 反向：mat / bmatrix / cases", () => {
  assert.equal(toLatex("mat(a, b; c, d)").source, "\\begin{pmatrix} a & b \\\\ c & d \\end{pmatrix}");
  assert.equal(toLatex('mat(delim: "[", 1, 2; 3, 4)').source, "\\begin{bmatrix} 1 & 2 \\\\ 3 & 4 \\end{bmatrix}");
  // 新写法（& 分列）：这是真实引擎接受的形态；旧写法（; 分行）仍要能转回去。
  assert.equal(toLatex("cases(a & x > 0, b & x lt.eq 0)").source, "\\begin{cases} a & x > 0 \\\\ b & x \\le 0 \\end{cases}");
  assert.equal(toLatex("cases(a, x > 0; b, x lt.eq 0)").source, "\\begin{cases} a & x > 0 \\\\ b & x \\le 0 \\end{cases}");
});

test("外层 bmatrix 的 delim 不会传给内层 pmatrix", () => {
  const outcome = toLatex('mat(delim: "[", mat((x + 1), b; c, d), e; f, g)');
  assert.equal(
    outcome.source,
    "\\begin{bmatrix} \\begin{pmatrix} \\left( x + 1 \\right) & b \\\\ c & d \\end{pmatrix} & e \\\\ f & g \\end{bmatrix}",
  );
  assert.deepEqual(outcome.notes.map((note) => note.id), ["left-right-paren"]);
});

test("内层 bmatrix 的 delim 不会改变外层 pmatrix", () => {
  assert.equal(
    toLatex('mat(mat(delim: "[", a, b; c, d), e; f, g)').source,
    "\\begin{pmatrix} \\begin{bmatrix} a & b \\\\ c & d \\end{bmatrix} & e \\\\ f & g \\end{pmatrix}",
  );
});

test("相邻矩阵分别转换各自的定界符", () => {
  assert.equal(
    toLatex('mat(delim: "[", a, b; c, d) + mat(e, f; g, h)').source,
    "\\begin{bmatrix} a & b \\\\ c & d \\end{bmatrix} + \\begin{pmatrix} e & f \\\\ g & h \\end{pmatrix}",
  );
});

test("合法的内层矩阵不能掩盖外层不支持的 delim", () => {
  const source = '  mat(delim: "|", mat(delim: "[", a, b; c, d), e; f, g)\n';
  const outcome = refused(source);
  assert.match(outcome.reason, /mat 定界符 \|/);
  assert.equal(outcome.source, source);
});

for (const [name, source] of [
  ["cases", '  cases(delim: "[", a & x > 0, b & x lt.eq 0) + mat(c, d; e, f)  '],
  ["frac", '\tfrac(a, b, delim: "[") + mat(c, d; e, f)\n'],
]) {
  test(`${name} 的 delim 明确拒绝并原样保留输入，不传给相邻矩阵`, () => {
    const outcome = refused(source);
    assert.match(outcome.reason, new RegExp(`${name}.*delim`));
    assert.equal(outcome.source, source);
  });
}

test("cases 单列：逗号分行，不添加列", () => {
  const outcome = toLatex("cases(a, b, c)");
  assert.equal(outcome.source, "\\begin{cases} a \\\\ b \\\\ c \\end{cases}");
  assert.deepEqual(outcome.notes, []);
});

test("cases 只用顶层标点选择行列模式", () => {
  assert.equal(
    toLatex("cases(mat(a, b; c, d), e)").source,
    "\\begin{cases} \\begin{pmatrix} a & b \\\\ c & d \\end{pmatrix} \\\\ e \\end{cases}",
  );
  assert.equal(
    toLatex("cases(cases(a & b, c & d), e; f, g)").source,
    "\\begin{cases} \\begin{cases} a & b \\\\ c & d \\end{cases} & e \\\\ f & g \\end{cases}",
  );
  assert.equal(
    toLatex("cases(|a ; b|, c)").source,
    "\\begin{cases} \\left| a ; b \\right| \\\\ c \\end{cases}",
  );
  assert.equal(
    toLatex("cases(a, b) + mat(c, d; e, f)").source,
    "\\begin{cases} a \\\\ b \\end{cases} + \\begin{pmatrix} c & d \\\\ e & f \\end{pmatrix}",
  );
  assert.equal(
    toLatex('cases(";" & x, "," & y)').source,
    "\\begin{cases} \\text{;} & x \\\\ \\text{,} & y \\end{cases}",
  );
  assert.equal(
    toLatex('cases(")", "&"; "(", x)').source,
    "\\begin{cases} \\text{)} & \\text{&} \\\\ \\text{(} & x \\end{cases}",
  );
});

test("cases 混用顶层分隔符或括号不匹配时拒绝并保留原文", () => {
  for (const source of ["  cases(a & x > 0; b, x lt.eq 0)  ", "cases(a, x > 0; b & x lt.eq 0)"]) {
    const outcome = refused(source);
    assert.match(outcome.reason, /混用/);
    assert.equal(outcome.source, source);
  }
  const unbalanced = "cases([a; b), c)";
  assert.equal(refused(unbalanced).source, unbalanced);
});

test("函数与文本反向", () => {
  assert.equal(toLatex("frac(1, 2)").source, "\\frac{1}{2}");
  assert.equal(toLatex("sqrt(x)").source, "\\sqrt{x}");
  assert.equal(toLatex("root(3, x)").source, "\\sqrt[3]{x}");
  assert.equal(toLatex('"abc"').source, "\\text{abc}");
  assert.equal(toLatex("attach(b, t: a)").source, "\\overset{a}{b}");
  assert.equal(toLatex("attach(b, b: a)").source, "\\underset{a}{b}");
});

for (const [source, position] of [
  ['"', 0],
  [String.raw`"abc\"`, 0],
  [' \t"ok" + "', 9],
]) {
  test(`字符串未闭合时在开引号处拒绝: ${JSON.stringify(source)}`, () => {
    assert.deepEqual(refused(source), { status: "refused", reason: "字符串未闭合", position, source });
  });
}

test("未转义的闭引号保留空字符串和原有转义解码", () => {
  assert.equal(toLatex('""').source, "\\text{}");
  assert.equal(toLatex(String.raw`"abc\""`).source, '\\text{abc"}');
  assert.equal(toLatex(String.raw`"abc\\"`).source, String.raw`\text{abc\}`);
  assert.equal(toLatex(String.raw`"a\%b"`).source, String.raw`\text{a\%b}`);
});

for (const [call, at, reason] of [
  ["frac(a, b, c)", "c)", /frac.*只接受.*2/],
  ["sqrt(a, b)", "b)", /sqrt.*只接受.*1/],
  ["root(3, x, y)", "y)", /root.*只接受.*2/],
  ["attach(a, t: b, b: c)", "b: c", /attach.*只接受.*2/],
  ["attach(a, t: b, t: c)", "t: c", /attach.*只接受.*2/],
  ["frac(a, b,)", ",)", /frac.*只接受.*2/],
  ["sqrt(a; b)", ";", /sqrt.*分隔符/],
  ["frac(a)", ")", /frac.*缺少.*2/],
  ["sqrt()", ")", /sqrt.*第 1.*非空/],
  ["root(3)", ")", /root.*缺少.*2/],
  ["attach(a)", ")", /attach.*缺少.*t:.*b:/],
  ["frac(, b)", ",", /frac.*第 1.*非空/],
  ["frac(a, )", ")", /frac.*第 2.*非空/],
  ["sqrt( , )", ",", /sqrt.*第 1.*非空/],
  ["root(, x)", ",", /root.*第 1.*非空/],
  ["root(3, )", ")", /root.*第 2.*非空/],
  ["attach(, t: b)", ",", /attach.*第 1.*非空/],
  ["attach(a, t: )", ")", /attach.*t:.*非空/],
  ["attach(a, b: , c)", ", c", /attach.*b:.*非空/],
  ["frac(n: a, b)", "n:", /frac.*具名参数 n:/],
  ["sqrt(body: x)", "body:", /sqrt.*具名参数 body:/],
  ["root(3, body: x)", "body:", /root.*具名参数 body:/],
  ["attach(base: a, t: b)", "base:", /attach.*具名参数 base:/],
  ["attach(a, l: b)", "l:", /attach.*t:.*b:.*l:/],
  ["attach(a, b)", "b)", /attach.*具名参数.*t:.*b:/],
  ['attach(a, "t: b")', '"t: b"', /attach.*具名参数.*t:.*b:/],
  ["sqrt(frac(a, b, c))", "c)", /frac.*只接受.*2/],
  ["frac(a, b", null, /frac.*未闭合/],
]) {
  test(`固定函数的无效参数形状保留原文: ${call}`, () => {
    const prefix = " \tq + ";
    const source = `${prefix}${call}\n`;
    const outcome = refused(source);
    assert.equal(outcome.source, source);
    assert.match(outcome.reason, reason);
    assert.equal(outcome.position, at === null ? source.trimEnd().length : source.indexOf(at, prefix.length));
  });
}

test("固定函数保留嵌套数学、引号内容和两个 attach 方向", () => {
  assert.equal(
    toLatex('frac(sqrt(x_i + 1), root(3, attach(b, t: "q")))').source,
    "\\frac{\\sqrt{x_i + 1}}{\\sqrt[3]{\\overset{\\text{q}}{b}}}",
  );
  assert.equal(toLatex('root(3, attach(b, b: x^2))').source, "\\sqrt[3]{\\underset{x^2}{b}}");
  assert.equal(toLatex('frac(",", ")")').source, "\\frac{\\text{,}}{\\text{)}}");
  assert.equal(toLatex('sqrt(x ":")').source, "\\sqrt{x \\text{:}}");
  assert.equal(toLatex('sqrt(x "(")').source, "\\sqrt{x \\text{(}}");
  assert.equal(toLatex('attach("t: literal", t: "b: literal")').source, "\\overset{\\text{b: literal}}{\\text{t: literal}}");
});

test("定界符反向并标记不可逆", () => {
  const paren = toLatex("(x + 1)");
  assert.equal(paren.source, "\\left( x + 1 \\right)");
  assert.deepEqual(paren.notes.map((note) => note.id), ["left-right-paren"]);
  assert.equal(toLatex("[y]").source, "\\left[ y \\right]");
  assert.equal(toLatex("{y}").source, "\\left\\{ y \\right\\}");
  assert.equal(toLatex("|z|").source, "\\left| z \\right|");
});

test("定界符分组不能由带引号的右定界符闭合", () => {
  for (const source of ['  (")"  ', '["]"', '{"}"', '|"|"']) {
    assert.equal(refused(source).source, source);
  }
});

test("上下标反向", () => {
  assert.equal(toLatex("x^2").source, "x^2");
  assert.equal(toLatex("x_i").source, "x_i");
  assert.equal(toLatex("x^(a+b)").source, "x^{a+b}");
  assert.equal(toLatex("x_i^2").source, "x_i^2");
});

test("符号反向：Typst 名逐一映射回 LaTeX 命令", () => {
  for (const [latexName, typstName] of symbolTable) {
    const outcome = toLatex(typstName);
    assert.equal(outcome.status, "converted", `${typstName} 应可反向`);
    assert.equal(outcome.source, `\\${outcome.source.slice(1)}`);
    assert.ok(outcome.source.startsWith("\\"), `${typstName} 应映射为命令`);
  }
});

test("失败语料：非子集输入一律拒绝并保留原文", () => {
  const cases = [
    "bold(x)",
    "underbrace(a, b)",
    "mat(delim: \"(\", a, b)",
    "alpha + #x",
    "alpha \\\\ beta",
    "\"unterminated",
    "x^2^3",
    "(a",
    "a)",
    "foo",
    "attach(b, l: a)",
  ];
  for (const source of cases) {
    const outcome = refused(source);
    assert.equal(outcome.source, source, "拒绝时必须原样返回输入");
  }
});

test("空输入与非字符串输入被拒绝", () => {
  assert.equal(convertTypstToLatex("").status, "refused");
  assert.equal(convertTypstToLatex("   ").status, "refused");
  assert.equal(convertTypstToLatex(null).status, "refused");
});

test("往返一致：可逆子集以 Typst 为规范形稳定", () => {
  const reversible = structuralSubset.filter((entry) => entry.reversible);
  for (const entry of reversible) {
    const forward = convertLatexToTypst(entry.latex);
    assert.equal(forward.status, "converted", `${entry.id}: latex→typst 应成功`);
    const back = convertTypstToLatex(forward.source);
    assert.equal(back.status, "converted", `${entry.id}: typst→latex 应成功（输入 ${forward.source}）：${back.reason ?? ""}`);
    const again = convertLatexToTypst(back.source);
    assert.equal(again.status, "converted", `${entry.id}: 二次 latex→typst 应成功`);
    assert.equal(again.source, forward.source, `${entry.id}: 往返后 Typst 规范形应稳定（${forward.source} → ${back.source} → ${again.source}）`);
  }
});

test("往返一致：不可逆构造仍应稳定，但带提示", () => {
  const lossy = structuralSubset.filter((entry) => !entry.reversible);
  for (const entry of lossy) {
    const forward = convertLatexToTypst(entry.latex);
    assert.equal(forward.status, "converted");
    assert.ok(forward.notes.some((note) => note.id === entry.id), `${entry.id}: 前向应带 non-equivalence 提示`);
    const back = convertTypstToLatex(forward.source);
    assert.equal(back.status, "converted", `${entry.id}: 反向应成功`);
    const again = convertLatexToTypst(back.source);
    assert.equal(again.source, forward.source, `${entry.id}: 往返后 Typst 规范形应稳定`);
  }
});

test("符号全表往返：latex→typst→latex 得到规范拼写", () => {
  const canonical = new Map();
  for (const [latexName, typstName] of symbolTable) {
    if (!canonical.has(typstName)) canonical.set(typstName, latexName);
    const forward = convertLatexToTypst(`\\${latexName}`);
    assert.equal(forward.status, "converted");
    const back = convertTypstToLatex(forward.source);
    assert.equal(back.status, "converted");
    assert.equal(back.source, `\\${canonical.get(typstName)}`);
  }
});

test("多字符运算符：不得拆成单字符，且必须映射到等价的 LaTeX 命令", () => {
  // 上一版这条断言把 `x <= 0` → `x <= 0` 当作正确——那是错的：
  // LaTeX 里 `<=` 是「小于号 + 等号」，与 ≤ 语义不同（复核 N2）。
  const cases = [
    ["x <= 0", "x \\le 0"],
    ["x >= 1", "x \\ge 1"],
    ["a != b", "a \\ne b"],
    ["a -> b", "a \\to b"],
    ["a => b", "a \\Rightarrow b"],
    ["a +- b", "a \\pm b"],
    ["a == b", "a = b"],
  ];
  for (const [source, expected] of cases) {
    const outcome = convertTypstToLatex(source);
    assert.equal(outcome.status, "converted", `${source} 应可转换`);
    assert.equal(outcome.source, expected, `${source} 的运算符映射不正确`);
  }
});

test("无法等价映射的运算符明确拒绝（不猜、不静默改语义）", () => {
  for (const source of ["a := b", "a .. b"]) {
    const outcome = convertTypstToLatex(source);
    assert.equal(outcome.status, "refused", `${source} 应拒绝`);
    assert.match(outcome.reason, /没有等价写法/);
  }
});

test("长运算符：三字符优先匹配并映射，无等价写法的明确拒绝", () => {
  assert.equal(convertTypstToLatex("a ==> b").source, "a \\Longrightarrow b");
  assert.equal(convertTypstToLatex("a --> b").source, "a \\longrightarrow b");
  assert.equal(convertTypstToLatex("a <=> b").source, "a \\Longleftrightarrow b");
  const dash = convertTypstToLatex("a -- b");
  assert.equal(dash.status, "refused", "`--` 没有等价 LaTeX 写法，不能拆成 `- -`");
  assert.match(dash.reason, /没有等价写法/);
});

test("类级：所有多字符运算符要么映射、要么拒绝，绝不允许「转换成功但输出仍含裸运算符」", async () => {
  const { operatorCoverage } = await import("../../src/features/conversion/typst-to-latex.ts");
  const operators = ["<=", ">=", "!=", "=>", "->", "==", ":=", "..", "+-", "--", "==>", "-->", "<=>", "<===", "<=="];
  for (const op of operators) {
    const outcome = convertTypstToLatex(`a ${op} b`);
    if (outcome.status === "refused") {
      assert.match(outcome.reason, /没有等价写法/, `${op} 拒绝原因应明确`);
      continue;
    }
    // 转换成功时，输出里不得再出现这个符号本身（否则等于没转换/拆错）
    assert.equal(outcome.source.includes(op), false, `${op} 转换后仍残留原符号：${outcome.source}`);
  }
  // 覆盖率自检：被整体识别的运算符必须在映射或拒绝集合里
  const known = new Set([...operatorCoverage.mapped, ...operatorCoverage.refused]);
  for (const op of operators) {
    assert.equal(known.has(op), true, `${op} 未被登记（既不在映射也不在拒绝集）`);
  }
});
