/**
 * E3-01：把"落在模板前缀里的编译错误"映射回**预设的层与行**，并去掉 worker 临时路径。
 *
 * 背景（真机实测）：预设 preamble 写错时，用户看到的是
 *   `</project/.jobs/job-3.typ, 3:16-3:25>: unknown variable: base-size`
 * —— 一个他不认识的临时路径与"合成行号"，而不是"global 层第 1 行"。
 *
 * 这里做两件事：
 *   1. 若诊断落在预设 preamble 的行区间内 → 追加「（预设 global 层第 N 行）」；
 *   2. 把 `/project/.jobs/job-<id>.typ` 这类内部路径从消息里剔除，避免暴露实现细节。
 */

import { locatePreambleLine, type ResolvedPreset } from "./presets.ts";
import { formatPresetMacroDefinitions, type PreparedPresetMacro } from "./invalidation.ts";
import { mathSourcePresetOffset } from "../../renderer/math-source-template.ts";

import { t } from "../../i18n/index.ts";

export type DiagnosticLike = { readonly message: string; readonly range?: string | null; readonly path?: string | null };

/** 内部 job 路径：可能是绝对路径或裸文件名，统一替换成「公式」。 */
const jobPathPattern = /\/project\/\.jobs\/job-\d+\.typ/g;
const bareJobPathPattern = /(?<![\/\w.-])job-\d+\.typ/g;

/** 内部 job 路径判定：诊断的 `path` 字段命中时应当整体置空，否则呈现层会把路径打给用户。 */
export const isInternalJobPath = (path: string | null | undefined): boolean =>
  typeof path === "string" && /(?:^|\/)job-\d+\.typ$/.test(path);

/** 只替换用户可见消息里的内部路径；不动 range 字段（那是结构化数据，用于定位）。 */
export const sanitizeDiagnosticMessage = (message: string): string =>
  typeof message === "string"
    ? message.replace(jobPathPattern, "公式").replace(bareJobPathPattern, "公式")
    : message;

export type PresetLineMapping = {
  /** 预设 preamble 在**合成源码**里的起始行（1 基）。 */
  readonly preambleStartLine: number;
  /** 预设 preamble 的行数（0 表示没有预设）。 */
  readonly preambleLineCount: number;
  readonly resolved: ResolvedPreset;
  readonly macroNames?: readonly string[];
};

export const mapPreparedPreset = (source: string, resolved: ResolvedPreset,
  macros: readonly PreparedPresetMacro[]): PresetLineMapping | null => {
  const combined = `${formatPresetMacroDefinitions(macros)}${resolved.preamble}`;
  if (!combined.trim() || !source.startsWith(combined,mathSourcePresetOffset)) return null;
  const startLine = source.slice(0,mathSourcePresetOffset).split(/\r\n|\r|\n/).length;
  return {preambleStartLine:startLine+macros.length,
    preambleLineCount:resolved.preamble.length===0 ? 0 : resolved.preamble.split(/\r\n|\r|\n/).length,
    macroNames:macros.map(({name})=>name),resolved};
};

/**
 * 从诊断的 `range`（形如 `3:16-3:25`）取出起始行，并转换成 **1 基行号**；取不到返回 null。
 *
 * 关键事实（真机实测）：worker 报的 range 是 **0 基**——预设 preamble 的第 2 行（源码第 5 行）
 * 报告为 `4:16-4:38`。因此这里必须 `+1`，否则「预设层第 N 行」会整体差一行。
 */
export const parseRangeStartLine = (range: string | null | undefined): number | null => {
  if (typeof range !== "string") return null;
  const match = /^(\d+):(\d+)/.exec(range.trim());
  if (match === null) return null;
  const zeroBased = Number.parseInt(match[1], 10);
  if (!Number.isSafeInteger(zeroBased) || zeroBased < 0) return null;
  return zeroBased + 1;
};

/**
 * 生成"预设层/行"提示；不在预设区间内返回 null。
 * 命中时返回面向用户的短句，例如：`（预设 global 层第 1 行）`。
 */
export const describePresetLocation = (
  mapping: PresetLineMapping | null,
  range: string | null | undefined,
): string | null => {
  if (mapping === null) return null;
  const line = parseRangeStartLine(range);
  if (line === null) return null;
  const offset = line - mapping.preambleStartLine;
  if (offset < 0) {
    const names = mapping.macroNames ?? [];
    const macro = names[names.length+offset];
    return macro === undefined ? null : t("presets.diagnostic.macro", { macro });
  }
  if (offset >= mapping.preambleLineCount) return null;
  const located = locatePreambleLine(mapping.resolved, offset + 1);
  if (located === null) return null;
  return `（预设 ${located.scope} 层第 ${located.localLine} 行）`;
};
