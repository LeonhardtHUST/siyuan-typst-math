import test from "node:test";
import assert from "node:assert/strict";
import { bracketPairs, compilerIssues } from "../../src/editor/assistance.ts";
import { tokenizeMathSource } from "../../src/editor/math-language.ts";

test("folding and rainbow pairs ignore quoted and commented brackets", () => {
  const text = 'frac("(", [a + b]) // (';
  const pairs = bracketPairs(tokenizeMathSource(text, "typst"));
  assert.equal(pairs.size, 2);
  assert.deepEqual(pairs.get(4), { end: text.indexOf(")"), depth: 0 });
  assert.deepEqual(pairs.get(text.indexOf("[")), { end: text.indexOf("]"), depth: 1 });
  assert.equal(bracketPairs(tokenizeMathSource("(a]", "typst")).size, 0);
});

test("compiler diagnostics land inside the wrapper at UTF-16 boundaries", () => {
  const body = "𝛼\n𝛽 + x";
  const source = "\\t{" + body + "}";
  const issues = compilerIssues(body, 3, [
    { origin: "template", userRange: "1:1", message: "template error" },
    { origin: "user", userRange: "1:1", severity: "info", message: "alpha" },
    { origin: "user", userRange: "2:5-2:6", severity: "error", message: "x" },
  ]);
  assert.deepEqual(issues.map(i => [source.slice(i.start,i.end), i.severity]), [["𝛼", "info"], ["x", "error"]]);
});

test("offer a unique name correction only for errors outside text", () => {
  const diagnostic = { origin: "user", severity: "error", userRange: "1:1-1:9", message: "unknown variable: infintiy" };
  assert.equal(compilerIssues("infintiy", 0, [diagnostic])[0].fix, "infinity");
  assert.equal(compilerIssues('"infintiy"', 0, [{ ...diagnostic, userRange: "1:2-1:10" }])[0].fix, undefined);
  assert.equal(compilerIssues("infintiy", 0, [{ ...diagnostic, severity: "warning" }])[0].fix, undefined);
});
