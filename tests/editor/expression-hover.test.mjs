import assert from "node:assert/strict";
import test from "node:test";
import { expressionAt } from "../../src/editor/expression-range.ts";
import { markedExpression, locatePaint, locateMathMl, paintBounds } from "../../src/editor/expression-hover.ts";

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

test("fraction probes keep grouping parentheses outside the mark, including nested operands", () => {
  const marker = part => '#text(fill: rgb("#1a7bc3"), $' + part + '$)';
  const top = "e^(-x v)(cos x + v sin x)";
  const bottom = "x(v^2+1) + 2v";
  for (const slash of ["/", " / "]) {
    const source = "lim_(v arrow +infinity) -(" + top + ")" + slash + "(" + bottom + ")";
    for (const operand of [top, bottom]) {
      const group = "(" + operand + ")";
      const start = source.indexOf(group);
      const range = expressionAt(source, start);
      assert.equal(source.slice(range.from, range.to), group);
      assert.equal(markedExpression(source, range.from, range.to), source.replace(group, "(" + marker(operand) + ")"));
    }
    const fraction = "(" + top + ")" + slash + "(" + bottom + ")";
    const range = expressionAt(source, source.indexOf("/"));
    assert.equal(markedExpression(source, range.from, range.to), source.replace(fraction, marker(fraction)));
  }
  assert.equal(markedExpression("(a+b) + c", 0, 5), marker("(a+b)") + " + c");
});

test("an adjacent parenthesis or bracket cannot call the probe's text result", () => {
  for (const [atom, rest] of [["I_2", "(v, x)"], ["e^(-x v)", "(cos x + v sin x)"], ["2", "[v]"]]) {
    assert.equal(markedExpression(atom + rest, 0, atom.length), markedExpression(atom, 0, atom.length) + " " + rest);
  }
});

test("an outline-free space uses its neighbors without spanning different rows", t => {
  const previous = globalThis.DOMRect;
  t.after(() => {
    if (previous) globalThis.DOMRect = previous;
    else delete globalThis.DOMRect;
  });
  globalThis.DOMRect = class {
    constructor(x, y, width, height) { Object.assign(this, { x, y, width, height }); }
  };
  const glyph = (left, top, width) => ({
    getBoundingClientRect: () => ({ left, top, right: left + width, bottom: top + 10, height: 10, width }),
  });
  const space = glyph(0, 0, 0);
  const row = right => ({ querySelectorAll: () => [glyph(5, 20, 9), space, right] });
  assert.deepEqual(paintBounds(row(glyph(19, 20, 8)), [space], "space"), [new DOMRect(14, 20, 5, 10)]);
  assert.deepEqual(paintBounds(row(glyph(19, 45, 8)), [space], "space"), []);
});
