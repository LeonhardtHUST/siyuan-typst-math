// 显式字体栈 + math.text 规则：公式内中文渲染的两个必要条件。
// 1) 字体集由 Worker 按编译期锁定的资源清单装入（含全量 NotoSerifCJKsc，
//    typst-dev-assets 的子集缺"酉"等非高频字）；主线程不再 fetch 字体。
// 2) 数学模式内的引号文本（如 "Def. 4.3.1 (酉空间与酉变换)"）是单个 run：
//    以拉丁字符开头时整串会选中拉丁字体、不做逐字回退，中文渲染为豆腐块。
//    `#show math.text` 把字体栈下推到该元素，中文才会落到 Noto。
//    纯 CJK 开头的 run 走默认回退本就能正确选中 Noto，因此这两条互补。
// 块级与行内两个渲染函数共用，须定义在公共作用域。
export const defaultFontFamilies: readonly string[] = ["Libertinus Serif", "Noto Serif CJK SC"];

/**
 * 按给定字体栈生成两条规则。E3-05：字体栈可由设置/文档覆盖，
 * 顺序即回退顺序；空栈回落到默认值（绝不生成 `font: ()` 这种非法 Typst）。
 */
export const buildCjkTextRule = (families: readonly string[]): string => {
  const usable = families.filter((family) => typeof family === "string" && family.trim().length > 0).map((f) => f.trim());
  const stack = usable.length > 0 ? usable : defaultFontFamilies;
  const list = stack.map((family) => `"${family.replace(/"/g, '\\"')}"`).join(", ");
  // 裸字母和数学符号走 symbol，显式引号文本走 math.text，即使只有一个字符
  // 也要保留外侧空格。裸数字和多码点字素同样走 math.text，保留数学排版。
  const native = String.raw`it.text.contains(std.regex("^[\\p{N}]+([.][\\p{N}]+)?$")) or (it.text.codepoints().len() > 1 and it.text.clusters().len() == 1)`;
  return `#set text(font: (${list}))\n#show math.text: it => if ${native} { it } else { std.text(font: (${list}), it) }`;
};

export const cjkTextRule = buildCjkTextRule(defaultFontFamilies);

type MathSourceDisplay = "block" | "inline";

type MathSourceOptions = {
  content: string;
  raw: boolean;
  display: MathSourceDisplay;
  /** E3-01 用户预设的 preamble（可选）：注入到模板前缀里，宏在数学块中可用。 */
  readonly preamble?: string;
  /** Optional named Typst function. Must be defined by the preset preamble. */
  readonly processor?: string;
  /** E3-05 字体栈（可选）：缺省用 defaultFontFamilies。 */
  readonly fonts?: readonly string[];
};

type MathSourceVariant = Omit<MathSourceOptions, "content">;

export type PreparedMathSource = {
  /** 完整 Typst 程序：userOffset 是公式编译副本的起点。 */
  readonly source: string;
  /**
   * content 在 source 中的 UTF-16 起始下标。
   * 由拼接位置（前缀长度）直接得出，与内容是否也在模板里出现无关。
   */
  readonly userOffset: number;
  readonly insertions?: readonly MathSourceInsertion[];
};

// 模板拆成前缀/后缀两段：source = prefix + content + suffix。
// 这样 userOffset 就是 prefix.length，诊断映射不需要对 content 做任何搜索；
// 逐字节结果与拆分前的单个模板字面量完全一致（fixtures/prepared-source-baseline.json）。
const pagePreamble = `
#set page(height: auto, width: auto, margin: 0pt)
#set text(size: 13pt)
`;

/**
 * `pagePreamble` 占用的行数（含末尾换行引入的空行）。
 *
 * 保留供模板形状测试使用。诊断从实际插入边界计算行号，避免把行数当作零基偏移。
 */
// 注意：pagePreamble 以换行结尾，`split("\n")` 的最后一个空元素代表"下一段起始的新行"，
// 因此它占用的行数就是 split 的长度（不是 length-1）。差一行会让"预设层第 N 行"整体错位（真机踩到）。
export const pagePreambleLineCount = pagePreamble.split("\n").length;
/** Exact UTF-16 boundary where the preset is inserted, for compile diagnostics. */
export const mathSourcePresetOffset = pagePreamble.length;

const blockPrefix = `${pagePreamble}${cjkTextRule}

$ `;
const blockSuffix = ` $
`;

const inlinePrefix = `${pagePreamble}${cjkTextRule}

#let s = state("t", (:))

#let pin(t) = context {
let width = measure(line(length: here().position().y)).width
s.update(it => it.insert(t, width) + it)
}

#show math.equation: it => {
box(it, inset: (top: 0.5em, bottom: 0.5em))
}

$pin("l1")`;
const inlineSuffix = `$

#context [
#metadata(s.final().at("l1")) <label>
]
        `;

const rawPrefix = `${pagePreamble}
`;
const rawSuffix = "\n";

/**
 * 用户预设（E3-01）的注入文本：放在 `pagePreamble` 之后、`cjkTextRule` 之前，
 * 这样 `#let` 宏在数学块里可用，且不影响原有排版规则。
 * 没有预设时返回空串，前缀与历史版本逐字节一致。
 */
const presetPreamblePart = (preamble: string | undefined): string =>
  typeof preamble === "string" && preamble.trim().length > 0 ? `${preamble}\n` : "";

const withPresetPreamble = (prefix: string, preamble: string | undefined): string => {
  const part = presetPreamblePart(preamble);
  if (part.length === 0) return prefix;
  // prefix 一律以 pagePreamble 开头，插在它后面
  if (!prefix.startsWith(pagePreamble)) return `${part}${prefix}`;
  return `${pagePreamble}${part}${prefix.slice(pagePreamble.length)}`;
};

const withFonts = (prefix: string, fonts: readonly string[] | undefined): string => {
  if (fonts === undefined) return prefix; // 未指定：沿用默认常量，前缀逐字节不变
  const rule = buildCjkTextRule(fonts);
  if (rule === cjkTextRule) return prefix;
  return prefix.includes(cjkTextRule) ? prefix.replace(cjkTextRule, rule) : prefix;
};

/** Public-facing settings must never inject JavaScript, expressions or paths. */
export const isFormulaProcessorName = (name: unknown): name is string =>
  typeof name === "string" && name.length <= 64 && name !== "s" && name !== "pin" && name !== "_processor-equation" &&
  /^[A-Za-z_][A-Za-z0-9_]*(?:-[A-Za-z0-9_]+)*$/.test(name);

const variantParts = ({ raw, display, preamble, fonts, processor }: MathSourceVariant): { prefix: string; suffix: string } => {
  if (processor !== undefined && !isFormulaProcessorName(processor)) {
    throw new TypeError("Invalid Typst formula processor name");
  }
  const {prefix,suffix,mathStart} = raw ? {prefix:rawPrefix,suffix:rawSuffix,mathStart:""} :
    display === "inline" ? {prefix:inlinePrefix,suffix:inlineSuffix,mathStart:'$pin("l1")'} :
      {prefix:blockPrefix,suffix:blockSuffix,mathStart:"$ "};
  const prepared=withFonts(withPresetPreamble(prefix,preamble),fonts);
  if (processor === undefined) return {prefix:prepared,suffix};
  // Scope the transformation to Typst math equations, not arbitrary raw markup
  // or workspace text. Insert after the inline measurement rule is defined.
  const split=prepared.length-mathStart.length;
  return {prefix:`${prepared.slice(0,split)}#show math.equation: _processor-equation => ${processor}(_processor-equation)\n${mathStart}`,suffix};
};

// Typst 把 1 和 "1" 都编译成同一个 math.text。只有这类无法在 show
// 规则里区分的字面量才需要在编译副本中标成文本。跳过代码和原文，
// 不改变函数接收到的字符串参数，也不处理不完整的字符串。
export type MathSourceInsertion = { line: number; column: number; length: number };
function spaceQuotedAtoms(content: string) {
  const insertions: MathSourceInsertion[] = [];
  const tokens = /\/\/[^\r\n]*|\/\*|"(?:[^"\\]|\\[\s\S])*"|#(?:[\p{L}_][\p{L}\p{N}_.-]*)?\(|[()"#`$]|\\\S/gu;
  let result = "", start = 0, line = 1, column = 1;
  const append = (text: string) => {
    result += text;
    const lines = text.split(/\r\n|\r|\n/);
    line += lines.length - 1;
    column = (lines.length === 1 ? column : 1) + Array.from(lines[lines.length - 1]).length;
  };
  const insert = (text: string) => {
    insertions.push({ line, column, length: text.length });
    append(text);
  };
  let codeDepth = 0;
  for (let match; (match = tokens.exec(content));) {
    const [token] = match;
    if (token === "/*") {
      let depth = 1;
      const markers = /\/\*|\*\//g;
      markers.lastIndex = tokens.lastIndex;
      while (depth && markers.exec(content)) depth += content[markers.lastIndex - 1] === "*" ? 1 : -1;
      if (depth) break;
      tokens.lastIndex = markers.lastIndex;
      continue;
    }
    if (token === '#' || token === '`' || token === '$' || token === '"') break;
    // 仅跳过能确定边界的 #func(...)，遇到其他代码或原文则停止改写。
    if (token.startsWith("#") || (token === "(" && codeDepth > 0)) {
      codeDepth++;
      continue;
    }
    if (codeDepth) {
      if (token === ")") codeDepth--;
      continue;
    }
    if (!token.startsWith('"')) continue;
    const value = token.slice(1, -1);
    const numeric = /^\p{N}+(?:\.\p{N}+)?$/u.test(value);
    const combined = /^(?:\P{M}\p{M}+|\p{Regional_Indicator}{2}|\p{Extended_Pictographic}(?:\p{M}|\p{Emoji_Modifier}|\u200d\p{Extended_Pictographic})+)$/u.test(value);
    if (!numeric && !combined) continue;
    const before = content[match.index - 1], after = content[tokens.lastIndex];
    if (!/\s/u.test(before ?? "") && !/\s/u.test(after ?? "")) continue;
    let previous = match.index - 1;
    while (previous >= 0 && /\s/u.test(content[previous])) previous--;
    if (after === "[" || after === "." || "(:;,".includes(content[previous])) continue;
    append(content.slice(start, match.index));
    insert("#std.box(");
    append(token);
    insert(")");
    start = tokens.lastIndex;
  }
  return { content: result + content.slice(start), insertions };
}

export const prepareMathSource = (options: MathSourceOptions): PreparedMathSource => {
  const { prefix, suffix } = variantParts(options);
  const { content, insertions } = options.raw || !options.content.includes('"')
    ? { content: options.content, insertions: [] }
    : spaceQuotedAtoms(options.content);
  return {
    source: `${prefix}${content}${suffix}`,
    userOffset: prefix.length,
    ...(insertions.length ? { insertions } : {}),
  };
};

/**
 * 用户内容起始下标只由模板变体（前缀长度）决定，与内容本身无关。
 * 渲染路径把 prepareMathSource(...).source 直接交给 Worker，需要偏移时用这里取一次，
 * 两处都来自同一套 prefix/suffix 常量，不会与 source 漂移。
 */
export const mathSourceContentOffset = (variant: MathSourceVariant): number =>
  variantParts(variant).prefix.length;
