import assert from "node:assert/strict";
import test from "node:test";
import { readFormulaCapture } from "../../src/features/formula-history/capture-context.ts";

class FakeElement {
  constructor(tagName, attributes = {}, text = "") {
    this.tagName = String(tagName).toUpperCase();
    this.attributes = new Map(Object.entries(attributes));
    this.children = [];
    this.parentElement = null;
    this.textContent = text;
    this.ownText = text;
  }
  getAttribute(name) { return this.attributes.get(name) ?? null; }
  setAttribute(name, value) { this.attributes.set(name, String(value)); }
  hasAttribute(name) { return this.attributes.has(name); }
  append(...children) {
    for (const child of children) { child.parentElement = this; this.children.push(child); }
    this.syncText();
    return this;
  }
  syncText() {
    const childText = this.children.map((child) => child.textContent).join("");
    this.textContent = `${this.ownText}${childText}`;
    for (let index = 0; index < this.children.length; index += 1) {
      this.children[index].previousElementSibling = this.children[index - 1] ?? null;
      this.children[index].nextElementSibling = this.children[index + 1] ?? null;
    }
    return this;
  }
  matches(selector) {
    switch (selector) {
      case "[data-node-id]": return this.attributes.has("data-node-id");
      case "span[data-type~=\"inline-math\"]":
        return this.tagName === "SPAN" && (this.getAttribute("data-type") ?? "").split(/\s+/).includes("inline-math");
      case "[contenteditable]": return this.attributes.has("contenteditable");
      case "[spellcheck]": return this.attributes.has("spellcheck");
      case ".protyle-title":
      case ".protyle-title__input":
      case ".protyle-title__title":
        return (this.getAttribute("class") ?? "").split(/\s+/).includes(selector.slice(1));
      default: return false;
    }
  }
  closest(selector) {
    let cursor = this;
    while (cursor) {
      if (cursor.matches(selector)) return cursor;
      cursor = cursor.parentElement;
    }
    return null;
  }
  querySelectorAll(selector) {
    const groups = selector.split(",").map((part) => part.trim());
    const out = [];
    const visit = (node) => {
      for (const child of node.children) {
        if (groups.some((group) => child.matches(group))) out.push(child);
        visit(child);
      }
    };
    visit(this);
    return out;
  }
}

const makeDocument = (nodes) => {
  const body = new FakeElement("div");
  body.append(...nodes);
  return {
    title: "Fallback title",
    body,
    querySelector: (selector) => body.querySelectorAll(selector)[0] ?? null,
  };
};

const paragraph = (children) => {
  const p = new FakeElement("div", { "data-node-id": "block-1", "data-type": "NodeParagraph", "class": "p" });
  const editable = new FakeElement("div", { contenteditable: "true", spellcheck: "false" });
  editable.append(...children);
  p.append(editable);
  return p;
};

const inlineMath = (source, text = "") => new FakeElement("span", {
  "data-type": "inline-math",
  "data-subtype": "math",
  "data-content": source,
}, text);

test("block formula capture keeps identity and frozen context", () => {
  const heading = new FakeElement("div", { "data-node-id": "h1", "data-type": "NodeHeading" }, "Chapter");
  const before = new FakeElement("div", { "data-node-id": "p0", "data-type": "NodeParagraph" }, "前一段");
  const math = new FakeElement("div", { "data-node-id": "math-1", "data-type": "NodeMathBlock", "data-content": "\\t{x + 1}" });
  math.append(new FakeElement("div", { "data-render-typst": "k" }));
  const after = new FakeElement("div", { "data-node-id": "p2", "data-type": "NodeParagraph" }, "后一段");
  const protyle = new FakeElement("div", { class: "protyle", "data-doc-id": "doc-1" });
  protyle.append(heading, before, math, after);
  const documentRef = makeDocument([protyle]);

  const request = readFormulaCapture(math, documentRef);
  assert.ok(request);
  assert.equal(request.docId, "doc-1");
  assert.equal(request.blockId, "math-1");
  assert.equal(request.display, "block");
  assert.equal(request.slot, null);
  assert.equal(request.source, "\\t{x + 1}");
  assert.equal(request.mode, "typst");
  assert.equal(request.context.headingPath, "Chapter");
  assert.equal(request.context.before, "前一段");
  assert.equal(request.context.after, "后一段");
  assert.equal(typeof request.context.blockText, "string");
});

test("inline formula capture reports the parent block and its own slot", () => {
  const first = inlineMath("\\t{a}");
  const second = inlineMath("\\t{b}");
  const text = new FakeElement("span", {}, "前文");
  const p = paragraph([text, first, new FakeElement("span", {}, "中间"), second, new FakeElement("span", {}, "后文")]);
  const protyle = new FakeElement("div", { class: "protyle", "data-doc-id": "doc-2" });
  protyle.append(p);
  const documentRef = makeDocument([protyle]);
  const request = readFormulaCapture(second, documentRef);
  assert.ok(request);
  assert.equal(request.display, "inline");
  assert.equal(request.blockId, "block-1");
  assert.equal(request.slot, 1);
  assert.equal(request.mode, "typst");
  assert.equal(request.docId, "doc-2");
});

test("unsupported or ambiguous formulas are skipped instead of stored with a wrong identity", () => {
  const documentRef = makeDocument([]);
  const noSource = inlineMath("", "");
  assert.equal(readFormulaCapture(noSource, documentRef), null);

  const orphan = inlineMath("\\t{x}");
  assert.equal(readFormulaCapture(orphan, makeDocument([orphan])), null, "no data-node-id block");

  const p = paragraph([inlineMath("\\t{a}")]);
  const protyle = new FakeElement("div", { class: "protyle" });
  protyle.append(p);
  const noDoc = makeDocument([protyle]);
  assert.equal(readFormulaCapture(p.children[0].children[0], noDoc), null, "no document id");

  const detached = inlineMath("\\t{b}");
  const request = readFormulaCapture(detached, makeDocument([p]), { docId: "doc-3", slot: 0, mode: "katex" });
  assert.equal(request, null, "element not inside a block cannot be captured");
});

test("context text is clamped and zero-width/whitespace normalised", () => {
  const longText = `  \u200b${"很长".repeat(200)}  `;
  const heading = new FakeElement("div", { "data-node-id": "h1", "data-type": "NodeHeading" }, longText);
  const math = new FakeElement("div", { "data-node-id": "m1", "data-type": "NodeMathBlock", "data-content": "x" });
  const protyle = new FakeElement("div", { class: "protyle", "data-doc-id": "doc" });
  protyle.append(heading, math);
  const request = readFormulaCapture(math, makeDocument([protyle]));
  assert.ok(request);
  assert.ok(request.context.headingPath.length <= 64);
  assert.doesNotMatch(request.context.headingPath, /\u200b/);
});

test("split editors keep each formula's own title and fall back to its document ID", () => {
  const a = new FakeElement("div", { class: "protyle", "data-doc-id": "A" })
    .append(new FakeElement("div", { class: "protyle-title__input" }, "Title A"));
  const second = inlineMath("b");
  const b = new FakeElement("div", { class: "protyle", "data-doc-id": "B" })
    .append(paragraph([inlineMath("a"), second, inlineMath("c")]));
  const doc = makeDocument([a, b]);
  assert.equal(readFormulaCapture(second, doc).context.title, "B");
  b.append(new FakeElement("div", { class: "protyle-title__input" }, "Title B"));
  const { context } = readFormulaCapture(second, doc);
  assert.equal(context.title, "Title B");
  assert.equal(context.inlineSiblings, '["a","c"]');
});

test("ambiguous or oversized inline contexts are copy-only", () => {
  for (const sibling of ["b", "", "a".repeat(300)]) {
    const second = inlineMath("b");
    const b = new FakeElement("div", { class: "protyle", "data-doc-id": "B" })
      .append(paragraph([inlineMath(sibling), second]));
    assert.equal(readFormulaCapture(second, makeDocument([b])).context.inlineSiblings, undefined);
  }
});

test("capture keeps nearby text on both sides and accepts inline text nodes", () => {
  const formula = inlineMath("x");
  const left = "A".repeat(160) + "前文";
  const right = "后文" + "B".repeat(160);
  const block = paragraph([new FakeElement("span", {}, left), formula, new FakeElement("span", {}, right)]);
  const doc = makeDocument([block]);
  const read = () => readFormulaCapture(formula, doc, { docId: "doc" }).context;
  assert.equal(read().before, left.slice(-120));
  assert.equal(read().after, right.slice(0, 120));
  formula.previousSibling = { nodeType: 3, textContent: "更近的前文" };
  formula.nextSibling = { nodeType: 3, textContent: "更近的后文" };
  assert.equal(read().before, "更近的前文");
  assert.equal(read().after, "更近的后文");
});

test("DOM captures unescape one layer without parsing markup or changing literal entities", () => {
  const block = new FakeElement("div", {
    "data-node-id": "math-1", "data-type": "NodeMathBlock",
    "data-content": String.raw`g_T (u) :=&amp; &quot;L&apos;Hopital &amp;amp;&quot; \\ x &lt; y &gt; z &#38; &#x22; &alpha;`,
  });
  const request = readFormulaCapture(block, {}, { docId: "doc-1" });
  assert.equal(request.source, String.raw`g_T (u) :=& "L'Hopital &amp;" \\ x < y > z & " &alpha;`);
});

test("inline capture uses the same source representation for the target and sibling checks", () => {
  const target = inlineMath("x &lt; y");
  paragraph([inlineMath("a &amp; b"), target, inlineMath("&quot;&amp;lt;&quot;")]);
  const request = readFormulaCapture(target, {}, { docId: "doc-1" });
  assert.equal(request.source, "x < y");
  assert.deepEqual(JSON.parse(request.context.inlineSiblings), ["a & b", '"&lt;"']);
});
