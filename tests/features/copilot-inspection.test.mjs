import assert from "node:assert/strict";
import test from "node:test";
import { createFormulaService } from "../../src/features/copilot/service.ts";

const id = n => "20261214103000-" + String(n).padStart(7, "0");
const doc = id(0);
const math = (n, Data, label) => ({
  Type: "NodeMathBlock", ID: id(n),
  Properties: label === undefined ? {} : { "custom-typst-equation-label": label },
  Children: [{ Type: "NodeMathBlockContent", Data }],
});
const inline = source => ({ Type: "NodeTextMark", TextMarkType: "inline-math", TextMarkInlineMathContent: source });
const native = target => ({
  Type: "NodeTextMark", TextMarkType: "block-ref", TextMarkBlockRefSubtype: "s",
  TextMarkTextContent: "Typst", TextMarkBlockRefID: id(target),
});
const paragraph = (n, Children, label) => ({
  Type: "NodeParagraph", ID: id(n), Children,
  Properties: label === undefined ? {} : { "custom-typst-equation-ref": label },
});
function reader(Children) {
  return createFormulaService({
    root: async () => doc,
    settings: async () => ({ globalMode: "katex-first", typstPreferences: { infinity: "oo" } }),
    tree: async () => ({ Type: "NodeDocument", ID: doc, Children }),
    post: () => { throw new Error("unexpected mutation"); },
  });
}

test("preview tools honor wrappers, current engine, alias preferences, and the selected inline occurrence", async () => {
  const blockId = id(1);
  const call = reader([paragraph(1, [inline("\\infty"), inline("\\t{a+b}"), inline("\\traw{$a+b$}")])]);
  const convert = args => call("formula_convert", { blockId, ...args });
  const format = args => call("formula_format", { blockId, ...args });
  const typst = await convert();
  assert.equal(typst.target, "\\t{oo}");
  assert.equal(typst.direction, "latex-to-typst");
  assert.equal(typst.applied, false);
  assert.equal((await convert({ slot: 1 })).direction, "typst-to-latex");
  assert.equal((await convert({ slot: 2 })).status, "refused");
  assert.equal((await format()).status, "refused");
  assert.equal((await format({ slot: 2 })).status, "refused");
  const formatted = await format({ slot: 1 });
  assert.equal(formatted.status, "formatted");
  assert.equal(formatted.target, "\\t{a + b}");
  assert.equal(formatted.revision, (await call("formula_context", { blockId })).rows[1].revision);
  assert.equal((await format({ slot: 1, spaces: false })).status, "unchanged");
  assert.equal((await format({ slot: 1, lines: "true" })).error, "invalid-arguments");
  assert.equal((await convert({ slot: -1 })).error, "invalid-arguments");
  assert.equal((await convert({ slot: 3 })).error, "missing-or-oversize");
});

test("references resolve an exact local label or target and page through individual native references", async () => {
  const call = reader([math(1, "x", "eq:x"), paragraph(2, [native(1), native(1)], "eq:x"), math(3, "y")]);
  const lookup = args => call("formula_references", args);
  const first = await lookup({ documentId: doc, label: "eq:x", limit: 1 });
  assert.equal(first.reference, '((' + id(1) + ' "式"))');
  assert.equal(first.number, "(1)");
  assert.equal(first.total, 3);
  assert.deepEqual(first.backlinks, [{ kind: "label", blockId: id(2) }]);
  const second = await lookup({ blockId: id(1), offset: first.nextOffset });
  assert.deepEqual(second.backlinks, [0, 1].map(slot => ({ kind: "native", blockId: id(2), slot })));
  assert.equal(second.nextOffset, null);
  assert.equal((await lookup({ documentId: doc })).error, "invalid-arguments");
  assert.equal((await lookup({ blockId: id(1), label: "eq:y" })).error, "missing-target");
  assert.equal((await lookup({ blockId: id(3) })).error, "unnumbered-target");
});

test("audit reports local invalid, duplicate, missing and ambiguous references without assuming absent IDs are broken", async () => {
  const call = reader([
    math(1, "x", "eq:x"), math(2, "y", "eq:x"), math(3, "z", "bad"), math(4, "a"),
    paragraph(5, [native(4), native(99)], "eq:missing"), paragraph(6, [], "eq:x"),
    paragraph(7, [], "bad"), paragraph(8, [], id(99) + "#eq:external"),
  ]);
  const first = await call("formula_audit", { documentId: doc, limit: 2 });
  assert.equal(first.total, 7);
  const rest = await call("formula_audit", { documentId: doc, offset: first.nextOffset });
  const issues = [...first.issues, ...rest.issues];
  assert.deepEqual(issues.map(item => item.kind), ["invalid-label", "invalid-reference", "duplicate-label",
    "duplicate-label", "missing-reference", "ambiguous-reference", "unnumbered-target"]);
  assert.equal(issues.at(-1).targetBlockId, id(4));
  assert.equal((await call("formula_references", { blockId: id(1) })).error, "duplicate-label");
  assert.equal((await call("formula_audit", { documentId: doc, limit: 21 })).error, "invalid-arguments");
  for (const tool of ["formula_format", "formula_convert", "formula_references", "formula_audit"]) {
    const args = tool === "formula_audit" ? { documentId: doc } : { blockId: id(1) };
    assert.equal((await call(tool, { ...args, apply: true })).error, "invalid-arguments");
  }
});
