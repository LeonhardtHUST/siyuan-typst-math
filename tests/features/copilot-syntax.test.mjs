import assert from "node:assert/strict";
import test from "node:test";
import { createSyntaxChecker } from "../../src/features/copilot/syntax.ts";
import { createFormulaService } from "../../src/features/copilot/service.ts";

test("Typst product hints distinguish names, scripts, code and quoted text", async () => {
  const check = createSyntaxChecker();
  const source = String.raw`\t{t=nT_s + xy + sin(x) + op("Sa")(x) + pi + oo + RR + #text[nT] /* xy */}`;
  const { issues, status } = await check(source, "typst");
  assert.equal(status, "warning");
  assert.deepEqual(issues.map(i => [source.slice(i.start, i.end), i.fix]), [["nT", "n T"], ["xy", "x y"]]);
  assert.match(issues[0].message, /n dot T/);
  for (const safe of ['t = n T_s', 't = n dot T_s', '"nT"', '#let nT = 1; nT', 'nT(x)', 'alpha beta', 'a.bx']) {
    assert.equal((await check(safe, "typst")).status, "clean", safe);
  }
  assert.equal((await check("nT", "katex")).status, "clean");
});

test("bounded cache keys include engine and complete source, protect earlier entries and cap automatic reports", async () => {
  const check = createSyntaxChecker(2);
  const source = "nT + ".repeat(10) + "x".repeat(8200) + "(";
  const [first, second] = await Promise.all([check(source, "typst"), check(source, "typst")]);
  assert.deepEqual([first.cached, second.cached].sort(), [false, true]);
  assert.equal(first.status, "error");
  assert.equal(first.capped, true);
  assert.equal(first.issues.length, 5);
  assert.equal(first.issues[0].start, source.length - 1);
  first.issues[0].start = -1;
  const full = await check(source, "typst", 100);
  assert.equal(full.issues.length, 11);
  assert.equal(full.issues[0].start, source.length - 1);
  assert.equal((await check(source, "katex")).cached, false);
  assert.equal((await check(source + ")", "typst")).cached, false);
  assert.equal((await check(source, "typst")).cached, false);
  assert.equal((await check("x".repeat(65537), "typst")).status, "unchecked");
  assert.equal((await check('"' + "x".repeat(8000), "typst")).issues[0].fix, undefined);
});

test("KaTeX structural errors, wrapper errors and raw programs are distinct", async () => {
  const check = createSyntaxChecker();
  assert.equal((await check("\\frac{a}{b", "katex")).status, "error");
  assert.equal((await check("x^", "katex")).status, "error");
  assert.equal((await check("\\{x\\} \\verb|{| % }", "katex")).status, "clean");
  assert.equal((await check("\\t{x", "typst")).issues[0].fix, "}");
  assert.equal((await check("\\traw{#let x = 1}", "typst")).reason, "needs-compiler");
});

const documentId = "20261219000000-abcdefg", blockId = "20261219000001-abcdefg";
function fixture(source = "t=nT_s") {
  const content = { Type: "NodeMathBlockContent", Data: source };
  const tree = { ID: documentId, Type: "NodeDocument", Children: [
    { ID: blockId, Type: "NodeMathBlock", Children: [content] },
  ] };
  const jobs = [];
  const call = createFormulaService({
    settings: async () => ({ globalMode: "typst-first", typstPreferences: {} }),
    root: async () => documentId,
    tree: async () => structuredClone(tree),
    async debugFormula(job) {
      jobs.push(job);
      if (job.source === "fail") throw new Error("private");
      return { status: "passed", issues: [] };
    },
    async post(path, body) {
      if (path === "/api/block/getBlockKramdown") return { kramdown: "$$\n" + content.Data + "\n$$" };
      assert.equal(path, "/api/block/updateBlock");
      content.Data = body.data.slice(3, -3);
    },
  });
  return { call, jobs, content };
}

test("read, debug, edit and export share checked source, only explicit debug invokes the compiler", async () => {
  const {call, jobs, content} = fixture();
  const context = await call("formula_context", {blockId});
  const row = context.rows[0];
  assert.match(context.typstEditing.join(" "), /t = n T_s/);
  assert.equal(row.syntax.issues[0].fix, "n T");
  assert.equal((await call("formula_export", {blockId, format:"source"})).syntax.cached, true);
  assert.equal((await call("formula_format", {blockId})).targetSyntax.status, "warning");
  assert.equal((await call("formula_complete", {blockId})).syntax.cached, true);
  assert.equal((await call("formula_check", {blockId})).cached, true);
  assert.equal(jobs.length, 0);
  const args = {documentId, blockId, engine: row.engine, slot: 0, revision: row.revision};
  const bad = await call("formula_edit", {...args, source:"x^", apply:true});
  assert.equal(bad.error, "syntax-error");
  assert.equal(bad.syntax.issues[0].start, 1);
  assert.equal(content.Data, row.source);
  const source = "t = n T_s";
  assert.equal((await call("formula_edit", {...args, source})).syntax.status, "clean");
  const debug = await call("formula_debug", {blockId, source});
  assert.equal(debug.syntax.cached, true);
  assert.equal(debug.compilation.status, "passed");
  assert.deepEqual(jobs, [{documentId, blockId, source, engine:"typst", display:"block"}]);
  const saved = await call("formula_edit", {...args, source, apply:true});
  assert.equal(saved.syntax.cached, true);
  assert.equal(saved.applied, true);
  assert.equal(content.Data, source);
  assert.equal((await call("formula_context", {blockId})).rows[0].syntax.status, "clean");
  assert.equal((await call("formula_debug", {source})).compilation.reason, "document-required");
  const failed = await call("formula_debug", {documentId, source:"fail", display:"inline"});
  assert.equal(failed.compilation.status, "unavailable");
  assert.doesNotMatch(JSON.stringify(failed), /private/);
  assert.equal((await call("formula_debug", {blockId,apply:true})).error, "invalid-arguments");
});

test("context checks the whole saved formula even when the response is truncated", async () => {
  const { call } = fixture("x".repeat(8300) + "(");
  const [row] = (await call("formula_context", {blockId})).rows;
  assert.equal(row.truncated, true);
  assert.equal(row.syntax.issues[0].start, 8300);
  assert.equal(row.revision, undefined);
});

test("usage previews mark oversized rewrites as unchecked without inspecting a partial formula", async () => {
  const source = "x + ".repeat(2050) + "infinity";
  const call = createFormulaService({
    settings: async () => ({globalMode:"typst-first", typstPreferences:{infinity:"oo"}}),
    tree: async () => ({ID:documentId,Type:"NodeDocument",Children:[
      {ID:blockId,Type:"NodeMathBlock",Children:[{Type:"NodeMathBlockContent",Data:source}]},
    ]}),
  });
  const [change] = (await call("formula_usage", {documentId})).changes;
  assert.equal(change.truncated, true);
  assert.equal(change.syntax.status, "unchecked");
  assert.equal(change.syntax.reason, "truncated");
  assert.equal(change.source, undefined);
});
