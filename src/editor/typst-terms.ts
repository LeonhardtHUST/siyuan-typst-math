// English is the fallback for locales without a translated tooltip.
// Only fixed reference paths are linked, never text from a formula.
type Translations = Readonly<Record<string, readonly [string, string]>>;

export const operators: Translations = {
  arccos: ["反余弦", "Inverse cosine"],
  arcsin: ["反正弦", "Inverse sine"],
  arctan: ["反正切", "Inverse tangent"],
  arg: ["辐角", "Argument"],
  cos: ["余弦", "Cosine"],
  cosh: ["双曲余弦", "Hyperbolic cosine"],
  cot: ["余切", "Cotangent"],
  coth: ["双曲余切", "Hyperbolic cotangent"],
  csc: ["余割", "Cosecant"],
  det: ["行列式", "Determinant"],
  dim: ["维数", "Dimension"],
  exp: ["指数函数", "Exponential"],
  gcd: ["最大公约数", "Greatest common divisor"],
  inf: ["下确界", "Infimum"],
  ker: ["核", "Kernel"],
  lim: ["极限", "Limit"],
  liminf: ["下极限", "Limit inferior"],
  limsup: ["上极限", "Limit superior"],
  ln: ["自然对数", "Natural logarithm"],
  log: ["对数", "Logarithm"],
  max: ["最大值", "Maximum"],
  min: ["最小值", "Minimum"],
  mod: ["取模", "Modulo"],
  sec: ["正割", "Secant"],
  sin: ["正弦", "Sine"],
  sinh: ["双曲正弦", "Hyperbolic sine"],
  sup: ["上确界", "Supremum"],
  tan: ["正切", "Tangent"],
  tanh: ["双曲正切", "Hyperbolic tangent"],
};

export const greek: Readonly<Record<string, string>> = {
  zeta: "ζ", eta: "η", iota: "ι", kappa: "κ", nu: "ν", xi: "ξ",
  omicron: "ο", rho: "ρ", tau: "τ", upsilon: "υ", chi: "χ", psi: "ψ",
};

export const doubleStruck = new Map(
  [..."𝔸𝔹ℂ𝔻𝔼𝔽𝔾ℍ𝕀𝕁𝕂𝕃𝕄ℕ𝕆ℙℚℝ𝕊𝕋𝕌𝕍𝕎𝕏𝕐ℤ"].map((glyph, i) =>
    [String.fromCharCode(65 + i).repeat(2), glyph] as const),
);

export const englishDetails: Readonly<Record<string, string>> = {
  gradient: "∇ Gradient", mapsto: "↦ Maps to", "mapsto.long": "⟼ Maps to (long)",
  dif: "Differential d", nabla: "∇ Del", partial: "∂ Partial derivative", oo: "∞ Infinity", infinity: "∞ Infinity",
  sum: "∑ Sum", product: "∏ Product", integral: "∫ Integral", times: "× Multiplication",
  in: "∈ Element of", subset: "⊂ Subset", approx: "≈ Approximately equal", equiv: "≡ Identical to",
  sqrt: "Square root", root: "Nth root", frac: "Fraction", binom: "Binomial coefficient",
  mat: "Matrix: separate columns with commas and rows with semicolons",
  cases: "Piecewise expression: align conditions with &", vec: "Column vector",
  lr: "Scale delimiters to fit the expression", abs: "Absolute value", norm: "Norm",
  floor: "Floor", ceil: "Ceiling", round: "Round to the nearest integer",
  op: "Custom text operator", text: "Text inside an equation", color: "Text color",
  upright: "Upright", bold: "Bold", italic: "Italic", cal: "Calligraphic",
  bb: "Double-struck", frak: "Fraktur", mono: "Monospace", sans: "Sans serif",
  dot: "Dot above", hat: "Circumflex above", tilde: "Tilde above", overline: "Line above",
  macron: "Macron above", arrow: "Arrow above", cancel: "Strike through",
  underbrace: "Brace below", overbrace: "Brace above",
};

// Each group shares a page in the Typst reference.
const pages = new Map<string, string>();
for (const [path, names] of [
  ["math", "dif"],
  ["math/roots", "root sqrt"],
  ["math/styles", "upright bold italic"],
  ["math/variants", "bb cal frak mono sans serif"],
  ["math/lr", "lr abs norm ceil floor round mid"],
  ["math/accent", "accent dot hat tilde macron arrow"],
  ["math/underover", "underbrace overbrace overline underline overparen underparen overshell undershell"],
  ["math/attach", "attach limits scripts"],
  ["math/sizes", "display inline script sscript"],
  ["text/text", "text color"],
  ["scripting", "let if else for while import include return break continue and or not"],
  ["styling", "set show"],
  ["context", "context"],
  ["foundations/none", "none"],
  ["foundations/auto", "auto"],
  ["foundations/bool", "true false"],
]) {
  for (const name of names.split(" ")) pages.set(name, path);
}
for (const name of ["binom", "cancel", "cases", "class", "frac", "mat", "op", "stretch", "vec"]) {
  pages.set(name, `math/${name}`);
}
for (const name of Object.keys(operators)) pages.set(name, "math/op");

export const referencePage = (word: string): string =>
  `https://typst.app/docs/reference/${pages.get(word) ?? "symbols/sym"}/`;

export type ExtraHelp = Readonly<{
  example: string;
  detail: readonly [string, string];
  math?: false;
}>;

export const extraHelp: Readonly<Record<string, ExtraHelp>> = {
  accent: { example: "accent(x, arrow)", detail: ["在 x 上方标箭头", "Place an arrow over x"] },
  attach: { example: "attach(x, t: a, b: b)", detail: ["同时加上下标", "Attach scripts above and below"] },
  class: { example: 'class("relation", x)', detail: ["按关系符留空", "Use relation spacing"] },
  display: { example: "display(x)", detail: ["按独立公式排版", "Display style"] },
  inline: { example: "inline(x)", detail: ["按行内公式排版", "Inline style"] },
  limits: { example: "limits(sum)_(i=1)^n i", detail: ["把上下标放在正上方和正下方", "Stack limits above and below"] },
  scripts: { example: "scripts(sum)_(i=1)^n i", detail: ["把上下标放在右侧", "Place scripts on the right"] },
  script: { example: "script(x)", detail: ["使用上下标字号", "Script size"] },
  sscript: { example: "sscript(x)", detail: ["使用二级上下标字号", "Nested script size"] },
  serif: { example: "serif(x)", detail: ["衬线体", "Serif type"] },
  stretch: { example: "stretch(arrow.r, size: #2em)", detail: ["拉伸箭头", "Stretch an arrow"] },
  underline: { example: "underline(x)", detail: ["下划线", "Line below"] },
  underparen: { example: "underparen(x)", detail: ["下圆括号", "Parenthesis below"] },
  overparen: { example: "overparen(x)", detail: ["上圆括号", "Parenthesis above"] },
  undershell: { example: "undershell(x)", detail: ["下龟甲括号", "Shell below"] },
  overshell: { example: "overshell(x)", detail: ["上龟甲括号", "Shell above"] },
  let: { example: "#let x = 1", detail: ["定义变量", "Bind a variable"], math: false },
  set: { example: "#set text(size: 12pt)", detail: ["设置默认字号", "Set the default font size"], math: false },
  show: { example: "#show emph: strong", detail: ["改变强调文字的样式", "Restyle emphasis"], math: false },
  context: { example: "#context text.size", detail: ["读取当前字号", "Read the current text size"], math: false },
  if: { example: "#if true [yes]", detail: ["条件成立时显示", "Show content when true"], math: false },
  else: { example: "#if false [yes] else [no]", detail: ["条件不成立时显示", "Show content when false"], math: false },
  for: { example: "#for x in (1, 2, 3) [#x]", detail: ["逐项输出", "Display each item"], math: false },
  while: { example: "#let x = 0; #while x < 3 { x += 1 }", detail: ["条件成立时重复执行", "Loop while true"], math: false },
  import: { example: '#import "file.typ": f', detail: ["导入定义", "Import a definition"], math: false },
  include: { example: '#include "file.typ"', detail: ["插入文件内容", "Insert file contents"], math: false },
  return: { example: "#let f(x) = { return x }", detail: ["返回函数结果", "Return a value"], math: false },
  break: { example: "#for x in (1, 2) { if x == 2 { break } }", detail: ["退出循环", "Exit the loop"], math: false },
  continue: { example: "#for x in (1, 2) { if x == 1 { continue }; x }", detail: ["跳到下一轮循环", "Skip to the next iteration"], math: false },
  and: { example: "#(true and false)", detail: ["逻辑与", "Logical conjunction"], math: false },
  or: { example: "#(true or false)", detail: ["逻辑或", "Logical disjunction"], math: false },
  not: { example: "#(not true)", detail: ["逻辑非", "Logical negation"], math: false },
  none: { example: "#none", detail: ["无值", "No value"], math: false },
  auto: { example: "#set page(width: auto)", detail: ["自动选择", "Automatic value"], math: false },
  true: { example: "#true", detail: ["布尔值真", "Boolean true"], math: false },
  false: { example: "#false", detail: ["布尔值假", "Boolean false"], math: false },
};

export type MathUsage = Readonly<{
  typst: readonly string[];
  katex?: readonly string[];
  notes: readonly (readonly [string, string])[];
}>;

// Fixed examples use each engine's native syntax. They are rendered separately
// from the explanatory text, never parsed out of a localized sentence.
export const mathUsage: Readonly<Record<string, MathUsage>> = {
  integral: {
    typst: ["integral_0^1 x dif x", "integral_0^infinity e^(-x) dif x"],
    katex: [String.raw`\int_0^1 x\,\mathrm{d}x`, String.raw`\int_0^\infty e^{-x}\,\mathrm{d}x`],
    notes: [["用 _ 和 ^ 指定积分下限与上限。", "Use _ and ^ for lower and upper integration bounds."],
      ["Typst 用 dif 排版微分符号；KaTeX 可用 \\mathrm{d}。", "Typst uses dif for a differential; KaTeX can use \\mathrm{d}."]],
  },
  dif: {
    typst: ["integral f(x) dif x", "dif^2 y / dif x^2"],
    notes: [["dif 是正体微分符号，不是普通变量 d。", "dif is an upright differential symbol, rather than a variable d."]],
  },
  sum: {
    typst: ["sum_(i=1)^n i", "sum_(k=0)^infinity x^k"],
    katex: [String.raw`\sum_{i=1}^{n} i`, String.raw`\sum_{k=0}^{\infty} x^k`],
    notes: [["多个字符的上下标需要分组：Typst 用括号，KaTeX 用花括号。", "Group multi-character scripts with parentheses in Typst and braces in KaTeX."]],
  },
  product: {
    typst: ["product_(i=1)^n i", "product_(k=1)^n (1 + x_k)"],
    katex: [String.raw`\prod_{i=1}^{n} i`, String.raw`\prod_{k=1}^{n}(1+x_k)`],
    notes: [["连乘的上下限使用 _ 和 ^，分组规则与求和相同。", "Use _ and ^ for product bounds, grouped as for a sum."]],
  },
  frac: {
    typst: ["frac(a, b)", "(x + 1) / (x - 1)"],
    katex: [String.raw`\frac{a}{b}`, String.raw`\frac{x+1}{x-1}`],
    notes: [["第一个参数为分子，第二个参数为分母。", "The first argument is the numerator and the second is the denominator."],
      ["Typst 也可用 / 自动构成分数；KaTeX 的 / 保持为斜杠。", "Typst also builds fractions with /; KaTeX leaves / as a slash."]],
  },
  sqrt: {
    typst: ["sqrt(x)", "sqrt(x^2 + y^2)"],
    katex: [String.raw`\sqrt{x}`, String.raw`\sqrt{x^2+y^2}`, String.raw`\sqrt[3]{x}`],
    notes: [["根号覆盖整个参数；指定根指数时，Typst 用 root，KaTeX 用可选参数。", "The root covers its whole argument. For an index, use root in Typst or an optional argument in KaTeX."]],
  },
  root: {
    typst: ["root(3, x)", "root(n, x + 1)"],
    katex: [String.raw`\sqrt[3]{x}`, String.raw`\sqrt[n]{x+1}`],
    notes: [["Typst 的第一个参数是根指数，第二个是被开方数。", "In Typst, the first argument is the index and the second is the radicand."]],
  },
  mat: {
    typst: ["mat(1, 2; 3, 4)", 'mat(delim: "[", a, b; c, d)'],
    katex: [String.raw`\begin{pmatrix}1 & 2\\3 & 4\end{pmatrix}`, String.raw`\begin{bmatrix}a & b\\c & d\end{bmatrix}`],
    notes: [["Typst 用逗号分列、分号换行；KaTeX 用 & 分列、\\\\ 换行。", "Typst separates columns with commas and rows with semicolons; KaTeX uses & and \\\\."],
      ["Typst 用 delim 选择括号，KaTeX 选择 pmatrix 或 bmatrix 等环境。", "Typst selects delimiters with delim; KaTeX uses environments such as pmatrix or bmatrix."]],
  },
  cases: {
    typst: ['cases(x & "if" x > 0, -x & "otherwise")', 'cases(1 & "if" x = 0, 0 & "otherwise")'],
    katex: [String.raw`\begin{cases}x & \text{if }x>0\\-x & \text{otherwise}\end{cases}`, String.raw`\begin{cases}1 & x=0\\0 & x\ne0\end{cases}`],
    notes: [["用 & 对齐表达式与条件；Typst 各分支用逗号分隔。", "Use & to align each expression with its condition; Typst separates branches with commas."]],
  },
  limits: {
    typst: ["limits(sum)_(i=1)^n i", "limits(integral)_0^1 x dif x"],
    katex: [String.raw`\sum\limits_{i=1}^{n}i`, String.raw`\int\limits_0^1 x\,\mathrm{d}x`],
    notes: [["让运算符的上下限位于正上方与正下方；侧标可用 Typst scripts 或 KaTeX \\nolimits。", "Stack bounds above and below an operator; use Typst scripts or KaTeX \\nolimits for side scripts."]],
  },
  scripts: {
    typst: ["scripts(sum)_(i=1)^n i"],
    katex: [String.raw`\sum\nolimits_{i=1}^{n}i`],
    notes: [["把运算符的上下标放在右侧。", "Place an operator's scripts to its right."]],
  },
  lim: {
    typst: ["lim_(x -> 0) sin(x) / x", "lim_(n -> infinity) (1 + 1/n)^n"],
    katex: [String.raw`\lim_{x\to0}\frac{\sin x}{x}`, String.raw`\lim_{n\to\infty}(1+1/n)^n`],
    notes: [["极限条件放在下标，箭头表示趋近方向。", "Put the limiting condition in a subscript, with an arrow for the approach."]],
  },
  inf: {
    typst: ["inf_(x in A) f(x)"],
    katex: [String.raw`\inf_{x\in A}f(x)`],
    notes: [["inf 表示下确界；无穷大在 Typst 中写作 infinity 或 oo，在 KaTeX 中写作 \\infty。", "inf means infimum. Write infinity or oo in Typst, and \\infty in KaTeX, for infinity."]],
  },
  oo: {
    typst: ["infinity = oo", "lim_(x -> infinity) 1/x = 0"],
    katex: [String.raw`\infty`, String.raw`\lim_{x\to\infty}1/x=0`],
    notes: [["Typst 的 infinity 与 oo 是同一符号的两种名称。", "infinity and oo are two Typst names for the same symbol."]],
  },
  vec: {
    typst: ["vec(1, 2, 3)", 'vec(delim: "[", x, y, z)'],
    katex: [String.raw`\vec{x}`, String.raw`\vec{AB}`],
    notes: [["Typst 的 vec 创建列向量，KaTeX 的 \\vec 在字母上方加箭头。", "Typst vec creates a column vector; KaTeX \\vec places an arrow over letters."]],
  },
  bb: {
    typst: ["bb(R)", "x in bb(R)^n"],
    katex: [String.raw`\mathbb{R}`, String.raw`x\in\mathbb{R}^n`],
    notes: [["双线体通常用于数集名称，如实数 R。", "Double-struck letters commonly name number sets, such as the reals R."]],
  },
  bold: {
    typst: ["bold(x)", "bold(A) bold(x) = bold(b)"],
    katex: [String.raw`\mathbf{x}`, String.raw`\mathbf{A}\mathbf{x}=\mathbf{b}`],
    notes: [["粗体可区分向量和矩阵；字体样式由当前数学字体支持情况决定。", "Bold letters can distinguish vectors and matrices; available styles depend on the math font."]],
  },
};
