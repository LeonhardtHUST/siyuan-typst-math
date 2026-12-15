import { doubleStruck, englishDetails, extraHelp, greek, mathUsage, operators, referencePage } from "./typst-terms.ts";

export type MathDialect = "katex" | "typst";

export type MathTokenKind =
  | "plain"
  | "comment"
  | "string"
  | "command"
  | "keyword"
  | "symbol"
  | "identifier"
  | "function"
  | "number"
  | "bracket"
  | "operator";

export type MathToken = Readonly<{
  from: number;
  to: number;
  text: string;
  kind: MathTokenKind;
}>;

export type MathCompletionKind = "symbol" | "function" | "keyword" | "fragment";

export type MathCompletionRequest = Readonly<{
  source: string;
  position: number;
  dialect: MathDialect;
  explicit?: boolean;
  composing?: boolean;
  maxResults?: number;
  lang?: string;
  preferred?: (word: string) => string;
}>;

export type MathCompletion = Readonly<{
  label: string;
  kind: MathCompletionKind;
  signature: string;
  detail: string;
  from: number;
  to: number;
  insertText: string;
  selectionStart: number;
  selectionEnd: number;
}>;

export const mathScanBudget = 262_144;
export const mathCompletionLimit = 40;
export const mathCompletionSelectionBase = "new-source";

const mathCompletionDefaultLimit = 20;

const asciiLetter = (code: number): boolean =>
  (code >= 65 && code <= 90) || (code >= 97 && code <= 122);

const asciiDigit = (code: number): boolean => code >= 48 && code <= 57;

const asciiIdentifierStart = (code: number): boolean =>
  asciiLetter(code) || code === 95;

const asciiIdentifierContinue = (code: number): boolean =>
  asciiIdentifierStart(code) || asciiDigit(code);

const unicodeIdentifierStart = /^[\p{L}\p{Nl}_]$/u;
const unicodeIdentifierContinue = /^[\p{L}\p{Nl}\p{Nd}\p{Mn}\p{Mc}_]$/u;

const widthAt = (source: string, index: number): number => {
  const code = source.charCodeAt(index);
  if (code >= 0xd800 && code <= 0xdbff && index + 1 < source.length) {
    const next = source.charCodeAt(index + 1);
    if (next >= 0xdc00 && next <= 0xdfff) {
      return 2;
    }
  }
  return 1;
};

const splitsSurrogatePair = (source: string, position: number): boolean => {
  if (position <= 0 || position >= source.length) {
    return false;
  }
  const previous = source.charCodeAt(position - 1);
  const next = source.charCodeAt(position);
  return (
    previous >= 0xd800 &&
    previous <= 0xdbff &&
    next >= 0xdc00 &&
    next <= 0xdfff
  );
};

const identifierStartAt = (source: string, index: number): boolean => {
  if (index >= source.length) {
    return false;
  }
  const code = source.charCodeAt(index);
  if (code < 0x80) {
    return asciiIdentifierStart(code);
  }
  if (code >= 0xdc00 && code <= 0xdfff) {
    return false;
  }
  const width = widthAt(source, index);
  return unicodeIdentifierStart.test(source.slice(index, index + width));
};

const identifierContinueAt = (source: string, index: number): boolean => {
  if (index >= source.length) {
    return false;
  }
  const code = source.charCodeAt(index);
  if (code < 0x80) {
    return asciiIdentifierContinue(code);
  }
  if (code >= 0xdc00 && code <= 0xdfff) {
    return false;
  }
  const width = widthAt(source, index);
  return unicodeIdentifierContinue.test(source.slice(index, index + width));
};

const scanIdentifier = (source: string, start: number, math = false): number => {
  const length = source.length;
  let index = start + widthAt(source, start);
  while (index < length) {
    const code = source.charCodeAt(index);
    if (code < 0x80) {
      if ((math && code === 95) || !asciiIdentifierContinue(code)) {
        break;
      }
      index += 1;
      continue;
    }
    if (!identifierContinueAt(source, index)) {
      break;
    }
    index += widthAt(source, index);
  }
  return index;
};

const scanNumber = (source: string, start: number): number => {
  const length = source.length;
  let index = start;
  while (index < length && asciiDigit(source.charCodeAt(index))) {
    index += 1;
  }
  if (
    source.charCodeAt(index) === 46 &&
    asciiDigit(source.charCodeAt(index + 1))
  ) {
    index += 1;
    while (index < length && asciiDigit(source.charCodeAt(index))) {
      index += 1;
    }
  }
  const exponent = source.charCodeAt(index);
  if (exponent === 69 || exponent === 101) {
    let probe = index + 1;
    const sign = source.charCodeAt(probe);
    if (sign === 43 || sign === 45) {
      probe += 1;
    }
    if (asciiDigit(source.charCodeAt(probe))) {
      probe += 1;
      while (probe < length && asciiDigit(source.charCodeAt(probe))) {
        probe += 1;
      }
      index = probe;
    }
  }
  return index;
};

const scanLineComment = (source: string, start: number, marker: number): number => {
  const length = source.length;
  let index = start + marker;
  while (
    index < length &&
    source.charCodeAt(index) !== 10 &&
    source.charCodeAt(index) !== 13
  ) {
    index += 1;
  }
  return index;
};

type LexicalSpan = Readonly<{ to: number; closed: boolean }>;

const scanBlockComment = (source: string, start: number): LexicalSpan => {
  const length = source.length;
  let index = start + 2;
  let depth = 1;
  while (index < length && depth > 0) {
    if (source.charCodeAt(index) === 47 && source.charCodeAt(index + 1) === 42) {
      depth += 1;
      index += 2;
      continue;
    }
    if (source.charCodeAt(index) === 42 && source.charCodeAt(index + 1) === 47) {
      depth -= 1;
      index += 2;
      continue;
    }
    index += 1;
  }
  return { to: index, closed: depth === 0 };
};

const scanString = (source: string, start: number): LexicalSpan => {
  const length = source.length;
  let index = start + 1;
  while (index < length) {
    const code = source.charCodeAt(index);
    if (code === 92) {
      index += Math.min(2, length - index);
      continue;
    }
    if (code === 34) {
      return { to: index + 1, closed: true };
    }
    index += 1;
  }
  return { to: index, closed: false };
};

const scanLatexCommand = (source: string, start: number): number => {
  const length = source.length;
  let index = start + 1;
  if (index >= length) {
    return index;
  }
  if (asciiLetter(source.charCodeAt(index))) {
    while (index < length && asciiLetter(source.charCodeAt(index))) {
      index += 1;
    }
    if (source.charCodeAt(index) === 42) {
      index += 1;
    }
    return index;
  }
  return index + widthAt(source, index);
};

const bracketCodes = new Set([40, 41, 91, 93, 123, 125]);
const operatorCodes = new Set([
  33, 35, 36, 37, 38, 39, 42, 43, 44, 45, 46, 47, 58, 59, 60, 61, 62, 63, 64,
  92, 94, 95, 124, 126,
]);

const typstKeywords = new Set([
  "let",
  "set",
  "show",
  "context",
  "if",
  "else",
  "for",
  "while",
  "import",
  "include",
  "return",
  "break",
  "continue",
  "and",
  "or",
  "not",
  "none",
  "auto",
  "true",
  "false",
]);

const typstFunctions = new Set([
  "abs",
  "accent",
  "arrow",
  "attach",
  "bb",
  "binom",
  "bold",
  "cal",
  "cancel",
  "cases",
  "ceil",
  "class",
  "display",
  "dot",
  "hat",
  "floor",
  "frac",
  "frak",
  "inline",
  "italic",
  "limits",
  "lr",
  "macron",
  "mat",
  "mono",
  "norm",
  "op",
  "overbrace",
  "overline",
  "overparen",
  "overshell",
  "root",
  "round",
  "sans",
  "script",
  "scripts",
  "serif",
  "sqrt",
  "sscript",
  "stretch",
  "text",
  "tilde",
  "upright",
  "underbrace",
  "underline",
  "underparen",
  "undershell",
  "vec",
]);

const typstSymbols = new Set([
  ...Object.keys(greek),
  ...Object.keys(operators),
  ...doubleStruck.keys(),
  "infinity",
  "gradient",
  "mapsto",
  "dif",
  "alpha",
  "approx",
  "beta",
  "delta",
  "epsilon",
  "equiv",
  "gamma",
  "in",
  "integral",
  "lambda",
  "mu",
  "nabla",
  "oo",
  "partial",
  "phi",
  "pi",
  "product",
  "sigma",
  "subset",
  "sum",
  "theta",
  "times",
  "omega",
]);

export const classifyTypstIdentifier = (name: string): MathTokenKind => {
  if (typstKeywords.has(name)) {
    return "keyword";
  }
  if (typstFunctions.has(name)) {
    return "function";
  }
  if (typstSymbols.has(name)) {
    return "symbol";
  }
  return "identifier";
};

export function tokenizeMathSource(
  source: string,
  dialect: MathDialect,
): readonly MathToken[] {
  const length = source.length;
  if (length === 0) {
    return [];
  }
  if (length > mathScanBudget || (dialect !== "katex" && dialect !== "typst")) {
    return [{ from: 0, to: length, text: source, kind: "plain" }];
  }
  const tokens: MathToken[] = [];
  const push = (from: number, to: number, kind: MathTokenKind): void => {
    if (to <= from) {
      return;
    }
    const last = tokens[tokens.length - 1];
    if (
      kind === "plain" &&
      last !== undefined &&
      last.kind === "plain" &&
      last.to === from
    ) {
      tokens[tokens.length - 1] = {
        from: last.from,
        to,
        text: source.slice(last.from, to),
        kind: "plain",
      };
      return;
    }
    tokens.push({ from, to, text: source.slice(from, to), kind });
  };
  let index = 0;
  while (index < length) {
    const code = source.charCodeAt(index);
    const next = index + 1 < length ? source.charCodeAt(index + 1) : -1;
    if (code === 34) {
      const end = scanString(source, index).to;
      push(index, end, "string");
      index = end;
      continue;
    }
    if (dialect === "typst") {
      if (code === 47 && next === 47) {
        const end = scanLineComment(source, index, 2);
        push(index, end, "comment");
        index = end;
        continue;
      }
      if (code === 47 && next === 42) {
        const end = scanBlockComment(source, index).to;
        push(index, end, "comment");
        index = end;
        continue;
      }
      if (code === 35) {
        if (identifierStartAt(source, index + 1)) {
          const end = scanIdentifier(source, index + 1);
          push(index, end, "command");
          index = end;
          continue;
        }
        push(index, index + 1, "operator");
        index += 1;
        continue;
      }
    } else {
      if (code === 37) {
        const end = scanLineComment(source, index, 1);
        push(index, end, "comment");
        index = end;
        continue;
      }
      if (code === 92) {
        const end = scanLatexCommand(source, index);
        push(index, end, "command");
        index = end;
        continue;
      }
    }
    if (asciiDigit(code)) {
      const end = scanNumber(source, index);
      push(index, end, "number");
      index = end;
      continue;
    }
    if (identifierStartAt(source, index) && !(dialect === "typst" && code === 95)) {
      const end = scanIdentifier(source, index, dialect === "typst");
      push(
        index,
        end,
        dialect === "typst"
          ? classifyTypstIdentifier(source.slice(index, end))
          : "identifier",
      );
      index = end;
      continue;
    }
    if (bracketCodes.has(code)) {
      push(index, index + 1, "bracket");
      index += 1;
      continue;
    }
    if (operatorCodes.has(code)) {
      push(index, index + 1, "operator");
      index += 1;
      continue;
    }
    const width = widthAt(source, index);
    push(index, index + width, "plain");
    index += width;
  }
  return tokens;
}

type CuratedSide = Readonly<{
  label: string;
  kind: MathCompletionKind;
  signature: string;
  detail: string;
  insertText: string;
  placeholder?: readonly [number, number];
}>;

type CuratedEntry = Readonly<{
  aliases: readonly string[];
  typst: CuratedSide;
  katex: CuratedSide;
}>;

const makeSide = (
  label: string,
  kind: MathCompletionKind,
  detail: string,
  insertText: string,
  signature = "",
  placeholder?: readonly [number, number],
): CuratedSide => ({
  label,
  kind,
  signature,
  detail,
  insertText,
  placeholder,
});

const makeEntry = (
  aliases: readonly string[],
  typst: CuratedSide,
  katex: CuratedSide,
): CuratedEntry => ({ aliases, typst, katex });

const makeSymbol = (
  label: string,
  katexLabel: string,
  detail: string,
  aliases: readonly string[] = [],
): CuratedEntry =>
  makeEntry(
    aliases,
    makeSide(label, "symbol", detail, label),
    makeSide(katexLabel, "symbol", detail, katexLabel),
  );

const curatedMathCompletions: readonly CuratedEntry[] = [
  makeSymbol("alpha", "\\alpha", "希腊字母 α"),
  makeSymbol("beta", "\\beta", "希腊字母 β"),
  makeSymbol("gamma", "\\gamma", "希腊字母 γ"),
  makeSymbol("delta", "\\delta", "希腊字母 δ"),
  makeEntry(
    [],
    makeSide("epsilon", "symbol", "希腊字母 ε", "epsilon"),
    makeSide("\\epsilon", "symbol", "希腊字母 ϵ", "\\epsilon"),
  ),
  makeSymbol("theta", "\\theta", "希腊字母 θ"),
  makeSymbol("lambda", "\\lambda", "希腊字母 λ"),
  makeSymbol("mu", "\\mu", "希腊字母 μ"),
  makeSymbol("pi", "\\pi", "希腊字母 π"),
  makeSymbol("sigma", "\\sigma", "希腊字母 σ"),
  makeSymbol("phi", "\\phi", "希腊字母 φ"),
  makeSymbol("omega", "\\omega", "希腊字母 ω"),
  makeSymbol("nabla", "\\nabla", "∇ 向量微分算子"),
  makeSymbol("partial", "\\partial", "∂ 偏导数"),
  makeSymbol("oo", "\\infty", "∞ 无穷大", ["infinity", "inf"]),
  makeSymbol("sum", "\\sum", "∑ 求和", ["summation"]),
  makeSymbol("product", "\\prod", "∏ 连乘", ["prod"]),
  makeSymbol("integral", "\\int", "∫ 积分", ["int"]),
  makeSymbol("times", "\\times", "× 乘号"),
  makeSymbol("in", "\\in", "∈ 属于"),
  makeSymbol("subset", "\\subset", "⊂ 子集"),
  makeSymbol("approx", "\\approx", "≈ 约等于"),
  makeSymbol("equiv", "\\equiv", "≡ 恒等于"),
  makeEntry(
    [],
    makeSide("sqrt", "function", "平方根", "sqrt(x)", "sqrt(radicand)", [5, 6]),
    makeSide("\\sqrt", "function", "平方根", "\\sqrt{x}", "\\sqrt{radicand}", [6, 7]),
  ),
  makeEntry(
    [],
    makeSide("root", "function", "n 次根", "root(3, x)", "root(n, x)", [5, 6]),
    makeSide("\\sqrt[n]", "function", "n 次根", "\\sqrt[3]{x}", "\\sqrt[index]{radicand}", [6, 7]),
  ),
  makeEntry(
    [],
    makeSide("frac", "function", "分数", "frac(a, b)", "frac(a, b)", [5, 6]),
    makeSide("\\frac", "function", "分数", "\\frac{a}{b}", "\\frac{numerator}{denominator}", [6, 7]),
  ),
  makeEntry(
    [],
    makeSide("binom", "function", "二项式系数", "binom(n, k)", "binom(n, k)", [6, 7]),
    makeSide("\\binom", "function", "二项式系数", "\\binom{n}{k}", "\\binom{n}{k}", [7, 8]),
  ),
  makeEntry(
    [],
    makeSide("mat", "function", "矩阵，逗号分列，分号换行", "mat(1, 2; 3, 4)", "mat(a, b; c, d)", [4, 5]),
    makeSide("\\begin{pmatrix}", "function", "矩阵", "\\begin{pmatrix}1 & 2\\\\3 & 4\\end{pmatrix}", "\\begin{pmatrix} ... \\end{pmatrix}", [15, 16]),
  ),
  makeEntry(
    [],
    makeSide("cases", "function", "分段函数，用 & 对齐条件", "cases(x & \"if\" x > 0, -x & \"otherwise\")", "cases(x, y)", [6, 7]),
    makeSide("\\begin{cases}", "function", "分段函数", "\\begin{cases}x & \\text{if } x > 0\\\\-x & \\text{otherwise}\\end{cases}", "\\begin{cases} ... \\end{cases}", [13, 14]),
  ),
  makeEntry(
    [],
    makeSide("vec", "function", "列向量", "vec(1, 2, 3)", "vec(x, y, z)", [4, 5]),
    makeSide("\\vec", "function", "列向量", "\\vec{x}", "\\vec{vector}", [5, 6]),
  ),
  makeEntry(
    [],
    makeSide("lr", "function", "括号随内容缩放", "lr((x + 1))", "lr((x + y))", [4, 5]),
    makeSide("\\left", "function", "括号随内容缩放", "\\left(x\\right)", "\\left(content\\right)", [6, 7]),
  ),
  makeEntry(
    [],
    makeSide("abs", "function", "绝对值", "abs(x)", "abs(x)", [4, 5]),
    makeSide("\\left|", "function", "绝对值", "\\left| x \\right|", "\\left| content \\right|", [7, 8]),
  ),
  makeEntry(
    [],
    makeSide("norm", "function", "范数", "norm(x)", "norm(x)", [5, 6]),
    makeSide("\\left\\|", "function", "范数", "\\left\\| x \\right\\|", "\\left\\| content \\right\\|", [8, 9]),
  ),
  makeEntry(
    [],
    makeSide("floor", "function", "向下取整", "floor(x)", "floor(x)", [6, 7]),
    makeSide("\\left\\lfloor", "function", "向下取整", "\\left\\lfloor x \\right\\rfloor", "\\left\\lfloor content \\right\\rfloor", [13, 14]),
  ),
  makeEntry(
    [],
    makeSide("ceil", "function", "向上取整", "ceil(x)", "ceil(x)", [5, 6]),
    makeSide("\\left\\lceil", "function", "向上取整", "\\left\\lceil x \\right\\rceil", "\\left\\lceil content \\right\\rceil", [12, 13]),
  ),
  makeEntry(
    [],
    makeSide("round", "function", "四舍五入", "round(x)", "round(x)", [6, 7]),
    makeSide("\\operatorname{round}", "function", "四舍五入", "\\operatorname{round}(x)", "\\operatorname{round}(content)", [21, 22]),
  ),
  makeEntry(
    [],
    makeSide("op", "function", "自定义运算符", "op(\"lim\", limits: #true)", "op(\"lim\", limits: #true)", [4, 7]),
    makeSide("\\operatorname", "function", "自定义运算符", "\\operatorname{lim}", "\\operatorname{text}", [14, 17]),
  ),
  makeEntry(
    [],
    makeSide("text", "function", "公式中的正体文本", "text(\"x\")", "text(\"x\")", [6, 7]),
    makeSide("\\text", "function", "公式中的正体文本", "\\text{x}", "\\text{content}", [6, 7]),
  ),
  makeEntry(
    [],
    makeSide("color", "fragment", "文字颜色", "#text(fill: red)[x]", "#text(fill: color)[content]", [12, 15]),
    makeSide("\\textcolor", "function", "给文字上色", "\\textcolor{red}{x}", "\\textcolor{color}{content}", [11, 14]),
  ),
  makeEntry(
    [],
    makeSide("upright", "function", "正体字母", "upright(x)", "upright(body)", [8, 9]),
    makeSide("\\mathrm", "function", "正体字母", "\\mathrm{x}", "\\mathrm{content}", [8, 9]),
  ),
  makeEntry(
    [],
    makeSide("bold", "function", "粗体字母", "bold(x)", "bold(body)", [5, 6]),
    makeSide("\\mathbf", "function", "粗体字母", "\\mathbf{x}", "\\mathbf{content}", [8, 9]),
  ),
  makeEntry(
    [],
    makeSide("italic", "function", "斜体字母", "italic(x)", "italic(body)", [7, 8]),
    makeSide("\\mathit", "function", "斜体字母", "\\mathit{x}", "\\mathit{content}", [8, 9]),
  ),
  makeEntry(
    [],
    makeSide("cal", "function", "书法体", "cal(x)", "cal(body)", [4, 5]),
    makeSide("\\mathcal", "function", "书法体", "\\mathcal{x}", "\\mathcal{content}", [9, 10]),
  ),
  makeEntry(
    [],
    makeSide("bb", "function", "双线体", "bb(x)", "bb(body)", [3, 4]),
    makeSide("\\mathbb", "function", "双线体", "\\mathbb{x}", "\\mathbb{content}", [8, 9]),
  ),
  makeEntry(
    [],
    makeSide("frak", "function", "哥特体字母", "frak(x)", "frak(body)", [5, 6]),
    makeSide("\\mathfrak", "function", "哥特体字母", "\\mathfrak{x}", "\\mathfrak{content}", [10, 11]),
  ),
  makeEntry(
    [],
    makeSide("mono", "function", "等宽字母", "mono(x)", "mono(body)", [5, 6]),
    makeSide("\\mathtt", "function", "等宽字母", "\\mathtt{x}", "\\mathtt{content}", [8, 9]),
  ),
  makeEntry(
    [],
    makeSide("sans", "function", "无衬线字母", "sans(x)", "sans(body)", [5, 6]),
    makeSide("\\mathsf", "function", "无衬线字母", "\\mathsf{x}", "\\mathsf{content}", [8, 9]),
  ),
  makeEntry(
    [],
    makeSide("dot", "function", "字母上方加点", "dot(x)", "dot(base; size: 100%)", [4, 5]),
    makeSide("\\dot", "function", "字母上方加点", "\\dot{x}", "\\dot{base}", [5, 6]),
  ),
  makeEntry(
    [],
    makeSide("hat", "function", "字母上方加尖角", "hat(x)", "hat(base; size: 100%)", [4, 5]),
    makeSide("\\hat", "function", "字母上方加尖角", "\\hat{x}", "\\hat{base}", [5, 6]),
  ),
  makeEntry(
    [],
    makeSide("tilde", "function", "字母上方加波浪线", "tilde(x)", "tilde(base; size: 100%)", [6, 7]),
    makeSide("\\tilde", "function", "字母上方加波浪线", "\\tilde{x}", "\\tilde{base}", [7, 8]),
  ),
  makeEntry(
    ["bar"],
    makeSide("overline", "function", "上划线", "overline(x)", "overline(body)", [9, 10]),
    makeSide("\\overline", "function", "上划线", "\\overline{x}", "\\overline{content}", [10, 11]),
  ),
  makeEntry(
    [],
    makeSide("macron", "function", "字母上方加短横线", "macron(x)", "macron(base; size: 100%)", [7, 8]),
    makeSide("\\bar", "function", "字母上方加短横线", "\\bar{x}", "\\bar{base}", [5, 6]),
  ),
  makeEntry(
    [],
    makeSide("arrow", "function", "向量箭头", "arrow(x)", "arrow(base; size: 100%)", [6, 7]),
    makeSide("\\overrightarrow", "function", "向量箭头", "\\overrightarrow{x}", "\\overrightarrow{content}", [16, 17]),
  ),
  makeEntry(
    [],
    makeSide("cancel", "function", "斜线划除", "cancel(x)", "cancel(body)", [7, 8]),
    makeSide("\\cancel", "function", "斜线划除", "\\cancel{x}", "\\cancel{content}", [8, 9]),
  ),
  makeEntry(
    [],
    makeSide("underbrace", "function", "下花括号", "underbrace(x)", "underbrace(body)", [11, 12]),
    makeSide("\\underbrace", "function", "下花括号", "\\underbrace{x}", "\\underbrace{content}", [12, 13]),
  ),
  makeEntry(
    [],
    makeSide("overbrace", "function", "上花括号", "overbrace(x)", "overbrace(body)", [10, 11]),
    makeSide("\\overbrace", "function", "上花括号", "\\overbrace{x}", "\\overbrace{content}", [11, 12]),
  ),
];

type CompiledCompletion = Readonly<{
  label: string;
  matchName: string;
  aliases: readonly string[];
  kind: MathCompletionKind;
  signature: string;
  detail: string;
  insertText: string;
  placeholderStart: number;
  placeholderEnd: number;
}>;

const clamp = (value: number, maximum: number): number =>
  Math.max(0, Math.min(value, maximum));

const compileSide = (
  side: CuratedSide,
  aliases: readonly string[],
  dialect: MathDialect,
): CompiledCompletion => {
  const maximum = side.insertText.length;
  const start = clamp(side.placeholder?.[0] ?? maximum, maximum);
  const end = Math.max(start, clamp(side.placeholder?.[1] ?? maximum, maximum));
  return {
    label: side.label,
    matchName: dialect === "katex" ? side.label.slice(1) : side.label,
    aliases,
    kind: side.kind,
    signature: side.signature,
    detail: side.detail,
    insertText: side.insertText,
    placeholderStart: start,
    placeholderEnd: end,
  };
};

const typstSymbol = (name: string, detail: string): CompiledCompletion =>
  compileSide(makeSide(name, "symbol", detail, name), [], "typst");

const typstCompletions = [
  ...curatedMathCompletions.map((entry) => compileSide(entry.typst, entry.aliases, "typst")),
  typstSymbol("infinity", "∞ 无穷大"),
  typstSymbol("gradient", "∇ 梯度"),
  typstSymbol("mapsto", "↦ 映射到"),
  typstSymbol("mapsto.long", "⟼ 映射到（长箭头）"),
  typstSymbol("dif", "微分符号 d"),
  ...Object.entries(greek).map(([name, glyph]) => typstSymbol(name, `希腊字母 ${glyph}`)),
  ...Object.entries(operators).map(([name, [zh]]) => typstSymbol(name, zh)),
  ...Array.from(doubleStruck, ([name, glyph]) => typstSymbol(name, `${glyph} 双线体`)),
];
const katexCompletions = curatedMathCompletions.map((entry) =>
  compileSide(entry.katex, entry.aliases, "katex"),
);

const byLabel = new Map(typstCompletions.map(entry => [entry.label, entry]));

// Unique edit-distance-one correction. Adjacent transpositions also count
// as one edit. Only offer this for a compiler-reported unknown identifier.
export function suggestMathSpelling(word: string): string | undefined {
  if (!/^[a-zA-Z]{4,24}$/.test(word) || byLabel.has(word)) return;
  let found: string | undefined;
  for (const name of byLabel.keys()) {
    if (Math.abs(name.length - word.length) > 1) continue;
    let i = 0;
    while (i < name.length && name[i] === word[i]) i++;
    const matches = name.length === word.length
      ? name.slice(i + 1) === word.slice(i + 1) ||
        (name[i] === word[i + 1] && name[i + 1] === word[i] && name.slice(i + 2) === word.slice(i + 2))
      : name.length > word.length
        ? name.slice(i + 1) === word.slice(i)
        : name.slice(i) === word.slice(i + 1);
    if (!matches) continue;
    if (found) return;
    found = name;
  }
  return found;
}

const chinese = (lang: string) => /^zh(?:[-_]|$)/i.test(lang);
const detailFor = (entry: CompiledCompletion, lang: string): string => {
  if (chinese(lang)) return entry.detail;
  const name = entry.label;
  if (doubleStruck.has(name)) return `${doubleStruck.get(name)} Double-struck`;
  if (entry.detail.startsWith("希腊字母 ")) return entry.detail.replace("希腊字母", "Greek letter");
  return operators[name]?.[1] ?? englishDetails[name] ?? name;
};

export type MathHelpExample = Readonly<{ source: string; math: boolean; raw?: boolean }>;
export type MathHelp = Readonly<{
  title: string;
  detail: string;
  description: string;
  url: string;
  dialect: MathDialect;
  examples: readonly MathHelpExample[];
  notes: readonly string[];
}>;

const katexHelp = new Map(curatedMathCompletions.map(entry => [entry.katex.label, entry]));

export function lookupMathHelp(
  keyword: string,
  lang: string,
  dialect: MathDialect = "typst",
): MathHelp | null {
  const zh = chinese(lang);
  let name = keyword.replace(/^#/, "");
  let entry = byLabel.get(name);
  let fallback: string | undefined;
  let detail: string;
  let extra: typeof extraHelp[string] | undefined;
  if (dialect === "katex") {
    // Command names belong to the active dialect. A Typst identifier must not
    // accidentally open a KaTeX card (or be sent through a TeX renderer).
    if (!keyword.startsWith("\\")) return null;
    const paired = katexHelp.get(keyword);
    if (paired) {
      name = paired.typst.label;
      entry = byLabel.get(name);
      fallback = paired.katex.insertText;
      detail = zh ? paired.katex.detail
        : paired.katex.detail.startsWith("希腊字母 ") ? paired.katex.detail.replace("希腊字母", "Greek letter")
        : entry ? detailFor(entry, lang) : name;
      if (name === "vec") detail = zh ? "向量箭头" : "Vector arrow";
    } else {
      name = keyword.slice(1);
      if (name === "nolimits") name = "scripts";
      if (name === "begin") name = "mat";
      if (name === "limits" || name === "scripts" || name === "mat") {
        entry = byLabel.get(name);
        detail = name === "mat" ? (zh ? "矩阵与分段环境" : "Matrix and piecewise environments")
          : (zh ? "运算符上下标位置" : "Operator script placement");
      } else if (Object.prototype.hasOwnProperty.call(operators, name)) {
        entry = byLabel.get(name);
        fallback = keyword + " x";
        detail = operators[name][zh ? 0 : 1];
      } else if (Object.prototype.hasOwnProperty.call(greek, name)) {
        entry = undefined;
        fallback = keyword;
        detail = (zh ? "希腊字母 " : "Greek letter ") + greek[name];
      } else return null;
    }
  } else {
    extra = Object.prototype.hasOwnProperty.call(extraHelp, name) ? extraHelp[name] : undefined;
    if (!entry && !extra) return null;
    detail = entry ? detailFor(entry, lang) : extra!.detail[zh ? 0 : 1];
    fallback = entry?.insertText ?? extra?.example;
  }
  const usage = mathUsage[name === "infinity" ? "oo" : name];
  let examples = dialect === "typst" ? usage?.typst : usage?.katex;
  const notes = usage?.notes.map(note => note[zh ? 0 : 1]) ?? [];
  if (dialect === "katex" && keyword === "\\begin") {
    examples = [...mathUsage.mat.katex!, mathUsage.cases.katex![0]];
    notes.push(zh ? "分段表达式用 cases 环境；各分支用行分隔符分开，& 对齐条件。"
      : "Use the cases environment for piecewise expressions; separate branches with row breaks and align conditions with &.");
  }
  if (!examples) {
    if (dialect === "typst" && doubleStruck.has(name)) {
      examples = [name + " = bb(" + name[0] + ")", "x in " + name];
      notes.push(zh ? "这类两字母名称是双线体符号，可用 bb 显式设置字形。" : "Repeated-letter names are double-struck symbols; bb sets the style explicitly.");
    } else if (Object.prototype.hasOwnProperty.call(operators, name) && name !== "inf") {
      const operator = dialect === "typst" ? name : "\\" + name;
      examples = [operator + "(x)", operator + "(a + b)"];
      notes.push(zh ? "运算符名称使用正体；用括号明确其作用范围。" : "Operator names use upright type; parentheses make their scope explicit.");
    } else {
      examples = [fallback ?? keyword];
      if (/^(upright|italic|cal|frak|mono|sans|serif)$/.test(name)) {
        notes.push(zh ? "样式作用于整个参数；数学字体决定可用字形。" : "The style applies to the whole argument; available glyphs depend on the math font.");
      } else if (extra?.math === false) {
        notes.push(zh ? "这是 Typst 代码语法，示例按源码展示。" : "This is Typst code syntax; the example is shown as source.");
      }
    }
  }
  const structured = examples.map(source => ({ source, math: extra?.math !== false }));
  const url = dialect === "typst" ? referencePage(name) : "https://katex.org/docs/supported.html";
  return {
    title: keyword,
    detail,
    description: [detail, ...examples].join("\n"),
    url,
    dialect,
    examples: structured,
    notes,
  };
}

const scoreName = (name: string, query: string, offset: number): number => {
  if (name === query) {
    return offset;
  }
  if (name.startsWith(query)) {
    return offset + 1;
  }
  if (name.includes(query)) {
    return offset + 2;
  }
  return Number.POSITIVE_INFINITY;
};

const scoreCompletion = (entry: CompiledCompletion, query: string): number => {
  let best = scoreName(entry.matchName, query, 0);
  for (const alias of entry.aliases) {
    best = Math.min(best, scoreName(alias, query, 3));
  }
  return best;
};

// Lower scores win. Keep prefix/substring/alias tiers apart, then rank within
// each tier by nearby uses, argument position and how much typing is left.
const contextualScore = (
  tokens: readonly MathToken[],
  from: number,
  query: string,
  original: string,
  callFollows: boolean,
) => {
  const recent = new Map<string, number>();
  let last = "";
  let fromOfLast = -1;
  let arrow = false;
  let count = 0;
  for (let i = tokens.length - 1; i >= 0 && count < 48; i--) {
    const token = tokens[i];
    if (token.to > from || token.kind === "comment" || !token.text.trim()) continue;
    if (count === 1 && last === ">" && token.text === "-" && token.to === fromOfLast) arrow = true;
    if (count === 0) {
      last = token.text;
      fromOfLast = token.from;
    }
    if (byLabel.has(token.text)) {
      recent.set(token.text, (recent.get(token.text) ?? 0) + 1 / (1 + count / 8));
    }
    count++;
  }
  return (entry: CompiledCompletion, base: number): number => {
    const label = entry.label;
    // "inf" is also a valid infimum operator. Keep it accessible just below ∞.
    if (query === "inf" && label === "infinity") return -1;
    if (query === "in" && arrow && label === "infinity") return -0.5;
    if (base === 0) return label === original ? 0 : 0.1;
    let score = base + Math.min(0.12, (label.length - query.length) * 0.01);
    score -= Math.min(0.34, Math.log1p(recent.get(label) ?? 0) * 0.32);
    if (callFollows && entry.kind === "function") score -= 0.25;
    if ((last === "^" || last === "_") && entry.kind === "symbol") score -= 0.14;
    if (arrow && label === "infinity") score -= 0.25;
    if (recent.has("integral") && (label === "infinity" || label === "dif")) score -= 0.14;
    if (recent.has("mat") && (label === "det" || label === "dim")) score -= 0.18;
    return score;
  };
};

const compareText = (left: string, right: string): number => {
  if (left < right) {
    return -1;
  }
  if (left > right) {
    return 1;
  }
  return 0;
};

const resolveLimit = (value: number | undefined): number => {
  if (value === undefined || !Number.isFinite(value)) {
    return mathCompletionDefaultLimit;
  }
  if (value <= 0) {
    return 0;
  }
  return Math.min(mathCompletionLimit, Math.floor(value));
};

type CompletionPrefix = Readonly<{ from: number; query: string }>;

const findCompletionPrefix = (
  source: string,
  position: number,
  dialect: MathDialect,
  explicit: boolean,
): CompletionPrefix | null => {
  if (identifierContinueAt(source, position) && !(dialect === "typst" && source[position] === "_")) {
    return null;
  }
  if (dialect === "katex") {
    let start = position;
    while (start > 0 && asciiLetter(source.charCodeAt(start - 1))) {
      start -= 1;
    }
    if (start === 0 || source.charCodeAt(start - 1) !== 92) {
      if (!explicit) {
        return null;
      }
      return { from: start, query: source.slice(start, position).toLowerCase() };
    }
    const query = source.slice(start, position).toLowerCase();
    if (query.length === 0 && !explicit) {
      return null;
    }
    if (query.length > 0 && query.length < 2 && !explicit) {
      return null;
    }
    return { from: start - 1, query };
  }
  let start = position;
  while (start > 0 && source[start - 1] !== "_" && asciiIdentifierContinue(source.charCodeAt(start - 1))) {
    start -= 1;
  }
  const query = source.slice(start, position).toLowerCase();
  if (query.length === 0 && !explicit) {
    return null;
  }
  if (query.length > 0 && query.length < 2 && !explicit) {
    return null;
  }
  if (start > 0 && source.charCodeAt(start - 1) === 46) {
    return null;
  }
  if (query.length > 0 && !asciiLetter(query.charCodeAt(0))) {
    return null;
  }
  return { from: start, query };
};

const isInsideCommentOrString = (
  source: string,
  tokens: readonly MathToken[],
  position: number,
): boolean => {
  for (const token of tokens) {
    if (token.to < position) {
      continue;
    }
    if (token.from > position) {
      break;
    }
    if (token.from < position && position < token.to) {
      return token.kind === "comment" || token.kind === "string";
    }
    if (position === token.to) {
      if (token.kind === "string") {
        return !scanString(source, token.from).closed;
      }
      if (token.kind === "comment") {
        if (token.text.startsWith("/*")) {
          return !scanBlockComment(source, token.from).closed;
        }
        return true;
      }
      return false;
    }
    if (position === token.from) {
      return false;
    }
  }
  return false;
};

export function getMathCompletions(
  request: MathCompletionRequest,
): readonly MathCompletion[] {
  const { source, position, dialect } = request;
  if (request.composing === true) {
    return [];
  }
  if (!Number.isInteger(position) || position < 0 || position > source.length) {
    return [];
  }
  if (splitsSurrogatePair(source, position)) {
    return [];
  }
  if (source.length > mathScanBudget) {
    return [];
  }
  if (dialect !== "katex" && dialect !== "typst") {
    return [];
  }
  const prefix = findCompletionPrefix(
    source,
    position,
    dialect,
    request.explicit === true,
  );
  if (prefix === null) {
    return [];
  }
  const tokens = tokenizeMathSource(source, dialect);
  if (isInsideCommentOrString(source, tokens, position)) return [];
  // A # switches to code, where bare math names are not in scope.
  if (dialect === "typst" && source[prefix.from - 1] === "#") return [];
  const original = source.slice(prefix.from, position);
  const callFollows = source[position] === "(";
  const rank = dialect === "typst" && prefix.query
    ? contextualScore(tokens, prefix.from, prefix.query, original, callFollows)
    : null;
  const candidates = dialect === "katex" ? katexCompletions : typstCompletions;
  const scored: Array<{ entry: CompiledCompletion; score: number }> = [];
  for (const entry of candidates) {
    // Repeated capitals are case-sensitive. Lowercase "bb" names a function.
    const score = doubleStruck.has(entry.label)
      ? scoreName(entry.label, original, 0)
      : scoreCompletion(entry, prefix.query);
    if (Number.isFinite(score)) {
      scored.push({ entry, score: rank ? rank(entry, score) : score });
    }
  }
  scored.sort(
    (left, right) =>
      left.score - right.score ||
      compareText(left.entry.label.toLowerCase(), right.entry.label.toLowerCase()) ||
      compareText(left.entry.label, right.entry.label),
  );
  const limit = resolveLimit(request.maxResults);
  const results: MathCompletion[] = [];
  const seen = new Set<string>();
  for (const { entry } of scored) {
    if (results.length >= limit) break;
    const typst = dialect === "typst";
    const preferred = typst && entry.kind === "symbol" && request.preferred
      ? request.preferred(entry.label)
      : entry.label;
    const nameOnly = typst && callFollows && entry.kind === "function";
    const insertText = nameOnly || preferred !== entry.label ? preferred : entry.insertText;
    if (seen.has(insertText)) continue;
    seen.add(insertText);
    const changed = insertText !== entry.insertText;
    results.push({
      label: preferred,
      kind: entry.kind,
      signature: entry.signature,
      detail: typst ? detailFor(entry, request.lang ?? "zh") : entry.detail,
      from: prefix.from,
      to: position,
      insertText,
      selectionStart: prefix.from + (changed ? insertText.length : entry.placeholderStart),
      selectionEnd: prefix.from + (changed ? insertText.length : entry.placeholderEnd),
    });
  }
  return results;
}
