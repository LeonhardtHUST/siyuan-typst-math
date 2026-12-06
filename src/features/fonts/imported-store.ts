/**
 * E3-05 导入字体的持久化状态（`fonts.json`）。
 *
 * 只做「解析 / 增加 / 移除 / 序列化」四件事，纯函数、无 IO，便于单测。
 * 文件体积限制与自定义字体规划器使用同一组默认值。
 */

import { defaultCustomFontLimits } from "./custom.ts";

export type ImportedFontRecord = {
  readonly fileName: string;
  /** base64（浏览器与插件存储都按文本保存） */
  readonly base64: string;
  readonly family: string | null;
  /**
   * 导入时解析出的码点区间（`[[0x41,0x5a], …]`）。
   * 存下来是为了让**缺字检查**也认识导入字体——否则用户导入了覆盖该字的字体，
   * 仍会被错误提示"缺少字形"（复核指出的中危）。
   */
  readonly ranges?: readonly (readonly [number, number])[];
};

export type ImportedFontState = {
  readonly fonts: readonly ImportedFontRecord[];
};

export const emptyImportedFonts = (): ImportedFontState => ({ fonts: [] });

/** 解析 `fonts.json`；结构不对返回空状态（不抛错，避免一次坏数据让插件起不来）。 */
export const parseImportedFonts = (json: string | null | undefined): ImportedFontState => {
  if (typeof json !== "string" || json.trim().length === 0) return emptyImportedFonts();
  let raw: unknown;
  try {
    raw = JSON.parse(json);
  } catch {
    return emptyImportedFonts();
  }
  if (typeof raw !== "object" || raw === null) return emptyImportedFonts();
  const list = (raw as { fonts?: unknown }).fonts;
  if (!Array.isArray(list)) return emptyImportedFonts();
  const fonts: ImportedFontRecord[] = [];
  const seen = new Set<string>();
  for (const item of list) {
    if (typeof item !== "object" || item === null) continue;
    const record = item as Record<string, unknown>;
    const fileName = typeof record.fileName === "string" ? record.fileName.trim() : "";
    const base64 = typeof record.base64 === "string" ? record.base64 : "";
    if (fileName.length === 0 || base64.length === 0 || seen.has(fileName)) continue;
    seen.add(fileName);
    fonts.push({
      fileName,
      base64,
      family: typeof record.family === "string" && record.family.trim().length > 0 ? record.family.trim() : null,
      ...(Array.isArray(record.ranges) ? { ranges: record.ranges as [number, number][] } : {}),
    });
  }
  return { fonts };
};

/** 估算已存字体的原始字节数（base64 膨胀约 4/3，用于与导入上限对齐）。 */
export const decodeBase64Length = (base64: string): number => {
  if (base64.length === 0 || base64.length % 4 !== 0 || /[^A-Za-z0-9+/=]/.test(base64)) return 0;
  const padding = base64.endsWith("==") ? 2 : base64.endsWith("=") ? 1 : 0;
  const firstPad = base64.indexOf("=");
  if (firstPad >= 0 && firstPad !== base64.length - padding) return 0;
  return base64.length / 4 * 3 - padding;
};

export function checkImportedFontSize(
  state: ImportedFontState, fileName: string, size: number,
  maxSingleBytes = defaultCustomFontLimits.maxSingleBytes,
  maxTotalBytes = defaultCustomFontLimits.maxTotalBytes,
): string | null {
  const name = fileName.trim();
  if (!/\.(ttf|otf)$/i.test(name)) return "只支持 .ttf/.otf";
  if (state.fonts.some(font => font.fileName === name)) return `已经导入过 ${name}`;
  if (!Number.isSafeInteger(size) || size <= 0) return `${name} 内容为空或不是有效 Base64`;
  if (size > maxSingleBytes) return `${name} 有 ${(size / 1048576).toFixed(1)} MiB，超过单个上限 ${(maxSingleBytes / 1048576).toFixed(0)} MiB`;
  let total = size;
  for (const record of state.fonts) total += decodeBase64Length(record.base64);
  if (total > maxTotalBytes) return `导入字体总量超过 ${(maxTotalBytes / 1048576).toFixed(0)} MiB`;
  return null;
}

export type MergeResult =
  | { readonly ok: true; readonly state: ImportedFontState }
  | { readonly ok: false; readonly reason: string };

/**
 * 追加一个导入字体。重复文件名、空内容、超过单文件上限都拒绝。
 * 上限口径与 `planCustomFontImport` 保持一致（默认 16 MiB）。
 */
export const addImportedFont = (
  state: ImportedFontState,
  record: ImportedFontRecord,
  maxSingleBytes = defaultCustomFontLimits.maxSingleBytes,
  maxTotalBytes = defaultCustomFontLimits.maxTotalBytes,
): MergeResult => {
  const fileName = record.fileName.trim();
  const issue = checkImportedFontSize(state, fileName, decodeBase64Length(record.base64), maxSingleBytes, maxTotalBytes);
  if (issue !== null) return { ok: false, reason: issue };
  return { ok: true, state: { fonts: [...state.fonts, { ...record, fileName }] } };
};

/** 移除一个导入字体；不存在时返回原状态（幂等）。 */
export const removeImportedFont = (state: ImportedFontState, fileName: string): ImportedFontState => ({
  fonts: state.fonts.filter((font) => font.fileName !== fileName),
});

/**
 * 序列化：只写 fileName/base64/family 三个字段，**不写**任何派生信息
 * （避免体积/摘要与实际文件不一致）。
 */
export const serializeImportedFonts = (state: ImportedFontState): string =>
  JSON.stringify({
    fonts: state.fonts.map((font) => ({
      fileName: font.fileName,
      base64: font.base64,
      ...(font.family === null ? {} : { family: font.family }),
      // 覆盖区间必须落盘：否则下次启动缺字检查又不认识导入字体（复核中危的"误报"会回来）。
      ...(font.ranges === undefined ? {} : { ranges: font.ranges }),
    })),
  });
