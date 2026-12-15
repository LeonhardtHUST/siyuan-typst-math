import test from "node:test";
import assert from "node:assert/strict";
import { foldGroups, gutterLines } from "../../src/editor/ide-gutter.ts";
import { bracketPairs } from "../../src/editor/assistance.ts";
import { tokenizeMathSource } from "../../src/editor/math-language.ts";

test("a multiline fraction owns one number control, including when folded inside a Typst wrapper", () => {
  const source = "\\t{ x &= frac(\n a,\n b\n) /* <eq:first> */ \\\ny &= 2 \\\nz &= 3 }";
  const pairs = bracketPairs(tokenizeMathSource(source, "typst"));
  pairs.delete(source.indexOf("{")); // The host wrapper is not foldable.
  const start = source.indexOf("(");
  const { lines, active } = gutterLines(source, pairs, true, source.indexOf("y"));
  assert.deepEqual(lines[0].folds, [start]);
  assert.deepEqual(lines.map(line => line.row), [undefined, undefined, undefined, 0, 1, 2]);
  assert.equal(active, lines[4]);
  const folded = gutterLines(source, pairs, true, 0, new Set([start]));
  assert.equal(folded.lines[0].label, "eq:first");
  assert.deepEqual(folded.lines.map(line => line.row), [0, undefined, undefined, undefined, 1, 2]);
});

test("the caret disambiguates equations sharing one source line", () => {
  const text = "x \\ y /* <eq:b> */ \\ z";
  const get = caret => gutterLines(text, new Map(), true, caret).lines[0];
  assert.equal(get(0).row, 0);
  assert.equal(get(5).label, "eq:b");
  assert.equal(get(text.length).row, 2);
  assert.equal(gutterLines(text, new Map(), false, 0).lines[0].row, undefined);
});

test("plain block numbering follows the final content, ignoring empty lines", () => {
  const { lines } = gutterLines("x\n+ y\n", new Map(), true, 0, new Set(), "eq:sum");
  assert.equal(lines[1].label, "eq:sum");
  assert.equal(lines[2].row, undefined);
});

test("folding accepts multiline pairs or at least 24 Unicode code points inside a pair", () => {
  const groups = value => [...foldGroups(value, bracketPairs(tokenizeMathSource(value, "typst"))).values()];
  assert.deepEqual(groups("x^(2) + y_(i) + (x + 1)"), []);
  assert.deepEqual(groups("(" + "𝛼".repeat(23) + ")"), []);
  assert.deepEqual(groups("(" + "𝛼".repeat(24) + ")"), [[0]]);
  assert.deepEqual(groups("[a\nb]"), [[0]]);
  const nested = "[(" + "x".repeat(24) + ")]";
  const second = "{" + "y".repeat(24) + "}";
  assert.deepEqual(groups(nested + " + " + second), [[0, nested.length + 3]]);
  assert.deepEqual(groups("[\n  " + nested + "\n]"), [[0], [4]]);
});
