import assert from "node:assert/strict";
import test from "node:test";
import { checkDelimiterBalance } from "../../src/features/formula-editor/syntax.ts";

const messages = (source) => checkDelimiterBalance(source).map((issue) => issue.message);

test("平衡的输入没有问题", () => {
  for (const source of ["x + 1", "frac(1, 2)", "mat(1, 2; 3, 4)", "{a} + [b]", '"a)b"', "// (\n x", "/* ( */ x"]) {
    assert.deepEqual(messages(source), [], source);
  }
});

test("缺少闭合、多余闭合、错配都能报出位置", () => {
  assert.match(messages("frac(1, 2")[0], /第 5 个字符处的 \( 没有闭合/);
  assert.match(messages("x + )")[0], /第 5 个字符处多出 \)/);
  assert.match(messages("(1]")[0], /不匹配/);
});

test("未闭合的字符串与块注释分别报错", () => {
  assert.match(messages('"abc')[0], /字符串没有闭合/);
  assert.match(messages("/* abc")[0], /块注释没有闭合/);
});
