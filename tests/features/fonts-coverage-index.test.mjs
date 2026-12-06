import assert from "node:assert/strict";
import test from "node:test";
import { readFile } from "node:fs/promises";
import {
  describeMissingGlyphs,
  missingGlyphsFromIndex,
  parseCoverageIndex,
} from "../../src/features/fonts/coverage-index.ts";

const indexJson = await readFile(new URL("../../public/font-coverage.json", import.meta.url), "utf8");

test("索引可解析，且含验收点名的 CJK 字体与拉丁字体", () => {
  const index = parseCoverageIndex(indexJson);
  assert.ok(index);
  assert.ok(index.families.has("Noto Serif CJK SC"));
  assert.ok(index.families.has("Libertinus Serif"));
});

test("只有拉丁字体时「酉」判为缺失；加上 CJK 后不缺失", () => {
  const index = parseCoverageIndex(indexJson);
  assert.ok(index);
  const latinOnly = missingGlyphsFromIndex("A酉", ["Libertinus Serif"], index);
  assert.deepEqual(latinOnly.map((entry) => entry.char), ["酉"]);

  const withCjk = missingGlyphsFromIndex("A酉", ["Libertinus Serif", "Noto Serif CJK SC"], index);
  assert.equal(withCjk.length, 0);
});

test("未知家族不判缺失（不误报），混入已知家族后按已知的判断", () => {
  const index = parseCoverageIndex(indexJson);
  assert.ok(index);
  // 完全未知的字体栈：无法判断，返回空（"未知"不等于"缺失"）
  assert.equal(missingGlyphsFromIndex("A酉", ["Not Registered Font"], index).length, 0);
  // 家族名按原样匹配（索引里是 "Noto Serif CJK SC"）
  assert.equal(missingGlyphsFromIndex("A酉", ["noto serif cjk sc"], index).length, 0);
  // 混入一个已知的拉丁字体后，就能判断出「酉」缺失
  assert.deepEqual(
    missingGlyphsFromIndex("A酉", ["Libertinus Serif", "noto serif cjk sc"], index).map((e) => e.char),
    ["酉"],
  );
});

test("坏的索引返回 null（不把 parse 失败当成全缺）", () => {
  assert.equal(parseCoverageIndex("not json"), null);
  assert.equal(parseCoverageIndex('{"version":1}'), null);
  assert.equal(parseCoverageIndex('{"version":1,"families":{}}'), null);
  assert.equal(parseCoverageIndex('{"version":1,"families":{"X":{"ranges":[]}}}'), null);
});

test("提示文案：最多列 8 个，其余用总数概括", () => {
  const many = Array.from({ length: 10 }, (_, i) => ({ char: String.fromCodePoint(0x4e00 + i), codePoint: 0x4e00 + i, line: 1, column: i + 1 }));
  const text = describeMissingGlyphs(many);
  assert.ok(text);
  assert.match(text, /等 10 个字符/);
  assert.equal(describeMissingGlyphs([]), null);
});

test("导入字体覆盖的字不再被误报缺字（复核中危）", async () => {
  const { missingGlyphsWithImported } = await import("../../src/features/fonts/coverage-index.ts");
  const index = parseCoverageIndex(indexJson);
  assert.ok(index);
  // 只给拉丁字体栈：酉 应当被报缺失（索引里 Noto 不在栈中）
  const before = missingGlyphsWithImported("A酉", ["Libertinus Serif"], index, []);
  assert.deepEqual(before.map((entry) => entry.char), ["酉"]);

  // 导入一个覆盖 U+9149 的字体后，不应再报缺字
  const imported = [{ family: "MyCJK", digest: "fixture", sizeBytes: 1, codepoints: new Set([0x9149]) }];
  const after = missingGlyphsWithImported("A酉", ["Libertinus Serif"], index, imported);
  assert.deepEqual(after, []);
});
