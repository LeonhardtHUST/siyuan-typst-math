import { createSnippetPreferenceStore, defaultSnippetPreferences } from "../../../src/features/snippets/preferences.ts";
import { createFormulaEditorModel, editDraft, setComposing } from "../../../src/features/formula-editor/editor.ts";
import { createFormulaEditorDialog } from "../../../src/features/formula-editor/dialog.ts";
import { t } from "../../../src/i18n/index.ts";
import { check, key, tick } from "./events.mjs";

function open(dialect = "typst", options = {}) {
  let model = createFormulaEditorModel({ id: "draft", source: "x + 1", display: "block", dialect });
  const edits = [], commands = [];
  const dialog = createFormulaEditorDialog(document, model, {
    onInput(value) {
      edits.push(value);
      model = editDraft(model, value);
      dialog.update(model);
    },
    onComposition(active) {
      commands.push(active ? "start" : "end");
      model = setComposing(model, active);
      if (active) dialog.update(model);
    },
    onSave: () => commands.push("save"), onCopy: () => commands.push("copy"), onCancel: () => commands.push("cancel"),
    ...options,
  });
  dialog.update(model);
  const box = dialog.element.querySelector("textarea");
  return {
    dialog, box, commands, edits, update: patch => dialog.update({ ...model, ...patch }),
    press: (name, options) => key(box, name, options),
    type(value, start = value.length, end = start) {
      box.value = value;
      box.setSelectionRange(start, end);
      box.dispatchEvent(new InputEvent("input", { bubbles: true }));
    },
    expect(value, start, end = start) {
      check(box.value === value && box.selectionStart === start && box.selectionEnd === end, "draft selection " + value);
    },
  };
}

export function draftLifecycle() {
  const { dialog, box, commands, edits, update, press, expect } = open();
  const part = name => dialog.element.querySelector(".typst-formula-editor__" + name);
  const [copy, cancel, save] = part("footer").querySelectorAll("button");
  const status = (name, data) => check(part("status").textContent === t(name, data), "draft state " + name);
  check(part("title").textContent === t("dialog.formula.title.block") && box.value === "x + 1", "draft title/source");
  check(copy.textContent === t("dialog.formula.copy") && cancel.textContent === t("common.cancel") &&
    save.textContent === t("common.save"), "draft actions");
  status("dialog.formula.status.unchanged");
  check(save.disabled && !cancel.disabled && press("s", { ctrlKey: true }) && !commands.length, "unchanged save");
  box.dispatchEvent(new CompositionEvent("compositionstart"));
  box.value = "zhong";
  box.dispatchEvent(new InputEvent("input", { isComposing: true }));
  update();
  status("dialog.formula.status.composing");
  check(box.value === "zhong" && !press("Escape") && !press("b", { ctrlKey: true }) &&
    !press("1", { altKey: true }) && !press("Enter", { metaKey: true }) && !edits.length, "IME interference");
  box.value = "中文";
  box.dispatchEvent(new CompositionEvent("compositionend"));
  box.dispatchEvent(new InputEvent("input"));
  check(edits.join() === "中文" && commands.join() === "start,end" && !press("Escape", { keyCode: 229 }), "IME commit");
  press("z", { ctrlKey: true });
  check(box.value === "x + 1", "IME undo");
  press("z", { ctrlKey: true, shiftKey: true });
  expect("中文", 2);
  status("dialog.formula.status.modified");
  for (const [severity, label] of [["error", "cannotSave"], ["warning", "savableWarning"]]) {
    update({ validation: { ok: severity === "warning", issues: [{ severity, message: "issue" }] } });
    status("dialog.formula.status." + label, { message: "issue" });
  }
  update();
  check(!copy.disabled && !save.disabled, "modified buttons");
  copy.click();
  cancel.click();
  save.click();
  press("s", { ctrlKey: true });
  press("Enter", { metaKey: true });
  press("Escape");
  update({ status: "saving" });
  status("common.saving");
  press("Escape");
  check(cancel.disabled && commands.join() === "start,end,copy,cancel,save,save,save,cancel", "save callback sequence");
  update({ status: "saved" });
  status("common.saved");
  update({ status: "stale", message: "external edit" });
  check(part("status").textContent === "external edit", "stale status");
  dialog.destroy();
}

export function draftEditing() {
  const { dialog, box, edits, type, press, expect } = open();
  const ctrl = { ctrlKey: true };
  dialog.setPreviewDiagnostics([
    { message: "located", from: 4, to: 5 }, { message: "preamble", from: 0, to: 0, navigable: false },
    { message: "invalid", from: 0, to: 99 },
  ]);
  const preview = dialog.preview();
  const rows = [...preview.querySelectorAll(".typst-formula-editor__diagnostic")];
  check(preview.dataset.previewState === "diagnostics" && rows.map(node => node.tagName).join() === "BUTTON,DIV,DIV" &&
    rows[0].textContent === "located" && !key(rows[0], "Enter"), "diagnostic navigation");
  rows[0].click();
  expect("x + 1", 4, 5);
  box.setSelectionRange(0, 0);
  dialog.setPreviewStatus("new revision");
  rows[0].click();
  expect("x + 1", 0);
  dialog.setPreviewDiagnostics([]);
  check(preview.dataset.previewState === "idle" && !rows[0].isConnected, "diagnostic cleanup");
  type("x + 12");
  type("x + 123");
  press("z", ctrl);
  expect("x + 12", 6);
  press("z", ctrl);
  check(box.value === "x + 1", "initial undo");
  press("z", { ...ctrl, shiftKey: true });
  expect("x + 12", 6);
  type("x + alph");
  const list = dialog.element.querySelector('[role="listbox"]');
  check(dialog.suggestions()[0].entry.id === "symbol:alpha" && Number(list.dataset.suggestions) === dialog.suggestions().length, "suggestions");
  check(!press("Enter", { isComposing: true }), "IME completion");
  press("Enter");
  expect("x + alpha", 9);
  check(!dialog.suggestions().length, "suggestions did not close");
  type("frac(1, 2)", 5);
  press("j", { altKey: true });
  expect(box.value, 9, 10);
  press("∆", { altKey: true, code: "KeyJ" });
  expect(box.value, 4, 5);
  type("abc", 2);
  press("j", { altKey: true });
  expect("abc", 2);
  type("x + y", 4, 5);
  press("b", ctrl);
  expect("x + (y)", 5, 6);
  check(edits.at(-1) === box.value, "wrapper change notification");
  type("2(x+1)", 1, 6);
  press("(", { code: "Digit9", ctrlKey: true, shiftKey: true });
  expect("2x+1", 1, 4);
  type("x + ");
  const snippets = [...dialog.element.querySelectorAll("[data-snippet]")];
  check(snippets.map(node => node.dataset.snippet).join() === "mat,casesn,aligned,vector", "snippet actions");
  snippets[0].click();
  check(box.value.startsWith("x + mat(") && box.selectionStart < box.selectionEnd && edits.at(-1) === box.value, "matrix insertion");
  press("z", ctrl);
  expect("x + ", 4);
  dialog.destroy();

  const tex = open("katex");
  tex.type("\\fr");
  check(tex.dialog.suggestions()[0].entry.id === "function:frac", "KaTeX completion");
  tex.press("Enter");
  check(tex.box.value === "\\frac{", "KaTeX insertion");
  tex.type("");
  const option = { altKey: true, code: "Digit2" };
  tex.press("™", { ...option, isComposing: true });
  tex.press("™", { ...option, ctrlKey: true });
  tex.expect("", 0);
  for (const digit of ["2", "™"]) {
    tex.type("");
    tex.press(digit, option);
    check(tex.box.value.startsWith("\\begin{cases}"), "Option+2");
  }
  tex.dialog.destroy();
}

export function draftCompletion() {
  const { dialog, box, edits, type, press, expect } = open("typst", {
    indentOptions: { options: () => ({ mode: "tab", width: 4 }), guides: () => false },
  });
  const first = () => dialog.element.querySelector('[role="listbox"]').firstElementChild;
  type("alph + nab", 4);
  const moved = first();
  box.setSelectionRange(10, 10);
  press("Enter");
  moved.click();
  check(edits.join() === "alph + nab", "stale caret acceptance");
  type("alph");
  const replaced = first();
  type("nabl");
  replaced.click();
  box.selectionStart = 0;
  check(!press("Tab") && box.value === "nabl", "stale suggestion row");
  for (const draft of ["alpha", "x", '"alph"', "// 梯度"]) {
    type(draft);
    check(!dialog.suggestions().length && !press("Tab") && box.value === draft, "unexpected Tab " + draft);
  }
  type("frac");
  press("(");
  expect("frac()", 5);
  press("Backspace");
  expect("frac", 4);
  press("z", { ctrlKey: true });
  expect("frac()", 5);
  const count = edits.length;
  press(")");
  expect("frac()", 6);
  check(edits.length === count, "skipping closing bracket wrote text");
  box.selectionStart = 0;
  press("[");
  expect("[frac()]", 1, 7);
  type('"text"', 3);
  check(!press("("), "quoted text");
  type("// test");
  check(!press("["), "comment");
  type("text");
  press("(");
  press(")");
  expect("text()", 6);
  type("mat(x)", 4, 5);
  check(!press("Enter", { isComposing: true }) && press("Enter"), "indent during composition");
  expect("mat(\n\t\n)", 6);
  press("z", { ctrlKey: true });
  expect("mat(x)", 4, 5);
  dialog.destroy();

  const tex = open("katex");
  const original = "\\t{🧪 + 梯度 + y}";
  tex.type(original, 10);
  const row = tex.dialog.element.querySelector('[role="listbox"]').firstElementChild;
  check(row.id === tex.box.getAttribute("aria-activedescendant") && row.ariaSelected === "true", "active suggestion");
  tex.press("Enter");
  tex.expect("\\t{🧪 + nabla + y}", 13);
  tex.press("z", { ctrlKey: true });
  check(tex.box.value === original, "alias undo");
  tex.press("y", { ctrlKey: true });
  tex.expect("\\t{🧪 + nabla + y}", 13);
  tex.dialog.destroy();
  const custom = open("typst", { symbolSource: { entries: [
    { id: "test:symbol", aliases: ["自定义"], typst: "alpha", latex: "\\alpha", signature: "<span>literal</span>" },
  ] } });
  custom.type("自定");
  const suggestion = custom.dialog.element.querySelector('[role="listbox"]').firstElementChild;
  check(suggestion.textContent === "自定义  <span>literal</span>" && !suggestion.querySelector("span"), "literal signature");
  suggestion.click();
  custom.expect("alpha", 5);
  custom.dialog.destroy();
}

function snippets(dialect, snippetPreferenceStore) {
  const f = open(dialect, { snippetPreferenceStore });
  const by = (attr, id) => f.dialog.element.querySelector("[data-snippet" + attr + (id ? '="' + id + '"' : "") + "]");
  const selected = () => f.box.value.slice(f.box.selectionStart, f.box.selectionEnd);
  const count = (name, n) => {
    const select = by("-count", name);
    check(select.options.length === 20, "snippet options " + name);
    select.value = n;
  };
  return { ...f, by, selected, count, field: f.dialog.element.querySelector(".typst-formula-editor__snippet-status") };
}

export function draftSnippets() {
  const { box, count, by, type, press, selected, field, dialog } = snippets();
  count("rows", 3);
  count("columns", 3);
  type("x +  + y", 4);
  by("", "mat").click();
  check(box.value === "x + mat(11, 12, 13; 21, 22, 23; 31, 32, 33) + y" && selected() === "11" &&
    field.textContent === t("dialog.formula.snippet.field", { index: 1, total: 9 }), "matrix selection");
  box.dispatchEvent(new InputEvent("beforeinput"));
  const start = box.selectionStart;
  type(box.value.slice(0, start) + '"漢🧪"' + box.value.slice(box.selectionEnd), start + 5);
  check(press("Tab") && selected() === "12" && press("Tab", { shiftKey: true }) && selected() === '"漢🧪"', "rebase");
  for (const value of ["12", "13", "21", "22", "23", "31", "32", "33"]) {
    check(press("Tab") && selected() === value, "matrix field " + value);
  }
  check(press("Tab") && box.value.slice(box.selectionStart) === " + y" && field.hidden && !press("Tab"), "final field");
  count("rows", 1);
  count("columns", 2);
  type("");
  by("", "mat").click();
  by("", "vector").click();
  check(box.value === "mat(vec(x, y, z), 12)" && press("Tab") && selected() === "y", "nested vector");
  const ctrl = { ctrlKey: true };
  check(press("z", ctrl) && box.value === "mat(11, 12)" && selected() === "11", "undo nested");
  check(press("y", ctrl) && selected() === "y" && press("Tab") && selected() === "z", "redo nested");
  check(press("Tab") && selected() === "12" &&
    field.textContent === t("dialog.formula.snippet.field", { index: 2, total: 2 }), "restore parent");
  check(press("z", ctrl) && press("z", ctrl) && !box.value && field.hidden, "undo matrix");
  dialog.destroy();

  const tex = snippets("katex");
  tex.count("cases", 3);
  tex.type("\\t{}", 3);
  tex.by("", "casesn").click();
  check(tex.box.value === "\\t{cases(v_(1) & c_(1), v_(2) & c_(2), v_(3) & c_(3))}" && tex.selected() === "v_(1)", "cases seed");
  check(!tex.press("Tab", { keyCode: 229 }) && tex.selected() === "v_(1)" &&
    !tex.press("Tab", { shiftKey: true }) && tex.field.hidden, "IME or reverse Tab");
  tex.dialog.destroy();
}

export async function snippetBindings() {
  const writes = [];
  const store = createSnippetPreferenceStore({
    read: async () => writes.length ? { missing: false, data: writes.at(-1) } : { missing: true },
    write: async next => { writes.push(next); return true; },
  });
  const { by, type, press, box, dialog } = snippets("typst", store);
  by("-preferences-toggle").click();
  await tick();
  const save = by("-preferences-save"), status = by("-preferences-status");
  const label = "线代 <b>literal</b>";
  by("-category-for", "mat").value = label;
  by("-shortcut-for", "mat").value = "4";
  save.click();
  await tick();
  check(!writes.length && status.textContent === t("dialog.formula.snippets.status.duplicateShortcut"), "collision");
  by("-shortcut-for", "mat").value = "7";
  by("-shortcut-for", "vector").value = "";
  save.click();
  await tick();
  check(writes.length === 1 && status.textContent === t("common.savedAndVerified") &&
    by("-category").textContent === label && !by("-category").querySelector("b"), "literal label");
  check(by("", "mat").ariaKeyShortcuts === "Alt+7" && !by("", "vector").ariaKeyShortcuts, "new shortcuts");
  type("");
  const alt = { altKey: true };
  check(!press("1", alt) && !press("4", alt) && !press("7", { ...alt, ctrlKey: true }) &&
    !press("7", { ...alt, keyCode: 229 }) && press("7", alt) && box.value.startsWith("mat("), "shortcut scope");
  dialog.destroy();
  const fresh = snippets("typst", store);
  await tick();
  check(fresh.by("", "mat").title === "Alt+7", "shortcut reload");
  fresh.dialog.destroy();
}

// Hold just the 8 s confirmation deadline to deliver stale callbacks explicitly.
export async function snippetDeadline() {
  const saves = [];
  const { by, dialog } = snippets("typst", {
    read: async () => ({ ok: true, value: defaultSnippetPreferences() }),
    save: (_, value) => new Promise(resolve => saves.push(() => resolve({ ok: true, value }))),
  });
  const save = by("-preferences-save"), status = by("-preferences-status"), category = by("-category-for", "mat");
  const close = [...status.parentNode.querySelectorAll("button")].find(b => b.textContent === t("dialog.formula.snippets.close"));
  const saving = () => save.disabled && status.textContent === t("common.savingAndChecking");
  const pending = new Set();
  const set = window.setTimeout, clear = window.clearTimeout;
  const start = label => {
    category.value = label;
    save.click();
    check(saving() && pending.size === 1, "missing confirmation deadline " + label);
    return pending.values().next().value;
  };
  window.setTimeout = (callback, delay, ...args) => {
    if (delay !== 8000) return set(callback, delay, ...args);
    pending.add(callback);
    return callback;
  };
  window.clearTimeout = id => { if (!pending.delete(id)) clear(id); };
  try {
    by("-preferences-toggle").click();
    await tick();
    const old = start("old");
    close.click();
    close.click();
    check(status.parentNode.hidden && !pending.size, "closing leaked deadline");
    by("-preferences-toggle").click();
    await tick();
    const current = start("current");
    old();
    saves[0]();
    await tick();
    check(saving() && category.value === "current" && pending.has(current), "stale save overtook new one");
    pending.delete(current);
    current();
    check(status.textContent === t("dialog.formula.snippets.unconfirmed"), "deadline warning");
    saves[1]();
    await tick();
    check(!save.disabled && status.textContent === t("common.savedAndVerified"), "late confirmation");
    start("quick");
    saves[2]();
    await tick();
    check(!pending.size && status.textContent === t("common.savedAndVerified"), "deadline after success");
    const destroyed = start("destroyed");
    dialog.destroy();
    dialog.destroy();
    destroyed();
    saves[3]();
    await tick();
    check(saving() && !pending.size && saves.length === 4, "late update after destroy");
  } finally {
    window.setTimeout = set;
    window.clearTimeout = clear;
  }
}
