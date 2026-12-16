// node tests/renderer/reference-template.browser-verify.mjs [--screenshots]
import { execFile } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { promisify } from "node:util";
import { build } from "esbuild";

async function verify(createTemplateEditor, styleText, prepareSettingsActionElement, setLocale, openDialog, motion, createReferenceSettings, defaultReferenceTemplates) {
  const assert = (ok, message) => { if (!ok) throw new Error(message); };
  const style = document.createElement("style");
  style.textContent = styleText;
  document.head.append(style);
  const zh = location.hash === "#zh_CN";
  setLocale(zh ? "zh_CN" : "en_US");
  for (const local of [false, true]) {
    const changes = [];
    const editor = createTemplateEditor(document, {
      local, value: local ? "" : "式 {number}", reset: "公式 {number}",
      number: "(1)", label: "eq:energy", onChange: value => changes.push(value),
    });
    const box = editor.element;
    if (!local) prepareSettingsActionElement(box);
    const target = document.querySelector(local ? "section" : "main");
    target.append(box);
    const field = box.querySelector("input"), reset = box.querySelector(".ref-heading button");
    const preview = () => box.querySelector("output").textContent;
    const type = value => {
      field.value = value;
      field.dispatchEvent(new InputEvent("input", { bubbles: true }));
    };
    const insert = text => [...box.querySelectorAll("[data-insert]")].find(button => button.dataset.insert === text).click();
    const wrap = pair => box.querySelector('[data-wrap="' + pair + '"]').click();
    assert(box.querySelector("label").textContent === (zh ? "引用格式" : "Reference format"), "locale");
    assert(preview() === (local ? "公式 (1)" : "式 (1)") && !changes.length, "initial preview changed settings");
    assert(reset.getAttribute("aria-disabled") === String(local), "incorrect initial reset state");
    assert([...box.querySelectorAll("button")].every(button => button.type === "button" && button.tabIndex === 0 &&
      button.getAttribute("aria-label")), "unnamed or inaccessible button");
    editor.focus();
    assert(document.activeElement === field && field.labels.length === 1, "missing associated label or focus");
    const presets = box.querySelectorAll(".ref-presets button");
    presets[3].click();
    assert(changes.at(-1) === "Eq. {number}" && preview() === "Eq. (1)" &&
      presets[3].getAttribute("aria-pressed") === "true", "preset");
    field.setSelectionRange(4, 12);
    insert("{value}");
    assert(document.activeElement === field && preview() === "Eq. 1", "number replacement");
    field.setSelectionRange(4, 11);
    wrap("[]");
    assert(preview() === "Eq. [1]" && field.selectionStart === 5 && field.selectionEnd === 12, "wrap selection");
    field.setSelectionRange(3, 4);
    insert("\u00a0");
    assert(preview() === "Eq.\u00a0[1]", "nonbreaking space");
    field.setSelectionRange(field.value.length, field.value.length);
    insert(" ");
    wrap("()");
    insert("{label}");
    assert(preview() === "Eq.\u00a0[1] (eq:energy)", "caret inside new parentheses");
    type("eq {number} {value}");
    assert(field.getAttribute("aria-invalid") === "true" && preview().includes("{number}"), "duplicate number");
    type("x".repeat(120) + "{number}");
    assert(preview().includes("120"), "missing length warning");
    type("");
    assert(field.getAttribute("aria-invalid") === "true" && (!local || changes.at(-1) !== ""), "implicit reset");
    reset.click();
    assert(changes.at(-1) === (local ? "" : "公式 {number}") && preview() === "公式 (1)", "explicit reset");
    const count = changes.length;
    editor.setValue("<b>{number}</b>");
    assert(preview() === "<b>(1)</b>" && !box.querySelector("b") && changes.length === count, "unsafe/reentrant update");
    target.style.width = "240px";
    type("x".repeat(105) + "{value}");
    assert(box.scrollWidth === box.clientWidth && box.clientWidth <= 240, "narrow overflow");
    assert(presets[0].offsetTop === presets[1].offsetTop && presets[1].offsetTop < presets[2].offsetTop &&
      presets[2].offsetTop === presets[3].offsetTop, "unbalanced rows at narrow width");
    target.style.width = "";
    editor.setValue(local ? "" : "Eq. [{value}] {label}");
  }
  assert(new Set([...document.querySelectorAll("input")].map(input => input.id)).size === 2, "duplicate id");
  // A coarse pointer activates the template and host popup rules together.
  const touch = [...style.sheet.cssRules].filter(rule =>
    rule instanceof CSSMediaRule && rule.conditionText.startsWith("(pointer: coarse)"));
  assert(touch.length, "missing touch rules");
  const original = touch.map(rule => rule.media.mediaText);
  for (const rule of touch) rule.media.mediaText = "all";
  assert([...document.querySelectorAll(".typst-ref-template :is(input,button)")].every(control =>
    control.offsetWidth >= 44 && control.offsetHeight >= 44), "small touch target");
  touch.forEach((rule, i) => rule.media.mediaText = original[i]);
  const patches = [];
  const defaults = defaultReferenceTemplates((zh ? "式" : "Eq.") + " {number}");
  const settings = createReferenceSettings(document, {
    value: defaults, reset: defaults, onChange: patch => patches.push(patch),
  });
  const pane = prepareSettingsActionElement(settings.element);
  document.querySelector("main").append(pane);
  const scope = key => pane.querySelector('[data-scope="' + key + '"]');
  const preset = key => pane.querySelector('[data-style="' + key + '"]').click();
  const shown = () => pane.querySelector("output").textContent;
  const localPreview = shown();
  scope("document").click();
  assert(shown().split(" › ").length === 2 && !patches.length, "same notebook path");
  preset("slash");
  assert(shown().endsWith("/" + localPreview) && patches.at(-1).documentReferenceTemplate.startsWith("{sourcePath}"), "path preset");
  const samePreview = shown();
  scope("notebook").click();
  assert(shown().split(" › ").length === 3 && pane.querySelectorAll('[data-part="separator"]').length === 2, "cross-notebook preview");
  preset("academic");
  assert(shown().startsWith("《") && shown().endsWith("》" + localPreview), "academic preset");
  preset("minimal");
  assert(shown() === localPreview && patches.at(-1).notebookReferenceTemplate === defaults.referenceTemplate, "minimal preset");
  preset("breadcrumb");
  assert(shown().includes(" › "), "breadcrumb preset");
  const externalInput = pane.querySelector("input");
  externalInput.setSelectionRange(0, externalInput.value.indexOf("{separator}"));
  pane.querySelector('[data-insert="{document}"]').click();
  assert(shown().split(" › ").length === 2 && patches.at(-1).notebookReferenceTemplate.startsWith("{document}"), "custom template");
  externalInput.value = "{bad}";
  externalInput.dispatchEvent(new InputEvent("input", {bubbles:true}));
  scope("document").click();
  assert(scope("notebook").getAttribute("aria-invalid") === "true" && shown() === samePreview, "switching lost draft");
  pane.style.width = "230px";
  assert(pane.scrollWidth === pane.clientWidth, "scope navigation overflows");
  settings.setValue(defaults);
  assert(!scope("notebook").hasAttribute("aria-invalid") && shown().includes(" › "), "cancel failed to reset inactive draft");
  scope("local").click();
  assert(shown() === localPreview, "editing other scopes affected local template");
  pane.remove();
  const trigger = document.querySelector("main input");
  trigger.focus();
  let closed = 0;
  const saved = [];
  const show = () => openDialog(document, {
    value:"式 {number}", reset:"公式 {number}", number:"(1)", label:"eq:energy", motion,
    save: async value => { saved.push(value); return saved.length > 1; },
    onClose: () => { ++closed; },
  });
  const active = () => document.querySelector('dialog[data-typst-reference-editor][role="dialog"]');
  const animated = (node, ms) => node.getAnimations().some(a => a.effect.getTiming().duration === ms);
  show();
  const first = active();
  assert(first && animated(first, 180) && first.querySelector("input") === document.activeElement, "dialog entrance");
  document.activeElement.dispatchEvent(new KeyboardEvent("keydown", {key:"Escape", bubbles:true, cancelable:true}));
  assert(first.inert && !active() && animated(first, 140) && closed === 1 &&
    document.activeElement === trigger, "dialog Escape did not restore focus");
  const dismiss = show();
  assert(!first.isConnected && active(), "old dialog remained after rapid reopen");
  dismiss(true);
  assert(!document.querySelector("dialog") && closed === 2, "dialog unload during entrance");
  trigger.focus();
  const nativeMatch = window.matchMedia.bind(window);
  window.matchMedia = query => query.includes("prefers-reduced-motion") ? {matches:true} : nativeMatch(query);
  show();
  const dialog = active(), save = dialog.querySelector("[data-save-reference]");
  assert(!dialog.getAnimations().length, "reduced-motion entrance");
  const field = dialog.querySelector("input");
  field.value = "";
  field.dispatchEvent(new InputEvent("input", {bubbles:true}));
  assert(save.disabled, "manual deletion should not restore inheritance");
  dialog.querySelector(".ref-heading button").click();
  assert(!save.disabled && dialog.querySelector("output").textContent === "公式 (1)", "restore inheritance");
  save.click();
  assert(save.disabled && field.closest("[inert]"), "double save allowed");
  await new Promise(resolve => setTimeout(resolve, 0));
  assert(active() && !dialog.querySelector("[role=alert]").hidden && !save.disabled && !field.closest("[inert]"),
    "failed write did not return to editing");
  save.click();
  await new Promise(resolve => setTimeout(resolve, 0));
  assert(saved.length === 2 && saved.every(value => value === "") && !dialog.isConnected &&
    closed === 3 && document.activeElement === trigger, "successful save did not close immediately");
  openDialog(document, {
    value:"", reset:defaults.notebookReferenceTemplate, number:"(5)", label:"eq:energy", motion,
    context:{scope:"notebook", source:["Book","Doc"], document:"Doc", notebook:"Book", path:"/Book/Doc"},
    save: async value => { saved.push(value); return true; },
    onClose: () => { ++closed; },
  });
  assert(active().querySelector("output").textContent.startsWith("Book › Doc › "), "single reference must use actual target context");
  active().querySelector('[data-style="slash"]').click();
  assert(active().querySelector("output").textContent.startsWith("Book/Doc/"), "single reference path override");
  active().querySelector("[data-save-reference]").click();
  await new Promise(resolve => setTimeout(resolve, 0));
  assert(!active() && saved.at(-1).startsWith("{sourcePath}") && closed === 4, "save template rather than the rendered path");
  window.matchMedia = nativeMatch;
  trigger.blur();
}

const root = fileURLToPath(new URL("../../", import.meta.url));
const chrome = ["/usr/bin/google-chrome", "/usr/bin/google-chrome-stable", "/usr/bin/chromium", "/usr/bin/chromium-browser"].find(existsSync);
if (!chrome) throw Error("Chrome or Chromium required");
const bundle = await build({
  stdin: { resolveDir: root, contents: `
    import { createTemplateEditor, templateEditorCss, createReferenceSettings } from "./src/features/equation-reference/template-editor.ts";
    import { defaultReferenceTemplates } from "./src/features/equation-reference/template.ts";
    import { prepareSettingsActionElement, typstSettingsStyles } from "./src/features/settings/settings-layout.ts";
    import { toolPopupCss } from "./src/editor/tool-popup.ts";
    import { panelPopupMotion } from "./src/editor/panel-motion.ts";
    import { openReferenceEditor } from "./src/features/equation-reference/template-dialog.ts";
    import { setLocaleForTesting } from "./src/i18n/index.ts";
    (${verify})(createTemplateEditor, templateEditorCss + typstSettingsStyles + toolPopupCss,
      prepareSettingsActionElement, setLocaleForTesting, openReferenceEditor, panelPopupMotion("reference-editor"),
      createReferenceSettings, defaultReferenceTemplates)
      .then(() => document.body.dataset.result = "passed")
      .catch(error => document.body.dataset.result = encodeURIComponent(error.stack || String(error)));
  ` },
  write: false, bundle: true, platform: "browser", format: "iife",
});
const dir = await mkdtemp(join(tmpdir(), "reference-template-"));
try {
  const page = join(dir, "verify.html");
  await writeFile(join(dir, "bundle.js"), bundle.outputFiles[0].contents);
  await writeFile(page, `<!doctype html><meta charset="utf-8"><style>
    :root { --b3-theme-background:#fff; --b3-theme-surface:#f3f4f6; --b3-theme-on-background:#262626;
      --b3-theme-on-surface:#60666c; --b3-theme-error:#c24040; --b3-theme-primary:#3974c2; }
    :root:has(#zh_CN:target) { --b3-theme-background:#1e1e1e; --b3-theme-surface:#292929; --b3-theme-on-background:#ddd;
      --b3-theme-on-surface:#bbb; --b3-theme-primary:#94baff; color-scheme:dark; }
    body { margin:20px; font:14px sans-serif; color:var(--b3-theme-on-background); background:var(--b3-theme-background) }
    main { max-width:445px }
    body > div[data-typst-tool-popup] { position:static; border:1px solid #8885; margin-top:24px; width:380px }
    </style><body class="typst-settings-pages" id="zh_CN"><main></main>
    <div data-typst-tool-popup="numbering"><section></section></div><script src="./bundle.js"></script>`);
  const shots = process.argv.includes("--screenshots");
  if (shots) await mkdir(join(root, "tmp"), { recursive: true });
  for (const locale of ["zh_CN", "en_US"]) {
    const { stdout } = await promisify(execFile)(chrome, [
      "--headless=new", "--disable-gpu", "--no-sandbox", "--user-data-dir=" + join(dir, locale),
      "--user-agent=Mozilla/5.0 (iPhone) Mobile", "--window-size=490,650", "--virtual-time-budget=1200", "--dump-dom",
      ...(shots ? ["--screenshot=" + join(root, "tmp", "reference-template-" + locale + ".png")] : []),
      pathToFileURL(page).href + "#" + locale,
    ], { timeout: 30000 });
    const result = /data-result="([^"]+)"/.exec(stdout)?.[1];
    if (result !== "passed") throw Error(decodeURIComponent(result ?? "Browser returned no result"));
    console.log("Reference template passed for " + locale);
  }
} finally {
  await rm(dir, { recursive: true, force: true });
}
