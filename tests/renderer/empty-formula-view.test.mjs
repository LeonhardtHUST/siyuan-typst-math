import assert from "node:assert/strict";
import test from "node:test";
import {
  emptyFormulaAttribute,
  hasRenderPreviewOutput,
  isEmptyFormulaView,
  presentEmptyFormula,
} from "../../src/renderer/empty-formula-view.ts";

// 行内公式的 shadow 内容必须保持行内格式化上下文（任务 A 回归面）：
// 行内占位只能是行内级盒子，块级 div 会把公式撑成整行。
// 这些断言只看结构与 display 前缀，不依赖真实浏览器排版，也不声称真机通过。

class FakeElement {
  constructor(documentRef, tagName) {
    this.ownerDocument = documentRef;
    this.tagName = tagName.toUpperCase();
    this.children = [];
    this.attributes = new Map();
    this.text = "";
  }

  get firstElementChild() {
    return this.children[0] ?? null;
  }

  get textContent() {
    return this.text + this.children.map((child) => child.textContent).join("");
  }

  set textContent(value) {
    this.text = String(value ?? "");
    this.children = [];
  }

  append(...nodes) {
    this.children.push(...nodes);
  }

  replaceChildren(...nodes) {
    this.children = [];
    this.append(...nodes);
  }

  setAttribute(name, value) {
    this.attributes.set(name, String(value));
  }

  getAttribute(name) {
    return this.attributes.has(name) ? this.attributes.get(name) : null;
  }

  removeAttribute(name) {
    this.attributes.delete(name);
  }
}

class FakeDocument {
  constructor() {
    this.createdTags = [];
  }

  createElement(tagName) {
    this.createdTags.push(tagName);
    return new FakeElement(this, tagName);
  }
}

class FakeShadowRoot extends FakeElement {
  constructor(documentRef) {
    super(documentRef, "#shadow-root");
  }
}

const createTarget = () => {
  const documentRef = new FakeDocument();
  return { documentRef, target: new FakeShadowRoot(documentRef) };
};

const styleOf = (node) => node.getAttribute("style") ?? "";

test("inline placeholder is an inline-level host and never a block element", () => {
  const { documentRef, target } = createTarget();
  presentEmptyFormula(target, "inline", { hint: "空公式" });

  const wrap = target.firstElementChild;
  assert.equal(wrap.tagName, "SPAN", "inline placeholder must be a span");
  assert.equal(wrap.getAttribute(emptyFormulaAttribute), "1");
  assert.match(styleOf(wrap), /^display:inline(?:-|;|$)/, "display must stay inline-level");
  assert.doesNotMatch(styleOf(wrap), /display:(?:block|flex|grid)/, "no block-level display");
  assert.equal(documentRef.createdTags.every((tag) => tag !== "div" && tag !== "p"), true, "no block elements are created");
  assert.equal(wrap.getAttribute("role"), "img");
  assert.match(wrap.getAttribute("aria-label"), /^f_x /, "the hint stays in the accessible label");
  const badge = wrap.children[0];
  assert.equal(badge.tagName, "SPAN");
  assert.match(styleOf(badge), /border:1px solid/, "badge uses a solid border");
  assert.match(styleOf(badge), /background:transparent/, "badge is hollow");
  assert.equal(badge.children[0]?.tagName, "SVG", "f_x is rendered as an SVG glyph");
  assert.match(badge.children[0]?.innerHTML ?? "", /typst-placeholder-f/);
  assert.match(badge.children[0]?.innerHTML ?? "", /typst-placeholder-x/);
  assert.match(badge.children[0]?.innerHTML ?? "", /<path/);
  assert.equal(badge.textContent.trim(), "", "no raw f_x text remains");
});

test("block placeholder keeps the centered flex panel (unchanged contract)", () => {
  const { target } = createTarget();
  presentEmptyFormula(target, "block", { hint: "空公式" });

  const wrap = target.firstElementChild;
  assert.equal(wrap.tagName, "DIV");
  assert.match(styleOf(wrap), /^display:flex/);
  assert.match(styleOf(wrap), /justify-content:center/);
  assert.match(styleOf(wrap), /width:100%/);
  assert.match(styleOf(wrap), /min-height:2\.4em/);
});

test("empty hint does not emit an aria-label suffix and is skipped in the DOM", () => {
  const { target } = createTarget();
  presentEmptyFormula(target, "inline", { hint: "   " });
  const wrap = target.firstElementChild;
  assert.equal(wrap.getAttribute("aria-label"), "f_x");
  assert.equal(wrap.children.length, 1, "only the f_x badge, no hint span");
});

test("isEmptyFormulaView and hasRenderPreviewOutput recognise the placeholder", () => {
  const { target } = createTarget();
  assert.equal(isEmptyFormulaView(target.firstElementChild), false);
  presentEmptyFormula(target, "inline", { hint: "空公式" });
  const wrap = target.firstElementChild;
  assert.equal(isEmptyFormulaView(wrap), true);
  assert.equal(hasRenderPreviewOutput(wrap), true, "placeholder counts as presented output");
  assert.equal(hasRenderPreviewOutput(null), false);
  assert.equal(hasRenderPreviewOutput(undefined), false);

  const svg = target.ownerDocument.createElement("svg");
  assert.equal(hasRenderPreviewOutput(svg), true);
  const diagnostic = target.ownerDocument.createElement("span");
  diagnostic.setAttribute("data-typst-diagnostic", "inline-error");
  assert.equal(hasRenderPreviewOutput(diagnostic), true);
  const other = target.ownerDocument.createElement("span");
  assert.equal(hasRenderPreviewOutput(other), false);
});

test("re-presenting replaces the previous placeholder instead of appending", () => {
  const { target } = createTarget();
  presentEmptyFormula(target, "inline", { hint: "一" });
  presentEmptyFormula(target, "inline", { hint: "二" });
  assert.equal(target.children.length, 1);
  assert.match(target.firstElementChild.textContent, /二$/);
});
