import assert from "node:assert/strict";
import test from "node:test";
import {
  createSettingsNavigation,
  matchesSetting,
  prepareSettingsActionElement,
  typstSettingsControlClass,
  typstSettingsNativeClass,
  typstSettingsStyles,
} from "../../src/features/settings/settings-layout.ts";

/** 极简 DOM：只需要 classList / querySelectorAll / getAttribute。 */
class FakeClassList {
  constructor() { this.values = new Set(); }
  add(...names) { for (const name of names) this.values.add(name); }
  contains(name) { return this.values.has(name); }
  toString() { return [...this.values].join(" "); }
}
const createElement = (tag, children = []) => {
  const element = {
    tagName: String(tag).toUpperCase(),
    classList: new FakeClassList(),
    attributes: new Map(),
    children,
    setAttribute(name, value) { this.attributes.set(name, String(value)); },
    getAttribute(name) { return this.attributes.get(name) ?? null; },
    querySelectorAll(selector) {
      const wanted = selector === "input" ? ["INPUT"]
        : selector === "button" ? ["BUTTON"]
        : selector === "select" ? ["SELECT"]
        : selector === "textarea" ? ["TEXTAREA"] : [];
      return children.filter((child) => wanted.includes(child.tagName));
    },
  };
  return element;
};

test("prepareSettingsActionElement keeps identity and adds the shared layout class", () => {
  const box = createElement("div");
  assert.equal(prepareSettingsActionElement(box), box, "no wrapper is introduced");
  assert.equal(box.classList.contains(typstSettingsControlClass), true);
});

test("native controls are upgraded to SiYuan b3 components without duplicates", () => {
  const button = createElement("button");
  button.classList.add("b3-button");
  const select = createElement("select");
  const text = createElement("input");
  text.setAttribute("type", "text");
  const checkbox = createElement("input");
  checkbox.setAttribute("type", "checkbox");
  const file = createElement("input");
  file.setAttribute("type", "file");
  const textarea = createElement("textarea");
  const box = createElement("div", [button, select, text, checkbox, file, textarea]);
  prepareSettingsActionElement(box);

  assert.equal(button.classList.contains("b3-button"), true);
  assert.equal(button.classList.contains("b3-button--outline"), false, "existing b3-button is not downgraded");
  assert.equal(select.classList.contains("b3-select"), true);
  assert.equal(text.classList.contains("b3-text-field"), true);
  assert.equal(textarea.classList.contains("b3-text-field"), true);
  assert.equal(checkbox.classList.contains("b3-text-field"), false, "checkboxes keep their native control");
  assert.equal(file.classList.contains(typstSettingsNativeClass), true, "file inputs get the native container style");
});

test("leaf action elements get b3 classes but not the flex container class", () => {
  const textarea = createElement("textarea");
  prepareSettingsActionElement(textarea);
  assert.equal(textarea.classList.contains(typstSettingsControlClass), false, "a textarea must not become a flex container");
  assert.equal(textarea.classList.contains("typst-settings-leaf"), true);
  assert.equal(textarea.classList.contains("b3-text-field"), true);

  const select = createElement("select");
  prepareSettingsActionElement(select);
  assert.equal(select.classList.contains(typstSettingsControlClass), false);
  assert.equal(select.classList.contains("b3-select"), true);
});

test("styles cover wrapping, long content and the 720px stack breakpoint", () => {
  assert.match(typstSettingsStyles, /\.typst-settings-control\s*\{[^}]*flex-wrap: wrap/s);
  assert.match(typstSettingsStyles, /max-width: 100%/);
  assert.match(typstSettingsStyles, /@media \(max-width: 720px\)/);
  assert.match(typstSettingsStyles, /flex-direction: column/);
  assert.match(typstSettingsStyles, /:has\(> \.typst-settings-control\)/, "host row is widened only for our items");
});

test("settings search ignores case and character width and requires every query term", () => {
  assert.equal(matchesSetting("  ＣＴＲＬ   悬停 ", "输入辅助 仅按住 Ctrl 时触发悬停帮助"), true);
  assert.equal(matchesSetting("spacing font", "Font size and line spacing"), true);
  assert.equal(matchesSetting("spacing color", "Font size and line spacing"), false);
  assert.equal(matchesSetting("   ", "Editor"), true);
});

function navigationFixture(grouped = false) {
  const doc = {
    createElement(tag) {
      const element = createElement(tag);
      element.classList.remove = name => element.classList.values.delete(name);
      element.classList.toggle = (name, on) => on ? element.classList.add(name) : element.classList.remove(name);
      element.value = "";
      element.querySelector = () => null;
      element.remove = () => {
        const siblings = element.parentElement?.children;
        if (siblings) siblings.splice(siblings.indexOf(element), 1);
        element.parentElement = null;
      };
      element.append = (...nodes) => {
        for (const node of nodes) {
          if (typeof node === "string") { element.textContent = node; continue; }
          node.remove();
          element.children.push(node);
          node.parentElement = element;
        }
        Object.defineProperty(element,"childElementCount", { configurable: true, get: () => element.children.length });
      };
      element.contains = node => node === element || element.children.some(child => child.contains(node));
      return element;
    },
  };
  const content = doc.createElement("div");
  const nav = createSettingsNavigation(doc);
  const rows = [];
  for (const [group, title, label] of [["Editor","Shortcuts","Ctrl"], ["Editor","Spacing","Margin"], ["Export","Copy","Clipboard"]]) {
    const row = doc.createElement("div");
    const control = doc.createElement("div");
    const nested = doc.createElement("label");
    nested.textContent = label;
    control.querySelectorAll = () => [nested];
    control.closest = selector => selector === ".b3-dialog__content" ? content : row;
    row.append(control);
    rows.push(row);
    content.append(row);
    nav.register(control,group,title,"", grouped ? (group === "Editor" ? "Editing" : "Data") : "");
  }
  return { content, nav, rows, doc };
}

test("category navigation preserves live controls, filters nested labels and survives reopening", () => {
  const { content, nav, rows } = navigationFixture();
  const control = rows[0].children[0];
  nav.mount();
  const [toolbar, rail, pane] = content.children[0].children;
  const [search, result] = toolbar.children;
  const [buttons, select] = rail.children;
  const [empty, editor, exports] = pane.children;
  assert.equal(select.value, "Editor");
  assert.equal(editor.hidden, false);
  assert.equal(exports.hidden, true);
  control.value = "unsaved";
  buttons.children[2].onclick();
  assert.equal(select.value, "Export");
  assert.equal(exports.hidden, false);
  search.value = "ctrl";
  search.oninput();
  assert.equal(select.value, "");
  assert.match(result.textContent, /^1 /);
  assert.equal(buttons.children[2].disabled, true);
  assert.equal(editor.hidden, false);
  assert.equal(rows[0].classList.contains("typst-settings-filtered"), false);
  assert.equal(rows[1].classList.contains("typst-settings-filtered"), true);
  search.value = "unsaved";
  search.oninput();
  assert.equal(empty.hidden, false, "user-entered values are excluded from the search");
  search.onkeydown({key:"Escape",preventDefault(){},stopPropagation(){}});
  assert.equal(search.value, "");
  assert.equal(empty.hidden, true);
  select.value = "Export";
  select.onchange();
  assert.equal(buttons.children[2].getAttribute("aria-pressed"), "true");
  nav.dispose();
  nav.dispose();
  assert.deepEqual(content.children,rows);
  assert.equal(rows[0].children[0],control);
  assert.equal(control.value, "unsaved");
  assert.ok(rows.every(row => !row.classList.contains("typst-settings-filtered")));
  nav.mount();
  assert.equal(content.children.length,1);
  assert.equal(content.contains(control),true);
});

test("navigation leaves an unfamiliar host layout untouched", () => {
  const { content, nav, rows, doc } = navigationFixture();
  const foreign = doc.createElement("aside");
  content.append(foreign);
  nav.mount();
  assert.deepEqual(content.children,[...rows,foreign]);
  assert.equal(content.classList.contains("typst-settings-host"),false);
});

test("search expands matching branches and a narrow-screen choice updates the tree", () => {
  const { nav, content } = navigationFixture(true);
  nav.mount();
  const [toolbar, rail] = content.children[0].children;
  const [search] = toolbar.children;
  const [list, select] = rail.children;
  const [, editing, data] = list.children;
  assert.equal(editing.children[0].textContent, "Editing");
  assert.equal(data.children[0].textContent, "Data");
  data.open = false;
  search.value = "data clipboard";
  search.oninput();
  assert.equal(data.open, true);
  assert.equal(editing.children[1].disabled, true);
  assert.equal(data.children[1].disabled, false);
  select.value = "Export";
  select.onchange();
  assert.equal(data.children[1].getAttribute("aria-pressed"), "true");
  nav.dispose();
});

test("checkbox descriptions are clickable and keyboard shortcuts remain literal text", () => {
  const { nav, doc, rows } = navigationFixture();
  const description = doc.createElement("div");
  const checkbox = doc.createElement("input");
  description.textContent = "Press Ctrl+Z to restore $$";
  rows[0].querySelector = selector => selector === ".b3-label__text" ? description : checkbox;
  const create = doc.createElement;
  doc.createElement = tag => {
    const node = create(tag);
    node.replaceChildren = (...nodes) => { node.parts = nodes; };
    return node;
  };
  description.replaceChildren = label => { description.label = label; };
  nav.mount();
  assert.ok(checkbox.id);
  assert.equal(description.label.htmlFor, checkbox.id);
  assert.deepEqual(description.label.parts.map(part => part.textContent ?? part), ["Press ", "Ctrl+Z", " to restore ", "$$", ""]);
  nav.dispose();
});
