/**
 * E2-04 符号搜索与补全的数据层（纯逻辑，不碰 DOM）。
 *
 * 三条验收要求的落点：
 *   - 「alpha/nabla、mat/cases/sum/integral 等检索正确」→ `searchSymbols` 的多字段匹配与排序；
 *   - 「别名不误改原文」→ `applySymbolCompletion` 只替换**当前 token 的区间**，不重写整段源码；
 *   - 「键盘选择与输入法不冲突」→ `shouldAcceptKey`：输入法组合期间不接受 Enter/Tab/方向键。
 *
 * 另留「后续知识库补全有数据接口」：`SymbolSource` 是只读数据源接口，后续可换成知识库实现。
 */

import { tokenizeMathSource } from "../../editor/math-language.ts";

export type MathDialectName = "katex" | "typst";

export type SymbolEntry = {
  /** 稳定 id，用于排序稳定性与去重。 */
  readonly id: string;
  /** 插入到 Typst 的文本。 */
  readonly typst: string;
  /** 插入到 LaTeX 的文本。 */
  readonly latex: string;
  /** 可搜索的别名（含 LaTeX 命令名、中文名）。 */
  readonly aliases: readonly string[];
  /** 函数签名提示（可选）。 */
  readonly signature?: string;
  readonly dialects?: readonly MathDialectName[];
};

/** 数据源接口：当前是内置表，后续可换成知识库。 */
export type SymbolSource = {
  readonly entries: readonly SymbolEntry[];
};

const greekLower = ["alpha", "beta", "gamma", "delta", "theta", "lambda", "mu", "pi", "sigma", "phi", "omega", "psi", "nabla"];
const greekUpper = ["Gamma", "Delta", "Theta", "Lambda", "Pi", "Sigma", "Phi", "Omega"];

const symbol = (name: string, extraAliases: readonly string[] = []): SymbolEntry => ({
  id: `symbol:${name}`,
  typst: name,
  latex: `\\${name}`,
  aliases: [name, ...extraAliases],
});

const cjkAliases: Readonly<Record<string, readonly string[]>> = {
  alpha: ["阿尔法"],
  beta: ["贝塔"],
  gamma: ["伽马"],
  delta: ["德尔塔"],
  theta: ["西塔"],
  lambda: ["兰姆达"],
  mu: ["缪"],
  pi: ["派"],
  sigma: ["西格玛"],
  phi: ["斐"],
  omega: ["欧米伽"],
  nabla: ["纳布拉", "梯度"],
};

const builtinSymbols: readonly SymbolEntry[] = [
  ...greekLower.map((name) => symbol(name, cjkAliases[name] ?? [])),
  ...greekUpper.map((name) => symbol(name, cjkAliases[name] ?? [])),
  {
    id: "function:frac",
    typst: "frac(",
    latex: "\\frac{",
    aliases: ["frac", "fraction", "分数"],
    signature: "frac(numerator, denominator)",
  },
  {
    id: "function:sqrt",
    typst: "sqrt(",
    latex: "\\sqrt{",
    aliases: ["sqrt", "root", "平方根", "根号"],
    signature: "sqrt(x)",
  },
  {
    id: "function:root",
    typst: "root(",
    latex: "\\sqrt[",
    aliases: ["root", "nth-root", "n次根"],
    signature: "root(degree, x)",
  },
  {
    id: "function:mat",
    typst: "mat(",
    latex: "\\begin{pmatrix}",
    aliases: ["mat", "matrix", "pmatrix", "矩阵"],
    signature: "mat(a, b; c, d)",
  },
  {
    id: "function:cases",
    typst: "cases(",
    latex: "\\begin{cases}",
    aliases: ["cases", "case", "分段", "分段函数"],
    signature: "cases(a & cond, b & cond)",
  },
  {
    id: "function:sum",
    typst: "sum_",
    latex: "\\sum",
    aliases: ["sum", "求和", "总和"],
    signature: "sum_(i=1)^n",
  },
  {
    id: "function:integral",
    typst: "integral_",
    latex: "\\int",
    aliases: ["integral", "int", "积分"],
    signature: "integral_0^1",
  },
  {
    id: "function:text",
    typst: '"',
    latex: "\\text{",
    aliases: ["text", "文本", "文字"],
    signature: 'text("...")',
  },
];

export const builtinSymbolSource: SymbolSource = { entries: builtinSymbols };

export type SymbolMatch = {
  readonly entry: SymbolEntry;
  /** 0=别名精确、1=别名前缀、2=包含、3=仅关键词/签名命中。 */
  readonly rank: number;
  readonly matchedOn: string;
};

const normalize = (value: string): string => value.trim().toLowerCase().replace(/^\\+/, "");

/**
 * 检索符号。空查询返回空结果（避免一打开就刷屏）；结果按 rank → id 稳定排序。
 */
export const searchSymbols = (
  query: string,
  options: { readonly source?: SymbolSource; readonly limit?: number; readonly dialect?: MathDialectName } = {},
): readonly SymbolMatch[] => {
  const source = options.source ?? builtinSymbolSource;
  const limit = options.limit ?? 40;
  const needle = normalize(query);
  const spelling = query.trim().replace(/^\\+/, "");
  if (needle.length === 0 || !Number.isSafeInteger(limit) || limit <= 0) return [];

  const matches: SymbolMatch[] = [];
  for (const entry of source.entries) {
    if (options.dialect && entry.dialects && !entry.dialects.includes(options.dialect)) continue;
    let best: SymbolMatch | null = null;
    for (const alias of entry.aliases) {
      const candidate = normalize(alias);
      if (candidate === needle) {
        best = { entry, rank: 0, matchedOn: alias };
        break;
      }
      if ((best === null || best.rank > 1) && candidate.startsWith(needle)) {
        best = { entry, rank: 1, matchedOn: alias };
        continue;
      }
      if (best === null && candidate.includes(needle)) {
        best = { entry, rank: 2, matchedOn: alias };
      }
    }
    if (best === null) {
      // 命令本身也可被检索（用户可能直接打 `\nabla`）
      for (const text of [entry.typst, entry.latex]) {
        if (normalize(text).includes(needle)) {
          best = { entry, rank: 2, matchedOn: text };
          break;
        }
      }
    }
    if (best === null && entry.signature !== undefined && normalize(entry.signature).includes(needle)) {
      best = { entry, rank: 3, matchedOn: entry.signature };
    }
    if (best !== null) matches.push(best);
  }

  const matchesSpelling = ({entry}: SymbolMatch) => entry.aliases.some(alias =>
    alias.trim().replace(/^\\+/, "").startsWith(spelling));
  matches.sort((left, right) => (left.rank - right.rank) ||
    Number(matchesSpelling(right)) - Number(matchesSpelling(left)) ||
    (left.entry.id < right.entry.id ? -1 : left.entry.id > right.entry.id ? 1 : 0));
  const seen = new Set<string>();
  return matches.filter(({entry}) => {
    if (seen.has(entry.id)) return false;
    seen.add(entry.id);
    return true;
  }).slice(0, limit);
};

export type CompletionRange = {
  /** 被替换区间的起点（含）。 */
  readonly from: number;
  /** 被替换区间的终点（不含）。 */
  readonly to: number;
};

/**
 * 应用补全：**只替换给定区间**，其余源码原样保留（这就是「别名不误改原文」的落点）。
 * 区间非法时返回 null，由调用方保持原文不动。
 */
export const applySymbolCompletion = (
  source: string,
  range: CompletionRange,
  entry: SymbolEntry,
  dialect: MathDialectName,
): string | null => {
  if (typeof source !== "string" || (entry.dialects && !entry.dialects.includes(dialect))) return null;
  if (!Number.isSafeInteger(range.from) || !Number.isSafeInteger(range.to)) return null;
  if (range.from < 0 || range.to < range.from || range.to > source.length) return null;
  const replacement = dialect === "typst" ? entry.typst : entry.latex;
  return `${source.slice(0, range.from)}${replacement}${source.slice(range.to)}`;
};

export type KeyLike = {
  readonly key: string;
  readonly isComposing?: boolean;
  readonly keyCode?: number;
};

/**
 * 键盘约定（E2-03/E2-04 的「键盘选择与输入法不冲突」）：
 * 输入法组合期间（isComposing 或 keyCode 229）一律不接受导航/确认键。
 */
export const shouldAcceptKey = (event: KeyLike): boolean => {
  if (event.isComposing === true || event.keyCode === 229) return false;
  return ["ArrowDown", "ArrowUp", "Enter", "Tab"].includes(event.key);
};

/** 列表内移动选中项（环绕），用于上下键选择。 */
export const moveSelection = (index: number, delta: number, total: number): number => {
  if (total <= 0) return -1;
  const next = (index + delta) % total;
  return next < 0 ? next + total : next;
};

/** 光标前的补全 token（`alpha`、`\\nab` 之类）；没有则返回 null。 */
export const findCompletionToken = (
  source: string,
  caret: number,
  dialect: MathDialectName = "typst",
): { readonly query: string; readonly from: number; readonly to: number } | null => {
  if (typeof source !== "string" || source.length > 16_384) return null;
  if (!Number.isSafeInteger(caret) || caret < 0 || caret > source.length) return null;
  const before = source.slice(0, caret);
  // Bound both sides: never replace a suffix of a long identifier or a prefix
  // in the middle of one. Match UTF-16 offsets, but classify Unicode letters.
  const matched = /\\?([\p{L}][\p{L}\p{M}]{0,31})$/u.exec(before);
  if (matched === null || matched.index + matched[0].length !== caret) return null;
  const from = matched.index;
  if (/[\p{L}\p{M}\p{N}_\\](?![\s\S])/u.test(before.slice(0, from)) ||
      /^[\p{L}\p{M}\p{N}_\uDC00-\uDFFF]/u.test(source.slice(caret))) return null;
  // Preview and highlighting also treat explicit wrappers as Typst, even in
  // a KaTeX document. A comment or string must never offer a replacement.
  const wrapper = /^\\t(?:raw)?\{/.exec(source);
  if (wrapper !== null && from < wrapper[0].length) return null;
  const effective = wrapper === null ? dialect : "typst";
  if (tokenizeMathSource(source, effective).some(token =>
    (token.kind === "string" || token.kind === "comment") && token.from < caret && token.to > from)) return null;
  return { query: matched[1], from, to: caret };
};
