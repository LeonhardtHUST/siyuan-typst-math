import test from "node:test";
import assert from "node:assert/strict";
import { formatReference, isReferenceTemplate } from "../../src/features/equation-reference/template.ts";
import { isEquationAnchor } from "../../src/features/equation-reference/outline.ts";

test("reference fields are plain text and preserve the numbering style", () => {
  for (const [number,bare] of [["(1.2)","1.2"],["(ⅲ)","ⅲ"],["(Ⅳ)","Ⅳ"],["㊿","50"],["〔51〕","51"]]) {
    assert.equal(formatReference("式 {number}", number, "eq:x"), "式 " + number);
    assert.equal(formatReference("见图 [{value}] {label}", number, "eq:x"), "见图 [" + bare + "] eq:x");
    assert.equal(formatReference("Eq.\u00a0{number}", number, "eq:x"), "Eq.\u00a0" + number);
  }
  assert.equal(formatReference("<{number}> {label}", "(1)", "{value}"), "<(1)> {value}");
  for (const invalid of [null, 1, "", "式", "{number}{number}", "{number}{value}", "{foo}{number}",
    "{label}", "{{value}}", "{value}\n", "x".repeat(115)+"{value}"]) {
    assert.equal(isReferenceTemplate(invalid), false);
    assert.equal(formatReference(invalid, "(1)", ""), null);
  }
  for (const value of ["式","公式","Typst","Eq.","参见式 {number}","[{value}]"]) assert.ok(isEquationAnchor(value));
  assert.equal(isEquationAnchor("普通块引用"), false);
});
