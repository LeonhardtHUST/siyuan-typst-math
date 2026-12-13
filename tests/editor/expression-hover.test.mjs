import assert from "node:assert/strict";
import test from "node:test";
import { expressionAt } from "../../src/editor/expression-range.ts";
import { markedExpression, locatePaint, locateMathMl } from "../../src/editor/expression-hover.ts";

function hovered(text, pos) {
  const range = expressionAt(text, pos);
  return range && text.slice(range.from, range.to);
}

test("hover follows nested calls, matching delimiters and operator scope", () => {
  const text = "frac(x_1, sqrt(y + z)) + sin(x)";
  assert.equal(hovered(text, 0), "frac(x_1, sqrt(y + z))");
  assert.equal(hovered(text, text.indexOf(")")), "sqrt(y + z)");
  assert.equal(hovered(text, text.indexOf(")") + 1), "frac(x_1, sqrt(y + z))");
  assert.equal(hovered(text, text.indexOf("+")), "y + z");
  assert.equal(hovered(text, text.indexOf("_")), "x_1");
  assert.equal(hovered(text, text.indexOf("sin")), "sin(x)");
  assert.equal(hovered(text, text.indexOf(" ")), null);
  assert.equal(hovered("sqrt(", 0), null);
  assert.equal(hovered("x // comment", 6), null);
});

test("marker targets only the chosen occurrence and avoids color collisions", () => {
  assert.equal(markedExpression("x + x", 4, 5), 'x + #text(fill: rgb("#1a7bc3"), $x$)');
  assert.equal(markedExpression('x + rgb("#1A7BC3")', 0, 1), null);
});

test("paint mapping includes fraction bars and repeated symbols, rejects divergent layouts", () => {
  const svg = (...items) => ({ querySelectorAll: () => items });
  const glyph = (fill) => ({ localName: "use", closest: () => ({ getAttribute: () => fill }) });
  const rule = { localName: "path", getAttribute: key => key === "stroke" ? "#1a7bc3" : "none" };
  const probe = svg(glyph("#000"), glyph("#1a7bc3"), rule);
  const actual = [glyph("#000"), glyph("#000"), { localName: "path" }];
  assert.deepEqual(locatePaint(probe, svg(...actual)), actual.slice(1));
  assert.deepEqual(locatePaint(probe, svg(actual[0])), []);
  assert.deepEqual(locatePaint(probe, svg(...actual.reverse())), []);
});

test("base hover includes attached scripts from both the base and script", () => {
  assert.equal(hovered("x_1^(a+b) + y", 0), "x_1^(a+b)");
  assert.equal(hovered("x_1^(a+b) + y", 5), "x_1^(a+b)");
  assert.equal(hovered("sqrt(x)^2 + y", 0), "sqrt(x)^2");
});

test("MathML follows an atom to the corresponding fraction subtree", () => {
  const number = { localName: "mn", textContent: "918273645", children: [] };
  const fraction = { localName: "mfrac", children: [] };
  const row = (...children) => ({ localName: "mrow", children });
  const x = { localName: "mi", textContent: "x", children: [] };
  assert.equal(locateMathMl(row(x, number), row(x, fraction)), fraction);
  assert.equal(locateMathMl(row(x, number), row(x)), null);
});
