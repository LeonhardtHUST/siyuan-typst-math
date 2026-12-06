import assert from "node:assert/strict";
import test from "node:test";
import { readFontCoverage, readFontFamilyName } from "../../src/features/fonts/ttf.ts";
import { findMissingGlyphs } from "../../src/features/fonts/stack.ts";

// Minimal, in-memory SFNT fixtures: only the table directory and cmap/name
// data are needed by the parser. Real fonts are tested in the explicit asset gate.
const cp = (char) => char.codePointAt(0);
const words = (...values) => {
  const bytes = new Uint8Array(values.length * 2);
  const view = new DataView(bytes.buffer);
  values.forEach((value, index) => view.setUint16(index * 2, value));
  return bytes;
};

function sfnt(version, tables) {
  let offset = 12 + tables.length * 16;
  const bytes = new Uint8Array(offset + tables.reduce((sum, [, data]) => sum + data.length, 0));
  const view = new DataView(bytes.buffer);
  view.setUint32(0, version);
  view.setUint16(4, tables.length);
  for (const [index, [tag, data]] of tables.entries()) {
    const record = 12 + index * 16;
    bytes.set(new TextEncoder().encode(tag), record);
    view.setUint32(record + 8, offset);
    view.setUint32(record + 12, data.length);
    bytes.set(data, offset);
    offset += data.length;
  }
  return bytes;
}

function cmap(encoding, subtable) {
  const header = words(0, 1, 3, encoding, 0, 12); // One Windows Unicode encoding record.
  const bytes = new Uint8Array(header.length + subtable.length);
  bytes.set(header);
  bytes.set(subtable, header.length);
  return bytes;
}

const latin = sfnt(0x00010000, [["cmap", cmap(1, words(
  4, 40, 0, 6, 4, 1, 2,             // Format 4 header: length 40, three segments.
  cp("A"), cp("a"), 0xffff,         // endCode
  0,                               // reservedPad
  cp("A"), cp("a"), 0xffff,         // startCode
  1 - cp("A"), 2 - cp("a"), 1,     // idDelta: map A and a to glyphs 1 and 2.
  0, 0, 0,                         // idRangeOffset: use direct mappings.
))]]);

const u32Words = (...values) => values.flatMap((value) => [value >>> 16, value & 0xffff]);
const family = "Fixture 字";
const cjk = sfnt(0x4f54544f, [ // OTTO
  ["cmap", cmap(10, words(
    12, 0, ...u32Words(40, 0, 2), // Format 12 header: length 40, language 0, two groups.
    ...u32Words(cp("酉"), cp("酉"), 1), // BMP singleton group.
    ...u32Words(cp("𠀀"), cp("𠀁"), 2), // Inclusive supplementary CJK range.
  ))],
  ["name", words(
    0, 1, 18, // Format 0, one record, string storage starts at byte 18.
    3, 1, 0x0409, 1, family.length * 2, 0, // Windows English UTF-16BE family name.
    ...Array.from(family, cp),
  )],
]);

test("format 4 reads only the Latin characters mapped by the fixture", () => {
  assert.deepEqual(readFontCoverage(latin), {
    codepoints: new Set([cp("A"), cp("a")]),
    cmapFormat: 4,
    sfntVersion: "0x00010000",
  });
});

test("format 12 reads BMP and supplementary CJK coverage", () => {
  assert.deepEqual(readFontCoverage(cjk), {
    codepoints: new Set([cp("酉"), cp("𠀀"), cp("𠀁")]),
    cmapFormat: 12,
    sfntVersion: "OTTO",
  });
});

test("glyph diagnostics use parsed coverage across the font stack", () => {
  const latinFace = { family: "Fixture Latin", digest: "latin", sizeBytes: latin.byteLength, codepoints: readFontCoverage(latin).codepoints };
  const cjkFace = { family, digest: "cjk", sizeBytes: cjk.byteLength, codepoints: readFontCoverage(cjk).codepoints };
  assert.deepEqual(findMissingGlyphs("A酉", [latinFace]), [{ char: "酉", codePoint: cp("酉"), line: 1, column: 2 }]);
  assert.deepEqual(findMissingGlyphs("A酉", [latinFace, cjkFace]), []);
});

test("reads UTF-16BE family metadata and rejects missing or truncated name data", () => {
  assert.equal(readFontFamilyName(cjk), family);
  assert.equal(readFontFamilyName(latin), null);
  assert.equal(readFontFamilyName(cjk.subarray(0, -1)), null);
});

test('a glyph table cannot read bytes outside its declared sfnt table or subtable',()=>{
  const shortDir=latin.slice();new DataView(shortDir.buffer).setUint32(24,15);
  const shortSub=latin.slice();new DataView(shortSub.buffer).setUint16(28+12+2,14);
  assert.equal(readFontCoverage(shortDir),null);assert.equal(readFontCoverage(shortSub),null);
  const tinyName=cjk.slice();new DataView(tinyName.buffer).setUint32(12+16+12,5);
  assert.equal(readFontFamilyName(tinyName),null);
  const overlapping=sfnt(0x4f54544f,[["cmap",cmap(10,words(12,0,...u32Words(40,0,2,65,65535,1,66,65536,1)))]]);
  assert.equal(readFontCoverage(overlapping),null);
});

test("rejects malformed SFNT headers, incomplete directories and truncated cmap data", () => {
  assert.equal(readFontCoverage(new Uint8Array(0)), null);
  assert.equal(readFontCoverage(new Uint8Array(8)), null);
  assert.equal(readFontCoverage(new Uint8Array(64).fill(0xff)), null);
  assert.equal(readFontCoverage(latin.subarray(0, 27)), null, "directory record is one byte short");
  assert.equal(readFontCoverage(latin.subarray(0, -1)), null, "declared cmap extends past the input");
  const bogus = new Uint8Array(32);
  new DataView(bogus.buffer).setUint32(0, 0x00010000);
  new DataView(bogus.buffer).setUint16(4, 4096);
  assert.equal(readFontCoverage(bogus), null);
});
