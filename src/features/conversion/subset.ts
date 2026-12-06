/**
 * E3-02 声明的转换子集。
 *
 * 原则（与总计划一致）：**只承诺经过测试的语法子集**，不承诺任意可逆。
 * 每一条都写明是否可逆、以及丢失了什么；不在表里的构造一律拒绝（见 latex-to-typst.ts），
 * 由调用方决定"失败留原文"。
 */

export type ConversionDirection = "latex-to-typst" | "typst-to-latex";

export type SubsetEntry = {
  /** 稳定标识，测试与 UI 提示都用它。 */
  readonly id: string;
  /** LaTeX 源形态（用于文档与测试对照）。 */
  readonly latex: string;
  /** Typst 源形态。 */
  readonly typst: string;
  /**
   * 是否可在两个方向上无损往返。
   * false 表示只能单向转换，或往返会丢信息——转换结果会带一条 non-equivalence 提示。
   */
  readonly reversible: boolean;
  /** 不可逆时说明丢掉了什么；可逆时为 null。 */
  readonly loss: string | null;
};

/** 单符号映射：LaTeX 命令（不含反斜杠）→ Typst 标识。 */
export const symbolTable: ReadonlyMap<string, string> = new Map<string, string>([
  // 小写希腊
  ["alpha", "alpha"],
  ["beta", "beta"],
  ["gamma", "gamma"],
  ["delta", "delta"],
  ["theta", "theta"],
  ["lambda", "lambda"],
  ["mu", "mu"],
  ["pi", "pi"],
  ["sigma", "sigma"],
  ["phi", "phi"],
  ["omega", "omega"],
  ["psi", "psi"],
  // 大写希腊
  ["Gamma", "Gamma"],
  ["Delta", "Delta"],
  ["Theta", "Theta"],
  ["Lambda", "Lambda"],
  ["Pi", "Pi"],
  ["Sigma", "Sigma"],
  ["Phi", "Phi"],
  ["Omega", "Omega"],
  // 运算符与关系
  ["times", "times"],
  ["cdot", "dot"],
  ["pm", "plus.minus"],
  ["mp", "minus.plus"],
  ["le", "lt.eq"],
  ["leq", "lt.eq"],
  ["ge", "gt.eq"],
  ["geq", "gt.eq"],
  ["ne", "eq.not"],
  ["neq", "eq.not"],
  ["approx", "approx"],
  ["equiv", "equiv"],
  ["infty", "infinity"],
  ["partial", "diff"],
  ["nabla", "nabla"],
  ["forall", "forall"],
  ["exists", "exists"],
  ["in", "in"],
  ["notin", "in.not"],
  ["subset", "subset"],
  ["cup", "union"],
  ["cap", "sect"],
  ["to", "arrow.r"],
  ["rightarrow", "arrow.r"],
  ["Rightarrow", "arrow.r.double"],
  ["mapsto", "arrow.r.bar"],
  ["sum", "sum"],
  ["prod", "product"],
  ["int", "integral"],
  ["ldots", "dots"],
  ["cdots", "dots.c"],
]);

/**
 * 明确**不**支持的常见写法。列在这里是为了让拒绝信息可解释，
 * 而不是静默转出一个语义不同或排版不同的结果。
 */
export const excludedLatex: ReadonlyMap<string, string> = new Map<string, string>([
  ["epsilon", "LaTeX 的 \\epsilon 是 ϵ、\\varepsilon 是 ε；Typst 的 epsilon 与它们口径不同，不自动映射"],
  ["varepsilon", "同上：希腊字母变体在两种方言里并非一一对应"],
  ["mathbb", "黑板体在 Typst 里用 bb(...)，字体回退不保证一致"],
  ["mathcal", "花体在 Typst 里用 cal(...)，字体回退不保证一致"],
  ["boldsymbol", "粗斜体语义依赖字体与族，未纳入子集"],
  ["overrightarrow", "Typst 里没有等价构造，需 attach 组合，未纳入子集"],
  ["newcommand", "宏定义会改变后续语义，转换器不执行宏展开"],
  ["def", "同上"],
]);

/** 结构化映射：需要参数或环境展开的构造。 */
/**
 * 反向（Typst → LaTeX）是**库能力**：插件 UI 只做 LaTeX → Typst。
 * 且**双向不等价**——子集外的 Typst 写法会被拒绝，部分 LaTeX 命令（如 `\implies`）
 * 也不在正向子集内，因此不承诺"往返回到原样"。
 */
export const structuralSubset: readonly SubsetEntry[] = [
  {
    id: "frac",
    latex: "\\frac{a}{b}",
    typst: "frac(a, b)",
    reversible: true,
    loss: null,
  },
  {
    id: "sqrt",
    latex: "\\sqrt{x}",
    typst: "sqrt(x)",
    reversible: true,
    loss: null,
  },
  {
    id: "root",
    latex: "\\sqrt[n]{x}",
    typst: "root(n, x)",
    reversible: true,
    loss: null,
  },
  {
    id: "text",
    latex: "\\text{abc}",
    typst: "\"abc\"",
    reversible: true,
    loss: null,
  },
  {
    id: "pmatrix",
    latex: "\\begin{pmatrix} a & b \\\\ c & d \\end{pmatrix}",
    typst: "mat(a, b; c, d)",
    reversible: true,
    loss: null,
  },
  {
    id: "bmatrix",
    latex: "\\begin{bmatrix} a & b \\\\ c & d \\end{bmatrix}",
    typst: "mat(delim: \"[\", a, b; c, d)",
    reversible: true,
    loss: null,
  },
  {
    id: "cases",
    latex: "\\begin{cases} a & x > 0 \\\\ b & x \\le 0 \\end{cases}",
    typst: "cases(a & x > 0, b & x lt.eq 0)",
    reversible: true,
    loss: null,
  },
  {
    id: "overset",
    latex: "\\overset{a}{b}",
    typst: "attach(b, t: a)",
    reversible: true,
    loss: null,
  },
  {
    id: "underset",
    latex: "\\underset{a}{b}",
    typst: "attach(b, b: a)",
    reversible: true,
    loss: null,
  },
  {
    id: "left-right-paren",
    latex: "\\left( x \\right)",
    typst: "(x)",
    reversible: false,
    loss: "Typst 的括号自动按内容高度伸缩，显式 \\left/\\right 的尺寸选择不再存在",
  },
  {
    id: "left-right-bracket",
    latex: "\\left[ x \\right]",
    typst: "[x]",
    reversible: false,
    loss: "同括号：显式尺寸选择丢失",
  },
  {
    id: "left-right-bar",
    latex: "\\left| x \\right|",
    typst: "|x|",
    reversible: false,
    loss: "同括号：显式尺寸选择丢失",
  },
  {
    id: "left-right-brace",
    latex: "\\left\\{ x \\right\\}",
    typst: "{x}",
    reversible: false,
    loss: "同括号：显式尺寸选择丢失",
  },
  {
    id: "script-single",
    latex: "x^2 / x_i",
    typst: "x^2 / x_i",
    reversible: true,
    loss: null,
  },
  {
    id: "script-group",
    latex: "x^{a+b}",
    typst: "x^(a + b)",
    reversible: true,
    loss: null,
  },
];

/** 支持的环境名（其余一律拒绝）。 */
export const supportedEnvironments: ReadonlySet<string> = new Set([
  "pmatrix",
  "bmatrix",
  "cases",
]);

/** 支持的自适应定界符（\\left X ... \\right Y）。 */
export const supportedDelimiters: ReadonlyMap<string, string> = new Map<string, string>([
  ["(", "("],
  [")", ")"],
  ["[", "["],
  ["]", "]"],
  ["|", "|"],
  ["\\{", "{"],
  ["\\}", "}"],
]);

/** 供 UI/文档展示：按 id 取说明。 */
export const describeSubset = (id: string): SubsetEntry | null =>
  structuralSubset.find((entry) => entry.id === id) ?? null;
