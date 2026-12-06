import assert from "node:assert/strict";
import test from "node:test";
import { readFile } from "node:fs/promises";
import { readFontCoverage, readFontFamilyName } from "../../src/features/fonts/ttf.ts";
import { findMissingGlyphs } from "../../src/features/fonts/stack.ts";

// Explicit asset gate: node --test scripts/test/fonts-ttf-real.test.mjs
async function readRequiredFont(filename) {
  const path = new URL(`../../public/fonts/${filename}`, import.meta.url);
  try {
    return new Uint8Array(await readFile(path));
  } catch (error) {
    if (error.code !== "ENOENT") throw error;
    throw new Error(`Real font gate requires public/fonts/${filename}; provision the font assets before running it.`, { cause: error });
  }
}

const latinBytes = await readRequiredFont("InriaSerif-Regular.ttf");
const cjkBytes = await readRequiredFont("NotoSerifCJKsc-Regular.otf");

test("解析拉丁字体：覆盖 ASCII 字母，不覆盖 CJK", () => {
  const coverage = readFontCoverage(latinBytes);
  assert.ok(coverage, "必须能解析拉丁字体");
  assert.equal(coverage.codepoints.has(0x41), true, "应覆盖 A");
  assert.equal(coverage.codepoints.has(0x61), true, "应覆盖 a");
  assert.equal(coverage.codepoints.has(0x9149), false, "拉丁字体不应覆盖 酉");
  assert.ok(["4", "12"].includes(String(coverage.cmapFormat)));
});

test("解析 CJK 字体：覆盖验收点名的「酉」「阈」", () => {
  const coverage = readFontCoverage(cjkBytes);
  assert.ok(coverage, "必须能解析 CJK 字体（OTTO/CFF）");
  assert.equal(coverage.codepoints.has(0x9149), true, "必须覆盖 酉 U+9149");
  assert.equal(coverage.codepoints.has(0x9608), true, "必须覆盖 阈 U+9608");
  assert.equal(coverage.codepoints.has(0x4e2d), true, "必须覆盖 中 U+4E2D");
});

test("缺字提示用真实字体：只有拉丁字体时，「酉」被报出，A 不报", () => {
  const latin = readFontCoverage(latinBytes);
  assert.ok(latin);
  const faces = [{ family: "Inria Serif", digest: "d", sizeBytes: latinBytes.byteLength, license: "OFL-1.1", codepoints: latin.codepoints }];
  const missing = findMissingGlyphs("A酉", faces);
  assert.deepEqual(missing.map((entry) => entry.char), ["酉"]);

  const cjk = readFontCoverage(cjkBytes);
  assert.ok(cjk);
  const both = [...faces, { family: "Noto Serif CJK SC", digest: "d2", sizeBytes: cjkBytes.byteLength, license: "OFL-1.1", codepoints: cjk.codepoints }];
  assert.equal(findMissingGlyphs("A酉", both).length, 0, "补上 CJK 字体后不应再报缺字");
});

test("字体家族名可从 name 表读出", () => {
  const family = readFontFamilyName(cjkBytes);
  assert.ok(family, "必须能读到家族名");
  assert.match(family, /Noto Serif CJK/i);
});

test("畸形/截断输入返回 null，不抛异常也不越界", () => {
  assert.equal(readFontCoverage(new Uint8Array(0)), null);
  assert.equal(readFontCoverage(new Uint8Array(8)), null);
  assert.equal(readFontCoverage(new Uint8Array(64).fill(0xff)), null);
  // 截到表目录之后、cmap 数据之前：`offset + length > byteLength` 必须被拒绝。
  // （截到 1/3 是**不充分**的测试——cmap 通常在文件前部，仍能正常解析。）
  assert.equal(readFontCoverage(latinBytes.subarray(0, 200)), null, "cmap 被截断时必须判为无法解析");
  // 头部声明了 4096 张表但文件很小：必须拒绝而不是死循环/越界
  const bogus = new Uint8Array(32);
  new DataView(bogus.buffer).setUint32(0, 0x00010000);
  new DataView(bogus.buffer).setUint16(4, 4096);
  assert.equal(readFontCoverage(bogus), null);
});
