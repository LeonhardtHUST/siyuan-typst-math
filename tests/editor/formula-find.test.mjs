import test from "node:test";
import assert from "node:assert/strict";
import { formulaMatches, formulaReplacement, installFormulaFind } from "../../src/editor/formula-find.ts";

const plain = { matchCase: false, wholeWord: false, regex: false };
const regex = { ...plain, regex: true };
const find = (value, key, options = plain) => formulaMatches(value, key, options).map(hit => hit.index);

test("find treats Typst and TeX punctuation literally and returns textarea offsets", () => {
  assert.deepEqual(find("𝛼A.B + a.b + acb", "a.b"), [2, 8]);
  assert.deepEqual(find("𝛼A.B + a.b + acb", "a.b", { ...plain, matchCase: true }), [8]);
  assert.deepEqual(find("\\frac{x} + \\frac{x}", "\\frac{x}"), [0, 11]);
  assert.deepEqual(find("[[.*]]", "[.*]"), [1]);
  assert.deepEqual(find("hello", ""), []);
  assert.deepEqual(find("xx x x_x x0 X x́ 中x x", "x", { ...plain, wholeWord: true }), [3, 12, 20]);
});

test("regular expressions allow multi-line and zero-length matches and reject incomplete expressions", () => {
  assert.deepEqual(find("a\nb\nc", "^.", regex), [0, 2, 4]);
  assert.deepEqual(find("a\nb\nc", "a\\nb", regex), [0]);
  assert.deepEqual(find("𝛼β", "(?=.)", regex), [0, 2]);
  assert.throws(() => find("x", "(", regex), SyntaxError);
  assert.deepEqual(find("yxx xx yy yyy", "xx|yy", { ...regex, wholeWord: true }), [4, 7]);
});

test("replacement plans preserve surrounding text and support literal dollars, named and numbered groups", () => {
  const source = "a x1 + x2 b";
  const hits = formulaMatches(source, "(?<base>x)([0-9])", regex);
  assert.deepEqual(formulaReplacement([hits[1]], "$<base>_$2", true), { from: 7, to: 9, text: "x_2" });
  assert.deepEqual(formulaReplacement(hits, "$1_$2", true), { from: 2, to: 9, text: "x_1 + x_2" });
  assert.deepEqual(formulaReplacement(hits, "$$ $&\\n", true), { from: 2, to: 9, text: "$ x1\n + $ x2\n" });
  assert.deepEqual(formulaReplacement(hits, "$1\\n", false), { from: 2, to: 9, text: "$1\\n + $1\\n" });
  assert.deepEqual(formulaReplacement(hits, "", true), { from: 2, to: 9, text: " + " });
  const empty = formulaMatches("α\nβ", "^", regex);
  assert.deepEqual(formulaReplacement(empty, "* ", true), { from: 0, to: 2, text: "* α\n* " });
});

test("find cannot resurrect a disposed or detached editor", () => {
  const box = { isConnected: false };
  const panel = { contains: () => true };
  const handle = installFormulaFind(panel, box);
  handle.open(true);
  assert.equal(handle.close(), false);
  handle.dispose();
  box.isConnected = true;
  handle.open(false);
  assert.equal(handle.close(), false);
});
