import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import {
  getMathCompletions,
  lookupMathHelp,
  mathCompletionLimit,
  mathCompletionSelectionBase,
  mathScanBudget,
  tokenizeMathSource,
} from "../../src/editor/math-language.ts";

const moduleSource = await readFile(
  new URL("../../src/editor/math-language.ts", import.meta.url),
  "utf8",
);

const typst = (source, position, extra = {}) =>
  getMathCompletions({ source, position, dialect: "typst", ...extra });

const katex = (source, position, extra = {}) =>
  getMathCompletions({ source, position, dialect: "katex", ...extra });

const labelOf = (entries, label) =>
  entries.find((entry) => entry.label === label);

const applyCompletion = (source, entry) =>
  source.slice(0, entry.from) + entry.insertText + source.slice(entry.to);

const assertTokenRoundTrip = (source, dialect) => {
  const tokens = tokenizeMathSource(source, dialect);
  let cursor = 0;
  for (const token of tokens) {
    assert.equal(
      token.from,
      cursor,
      `${dialect}: tokens must be contiguous at ${cursor}`,
    );
    assert.ok(token.to > token.from, `${dialect}: token must not be empty`);
    assert.equal(
      token.text,
      source.slice(token.from, token.to),
      `${dialect}: token text must be the exact UTF-16 slice`,
    );
    assert.deepEqual(Object.keys(token).sort(), ["from", "kind", "text", "to"]);
    cursor = token.to;
  }
  assert.equal(cursor, source.length, `${dialect}: tokens must cover the source`);
  assert.equal(tokens.map((token) => token.text).join(""), source);
  assert.deepEqual(tokenizeMathSource(source, dialect), tokens);
  return tokens;
};

test("language model exposes an explicit scan budget, result cap and selection base", () => {
  assert.equal(mathScanBudget, 262_144);
  assert.equal(mathCompletionLimit, 40);
  assert.equal(mathCompletionSelectionBase, "new-source");
});

test("tokens stay contiguous and round-trip exact UTF-16 text for both dialects", () => {
  const sources = [
    "alpha + β\r\n// 注释 😀\r\n/* outer /* nested */ done */\r\n\"text\" sqrt(x)",
    "\\alpha + \\frac{1}{2} % 注释\r\n\\%\r\n\"q\\\"uote\" 3.5e-2",
    "😀α\uD800 x \uDC00",
    "x\r\ny\r\n",
    "  \r\n\t ",
    "\r\n",
  ];
  for (const dialect of ["typst", "katex"]) {
    for (const source of sources) {
      assertTokenRoundTrip(source, dialect);
    }
    assert.deepEqual(tokenizeMathSource("", dialect), []);
  }
});

test("typst kinds cover comments, strings, commands, keywords, symbols, functions, numbers, brackets and operators", () => {
  const source =
    "alpha + in + foo + sqrt(x) #set y = 12.5\r\n// note 😀\r\n/* outer /* nested */ inner */\r\n\"text\"\r\nif 3";
  const tokens = assertTokenRoundTrip(source, "typst");
  const kindOf = (text) =>
    tokens.find((token) => token.text === text)?.kind;
  assert.equal(kindOf("alpha"), "symbol");
  assert.equal(kindOf("in"), "symbol");
  assert.equal(kindOf("foo"), "identifier");
  assert.equal(kindOf("sqrt"), "function");
  assert.equal(kindOf("#set"), "command");
  assert.equal(kindOf("if"), "keyword");
  assert.equal(kindOf("y"), "identifier");
  assert.equal(kindOf("12.5"), "number");
  assert.equal(kindOf("3"), "number");
  assert.equal(kindOf("("), "bracket");
  assert.equal(kindOf("+"), "operator");
  assert.equal(kindOf("// note 😀"), "comment");
  assert.equal(kindOf("/* outer /* nested */ inner */"), "comment");
  assert.equal(kindOf('"text"'), "string");
  assert.equal(tokens.filter((token) => token.kind === "comment").length, 2);
});

test("katex kinds use percent comments and backslash commands without typst comment syntax", () => {
  const source =
    "\\alpha + \\frac{1}{2} % note\r\n\\% + \\\\\r\n// not a comment\r\n\"q\" 3.5e-2";
  const tokens = assertTokenRoundTrip(source, "katex");
  const kindOf = (text) =>
    tokens.find((token) => token.text === text)?.kind;
  assert.equal(kindOf("\\alpha"), "command");
  assert.equal(kindOf("\\frac"), "command");
  assert.equal(kindOf("\\%"), "command");
  assert.equal(kindOf("\\\\"), "command");
  assert.equal(kindOf("% note"), "comment");
  assert.equal(kindOf('"q"'), "string");
  assert.equal(kindOf("3.5e-2"), "number");
  assert.equal(kindOf("{"), "bracket");
  assert.equal(tokens.filter((token) => token.kind === "comment").length, 1);
  assert.equal(
    tokens.some(
      (token) => token.kind === "comment" && token.text.includes("not a comment"),
    ),
    false,
  );
  assert.equal(
    tokens.filter(
      (token) => token.kind === "operator" && token.text === "/",
    ).length,
    2,
  );
});

test("closed and unclosed strings and comments stay bounded and keep every byte", () => {
  const openString = assertTokenRoundTrip("x + \"open\r\ny", "typst");
  const stringToken = openString.find((token) => token.kind === "string");
  assert.equal(stringToken.text, "\"open\r\ny");
  assert.equal(openString[openString.length - 1].kind, "string");

  const closedMultiline = assertTokenRoundTrip("x + \"a\r\nb\" + sq", "typst");
  assert.equal(
    closedMultiline.find((token) => token.kind === "string").text,
    "\"a\r\nb\"",
  );

  const escapedString = assertTokenRoundTrip("x + \"a\\\"b\"", "typst");
  assert.equal(
    escapedString.find((token) => token.kind === "string").text,
    "\"a\\\"b\"",
  );
  const escapedKatex = assertTokenRoundTrip("x + \"a\\\"b\"", "katex");
  assert.equal(
    escapedKatex.find((token) => token.kind === "string").text,
    "\"a\\\"b\"",
  );

  const openBlock = assertTokenRoundTrip("a /* open", "typst");
  assert.equal(openBlock[openBlock.length - 1].text, "/* open");
  assert.equal(openBlock[openBlock.length - 1].kind, "comment");

  const openLine = assertTokenRoundTrip("a // open", "typst");
  assert.equal(openLine[openLine.length - 1].text, "// open");
  assert.equal(openLine[openLine.length - 1].kind, "comment");

  const openPercent = assertTokenRoundTrip("a % open", "katex");
  assert.equal(openPercent[openPercent.length - 1].text, "% open");
  assert.equal(openPercent[openPercent.length - 1].kind, "comment");

  const nested = assertTokenRoundTrip("/* a /* b */ c */", "typst");
  assert.equal(nested.length, 1);
  assert.equal(nested[0].text, "/* a /* b */ c */");
  assert.equal(nested[0].kind, "comment");
});

test("astral characters and unpaired surrogates are never split or dropped", () => {
  const source = "😀α\uD800 x \uDC00";
  for (const dialect of ["typst", "katex"]) {
    const tokens = assertTokenRoundTrip(source, dialect);
    const emojiIndex = source.indexOf("😀");
    assert.equal(
      tokens.some((token) => token.to === emojiIndex + 1),
      false,
      `${dialect}: a token boundary must not split a surrogate pair`,
    );
    const owner = tokens.find(
      (token) => token.from <= emojiIndex && emojiIndex < token.to,
    );
    assert.ok(owner.to >= emojiIndex + 2);
    assert.equal(tokens[0].text, "😀");
    assert.equal(tokens[0].kind, "plain");
    assert.equal(
      tokens.some((token) => token.text.includes("\uD800")),
      true,
    );
    assert.equal(
      tokens.some((token) => token.text.includes("\uDC00")),
      true,
    );
  }
});

test("oversized sources degrade to one plain token without truncation", () => {
  const oversized = "a".repeat(mathScanBudget + 1);
  for (const dialect of ["typst", "katex"]) {
    const tokens = tokenizeMathSource(oversized, dialect);
    assert.equal(tokens.length, 1);
    assert.deepEqual(Object.keys(tokens[0]).sort(), [
      "from",
      "kind",
      "text",
      "to",
    ]);
    assert.equal(tokens[0].from, 0);
    assert.equal(tokens[0].to, oversized.length);
    assert.equal(tokens[0].text, oversized);
    assert.equal(tokens[0].kind, "plain");
    assert.deepEqual(
      getMathCompletions({
        source: oversized,
        position: oversized.length,
        dialect,
        explicit: true,
      }),
      [],
    );
  }
  const exactBudget = "a".repeat(mathScanBudget);
  const exact = tokenizeMathSource(exactBudget, "typst");
  assert.equal(exact.length, 1);
  assert.equal(exact[0].kind, "identifier");
  assert.equal(exact[0].text, exactBudget);
});

test("tokens are inert data and the module never builds markup or evaluates source text", () => {
  const forbidden = [
    /innerHTML/,
    /outerHTML/,
    /insertAdjacentHTML/,
    /\beval\s*\(/,
    /new\s+Function/,
    /\bdocument\s*\./,
    /\bcreateElement\s*\(/,
    /\bfetch\s*\(/,
    /XMLHttpRequest/,
    /\brequire\s*\(/,
    /\bimport\s*\(/,
  ];
  for (const pattern of forbidden) {
    assert.doesNotMatch(moduleSource, pattern);
  }
  const payload =
    '<img src=x onerror="alert(1)"><script>alert(1)</script>';
  for (const dialect of ["typst", "katex"]) {
    const tokens = assertTokenRoundTrip(payload, dialect);
    assert.equal(tokens.map((token) => token.text).join(""), payload);
    for (const token of tokens) {
      assert.equal("innerHTML" in token, false);
      assert.equal("node" in token, false);
    }
  }
});

test("two typed characters suggest typst symbols and replace only that prefix", () => {
  const typed = typst("al", 2);
  const alpha = labelOf(typed, "alpha");
  assert.ok(alpha);
  assert.equal(alpha.from, 0);
  assert.equal(alpha.to, 2);
  assert.equal(alpha.kind, "symbol");
  assert.equal(alpha.insertText, "alpha");
  assert.equal(applyCompletion("al", alpha), "alpha");
  assert.equal(alpha.selectionStart, alpha.insertText.length);
  assert.equal(alpha.selectionEnd, alpha.insertText.length);
  assert.equal(typst("alph", 4)[0].label, "alpha");
  assert.equal(labelOf(typst("na", 2), "nabla").insertText, "nabla");
  assert.deepEqual(typst("al", 1), []);
  assert.deepEqual(typst("al", 0), []);
  assert.deepEqual(typst("a", 1), []);
});

test("latex completion includes the backslash in the replacement range", () => {
  const source = "x=\\al";
  const entries = katex(source, source.length);
  const alpha = labelOf(entries, "\\alpha");
  assert.ok(alpha);
  assert.equal(alpha.from, 2);
  assert.equal(alpha.to, source.length);
  assert.equal(source.slice(alpha.from, alpha.to), "\\al");
  assert.equal(applyCompletion(source, alpha), "x=\\alpha");
  assert.deepEqual(katex("al", 2), []);
  assert.deepEqual(katex("\\a", 2), []);
  const oneLetter = katex("\\a", 2, { explicit: true });
  assert.ok(oneLetter.length > 0);
  for (const entry of oneLetter) {
    assert.equal(entry.from, 0);
    assert.equal(entry.to, 2);
    assert.equal(entry.label.startsWith("\\"), true);
  }
  assert.deepEqual(katex("\\alpha", 3), []);
  assert.deepEqual(katex("\\", 1), []);
  const emptyExplicit = katex("", 0, { explicit: true });
  assert.ok(emptyExplicit.length > 0);
  for (const entry of emptyExplicit) {
    assert.equal(entry.from, 0);
    assert.equal(entry.to, 0);
    assert.equal(entry.label.startsWith("\\"), true);
    assert.equal(applyCompletion("", entry), entry.insertText);
  }
  const noSlashExplicit = katex("al", 2, { explicit: true });
  const noSlashAlpha = labelOf(noSlashExplicit, "\\alpha");
  assert.ok(noSlashAlpha);
  assert.equal(noSlashAlpha.from, 0);
  assert.equal(noSlashAlpha.to, 2);
  assert.equal(applyCompletion("al", noSlashAlpha), "\\alpha");
  const justSlash = katex("\\", 1, { explicit: true });
  assert.ok(justSlash.length > 0);
  assert.equal(justSlash[0].from, 0);
  assert.equal(justSlash[0].to, 1);
  assert.equal(applyCompletion("\\", justSlash[0]), justSlash[0].insertText);
});

test("typst qualified field access is never rewritten into a bare symbol", () => {
  for (const source of ["sym.al", "sym.", "math.al"]) {
    assert.deepEqual(typst(source, source.length), []);
    assert.deepEqual(typst(source, source.length, { explicit: true }), []);
  }
});

test("strings, comments, IME composition and illegal cursors never open completions", () => {
  assert.deepEqual(typst("x + \"al", 7, { explicit: true }), []);
  assert.deepEqual(typst("x + // al", 9, { explicit: true }), []);
  assert.deepEqual(typst("/* al", 5, { explicit: true }), []);
  assert.deepEqual(katex("x % al", 6, { explicit: true }), []);
  assert.deepEqual(typst("al", 2, { composing: true }), []);
  assert.deepEqual(typst("al", 2, { composing: true, explicit: true }), []);
  for (const position of [-1, 3, 2.5, Number.NaN, Number.POSITIVE_INFINITY]) {
    assert.deepEqual(typst("al", position), []);
    assert.deepEqual(typst("al", position, { explicit: true }), []);
  }
  const closedComment = "/* x */ al";
  assert.ok(
    labelOf(typst(closedComment, closedComment.length), "alpha"),
  );
  assert.ok(typst("/* x */", 7, { explicit: true }).length > 0);
  const closedString = "\"x\" al";
  assert.ok(labelOf(typst(closedString, closedString.length), "alpha"));
  assert.deepEqual(katex("\\al % comment", 6), []);
});

test("unclosed quoted strings keep scanning across CRLF and suppress completions", () => {
  for (const source of ["x + \"abc\nsq", "x + \"abc\r\nsq"]) {
    assert.deepEqual(typst(source, source.length, { explicit: true }), []);
  }
  const closed = "x + \"abc\r\nsq\" al";
  assert.ok(labelOf(typst(closed, closed.length), "alpha"));
  assert.deepEqual(
    katex("x + \"abc\nsq", "x + \"abc\nsq".length, { explicit: true }),
    [],
  );
});

test("a cursor inside a UTF-16 surrogate pair is rejected", () => {
  const source = "😀 al";
  assert.deepEqual(typst(source, 1, { explicit: true }), []);
  assert.ok(typst(source, 2, { explicit: true }).length > 0);
  assert.deepEqual(typst("a😀b", 2, { explicit: true }), []);
  assert.deepEqual(katex("\\al😀", 4, { explicit: true }), []);
  assert.ok(katex("\\al😀", 3, { explicit: true }).length > 0);
});

test("typst bar search maps to legal overline and macron candidates", () => {
  const overline = labelOf(typst("bar", 3), "overline");
  assert.ok(overline);
  assert.equal(overline.insertText, "overline(x)");
  assert.equal(overline.signature, "overline(body)");
  const applied = applyCompletion("bar", overline);
  assert.equal(
    applied.slice(overline.selectionStart, overline.selectionEnd),
    "x",
  );
  const macron = labelOf(typst("macr", 4), "macron");
  assert.ok(macron);
  assert.equal(macron.insertText, "macron(x)");
  assert.equal(macron.signature, "macron(base; size: 100%)");
  assert.equal(
    applyCompletion("macr", macron).slice(
      macron.selectionStart,
      macron.selectionEnd,
    ),
    "x",
  );
  const tokens = tokenizeMathSource("overline(x) + macron(x) + bar(x)", "typst");
  const kindOf = (text) => tokens.find((token) => token.text === text)?.kind;
  assert.equal(kindOf("overline"), "function");
  assert.equal(kindOf("macron"), "function");
  assert.equal(kindOf("bar"), "identifier");
  const katexBar = labelOf(katex("\\bar", 4), "\\bar");
  assert.ok(katexBar);
  assert.equal(katexBar.insertText, "\\bar{x}");
  assert.equal(katexBar.signature, "\\bar{base}");
  const katexOverline = labelOf(katex("\\overl", 6), "\\overline");
  assert.ok(katexOverline);
  assert.equal(katexOverline.insertText, "\\overline{x}");
});

test("epsilon detail uses the Greek epsilon glyph", () => {
  const entry = labelOf(typst("epsilon", 7), "epsilon");
  assert.ok(entry);
  assert.equal(entry.detail, "希腊字母 ε");
  assert.equal(entry.detail.includes("ϵ"), false);
});

test("katex style and arrow placeholders select the argument, not the opening brace", () => {
  const mathcal = labelOf(katex("\\mathc", 6), "\\mathcal");
  assert.ok(mathcal);
  assert.equal(mathcal.insertText, "\\mathcal{x}");
  assert.equal(mathcal.selectionStart, 9);
  assert.equal(mathcal.selectionEnd, 10);
  const mathcalSource = applyCompletion("\\mathc", mathcal);
  assert.equal(mathcalSource, "\\mathcal{x}");
  assert.equal(
    mathcalSource.slice(mathcal.selectionStart, mathcal.selectionEnd),
    "x",
  );
  assert.notEqual(
    mathcalSource.slice(mathcal.selectionStart, mathcal.selectionEnd),
    "{",
  );

  const arrow = labelOf(katex("\\overri", 7), "\\overrightarrow");
  assert.ok(arrow);
  assert.equal(arrow.insertText, "\\overrightarrow{x}");
  assert.equal(arrow.selectionStart, 16);
  assert.equal(arrow.selectionEnd, 17);
  const arrowSource = applyCompletion("\\overri", arrow);
  assert.equal(arrowSource, "\\overrightarrow{x}");
  assert.equal(
    arrowSource.slice(arrow.selectionStart, arrow.selectionEnd),
    "x",
  );
  assert.notEqual(
    arrowSource.slice(arrow.selectionStart, arrow.selectionEnd),
    "{",
  );
});


test("entries are plain text and the first placeholder selection is absolute in the new source", () => {
  const sqrtEntry = labelOf(typst("sq", 2), "sqrt");
  assert.ok(sqrtEntry);
  assert.deepEqual(Object.keys(sqrtEntry).sort(), [
    "detail",
    "from",
    "insertText",
    "kind",
    "label",
    "selectionEnd",
    "selectionStart",
    "signature",
    "to",
  ]);
  assert.equal(sqrtEntry.signature, "sqrt(radicand)");
  assert.equal(sqrtEntry.insertText, "sqrt(x)");
  const sqrtSource = applyCompletion("sq", sqrtEntry);
  assert.equal(sqrtSource, "sqrt(x)");
  assert.equal(
    sqrtSource.slice(sqrtEntry.selectionStart, sqrtEntry.selectionEnd),
    "x",
  );

  const latexSqrt = labelOf(katex("\\sq", 3), "\\sqrt");
  assert.ok(latexSqrt);
  assert.equal(latexSqrt.insertText, "\\sqrt{x}");
  const latexSource = applyCompletion("\\sq", latexSqrt);
  assert.equal(latexSource, "\\sqrt{x}");
  assert.equal(
    latexSource.slice(latexSqrt.selectionStart, latexSqrt.selectionEnd),
    "x",
  );

  const matEntry = labelOf(typst("ma", 2), "mat");
  assert.ok(matEntry);
  assert.equal(matEntry.insertText, "mat(1, 2; 3, 4)");
  const matSource = applyCompletion("ma", matEntry);
  assert.equal(
    matSource.slice(matEntry.selectionStart, matEntry.selectionEnd),
    "1",
  );

  const colorEntry = labelOf(typst("colo", 4), "color");
  assert.ok(colorEntry);
  assert.equal(colorEntry.kind, "fragment");
  assert.equal(colorEntry.insertText, "#text(fill: red)[x]");
  const colorSource = applyCompletion("colo", colorEntry);
  assert.equal(
    colorSource.slice(colorEntry.selectionStart, colorEntry.selectionEnd),
    "red",
  );

  const latexColor = labelOf(katex("\\textc", 6), "\\textcolor");
  assert.ok(latexColor);
  assert.equal(latexColor.insertText, "\\textcolor{red}{x}");
  const latexColorSource = applyCompletion("\\textc", latexColor);
  assert.equal(
    latexColorSource.slice(latexColor.selectionStart, latexColor.selectionEnd),
    "red",
  );

  const textEntry = labelOf(typst("te", 2), "text");
  assert.ok(textEntry);
  assert.equal(textEntry.insertText, "text(\"x\")");
  const textSource = applyCompletion("te", textEntry);
  assert.equal(
    textSource.slice(textEntry.selectionStart, textEntry.selectionEnd),
    "x",
  );

  const unicodeSource = "😀\r\nsq";
  const unicodeEntry = labelOf(typst(unicodeSource, unicodeSource.length), "sqrt");
  assert.ok(unicodeEntry);
  assert.equal(unicodeEntry.from, 4);
  const unicodeApplied = applyCompletion(unicodeSource, unicodeEntry);
  assert.equal(unicodeApplied, "😀\r\nsqrt(x)");
  assert.equal(
    unicodeApplied.slice(
      unicodeEntry.selectionStart,
      unicodeEntry.selectionEnd,
    ),
    "x",
  );
});

test("curated typst and latex vocabularies cover the documented math subset", () => {
  const typstLabels = [
    "alpha",
    "beta",
    "gamma",
    "nabla",
    "sum",
    "integral",
    "sqrt",
    "mat",
    "cases",
    "vec",
    "lr",
    "frac",
    "text",
    "color",
  ];
  for (const label of typstLabels) {
    const entry = labelOf(typst(label, label.length, { explicit: true }), label);
    assert.ok(entry, `missing typst entry ${label}`);
    if (entry.kind === "function" || entry.kind === "fragment") {
      assert.ok(entry.signature.length > 0, `${label} needs a signature`);
      assert.ok(entry.insertText.length > 0, `${label} needs an insertion`);
    }
  }
  const latexLabels = [
    "\\alpha",
    "\\beta",
    "\\gamma",
    "\\nabla",
    "\\sum",
    "\\int",
    "\\sqrt",
    "\\begin{pmatrix}",
    "\\begin{cases}",
    "\\vec",
    "\\left",
    "\\frac",
    "\\text",
    "\\textcolor",
  ];
  for (const label of latexLabels) {
    const query = label.slice(1).replace(/[^A-Za-z].*$/, "");
    const entry = labelOf(
      completeQuery(query, "katex"),
      label,
    );
    assert.ok(entry, `missing latex entry ${label}`);
    assert.equal(entry.kind === "symbol" || entry.signature.length > 0, true);
  }
});

const completeQuery = (query, dialect) =>
  getMathCompletions({
    source: dialect === "katex" ? `\\${query}` : query,
    position: dialect === "katex" ? query.length + 1 : query.length,
    dialect,
    explicit: true,
    maxResults: mathCompletionLimit,
  });

const expectedTypstPlaceholders = {
  dif: "",
  gradient: "",
  mapsto: "",
  "mapsto.long": "",
  arccos: "",
  arcsin: "",
  arctan: "",
  arg: "",
  chi: "",
  cos: "",
  cosh: "",
  cot: "",
  coth: "",
  csc: "",
  det: "",
  dim: "",
  eta: "",
  exp: "",
  gcd: "",
  inf: "",
  infinity: "",
  iota: "",
  kappa: "",
  ker: "",
  lim: "",
  liminf: "",
  limsup: "",
  ln: "",
  log: "",
  max: "",
  min: "",
  mod: "",
  nu: "",
  omicron: "",
  psi: "",
  rho: "",
  sec: "",
  sin: "",
  sinh: "",
  sup: "",
  tan: "",
  tanh: "",
  tau: "",
  upsilon: "",
  xi: "",
  zeta: "",
  alpha: "",
  beta: "",
  gamma: "",
  delta: "",
  epsilon: "",
  theta: "",
  lambda: "",
  mu: "",
  pi: "",
  sigma: "",
  phi: "",
  omega: "",
  nabla: "",
  partial: "",
  oo: "",
  sum: "",
  product: "",
  integral: "",
  times: "",
  in: "",
  subset: "",
  approx: "",
  equiv: "",
  sqrt: "x",
  root: "3",
  frac: "a",
  binom: "n",
  mat: "1",
  cases: "x",
  vec: "1",
  lr: "x",
  abs: "x",
  norm: "x",
  floor: "x",
  ceil: "x",
  round: "x",
  op: "lim",
  text: "x",
  color: "red",
  upright: "x",
  bold: "x",
  italic: "x",
  cal: "x",
  bb: "x",
  frak: "x",
  mono: "x",
  sans: "x",
  dot: "x",
  hat: "x",
  tilde: "x",
  overline: "x",
  macron: "x",
  arrow: "x",
  cancel: "x",
  underbrace: "x",
  overbrace: "x",
};

const expectedKatexPlaceholders = {
  "\\alpha": "",
  "\\beta": "",
  "\\gamma": "",
  "\\delta": "",
  "\\epsilon": "",
  "\\theta": "",
  "\\lambda": "",
  "\\mu": "",
  "\\pi": "",
  "\\sigma": "",
  "\\phi": "",
  "\\omega": "",
  "\\nabla": "",
  "\\partial": "",
  "\\infty": "",
  "\\sum": "",
  "\\prod": "",
  "\\int": "",
  "\\times": "",
  "\\in": "",
  "\\subset": "",
  "\\approx": "",
  "\\equiv": "",
  "\\sqrt": "x",
  "\\sqrt[n]": "3",
  "\\frac": "a",
  "\\binom": "n",
  "\\begin{pmatrix}": "1",
  "\\begin{cases}": "x",
  "\\vec": "x",
  "\\left": "x",
  "\\left|": "x",
  "\\left\\|": "x",
  "\\left\\lfloor": "x",
  "\\left\\lceil": "x",
  "\\operatorname{round}": "x",
  "\\operatorname": "lim",
  "\\text": "x",
  "\\textcolor": "red",
  "\\mathrm": "x",
  "\\mathbf": "x",
  "\\mathit": "x",
  "\\mathcal": "x",
  "\\mathbb": "x",
  "\\mathfrak": "x",
  "\\mathtt": "x",
  "\\mathsf": "x",
  "\\dot": "x",
  "\\hat": "x",
  "\\tilde": "x",
  "\\overline": "x",
  "\\bar": "x",
  "\\overrightarrow": "x",
  "\\cancel": "x",
  "\\underbrace": "x",
  "\\overbrace": "x",
};

test("every curated entry declares the exact first placeholder text it selects", () => {
  const collect = (dialect) => {
    const entries = new Map();
    for (const character of "abcdefghijklmnopqrstuvwxyz") {
      const source = dialect === "katex" ? `\\${character}` : character;
      const completions = getMathCompletions({
        source,
        position: source.length,
        dialect,
        explicit: true,
        maxResults: mathCompletionLimit,
      });
      for (const entry of completions) {
        if (!entries.has(entry.label)) {
          entries.set(entry.label, { entry, source });
        }
      }
    }
    return entries;
  };
  for (const dialect of ["typst", "katex"]) {
    const entries = collect(dialect);
    const expected =
      dialect === "typst"
        ? expectedTypstPlaceholders
        : expectedKatexPlaceholders;
    assert.deepEqual(
      [...entries.keys()].sort(),
      Object.keys(expected).sort(),
      `${dialect}: every curated entry needs an explicit placeholder expectation`,
    );
    for (const [label, { entry, source }] of entries) {
      assert.equal(entry.to, source.length);
      assert.ok(entry.from >= 0 && entry.from <= entry.to);
      const applied = applyCompletion(source, entry);
      assert.ok(entry.selectionStart >= entry.from);
      assert.ok(entry.selectionEnd <= applied.length);
      assert.ok(entry.selectionStart <= entry.selectionEnd);
      assert.equal(
        applied.slice(entry.selectionStart, entry.selectionEnd),
        expected[label],
        `${dialect}:${label} must select its declared placeholder`,
      );
      if (entry.kind === "function" || entry.kind === "fragment") {
        assert.ok(entry.signature.length > 0, `${entry.label} needs a signature`);
      }
    }
  }
});

test("escaped terminal quotes do not close completion string context", () => {
  for (const dialect of ["typst", "katex"]) {
    for (const source of ['"', 'x + "abc\\"', '"abc\\\\\\"', '"abc\r\n\\"']) {
      assertTokenRoundTrip(source, dialect);
      assert.deepEqual(getMathCompletions({ source, position: source.length, dialect, explicit: true }), [], `${dialect}: ${JSON.stringify(source)}`);
    }
    for (const source of ['"abc"', '"abc\\\\"', '"abc\\"def"']) {
      assertTokenRoundTrip(source, dialect);
      assert.ok(getMathCompletions({ source, position: source.length, dialect, explicit: true }).length > 0, `${dialect}: ${JSON.stringify(source)}`);
    }
  }
});

test("nested comments stay open until every block-comment level closes", () => {
  for (const source of ["/* outer /* inner */", "/* outer /* inner /* deeper */ */", "/* first */ /* outer /* inner */"]) {
    assertTokenRoundTrip(source, "typst");
    assert.deepEqual(typst(source, source.length, { explicit: true }), []);
  }
  for (const source of ["/* outer /* inner */ */", "/* outer /* inner /* deeper */ */ */", "/* first */ /* second */"]) {
    assertTokenRoundTrip(source, "typst");
    assert.ok(typst(source, source.length, { explicit: true }).length > 0);
  }
  const source = "/* outer /* inner */ */ + al";
  assert.deepEqual(typst(source, source.indexOf("*/") + 2, { explicit: true }), []);
  assert.ok(labelOf(typst(source, source.length), "alpha"));
});

test("epsilon details match each dialect without changing inserted symbols", () => {
  const typstEntry = labelOf(typst("epsilon", 7), "epsilon");
  const katexEntry = labelOf(katex("\\epsilon", 8), "\\epsilon");
  assert.equal(typstEntry.insertText, "epsilon");
  assert.equal(katexEntry.insertText, "\\epsilon");
  assert.ok(typstEntry.detail.includes("ε"));
  assert.ok(katexEntry.detail.includes("ϵ"));
});

test("result limits stay bounded, ordering is stable and exact prefixes win", () => {
  const emptyDefault = typst("", 0, { explicit: true });
  assert.equal(emptyDefault.length, 20);
  const emptyMax = typst("", 0, { explicit: true, maxResults: 100 });
  assert.equal(emptyMax.length, mathCompletionLimit);
  assert.equal(emptyMax.length <= 40, true);
  assert.deepEqual(
    typst("", 0, { explicit: true, maxResults: 100 }),
    emptyMax,
  );
  assert.deepEqual(typst("", 0, { explicit: true, maxResults: 0 }), []);
  assert.deepEqual(typst("", 0, { explicit: true, maxResults: -3 }), []);
  assert.equal(
    typst("", 0, { explicit: true, maxResults: 2.9 }).length,
    2,
  );
  assert.equal(
    typst("", 0, { explicit: true, maxResults: Number.NaN }).length,
    20,
  );
  const labels = emptyMax.map((entry) => entry.label);
  const expected = [...labels].sort((left, right) => {
    const a = left.toLowerCase();
    const b = right.toLowerCase();
    if (a < b) return -1;
    if (a > b) return 1;
    if (left < right) return -1;
    if (left > right) return 1;
    return 0;
  });
  assert.deepEqual(labels, expected);
  const textEntries = katex("\\text", 5);
  const textIndex = textEntries.findIndex((entry) => entry.label === "\\text");
  const textColorIndex = textEntries.findIndex(
    (entry) => entry.label === "\\textcolor",
  );
  assert.ok(textIndex >= 0);
  assert.ok(textColorIndex >= 0);
  assert.ok(textIndex < textColorIndex);
  assert.ok(labelOf(katex("\\inf", 4), "\\infty"));
  assert.ok(labelOf(typst("summ", 4), "sum"));
  const explicitZero = typst("x + ", 4, { explicit: true, maxResults: 5 });
  assert.ok(explicitZero.length > 0);
  for (const entry of explicitZero) {
    assert.equal(entry.from, 4);
    assert.equal(entry.to, 4);
    const applied = applyCompletion("x + ", entry);
    assert.equal(applied.slice(0, 4), "x + ");
    assert.ok(entry.selectionEnd <= applied.length);
  }
});

// R3 的未覆盖边界（清点 §3.3「转义结尾引号 / 未闭合嵌套注释」）：这些行为原本没有测试，
// 只是"看起来对"。补上后任何改动都必须保持同样的词法边界。
test("词法边界：转义结尾引号不会提前闭合字符串", () => {
  const unterminated = tokenizeMathSource('"abc\\', "typst");
  assert.deepEqual(unterminated.map((token) => [token.kind, token.text]), [["string", '"abc\\']]);

  const escapedQuote = tokenizeMathSource('"a\\"b"', "typst");
  assert.deepEqual(escapedQuote.map((token) => [token.kind, token.text]), [["string", '"a\\"b"']]);

  const escapedBackslash = tokenizeMathSource('"a\\\\"', "typst");
  assert.deepEqual(escapedBackslash.map((token) => [token.kind, token.text]), [["string", '"a\\\\"']]);
});

test("词法边界：嵌套注释未闭合时吞到末尾，闭合后不吞后续", () => {
  const unclosed = tokenizeMathSource("/* a /* b */", "typst");
  assert.deepEqual(unclosed.map((token) => [token.kind, token.text]), [["comment", "/* a /* b */"]]);

  const swallows = tokenizeMathSource("/* a /* b */ c", "typst");
  assert.deepEqual(swallows.map((token) => [token.kind, token.text]), [["comment", "/* a /* b */ c"]]);

  const balanced = tokenizeMathSource("/* a /* b */ */ x", "typst");
  assert.deepEqual(
    balanced.map((token) => [token.kind, token.text]),
    [["comment", "/* a /* b */ */"], ["plain", " "], ["identifier", "x"]],
  );
});

test("Typst ranking uses local syntax and recent names without learning from quoted examples", () => {
  const best = source => typst(source, source.length)[0].label;
  assert.equal(best("inf"), "infinity");
  assert.equal(typst("inf", 3)[1].detail, "下确界");
  assert.equal(best("in"), "in");
  assert.equal(best("x > in"), "in");
  assert.equal(best("integral x di"), "dif");
  assert.equal(best("mat(x, y) di"), "dim");
  assert.equal(best("lim_(x -> in"), "infinity");
  assert.equal(best("fr"), "frac");
  assert.equal(best("frak(x) + fr"), "frak");
  assert.equal(best('/* frak */ "frak" fr'), "frac");
  assert.equal(best("x_ma"), "max");
  assert.equal(best("ma"), "mat");
  assert.equal(best("limsup + li"), "limsup");
  assert.equal(best("limsup + lim"), "lim");
  assert.equal(typst("ma(x)", 2)[0].insertText, "mat");
  assert.deepEqual(typst("#col", 4), []);
});

test("Typst subscript completion preserves the base and existing function arguments", () => {
  const source = "x_sq(y)";
  const sqrt = typst(source, 4)[0];
  assert.equal(applyCompletion(source, sqrt), "x_sqrt(y)");
  assert.equal(sqrt.selectionStart, 6);
  assert.equal(sqrt.selectionEnd, 6);
  assert.deepEqual(tokenizeMathSource("x_alpha", "typst").map(t => t.text), ["x", "_", "alpha"]);
  assert.equal(tokenizeMathSource("#a_b", "typst")[0].text, "#a_b");
});

test("preferred spellings control the displayed candidate, insertion and final cursor", () => {
  const preferred = word => word === "infinity" ? "oo" : word;
  const entries = typst("x^inf", 5, { preferred, lang: "en" });
  assert.equal(entries[0].label, "oo");
  assert.equal(entries[0].detail, "∞ Infinity");
  assert.equal(entries[0].selectionStart, 4);
  assert.equal(entries[0].selectionEnd, 4);
  assert.equal(applyCompletion("x^inf", entries[0]), "x^oo");
  assert.equal(entries.filter(e => e.label === "oo").length, 1);
  for (const letter of "ABCDEFGHIJKLMNOPQRSTUVWXYZ") {
    const name = letter.repeat(2);
    const replacement = `bb(${letter})`;
    const entry = typst(name, 2, {preferred: word => word === name ? replacement : word})[0];
    assert.equal(entry.label, replacement);
    assert.equal(entry.insertText, replacement);
    assert.equal(entry.selectionEnd, replacement.length);
  }
  assert.equal(typst("bb", 2)[0].insertText, "bb(x)");
});

test("math help separates localized description, examples and usage notes", () => {
  const root = lookupMathHelp("sqrt", "zh-CN");
  assert.equal(root.title, "sqrt");
  assert.equal(root.detail, "平方根");
  assert.equal(root.url, "https://typst.app/docs/reference/math/roots/");
  assert.deepEqual(root.examples, [{source: "sqrt(x)", math: true}, {source: "sqrt(x^2 + y^2)", math: true}]);
  assert.ok(root.notes.length);
  assert.match(lookupMathHelp("sqrt", "ja").description, /Square root/);
  assert.match(lookupMathHelp("inf", "zh").description, /下确界/);
  assert.match(lookupMathHelp("FF", "en").description, /bb\(F\)/);
  assert.match(lookupMathHelp("#let", "zh").url, /reference\/scripting\/$/);
  assert.match(lookupMathHelp("infinity", "en").url, /symbols\/sym\/$/);
  for (const word of ["custom", "constructor", "__proto__", "https://example.org"]) {
    assert.equal(lookupMathHelp(word, "en"), null);
    assert.equal(lookupMathHelp(word, "en", "katex"), null);
  }
});

test("each curated help entry has native-dialect examples without inline separators", () => {
  for (const dialect of ["typst", "katex"]) {
    const labels = new Set();
    for (const letter of "abcdefghijklmnopqrstuvwxyz") {
      for (const entry of completeQuery(letter, dialect)) labels.add(entry.label);
    }
    for (const word of labels) for (const lang of ["en", "zh_CN"]) {
      const help = lookupMathHelp(word, lang, dialect);
      assert.ok(help, `${dialect}:${word}`);
      assert.equal(help.dialect, dialect);
      assert.ok(help.examples.length > 0);
      assert.ok(help.examples.every(example => example.source && example.math));
      assert.equal([help.detail, help.description, ...help.notes].some(text => text.includes("·")), false);
      assert.match(help.url, dialect === "typst" ? /^https:\/\/typst.app\/docs\/reference\// : /^https:\/\/katex.org\/docs\//);
    }
  }
});

test("KaTeX commands resolve their own syntax and reference rather than Typst identifiers", () => {
  const integral = lookupMathHelp("\\int", "en", "katex");
  assert.equal(integral.examples[0].source, String.raw`\int_0^1 x\,\mathrm{d}x`);
  assert.equal(integral.url, "https://katex.org/docs/supported.html");
  assert.equal(integral.examples.some(e => e.source.includes("dif")), false);
  assert.equal(lookupMathHelp("integral", "en", "katex"), null);
  assert.equal(lookupMathHelp("\\int", "en", "typst"), null);
  assert.match(lookupMathHelp("\\vec", "en", "katex").detail, /Vector arrow/);
  assert.equal(lookupMathHelp("\\vec", "en", "katex").examples[0].source, String.raw`\vec{x}`);
  assert.match(lookupMathHelp("vec", "en").detail, /Column vector/);
  assert.equal(lookupMathHelp("\\sin", "en", "katex").examples[0].source, String.raw`\sin(x)`);
  assert.equal(lookupMathHelp("\\limits", "en", "katex").examples[0].source, String.raw`\sum\limits_{i=1}^{n}i`);
  assert.ok(lookupMathHelp("\\begin", "en", "katex").examples[0].source.includes("pmatrix"));
  assert.ok(lookupMathHelp("\\begin", "en", "katex").examples.some(example => example.source.includes("cases")));
  assert.ok(lookupMathHelp("\\sqrt", "en", "katex").examples.some(example => example.source.includes("[3]")));
  assert.equal(lookupMathHelp("\\unknown", "en", "katex"), null);
  assert.match(lookupMathHelp("\\epsilon", "en", "katex").detail, /ϵ/);
  assert.match(lookupMathHelp("epsilon", "en", "typst").detail, /ε/);
});

test("Typst scripting examples are shown as code instead of math", () => {
  for (const word of ["#let", "#set", "#show", "#if", "#else", "#for", "#while", "#import", "#include", "#return", "#break", "#continue", "and", "or", "not", "none", "auto", "true", "false"]) {
    const help = lookupMathHelp(word, "en");
    assert.ok(help, word);
    assert.ok(help.examples.every(example => example.math === false), word);
    assert.ok(help.notes.length, word);
  }
  for (const word of ["integral", "sum", "product", "frac", "sqrt", "root", "mat", "cases", "limits", "bb", "bold"]) {
    const help = lookupMathHelp(word, "zh_CN");
    assert.ok(help.examples.length >= 2, word);
    assert.ok(help.notes.length > 0, word);
  }
});
