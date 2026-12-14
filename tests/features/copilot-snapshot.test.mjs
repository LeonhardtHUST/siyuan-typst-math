import assert from "node:assert/strict";
import test from "node:test";
import { parseSnapshot } from "../../src/features/copilot/snapshot.ts";

const id = n => "20261214103000-" + String(n).padStart(7, "0");
const tree = (Children, Properties = {}) => ({ Type: "NodeDocument", ID: id(0), Children, Properties });
const paragraph = (n, Children, Properties = {}) => ({ Type: "NodeParagraph", ID: id(n), Children, Properties });
const math = (n, Data, Properties = {}) => ({
  Type: "NodeMathBlock", ID: id(n), Properties,
  Children: [
    { Type: "NodeMathBlockOpenMarker" },
    { Type: "NodeMathBlockContent", ID: id(120 + n), Data },
    { Type: "NodeMathBlockCloseMarker" },
  ],
});
const mark = TextMarkInlineMathContent => ({ Type: "NodeTextMark", TextMarkType: "strong inline-math", TextMarkInlineMathContent });
const typst = { "custom-typstmath": "yes" };
const katex = { "custom-katexmath": "1" };
const parse = (doc, mode = "typst-first") => parseSnapshot(doc, id(0), mode);

test("snapshot follows the live global preference, document and element overrides and explicit wrappers", () => {
  const both = { ...typst, ...katex };
  const items = [
    math(1, "x"), math(2, "y", typst), math(3, "z", both),
    math(4, "\\t{y}\n", katex), math(5, "\\traw{#text[x]}", both), math(6, "\\t{unfinished", katex),
    paragraph(7, [mark("x"), mark("\\t{a}")], typst),
  ];
  assert.equal(parse(tree(items)).rows[0].engine, "typst");
  assert.equal(parse(tree(items), "katex-first").rows[0].engine, "katex");
  assert.equal(parse(tree(items, typst), "katex-first").documentEngine, "typst");
  const snap = parse(tree(items, both));
  assert.equal(snap.documentEngine, "katex");
  assert.deepEqual(snap.rows.map(r => [r.engine, r.reason]), [
    ["katex", "doc-attribute"], ["typst", "block-attribute"], ["katex", "block-attribute"],
    ["typst", "t-prefix"], ["typst", "raw-prefix"], ["katex", "block-attribute"],
    ["katex", "doc-attribute"], ["typst", "t-prefix"],
  ]);
});

test("only a leading marker in the first five blocks is effective, below document attributes", () => {
  const empty = n => paragraph(n, [{ Type: "NodeText", Data: " \u200b" }]);
  for (const marker of [
    { Type: "NodeHTMLBlock", ID: id(6), Data: "<!-- typst-math -->" },
    paragraph(6, [{ Type: "NodeText", Data: "<!--typst-math-->" }]),
  ]) {
    const doc = tree([empty(1), marker, math(8, "a")]);
    assert.equal(parse(doc, "katex-first").rows[0].reason, "doc-marker");
    assert.equal(parse({ ...doc, Properties: katex }).rows[0].engine, "katex");
    assert.equal(parse(tree([paragraph(9, [{ Type: "NodeText", Data: "Title" }]), marker]), "katex-first").documentEngine, "katex");
    assert.equal(parse(tree([1,2,3,4,5].map(empty).concat(marker)), "katex-first").documentEngine, "katex");
  }
});

test("snapshot retains owners for revision checks and preserves literal entities in saved math", () => {
  const para = paragraph(2, [mark("x < y & &lt; &#x22; &#39;"), { Type: "NodeText", Data: "etc" }, mark("y")]);
  const block = math(4, "x &lt; y");
  const snap = parse(tree([
    { Type: "NodeList", ID: id(1), Children: [para] },
    { Type: "NodeBlockQueryEmbed", ID: id(3), Children: [block] },
    block, paragraph(5, [mark("z")]),
  ]));
  assert.deepEqual(snap.rows.map(r => [r.blockId, r.slot, r.source]), [
    [id(2), 0, "x < y & &lt; &#x22; &#39;"], [id(2), 1, "y"], [id(4), 0, "x &lt; y"], [id(5), 0, "z"],
  ]);
  assert.equal(snap.owners.get(id(2)), para);
  assert.equal(snap.owners.get(id(4)), block);
  assert.equal(snap.owners.size, 3);
});

test("snapshot and editor share chapter, section and continuous numbering, conflicts and references", () => {
  const labeled = (n, label, style = "section") => math(n, "a", {
    "custom-typst-equation-label": label, "custom-typst-equation-style": style,
  });
  const snap = parse(tree([
    { Type: "NodeHeading", ID: id(1), HeadingLevel: 1 },
    labeled(2, "eq:one"), labeled(3, "eq:two", "chapter"), labeled(4, "eq:three", "alphabetic"),
    labeled(5, "eq:four", "roman"), labeled(6, "eq:five", "decimal"),
    labeled(7, "eq:same"), labeled(8, "eq:same"), paragraph(9, [], { "custom-typst-equation-ref": "eq:one" }),
  ]));
  assert.deepEqual(snap.rows.map(r => r.number), ["(1.1)", "(1-1)", "(A)", "(ⅰ)", "(1)", null, null]);
  assert.equal(snap.outline.references[0].target.blockId, id(2));
  assert.equal(snap.outline.targets.at(-1).state, "conflict");
});

const nativeRef = (n, fields = {}) => ({
  Type: "NodeTextMark", TextMarkType: "block-ref", TextMarkBlockRefID: id(n),
  TextMarkBlockRefSubtype: "s", TextMarkTextContent: "Typst", ...fields,
});

test("native references retain each occurrence and do not change formula or paragraph slots", () => {
  const snap = parse(tree([
    math(1, "x", { "custom-typst-equation-label": "eq:one" }),
    paragraph(2, [
      nativeRef(1), mark("x"), nativeRef(99, { TextMarkType: "strong block-ref" }), nativeRef(1), mark("y"),
    ], { "custom-typst-equation-ref": "eq:one" }),
    { Type: "NodeList", ID: id(3), Children: [paragraph(4, [nativeRef(1)])] },
  ]));
  assert.deepEqual(snap.nativeReferences, [
    { blockId: id(2), targetBlockId: id(1), slot: 0 },
    { blockId: id(2), targetBlockId: id(99), slot: 1 },
    { blockId: id(2), targetBlockId: id(1), slot: 2 },
    { blockId: id(4), targetBlockId: id(1), slot: 0 },
  ]);
  assert.deepEqual(snap.rows.filter(row => row.blockId === id(2)).map(row => row.slot), [0, 1]);
  assert.equal(snap.outline.backlinks.get(id(1)).length, 1);
});

test("only bounded native static Typst links from identifiable saved owners are indexed", () => {
  const snap = parse(tree([
    nativeRef(1),
    paragraph(2, [
      nativeRef(1, { TextMarkBlockRefSubtype: "d" }), nativeRef(1, { TextMarkTextContent: "typst" }),
      nativeRef(1, { TextMarkBlockRefID: "invalid" }), nativeRef(1, { TextMarkType: "other-block-ref" }),
      { Type: "NodeText", Data: `((${id(1)} "Typst"))` },
    ]),
    { Type: "NodeBlockQueryEmbed", ID: id(3), Children: [paragraph(4, [nativeRef(1)])] },
    { Type: "NodeCodeBlock", ID: id(5), Children: [nativeRef(1)] },
  ]));
  assert.deepEqual(snap.nativeReferences, []);
  assert.throws(() => parse(tree([paragraph(2, Array(4097).fill(nativeRef(1)))])), /over-budget/);
});

test("rejects non-documents, mismatched identities, malformed math, invalid and oversized trees", () => {
  assert.throws(() => parse(math(1,"x")), /wrong-document/);
  assert.throws(() => parse({ ...tree([]), ID: id(9) }), /wrong-document/);
  assert.throws(() => parse(tree([math(1,"x",{ id:id(3) })])), /ambiguous-block/);
  assert.throws(() => parse(tree([math(1,"x"),math(1,"y")])), /ambiguous-block/);
  assert.throws(() => parse(tree([mark("x")])), /unlocatable/);
  assert.throws(() => parse(tree([{ Type: "NodeListItem", ID: id(2), Children: [
    { Type: "NodeParagraph", Children: [mark("x")] },
  ] }])), /unlocatable/);
  assert.throws(() => parse(tree([paragraph(1, [{...mark("x"), TextMarkType: "strong"}])])), /invalid-formula/);
  assert.throws(() => parse(tree([{ ...math(1, "x"), Children: [] }])), /invalid-formula/);
  assert.throws(() => parse(tree([{ Type:"NodeHeading", ID:id(2), HeadingLevel:7 }])), /invalid-heading/);
  assert.throws(() => parse(tree([math(1,"x".repeat(512 * 1024 + 1))])), /over-budget/);
  assert.throws(() => parse(tree([paragraph(1,Array(2049).fill(mark("x")))])), /over-budget/);
});

test("number scans decode SiYuan markers without changing the saved source", () => {
  const source = 'x /* &lt;eq:a&gt; */ \\ y /* &lt;eq:b&gt; roman */';
  const [row] = parse(tree([math(1, source)])).rows;
  assert.equal(row.source, source);
  assert.deepEqual(row.lineNumbers.map(item => item.number), ["(1)", "(ⅰ)"]);
});
