/**
 * E3-01「修改宏后只失效相关结果」的判定层。
 *
 * 思路：渲染缓存键里带 `presetFingerprint`，指纹一变**所有**键都变——那是"全失效"，
 * 不符合"只失效相关"。要做到精确，需要知道**每个公式用到了哪些宏**：
 *   1. 用 `referencedMacros(source, macroNames)` 算出该公式引用了哪些宏；
 *   2. 宏变化集 `changedMacros` 与它的交集非空 → 该结果必须失效；
 *   3. 不引用任何宏的公式（绝大多数）在改宏时**保持缓存命中**。
 *
 * 注意：preamble 文本变化（非宏）无法按引用判断影响面，此时调用方应整体失效——
 * 这个区分由 `planInvalidation` 显式表达，不藏在调用点里。
 */

export type CacheEntryRef = {
  readonly key: string;
  /** 该缓存项对应的公式源（未套模板）。 */
  readonly source: string;
};

export type InvalidationPlan = {
  /** 需要丢弃的缓存键。 */
  readonly invalidatedKeys: readonly string[];
  /** 保持可用的缓存键。 */
  readonly keptKeys: readonly string[];
  /** 触发整体失效的原因；为 null 表示按引用精确失效。 */
  readonly wholesaleReason: string | null;
};

// Typst 标识符允许连字符（`base-size` 是合法 `#let` 名），所以匹配必须含 `-`；
// 不含时 `base-size` 会被拆成 base + size，宏永远"未被引用"→ 永不下发 → unknown variable（真机踩到）。
// 注意：`a - b`（带空格）仍按两个标识符匹配，不会被误连成一个名字。
const identifierPattern = /[A-Za-z_\u4e00-\u9fff][A-Za-z0-9_\u4e00-\u9fff]*(?:-[A-Za-z0-9_\u4e00-\u9fff]+)*/g;

/**
 * 公式引用了哪些宏：按标识符匹配（字母/数字/下划线/连字符；与 Typst 标识符规则一致）。
 * 只做词法层判断，不解析语法——宏在 Typst 里就是标识符，这个精度足够决定缓存去留。
 */
const referencedMacroSet = (source: string, wanted: ReadonlySet<string>): readonly string[] => {
  if (typeof source !== "string" || source.length === 0 || wanted.size === 0) return [];
  const found = new Set<string>();
  for (const match of source.matchAll(identifierPattern)) {
    const identifier = match[0];
    const index = match.index ?? 0;
    // A dotted member (math.dif, value.name) is not a variable reference.
    // Keep the operand of `..value` (Typst spread), and be conservative for
    // expressions whose binders or syntax the lexical probe cannot identify.
    if (index > 0 && source[index - 1] === "." && source[index - 2] !== ".") continue;
    if (wanted.has(identifier)) found.add(identifier);
  }
  return [...found].sort();
};

export const referencedMacros = (source: string, macroNames: readonly string[]): readonly string[] =>
  referencedMacroSet(source,new Set(macroNames));

const closureNames = (source: string, macros: Readonly<Record<string,string>>): readonly string[] => {
  const names = new Set(Object.keys(macros));
  if (names.size === 0) return [];
  const emitted = new Set<string>();
  const visiting = new Set<string>();
  const ordered: string[] = [];
  // Explicit stack keeps long chains from overflowing the browser stack.
  // For recursive aliases neither linear order is sufficient: keep each
  // definition once and let the Typst compiler report the offending macro.
  for (const root of referencedMacroSet(source,names)) {
    const stack = [{name:root, finish:false}];
    while (stack.length > 0) {
      const {name,finish} = stack.pop()!;
      if (emitted.has(name)) continue;
      if (finish) {
        visiting.delete(name);
        emitted.add(name);
        ordered.push(name);
      } else if (!visiting.has(name)) {
        visiting.add(name);
        stack.push({name,finish:true});
        const dependencies = referencedMacroSet(macros[name],names);
        for (let index=dependencies.length-1; index>=0; index--) {
          const dependency = dependencies[index];
          if (!visiting.has(dependency) && !emitted.has(dependency)) stack.push({name:dependency,finish:false});
        }
      }
    }
  }
  return ordered;
};

export type PreparedPresetMacro = Readonly<{name:string; value:string}>;

/** Both render cache and injected definitions must consume the same closure. */
export const preparePresetMacros = (source: string, macros: Readonly<Record<string,string>>): readonly PreparedPresetMacro[] =>
  closureNames(source,macros).map(name=>({name,value:macros[name]}));

export const formatPresetMacroDefinitions = (macros: readonly PreparedPresetMacro[]): string =>
  macros.map(({name,value})=>`#let ${name} = ${value}\n`).join("");

/**
 * 计算失效计划。
 *   - preambleChanged 为 true（preamble 文本变了，不只是宏）→ 整体失效，理由写清楚；
 *   - 否则只失效引用了变更宏的条目。
 */
export const planInvalidation = (
  entries: readonly CacheEntryRef[],
  options: {
    readonly changedMacros: readonly string[];
    readonly preambleChanged: boolean;
    readonly macroNames: readonly string[];
  },
): InvalidationPlan => {
  if (options.preambleChanged) {
    return {
      invalidatedKeys: entries.map((entry) => entry.key),
      keptKeys: [],
      wholesaleReason: "preamble 文本变化，无法按引用精确判定",
    };
  }
  const changed = new Set(options.changedMacros);
  const invalidatedKeys: string[] = [];
  const keptKeys: string[] = [];
  for (const entry of entries) {
    const used = referencedMacros(entry.source, options.macroNames);
    const hit = used.some((name) => changed.has(name));
    if (hit) invalidatedKeys.push(entry.key);
    else keptKeys.push(entry.key);
  }
  return { invalidatedKeys, keptKeys, wholesaleReason: null };
};
