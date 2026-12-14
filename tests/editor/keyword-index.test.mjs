import test from "node:test";
import assert from "node:assert/strict";
import { earlier, keywordProbe, keywords, mapPaint } from "../../src/editor/keyword-index.ts";

test("keyword matching skips Typst strings, comments, literals, builtins and longer names", () => {
  const source = '\\t{ f(x) + ff + "f" + sin(y) + /* f */ `f` + #f(x) // f\n }';
  const words = keywords(source);
  assert.deepEqual(words.filter(w => w.name === "f").map(w => source.slice(w.from, w.to)), ["f", "#f"]);
  assert.ok(!words.some(w => w.name === "sin"));
  assert.deepEqual(keywords("\\traw{#let foo(x) = x}").map(w => w.name), ["foo", "x", "x"]);
});

test("earlier occurrences use document order, inline slots, and the unsaved current selection", () => {
  const rows = [
    { blockId: "previous", slot: 0, source: "f(x)" },
    { blockId: "same", slot: 0, source: "f(y)" },
    { blockId: "same", slot: 1, source: "stale" },
    { blockId: "later", slot: 0, source: "f(z)" },
  ];
  const current = { ...rows[2], source: "f(a) + f(b) + f(c)" };
  const word = keywords(current.source).find(w => w.from === 7);
  const found = earlier(rows, current, word);
  assert.equal(found.complete, true);
  assert.deepEqual(found.hits.map(h => [h.blockId, h.slot, h.from]), [["previous", 0, 0], ["same", 0, 0], ["same", 1, 0]]);
  assert.equal(earlier([], current, word).complete, false);
  assert.deepEqual(earlier(rows, rows[0], keywords(rows[0].source)[0]).hits, []);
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
