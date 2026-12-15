import assert from "node:assert/strict";
import test from "node:test";
import { installFormulaToolbar } from "../../src/editor/formula-toolbar.ts";

class Control extends EventTarget {
  constructor(tag, attrs = {}) {
    super();
    this.tagName = tag.toUpperCase();
    this.ownerDocument = { createElement: name => new Control(name) };
    this.parentElement = null;
    this.children = [];
    this.attrs = new Map(Object.entries(attrs));
    this.classList = { contains: name => this.getAttribute("class") === name };
    this.style = { order: "" };
  }
  get parentNode() { return this.parentElement; }
  get nextSibling() { return this.parentElement.children[this.parentElement.children.indexOf(this) + 1] ?? null; }
  get nextElementSibling() { return this.nextSibling; }
  get title() { return this.getAttribute("title") ?? ""; }
  set title(value) { this.setAttribute("title", value); }
  getAttribute(key) { return this.attrs.get(key) ?? null; }
  setAttribute(key, value) { this.attrs.set(key, value); }
  hasAttribute(key) { return this.attrs.has(key); }
  removeAttribute(key) { this.attrs.delete(key); }
  toggleAttribute(key, value) { if (value) this.setAttribute(key, ""); else this.removeAttribute(key); }
  querySelectorAll(selector) {
    return this.children.flatMap(child => {
      const match = selector.startsWith(".") ? child.classList.contains(selector.slice(1))
        : selector.startsWith("[") ? child.hasAttribute(selector.slice(1, -1))
        : child.tagName === selector.toUpperCase();
      return [...(match ? [child] : []), ...child.querySelectorAll(selector)];
    });
  }
  querySelector(selector) { return this.querySelectorAll(selector)[0] ?? null; }
  remove() {
    if (this.parentElement) this.parentElement.children.splice(this.parentElement.children.indexOf(this), 1);
    this.parentElement = null;
  }
  insertBefore(node, next) {
    node.remove();
    this.children.splice(next ? this.children.indexOf(next) : this.children.length, 0, node);
    node.parentElement = this;
  }
  append(...nodes) { for (const node of nodes) this.insertBefore(node, null); }
}

function setup() {
  const panel = new Control("div");
  const header = new Control("div", { class: "block__icons" });
  const title = new Control("span", { class: "resize__move" });
  const spacer = () => new Control("span", { class: "fn__space" });
  const refresh = new Control("button", { "data-type": "refresh", "aria-label": "Refresh" });
  const find = new Control("button", { "data-typst-native-find": "1", title: "Ctrl+F" });
  const controls = new Control("span", { class: "typst-assist-controls" });
  const issues = new Control("button", { "data-typst-assist-action": "issues", hidden: "" });
  const format = new Control("button", { "data-typst-assist-action": "format" });
  const close = new Control("button", { "data-type": "close" });
  const extra = new Control("button", { "data-type": "other" });
  controls.append(format, issues);
  header.append(title, spacer(), refresh, spacer(), controls, extra, find, spacer(), close);
  panel.append(header);
  const original = [...header.children];
  const layout = installFormulaToolbar(panel, ["issues", "find", "format"]);
  const strip = panel.querySelector("[data-typst-formula-toolbar]");
  return { panel, header, title, refresh, find, controls, format, issues, close, extra, original, layout, strip };
}

test("reorder updates live controls without taking over the drag handle, close button or native flags", () => {
  const { header, title, refresh, find, controls, format, issues, close, extra, original, layout, strip } = setup();
  assert.equal(header.children[0], title);
  assert.equal(header.children.at(-1), close);
  assert.equal(extra.parentElement, header);
  assert.equal(refresh.parentElement, strip);
  assert.equal(refresh.title, "Refresh");
  assert.equal(refresh.hasAttribute("data-typst-toolbar-hidden"), true);
  assert.equal(issues.hasAttribute("hidden"), true);
  assert.equal(format.parentElement, controls);
  assert.deepEqual([issues, find, format].map(node => node.style.order), ["0", "1", "2"]);
  layout.update(["refresh", "format", "find"]);
  assert.equal(refresh.hasAttribute("data-typst-toolbar-hidden"), false);
  assert.equal(find.style.order, "2");
  assert.equal(refresh.hasAttribute("data-typst-group-start"), false);
  assert.equal(format.hasAttribute("data-typst-group-start"), true);
  assert.equal(find.hasAttribute("data-typst-group-start"), true);
  layout.update(["find"]);
  assert.equal(find.hasAttribute("data-typst-group-start"), false);
  assert.equal(find.title, "Ctrl+F");
  layout.update([]);
  assert.equal(strip.querySelectorAll("[data-typst-toolbar-hidden]").length, 4);
  layout.dispose();
  layout.update(["find"]);
  assert.deepEqual(header.children, original);
  assert.equal(refresh.hasAttribute("title"), false);
  assert.equal(find.title, "Ctrl+F");
  assert.equal(find.style.order, "");
  assert.equal(header.querySelector("[data-typst-toolbar-hidden]"), null);
});

test("wheel scrolling only takes over vertical wheel events on an overflowing strip", () => {
  const { strip, layout } = setup();
  const wheel = (fields = {}) => !strip.dispatchEvent(Object.assign(new Event("wheel", { cancelable: true }), { deltaY: 20, ...fields }));
  Object.assign(strip, { clientWidth: 240, scrollWidth: 240, scrollLeft: 0 });
  assert.equal(wheel(), false);
  strip.clientWidth = 100;
  for (const fields of [{ ctrlKey: true }, { shiftKey: true }, { deltaX: 5 }]) assert.equal(wheel(fields), false);
  assert.equal(wheel(), true);
  assert.equal(strip.scrollLeft, 20);
  layout.dispose();
  assert.equal(wheel(), false);
});

test("panel reuse, missing headers and repeated cleanup never resurrect old controls", () => {
  const { header, panel, strip, layout } = setup();
  const duplicate = installFormulaToolbar(panel, []);
  duplicate.dispose();
  assert.equal(strip.parentElement, header);
  strip.remove();
  const remaining = [...header.children];
  layout.dispose();
  layout.dispose();
  assert.deepEqual(header.children, remaining);
  header.remove();
  installFormulaToolbar(panel, []).dispose();
  assert.equal(panel.children.length, 0);
});
