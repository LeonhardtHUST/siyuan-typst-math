import assert from "node:assert/strict";
import test from "node:test";
import {
  createEditorSettingsStore,
  defaultEditorSettings,
  defaultToolbarButtons,
  editorSettingsPatch,
  maxEditorIndentWidth,
  minEditorIndentWidth,
  parseEditorSettings,
} from "../../src/features/settings/editor-settings.ts";

test("default editor preferences include host font size and relaxed line spacing", () => {
  assert.deepEqual(defaultEditorSettings, {
    autoInlineMath: true,
    joinParagraphsOnInline: true,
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
    joinParagraphsOnInline: false,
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
    joinParagraphsOnInline: false,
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

test("motion factor accepts fractional values and rejects invalid settings", () => {
  for (const motionFactor of [0, 0.375, 1, 2]) {
    assert.equal(parseEditorSettings({motionFactor}).motionFactor, motionFactor);
  }
  for (const motionFactor of [-1, "2", null, NaN, Infinity, 3]) {
    assert.equal(parseEditorSettings({motionFactor}, () => {}).motionFactor, 1);
  }
});
