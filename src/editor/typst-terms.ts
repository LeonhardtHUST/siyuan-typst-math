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
  mat: "Matrix · Separate columns with commas and rows with semicolons",
  cases: "Piecewise expression · Align conditions with &", vec: "Column vector",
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

export const extraHelp: Translations = {
  accent: ["accent(x, arrow) · 在 x 上方标箭头", "accent(x, arrow) · Place an arrow over x"],
  attach: ["attach(x, t: a, b: b) · 同时加上下标", "attach(x, t: a, b: b) · Attach scripts above and below"],
  class: ['class("relation", x) · 按关系符留空', 'class("relation", x) · Use relation spacing'],
  display: ["display(x) · 按独立公式排版", "display(x) · Display style"],
  inline: ["inline(x) · 按行内公式排版", "inline(x) · Inline style"],
  limits: ["limits(x)_a^b · 把上下标放在正上方和正下方", "limits(x)_a^b · Stack limits above and below"],
  scripts: ["scripts(sum)_i · 把下标放在右侧", "scripts(sum)_i · Place the subscript on the right"],
  script: ["script(x) · 使用上下标字号", "script(x) · Script size"],
  sscript: ["sscript(x) · 使用二级上下标字号", "sscript(x) · Nested script size"],
  serif: ["serif(x) · 衬线体", "serif(x) · Serif type"],
  stretch: ["stretch(arrow) · 拉伸箭头", "stretch(arrow) · Stretch an arrow"],
  underline: ["underline(x) · 下划线", "underline(x) · Line below"],
  underparen: ["underparen(x) · 下圆括号", "underparen(x) · Parenthesis below"],
  overparen: ["overparen(x) · 上圆括号", "overparen(x) · Parenthesis above"],
  undershell: ["undershell(x) · 下龟甲括号", "undershell(x) · Shell below"],
  overshell: ["overshell(x) · 上龟甲括号", "overshell(x) · Shell above"],
  let: ["#let x = 1 · 定义变量", "#let x = 1 · Bind a variable"],
  set: ["#set text(size: 12pt) · 设置默认字号", "#set text(size: 12pt) · Set the default font size"],
  show: ["#show emph: strong · 改变强调文字的样式", "#show emph: strong · Restyle emphasis"],
  context: ["#context text.size · 读取当前字号", "#context text.size · Read the current text size"],
  if: ["#if 条件 [内容] · 条件成立时显示", "#if condition [content] · Show content when true"],
  else: ["else [内容] · 条件不成立时显示", "else [content] · Show content when false"],
  for: ["#for x in xs [#x] · 逐项输出", "#for x in xs [#x] · Display each item"],
  while: ["#while 条件 { … } · 条件成立时重复执行", "#while condition { … } · Loop while true"],
  import: ['#import "file.typ": f · 导入定义', '#import "file.typ": f · Import a definition'],
  include: ['#include "file.typ" · 插入文件内容', '#include "file.typ" · Insert file contents'],
  return: ["return x · 返回函数结果", "return x · Return a value"],
  break: ["break · 退出循环", "break · Exit the loop"],
  continue: ["continue · 跳到下一轮循环", "continue · Skip to the next iteration"],
  and: ["a and b · 逻辑与", "a and b · Logical conjunction"],
  or: ["a or b · 逻辑或", "a or b · Logical disjunction"],
  not: ["not a · 逻辑非", "not a · Logical negation"],
  none: ["#none · 无值", "#none · No value"],
  auto: ["#auto · 自动选择", "#auto · Automatic value"],
  true: ["#true · 布尔值真", "#true · Boolean true"],
  false: ["#false · 布尔值假", "#false · Boolean false"],
};
