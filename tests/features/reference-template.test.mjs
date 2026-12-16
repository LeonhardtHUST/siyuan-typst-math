import test from "node:test";
import assert from "node:assert/strict";
import { defaultReferenceTemplates, formatReference, formatReferenceParts, isReferenceTemplate, referenceTemplateFor } from "../../src/features/equation-reference/template.ts";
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

  const defaults = defaultReferenceTemplates("式 {number}");
  const ctx = {scope:"notebook", source:["Signals", "Part 1", "Sampling"], document:"Sampling", notebook:"Signals",
    path:"/Signals/Part 1/Sampling", heading:"<b>{value}</b>"};
  const external = referenceTemplateFor(defaults, ctx);
  const display = (template, c = ctx) => formatReference(template, "(5)", "eq:x", c);
  assert.equal(display(external), "Signals › Part 1 › Sampling › 式 (5)");
  assert.deepEqual(formatReferenceParts(external, "(5)", "eq:x", ctx).map(part => part.kind),
    ["source","separator","source","separator","source","separator","text","number"]);
  assert.equal(display("{sourcePath}式 {number}"), "Signals/Part 1/Sampling/式 (5)");
  assert.equal(display("{sourceTitle}式 {number}"), "《Signals·Part 1·Sampling》式 (5)");
  assert.equal(display("{notebook}/{document} {heading} {path} {label} [{value}]"),
    "Signals/Sampling <b>{value}</b> /Signals/Part 1/Sampling eq:x [5]");
  const local = {...ctx, scope:"local"};
  for (const template of [external, "{sourcePath}式 {number}", "{sourceTitle}式 {number}"]) {
    assert.equal(display("见" + template, local), "见式 (5)", "moving to the local document leaves no path delimiters");
  }
  const scoped = {...defaults, documentReferenceTemplate:"{document} [{value}]"};
  assert.equal(display(referenceTemplateFor(scoped, {scope:"document"})), "Sampling [5]");
  assert.equal(referenceTemplateFor(scoped, ctx), external);
  assert.equal(referenceTemplateFor(scoped, local), "式 {number}");
});
