import test from "node:test";
import assert from "node:assert/strict";
import { expressionAt } from "../../src/editor/expression-range.ts";

function check(source, target, expected, from = 0) {
  const at = source.indexOf(target, from);
  const start = source.lastIndexOf(expected, at);
  assert.ok(at >= 0 && start >= 0);
  for (let offset = at; offset < at + target.length; offset++) {
    if (!source[offset].trim()) continue;
    assert.deepEqual(expressionAt(source, offset), { from: start, to: start + expected.length }, source + " @ " + offset);
  }
}

test("aligned derivation keeps each I_2 independent of its coefficient, arrow and previous row", () => {
  const source = String.raw`&= -e^(-x v) ln(v^2+1) + 2I_2 \ \

arrow.r.double I_2 &= 1/2 e^(-x v) ln(v^2+1) + x/2 integral ln(v^2+1) e^(-x v) dif v`;
  check(source, "I_2", "I_2");
  check(source, "I_2", "I_2", source.indexOf("arrow"));
  check(source, "arrow.r.double", "arrow.r.double");
  check(source, "integral", "integral ln(v^2+1) e^(-x v) dif v");
  check(source, "dif", "dif v");
  for (const m of source.matchAll(/[&\\]/g)) assert.equal(expressionAt(source, m.index), null);
});

test("scripts stay attached, including grouped exponents and limits", () => {
  check("x_1^(a+b) + y", "x_1^(a+b)", "x_1^(a+b)");
  check("a + e^(-x v) dif v", "e^(-x v)", "e^(-x v)");
  check("sum_(k=0)^n a_k + z", "sum_(k=0)^n", "sum_(k=0)^n a_k");
  check("sum_(k=0)^n a_k + z", "a_k", "a_k");
});

test("large operators include factors through the next term, relation or line", () => {
  const body = "integral_0^1 (2v e^(-x v))/(v^2+1) dif v";
  for (const boundary of [" + y", " - z", " &= x", " \\ x", "\nnext", " // tail", ", y", "; y"]) {
    check("x/2 " + body + boundary, "integral", body);
  }
  check("frac(sum_i x_i, n)", "sum", "sum_i x_i");
  check("sum_i (a_i + b_i) = z", "sum", "sum_i (a_i + b_i)");
  check("integral ln(v^2+1) dif e^(-x v) + x", "dif", "dif e^(-x v)");
  check("integral e^(-x v) dif ln(v^2+1) + x", "dif", "dif ln(v^2+1)");
});
