import assert from "node:assert/strict";
import test from "node:test";
import {
  docEngineFromAttributes,
  hasAssistantTypographyAncestor,
  inferRenderSurface,
  isDetachedRenderSurface,
  isEditableRenderSurface,
  nativePreviewContentOf,
  normalizeRenderDocMode,
  normalizeRenderSurface,
  readDocAttribute,
  resolveRenderDocMode,
  resolveRenderSurface,
} from "../../src/renderer/render-surface.ts";

class FakeElement {
  constructor(tagName, attributes = {}, connected = true) {
    this.tagName = tagName.toUpperCase();
    this.attributes = new Map(Object.entries(attributes));
    this.parentElement = null;
    this.children = [];
    this.isConnected = connected;
  }
  getAttribute(name) { return this.attributes.get(name) ?? null; }
  setAttribute(name, value) { this.attributes.set(name, String(value)); }
  appendChild(child) { child.parentElement = this; this.children.push(child); return child; }
}

function tree(chain) {
  const root = new FakeElement(chain[0].tagName ?? "div", chain[0]);
  let current = root;
  for (const attributes of chain.slice(1)) {
    const child = new FakeElement(attributes.tagName ?? "div", attributes);
    current.appendChild(child);
    current = child;
  }
  return current;
}

test("surface inference follows the documented ancestor mapping", () => {
  assert.equal(inferRenderSurface(tree([{ class: "protyle" }, { class: "protyle-wysiwyg" }])), "editor");
  assert.equal(
    inferRenderSurface(tree([{ tagName: "div", class: "protyle" }, { class: "protyle-wysiwyg", "data-readonly": "true" }])),
    "editor-readonly",
  );
  assert.equal(inferRenderSurface(tree([{ class: "protyle" }, { class: "document-title__label" }])), "doc-title");
  assert.equal(inferRenderSurface(tree([{ class: "protyle" }, { class: "table__cell-rich" }])), "table-cell");
  assert.equal(inferRenderSurface(tree([{ class: "block__popover" }])), "popover");
  assert.equal(inferRenderSurface(tree([{ class: "block__panel" }])), "popover");
  assert.equal(inferRenderSurface(tree([{ class: "agent-chat" }])), "ai-message");
  assert.equal(inferRenderSurface(tree([{ class: "mindmap-view" }])), "mindmap");
  assert.equal(inferRenderSurface(new FakeElement("div", { class: "protyle-wysiwyg" }, false)), "export-bake");
  assert.equal(inferRenderSurface(new FakeElement("div", { class: "detached" }, false)), "export-bake");
  assert.equal(inferRenderSurface(new FakeElement("div", {})), "unknown");
});

test("surface inference handles a td rich cell attribute", () => {
  const td = new FakeElement("td", { "data-table-cell-rich": "true" });
  const span = new FakeElement("span");
  td.appendChild(span);
  assert.equal(inferRenderSurface(span), "table-cell");
});

test("explicit valid surfaces win and unknown values fall back to inference", () => {
  const element = new FakeElement("div");
  assert.equal(resolveRenderSurface({ surface: "doc-title" }, element), "doc-title");
  assert.equal(resolveRenderSurface({ surface: "EXPORT-BAKE" }, element), "export-bake");
  assert.equal(resolveRenderSurface({ surface: "made-up" }, element), "unknown");
  assert.equal(resolveRenderSurface({}, element), "unknown");
  assert.equal(resolveRenderSurface(undefined, element), "unknown");
  assert.equal(normalizeRenderSurface("  editor-readonly "), "editor-readonly");
  assert.equal(normalizeRenderSurface(42), null);
});

test("doc mode honours explicit context, detached surfaces and data-readonly", () => {
  const readonly = tree([{ class: "protyle" }, { class: "protyle-wysiwyg", "data-readonly": "true" }]);
  assert.equal(resolveRenderDocMode({}, readonly, "editor"), "readonly");
  assert.equal(resolveRenderDocMode({ docMode: "preview" }, readonly, "editor"), "preview");
  assert.equal(resolveRenderDocMode({}, new FakeElement("div"), "export-bake"), "detached");
  assert.equal(resolveRenderDocMode({}, new FakeElement("div"), "preview"), "preview");
  assert.equal(resolveRenderDocMode({}, new FakeElement("div", {}, false), "unknown"), "detached");
  assert.equal(resolveRenderDocMode({}, tree([{ class: "protyle" }, { class: "protyle-wysiwyg" }]), "editor"), "editable");
  assert.equal(normalizeRenderDocMode("EDITABLE"), "editable");
  assert.equal(normalizeRenderDocMode("nope"), null);
});

test("assistant typography containers are recognised for claim refusal", () => {
  assert.equal(hasAssistantTypographyAncestor(tree([{ class: "b3-typography" }])), true);
  assert.equal(hasAssistantTypographyAncestor(tree([{ class: "b3-typography agent-chat" }])), true);
  assert.equal(hasAssistantTypographyAncestor(tree([{ class: "protyle-wysiwyg" }])), false);
  assert.equal(hasAssistantTypographyAncestor(new FakeElement("span")), false);
});

test("native preview provenance requires the live direct host pane and explicit matching context", () => {
  const node = tree([
    { class: "protyle", "data-node-id": "doc1" }, { class: "protyle-preview" },
    { class: "b3-typography" }, { tagName: "span", "data-subtype": "math" },
  ]);
  const typography = node.parentElement;
  const pane = typography.parentElement;
  const owner = pane.parentElement;
  const context = { surface: "preview", docMode: "preview", rootID: "doc1" };
  assert.equal(nativePreviewContentOf(node, context), typography);
  assert.equal(nativePreviewContentOf(node, { ...context, rootID: null }), null);
  assert.equal(nativePreviewContentOf(node, { ...context, surface: "ai-message" }), null);
  pane.setAttribute("class", "protyle-preview fn__none");
  assert.equal(nativePreviewContentOf(node, context), null);
  pane.setAttribute("class", "protyle-preview");
  node.isConnected = false;
  assert.equal(nativePreviewContentOf(node, context), null);
  node.isConnected = true;
  owner.setAttribute("class", "protyle agent-chat__body");
  assert.equal(nativePreviewContentOf(node, context), null);
});

test("editable and detached surface sets are explicit", () => {
  for (const name of ["editor", "doc-title", "table-cell"]) {
    assert.equal(isEditableRenderSurface(name), true, name);
  }
  for (const name of ["editor-readonly", "ai-message", "preview", "export-bake", "mindmap", "unknown"]) {
    assert.equal(isEditableRenderSurface(name), false, name);
  }
  for (const name of ["export-bake", "export-image", "export-window"]) {
    assert.equal(isDetachedRenderSurface(name), true, name);
  }
  assert.equal(isDetachedRenderSurface("editor"), false);
});

test("doc attributes accept prefixed, unprefixed and false-ish values", () => {
  assert.equal(docEngineFromAttributes({ "custom-katexmath": "1" }), "katex");
  assert.equal(docEngineFromAttributes({ katexmath: "1" }), "katex");
  assert.equal(docEngineFromAttributes({ "custom-typstmath": "1" }), "typst");
  assert.equal(docEngineFromAttributes({ typstmath: "true" }), "typst");
  assert.equal(docEngineFromAttributes({ "custom-katexmath": "0", "custom-typstmath": "1" }), "typst");
  assert.equal(docEngineFromAttributes({ "custom-katexmath": "false", "custom-typstmath": "1" }), "typst");
  assert.equal(docEngineFromAttributes({ "custom-katexmath": "1", "custom-typstmath": "1" }), "katex");
  assert.equal(docEngineFromAttributes({}), null);
  assert.equal(docEngineFromAttributes(null), null);
  assert.equal(docEngineFromAttributes("custom-typstmath=1"), null);
  assert.equal(readDocAttribute({ "custom-typstmath": "1" }, "custom-typstmath"), "1");
  assert.equal(readDocAttribute({ typstmath: "1" }, "custom-typstmath"), "1");
  assert.equal(readDocAttribute({}, "custom-typstmath"), null);
});
