import assert from "node:assert/strict";
import test from "node:test";
import {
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
