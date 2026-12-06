import assert from "node:assert/strict";
import test from "node:test";
import { readFontCoverage } from "../../src/features/fonts/ttf.ts";

/** 构造一个最小 TTF：只有表目录 + format 4 cmap（idRangeOffset 指向 glyph 数组）。 */
const buildFont = ({ codes, glyphIds }) => {
  // cmap 子表：format 4，单段覆盖 codes 的连续区间
  const start = codes[0];
  const end = codes[codes.length - 1];
  const segCount = 1;
  const segCountX2 = segCount * 2;
  const headerLength = 14;
  const arraysLength = segCountX2 * 4 + 2; // end/start/delta/rangeOffset + reservedPad
  const glyphArrayOffset = headerLength + arraysLength;
  const subtableLength = glyphArrayOffset + glyphIds.length * 2;

  const sub = Buffer.alloc(subtableLength, 0);
  sub.writeUInt16BE(4, 0); // format
  sub.writeUInt16BE(subtableLength, 2);
  sub.writeUInt16BE(0, 4); // language
  sub.writeUInt16BE(segCountX2, 6);
  sub.writeUInt16BE(0, 8); // searchRange
  sub.writeUInt16BE(0, 10); // entrySelector
  sub.writeUInt16BE(0, 12); // rangeShift
  sub.writeUInt16BE(end, 14); // endCode[0]
  sub.writeUInt16BE(0, 16); // reservedPad
  sub.writeUInt16BE(start, 18); // startCode[0]
  sub.writeInt16BE(0, 20); // idDelta[0]
  // idRangeOffset 是"相对它自己所在位置"的偏移：自身在 22，glyph 数组在 glyphArrayOffset
  sub.writeUInt16BE(glyphArrayOffset - 22, 22);
  glyphIds.forEach((glyph, index) => sub.writeUInt16BE(glyph, glyphArrayOffset + index * 2));

  // cmap 表：header + 一个 encoding record（platform 3 / encoding 1）
  const cmap = Buffer.alloc(12, 0);
  cmap.writeUInt16BE(0, 0);
  cmap.writeUInt16BE(1, 2); // numTables
  cmap.writeUInt16BE(3, 4); // platformID
  cmap.writeUInt16BE(1, 6); // encodingID
  cmap.writeUInt32BE(12, 8); // offset to subtable
  const cmapTable = Buffer.concat([cmap, sub]);

  // sfnt 头 + 表目录（一个 cmap 表）
  const header = Buffer.alloc(12 + 16, 0);
  header.writeUInt32BE(0x00010000, 0);
  header.writeUInt16BE(1, 4); // numTables
  header.write("cmap", 12, "ascii");
  // 表目录记录：tag(12..15) checksum(16..19) offset(20..23) length(24..27)
  header.writeUInt32BE(12 + 16, 12 + 8); // offset = sfnt 头 + 表目录长度
  header.writeUInt32BE(cmapTable.length, 12 + 12); // length
  return new Uint8Array(Buffer.concat([header, cmapTable]));
};

test("format 4：映射到 .notdef（glyph id 0）的码点不算覆盖", () => {
  const font = buildFont({ codes: [0x41, 0x42], glyphIds: [5, 0] });
  const coverage = readFontCoverage(font);
  assert.ok(coverage, "必须能解析构造的字体");
  assert.equal(coverage.codepoints.has(0x41), true, "A 映射到 glyph 5 → 覆盖");
  assert.equal(coverage.codepoints.has(0x42), false, "B 映射到 glyph 0（.notdef）→ 不算覆盖");
});

test("format 4：整段都映射到 .notdef 时该段不贡献任何码点", () => {
  const font = buildFont({ codes: [0x50, 0x51], glyphIds: [0, 0] });
  const coverage = readFontCoverage(font);
  assert.equal(coverage, null, "全部 .notdef 时没有可用码点 → 视为无法解析（而不是'覆盖一切'）");
});
