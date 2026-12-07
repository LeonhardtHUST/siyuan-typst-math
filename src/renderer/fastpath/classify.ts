/**
 * OPT-FP-01 · 静态预筛（契约 A / F-3 的第一段）。
 *
 * `classifySource` 只看源文**字面**，不调用后端、不做 Typst 解析、不做语法改写
 * （F-4）。它把源文分成三类：
 *
 * - `plain`：没有命中任何保守规则 → 允许交给轻量后端尝试（仍由后端 try/catch 裁决）；
 * - `uncertain`：可能成立也可能不成立（版本偏斜、文档级能力、无法确认语义的代码插值）
 *   → 按「不确定就升级」直接交给完整编译器，绝不抢先呈现成功；
 * - `unsupported`：确定性需要完整编译器（循环、规则、导入、文档状态读取）→ 不调用轻量后端。
 *
 * 判定依据（全部为本轮实测或 Typlet 自述，证据见 reports/FASTPATH-SEMANTICS.md）：
 * Typlet 0.2.0 对 `#for`/`#while`/`#context`/`counter`/`state`/`read`/`include`/
 * `image`/`import`/`query`/`regex`/`cbor`/`plugin`/`sys`/`here` 一律抛
 * `TypletError(kind:"unsupported")`；`#set`/`#show` 抛 `eval`（「only allowed
 * directly in code and content blocks」）；`#let`/`#show` 在公式内无法表达文档级语义。
 * 而 `scr(`/`cal(`/`frak(` 在 Typlet（自述 reproduces Typst 0.15.1）里**渲染成功**，
 * 生产完整编译器（Typst 核心 0.13.1）实测**编译失败** → 版本偏斜，必须 uncertain。
 *
 * 本模块无 DOM 依赖、无 I/O、无全局状态。
 */

export type MathFastPathSourceKind = "plain" | "uncertain" | "unsupported";

export type MathFastPathClassification = {
  readonly kind: MathFastPathSourceKind;
  readonly reason?: string;
  readonly constructs: string[];
};

type ConstructRule = {
  /** 命中后写进 `constructs` 的标签（用源文里可辨认的字面，便于日志与测试）。 */
  readonly id: string;
  readonly kind: "unsupported" | "uncertain";
  readonly reason: string;
  readonly pattern: RegExp;
};

const unsupported = (id: string, pattern: RegExp, reason: string): ConstructRule => ({
  id,
  kind: "unsupported",
  reason,
  pattern,
});

const uncertain = (id: string, pattern: RegExp, reason: string): ConstructRule => ({
  id,
  kind: "uncertain",
  reason,
  pattern,
});

/**
 * 确定性需要完整编译器的构造。
 *
 * 关键词类一律要求 `#` 前缀：Typst 数学模式里裸 `for`/`while` 只是多字母文本，
 * 不是代码；而 `counter(`/`state(` 这类名字**同时**匹配裸调用形式，因为它们在数学
 * 模式下的裸形式本来就是文本，误判的代价只是多一次完整编译器回退（fail-safe 方向）。
 */
const unsupportedRules: readonly ConstructRule[] = [
  unsupported("#for", /#for\b/, "循环需要完整编译器：Typlet 明确拒绝（`Typlet does not support loops`）"),
  unsupported("#while", /#while\b/, "循环需要完整编译器：Typlet 明确拒绝（`Typlet does not support loops`）"),
  unsupported("#show", /#show\b/, "show 规则改写内容流，纯公式渲染器无法表达"),
  unsupported("#set", /#set\b/, "set 规则改变样式链，需要文档级样式上下文"),
  unsupported(
    "#let",
    /#let\b/,
    "let 定义改变后续语义，属于文档/代码能力（契约 F-3 明确列为本段预筛 unsupported）",
  ),
  unsupported(
    "#context",
    /#context\b|\bcontext\s*\(/,
    "context 表达式的求值依赖宿主文档状态，Typlet 明确拒绝（`does not support context expressions`）",
  ),
  unsupported("#import", /#import\b/, "import 需要模块解析，Typlet 明确拒绝（`does not support imports and includes`）"),
  unsupported("#include", /#include\b/, "include 需要文件系统，Typlet 明确拒绝（`does not support imports and includes`）"),
  unsupported("counter(", /\bcounter\s*\(/, "计数器依赖文档状态，Typlet 明确拒绝（`does not support counter`）"),
  unsupported("state(", /\bstate\s*\(/, "状态读取依赖文档状态，Typlet 明确拒绝（`does not support state`）"),
  unsupported("read(", /\bread\s*\(/, "文件读取需要 IO，Typlet 明确拒绝（`does not support the read function`）"),
  unsupported("include(", /\binclude\s*\(/, "include 需要文件系统，Typlet 明确拒绝（`does not support imports and includes`）"),
  unsupported("image(", /\bimage\s*\(/, "图片是外部资源，Typlet 明确拒绝（`does not support the image function`）"),
  unsupported("query(", /\bquery\s*\(/, "query 依赖文档查询能力，Typlet 明确拒绝（`does not support the query function`）"),
  unsupported("regex(", /\bregex\s*\(/, "regex 是宿主正则能力，Typlet 明确拒绝（`does not support regex`）"),
  unsupported("cbor(", /\bcbor\s*\(/, "cbor 是序列化能力，Typlet 明确拒绝（`does not support the cbor function`）"),
  unsupported("plugin(", /\bplugin\s*\(/, "plugin 是包能力，Typlet 明确拒绝（`does not support the plugin function`）"),
  unsupported("sys.", /\bsys\s*\./, "sys 是宿主/系统信息，Typlet 明确拒绝（`does not support sys`）"),
  unsupported("here()", /\bhere\s*\(/, "here() 依赖文档位置，Typlet 明确拒绝（`does not support the here function`）"),
];

/**
 * 版本偏斜与无法确认语义的构造：一律 uncertain，交给完整编译器裁决。
 *
 * 生产完整编译器的 Typst 核心是 **0.13.1**，而 Typlet 0.2.0 自称 reproduces
 * **Typst 0.15.1**。逐符号门禁实测（`docs/engineering/OPT/bench/TYPST-0131-SYNTAX-GATE.md`）：
 *   - `scr(L)` → **0.13.1 编译错误**，而 Typlet 渲染成功 → 最危险方向，必须 uncertain；
 *   - `cal(L)` / `frak(g)` / `bb(R)` / `sect` / `angle.l` / `dot` / `arrow(v)` /
 *     `mat` / `cases` / `#let` / `#for` → 0.13.1 **接受**（12 例 11 ok）。
 *
 * 注意不要过度外推：把 `cal(`/`frak(` 也写成"0.13.1 编译失败"是**错的**（审查 F-02 纠正）。
 * 它们仍保留 `uncertain` 的真实理由是**语义对齐风险**：轻量后端自绘/自转换的字形与排版
 * 未逐符号与 0.13.1 对齐（保真度 A/B 已测到 15%–36% 尺寸差），而不是"编译器会拒绝"。
 */
const versionSkewRules: readonly ConstructRule[] = [
  uncertain("scr(", /\bscr\s*\(/, "版本偏斜：Typlet（自述 0.15.1）接受 scr(，生产核心 0.13.1 编译失败（逐符号门禁实测）"),
  uncertain("cal(", /\bcal\s*\(/, "语义对齐风险：0.13.1 接受 cal(，但轻量后端的字形/排版未与 0.13.1 逐符号对齐"),
  uncertain("frak(", /\bfrak\s*\(/, "语义对齐风险：0.13.1 接受 frak(，但轻量后端的字形/排版未与 0.13.1 逐符号对齐"),
  uncertain("sect(", /\bsect\s*\(/, "语义对齐风险：0.13.1 接受 sect，但轻量后端的字形/排版未与 0.13.1 逐符号对齐"),
];

/** 文档级引用/标签能力：不在纯公式渲染语义内。 */
const documentRules: readonly ConstructRule[] = [
  uncertain("ref(", /\bref\s*\(/, "ref( 依赖文档标签解析"),
  uncertain("cite(", /\bcite\s*\(/, "cite( 依赖参考文献状态"),
  uncertain("label(", /\blabel\s*\(/, "label( 写入文档标签空间"),
  uncertain("outline(", /\boutline\s*\(/, "outline( 依赖整篇文档结构"),
  uncertain("bibliography(", /\bbibliography\s*\(/, "bibliography( 依赖文件系统与文档清单"),
  uncertain("footnote(", /\bfootnote\s*\(/, "footnote( 需要文档级排版上下文"),
];

/**
 * `#` 代码插值里可以放行的数学函数名（结构型、跨 0.13.1 / 0.15.1 语义稳定）。
 *
 * 这里刻意**不**放行 `sym`：符号库在 0.13.1→0.15.1 之间有增删，无法逐符号确认；
 * `#sym.arrow.r` 会因此归入 uncertain 并落到完整编译器。这是「不确定就升级」的
 * 直接后果，代价是覆盖率而不是正确性。
 */
const safeCodeIdentifiers = new Set([
  "text",
  "strong",
  "emph",
  "u",
  "upright",
  "italic",
  "bold",
  "serif",
  "sans",
  "mono",
  "display",
  "inline",
  "script",
  "op",
  "limits",
  "scripts",
  "attach",
  "frac",
  "sqrt",
  "root",
  "binom",
  "mat",
  "cases",
  "vec",
  "norm",
  "abs",
  "floor",
  "ceil",
  "round",
  "lr",
  "mid",
  "overline",
  "underline",
  "strike",
  "highlight",
  "color",
  "overbrace",
  "underbrace",
  "cancel",
]);

const codeIdentifierPattern = /#[A-Za-z_][A-Za-z0-9_-]*/g;
const codeBlockPattern = /#\(|#\[|#\{/g;

type InertScan = { readonly text: string };

/**
 * 把注释、字符串、raw 文本替换成空格（保留换行），让后续正则在「只剩可执行文本」的
 * 视图上工作。这样 `text("#for")`、`// #for`、`` `#for` `` 这类不会误判。
 *
 * 这是**跳过**而不是解析：不解码转义、不重建 AST。跳过失败（未闭合字符串/raw）时把
 * 剩余部分原样保留，让规则仍然能看到它（fail-safe：宁可升级）。
 */
function stripInert(source: string, options: { readonly keepStrings?: boolean } = {}): InertScan {
  const keepStrings = options.keepStrings === true;
  const out: string[] = [];
  const length = source.length;
  let index = 0;
  while (index < length) {
    const char = source[index];
    if (char === "/" && source[index + 1] === "/") {
      // 行注释：跳到行尾（保留换行，避免把两行拼接）
      let cursor = index + 2;
      while (cursor < length && source[cursor] !== "\n") cursor += 1;
      out.push(" ", cursor < length ? "\n" : " ");
      index = cursor < length ? cursor + 1 : length;
      continue;
    }
    if (char === "/" && source[index + 1] === "*") {
      // 块注释：跳到闭合；未闭合则吞到结尾
      const end = source.indexOf("*/", index + 2);
      out.push(" ");
      index = end < 0 ? length : end + 2;
      continue;
    }
    if (char === "\"") {
      // 字符串：Typst 用反斜杠转义
      let cursor = index + 1;
      let closed = false;
      while (cursor < length) {
        if (source[cursor] === "\\") {
          cursor += 2;
          continue;
        }
        if (source[cursor] === "\"") {
          cursor += 1;
          closed = true;
          break;
        }
        cursor += 1;
      }
      if (keepStrings) {
        out.push(source.slice(index, closed ? cursor : length));
      } else {
        out.push(" ");
      }
      index = closed ? cursor : length;
      continue;
    }
    if (char === "`") {
      // raw 文本：n 个反引号开始，必须用同样 n 个反引号结束
      let fence = 0;
      while (source[index + fence] === "`") fence += 1;
      const closing = "`".repeat(fence);
      const end = source.indexOf(closing, index + fence);
      if (keepStrings) {
        out.push(source.slice(index, end < 0 ? length : end + fence));
      } else {
        out.push(" ");
      }
      index = end < 0 ? length : end + fence;
      continue;
    }
    out.push(char);
    index += 1;
  }
  return { text: out.join("") };
}

function describeRuleMatch(rule: ConstructRule, text: string): boolean {
  // 每条规则都是无 /g 的正则，重复 test 无 lastIndex 状态。
  return rule.pattern.test(text);
}

/**
 * 静态预筛。命中顺序不影响结果类别：unsupported > uncertain > plain。
 *
 * 返回值里的 `constructs` 是命中的标签（去重、按检测顺序），用于日志/遥测；
 * `reason` 取**第一处**命中的理由，便于定位；plain 不带 reason。
 */
/** CJK 及全角标点：命中即交完整编译器（见 classifySource 内的产品决定）。 */
const cjkPattern = /[\u2E80-\u2EFF\u3040-\u30FF\u3400-\u4DBF\u4E00-\u9FFF\uF900-\uFAFF\uFF00-\uFFEF\uAC00-\uD7AF]/;

const cjkFallbackReason =
  "含 CJK 文本：轻量后端只能用系统字体近似（一字一 em），与内嵌 Noto CJK 的精确字形不一致";

export function classifySource(source: string): MathFastPathClassification {
  if (typeof source !== "string") {
    return { kind: "uncertain", reason: "源文不是字符串，无法静态判定", constructs: [] };
  }
  if (source.length === 0) {
    return { kind: "plain", constructs: [] };
  }

  const { text } = stripInert(source);
  const constructs: string[] = [];
  const seen = new Set<string>();
  let unsupportedReason: string | null = null;
  let uncertainReason: string | null = null;

  const record = (rule: ConstructRule): void => {
    if (!seen.has(rule.id)) {
      seen.add(rule.id);
      constructs.push(rule.id);
    }
    if (rule.kind === "unsupported") {
      if (unsupportedReason === null) unsupportedReason = rule.reason;
      return;
    }
    if (uncertainReason === null) uncertainReason = rule.reason;
  };

  for (const rule of unsupportedRules) {
    if (describeRuleMatch(rule, text)) record(rule);
  }

  // 产品决定（D1 + CJK 策略）：含中文的公式一律交完整编译器。
  // 理由：轻量后端只能用系统字体、按"一字一 em"近似 CJK（Typlet 自述会发 approximation 警告），
  // 而当前 SVG 路径内嵌 Noto Serif CJK 的精确字形——这是本插件的卖点，不能静默降级。
  // 注意：判定必须用**原始源文**，因为 `stripInert` 会把字符串内容整体遮蔽，而中文几乎总在字符串里。
  if (cjkPattern.test(stripInert(source, { keepStrings: true }).text)) {
    seen.add("cjk");
    constructs.push("cjk");
    if (uncertainReason === null) uncertainReason = cjkFallbackReason;
  }
  for (const rule of versionSkewRules) {
    if (describeRuleMatch(rule, text)) record(rule);
  }
  for (const rule of documentRules) {
    if (describeRuleMatch(rule, text)) record(rule);
  }

  // `#` 代码插值：内容/Cod 块一律 uncertain；函数名不在稳定白名单里也 uncertain。
  for (const match of text.matchAll(codeBlockPattern)) {
    const label = match[0] ?? "#(";
    if (!seen.has(label)) {
      seen.add(label);
      constructs.push(label);
    }
    if (uncertainReason === null) {
      uncertainReason = "代码/内容块插值可能包含任意 Typst 代码，静态预筛无法确认";
    }
  }
  for (const match of text.matchAll(codeIdentifierPattern)) {
    const raw = match[0] ?? "";
    const identifier = raw.slice(1);
    // 已经被关键词规则收录的（#for/#let/...）不再重复计入 uncertain。
    if (seen.has(raw)) continue;
    if (safeCodeIdentifiers.has(identifier)) continue;
    if (!seen.has(raw)) {
      seen.add(raw);
      constructs.push(raw);
    }
    if (uncertainReason === null) {
      uncertainReason = `无法确认 #${identifier} 在 Typst 0.13.1 与 Typlet 目标版本下语义一致`;
    }
  }

  const kind: MathFastPathSourceKind =
    unsupportedReason !== null ? "unsupported" : uncertainReason !== null ? "uncertain" : "plain";
  if (kind === "plain") return { kind, constructs };
  return { kind, reason: (unsupportedReason ?? uncertainReason) as string, constructs };
}
