import assert from "node:assert/strict";
import test from "node:test";
import {
  buildFontStack,
  classifyChar,
  coversChar,
  describeFontBudget,
  findMissingGlyphs,
  fontStackFingerprint,
} from "../../src/features/fonts/stack.ts";

const face = (family, codepoints, extra = {}) => ({
  family,
  digest: `digest-${family}`,
  sizeBytes: 1000,
  license: "OFL-1.1",
  codepoints: new Set(codepoints),
  ...extra,
});

test("字体栈：主字体在前、回退在后，去重且保持首次出现顺序", () => {
  const stack = buildFontStack("math", ["Libertinus Serif", "Noto Serif CJK SC"], ["Noto Serif CJK SC", "  ", "Fallback"]);
  assert.deepEqual(stack.families, ["Libertinus Serif", "Noto Serif CJK SC", "Fallback"]);
  assert.equal(stack.role, "math");
});

test("字符分类：拉丁 / CJK / 符号 / 空白", () => {
  assert.equal(classifyChar("A"), "latin");
  assert.equal(classifyChar("é"), "latin");
  assert.equal(classifyChar("中"), "cjk");
  assert.equal(classifyChar("酉"), "cjk");
  assert.equal(classifyChar("+"), "symbol");
  assert.equal(classifyChar("∑"), "symbol");
  assert.equal(classifyChar(" "), "space");
});

test("覆盖判定：没给 codepoints 时视为未覆盖", () => {
  assert.equal(coversChar(face("A", [0x41]), "A"), true);
  assert.equal(coversChar(face("A", [0x41]), "B"), false);
  assert.equal(coversChar({ family: "X", digest: "d", sizeBytes: 1 }, "A"), false);
});

test("缺字提示：只报非空白、去重、行列按码点计（含 CJK 混排）", () => {
  const latin = face("Latin", [0x41, 0x42, 0x2b]); // A B +
  const cjk = face("CJK", [0x4e2d, 0x9608]); // 中 阈
  const text = "A中B\n+阈酉"; // 酉 (0x9149) 无人覆盖
  const missing = findMissingGlyphs(text, [latin, cjk]);
  assert.deepEqual(missing.map((entry) => entry.char), ["酉"]);
  assert.equal(missing[0].line, 2);
  assert.equal(missing[0].column, 3, "第二行第三列（码点计）");
});

test("缺字提示：空白不报，重复字符只报一次", () => {
  const missing = findMissingGlyphs("  \n\n酉 酉 酉", [face("Latin", [0x41])]);
  assert.equal(missing.length, 1);
  assert.equal(missing[0].char, "酉");
});

test("字体栈指纹：切字体/换字体内容都会变，顺序敏感", () => {
  const stack = buildFontStack("math", ["A", "B"], []);
  const faces = [face("A", [0x41]), face("B", [0x42])];
  const base = fontStackFingerprint(stack, faces);
  assert.equal(base, fontStackFingerprint(stack, faces), "同样输入必须稳定");

  const swapped = buildFontStack("math", ["B", "A"], []);
  assert.notEqual(base, fontStackFingerprint(swapped, faces), "顺序变了指纹必须变");

  const changedDigest = [face("A", [0x41], { digest: "other" }), face("B", [0x42])];
  assert.notEqual(base, fontStackFingerprint(stack, changedDigest), "字体内容变了指纹必须变");

  const missing = fontStackFingerprint(stack, [face("A", [0x41])]);
  assert.match(missing, /B:missing/, "缺失的家族要在指纹里明确标出来");
});

test("资源预算与许可提示", () => {
  const faces = [
    face("A", [0x41], { sizeBytes: 600 }),
    face("B", [0x42], { sizeBytes: 600, license: "" }),
  ];
  const budget = describeFontBudget(faces, 1000);
  assert.equal(budget.count, 2);
  assert.equal(budget.totalBytes, 1200);
  assert.equal(budget.exceeded, true);
  assert.deepEqual(budget.missingLicense, ["B"]);

  const ok = describeFontBudget(faces, 5000);
  assert.equal(ok.exceeded, false);
  // 没给上限时不判超限（避免把 0 当成"零预算"误报）
  assert.equal(describeFontBudget(faces, 0).exceeded, false);
});
