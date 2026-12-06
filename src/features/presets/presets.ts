/**
 * E3-01 的分层预设：内置 → 全局 → 笔记本 → 文档 → 公式，五层按**范围由宽到窄**覆盖。
 *
 * 三条验收要求的落点：
 *   - 「内置/全局/笔记本/文档/公式覆盖和重置测试通过」→ `resolvePresets` 与 `resetScope`；
 *   - 「修改宏后只失效相关结果」→ `presetFingerprint`（只对 preamble+宏取指纹）+ `changedMacros`；
 *   - 「预设错误能定位」→ `locatePreambleLine`（把合并后 preamble 的行号映射回**具体层**）。
 *
 * 安全约束：preamble 是文本，插件只做字符串拼接，不执行任何脚本。
 */

export type PresetScope = "builtin" | "global" | "notebook" | "document" | "formula";

/** 由宽到窄（后者覆盖前者）。 */
export const presetScopeOrder: readonly PresetScope[] = ["builtin", "global", "notebook", "document", "formula"];

export type PresetLayer = {
  readonly scope: PresetScope;
  /** 该层追加到合并 preamble 末尾的内容（空字符串表示不贡献）。 */
  readonly preamble?: string;
  /** 宏定义：名字 → 展开文本（Typst 里等价于 `#let name = ...`）。 */
  readonly macros?: Readonly<Record<string, string>>;
  /** undefined inherits, null disables, a name refers to a Typst function. */
  readonly processor?: string | null;
};

/** 被丢弃的宏及原因：非法宏名或多行值会让注入的 `#let` 变成非法 Typst。 */
export type DroppedMacro = {
  readonly scope: PresetScope;
  readonly name: string;
  readonly reason: "invalid-name" | "multi-line-value" | "empty-value" | "builtin-shadow";
};

// Typst 标识符允许连字符（`base-size`、`my-macro` 都是合法 `#let` 名）；
// 之前的 `/^[A-Za-z_][A-Za-z0-9_]*$/` 会把这类合法名字判成 invalid-name 丢掉（真机踩到）。
// 仍拒绝：数字开头、以连字符开头、连续/结尾连字符、其它标点——它们确实会生成非法 Typst。
/**
 * 会破坏模板的内置名：模板里用到 `#set text(...)`、`#set page(...)`、`state(...)`、`measure(...)` 等。
 * 用户把这些名字定义成宏后，注入的 `#let text = 1pt` 会 shadow 真内置，
 * 编译报 `expected function, found length`——整条前缀失效、每条公式一起失败（真实 wasm 实测）。
 * 只拦这些"模板自己依赖"的名字，不做全量 Typst 内置名单，避免误伤。
 */
const builtinShadowNames = new Set([
  "text", "page", "state", "measure", "here", "line", "box", "place", "context",
  "metadata", "math", "set", "show", "let", "inset", "rect", "rgb", "luma",
  "str", "array", "dict", "type", "none", "auto", "content", "length", "ratio",
]);
const macroNamePattern = /^[A-Za-z_][A-Za-z0-9_]*(?:-[A-Za-z0-9_]+)*$/;

export type ResolvedPreset = {
  readonly processor?: string;
  /** 合并后的完整 preamble（各层按由宽到窄顺序拼接）。 */
  readonly preamble: string;
  /** 合并后的宏（窄层覆盖宽层）。 */
  readonly macros: Readonly<Record<string, string>>;
  /** 被丢弃的宏（非法名字/多行值），调用方应提示用户而不是静默忽略。 */
  readonly droppedMacros: readonly DroppedMacro[];
  /** 每段 preamble 的来源与行范围（1 基，含端点），供错误定位。 */
  readonly segments: readonly {
    readonly scope: PresetScope;
    readonly fromLine: number;
    readonly toLine: number;
  }[];
};

const countLines = (text: string): number => (text.length === 0 ? 0 : text.split(/\r\n|\r|\n/).length);

/** 合并各层；同一 scope 出现多次时以**最后一次**为准（存储层保证唯一，这里做防御）。 */
export const resolvePresets = (layers: readonly PresetLayer[]): ResolvedPreset => {
  const byScope = new Map<PresetScope, PresetLayer>();
  for (const layer of layers) byScope.set(layer.scope, layer);

  const parts: string[] = [];
  const segments: { scope: PresetScope; fromLine: number; toLine: number }[] = [];
  const macros: Record<string, string> = {};
  const droppedMacros: DroppedMacro[] = [];
  let cursor = 1;
  let processor: string | undefined;

  for (const scope of presetScopeOrder) {
    const layer = byScope.get(scope);
    if (layer === undefined) continue;
    if (layer.processor !== undefined) processor = layer.processor ?? undefined;
    if (layer.macros !== undefined) {
      for (const [name, rawValue] of Object.entries(layer.macros)) {
        const value = typeof rawValue === "string" ? rawValue.trim() : "";
        if (builtinShadowNames.has(name)) {
          // 与内置同名：不是"名字写错"，而是会破坏模板本身，必须单独报出来。
          droppedMacros.push({ scope, name, reason: "builtin-shadow" });
          continue;
        }
        if (!macroNamePattern.test(name)) {
          // 非法名字永远不会被 referencedMacros 匹配到 → 用户以为生效、其实永不注入；必须显式丢弃并报告。
          droppedMacros.push({ scope, name, reason: "invalid-name" });
          continue;
        }
        if (value.length === 0) {
          droppedMacros.push({ scope, name, reason: "empty-value" });
          continue;
        }
        if (/[\r\n]/.test(value)) {
          // 多行值会让注入的 `#let name = a\nb` 变成非法 Typst，连带损坏所有引用它的公式。
          droppedMacros.push({ scope, name, reason: "multi-line-value" });
          continue;
        }
        macros[name] = value;
      }
    }
    const text = layer.preamble ?? "";
    if (text.length === 0) continue;
    const lines = countLines(text);
    segments.push({ scope, fromLine: cursor, toLine: cursor + lines - 1 });
    parts.push(text);
    cursor += lines;
  }

  return { preamble: parts.join("\n"), macros, segments, droppedMacros, ...(processor === undefined ? {} : {processor}) };
};

/** 重置某个范围：返回移除该层后的层列表（内置层不可重置）。 */
export const resetScope = (
  layers: readonly PresetLayer[],
  scope: PresetScope,
): readonly PresetLayer[] => {
  if (scope === "builtin") return layers;
  return layers.filter((layer) => layer.scope !== scope);
};

/**
 * 指纹：只包含 preamble 与宏（排序后），**不含** scope 名等无关字段。
 * 用途：宏或 preamble 未变时命中缓存；变了才失效——这就是「只失效相关结果」的判据。
 */
export const presetFingerprint = (resolved: ResolvedPreset): string => {
  const macroText = Object.keys(resolved.macros)
    .sort()
    .map((name) => `${name}=${resolved.macros[name]}`)
    .join("\u0000");
  return `${resolved.preamble}\u0001${macroText}${resolved.processor === undefined ? "" : `\u0002${resolved.processor}`}`;
};

/** 两次预设之间变化了的宏名（新增/删除/修改都算），用于精确失效。 */
export const changedMacros = (
  previous: ResolvedPreset,
  next: ResolvedPreset,
): readonly string[] => {
  const names = new Set([...Object.keys(previous.macros), ...Object.keys(next.macros)]);
  const changed: string[] = [];
  for (const name of names) {
    if (previous.macros[name] !== next.macros[name]) changed.push(name);
  }
  return changed.sort();
};

/**
 * 把合并 preamble 里的行号映射回**具体层**与层内行号（1 基）。
 * 落在最后一层之后的行时归属到最后一层。
 */
export const locatePreambleLine = (
  resolved: ResolvedPreset,
  line: number,
): { readonly scope: PresetScope; readonly localLine: number } | null => {
  if (!Number.isSafeInteger(line) || line < 1) return null;
  for (const segment of resolved.segments) {
    if (line >= segment.fromLine && line <= segment.toLine) {
      return { scope: segment.scope, localLine: line - segment.fromLine + 1 };
    }
  }
  const last = resolved.segments[resolved.segments.length - 1];
  if (last !== undefined && line > last.toLine) {
    return { scope: last.scope, localLine: line - last.fromLine + 1 };
  }
  return null;
};

/**
 * 在**状态对象**（`PresetState.layers`，按 scope 键存放）上做 resetScope。
 *
 * 为什么需要适配：`resetScope` 面向数组表示（`PresetLayer[]`，离线路由/门禁使用），
 * 而持久化与组合根用的是对象表示。两套表示长期并存，导致 `resetScope` 一直没被接上
 * （独立复核把它列为死代码）。这里做一次显式转换，避免再造第三套表示。
 */
export const resetScopeInState = <T extends { readonly preamble?: string; readonly macros?: Readonly<Record<string, string>> }>(
  layers: Readonly<Partial<Record<PresetScope, T>>>,
  scope: PresetScope,
): Partial<Record<PresetScope, T>> => {
  const asArray: PresetLayer[] = (Object.keys(layers) as PresetScope[])
    .filter((key) => layers[key] !== undefined)
    .map((key) => ({ scope: key, preamble: layers[key]?.preamble ?? "", macros: { ...(layers[key]?.macros ?? {}) } }));
  const next = resetScope(asArray, scope);
  const result: Partial<Record<PresetScope, T>> = {};
  for (const layer of next) {
    const original = layers[layer.scope];
    if (original === undefined) continue;
    result[layer.scope] = original;
  }
  return result;
};
