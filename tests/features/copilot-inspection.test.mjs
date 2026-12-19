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

test("line labels share one revision and resolve only matching references", async () => {
  const blockId = id(1);
  const call = reader([
    math(1, String.raw`\t{x /* <eq:first> */ \ y \ z /* <eq:last> alphabetic */}`, "eq:legacy"),
    paragraph(2, [native(1), { ...native(1), TextMarkTextContent: "eq:first" },
      { ...native(1), TextMarkTextContent: "eq:last | 参见式 {number}" },
      { ...native(1), TextMarkTextContent: "eq:missing" }], "eq:last"),
    paragraph(3, [], "eq:first"), math(4, "z"),
  ]);
  const context = await call("formula_context", { documentId: doc, query: "(A)" });
  assert.equal(context.total, 1);
  const [row] = context.rows;
  assert.equal(row.number, null);
  assert.equal(row.label, null);
  assert.equal(row.style, null);
  assert.deepEqual(row.lineNumbers, [
    { line: 0, label: "eq:first", style: "decimal", number: "(1)" },
    { line: 2, label: "eq:last", style: "alphabetic", number: "(A)" },
  ]);
  const lookup = label => call("formula_references", { blockId, ...(label ? { label } : {}) });
  assert.equal((await lookup()).error, "ambiguous-target");
  assert.equal((await lookup("eq:legacy")).error, "missing-target");
  const first = await lookup("eq:first");
  assert.equal(first.line, 0);
  assert.equal(first.reference, '((' + blockId + ' "eq:first"))');
  assert.deepEqual(first.backlinks, [{ kind: "label", blockId: id(3) }, { kind: "native", blockId: id(2), slot: 1 }]);
  const last = await call("formula_references", { documentId: doc, label: "eq:last" });
  assert.equal(last.line, 2);
  assert.equal(last.number, "(A)");
  assert.deepEqual(last.backlinks, [{ kind: "label", blockId: id(2) }, { kind: "native", blockId: id(2), slot: 2 }]);
  const audit = await call("formula_audit", { documentId: doc });
  assert.deepEqual(audit.issues.map(i => [i.kind, i.slot]), [["ambiguous-reference", 0], ["missing-reference", 3]]);
  for (const apply of [false, true]) {
    assert.equal((await call("formula_number", { documentId: doc, blockId, revision: row.revision, label: "eq:replace", apply })).error,
      "line-numbered-block");
  }
  assert.equal((await call("formula_export", { blockId, format: "svg", includeNumber: true })).error, "line-numbered-block");
  const other = (await call("formula_context", { blockId: id(4) })).rows[0];
  assert.equal((await call("formula_number", { documentId: doc, blockId: id(4), revision: other.revision, label: "eq:last" })).error,
    "duplicate-label");
});

test("duplicate line labels are audited by line and never redirect a native anchor", async () => {
  const call = reader([
    math(1, String.raw`x /* <eq:same> */ \ y /* <eq:same> */`),
    paragraph(2, [{ ...native(1), TextMarkTextContent: "eq:same" }]),
    math(3, "z /* <eq:one> */"), paragraph(4, [native(3)]),
  ]);
  const { issues } = await call("formula_audit", { documentId: doc });
  assert.deepEqual(issues.map(i => [i.kind, i.line]), [["duplicate-label", 0], ["duplicate-label", 1], ["ambiguous-reference", undefined]]);
  assert.equal((await call("formula_references", { blockId: id(1), label: "eq:same" })).error, "duplicate-label");
  const single = await call("formula_references", { blockId: id(3) });
  assert.equal(single.total, 1);
  assert.equal(single.number, "(3)");
});

test("renaming an ordinary label affects explicit anchors, clearing it also affects generic anchors", async () => {
  const blockId = id(1);
  const call = reader([math(1, "x", "eq:x"), paragraph(2, [native(1), { ...native(1), TextMarkTextContent: "eq:x" }], "eq:x")]);
  const { revision } = (await call("formula_context", { blockId })).rows[0];
  const preview = label => call("formula_number", { documentId: doc, blockId, revision, label });
  const renamed = await preview("eq:y");
  assert.equal(renamed.affectedReferences, 2);
  assert.equal(renamed.referenceReview.localReferences, 3);
  assert.deepEqual(renamed.referenceReview.before, ["eq:x"]);
  assert.deepEqual(renamed.referenceReview.after, ["eq:y"]);
  assert.deepEqual((await preview("")).referenceReview.after, []);
  assert.equal((await preview("")).affectedReferences, 3);
});

test("document analysis follows a specific definition across blocks and shares editor tools without writes", async () => {
  const call = reader([
    math(1, "\\t{f(x) := x + infinity}"),
    paragraph(2, [inline("f(x)"), inline("\\t{f(z)}"), inline("\\t{f}")]),
    math(3, "\\t{f(y) := y + infinity}"), math(4, "\\t{f(2)}"),
  ]);
  const documentId = doc;
  const outline = await call("formula_outline", { documentId, query: "f", kind: "function" });
  assert.equal(outline.total, 1);
  const [f] = outline.symbols;
  assert.deepEqual([f.definitions, f.calls, f.references], [2, 2, 1]);
  assert.equal(f.firstDefinition.blockId, id(1));
  const trace = args => call("formula_trace", args);
  const first = await trace({ documentId, name: "f", role: "call", limit: 1 });
  assert.equal(first.nextOffset, 1);
  assert.equal(first.occurrences[0].definition.blockId, id(1));
  assert.equal(first.occurrences[0].column, 4);
  assert.equal(first.occurrences[0].source, undefined);
  const next = await trace({ documentId, name: "f", role: "call", offset: first.nextOffset });
  assert.equal(next.occurrences[0].definition.blockId, id(3));
  const bound = await trace({ blockId: id(2), slot: 1, position: 3 });
  assert.deepEqual(bound.occurrences.map(hit => hit.role), ["definition", "call", "reference"]);
  assert.equal((await trace({ blockId: id(2), position: 0 })).error, "unsupported-engine");
  assert.equal((await trace({ documentId, position: 0 })).error, "invalid-arguments");
  assert.equal((await trace({ blockId: id(2), slot: 1, position: 4 })).error, "missing-target");
  assert.equal((await trace({ documentId, name: "f", role: "unknown" })).error, "invalid-arguments");
  const usage = await call("formula_usage", { documentId, limit: 1 });
  assert.equal(usage.counts.infinity, 2);
  assert.equal(usage.skipped, 1);
  assert.equal(usage.nextOffset, 1);
  assert.equal(usage.changes[0].target, "\\t{f(x) := x + oo}");
  const target = { blockId: id(2), slot: 1 };
  const mixed = await call("formula_context", {blockId:id(2)});
  assert.match(mixed.typstEditing.join(" "), /W_T \(0\)/);
  assert.equal((await call("formula_context", {blockId:id(2),limit:1})).typstEditing, undefined);
  assert.equal((await call("formula_context", {})).typstEditing, undefined);
  const raw = await reader([math(1,"\\traw{#let x = 1}")])("formula_context", {documentId});
  assert.match(raw.typstEditing.join(" "), /traw/);
  assert.doesNotMatch(raw.typstEditing.join(" "), /W_T/);
  const source = String.raw`\t{W_T(0) + x^n(y) + X_α[k] + W_"T"(0)}`;
  const {issues} = await call("formula_check", {...target, source});
  let corrected = source;
  for (const {start,end,fix} of issues.reverse()) corrected = corrected.slice(0,start)+fix+corrected.slice(end);
  assert.equal(corrected, String.raw`\t{W_T (0) + x^n (y) + X_α [k] + W_"T" (0)}`);
  const safe = String.raw`\t{W_T (0) + W_(T)(0) + W_(T(0)) + x^2(y) + W_0(0) + W_sqrt(x) + W_frac(a,b)
    + "W_T(x)" + #text[W_T(x)] + W\_T(x) /* W_T(x) */}`;
  assert.deepEqual((await call("formula_check", {...target,source:safe})).issues, []);
  const diagnostics = await call("formula_check", { ...target, source: "\\t{\\infty}" });
  assert.equal(diagnostics.issues[0].start, 3);
  assert.equal(diagnostics.issues[0].fix, "infinity");
  assert.equal((await call("formula_check", { blockId: id(2) })).error, "unsupported-engine");
  const completions = await call("formula_complete", { ...target, source: "\\t{inf}" });
  assert.equal(completions.position, 6);
  assert.ok(completions.matches.some(m => m.from === 3 && m.insertText === "oo"));
  assert.equal((await call("formula_complete", { ...target, position: -1 })).error, "invalid-arguments");
  assert.ok((await call("formula_help", { blockId: id(2), keyword: "\\frac", lang: "en_US" })).help);
  assert.equal((await call("formula_help", { ...target, keyword: "frac", lang: "de" })).error, "invalid-arguments");
});

test("workspace repair binds one occurrence, the exact row and both saved revisions", async () => {
  const documentId = id(10), blockId = id(11), targetBlockId = id(1);
  const old = '((' + id(2) + ' "See {number}"))';
  const mark = () => ({ ...native(2), TextMarkTextContent: "See {number}" });
  const source = paragraph(11, [mark(), mark()]);
  const formula = math(1, "x /* <eq:x> */ \\ y /* <eq:y> */");
  let body = old + " and " + old;
  const original = body;
  let ordinary = true;
  let writes = 0;
  const call = createFormulaService({
    root: async value => value === blockId ? documentId : doc,
    settings: async () => ({ globalMode: "typst-first", typstPreferences: {} }),
    tree: async ID => ({ Type: "NodeDocument", ID, Children: ID === doc ? [formula] : [source] }),
    async post(path, args) {
      if (path === "/api/query/sql") return ordinary ? [{type:"p"}] : [];
      if (path === "/api/block/getBlockKramdown") return {kramdown: body};
      if (path === "/api/block/updateBlock") {
        writes++;
        body = args.data;
        source.Children[1] = { ...native(1), TextMarkTextContent: "eq:y | See {number}" };
        return;
      }
      throw new Error("unexpected operation");
    },
  });
  const base = { documentId, blockId, targetBlockId, kind: "native", slot: 1 };
  const repair = args => call("repair_equation_reference", { ...base, ...args });
  assert.equal((await repair()).error, "ambiguous-target");
  assert.equal((await repair({label:"eq:y",slot:2})).error, "missing-reference");
  assert.equal((await repair({label:"eq:y",slot:-1})).error, "invalid-arguments");
  assert.equal((await repair({label:"eq:y"})).error, "unrelated");
  ordinary = false;
  body = "&frac12; " + original;
  assert.equal((await repair({label:"eq:y"})).error, "unsupported-markdown");
  body = original;
  const preview = await repair({label:"eq:y"});
  assert.equal(preview.applied, false);
  const apply = { label: "eq:y", apply: true, revision: preview.revision };
  assert.equal((await repair({...apply,slot:0})).error, "stale");
  body = "prefix " + original;
  assert.equal((await repair(apply)).error, "stale");
  body = original;
  formula.Children[0].Data = formula.Children[0].Data.replace("y ", "z ");
  assert.equal((await repair(apply)).error, "stale");
  formula.Children[0].Data = formula.Children[0].Data.replace("z ", "y ");
  assert.equal(writes, 0);
  assert.equal((await repair(apply)).applied, true);
  assert.equal(body, old + ' and ((' + targetBlockId + ' "eq:y | See {number}"))');
  assert.equal(writes, 1);
});

test("label repair rejects a changed reference even when Kramdown omits block attributes", async () => {
  const source = paragraph(11, [], "eq:a");
  const key = "custom-typst-equation-ref";
  let writes = 0;
  const call = createFormulaService({
    root: async () => doc,
    settings: async () => ({ globalMode: "typst-first", typstPreferences: {} }),
    tree: async ID => ({ Type: "NodeDocument", ID, Children: [source, math(1, "c", "eq:c")] }),
    async post(path, args) {
      if (path === "/api/block/getBlockKramdown") return { kramdown: "Unchanged prose" };
      if (path === "/api/attr/getBlockAttrs") return { ...source.Properties };
      if (path === "/api/attr/setBlockAttrs") {
        writes++;
        Object.assign(source.Properties, args.attrs);
        return;
      }
      throw new Error("unexpected operation");
    },
  });
  const repair = args => call("repair_equation_reference", {
    documentId: doc, blockId: source.ID, targetBlockId: id(1), kind: "label", ...args,
  });
  const preview = await repair();
  assert.equal(preview.previous, "eq:a");
  source.Properties[key] = "eq:b";
  assert.equal((await repair({ apply: true, revision: preview.revision })).error, "stale");
  assert.equal(source.Properties[key], "eq:b");
  assert.equal(writes, 0);
  const updated = await repair();
  assert.notEqual(updated.revision, preview.revision);
  assert.equal((await repair({ apply: true, revision: updated.revision })).applied, true);
  assert.equal(source.Properties[key], "eq:c");
  assert.equal(writes, 1);
});

test("reference guidance covers new notes and KaTeX, with document-wide issues and block-local counts", async () => {
  const call = reader([math(1, "x", "eq:x"), paragraph(2, [native(1), native(1), native(99)], "eq:x"),
    paragraph(3, [], "eq:missing"), math(4, "z")]);
  const defaults = await call("formula_context", {});
  assert.match(defaults.referenceGuide.join(" "), /resolve_equation_reference/);
  const result = await call("formula_context", { blockId: id(1) });
  assert.equal(result.typstEditing, undefined);
  assert.deepEqual(result.referenceGuide, defaults.referenceGuide);
  assert.equal(result.localIssueCount, 1);
  assert.equal(result.rows[0].localReferences, 3);
  assert.equal((await call("formula_context", { blockId: id(4) })).rows[0].localReferences, 0);
});

test("edit previews flag first and last line labels and preserve the hidden block label", async () => {
  const blockId = id(1);
  const lines = String.raw`x /* <eq:first> */ \ y /* <eq:last> */`;
  for (const [before, source, expectedBefore, expectedAfter] of [
    ["x", lines, ["eq:block"], ["eq:first", "eq:last"]],
    [lines, "x", ["eq:first", "eq:last"], ["eq:block"]],
    [lines, lines.replace("x ", "z "), ["eq:first", "eq:last"], undefined],
  ]) {
    const call = createFormulaService({
      settings: async () => ({ globalMode: "typst-first", typstPreferences: {} }),
      tree: async () => ({ Type: "NodeDocument", ID: doc, Children: [
        math(1, before, "eq:block"), paragraph(2, [native(1)])] }),
      post: async path => {
        assert.equal(path, "/api/block/getBlockKramdown");
        return { kramdown: "$$\n" + before + "\n$$" };
      },
    });
    const [row] = (await call("formula_context", { documentId: doc })).rows;
    const preview = await call("formula_edit", { documentId: doc, blockId, slot: 0, engine: row.engine, revision: row.revision, source });
    assert.equal(preview.applied, false);
    assert.equal(preview.referenceReview.localReferences, 1);
    assert.equal(preview.referenceReview.labelsChanged, !!expectedAfter);
    if (expectedAfter) assert.deepEqual(preview.referenceReview.before, expectedBefore);
    assert.deepEqual(preview.referenceReview.after, expectedAfter);
    assert.match(preview.referenceReview.guidance, /get_equation_backlinks.*inspect_equation_references/);
  }
});
