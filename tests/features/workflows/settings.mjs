import { buildEditorSettingsItems, createEditorSettingsStore, defaultEditorSettings,
  defaultToolbarButtons, parseEditorSettings } from "../../../src/features/settings/editor-settings.ts";
import { check, key, tick } from "./events.mjs";

export async function preferences() {
  const writes = [];
  let persist = editor => writes.push(editor);
  const store = createEditorSettingsStore({
    ...defaultEditorSettings, autoInlineMath: false, indentMode: "spaces", indentWidth: 6, indentGuides: false,
    enterAction: "finish", swapEnterShiftEnter: true, monoFont: "Test", inlineMarginEnabled: true,
  }, ({ editor }) => persist(editor));
  const items = buildEditorSettingsItems(document, store);
  for (const { element, title, description, section } of items) {
    document.body.append(element);
    check(element.lastElementChild.dataset.editorSettingsStatus === "1" &&
      element.querySelectorAll("[data-editor-settings-status]").length === 1, "status placement " + title);
    if (section === "assistance") check(element.firstElementChild.ariaLabel === title &&
      description && !description.startsWith("assist."), "missing label " + title);
  }
  const control = name => document.querySelector('[data-editor-setting="' + name + '"]');
  const group = name => items.find(item => item.element.contains(control(name))).element;
  const status = name => group(name).lastElementChild.textContent;
  const change = (name, value) => {
    const el = control(name);
    if (typeof value === "boolean") el.checked = value;
    else el.value = value;
    el.dispatchEvent(new Event("change", { bubbles: true }));
  };
  const options = name => [...control(name).options].map(option => option.value).join();
  check(options("indentWidth") === "1,2,3,4,5,6,7,8" && control("indentWidth").value === "6", "width options");
  check(options("inlineMarginMode") === "adjacent,always" && control("enterAction").value === "newline", "legacy Enter mapping");
  for (const side of ["inlineMarginLeft", "inlineMarginRight"]) {
    const field = control(side);
    check(field.type === "number" && field.min === "0" && field.max === "64" && field.step === "1", side);
  }
  check(control("joinParagraphsOnInline").checked, "join paragraphs by default");
  const updates = { autoInlineMath: true, joinParagraphsOnInline: false, indentGuides: true, enterAction: "finish", renderFailure: "fallback",
    inlineMarginEnabled: false, inlineMarginLeft: 20, inlineMarginRight: 8, inlineMarginMode: "always" };
  for (const [name, value] of Object.entries(updates)) change(name, value);
  await tick();
  check(writes.length === Object.keys(updates).length && !store.get().swapEnterShiftEnter, "queued preferences");
  for (const [i, name] of Object.keys(updates).entries()) {
    check(writes[i][name] === updates[name] && store.get()[name] === updates[name], name);
  }
  for (const [name, value, expected] of [["inlineMarginLeft", 999, 64], ["inlineMarginRight", -3, 0]]) {
    change(name, value);
    await tick();
    check(store.get()[name] === expected && control(name).value === String(expected), "clamp " + [name, value, store.get()[name], control(name).value]);
  }

  // An unsupported number field falls back to text. Chrome normally rejects letters before change.
  const left = control("inlineMarginLeft");
  left.type = "text";
  change("inlineMarginLeft", "abc");
  await tick();
  check(store.get().inlineMarginLeft === 64, "non-numeric margin");
  left.type = "number";
  persist = async () => { throw Error("host refused"); };
  change("inlineMarginLeft", 30);
  change("inlineMarginMode", "adjacent");
  change("autoInlineMath", false);
  await tick();
  check(control("inlineMarginLeft").value === "64" && control("inlineMarginRight").value === "0" &&
    control("inlineMarginMode").value === "always" && status("inlineMarginLeft").includes("host refused"), "rollback shared group");
  check(control("autoInlineMath").checked && status("autoInlineMath").includes("host refused"), "rollback switch");

  let release;
  const gate = new Promise(resolve => { release = resolve; });
  let attempt = 0;
  persist = async () => {
    if (++attempt === 1) throw Error("stale");
    await gate;
  };
  change("autoInlineMath", false);
  change("autoInlineMath", false);
  await tick();
  check(attempt === 2 && store.get().autoInlineMath && !control("autoInlineMath").checked &&
    status("autoInlineMath") === "保存中…", "pending change must survive older rejection");
  release();
  await tick();
  check(!store.get().autoInlineMath && status("autoInlineMath") === "已保存", "pending change lost");

  persist = async editor => {
    if (editor.editorFontSize === 24 || editor.motionFactor === 2 || editor.docsTrigger === "shiftClick") throw Error("read-back mismatch");
    writes.push(editor);
  };
  const [, preview, reset] = group("editorFontSize").children;
  for (const value of [20, 24]) {
    change("editorFontSize", value);
    await tick();
    check(control("editorFontSize").value === "20" && preview.style.fontSize === "20px" &&
      preview.style.lineHeight === "32px", "appearance preview");
  }
  reset.click();
  await tick();
  check(control("editorFontSize").value === "0" && preview.style.padding === "8px 12px" &&
    store.get().monoFont === "Test", "layout reset affected font");

  const trigger = control("docsTrigger");
  check(trigger.value === "ctrlClick" && trigger.options.length === 5, "default docs trigger");
  change("docsTrigger", "altClick");
  check(store.get().docsTrigger === "ctrlClick", "unconfirmed trigger applied");
  await tick();
  change("docsTrigger", "shiftClick");
  await tick();
  check(trigger.value === "altClick" && parseEditorSettings(writes.at(-1)).docsTrigger === "altClick" &&
    status("docsTrigger").includes("read-back mismatch"), "docs trigger rollback");

  const slider = control("motionFactor");
  const [, output, restore] = slider.parentNode.children;
  check(slider.step === "any" && slider.value === "1", "motion default");
  for (const value of ["0.375", "0", "2"]) {
    slider.value = value;
    slider.dispatchEvent(new Event("input"));
    check(output.textContent.startsWith(value + "×"), "motion preview " + value);
    change("motionFactor", value);
    await tick();
    check(store.get().motionFactor === (value === "2" ? 0 : Number(value)) &&
      slider.value === String(store.get().motionFactor), "motion save " + value);
  }
  restore.click();
  key(control("shortcutFind"), "g", { ctrlKey: true, shiftKey: true });
  control("shortcutReplaceClear").click();
  await tick();
  const saved = parseEditorSettings(store.get());
  check(saved.motionFactor === 1 && saved.shortcutFind === "Ctrl+Shift+G" &&
    saved.shortcutReplace === "" && saved.toolbarButtons.join() === defaultToolbarButtons.join(), "shortcut save");
}

export async function toolbar() {
  let draft = { ...defaultEditorSettings, toolbarButtons: ["format", "pin", "find"] };
  const page = buildEditorSettingsItems(document, {
    get: () => draft,
    update: async patch => ({ ok: true, draft: true, value: draft = { ...draft, ...patch } }),
  }).find(item => item.section === "toolbar");
  document.body.append(page.element);
  const row = id => document.querySelector('[data-toolbar-item="' + id + '"]');
  const action = (id, name) => row(id).querySelector('[data-toolbar-action="' + name + '"]').click();
  const verify = (ids, dividers) => {
    const visible = [...document.querySelectorAll('[data-toolbar-list="visible"] [data-toolbar-item]')];
    const preview = document.querySelector(".typst-toolbar-preview > div");
    check(draft.toolbarButtons.join() === ids && visible.map(el => el.dataset.toolbarItem).join() === ids, "toolbar " + ids);
    check(preview.querySelectorAll(".typst-toolbar-divider").length === dividers &&
      preview.children.length === visible.length + dividers, "toolbar preview " + ids);
  };
  verify("format,pin,find", 2);
  action("pin", "up");
  verify("pin,format,find", 2);
  action("pin", "down");
  action("format", "remove");
  verify("pin,find", 1);
  action("numbering", "add");
  verify("pin,find,numbering", 1);
  const dataTransfer = new DataTransfer();
  row("numbering").dispatchEvent(new DragEvent("dragstart", { dataTransfer }));
  row("pin").dispatchEvent(new DragEvent("drop", { dataTransfer }));
  verify("numbering,pin,find", 2);
  document.querySelector('[data-toolbar-action="reset"]').click();
  verify(defaultToolbarButtons.join(), 4);
  await tick();
  draft = { ...draft, toolbarButtons: ["find"] };
  page.syncPreview();
  verify("find", 0);
}

import { buildColorSchemeItems, colorSchemeVariables, parseColorScheme, createColorSchemeStore }
  from "../../../src/features/settings/color-scheme-settings.ts";
import { editorPalettes } from "../../../src/editor/editor-palettes.ts";

export async function editorColors() {
  let saved;
  const store = createColorSchemeStore(parseColorScheme({preset:"sepia"}), async patch => {
    saved = patch.colorScheme;
    return {ok:true};
  });
  for (const item of buildColorSchemeItems(document, store)) document.body.append(item.element);
  const field = key => document.querySelector('[data-color-scheme="' + key + '"]');
  const set = async (key, value) => {
    const node = field(key);
    if (node.type === "checkbox") node.checked = value;
    else node.value = value;
    node.dispatchEvent(new Event("change"));
    await tick();
  };
  const verify = (dark, name, highlight) => {
    const palette = editorPalettes[name];
    const vars = colorSchemeVariables(parseColorScheme(saved ?? store.get()), dark);
    check(vars["--typst-editor-active-line"] === (highlight ? palette.activeLine : "transparent"), "source line switch");
    for (const key of ["foreground", "background", "identifier", "function", "number", "selection", "gutter"]) {
      check(vars["--typst-editor-" + key] === palette[key], "palette mismatch " + name + " " + key);
    }
  };
  check(field("editor.light").options.length === 4 && !field("editor.fixed").getClientRects().length, "linked palettes");
  check(field("editor.activeLine").checked, "source line enabled by default");
  verify(false, "vscode-light", true);
  verify(true, "vscode-dark", true);
  for (const dark of [false,true]) {
    const vars = colorSchemeVariables(store.get(),dark);
    check(vars["--typst-editor-identifier"] === vars["--typst-editor-foreground"] &&
      vars["--typst-editor-symbol"] === (dark ? "#9CDCFE" : "#001080"),"math token contrast");
  }
  await set("editor.activeLine", false);
  verify(false, "vscode-light", false);
  verify(true, "vscode-dark", false);
  await set("editor.activeLine", true);
  await set("editor.light", "idea-light");
  await set("editor.dark", "idea-dark");
  check(saved.preset === "sepia", "editor settings changed rendering");
  await set("preset", "light");
  verify(false, "idea-light", true);
  verify(true, "idea-dark", true);
  await set("editor.follow", false);
  check(!field("editor.dark").getClientRects().length && field("editor.fixed").getClientRects().length, "fixed picker");
  await set("editor.fixed", "vscode-dark");
  verify(false, "vscode-dark", true);
  verify(true, "vscode-dark", true);
  await set("editor.follow", true);
  verify(false, "idea-light", true);
  verify(true, "idea-dark", true);
}
