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
  // 与 Typst 的数学文本排版保持一致：单个字素和仅含数字、句点的文本忽略两侧空格。
  // 多行文本也忽略两侧空格，但仍需字体回退，用 attach 保留其作为单个数学元素的间距。
  const native = 'it.text.clusters().len() <= 1 or it.text.contains(std.regex("^[0-9.]+$"))';
  const multiline = String.raw`it.text.contains(std.regex("[\u{a}-\u{d}\u{85}\u{2028}\u{2029}]"))`;
  // 让 show 规则仍占一行，保持编译诊断中的源码行号。
  const styled = `let styled = std.text(font: (${list}), it); if ${multiline} { std.math.attach(styled) } else { styled }`;
  return `#set text(font: (${list}))\n#show math.text: it => if ${native} { it } else { ${styled} }`;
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
  /** 完整 Typst 程序：用户内容在 userOffset 处原样嵌入，其余字节全部来自模板。 */
  readonly source: string;
  /**
   * content 在 source 中的 UTF-16 起始下标。
   * 由拼接位置（前缀长度）直接得出，与内容是否也在模板里出现无关。
   */
  readonly userOffset: number;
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

export const prepareMathSource = (options: MathSourceOptions): PreparedMathSource => {
  const { prefix, suffix } = variantParts(options);
  return {
    source: `${prefix}${options.content}${suffix}`,
    userOffset: prefix.length,
  };
};

/**
 * 用户内容起始下标只由模板变体（前缀长度）决定，与内容本身无关。
 * 渲染路径把 prepareMathSource(...).source 直接交给 Worker，需要偏移时用这里取一次，
 * 两处都来自同一套 prefix/suffix 常量，不会与 source 漂移。
 */
export const mathSourceContentOffset = (variant: MathSourceVariant): number =>
  variantParts(variant).prefix.length;
