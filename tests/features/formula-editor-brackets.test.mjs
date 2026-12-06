import assert from "node:assert/strict";
import test from "node:test";
import { findMatchingBracket, wrapSelection } from "../../src/features/formula-editor/brackets.ts";

const pairText = (source, caret) => {
  const pair = findMatchingBracket(source, caret);
  return pair.matched ? source.slice(pair.from, pair.to + 1) : null;
};

test("匹配：光标在括号后 / 前都能配对", () => {
  assert.equal(pairText("frac(1, 2)", 5), "(1, 2)");
  assert.equal(pairText("frac(1, 2)", 10), "(1, 2)");
  assert.equal(pairText("a[1]", 2), "[1]");
  assert.equal(pairText("{x}", 1), "{x}");
});

test("匹配：嵌套与跨层", () => {
  assert.equal(pairText("f(g(x), h(y))", 2), "(g(x), h(y))");
  assert.equal(pairText("f(g(x), h(y))", 4), "(x)");
});

test("匹配：字符串与注释里的括号不参与", () => {
  assert.equal(findMatchingBracket('"("', 1).matched, false, "字符串里的左括号不应配对");
  const inComment = findMatchingBracket("// ( x", 4);
  assert.equal(inComment.matched, false, "行注释里的括号不参与");
  const block = findMatchingBracket("/* ( */ x", 4);
  assert.equal(block.matched, false, "块注释里的括号不参与");
});

test("匹配：未闭合 / 不匹配 / 越界都返回 matched=false 且不跑飞", () => {
  assert.equal(findMatchingBracket("frac(1, 2", 5).matched, false);
  assert.equal(findMatchingBracket("(1]", 1).matched, false, "类型不匹配不应算配对");
  assert.equal(findMatchingBracket("abc", -1).matched, false);
  assert.equal(findMatchingBracket("abc", 99).matched, false);
  assert.equal(findMatchingBracket("", 0).matched, false);
});

test("mixed delimiters reject crossed pairs and ignore delimiters inside nested comments", () => {
  for (let caret = 0; caret <= 4; caret += 1) {
    assert.equal(findMatchingBracket("([)]", caret).matched, false);
  }
  assert.equal(pairText("([{}])", 1), "([{}])");
  assert.equal(pairText("[) {x}", 4), "{x}");
  assert.equal(pairText("(/* /* nested */ ) */ x)", 1), "(/* /* nested */ ) */ x)");
  assert.equal(pairText("(/* unclosed /* ) */", 1), null);
});

test("包裹选区：结果区间指向原内容，且只动选区", () => {
  const wrapped = wrapSelection("x + y", 4, 5, "(", ")");
  assert.equal(wrapped.text, "x + (y)");
  assert.deepEqual([wrapped.selectionFrom, wrapped.selectionTo], [5, 6]);
  assert.equal("x + y".slice(4, 5), "y");
});

test("包裹选区：非法参数返回 null", () => {
  for (const args of [[-1, 2], [3, 1], [0, 99], [0.5, 2]]) {
    assert.equal(wrapSelection("abc", args[0], args[1], "(", ")"), null, JSON.stringify(args));
  }
  assert.equal(wrapSelection("abc", 0, 1, "", ")"), null);
});
