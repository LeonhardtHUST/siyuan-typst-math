/**
 * OPT-TEX-01 · TeX 后端内部支撑（非契约，`src/renderer/tex-backends/` 私有）。
 *
 * 只做四件事：宏复制与预算、引擎错误到 `TexDiagnostic` 的收敛、源文长度预算、
 * 以及"不给宿主留副作用"的输入归一。不碰 DOM、不读全局（T-1/T-2）。
 */

import type { TexDiagnostic } from "./types.ts";

/**
 * 源文长度预算，与宿主导出路径同口径（`src/features/formula-export/native-katex-export.ts:95`
 * 用 `source.length > 32_768` 拒绝）。这里不是抄常量而是保持同一用户可见上限：
 * 同一条公式在屏幕与导出不应一个能渲染一个被拒。
 */
export const DEFAULT_MAX_SOURCE_LENGTH = 32_768;

/** 宏数量/长度预算，与宿主 `readExportMacros` 的上限一致（key ≤128、value ≤8192）。 */
export const MAX_MACRO_COUNT = 512;
export const MAX_MACRO_KEY_LENGTH = 128;
export const MAX_MACRO_VALUE_LENGTH = 8_192;

/**
 * 原型污染保留键：即使目标是 null 原型对象，也不把这三个键交给引擎。
 * 与 Temml 自身的 FORBIDDEN_MACRO_KEYS 同集合（`dist/temml.mjs:199`），
 * 但我们在复制阶段就丢弃，避免依赖第三方清理顺序。
 */
const FORBIDDEN_MACRO_KEYS: readonly string[] = ["__proto__", "prototype", "constructor"];

/** 诊断 message 的长度上限：引擎原文可能很长，截断后仍保留可定位的开头。 */
const MESSAGE_LIMIT = 300;
/** 诊断里回述宏名时的截断长度。 */
const NAME_LIMIT = 40;

export type CopiedMacros = {
  readonly macros: Record<string, string>;
  readonly diagnostics: readonly TexDiagnostic[];
};

const truncate = (value: string, limit: number): string =>
  value.length <= limit ? value : `${value.slice(0, limit)}…(${value.length} chars)`;

/**
 * 复制宏表：目标对象必须是 null 原型（`__proto__` 只能成为普通自有键），
 * 并把每个被丢弃的条目记成 warning 诊断——静默丢弃会让用户宏"神秘失效"。
 *
 * 必须每次渲染都复制：Temml 的 `sanitizeMacros` 会就地 `delete` 保留键并
 * `Object.setPrototypeOf(macros, null)`（`dist/temml.mjs:208-218`），KaTeX 也会
 * 就地写 `\gdef`；透传调用方对象会改脏宿主配置并让宏跨公式泄漏。
 */
export const copyMacros = (macros: Readonly<Record<string, string>> | undefined): CopiedMacros => {
  const target = Object.create(null) as Record<string, string>;
  const diagnostics: TexDiagnostic[] = [];
  if (macros === null || typeof macros !== "object") return { macros: target, diagnostics };

  const keys = Object.keys(macros);
  let accepted = 0;
  let overflowReported = false;
  for (const key of keys) {
    if (FORBIDDEN_MACRO_KEYS.includes(key)) {
      diagnostics.push(droppedDiagnostic(key, "保留键（原型污染风险）"));
      continue;
    }
    if (key.length > MAX_MACRO_KEY_LENGTH) {
      diagnostics.push(droppedDiagnostic(key, `键超长（>${MAX_MACRO_KEY_LENGTH}）`));
      continue;
    }
    const value: unknown = (macros as Record<string, unknown>)[key];
    if (typeof value !== "string") {
      diagnostics.push(droppedDiagnostic(key, "值不是字符串"));
      continue;
    }
    if (value.length > MAX_MACRO_VALUE_LENGTH) {
      diagnostics.push(droppedDiagnostic(key, `值超长（>${MAX_MACRO_VALUE_LENGTH}）`));
      continue;
    }
    if (accepted >= MAX_MACRO_COUNT) {
      if (!overflowReported) {
        diagnostics.push({
          severity: "warning",
          message: `macro-dropped: 宏数量超过 ${MAX_MACRO_COUNT}，其余条目未传给引擎`,
          range: null,
        });
        overflowReported = true;
      }
      continue;
    }
    target[key] = value;
    accepted += 1;
  }
  return { macros: target, diagnostics };
};

const droppedDiagnostic = (key: string, reason: string): TexDiagnostic => ({
  severity: "warning",
  message: `macro-dropped: ${truncate(key, NAME_LIMIT)}（${reason}）`,
  range: null,
});

/**
 * 把任意抛出物收敛成单行文本。引擎可能抛 `Error`、字符串、甚至数组
 * （Temml 的 mhchem 分支 `throw ["MhchemBugT", ...]`），三种都要给出可读文本。
 */
export const errorMessage = (error: unknown): string => {
  let raw: string;
  if (error instanceof Error) raw = error.message;
  else if (typeof error === "string") raw = error;
  else if (Array.isArray(error)) raw = error.map((item) => String(item)).join(" ");
  else {
    try {
      raw = String(error);
    } catch {
      raw = "<unprintable>";
    }
  }
  return truncate(raw.replace(/\s+/g, " ").trim(), MESSAGE_LIMIT);
};

/**
 * 引擎错误里的位置信息 → 契约要求的 `range`。
 *
 * KaTeX 与 Temml 的 `ParseError` 都只暴露起点 `position`（Temml 实测：
 * `\frac{1}` → 8 = 源文长度，`\notacommand{x}` → 0）。终点无法从引擎取得，
 * 因此这里只做**保守派生**：`end = min(start + 1, length)`，EOF 位置给零宽区间。
 * 拿不到数字起点时一律 `null`——契约要求"不得编造"，不猜、不用消息里的文字反推。
 */
export const errorRange = (
  error: unknown,
  sourceLength: number,
): { readonly start: number; readonly end: number } | null => {
  if (error === null || typeof error !== "object") return null;
  const position: unknown = (error as { position?: unknown }).position;
  if (typeof position !== "number" || !Number.isFinite(position)) return null;
  const start = Math.min(Math.max(Math.trunc(position), 0), sourceLength);
  return { start, end: Math.min(start + 1, sourceLength) };
};

/** 引擎的 `ParseError` 判定：只认名字，不 `instanceof`（跨 bundle/双实例都成立）。 */
export const isEngineParseError = (error: unknown): boolean =>
  error !== null && typeof error === "object" && (error as { name?: unknown }).name === "ParseError";

/**
 * 结构校验 + ESM 互操作：`import("temml")` 给的是命名空间对象（真实方法在 `.default`），
 * 注入的 stub 可能是裸对象。两种都接受，缺 `renderToString` 一律判为形状非法，
 * 不去猜别的入口名。
 */
export const pickModuleFunction = (
  candidate: unknown,
  member: string,
): ((...args: unknown[]) => unknown) | null => {
  const read = (value: unknown): unknown => {
    if (value === null || typeof value !== "object") return undefined;
    return (value as Record<string, unknown>)[member];
  };
  const direct = read(candidate);
  if (typeof direct === "function") return direct as (...args: unknown[]) => unknown;
  const wrapped = read((candidate as { default?: unknown } | null)?.default);
  return typeof wrapped === "function" ? (wrapped as (...args: unknown[]) => unknown) : null;
};

/** 读取模块上的字符串字段，兼容 ESM 命名空间与裸对象。 */
export const pickModuleString = (candidate: unknown, member: string): string | null => {
  const read = (value: unknown): unknown => {
    if (value === null || typeof value !== "object") return undefined;
    return (value as Record<string, unknown>)[member];
  };
  const direct = read(candidate);
  if (typeof direct === "string" && direct.length > 0) return direct;
  const wrapped = read((candidate as { default?: unknown } | null)?.default);
  return typeof wrapped === "string" && wrapped.length > 0 ? wrapped : null;
};

/** 归一 `maxSourceLength` 注入：非法值回落到默认，绝不让预算变成 0 或 NaN。 */
export const normalizeMaxSourceLength = (value: number | undefined): number =>
  typeof value === "number" && Number.isFinite(value) && value > 0
    ? Math.min(Math.trunc(value), DEFAULT_MAX_SOURCE_LENGTH)
    : DEFAULT_MAX_SOURCE_LENGTH;
