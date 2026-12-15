import test from "node:test";
import assert from "node:assert/strict";
import { analyzeDocumentSymbols, traceKeyword, keywordProbe, keywords, mapPaint } from "../../src/editor/keyword-index.ts";

test("keyword matching skips Typst strings, comments, literals, builtins and longer names", () => {
  const source = '\\t{ f(x) + ff + "f" + sin(y) + /* f */ `f` + #f(x) // f\n }';
  const words = keywords(source);
  assert.deepEqual(words.filter(w => w.name === "f").map(w => source.slice(w.from, w.to)), ["f", "#f"]);
  assert.ok(!words.some(w => w.name === "sin"));
  assert.deepEqual(keywords("\\traw{#let foo(x) = x}").map(w => w.name), ["foo", "x", "x"]);
});

test("document symbols follow definition order, parameters and same-name redefinitions across slots", () => {
  const rows = [
    {blockId:"one", slot:0, source:"x := 2"},
    {blockId:"two", slot:0, source:String.raw`\traw{#let f(x) = x + 1; #f(x)}`},
    {blockId:"two", slot:1, source:"stale"},
    {blockId:"later", slot:0, source:"g(y) &= f(y) + x"},
    {blockId:"skip", slot:0, source:"f(x) = x", engine:"katex"},
    {blockId:"new", slot:0, source:"f(x) = x^2"},
    {blockId:"final", slot:0, source:"f(2)"},
  ];
  const current = {...rows[2], source:"f(a) + f(b) + f"};
  const word = keywords(current.source).find(w => w.from === 7);
  const found = traceKeyword(rows, current, word);
  assert.equal(found.complete, true);
  assert.deepEqual(found.hits.map(h => [h.blockId, h.slot, h.role]), [
    ["two",0,"definition"], ["two",0,"call"], ["two",1,"call"], ["two",1,"reference"], ["later",0,"call"],
  ]);
  assert.equal(found.focus.definition.from, rows[1].source.indexOf("f("));
  assert.equal(traceKeyword([], current, word).complete, false);
  const {occurrences, truncated} = analyzeDocumentSymbols(rows, "x");
  assert.equal(truncated, false);
  assert.deepEqual(occurrences.map(hit => [hit.kind, hit.role, hit.definition.blockId]), [
    ["variable","definition","one"], ["parameter","definition","two"], ["parameter","reference","two"],
    ["variable","reference","one"], ["variable","reference","one"], ["parameter","definition","new"],
    ["parameter","reference","new"],
  ]);
});

test("equation lines, subscripts, local code scopes and masked text retain original source coordinates", () => {
  const source = 'a + f(x) = "f" \\\r\ng_T(t) := t + v \\ g_S(t) = g_T(t) \\ g_T(3)';
  const rows = [{blockId:"one", slot:0, source}, {blockId:"two", slot:0, source:
    String.raw`\traw{#let calc = (v) => { let z = v; z + 2 }; #calc(5); $z + v$}`}];
  const {occurrences} = analyzeDocumentSymbols(rows);
  const named = name => occurrences.filter(hit => hit.name === name);
  assert.deepEqual(named("g_T").map(hit => hit.role), ["definition", "call", "call"]);
  assert.equal(named("g_T")[2].definition.from, source.indexOf("g_T"));
  assert.deepEqual(named("g_T").map(hit => hit.line), [2, 2, 2]);
  assert.equal(named("g_T")[0].column, 1);
  assert.deepEqual(named("f").map(hit => hit.role), ["call"]);
  assert.deepEqual(named("calc").map(hit => hit.kind), ["function", "function"]);
  assert.deepEqual(named("z").map(hit => hit.definition?.from), [rows[1].source.indexOf("z"), rows[1].source.indexOf("z"), undefined]);
  assert.deepEqual(named("v").map(hit => hit.kind), ["variable", "parameter", "parameter", "variable"]);
  const lambda = String.raw`\traw{#let my-f = x => x + 2; #my-f(a) prose}`;
  assert.deepEqual(analyzeDocumentSymbols([{blockId:"fn", slot:0, source:lambda}]).occurrences.map(hit => [hit.name, hit.kind]), [
    ["my-f","function"], ["x","parameter"], ["x","parameter"], ["my-f","function"], ["a","variable"],
  ]);
  assert.ok(analyzeDocumentSymbols([{blockId:"large", slot:0, source:"x".repeat(262145)}]).truncated);
});

test("one SVG probe distinguishes repeated glyphs and rejects mismatched output", () => {
  const source = "f(x) + f(y)";
  const plan = keywordProbe(source, keywords(source));
  assert.equal(plan.colors.size, 4);
  const glyphs = [...plan.colors.keys()].map(color => ({ localName: "use", closest: () => ({ getAttribute: () => color }) }));
  const svg = { querySelectorAll: () => glyphs };
  const mapped = mapPaint(svg, svg, plan.colors);
  assert.deepEqual([...mapped].map(([w, nodes]) => [w.from, glyphs.indexOf(nodes[0])]), [[0, 0], [2, 1], [7, 2], [9, 3]]);
  assert.equal(mapPaint(svg, { querySelectorAll: () => glyphs.slice(1) }, plan.colors).size, 0);
});

test("color probes leave local function declarations unchanged", () => {
  const body = "#let f(x) = x; f(y)";
  const probe = keywordProbe(body, keywords(body));
  assert.ok(probe.body.startsWith("#let f(x) = x; "));
  assert.deepEqual([...probe.colors.values()].map(w => w.name), ["f", "y"]);
});
