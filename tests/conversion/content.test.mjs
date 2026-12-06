import assert from "node:assert/strict";
import test from "node:test";
import { normalizeMathContent } from "../../src/features/conversion/content.ts";

test("去掉成对的外层引号（宿主怪癖防御）", () => {
  assert.equal(normalizeMathContent('"\\frac{1}{2}"'), "\\frac{1}{2}");
  assert.equal(normalizeMathContent('" frac(1, 2) "'), " frac(1, 2) ");
});

test("不误伤：内层还有引号时不剥（用户可能真的写了字符串）", () => {
  const source = '"a" + "b"';
  assert.equal(normalizeMathContent(source), source);
  assert.equal(normalizeMathContent('"say \\"hi\\""'), '"say \\"hi\\""');
});

test("普通内容原样返回", () => {
  for (const value of ["a + b", "", '"', '""', 'x " y', "frac(1, 2)"]) {
    assert.equal(normalizeMathContent(value), value, JSON.stringify(value));
  }
  assert.equal(normalizeMathContent(null), "");
  assert.equal(normalizeMathContent(undefined), "");
});

test("N1：合法字符串公式不得被改写（归一化只用于比较，不用于取源/写回）", () => {
  // `"abc"` 与 `"中文"` 都是合法的 Typst 字符串公式：
  // 若把归一化结果拿去写回，就会丢引号、静默写坏用户数据。
  for (const source of ['"abc"', '"中文"', '"a + b"']) {
    const stripped = normalizeMathContent(source);
    assert.notEqual(stripped, source, "归一化本身会剥外层引号（用于比较）");
    assert.equal(stripped, source.slice(1, -1), "只剥一层，且只在比较时使用");
  }
});

test("比较语义：带引号与不带引号视为同一内容（因此 stale/verify 不会误判）", () => {
  assert.equal(normalizeMathContent('"\\frac{1}{2}"'), normalizeMathContent("\\frac{1}{2}"));
});
