import assert from "node:assert/strict";
import test from "node:test";
import {
  buildEditorSettingsItems,
  createEditorSettingsStore,
  defaultEditorSettings,
  editorSettingsPatch,
  maxEditorIndentWidth,
  minEditorIndentWidth,
  parseEditorSettings,
} from "../../src/features/settings/editor-settings.ts";

/** 极简 DOM 替身：够测结构、属性与事件。 */
const createFakeDocument = () => {
  const createElement = (tag) => {
    const element = {
      tagName: String(tag).toUpperCase(),
      attributes: new Map(),
      listeners: [],
      children: [],
      textContent: "",
      value: "",
      checked: false,
      parentNode: null,
      setAttribute(name, value) { this.attributes.set(name, String(value)); },
      getAttribute(name) { return this.attributes.get(name) ?? null; },
      removeAttribute(name) { this.attributes.delete(name); },
      append(...nodes) { for (const node of nodes) { node.parentNode = this; this.children.push(node); } },
      addEventListener(type, listener) { this.listeners.push({ type, listener }); },
      fire(type, event = {}) { for (const entry of this.listeners) if (entry.type === type) entry.listener(event); },
    };
    return element;
  };
  return { createElement };
};

const controls = (items) => {
  const found = [];
  const visit = (node) => {
    if (!node || typeof node !== "object") return;
    const marker = node.getAttribute?.("data-editor-setting");
    if (marker) found.push(node);
    for (const child of node.children ?? []) visit(child);
  };
  for (const item of items) visit(item.element);
  return found;
};

const bySetting = (items, name) => controls(items).find((node) => node.getAttribute("data-editor-setting") === name);

test("defaults preserve the pre-change behaviour: tab indentation, everything else on", () => {
  assert.deepEqual(defaultEditorSettings, {
    autoInlineMath: true,
    restoreSymbols: true,
    indentMode: "tab",
    indentWidth: 4,
    indentGuides: true,
    enterAction: "newline",
    swapEnterShiftEnter: false,
    enterTarget: "nextLineEnd",
    renderFailure: "immediate",
  });
  assert.equal(parseEditorSettings(undefined), defaultEditorSettings);
  assert.equal(parseEditorSettings(null), defaultEditorSettings);
  assert.equal(parseEditorSettings("nope"), defaultEditorSettings);
  assert.equal(parseEditorSettings([]), defaultEditorSettings);
});

test("invalid fields fall back per field and warn once; unknown fields are ignored", () => {
  const warnings = [];
  const parsed = parseEditorSettings({
    autoInlineMath: "yes",
    restoreSymbols: false,
    indentMode: "tabs",
    indentWidth: 3.9,
    indentGuides: 0,
    futureField: { nested: true },
  }, (message) => warnings.push(message));
  assert.equal(warnings.length, 1);
  assert.match(warnings[0], /autoInlineMath/);
  assert.match(warnings[0], /indentMode/);
  assert.equal(parsed.autoInlineMath, true);
  assert.equal(parsed.restoreSymbols, false);
  assert.equal(parsed.indentMode, "tab");
  assert.equal(parsed.indentWidth, 3, "truncated width inside 1..8 is usable, not reverted");
  assert.equal(parsed.indentGuides, true);
  assert.equal(Object.hasOwn(parsed, "futureField"), false);
});

test("width is clamped to the documented 1..8 range and warns for out-of-range values", () => {
  assert.equal(parseEditorSettings({ indentWidth: 0 }).indentWidth, minEditorIndentWidth);
  assert.equal(parseEditorSettings({ indentWidth: 99 }).indentWidth, maxEditorIndentWidth);
  assert.equal(parseEditorSettings({ indentWidth: -4.7 }).indentWidth, minEditorIndentWidth);
  assert.equal(parseEditorSettings({ indentWidth: 8 }).indentWidth, 8);
  const warnings = [];
  parseEditorSettings({ indentWidth: 0 }, (message) => warnings.push(message));
  assert.equal(warnings.length, 1);
});

test("valid values are kept exactly and only `editor` is patched", () => {
  const parsed = parseEditorSettings({
    autoInlineMath: false,
    restoreSymbols: false,
    indentMode: "spaces",
    indentWidth: 2,
    indentGuides: false,
    enterAction: "finish",
    swapEnterShiftEnter: true,
    enterTarget: "newLine",
    renderFailure: "ghost",
  });
  assert.deepEqual(parsed, {
    autoInlineMath: false,
    restoreSymbols: false,
    indentMode: "spaces",
    indentWidth: 2,
    indentGuides: false,
    enterAction: "finish",
    swapEnterShiftEnter: true,
    enterTarget: "newLine",
    renderFailure: "ghost",
  });
  assert.deepEqual(editorSettingsPatch(parsed), { editor: parsed });
});

test("enter and failure-policy enums fall back per field on invalid values", () => {
  const warnings = [];
  const parsed = parseEditorSettings({
    enterAction: "submit",
    swapEnterShiftEnter: "yes",
    enterTarget: "previousLine",
    renderFailure: "katex",
  }, (message) => warnings.push(message));
  assert.equal(warnings.length, 1);
  for (const key of ["enterAction", "swapEnterShiftEnter", "enterTarget", "renderFailure"]) {
    assert.match(warnings[0], new RegExp(key));
  }
  assert.equal(parsed.enterAction, "newline");
  assert.equal(parsed.swapEnterShiftEnter, false);
  assert.equal(parsed.enterTarget, "nextLineEnd");
  assert.equal(parsed.renderFailure, "immediate");
});

test("store only commits after a successful merged write and queues concurrent updates", async () => {
  const writes = [];
  let releaseFirst;
  const firstGate = new Promise((resolve) => { releaseFirst = resolve; });
  const store = createEditorSettingsStore(defaultEditorSettings, async (patch) => {
    writes.push(patch);
    if (writes.length === 1) await firstGate;
  });
  const first = store.update({ indentMode: "spaces" });
  const second = store.update({ indentWidth: 2 });
  await new Promise((resolve) => setTimeout(resolve, 0));
  assert.equal(writes.length, 1, "second update waits for the first confirmed write");
  releaseFirst();
  const firstResult = await first;
  const secondResult = await second;
  assert.equal(firstResult.ok, true);
  assert.equal(secondResult.ok, true);
  assert.deepEqual(writes[0], { editor: { ...defaultEditorSettings, indentMode: "spaces" } });
  assert.deepEqual(writes[1], {
    editor: { ...defaultEditorSettings, indentMode: "spaces", indentWidth: 2 },
  });
  assert.deepEqual(store.get(), { ...defaultEditorSettings, indentMode: "spaces", indentWidth: 2 });
});

test("store keeps the confirmed value when the write throws or rejects", async () => {
  const store = createEditorSettingsStore(defaultEditorSettings, async () => {
    throw new Error("host refused");
  });
  const result = await store.update({ indentGuides: false });
  assert.equal(result.ok, false);
  assert.match(result.reason, /host refused/);
  assert.deepEqual(store.get(), defaultEditorSettings);
});

test("panel renders nine labelled controls with the stored values and persists changes", async () => {
  const { createElement } = createFakeDocument();
  const writes = [];
  const store = createEditorSettingsStore(
    {
      autoInlineMath: false,
      restoreSymbols: true,
      indentMode: "spaces",
      indentWidth: 6,
      indentGuides: false,
      enterAction: "finish",
      swapEnterShiftEnter: true,
      enterTarget: "nextLineStart",
      renderFailure: "ghost",
    },
    async (patch) => { writes.push(patch); },
  );
  const items = buildEditorSettingsItems({ createElement }, store);
  assert.equal(items.length, 9);
  for (const item of items) {
    assert.equal(typeof item.title, "string");
    assert.equal(typeof item.description, "string");
    assert.ok(item.element);
  }

  const auto = bySetting(items, "autoInlineMath");
  const restore = bySetting(items, "restoreSymbols");
  const mode = bySetting(items, "indentMode");
  const width = bySetting(items, "indentWidth");
  const guides = bySetting(items, "indentGuides");
  const enterAction = bySetting(items, "enterAction");
  const swapEnter = bySetting(items, "swapEnterShiftEnter");
  const enterTarget = bySetting(items, "enterTarget");
  const failure = bySetting(items, "renderFailure");
  assert.equal(auto.checked, false);
  assert.equal(restore.checked, true);
  assert.equal(mode.value, "spaces");
  assert.equal(width.value, "6");
  assert.equal(guides.checked, false);
  assert.equal(enterAction.value, "finish");
  assert.equal(swapEnter.checked, true);
  assert.equal(enterTarget.value, "nextLineStart");
  assert.equal(failure.value, "ghost");

  auto.checked = true;
  auto.fire("change");
  guides.checked = true;
  guides.fire("change");
  enterTarget.value = "newLine";
  enterTarget.fire("change");
  failure.value = "fallback";
  failure.fire("change");
  await new Promise((resolve) => setTimeout(resolve, 0));
  assert.equal(writes.length, 4);
  assert.equal(writes[0].editor.autoInlineMath, true);
  assert.equal(writes[1].editor.indentGuides, true);
  assert.equal(writes[2].editor.enterTarget, "newLine");
  assert.equal(writes[3].editor.renderFailure, "fallback");
  assert.equal(store.get().autoInlineMath, true);
  assert.equal(store.get().indentGuides, true);
  assert.equal(store.get().enterTarget, "newLine");
  assert.equal(store.get().renderFailure, "fallback");
  assert.equal(store.get().enterAction, "finish", "untouched fields survive later writes");
});

test("panel rolls the control back and shows the reason when saving fails", async () => {
  const { createElement } = createFakeDocument();
  let attempt = 0;
  const store = createEditorSettingsStore(defaultEditorSettings, async () => {
    attempt += 1;
    if (attempt === 1) throw new Error("readback mismatch");
  });
  const items = buildEditorSettingsItems({ createElement }, store);
  const auto = bySetting(items, "autoInlineMath");
  auto.checked = false;
  auto.fire("change");
  assert.equal(auto.checked, false, "optimistic UI before the write settles");
  await new Promise((resolve) => setTimeout(resolve, 0));
  assert.equal(auto.checked, true, "failed write rolls the checkbox back to the confirmed value");
  const statuses = [];
  const visit = (node) => {
    if (!node || typeof node !== "object") return;
    if (node.getAttribute?.("data-editor-settings-status") === "1") statuses.push(node.textContent);
    for (const child of node.children ?? []) visit(child);
  };
  visit(items[0].element);
  assert.ok(statuses.some((text) => /readback mismatch/.test(text)), statuses.join(" | "));
});
