/**
 * E3-05 的最小 TTF/OTF `cmap` 解析：只回答"这个字体覆盖哪些码点"。
 *
 * 为什么需要它：`findMissingGlyphs` 需要每个字体的真实码点集合，否则"缺字提示"只能靠猜。
 * 这里只解析 `cmap`（外加 `name` 里的 family/许可线索可选），不碰字形轮廓与排版，
 * 因此代码量与风险都可控。
 *
 * 安全约束：所有偏移都做边界检查；表目录/子表数量/段数都有上限，
 * 畸形文件返回 `null` 而不是抛异常或读越界。
 */

export type FontCoverage = {
  /** 覆盖的码点集合。 */
  readonly codepoints: ReadonlySet<number>;
  /** 用于判断的 cmap 子表格式（4 或 12）；便于排查"为何某字缺失"。 */
  readonly cmapFormat: 4 | 12;
  /** 读到的字体格式版本（`0x00010000`、`OTTO`、`true`）。 */
  readonly sfntVersion: string;
};

const tag = (view: DataView, offset: number): string =>
  String.fromCharCode(view.getUint8(offset), view.getUint8(offset + 1), view.getUint8(offset + 2), view.getUint8(offset + 3));

const readSfntVersion = (view: DataView): string | null => {
  if (view.byteLength < 12) return null;
  const version = tag(view, 0);
  // 0x00010000 在字符串上表现为 "\u0000\u0001\u0000\u0000"
  if (version === "OTTO" || version === "true" || version === "ttcf") return version;
  const raw = view.getUint32(0);
  if (raw === 0x00010000) return "0x00010000";
  return null;
};

/** 找 cmap 表的位置与长度；找不到返回 null。 */
const findTable = (view: DataView, wanted: string): { offset: number; length: number } | null => {
  const numTables = view.getUint16(4);
  if (numTables === 0 || numTables > 4096) return null;
  for (let index = 0; index < numTables; index += 1) {
    const recordOffset = 12 + index * 16;
    if (recordOffset + 16 > view.byteLength) return null;
    if (tag(view, recordOffset) !== wanted) continue;
    const offset = view.getUint32(recordOffset + 8);
    const length = view.getUint32(recordOffset + 12);
    if (offset + length > view.byteLength) return null;
    return { offset, length };
  }
  return null;
};

type CmapSubtable = { format: 4 | 12; offset: number };

/** 在 cmap 里挑一个 Unicode 子表：优先 format 12（含增补平面），其次 format 4。 */
const pickSubtable = (view: DataView, cmapOffset: number): CmapSubtable | null => {
  const numTables = view.getUint16(cmapOffset + 2);
  if (numTables === 0 || numTables > 4096) return null;
  let best4: number | null = null;
  let best12: number | null = null;
  for (let index = 0; index < numTables; index += 1) {
    const record = cmapOffset + 4 + index * 8;
    if (record + 8 > view.byteLength) return null;
    const platformID = view.getUint16(record);
    const encodingID = view.getUint16(record + 2);
    const subtableOffset = cmapOffset + view.getUint32(record + 4);
    if (subtableOffset + 2 > view.byteLength) continue;
    const format = view.getUint16(subtableOffset);
    const isUnicode = platformID === 0 || (platformID === 3 && (encodingID === 1 || encodingID === 10));
    if (!isUnicode) continue;
    if (format === 12 && best12 === null) best12 = subtableOffset;
    if (format === 4 && best4 === null) best4 = subtableOffset;
  }
  if (best12 !== null) return { format: 12, offset: best12 };
  if (best4 !== null) return { format: 4, offset: best4 };
  return null;
};

const readFormat4 = (view: DataView, offset: number, out: Set<number>): boolean => {
  const segCountX2 = view.getUint16(offset + 6);
  if (segCountX2 === 0 || segCountX2 % 2 !== 0 || segCountX2 > 0xffff) return false;
  const segCount = segCountX2 / 2;
  const endCodes = offset + 14;
  const startCodes = endCodes + segCountX2 + 2; // +2 跳过 reservedPad
  const idDelta = startCodes + segCountX2;
  const idRangeOffset = idDelta + segCountX2;
  if (idRangeOffset + segCountX2 > view.byteLength) return false;
  let previousEnd = -1;
  for (let index = 0; index < segCount; index += 1) {
    const end = view.getUint16(endCodes + index * 2);
    const start = view.getUint16(startCodes + index * 2);
    if (start > end || start <= previousEnd) return false;
    previousEnd = end;
    if (end === 0xffff && start === 0xffff) continue; // 终止段
    const delta = view.getInt16(idDelta + index * 2);
    const rangeOffset = view.getUint16(idRangeOffset + index * 2);
    for (let code = start; code <= end && code !== 0xffff; code += 1) {
      // **必须校验 glyph id**：映射到 0（.notdef）表示该码点没有字形。
      // 只按码点区间收集会把 .notdef 也算成"已覆盖"，从而压制本该出现的缺字提示（复核指出）。
      let glyphId: number;
      if (rangeOffset === 0) {
        glyphId = (code + delta) & 0xffff;
      } else {
        // idRangeOffset 是相对**它自己所在位置**的偏移
        const glyphIndexAddress = idRangeOffset + index * 2 + rangeOffset + (code - start) * 2;
        if (glyphIndexAddress + 2 > view.byteLength) continue;
        glyphId = view.getUint16(glyphIndexAddress);
        if (glyphId !== 0) glyphId = (glyphId + delta) & 0xffff;
      }
      if (glyphId !== 0) out.add(code);
    }
  }
  return true;
};

const readFormat12 = (view: DataView, offset: number, out: Set<number>): boolean => {
  const numGroups = view.getUint32(offset + 12);
  if (numGroups === 0 || numGroups > 0x10000) return false;
  const groups = offset + 16;
  if (groups + numGroups * 12 > view.byteLength) return false;
  let previousEnd = -1;
  for (let index = 0; index < numGroups; index += 1) {
    const base = groups + index * 12;
    const start = view.getUint32(base);
    const end = view.getUint32(base + 4);
    const startGlyph = view.getUint32(base + 8);
    if (start > end || end > 0x10ffff || start <= previousEnd) return false;
    previousEnd = end;
    // 同样要校验 glyph id：startGlyph 为 0 表示这一组都映射到 .notdef（没有字形）。
    if (startGlyph === 0) continue;
    // 全量枚举上限保护：单个组超过 0x10000 码点时只记区间端点，避免"恶意字体"把内存吃光
    if (end - start > 0xffff) {
      out.add(start);
      out.add(end);
      continue;
    }
    for (let code = start; code <= end; code += 1) out.add(code);
  }
  return true;
};

/** 解析字体覆盖的码点；无法解析时返回 null（调用方据此保留"未知"语义，而不是当成"全缺"）。 */
export const readFontCoverage = (bytes: Uint8Array): FontCoverage | null => {
  if (!(bytes instanceof Uint8Array) || bytes.byteLength < 12) return null;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const sfntVersion = readSfntVersion(view);
  if (sfntVersion === null || sfntVersion === "ttcf") return null;
  const cmap = findTable(view, "cmap");
  if (cmap === null || cmap.length < 4) return null;
  const cmapView = new DataView(view.buffer, view.byteOffset + cmap.offset, cmap.length);
  const subtable = pickSubtable(cmapView, 0);
  if (subtable === null) return null;
  const header = subtable.format === 12 ? 16 : 14;
  if (subtable.offset + header > cmapView.byteLength) return null;
  const length = subtable.format === 12 ? cmapView.getUint32(subtable.offset + 4) : cmapView.getUint16(subtable.offset + 2);
  if (length < header || subtable.offset + length > cmapView.byteLength) return null;
  const glyphs = new DataView(cmapView.buffer, cmapView.byteOffset + subtable.offset, length);
  const out = new Set<number>();
  const ok = subtable.format === 12 ? readFormat12(glyphs, 0, out) : readFormat4(glyphs, 0, out);
  if (!ok || out.size === 0) return null;
  return { codepoints: out, cmapFormat: subtable.format, sfntVersion };
};

/**
 * 从 `name` 表里取 fontFamily（nameID=1）。
 *
 * 关键点：不同平台用不同编码——Platform 3（Windows）是 UTF-16BE，Platform 1（Mac）是 Latin-1/ASCII。
 * 一律按 UTF-16BE 解会把 NewCMMath 这类 Mac 命名的字体读成乱码（踩过）。
 * 选择顺序：Windows 英文（3/1，lang 0x409）> Unicode（0）> Mac（1）。
 */
export const readFontFamilyName = (bytes: Uint8Array): string | null => {
  if (!(bytes instanceof Uint8Array) || bytes.byteLength < 12) return null;
  const file = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const name = findTable(file, "name");
  if (name === null || name.length < 6) return null;
  const view = new DataView(file.buffer, file.byteOffset + name.offset, name.length);
  const count = view.getUint16(2);
  if (count === 0 || count > 4096 || 6 + count * 12 > view.byteLength) return null;
  const storage = view.getUint16(4);
  if (storage < 6 + count * 12 || storage > view.byteLength) return null;

  type Candidate = { rank: number; value: string };
  const decode = (platformID: number, offset: number, length: number): string | null => {
    if (offset + length > view.byteLength) return null;
    if (platformID === 3 || platformID === 0) {
      let value = "";
      for (let i = 0; i + 1 < length; i += 2) value += String.fromCharCode(view.getUint16(offset + i));
      return value.replace(/\u0000/g, "").trim();
    }
    // Platform 1（Mac）：单字节 Latin-1
    let value = "";
    for (let i = 0; i < length; i += 1) value += String.fromCharCode(view.getUint8(offset + i));
    return value.replace(/\u0000/g, "").trim();
  };

  let best: Candidate | null = null;
  for (let index = 0; index < count; index += 1) {
    const record = 6 + index * 12;
    const platformID = view.getUint16(record);
    if (platformID !== 0 && platformID !== 1 && platformID !== 3) continue;
    const languageID = view.getUint16(record + 4);
    const nameID = view.getUint16(record + 6);
    if (nameID !== 1) continue;
    const rank = platformID === 3 ? (languageID === 0x409 ? 0 : 1) : platformID === 0 ? 2 : 3;
    if (best !== null && rank >= best.rank) continue;
    const length = view.getUint16(record + 8);
    if (length === 0 || length > 512) continue;
    const offset = storage + view.getUint16(record + 10);
    const value = decode(platformID, offset, length);
    if (value !== null && value.length > 0) best = { rank, value };
  }
  return best?.value ?? null;
};
