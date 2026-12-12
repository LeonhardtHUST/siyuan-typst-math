import assert from "node:assert/strict";
import test from "node:test";
import {
  computeIndentGuides,
  installIndentGuides,
  maxIndentGuideLines,
  maxIndentGuides,
} from "../../src/features/editor-indent/indent-guides.ts";

const tab = { mode: "tab", width: 4 };

test("guides sit at every full tab stop crossed by leading blanks, with tabs expanded", () => {
  const source = "\talpha\n\t\tbeta\n\n  gamma\n   \tdelta\nx";
  assert.deepEqual(computeIndentGuides(source, tab), [
    { line: 0, column: 4, offset: 1 },
    { line: 1, column: 4, offset: 8 },
    { line: 1, column: 8, offset: 9 },
    { line: 4, column: 4, offset: 27 },
  ]);
  assert.deepEqual(computeIndentGuides("    x", tab), [{ line: 0, column: 4, offset: 4 }]);
  assert.deepEqual(computeIndentGuides("  x", tab), []);
  assert.deepEqual(computeIndentGuides("  x", { mode: "spaces", width: 2 }), [
    { line: 0, column: 2, offset: 2 },
  ]);
  assert.deepEqual(computeIndentGuides("      x", { mode: "spaces", width: 2 }), [
    { line: 0, column: 2, offset: 2 },
    { line: 0, column: 4, offset: 4 },
    { line: 0, column: 6, offset: 6 },
  ]);
  assert.deepEqual(computeIndentGuides("中文 x", tab), []);
  assert.deepEqual(computeIndentGuides("  \n\t\n", tab), []);
  assert.deepEqual(computeIndentGuides("", tab), []);
  assert.deepEqual(computeIndentGuides(null, tab), []);
  assert.deepEqual(computeIndentGuides("\tx", { mode: "spaces", width: 99 }), [{ line: 0, column: 8, offset: 1 }]);
});

test("guides are capped at 200 lines and 400 bars", () => {
  assert.equal(computeIndentGuides("\tx\n".repeat(500), tab).length, maxIndentGuideLines);
  assert.deepEqual(computeIndentGuides("\tx\n".repeat(3), tab).at(-1), { line: 2, column: 4, offset: 7 });
  assert.equal(computeIndentGuides("\t\t\t\tx\n".repeat(200), tab).length, maxIndentGuides);
  const capped = computeIndentGuides("\t\t\tx\n".repeat(200), tab);
  assert.ok(capped.length < 600 && capped.length >= 400);
});

class Style {
  values = new Map();
  setProperty(name, value) { this.values.set(name, String(value)); }
  getPropertyValue(name) { return this.values.get(name) ?? ""; }
  removeProperty(name) { this.values.delete(name); }
}

class FakeRange {
  constructor(doc) { this.doc = doc; this.node = null; this.offset = 0; this.collapsed = false; }
  setStart(node, offset) { this.node = node; this.offset = offset; this.collapsed = false; }
  setEnd() {}
  collapse() { this.collapsed = true; }
  getBoundingClientRect() {
    const rect = this.doc.rectFor?.(this.node, this.offset, this.collapsed);
    return rect ?? { left: 0, top: 0, width: 0, height: 0 };
  }
}

class FakeNode {
  constructor(doc, nodeType, data = "") {
    this.ownerDocument = doc;
    this.nodeType = nodeType;
    this.data = data;
    this.childNodes = [];
    this.parentNode = null;
    this.style = new Style();
    this.attributes = new Map();
    this.isConnected = true;
    this.clientLeft = 0;
    this.clientTop = 0;
    this.scrollLeft = 0;
    this.scrollTop = 0;
    this.rect = { left: 0, top: 0, width: 0, height: 0 };
    this.removed = 0;
  }
  appendChild(node) { node.parentNode = this; this.childNodes.push(node); return node; }
  removeChild(node) { this.childNodes.splice(this.childNodes.indexOf(node), 1); node.parentNode = null; node.removed += 1; return node; }
  get firstChild() { return this.childNodes[0] ?? null; }
  setAttribute(name, value) { this.attributes.set(name, String(value)); }
  getAttribute(name) { return this.attributes.get(name) ?? null; }
  getBoundingClientRect() { return this.rect; }
  textNodes() {
    const out = [];
    const visit = (node) => {
      if (node.nodeType === 3) out.push(node);
      for (const child of node.childNodes) visit(child);
    };
    visit(this);
    return out;
  }
}

const createDoc = ({ forcedColors = false } = {}) => {
  const doc = {
    rectFor: null,
    createElement: (tag) => new FakeNode(doc, 1, tag),
    createTextNode: (text) => new FakeNode(doc, 3, text),
    createRange: () => new FakeRange(doc),
    defaultView: {
      getComputedStyle: () => ({ getPropertyValue: (name) => (name === "position" ? "static" : "") }),
      matchMedia: forcedColors ? () => ({ matches: true }) : undefined,
    },
  };
  return doc;
};

/** 字符宽 10px：按文本节点在容器内的全局偏移换算矩形。 */
const layout = (doc, container, { left = 100, top = 50, width = 10, height = 20 } = {}) => {
  const nodes = container.textNodes();
  const starts = new Map();
  let offset = 0;
  for (const node of nodes) { starts.set(node, offset); offset += node.data.length; }
  doc.rectFor = (node, local, collapsed) => {
    const global = starts.get(node) + local;
    return { left: left + global * width, top, width: collapsed ? 0 : width, height };
  };
  return { left, top, width, height };
};

const fill = (doc, container, parts) => {
  for (const part of parts) {
    const span = doc.createElement("span");
    span.appendChild(doc.createTextNode(part));
    container.appendChild(span);
  }
  return container;
};

const bars = (layer) => layer.childNodes;
const leftOf = (bar) => Number.parseFloat(bar.style.getPropertyValue("left"));

test("guides are drawn 4px before the measured left edge of the indent-column character", () => {
  const doc = createDoc();
  const container = fill(doc, doc.createElement("pre"), ["  x\n  ", "  y\n", "\t\tz"]);
  const metrics = layout(doc, container);
  let options = tab;
  const guides = installIndentGuides({
    container,
    getSource: () => container.textNodes().map((node) => node.data).join(""),
    getOptions: () => options,
    enabled: () => true,
  });
  assert.ok(guides);
  const layer = guides.element;
  assert.equal(layer.parentNode, container);
  assert.equal(layer.getAttribute("aria-hidden"), "true");
  assert.equal(layer.style.getPropertyValue("pointer-events"), "none");
  assert.equal(container.style.getPropertyValue("position"), "relative");
  assert.equal(layer.style.getPropertyValue("display"), "none", "nothing drawn before refresh");
  guides.requestRefresh();
  // 源码 "  x\n    y\n\t\tz"：第 0 行只到列 2（不成停靠点）；第 1 行列 4 → 偏移 8；
  // 第 2 行列 4、8 → 偏移 11、12。对齐线在该字符左侧 4px。
  assert.equal(bars(layer).length, 3);
  assert.deepEqual(bars(layer).map(leftOf), [
    metrics.left + 8 * metrics.width - container.rect.left - 4,
    metrics.left + 11 * metrics.width - container.rect.left - 4,
    metrics.left + 12 * metrics.width - container.rect.left - 4,
  ]);
  assert.deepEqual(bars(layer).map((bar) => bar.getAttribute("data-typst-indent-guide")), ["4", "4", "8"]);
  for (const bar of bars(layer)) {
    assert.equal(bar.style.getPropertyValue("width"), "1px");
    assert.equal(bar.style.getPropertyValue("height"), `${metrics.height}px`);
    assert.equal(bar.style.getPropertyValue("position"), "absolute");
    assert.equal(bar.textContent ?? "", "");
  }
  assert.equal(layer.textContent, undefined, "the layer holds no text");
  assert.equal(container.textNodes().length, 3, "the layer adds no text nodes");
  guides.dispose();
  assert.equal(layer.parentNode, null);
  assert.equal(container.style.getPropertyValue("position"), "", "position restored");
});

test("guides follow the scroll container and the configured width, and re-render on refresh", () => {
  const doc = createDoc();
  const container = doc.createElement("pre");
  fill(doc, container, ["\t\tx\n\t\t\t"]);
  const metrics = layout(doc, container);
  container.rect = { left: 40, top: 20, width: 300, height: 120 };
  container.clientLeft = 2;
  container.clientTop = 3;
  container.scrollLeft = 7;
  container.scrollTop = 11;
  let enabled = true;
  const guides = installIndentGuides({
    container,
    getSource: () => "\t\tx\n\t\t\t",
    getOptions: () => tab,
    enabled: () => enabled,
    offset: () => 6,
  });
  guides.refresh();
  // 第 1 行是纯空白行：不画。第 0 行的两条线在偏移 1、2 的制表符左缘。
  const expected = (offset) => metrics.left + offset * metrics.width - 40 - 2 + 7 - 6;
  assert.equal(bars(guides.element).length, 2);
  assert.deepEqual(bars(guides.element).map(leftOf), [1, 2].map(expected));
  assert.equal(bars(guides.element)[0].style.getPropertyValue("top"), `${metrics.top - 20 - 3 + 11}px`);
  enabled = false;
  guides.refresh();
  assert.equal(bars(guides.element).length, 0);
  assert.equal(guides.element.style.getPropertyValue("display"), "none");
  enabled = true;
  guides.refresh();
  assert.equal(bars(guides.element).length, 2);
  guides.dispose();
});

test("blank sources, forced colors, throwing callbacks and zero rects draw nothing", () => {
  const doc = createDoc();
  const container = fill(doc, doc.createElement("div"), ["  x"]);
  layout(doc, container);
  const guides = installIndentGuides({
    container,
    getSource: () => "  x",
    getOptions: () => tab,
    enabled: () => true,
  });
  guides.refresh();
  assert.equal(bars(guides.element).length, 0, "two spaces never reach a stop of 4");
  guides.dispose();

  const forced = createDoc({ forcedColors: true });
  const forcedContainer = fill(forced, forced.createElement("div"), ["\tx"]);
  layout(forced, forcedContainer);
  const forcedGuides = installIndentGuides({
    container: forcedContainer,
    getSource: () => "\tx",
    getOptions: () => tab,
    enabled: () => true,
  });
  forcedGuides.refresh();
  assert.equal(bars(forcedGuides.element).length, 0);
  forcedGuides.dispose();

  const plain = createDoc();
  const plainContainer = fill(plain, plain.createElement("div"), ["\tx"]);
  const throwing = installIndentGuides({
    container: plainContainer,
    getSource: () => "\tx",
    getOptions: () => { throw new Error("settings unavailable"); },
    enabled: () => true,
  });
  assert.doesNotThrow(() => throwing.refresh());
  assert.equal(bars(throwing.element).length, 0);
  throwing.dispose();
  assert.equal(installIndentGuides({ container: {}, getSource: () => "", getOptions: () => tab, enabled: () => true }), undefined);
});

test("sentinel text nodes and offsets beyond the source are never measured", () => {
  const doc = createDoc();
  const container = doc.createElement("pre");
  fill(doc, container, ["\tx\n"]);
  container.appendChild(doc.createTextNode("\u200b"));
  layout(doc, container);
  let measured = 0;
  const rectFor = doc.rectFor;
  doc.rectFor = (node, offset, collapsed) => { measured += 1; return rectFor(node, offset, collapsed); };
  const guides = installIndentGuides({
    container,
    getSource: () => "\tx\n",
    getOptions: () => tab,
    enabled: () => true,
  });
  guides.refresh();
  assert.equal(bars(guides.element).length, 1);
  assert.equal(measured, 1);
  assert.equal(leftOf(bars(guides.element)[0]), 106, "4px before the left edge of the character after the tab");
  guides.dispose();
});
