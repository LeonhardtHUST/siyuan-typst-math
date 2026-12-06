/**
 * E3-05 运行时缺字检查：读构建期生成的 `font-coverage.json`（family → 码点区间），
 * 判断公式文本里有没有"当前字体栈全都不覆盖"的字符。
 *
 * 为什么用索引而不是直接读字体：CJK 字体 24MB，每次渲染都解析代价太大；
 * 索引约 47KB（9 个家族、压缩成区间），只在需要时加载一次并缓存。
 */

import { findMissingGlyphs, type FontFace, type MissingGlyph } from "./stack.ts";

export type CoverageIndex = {
  readonly version: number;
  readonly families: ReadonlyMap<string, ReadonlySet<number>>;
};

type RawIndex = {
  readonly version?: unknown;
  readonly families?: unknown;
};

/** 解析索引 JSON；结构不对返回 null（调用方据此跳过检查，而不是当成"全都缺"）。 */
export const parseCoverageIndex = (json: string): CoverageIndex | null => {
  let raw: RawIndex;
  try {
    raw = JSON.parse(json) as RawIndex;
  } catch {
    return null;
  }
  if (typeof raw !== "object" || raw === null || typeof raw.families !== "object" || raw.families === null) return null;
  const families = new Map<string, Set<number>>();
  for (const [family, value] of Object.entries(raw.families as Record<string, unknown>)) {
    if (typeof value !== "object" || value === null) continue;
    const ranges = (value as { ranges?: unknown }).ranges;
    if (!Array.isArray(ranges)) continue;
    const codepoints = new Set<number>();
    for (const entry of ranges) {
      if (!Array.isArray(entry) || entry.length < 2) continue;
      const [from, to] = entry as [unknown, unknown];
      if (typeof from !== "number" || typeof to !== "number" || from > to) continue;
      // 单个区间过大时跳过（防御坏索引），正常字体区间都很小
      if (to - from > 0x10000) continue;
      for (let code = from; code <= to; code += 1) codepoints.add(code);
    }
    if (codepoints.size > 0) families.set(family, codepoints);
  }
  if (families.size === 0) return null;
  return { version: typeof raw.version === "number" ? raw.version : 0, families };
};

/** 把索引里指定家族转成 `FontFace` 列表（digest 只用于指纹，这里给家族名占位即可）。 */
export const facesFromIndex = (index: CoverageIndex, families: readonly string[]): readonly FontFace[] =>
  families
    .map((family) => index.families.get(family))
    .filter((codepoints): codepoints is ReadonlySet<number> => codepoints !== undefined)
    .map((codepoints, order) => ({
      family: `indexed-${order}`,
      digest: `index-${order}`,
      sizeBytes: 0,
      codepoints,
    }));

/**
 * 检查文本缺字。
 * 语义：只要**任一**在索引里能找到的字体覆盖该字符，就不算缺。
 * 字体栈里完全不在索引中的家族会被忽略（未知不等于缺失）。
 */
export const missingGlyphsFromIndex = (
  text: string,
  families: readonly string[],
  index: CoverageIndex,
): readonly MissingGlyph[] => {
  const faces = facesFromIndex(index, families);
  if (faces.length === 0) return [];
  return findMissingGlyphs(text, faces);
};

/** 生成提示文案；缺失过多时只列前 8 个，避免消息爆炸。 */
export const describeMissingGlyphs = (missing: readonly MissingGlyph[]): string | null => {
  if (missing.length === 0) return null;
  const shown = missing.slice(0, 8).map((entry) => `${entry.char}(${entry.line}:${entry.column})`).join("、");
  const more = missing.length > 8 ? ` 等 ${missing.length} 个字符` : "";
  return `当前字体栈缺少字形：${shown}${more}（可换含该字的字体或补充字体）`;
};

/**
 * 把**导入字体**也纳入缺字判定（E3-05）。
 *
 * 此前只认构建期索引里的随包字体，于是"用户导入了覆盖该字的字体"仍会被误报缺字（复核实测）。
 * 导入覆盖必须来自本次启动实际载入的字体字节。不要按每条公式重新展开持久化区间。
 */
export const missingGlyphsWithImported = (
  text: string,
  families: readonly string[],
  index: CoverageIndex,
  imported: readonly FontFace[],
): readonly MissingGlyph[] => {
  const faces = [...facesFromIndex(index, families), ...imported];
  return faces.length === 0 ? [] : findMissingGlyphs(text, faces);
};
