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

const scanIdentifier = (source: string, start: number): number => {
  const length = source.length;
  let index = start + widthAt(source, start);
  while (index < length) {
    const code = source.charCodeAt(index);
    if (code < 0x80) {
      if (!asciiIdentifierContinue(code)) {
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

const classifyTypstIdentifier = (name: string): MathTokenKind => {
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
    if (identifierStartAt(source, index)) {
      const end = scanIdentifier(source, index);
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
  makeSymbol("nabla", "\\nabla", "向量微分算子 ∇"),
  makeSymbol("partial", "\\partial", "偏导数符号 ∂"),
  makeSymbol("oo", "\\infty", "无穷大 ∞", ["infinity", "inf"]),
  makeSymbol("sum", "\\sum", "求和运算符 ∑", ["summation"]),
  makeSymbol("product", "\\prod", "连乘运算符 ∏", ["prod"]),
  makeSymbol("integral", "\\int", "积分运算符 ∫", ["int"]),
  makeSymbol("times", "\\times", "乘号 ×"),
  makeSymbol("in", "\\in", "属于关系 ∈"),
  makeSymbol("subset", "\\subset", "子集关系 ⊂"),
  makeSymbol("approx", "\\approx", "约等于关系 ≈"),
  makeSymbol("equiv", "\\equiv", "恒等关系 ≡"),
  makeEntry(
    [],
    makeSide("sqrt", "function", "平方根", "sqrt(x)", "sqrt(radicand)", [5, 6]),
    makeSide("\\sqrt", "function", "平方根", "\\sqrt{x}", "\\sqrt{radicand}", [6, 7]),
  ),
  makeEntry(
    [],
    makeSide("root", "function", "n 次根", "root(3, x)", "root(index, radicand)", [5, 6]),
    makeSide("\\sqrt[n]", "function", "n 次根", "\\sqrt[3]{x}", "\\sqrt[index]{radicand}", [6, 7]),
  ),
  makeEntry(
    [],
    makeSide("frac", "function", "分数", "frac(a, b)", "frac(numerator, denominator)", [5, 6]),
    makeSide("\\frac", "function", "分数", "\\frac{a}{b}", "\\frac{numerator}{denominator}", [6, 7]),
  ),
  makeEntry(
    [],
    makeSide("binom", "function", "二项式系数", "binom(n, k)", "binom(n, k)", [6, 7]),
    makeSide("\\binom", "function", "二项式系数", "\\binom{n}{k}", "\\binom{n}{k}", [7, 8]),
  ),
  makeEntry(
    [],
    makeSide("mat", "function", "矩阵，先行后列用分号分行", "mat(1, 2; 3, 4)", "mat(..cells; delim: auto)", [4, 5]),
    makeSide("\\begin{pmatrix}", "function", "矩阵", "\\begin{pmatrix}1 & 2\\\\3 & 4\\end{pmatrix}", "\\begin{pmatrix} ... \\end{pmatrix}", [15, 16]),
  ),
  makeEntry(
    [],
    makeSide("cases", "function", "分段函数", "cases(x & \"if\" x > 0, -x & \"otherwise\")", "cases(..branches; delim: auto)", [6, 7]),
    makeSide("\\begin{cases}", "function", "分段函数", "\\begin{cases}x & \\text{if } x > 0\\\\-x & \\text{otherwise}\\end{cases}", "\\begin{cases} ... \\end{cases}", [13, 14]),
  ),
  makeEntry(
    [],
    makeSide("vec", "function", "列向量", "vec(1, 2, 3)", "vec(..elements; delim: auto)", [4, 5]),
    makeSide("\\vec", "function", "列向量", "\\vec{x}", "\\vec{vector}", [5, 6]),
  ),
  makeEntry(
    [],
    makeSide("lr", "function", "自动缩放的定界符", "lr((x + 1))", "lr(body; size: 100%)", [4, 5]),
    makeSide("\\left", "function", "自动缩放的定界符", "\\left(x\\right)", "\\left(content\\right)", [6, 7]),
  ),
  makeEntry(
    [],
    makeSide("abs", "function", "绝对值", "abs(x)", "abs(body; size: auto)", [4, 5]),
    makeSide("\\left|", "function", "绝对值", "\\left| x \\right|", "\\left| content \\right|", [7, 8]),
  ),
  makeEntry(
    [],
    makeSide("norm", "function", "范数", "norm(x)", "norm(body; size: auto)", [5, 6]),
    makeSide("\\left\\|", "function", "范数", "\\left\\| x \\right\\|", "\\left\\| content \\right\\|", [8, 9]),
  ),
  makeEntry(
    [],
    makeSide("floor", "function", "向下取整", "floor(x)", "floor(body; size: auto)", [6, 7]),
    makeSide("\\left\\lfloor", "function", "向下取整", "\\left\\lfloor x \\right\\rfloor", "\\left\\lfloor content \\right\\rfloor", [13, 14]),
  ),
  makeEntry(
    [],
    makeSide("ceil", "function", "向上取整", "ceil(x)", "ceil(body; size: auto)", [5, 6]),
    makeSide("\\left\\lceil", "function", "向上取整", "\\left\\lceil x \\right\\rceil", "\\left\\lceil content \\right\\rceil", [12, 13]),
  ),
  makeEntry(
    [],
    makeSide("round", "function", "四舍五入", "round(x)", "round(body; size: auto)", [6, 7]),
    makeSide("\\operatorname{round}", "function", "四舍五入", "\\operatorname{round}(x)", "\\operatorname{round}(content)", [21, 22]),
  ),
  makeEntry(
    [],
    makeSide("op", "function", "文本运算符", "op(\"lim\", limits: #true)", "op(text; limits: auto)", [4, 7]),
    makeSide("\\operatorname", "function", "文本运算符", "\\operatorname{lim}", "\\operatorname{text}", [14, 17]),
  ),
  makeEntry(
    [],
    makeSide("text", "function", "公式中的正体文本", "text(\"x\")", "text(content; fill: none)", [6, 7]),
    makeSide("\\text", "function", "公式中的正体文本", "\\text{x}", "\\text{content}", [6, 7]),
  ),
  makeEntry(
    [],
    makeSide("color", "fragment", "用内联代码给文字上色", "#text(fill: red)[x]", "#text(fill: color)[content]", [12, 15]),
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
    makeSide("cal", "function", "花体字母", "cal(x)", "cal(body)", [4, 5]),
    makeSide("\\mathcal", "function", "花体字母", "\\mathcal{x}", "\\mathcal{content}", [9, 10]),
  ),
  makeEntry(
    [],
    makeSide("bb", "function", "黑板粗体字母", "bb(x)", "bb(body)", [3, 4]),
    makeSide("\\mathbb", "function", "黑板粗体字母", "\\mathbb{x}", "\\mathbb{content}", [8, 9]),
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
    makeSide("dot", "function", "点重音", "dot(x)", "dot(base; size: 100%)", [4, 5]),
    makeSide("\\dot", "function", "点重音", "\\dot{x}", "\\dot{base}", [5, 6]),
  ),
  makeEntry(
    [],
    makeSide("hat", "function", "帽子重音", "hat(x)", "hat(base; size: 100%)", [4, 5]),
    makeSide("\\hat", "function", "帽子重音", "\\hat{x}", "\\hat{base}", [5, 6]),
  ),
  makeEntry(
    [],
    makeSide("tilde", "function", "波浪重音", "tilde(x)", "tilde(base; size: 100%)", [6, 7]),
    makeSide("\\tilde", "function", "波浪重音", "\\tilde{x}", "\\tilde{base}", [7, 8]),
  ),
  makeEntry(
    ["bar"],
    makeSide("overline", "function", "上划线", "overline(x)", "overline(body)", [9, 10]),
    makeSide("\\overline", "function", "上划线", "\\overline{x}", "\\overline{content}", [10, 11]),
  ),
  makeEntry(
    [],
    makeSide("macron", "function", "横线重音", "macron(x)", "macron(base; size: 100%)", [7, 8]),
    makeSide("\\bar", "function", "横线重音", "\\bar{x}", "\\bar{base}", [5, 6]),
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
  entry: CuratedEntry,
  side: CuratedSide,
  dialect: MathDialect,
): CompiledCompletion => {
  const maximum = side.insertText.length;
  const start = clamp(side.placeholder?.[0] ?? maximum, maximum);
  const end = Math.max(start, clamp(side.placeholder?.[1] ?? maximum, maximum));
  return {
    label: side.label,
    matchName: dialect === "katex" ? side.label.slice(1) : side.label,
    aliases: entry.aliases,
    kind: side.kind,
    signature: side.signature,
    detail: side.detail,
    insertText: side.insertText,
    placeholderStart: start,
    placeholderEnd: end,
  };
};

const typstCompletions = curatedMathCompletions.map((entry) =>
  compileSide(entry, entry.typst, "typst"),
);
const katexCompletions = curatedMathCompletions.map((entry) =>
  compileSide(entry, entry.katex, "katex"),
);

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
  if (identifierContinueAt(source, position)) {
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
  while (start > 0 && asciiIdentifierContinue(source.charCodeAt(start - 1))) {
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
  dialect: MathDialect,
  position: number,
): boolean => {
  for (const token of tokenizeMathSource(source, dialect)) {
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
  if (isInsideCommentOrString(source, dialect, position)) {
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
  const candidates = dialect === "katex" ? katexCompletions : typstCompletions;
  const scored: Array<{ entry: CompiledCompletion; score: number }> = [];
  for (const entry of candidates) {
    const score = scoreCompletion(entry, prefix.query);
    if (Number.isFinite(score)) {
      scored.push({ entry, score });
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
  for (const item of scored.slice(0, limit)) {
    const entry = item.entry;
    results.push({
      label: entry.label,
      kind: entry.kind,
      signature: entry.signature,
      detail: entry.detail,
      from: prefix.from,
      to: position,
      insertText: entry.insertText,
      selectionStart: prefix.from + entry.placeholderStart,
      selectionEnd: prefix.from + entry.placeholderEnd,
    });
  }
  return results;
}
