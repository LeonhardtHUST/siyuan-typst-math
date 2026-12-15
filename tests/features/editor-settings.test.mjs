import assert from "node:assert/strict";
import test from "node:test";
import {
  buildEditorSettingsItems,
  createEditorSettingsStore,
  defaultEditorSettings,
  defaultToolbarButtons,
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
      replaceChildren(...nodes) { this.children = []; this.append(...nodes); },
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

/** 一个条目里的所有状态行（正常应当恰有一个，且在控件之后）。 */
const statusesOf = (item) => {
  const found = [];
  const visit = (node) => {
    if (!node || typeof node !== "object") return;
    if (node.getAttribute?.("data-editor-settings-status") === "1") found.push(node);
    for (const child of node.children ?? []) visit(child);
  };
  visit(item.element);
  return found;
};

const inlineMarginGroup = (items) => {
  const group = items.find((item) => bySetting([item], "inlineMarginEnabled"));
  assert.ok(group, "the inline-margin settings group must exist");
  return group;
};

test("default editor preferences include host font size and relaxed line spacing", () => {
  assert.deepEqual(defaultEditorSettings, {
    autoInlineMath: true,
    restoreSymbols: true,
    indentMode: "tab",
    indentWidth: 4,
    indentGuides: true,
    enterAction: "newline",
    swapEnterShiftEnter: false,
    enterTarget: "nextLineEnd",
    renderFailure: "ghost",
    inlineMarginEnabled: false,
    inlineMarginLeft: 0,
    inlineMarginRight: 0,
    inlineMarginMode: "adjacent",
    toolbarButtons: defaultToolbarButtons,
    shortcutFind: defaultEditorSettings.shortcutFind,
    shortcutReplace: defaultEditorSettings.shortcutReplace,
    shortcutExportImage: "Ctrl+Alt+D",
    shortcutPin: "Ctrl+Alt+P",
    shortcutClose: "Escape",
    blurCloseEnabled: false,
    wordWrap: true,
    motionFactor: 1,
    autoSaveEnabled: false,
    editorFontSize: 0,
    editorLineHeight: 1.6,
    editorPadding: 8,
    guideOffset: 4,
    autoCorrect: true,
    repeatUndo: true,
    checkSyntax: true,
    rainbow: true,
    hoverTips: true,
    ctrlHover: true,
    releaseHide: true,
    ctrlDocs: true,
    docsTrigger: "ctrlClick",
    uiFont: "",
    monoFont: "",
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
    inlineMarginEnabled: "on",
    inlineMarginLeft: "8px",
    inlineMarginRight: 65,
    inlineMarginMode: "sometimes",
    futureField: { nested: true },
  }, (message) => warnings.push(message));
  assert.equal(warnings.length, 1);
  assert.match(warnings[0], /autoInlineMath/);
  assert.match(warnings[0], /indentMode/);
  assert.match(warnings[0], /inlineMarginEnabled/);
  assert.match(warnings[0], /inlineMarginLeft/);
  assert.match(warnings[0], /inlineMarginRight/);
  assert.match(warnings[0], /inlineMarginMode/);
  assert.equal(parsed.autoInlineMath, true);
  assert.equal(parsed.restoreSymbols, false);
  assert.equal(parsed.indentMode, "tab");
  assert.equal(parsed.indentWidth, 3, "truncated width inside 1..8 is usable, not reverted");
  assert.equal(parsed.indentGuides, true);
  assert.equal(parsed.inlineMarginEnabled, false, "non-boolean enable flag falls back to disabled");
  assert.equal(parsed.inlineMarginLeft, 0, "non-numeric px falls back to the 0 default");
  assert.equal(parsed.inlineMarginRight, 64, "out-of-range px is clamped into 0..64");
  assert.equal(parsed.inlineMarginMode, "adjacent");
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

test("inline margin px is clamped to 0..64, truncated and never becomes NaN", () => {
  const margins = (raw) => {
    const parsed = parseEditorSettings(raw, () => {});
    return [parsed.inlineMarginLeft, parsed.inlineMarginRight];
  };
  assert.deepEqual(margins({ inlineMarginLeft: 0, inlineMarginRight: 0 }), [0, 0]);
  assert.deepEqual(margins({ inlineMarginLeft: 64, inlineMarginRight: 64 }), [64, 64]);
  assert.deepEqual(margins({ inlineMarginLeft: 65, inlineMarginRight: 1000 }), [64, 64]);
  assert.deepEqual(margins({ inlineMarginLeft: -3, inlineMarginRight: -0.5 }), [0, 0]);
  assert.deepEqual(margins({ inlineMarginLeft: 12.9, inlineMarginRight: 0.9 }), [12, 0]);
  for (const junk of [Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY, "12", true, {}, null]) {
    assert.deepEqual(margins({ inlineMarginLeft: junk, inlineMarginRight: junk }), [0, 0], `${String(junk)} must fall back`);
  }
  const warnings = [];
  parseEditorSettings({ inlineMarginLeft: 65, inlineMarginRight: -1 }, (message) => warnings.push(message));
  assert.equal(warnings.length, 1);
  assert.match(warnings[0], /inlineMarginLeft/);
  assert.match(warnings[0], /inlineMarginRight/);
  const clean = [];
  parseEditorSettings({
    inlineMarginEnabled: true,
    inlineMarginLeft: 0,
    inlineMarginRight: 64,
    inlineMarginMode: "always",
  }, (message) => clean.push(message));
  assert.deepEqual(clean, [], "valid margin values (including 0) must not warn");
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
    inlineMarginEnabled: true,
    inlineMarginLeft: 12,
    inlineMarginRight: 0,
    inlineMarginMode: "always",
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
    inlineMarginEnabled: true,
    inlineMarginLeft: 12,
    inlineMarginRight: 0,
    inlineMarginMode: "always",
    toolbarButtons: defaultToolbarButtons,
    shortcutFind: defaultEditorSettings.shortcutFind,
    shortcutReplace: defaultEditorSettings.shortcutReplace,
    shortcutExportImage: "Ctrl+Alt+D",
    shortcutPin: "Ctrl+Alt+P",
    shortcutClose: "Escape",
    blurCloseEnabled: false,
    wordWrap: true,
    motionFactor: 1,
    autoSaveEnabled: false,
    editorFontSize: 0,
    editorLineHeight: 1.6,
    editorPadding: 8,
    guideOffset: 4,
    autoCorrect: true,
    repeatUndo: true,
    checkSyntax: true,
    rainbow: true,
    hoverTips: true,
    ctrlHover: true,
    releaseHide: true,
    ctrlDocs: true,
    docsTrigger: "ctrlClick",
    uiFont: "",
    monoFont: "",
  });
  assert.deepEqual(editorSettingsPatch(parsed), { editor: parsed });
});

test("enter, failure-policy and inline-margin enums fall back per field on invalid values", () => {
  const warnings = [];
  const parsed = parseEditorSettings({
    enterAction: "submit",
    swapEnterShiftEnter: "yes",
    enterTarget: "previousLine",
    renderFailure: "katex",
    inlineMarginMode: "auto",
  }, (message) => warnings.push(message));
  assert.equal(warnings.length, 1);
  for (const key of ["enterAction", "swapEnterShiftEnter", "enterTarget", "renderFailure", "inlineMarginMode"]) {
    assert.match(warnings[0], new RegExp(key));
  }
  assert.equal(parsed.enterAction, "newline");
  assert.equal(parsed.swapEnterShiftEnter, false);
  assert.equal(parsed.enterTarget, "nextLineEnd");
  assert.equal(parsed.renderFailure, "ghost");
  assert.equal(parsed.inlineMarginMode, "adjacent");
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

test("panel includes the toolbar and persists Enter and inline margin preferences", async () => {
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
      inlineMarginEnabled: true,
      inlineMarginLeft: 12,
      inlineMarginRight: 0,
      inlineMarginMode: "adjacent",
      uiFont: "",
      monoFont: "",
    },
    async (patch) => { writes.push(patch); },
  );
  const items = buildEditorSettingsItems({ createElement }, store);
  assert.equal(items.length, 22);
  const assistance = items.filter(item => item.section === "assistance");
  assert.equal(assistance.length, 9);
  for (const item of assistance) {
    assert.equal(item.element.children[0].getAttribute("aria-label"), item.title);
    assert.ok(item.description && !item.description.startsWith("assist."));
  }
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
  const failure = bySetting(items, "renderFailure");
  const inlineEnabled = bySetting(items, "inlineMarginEnabled");
  const inlineLeft = bySetting(items, "inlineMarginLeft");
  const inlineRight = bySetting(items, "inlineMarginRight");
  const inlineMode = bySetting(items, "inlineMarginMode");
  assert.equal(auto.checked, false);
  assert.equal(restore.checked, true);
  assert.equal(mode.value, "spaces");
  assert.equal(width.value, "6");
  assert.equal(guides.checked, false);
  // 旧配置 swap=true + finish 等价于“Enter 换行，Shift+Enter 完成”。
  assert.equal(enterAction.value, "newline");
  assert.equal(failure.value, "ghost");
  assert.equal(inlineEnabled.checked, true);
  assert.equal(inlineLeft.value, "12");
  assert.equal(inlineRight.value, "0");
  assert.equal(inlineMode.value, "adjacent");

  auto.checked = true;
  auto.fire("change");
  guides.checked = true;
  guides.fire("change");
  enterAction.value = "finish";
  enterAction.fire("change");
  failure.value = "fallback";
  failure.fire("change");
  inlineEnabled.checked = false;
  inlineEnabled.fire("change");
  inlineLeft.value = "20";
  inlineLeft.fire("change");
  inlineRight.value = "8";
  inlineRight.fire("change");
  inlineMode.value = "always";
  inlineMode.fire("change");
  await new Promise((resolve) => setTimeout(resolve, 0));
  assert.equal(writes.length, 8);
  assert.equal(writes[0].editor.autoInlineMath, true);
  assert.equal(writes[1].editor.indentGuides, true);
  assert.equal(writes[2].editor.enterAction, "finish");
  assert.equal(writes[2].editor.swapEnterShiftEnter, false);
  assert.equal(writes[3].editor.renderFailure, "fallback");
  assert.equal(writes[4].editor.inlineMarginEnabled, false);
  assert.equal(writes[5].editor.inlineMarginLeft, 20);
  assert.equal(writes[6].editor.inlineMarginRight, 8);
  assert.equal(writes[7].editor.inlineMarginMode, "always");
  assert.equal(store.get().autoInlineMath, true);
  assert.equal(store.get().indentGuides, true);
  assert.equal(store.get().renderFailure, "fallback");
  assert.equal(store.get().enterAction, "finish");
  assert.equal(store.get().inlineMarginEnabled, false);
  assert.equal(store.get().inlineMarginLeft, 20);
  assert.equal(store.get().inlineMarginRight, 8);
  assert.equal(store.get().inlineMarginMode, "always");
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

test("inline-margin group keeps one status row after its controls and clamps both px inputs", async () => {
  const { createElement } = createFakeDocument();
  const writes = [];
  const store = createEditorSettingsStore(defaultEditorSettings, async (patch) => { writes.push(patch); });
  const items = buildEditorSettingsItems({ createElement }, store);
  const group = inlineMarginGroup(items);
  const enabled = bySetting([group], "inlineMarginEnabled");
  const left = bySetting([group], "inlineMarginLeft");
  const right = bySetting([group], "inlineMarginRight");
  const mode = bySetting([group], "inlineMarginMode");

  assert.equal(enabled.checked, false, "the group is off by default");
  for (const [input, stored] of [[left, "0"], [right, "0"]]) {
    assert.equal(input.getAttribute("type"), "number");
    assert.equal(input.getAttribute("min"), "0");
    assert.equal(input.getAttribute("max"), "64");
    assert.equal(input.getAttribute("step"), "1");
    assert.equal(input.value, stored);
  }
  assert.equal(mode.value, "adjacent");
  assert.deepEqual(mode.children.map((option) => option.getAttribute("value")), ["adjacent", "always"]);
  // 状态行在控件之后：行是第一个子节点，状态是最后一个子节点且只有一个。
  const children = group.element.children;
  assert.equal(children[0].getAttribute("data-editor-settings-status"), null, "the controls row comes first");
  assert.equal(children[children.length - 1].getAttribute("data-editor-settings-status"), "1");
  assert.equal(statusesOf(group).length, 1);

  left.value = "999";
  left.fire("change");
  await new Promise((resolve) => setTimeout(resolve, 0));
  assert.equal(store.get().inlineMarginLeft, 64);
  assert.equal(left.value, "64", "confirmed value is written back, so the control shows the clamp");

  right.value = "-3";
  right.fire("change");
  await new Promise((resolve) => setTimeout(resolve, 0));
  assert.equal(store.get().inlineMarginRight, 0);
  assert.equal(right.value, "0");

  left.value = "abc";
  left.fire("change");
  await new Promise((resolve) => setTimeout(resolve, 0));
  assert.equal(store.get().inlineMarginLeft, 64, "non-numeric input keeps the confirmed value");
  assert.equal(writes.length, 3);
});

test("a failed inline-margin write rolls every control in the group back to the confirmed values", async () => {
  const { createElement } = createFakeDocument();
  const store = createEditorSettingsStore(
    { ...defaultEditorSettings, inlineMarginEnabled: true, inlineMarginLeft: 12, inlineMarginRight: 4 },
    async () => { throw new Error("host refused"); },
  );
  const items = buildEditorSettingsItems({ createElement }, store);
  const group = inlineMarginGroup(items);
  const left = bySetting([group], "inlineMarginLeft");
  const right = bySetting([group], "inlineMarginRight");
  const mode = bySetting([group], "inlineMarginMode");

  left.value = "30";
  left.fire("change");
  mode.value = "always";
  mode.fire("change");
  await new Promise((resolve) => setTimeout(resolve, 10));

  assert.equal(left.value, "12", "failed write restores the confirmed left margin");
  assert.equal(right.value, "4", "untouched controls also resync to the confirmed value");
  assert.equal(mode.value, "adjacent");
  assert.equal(store.get().inlineMarginLeft, 12);
  assert.equal(store.get().inlineMarginMode, "adjacent");
  const statuses = statusesOf(group);
  assert.equal(statuses.length, 1);
  assert.match(statuses[0].textContent, /host refused/, "the shared status row shows the write failure");
});

test("the width select offers every value the parser accepts (1..8)", () => {
  const { createElement } = createFakeDocument();
  const store = createEditorSettingsStore(defaultEditorSettings, async () => {});
  const items = buildEditorSettingsItems({ createElement }, store);
  const width = bySetting(items, "indentWidth");
  const values = width.children.map((option) => option.getAttribute("value"));
  const expected = [];
  for (let value = minEditorIndentWidth; value <= maxEditorIndentWidth; value += 1) expected.push(String(value));
  assert.deepEqual(values, expected, "every accepted width must be selectable, otherwise the select renders empty");
  for (const stored of [1, 5, 7]) {
    const custom = createEditorSettingsStore({ ...defaultEditorSettings, indentWidth: stored }, async () => {});
    const rendered = bySetting(buildEditorSettingsItems({ createElement }, custom), "indentWidth");
    assert.equal(rendered.value, String(stored));
    assert.ok(values.includes(String(stored)), `${stored} must have an option`);
  }
});

test("a stale failed write never rolls the control back over a newer intent", async () => {
  const { createElement } = createFakeDocument();
  let attempt = 0;
  const store = createEditorSettingsStore(defaultEditorSettings, async () => {
    attempt += 1;
    if (attempt === 1) throw new Error("readback mismatch");
  });
  const items = buildEditorSettingsItems({ createElement }, store);
  const auto = bySetting(items, "autoInlineMath");
  assert.equal(auto.checked, true);
  // 用户连续两次把同一个开关拨到 false：第一次写入失败，第二次成功。
  auto.checked = false;
  auto.fire("change");
  auto.checked = false;
  auto.fire("change");
  await new Promise((resolve) => setTimeout(resolve, 10));
  assert.equal(attempt, 2, "both intents are written (the old per-event guard was dead code)");
  assert.equal(store.get().autoInlineMath, false);
  assert.equal(auto.checked, false, "the stale failure must not restore the previous value in the UI");
});

test("the status keeps saying saving until every write for that control settled", async () => {
  const { createElement } = createFakeDocument();
  const statusText = [];
  const collectStatus = (item) => {
    const visit = (node) => {
      if (!node || typeof node !== "object") return;
      if (node.getAttribute?.("data-editor-settings-status") === "1") statusText.push(node);
      for (const child of node.children ?? []) visit(child);
    };
    visit(item.element);
    return statusText[statusText.length - 1];
  };
  let release;
  const gate = new Promise((resolve) => { release = resolve; });
  let attempt = 0;
  const store = createEditorSettingsStore(defaultEditorSettings, async () => {
    attempt += 1;
    if (attempt === 2) await gate;
  });
  const items = buildEditorSettingsItems({ createElement }, store);
  const status = collectStatus(items[4]);
  const guides = bySetting(items, "indentGuides");
  guides.checked = false;
  guides.fire("change");
  guides.checked = false;
  guides.fire("change");
  await new Promise((resolve) => setTimeout(resolve, 10));
  assert.equal(attempt, 2);
  assert.equal(status.textContent, "保存中…", "the first write finished but the second is still in flight");
  release();
  await new Promise((resolve) => setTimeout(resolve, 10));
  assert.equal(status.textContent, "已保存");
});

test("each item keeps its save status below the control (not before the label)", () => {
  const { createElement } = createFakeDocument();
  const store = createEditorSettingsStore(defaultEditorSettings, async () => {});
  const items = buildEditorSettingsItems({ createElement }, store);
  for (const item of items) {
    const children = item.element.children;
    const last = children[children.length - 1];
    assert.equal(last.getAttribute("data-editor-settings-status"), "1", `${item.title}: status must be the last child`);
  }
});

test("Typst assistance switches persist independently and reject malformed settings", async () => {
  const initial = parseEditorSettings({ autoCorrect: false, repeatUndo: "false" }, () => {});
  assert.equal(initial.autoCorrect, false);
  assert.equal(initial.repeatUndo, true);
  const writes = [];
  const store = createEditorSettingsStore(initial, async patch => { writes.push(patch); });
  await store.update({ ctrlHover: true, releaseHide: false });
  assert.equal(writes[0].editor.ctrlHover, true);
  assert.equal(store.get().releaseHide, false);
  assert.equal(store.get().autoCorrect, false);
});

test("appearance preview follows saved values, reverts failed changes and resets only layout", async () => {
  const store = createEditorSettingsStore({ ...defaultEditorSettings, monoFont: "Test" }, async ({ editor }) => {
    if (editor.editorFontSize === 24) throw new Error("write failed");
  });
  const items = buildEditorSettingsItems(createFakeDocument(), store);
  const group = items.find(item => bySetting([item], "editorFontSize"));
  assert.equal(group.section, "appearance");
  const [, preview, reset] = group.element.children;
  const size = bySetting(items, "editorFontSize");
  for (const value of ["20", "24"]) {
    size.value = value;
    size.fire("change");
    await new Promise(setImmediate);
    assert.equal(size.value, "20");
    assert.match(preview.getAttribute("style"), /font-size:20px;line-height:32px/);
  }
  reset.fire("click");
  await new Promise(setImmediate);
  assert.equal(size.value, "0");
  assert.equal(store.get().monoFont, "Test");
  assert.match(preview.getAttribute("style"), /padding:8px 12px/);
});

test("appearance ignores invalid values independently", () => {
  const parsed = parseEditorSettings({ editorFontSize: 28, editorLineHeight: -1, editorPadding: "12", guideOffset: 6 }, () => {});
  assert.equal(parsed.editorFontSize, 28);
  assert.equal(parsed.editorLineHeight, 1.6);
  assert.equal(parsed.editorPadding, 8);
  assert.equal(parsed.guideOffset, 6);
});

test("documentation preview defaults require Ctrl while saved plain hover remains compatible", () => {
  assert.equal(parseEditorSettings({}).ctrlHover, true);
  assert.equal(parseEditorSettings({ ctrlHover: false }).ctrlHover, false);
  assert.equal(parseEditorSettings({ ctrlHover: false }).docsTrigger, "ctrlClick");
  for (const docsTrigger of ["click", "ctrlClick", "altClick", "shiftClick", "metaClick"]) {
    assert.equal(parseEditorSettings({ docsTrigger }).docsTrigger, docsTrigger);
  }
  const warnings = [];
  const parsed = parseEditorSettings({ docsTrigger: "hover", ctrlDocs: false }, message => warnings.push(message));
  assert.equal(parsed.docsTrigger, "ctrlClick");
  assert.equal(parsed.ctrlDocs, false);
  assert.equal(warnings.length, 1);
  assert.match(warnings[0], /docsTrigger/);
});

test("documentation trigger saves confirmed values and restores the previous value on failure", async () => {
  const writes = [];
  let confirm;
  const pending = new Promise(resolve => { confirm = resolve; });
  const store = createEditorSettingsStore(defaultEditorSettings, async ({ editor }) => {
    writes.push(editor);
    if (editor.docsTrigger === "altClick") await pending;
    if (editor.docsTrigger === "shiftClick") throw new Error("read-back mismatch");
  });
  const items = buildEditorSettingsItems(createFakeDocument(), store);
  const trigger = bySetting(items, "docsTrigger");
  assert.equal(trigger.value, "ctrlClick");
  assert.equal(trigger.children.length, 5);
  trigger.value = "altClick";
  trigger.fire("change");
  await new Promise(setImmediate);
  assert.equal(store.get().docsTrigger, "ctrlClick", "unconfirmed writes must not change active behavior");
  confirm();
  await new Promise(setImmediate);
  assert.equal(store.get().docsTrigger, "altClick");
  assert.equal(trigger.value, "altClick");
  assert.equal(parseEditorSettings(writes[0]).docsTrigger, "altClick", "persisted value survives reload");
  trigger.value = "shiftClick";
  trigger.fire("change");
  await new Promise(setImmediate);
  assert.equal(store.get().docsTrigger, "altClick");
  assert.equal(trigger.value, "altClick");
  assert.equal(store.get().ctrlDocs, true);
  const group = items.find(item => bySetting([item], "docsTrigger"));
  assert.match(group.element.children.at(-1).textContent, /read-back mismatch/);
});

test("toolbar settings preserve an intentional empty layout and strip unknown, fixed and repeated controls", () => {
  assert.deepEqual(defaultToolbarButtons, [
    "autosave", "refresh", "before", "after", "format", "fold", "wrap", "find", "numbering", "history", "export", "pin",
  ]);
  const warnings = [];
  const parse = toolbarButtons => parseEditorSettings({toolbarButtons}, msg => warnings.push(msg)).toolbarButtons;
  assert.deepEqual(parse([]), []);
  assert.deepEqual(parse(["fold", "issues", "pin"]), ["fold", "wrap", "pin"]);
  assert.equal(parseEditorSettings({wordWrap:false}).wordWrap, false);
  assert.deepEqual(parse(undefined), defaultToolbarButtons);
  assert.equal(warnings.length, 0);
  assert.deepEqual(parse(["pin", "find", "close", "unknown", "find", "format", true]), ["pin", "find", "format"]);
  assert.deepEqual(parse("pin"), defaultToolbarButtons);
  assert.deepEqual(parse(["removed"]), defaultToolbarButtons);
  assert.equal(warnings.length, 3);
  assert.ok(warnings.every(msg=>msg.includes("toolbarButtons")));
});

test("find shortcuts record, persist and clear independently from toolbar visibility", async () => {
  const store = createEditorSettingsStore(defaultEditorSettings, async () => {});
  const items = buildEditorSettingsItems(createFakeDocument(), store);
  const key = bySetting(items, "shortcutFind");
  key.fire("keydown", { key: "g", ctrlKey: true, shiftKey: true, preventDefault(){}, stopPropagation(){} });
  bySetting(items, "shortcutReplaceClear").fire("click");
  await new Promise(setImmediate);
  const result = parseEditorSettings(store.get());
  assert.equal(result.shortcutFind, "Ctrl+Shift+G");
  assert.equal(result.shortcutReplace, "");
  assert.deepEqual(result.toolbarButtons, defaultToolbarButtons);
});

test("toolbar controls add, remove, reorder, drag and reset, and cancelled settings restore the preview", async () => {
  let draft = { ...defaultEditorSettings, toolbarButtons: ["format", "pin", "find"] };
  const items = buildEditorSettingsItems(createFakeDocument(), {
    get: () => draft,
    update: async patch => ({ok: true, draft: true, value: draft = {...draft, ...patch}}),
  });
  const page = items.find(item=>item.section === "toolbar");
  const find = (node, key, value) => {
    if (node.getAttribute(key) === value) return node;
    for (const child of node.children) {
      const match = find(child, key, value);
      if (match) return match;
    }
  };
  const row = id => find(page.element, "data-toolbar-item", id);
  const action = (id, name) => find(row(id), "data-toolbar-action", name).fire("click");
  const visible = () => find(page.element, "data-toolbar-list", "visible").children.map(child => child.getAttribute("data-toolbar-item"));
  const preview = find(page.element, "class", "typst-toolbar-preview");
  assert.deepEqual(visible(), draft.toolbarButtons);
  assert.equal(preview.children[0].children.length, 3);
  action("pin", "up");
  assert.deepEqual(draft.toolbarButtons, ["pin", "format", "find"]);
  action("pin", "down");
  action("format", "remove");
  assert.deepEqual(draft.toolbarButtons, ["pin", "find"]);
  action("numbering", "add");
  assert.deepEqual(draft.toolbarButtons, ["pin", "find", "numbering"]);
  row("numbering").fire("dragstart");
  row("pin").fire("drop", { preventDefault(){} });
  assert.deepEqual(draft.toolbarButtons, ["numbering", "pin", "find"]);
  find(page.element, "data-toolbar-action", "reset").fire("click");
  assert.deepEqual(draft.toolbarButtons, defaultToolbarButtons);
  await new Promise(setImmediate);
  draft = { ...draft, toolbarButtons: ["find"] };
  page.syncPreview();
  assert.deepEqual(visible(), ["find"]);
  assert.equal(preview.children[0].children.length, 1);
});

test("animation duration slider accepts fractional values, resets and rolls back a failed write", async () => {
  for (const motionFactor of [0, 0.375, 1, 2]) {
    assert.equal(parseEditorSettings({motionFactor}).motionFactor, motionFactor);
  }
  for (const motionFactor of [-1, "2", null, NaN, Infinity, 3]) {
    assert.equal(parseEditorSettings({motionFactor}, () => {}).motionFactor, 1);
  }
  const store = createEditorSettingsStore(defaultEditorSettings, async ({editor}) => {
    if (editor.motionFactor === 2) throw Error("write failed");
  });
  const items = buildEditorSettingsItems(createFakeDocument(), store);
  const slider = bySetting(items, "motionFactor");
  assert.equal(slider.getAttribute("step"), "any");
  assert.equal(slider.value, "1");
  const [, output, reset] = slider.parentNode.children;
  for (const value of ["0.375", "0", "2"]) {
    slider.value = value;
    slider.fire("input");
    assert.ok(output.textContent.startsWith(value + "×"));
    slider.fire("change");
    await new Promise(setImmediate);
    assert.equal(store.get().motionFactor, value === "2" ? 0 : Number(value));
    assert.equal(slider.value, String(store.get().motionFactor));
  }
  reset.fire("click");
  await new Promise(setImmediate);
  assert.equal(store.get().motionFactor, 1);
});
