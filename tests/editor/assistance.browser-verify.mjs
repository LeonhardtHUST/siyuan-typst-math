// Real browser DOM and lifecycle checks for documentation preview. This auxiliary
// script is deliberately outside *.test.mjs; it needs local esbuild and Chrome.
// It supplies namespaced preview nodes to exercise the renderer integration,
// rather than claiming to validate the Typst compiler or the host KaTeX engine.
// Run: node tests/editor/assistance.browser-verify.mjs
import { execFile } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { promisify } from "node:util";

const run = promisify(execFile);
const root = fileURLToPath(new URL("../../", import.meta.url));
const esbuild = path.join(root, "node_modules/.bin/esbuild");
const chrome = ["/usr/bin/google-chrome-stable", "/usr/bin/google-chrome", "/usr/bin/chromium", "/usr/bin/chromium-browser"]
  .find(candidate => existsSync(candidate));
if (!existsSync(esbuild) || !chrome) {
  console.error("[assistance-browser] Missing local esbuild or Chromium");
  process.exit(2);
}
const dir = await mkdtemp(path.join(tmpdir(), "assistance-browser-"));
const entry = String.raw`
import { verifyEditing } from ${JSON.stringify(path.join(root, "tests/editor/native-editing.browser.mjs"))};
import { verifyConversion } from ${JSON.stringify(path.join(root, "tests/editor/convert-math-type.browser.mjs"))};
import { verifyFormulaSelectionKeys } from ${JSON.stringify(path.join(root, "tests/editor/formula-selection-keys.browser.mjs"))};
import { installFormulaTypeSelect } from ${JSON.stringify(path.join(root, "src/editor/formula-type-select.ts"))};
import { installPluginSelectControls, selectControlsCss } from ${JSON.stringify(path.join(root, "src/editor/select-controls.ts"))};
import { installKeywordTracker } from ${JSON.stringify(path.join(root, "src/editor/keyword-tracker.ts"))};
import { installAssistance } from ${JSON.stringify(path.join(root, "src/editor/assistance.ts"))};
import { createNativeMathEditorEnhancer } from ${JSON.stringify(path.join(root, "src/editor/native-math-editor.ts"))};
import { formulaToolbarCss, installFormulaToolbar } from ${JSON.stringify(path.join(root, "src/editor/formula-toolbar.ts"))};
import { installFormulaPanelTools } from ${JSON.stringify(path.join(root, "src/editor/formula-panel-tools.ts"))};
import { createFormulaSessions } from ${JSON.stringify(path.join(root, "src/features/formula-history/session.ts"))};
import { installFormulaFind } from ${JSON.stringify(path.join(root, "src/editor/formula-find.ts"))};
import { typstSettingsStyles } from ${JSON.stringify(path.join(root, "src/features/settings/settings-layout.ts"))};
import { colorSchemeVariables, parseColorScheme } from ${JSON.stringify(path.join(root, "src/features/settings/color-scheme-settings.ts"))};
import { defaultEditorSettings } from ${JSON.stringify(path.join(root, "src/features/settings/editor-settings.ts"))};
import { tokenizeMathSource } from ${JSON.stringify(path.join(root, "src/editor/math-language.ts"))};
import { setLocaleForTesting } from ${JSON.stringify(path.join(root, "src/i18n/index.ts"))};
setLocaleForTesting("zh_CN");
const results = [];
const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
function assert(value, message) { if (!value) throw new Error(message); }
async function attempt(id, fn) {
  try { await fn(); results.push({ id, ok: true }); }
  catch (error) { results.push({ id, ok: false, error: error.stack || String(error) }); }
}
function preview(dialect, text = "x") {
  if (dialect === "typst") {
    const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    svg.setAttribute("viewBox", "0 0 80 24");
    svg.setAttribute("width", "80"); svg.setAttribute("height", "24");
    const glyph = document.createElementNS(svg.namespaceURI, "text");
    glyph.setAttribute("y", "18"); glyph.textContent = text; svg.append(glyph);
    return svg;
  }
  const math = document.createElementNS("http://www.w3.org/1998/Math/MathML", "math");
  const fraction = document.createElementNS(math.namespaceURI, "mfrac");
  for (const value of ["a", "b"]) {
    const atom = document.createElementNS(math.namespaceURI, "mi");
    atom.textContent = value; fraction.append(atom);
  }
  math.append(fraction); return math;
}
function fixture(dialect = "typst", text = "integral + frac(a, b)", overrides = {}, deferred = false) {
  let settings = { ...defaultEditorSettings, ...overrides };
  const panel = document.createElement("div");
  panel.style.cssText = "position:relative;width:700px;height:160px;margin:20px";
  const toolbar = document.createElement("div"); panel.append(toolbar);
  const exportButton = document.createElement("button"); exportButton.dataset.type = "export"; toolbar.append(exportButton);
  const surface = document.createElement("div"); surface.style.cssText = "position:relative;height:90px";
  const box = document.createElement("textarea"); box.value = text;
  box.style.cssText = "position:absolute;inset:0;width:650px;height:80px;font:18px monospace;padding:0;border:0;cursor:text";
  const overlay = document.createElement("div");
  overlay.style.cssText = "position:absolute;inset:0;z-index:2;pointer-events:none;font:18px monospace;white-space:pre";
  const tokens = tokenizeMathSource(text, dialect);
  for (const token of tokens) {
    const span = document.createElement("span");
    span.dataset.typstToken = token.kind; span.textContent = token.text; overlay.append(span);
  }
  surface.append(box, overlay); panel.append(surface); document.body.append(panel);
  const calls = [], pending = [], opened = [];
  const originalOpen = window.open;
  window.open = (...args) => { opened.push(args); return null; };
  const api = installAssistance(box, overlay, panel, {
    read: () => settings, preferred: word => word,
    renderExample: (element, source, engine, signal) => {
      const call = { element, source, dialect: engine, signal }; calls.push(call);
      if (deferred) return new Promise(resolve => pending.push({ ...call, resolve }));
      return Promise.resolve(preview(engine));
    },
  }, () => dialect === "typst", () => {}, surface, () => {});
  api.render(tokens);
  function coords(word) {
    const span = [...overlay.children].find(node => node.dataset.word === word);
    assert(span, "missing lexical token " + word);
    const rect = span.getBoundingClientRect();
    return { clientX: rect.left + rect.width / 2, clientY: rect.top + rect.height / 2 };
  }
  return {
    box, overlay, panel, api, calls, pending, opened, tokens,
    popup: () => panel.querySelector(".typst-assist-popup"),
    settings: patch => { settings = { ...settings, ...patch }; },
    move(word, modifiers = {}) { box.dispatchEvent(new MouseEvent("mousemove", { ...coords(word), ...modifiers, bubbles: true })); },
    click(word, modifiers = {}) { box.dispatchEvent(new MouseEvent("click", { ...coords(word), ...modifiers, bubbles: true, cancelable: true })); },
    leave() { box.dispatchEvent(new MouseEvent("mouseleave", { relatedTarget: document.body })); },
    release() { box.dispatchEvent(new KeyboardEvent("keyup", { key: "Control", bubbles: true })); },
    dispose() { api.dispose(); window.open = originalOpen; panel.remove(); },
  };
}
async function withFixture(fn, ...args) { const f = fixture(...args); try { await fn(f); } finally { f.dispose(); } }
// Headless Chrome's virtual clock advances timers even when the compositor
// skips a frame. Keep gutter redraws asynchronous and deterministic here.
async function withFrames(run) {
  const {requestAnimationFrame, cancelAnimationFrame} = window;
  window.requestAnimationFrame = fn => window.setTimeout(() => fn(performance.now()), 16);
  window.cancelAnimationFrame = id => window.clearTimeout(id);
  try { await run(); } finally { Object.assign(window, {requestAnimationFrame, cancelAnimationFrame}); }
}
async function verifySelectControls() {
  const root = document.createElement("div");
  root.innerHTML = '<div class="typst-settings-control"><select class="b3-select" aria-label="Scale"><option value="1">1x</option><option disabled>2x</option><option value="3">3x</option></select></div>' +
    '<select class="b3-select"><option>Host</option></select>';
  document.body.append(root);
  const select = root.querySelector("select");
  const changes = [];
  root.addEventListener("change", e => changes.push(e.target === select && select.value));
  const dispose = installPluginSelectControls(document.body);
  const menu = () => document.querySelector(".typst-select-menu[role=listbox]");
  const key = key => select.dispatchEvent(new KeyboardEvent("keydown", {key, bubbles:true, cancelable:true}));
  try {
    root.lastElementChild.click();
    assert(!menu(), "unrelated SiYuan control opened a plugin menu");
    select.click();
    assert(menu() && select.getAttribute("aria-controls") === menu().id &&
      menu().querySelector('[aria-selected=true]').textContent === "1x", "existing selection was not mirrored");
    key("ArrowDown");
    key("Enter");
    assert(changes.join() === "3" && !menu(), "keyboard must skip disabled options and emit one change");
    select.click();
    select.add(new Option("4x", "4"));
    await wait(0);
    const options = menu().querySelectorAll('[role=option]');
    assert(options.length === 4, "open menu ignored dynamic options");
    options[3].click();
    assert(changes.join() === "3,4" && !menu(), "new option not committed through select");
    select.disabled = true;
    key("Enter");
    assert(!menu(), "disabled control opened a menu");
    const row = document.createElement("div");
    row.innerHTML = '<select class="typst-form-select" aria-label="Engine"><option>Typst</option><option>KaTeX</option></select>';
    root.append(row);
    await wait(0);
    row.querySelector("select").click();
    assert(menu()?.querySelector('[aria-selected=true]').textContent === "Typst", "dynamic control did not open");
    row.remove();
    await wait(0);
    assert(!menu(), "removing a row leaked its menu");
    select.disabled = false;
    select.click();
  } finally {
    dispose();
    root.remove();
  }
  assert(!document.querySelector(".typst-select-menu") && !select.hasAttribute("aria-controls") &&
    select.value === "4", "unmount lost the native selection or leaked a menu");
}
async function main() {
  await attempt("syntax tooltip tracks compiler errors, warnings and locale", async () => {
    for (const locale of ["zh_CN", "en_US"]) {
      setLocaleForTesting(locale);
      try {
        await withFixture(async f => {
          const issues = f.panel.querySelector('[data-typst-assist-action="issues"]');
          const verify = (zh, en) => {
            const expected = locale === "zh_CN" ? "语法检查 / " + zh : "Syntax Check / " + en;
            assert(issues.title === expected && issues.ariaLabel === expected, "issue title: " + issues.title);
          };
          verify("0 错误，0 警告", "0 errors, 0 warnings");
          const update = levels => {
            f.api.diagnostics("x", levels.map(severity => ({origin:"user", userRange:"1:1", severity, message:severity})));
            f.api.render(f.tokens);
          };
          update(["error", "warning", "info"]);
          verify("1 错误，1 警告", "1 error, 1 warning");
          issues.click();
          const popup = f.popup();
          assert(document.activeElement === popup.querySelector("button"), "lost focus on diagnostics open");
          document.activeElement.dispatchEvent(new KeyboardEvent("keydown", {key:"ArrowDown",bubbles:true}));
          update(["warning", "warning"]);
          verify("0 错误，2 警告", "0 errors, 2 warnings");
          assert(document.activeElement === popup.querySelectorAll("button")[1], "diagnostics refresh lost keyboard position");
          update([]);
          verify("0 错误，0 警告", "0 errors, 0 warnings");
          assert(document.activeElement === popup, "empty diagnostics dropped focus");
          popup.dispatchEvent(new KeyboardEvent("keydown", {key:"Escape",bubbles:true}));
          assert(popup.hidden && document.activeElement === f.box, "Escape lost editor focus");
        }, "typst", "x");
      } finally { setLocaleForTesting("zh_CN"); }
    }
  });
  await withFrames(() => verifyEditing(attempt));
  await attempt("shared select controls, formula type conversion and undo", async () => {
    const panel = document.createElement("div");
    panel.innerHTML = '<div class="block__icons"><span class="resize__move">Original</span><div data-typst-formula-toolbar></div></div><textarea></textarea>';
    const style = document.createElement("style");
    style.textContent = formulaToolbarCss + selectControlsCss;
    document.head.append(style);
    document.body.append(panel);
    try {
      let changes = 0;
      for (const [locale, label] of [["zh_CN", "行内公式,公式块"], ["en_US", "Inline Math,Block Math"]]) {
        setLocaleForTesting(locale);
        const dispose = installFormulaTypeSelect(panel, panel.querySelector("textarea"), "inline", () => changes++);
        const trigger = panel.querySelector("[data-typst-math-type]");
        const key = key => trigger.dispatchEvent(new KeyboardEvent("keydown", {key, bubbles:true, cancelable:true}));
        const menu = () => document.querySelector('.typst-select-menu[role=listbox]');
        trigger.click();
        const options = menu().querySelectorAll('[role=option]');
        assert(Array.from(options, option => option.textContent).join() === label &&
          options[0].getAttribute("aria-selected") === "true", "type labels");
        const bounds = Array.from(options, option => {
          const text = document.createRange();
          text.selectNodeContents(option.firstChild);
          return { label: text.getBoundingClientRect(), mark: option.querySelector("svg").getBoundingClientRect() };
        });
        assert(bounds[0].label.left === bounds[1].label.left && bounds[0].mark.right === bounds[1].mark.right &&
          bounds.every(item => item.label.right < item.mark.left), "type labels left, checkmarks right");
        assert(menu().offsetWidth >= 120 && menu().getBoundingClientRect().top >= trigger.getBoundingClientRect().bottom,
          "menu covered trigger");
        key("ArrowDown");
        key("Escape");
        assert(!menu() && document.activeElement === trigger && trigger.getAttribute("aria-expanded") === "false", "escape");
        trigger.click();
        assert(document.querySelectorAll(".typst-select-menu").length === 1, "duplicate menu");
        menu().firstElementChild.click();
        key("Enter");
        key("ArrowDown");
        key("Enter");
        trigger.click();
        document.documentElement.style.setProperty("--typst-motion-factor", "0");
        document.body.dispatchEvent(new PointerEvent("pointerdown", { bubbles:true }));
        assert(!document.querySelector(".typst-select-menu"), "zero motion should remove the menu immediately");
        document.documentElement.style.removeProperty("--typst-motion-factor");
        trigger.click();
        dispose();
        assert(panel.textContent === "Original", "reused title");
      }
      assert(changes === 2, "repeated conversion");
      await verifySelectControls();
      await verifyConversion();
    } finally {
      document.documentElement.style.removeProperty("--typst-motion-factor");
      style.remove(); panel.remove(); setLocaleForTesting("zh_CN");
    }
  });
  await attempt("formula selection keys", verifyFormulaSelectionKeys);
  await attempt("Ctrl+R replacements undo from the widget without stealing field edits", async () => {
    const panel = document.createElement("div");
    panel.className = "protyle-util";
    panel.innerHTML = '<div class="block__icons"><button></button></div><textarea>x+x</textarea>';
    document.body.append(panel);
    const box = panel.querySelector("textarea");
    // SiYuan stops bubbling in its own native textarea listener.
    box.addEventListener("keydown", event => event.stopPropagation());
    let shortcutReplace = "Ctrl+H";
    const received = [];
    const host = event => {
      if (event.defaultPrevented || !event.ctrlKey) return;
      received.push(event.key);
      if (event.key === "r" || event.key === "k") event.preventDefault();
    };
    window.addEventListener("keydown", host);
    const session = createFormulaSessions({undoSteps:20, undoMemoryMiB:1, undoMergeMs:1000}).mount(box);
    const tools = installFormulaPanelTools(panel, box, panel.querySelector("button"), {
      read: () => ({...defaultEditorSettings, shortcutReplace}), subscribe: () => () => {},
    }, null);
    panel.addEventListener("keydown", e => tools.handleKeyDown(e), true);
    const press = (key, ctrlKey = true) => !document.activeElement.dispatchEvent(
      new KeyboardEvent("keydown", {key, ctrlKey, bubbles:true, cancelable:true}));
    const field = name => panel.querySelector('[data-find-action="' + name + '"]');
    const type = (name, value) => {
      const input = field(name);
      input.focus();
      input.value = value;
      input.dispatchEvent(new Event("input", {bubbles:true}));
    };
    try {
      box.focus();
      assert(press("r") && press("k") && received.join() === "r,k", "host fallback skipped or duplicated");
      assert(!press("c") && received.length === 2, "clipboard escaped the textarea");
      assert(!press("u") && received.length === 3, "unbound command suppressed");
      shortcutReplace = "Ctrl+R";
      assert(press("r") && received.length === 3, "configured replace shortcut ignored");
      shortcutReplace = "Ctrl+H";
      assert(press("r") && received.join() === "r,k,u,r", "find field blocked host fallback");
      type("query", "x");
      type("replacement", "y");
      press("Enter", false);
      assert(box.value === "y+x", "single replace");
      assert(press("z") && box.value === "x+x", "Ctrl+Z missed the replacement");
      assert(press("y") && box.value === "y+x", "redo single replacement");
      press("z");
      type("replacement", "a\\nb");
      field("regex").click();
      field("replace-all").click();
      assert(box.value === "a\nb+a\nb", "multiline replace all");
      assert(press("z") && box.value === "x+x", "replace all must undo in one step");
      type("replacement", "b");
      press("Enter", false);
      type("replacement", "c");
      assert(!press("z") && box.value === "b+x", "stole field undo");
      session.dispose();
      press("Enter", false);
      assert(box.value === "b+c" && press("z") && box.value === "b+x", "native undo without session history");
      window.removeEventListener("keydown", host);
      box.focus();
      assert(press("r"), "unbound Ctrl+R would reload the draft");
      tools.dispose();
      assert(!press("r"), "disposed editor still intercepted Ctrl+R");
    } finally { window.removeEventListener("keydown", host); tools.dispose(); session.dispose(); panel.remove(); }
  });
  await attempt("word wrap preserves the caret, horizontal scroll and folded text", () => withFrames(async () => {
    const panel = document.createElement("div"), element = document.createElement("div");
    panel.className = "protyle-util";
    panel.style.cssText = "position:fixed;left:16px;top:16px;width:360px";
    panel.innerHTML = '<div><button data-type="export"></button></div>' +
      '<div class="protyle-util__scroll" style="height:108px;overflow:auto">' +
      '<div class="fn__flex" style="display:flex"><div class="protyle-linenumber__rows" style="line-height:24px">' +
      '<span style="display:block;height:384px"></span><span style="display:block;height:24px"></span></div>' +
      '<textarea style="font:16px/24px monospace;white-space:pre-wrap;overflow:hidden"></textarea></div></div>';
    element.dataset.type = "NodeMathBlock";
    element.dataset.subtype = "math";
    document.body.append(element, panel);
    const box = panel.querySelector("textarea");
    const source = "f(" + "y".repeat(24) + ") = " + "x + ".repeat(60) + "alpha\nbeta";
    box.value = source;
    let current = defaultEditorSettings;
    const editor = createNativeMathEditorEnhancer({
      onPanelReady() {
        const header = panel.firstElementChild;
        header.className = "block__icons";
        const history = document.createElement("button");
        header.append(history);
        const tools = installFormulaPanelTools(panel, box, history, {
          read: () => current, subscribe: () => () => {},
          async setWordWrap(wordWrap) { current = {...current, wordWrap}; },
        }, null);
        return () => tools.dispose();
      },
      resolveDialect: () => "typst", assistance: { read: () => defaultEditorSettings, preferred: word => word },
    });
    try {
      assert(editor.enhance({ toolbar: { subElement: panel }, renderElement: element }), "enhance failed");
      const overlay = panel.querySelector("pre[data-typst-highlight]");
      const folded = panel.querySelector(".typst-assist-folded");
      const pos = source.indexOf("alpha");
      box.focus();
      box.setSelectionRange(pos, pos + 2, "backward");
      const pane = panel.querySelector(".protyle-util__scroll");
      await new Promise(resolve => requestAnimationFrame(resolve));
      assert(box.scrollWidth === box.clientWidth && box.scrollHeight > box.clientHeight && pane.scrollHeight === pane.clientHeight, "default wrap");
      const wrap = panel.querySelector("[data-typst-native-wrap]");
      assert(wrap.getAttribute("aria-pressed") === "true" && box.wrap === "soft", "default wrap button");
      assert(panel.querySelector('.typst-editor-status [data-typst-assist-action="issues"]') &&
        !panel.querySelector('.block__icons [data-typst-assist-action="issues"]'), "syntax status missing");
      const issues = panel.querySelector('.typst-editor-status [data-typst-assist-action="issues"]');
      issues.click();
      assert(issues.getAttribute("aria-expanded") === "true", "syntax popup did not open");
      issues.click();
      assert(issues.getAttribute("aria-expanded") === "false", "syntax popup did not close");
      wrap.click();
      assert(!current.wordWrap && wrap.getAttribute("aria-pressed") === "false", "wrap state not saved");
      await Promise.resolve();
      assert(box.scrollLeft > 0 && overlay.scrollLeft === box.scrollLeft, "caret lost after disabling wrap");
      assert(box.selectionStart === pos && box.selectionEnd === pos + 2 && box.selectionDirection === "backward", "selection lost");
      assert(getComputedStyle(box).overflowX === "auto" && getComputedStyle(overlay).whiteSpace === "pre", "unwrapped overlay");
      assert(pane.scrollHeight === pane.clientHeight, "host mirror left phantom wrapped rows");
      box.scrollLeft = box.scrollWidth;
      box.dispatchEvent(new Event("scroll"));
      assert(Math.abs(box.scrollLeft - overlay.scrollLeft) <= 1, "scroll drift near line end");
      box.wrap = "soft";
      await Promise.resolve();
      assert(box.scrollTop > 0 && overlay.scrollTop === box.scrollTop && box.scrollLeft === 0, "wrapped caret hidden outside textarea");
      box.wrap = "off";
      await Promise.resolve();
      box.setSelectionRange(2, 2);
      panel.querySelector('[data-typst-assist-action="fold"]').click();
      assert(!folded.hidden && folded.scrollWidth > folded.clientWidth && folded.scrollLeft > 0, "unwrapped fold");
      wrap.click();
      await Promise.resolve();
      assert(box.scrollLeft === 0 && overlay.scrollLeft === 0 && folded.scrollLeft === 0 &&
        folded.scrollWidth === folded.clientWidth && box.value === source, "restoring wrap");
    } finally {
      editor.dispose();
      panel.remove();
      element.remove();
    }
    assert(box.style.whiteSpace === "pre-wrap" && box.style.overflowX === "hidden", "host styles not restored");
  }));
  await attempt("folded source preserves nested ranges, coloring, offsets and keyboard access", () => withFrames(() => withFixture(async f => {
    const source = f.box.value;
    f.box.parentElement.setAttribute("data-type", "NodeMathBlock");
    const numbering = document.createElement("button");
    numbering.dataset.typstNativeNumbering = "1";
    f.panel.append(numbering);
    f.api.render(f.tokens);
    const folded = f.panel.querySelector(".typst-assist-folded");
    const all = f.panel.querySelector('[data-typst-assist-action="fold"]');
    const outer = source.indexOf("("), inner = source.indexOf("(", outer + 1);
    const marker = f.overlay.querySelector("[data-typst-marker]");
    assert(marker && f.overlay.textContent === source, "missing full inlay source");
    const word = [...f.overlay.children].find(node => node.textContent === "alpha");
    word.style.color = "rgb(12, 34, 56)";
    f.box.style.fontVariantLigatures = "none";
    f.box.focus();
    f.box.setSelectionRange(0, 0);
    await new Promise(resolve => requestAnimationFrame(resolve));
    const gutter = f.panel.querySelector('[data-typst-fold-start="' + inner + '"]');
    assert(gutter, "inner gutter control missing");
    const rail = f.panel.querySelector(".typst-ide-gutter");
    assert(rail.querySelector("[data-active]") && !f.panel.querySelector(".typst-ide-line"),
      "active line should only be marked in the gutter");
    const number = rail.querySelector('[data-typst-number-row="0"]');
    assert(number.textContent === "3" && !rail.textContent.includes("#"), "number button must reuse the source line");
    assert(number.title === "L3 轻触选中 长按管理编号与引用" && number.getAttribute("aria-label") === number.title,
      "number tooltip must use the source line rather than the equation index");
    assert(number.dataset.numbered === "eq:sample" && getComputedStyle(number,"::before").width === "3px", "missing number stripe");
    assert(parseFloat(getComputedStyle(number).paddingLeft) >= 4, "line number overlaps bar");
    assert(number.offsetWidth >= 24 && rail.offsetWidth === number.offsetWidth + gutter.offsetWidth, "extra numbering column");
    let selected = null;
    f.box.addEventListener("typst-number-row", e => selected = e.detail, {once:true});
    number.click();
    assert(selected === null && f.box.selectionStart === source.lastIndexOf("\n") + 1 &&
      f.box.selectionEnd === source.length, "click should select just the last source line");
    const context = new MouseEvent("contextmenu", {bubbles:true, button:2, cancelable:true});
    assert(!number.dispatchEvent(context) && selected === 0, "right-click did not manage the equation row");
    gutter.click();
    assert(!folded.hidden && folded.querySelector("button").dataset.sourceStart === String(inner), "wrong gutter target");
    const original = getComputedStyle(f.box);
    for (const node of [folded, folded.querySelector("span"), folded.querySelector("button")]) {
      const style = getComputedStyle(node);
      assert(style.fontFamily === original.fontFamily && style.fontSize === original.fontSize &&
        style.fontVariantLigatures === original.fontVariantLigatures, "folded text lost editor font");
    }
    assert(all.title === "展开", "gutter did not update fold action");
    const expandIcon = all.innerHTML;
    assert(!folded.querySelector("small") && !folded.textContent.includes("eq:"), "single-line hint or marker leaked");
    folded.dispatchEvent(new MouseEvent("contextmenu", {bubbles:true,cancelable:true,clientX:110,clientY:90}));
    document.activeElement.dispatchEvent(new KeyboardEvent("keydown", {key:"Escape",bubbles:true}));
    f.box.dispatchEvent(new KeyboardEvent("keyup", {key:"Escape",bubbles:true}));
    assert(f.popup().hidden && !folded.hidden, "closing the menu also expanded the source");
    f.box.dispatchEvent(new KeyboardEvent("keydown", {key:"Escape",bubbles:true,cancelable:true}));
    assert(folded.hidden && document.activeElement === f.box, "Escape did not restore editing");
    assert(all.title === "折叠" && all.innerHTML !== expandIcon, "fold action did not reset");
    f.box.setSelectionRange(inner + 1, inner + 1);
    f.box.dispatchEvent(new Event("selectionchange"));
    const bar = f.panel.querySelector(".typst-editor-status");
    assert(bar.textContent.includes("L2, C8") && bar.textContent.includes("3 行  " + Array.from(source).length + " 字符"), "bad status " + bar.textContent);
    all.click();
    assert(folded.querySelector("button").dataset.sourceStart === String(inner) && all.title === "展开", "expected innermost fold");
    f.box.setSelectionRange(0,0);
    f.box.dispatchEvent(new Event("selectionchange"));
    all.click();
    assert(folded.querySelector("button").dataset.sourceStart === String(outer) &&
      folded.querySelector("small").textContent === "3 行", "outer fold metadata");
    assert(folded.querySelector("button").title === "展开", "folded tooltip");
    folded.querySelector("button").click();
    assert(f.box.selectionStart === outer+1 && f.box.selectionEnd === outer+1 && document.activeElement === f.box,
      "expansion did not move the caret inside the brackets");
    assert(folded.querySelector("button").dataset.sourceStart === String(inner) &&
      !folded.textContent.includes("x + y"), "expanding parent lost nested fold");
    const part = folded.querySelector('[data-source-start="' + source.indexOf("alpha") + '"]');
    assert(part.style.color === word.style.color, "lost highlight");
    const point = document.createRange();
    point.setStart(part.firstChild, 2);
    point.collapse(true);
    const rect = point.getBoundingClientRect();
    part.dispatchEvent(new MouseEvent("click", {bubbles:true,clientX:rect.left,clientY:rect.top+rect.height/2}));
    assert(folded.hidden && f.box.selectionStart === source.indexOf("alpha") + 2 &&
      f.box.selectionEnd === f.box.selectionStart, "click lost UTF-16 offset " + f.box.selectionStart);
    f.box.setSelectionRange(0,0);
    f.box.dispatchEvent(new Event("selectionchange"));
    all.click();
    assert(!folded.hidden, "folding before edit");
    f.box.dispatchEvent(new InputEvent("beforeinput", {inputType:"insertText",data:"x"}));
    assert(folded.hidden, "folded view blocked input");
    all.click();
    const find = installFormulaFind(f.panel, f.box);
    try {
      find.open(true);
      assert(folded.hidden && all.getAttribute("aria-pressed") === "false", "search left folded view visible");
    } finally { find.dispose(); }
    assert(f.box.value === source && f.overlay.textContent === source, "folding modified source");
  }, "typst", "frac(\n  sqrt(x + y + 1234567890123456789),\n  z) + 𝛼 + alpha /* <eq:sample> */", {checkSyntax:false})));
  await attempt("active background follows source lines across wrapping, folds, scrolling and blur", () => withFrames(async () => {
    const panel = document.createElement("div"), element = document.createElement("div");
    panel.className = "protyle-util";
    panel.style.cssText = "position:fixed;left:16px;top:16px;width:280px";
    const style = document.createElement("style");
    style.textContent = formulaToolbarCss;
    const scheme = parseColorScheme({preset:"light",editor:{activeLine:true,dark:"idea-dark"}});
    function paint(dark) {
      for (const [key, color] of Object.entries(colorSchemeVariables(scheme, dark))) panel.style.setProperty(key, color);
    }
    paint(false);
    panel.innerHTML = '<div><button data-type="export"></button></div>' +
      '<div class="protyle-util__scroll"><div class="fn__flex" style="display:flex;height:120px">' +
      '<div class="protyle-linenumber__rows"></div>' +
      '<textarea style="font:16px/24px monospace;white-space:pre-wrap;overflow:hidden;border:0;padding:0"></textarea></div></div>';
    element.dataset.type = "NodeMathBlock";
    element.dataset.subtype = "math";
    document.body.append(element, panel);
    const box = panel.querySelector("textarea");
    panel.append(style);
    const long = "abc + ".repeat(12) + "x";
    const source = box.value = "a\n" + long + "\n\nf(\n x + y\n)\n" + long;
    const editor = createNativeMathEditorEnhancer({
      resolveDialect: () => "typst", assistance: { read: () => defaultEditorSettings, preferred: word => word },
    });
    try {
      assert(editor.enhance({ toolbar: { subElement: panel }, renderElement: element }), "enhance failed");
      const surface = box.parentElement, folded = panel.querySelector(".typst-assist-folded");
      const frame = () => new Promise(resolve => requestAnimationFrame(resolve));
      const place = async at => {
        box.setSelectionRange(at, at);
        box.dispatchEvent(new Event("selectionchange"));
        await frame();
      };
      const start = () => parseFloat(surface.style.getPropertyValue("--typst-line-top"));
      const depth = () => parseFloat(surface.style.getPropertyValue("--typst-line-bottom")) - start();
      const painted = node => getComputedStyle(node).backgroundImage.includes("rgba(238, 238, 238, 0.35)");
      box.focus();
      await place(2);
      const full = depth();
      assert(painted(box) && full > 48 && !box.getAnimations().length, "missing wrapped band " + full);
      const token = panel.querySelector("[data-typst-token=identifier]");
      assert(token && getComputedStyle(token).color === "rgb(0, 0, 0)" &&
        getComputedStyle(box).backgroundColor === "rgb(255, 255, 255)", "Light+ source colors");
      paint(true);
      assert(getComputedStyle(token).color === "rgb(169, 183, 198)" &&
        getComputedStyle(box).backgroundColor === "rgb(43, 43, 43)" &&
        getComputedStyle(box).backgroundImage.includes("rgb(50, 50, 50)"), "live Darcula source colors");
      const classic = parseColorScheme({editor:{follow:false,fixed:"idea-light",activeLine:true}});
      for (const [key, value] of Object.entries(colorSchemeVariables(classic))) panel.style.setProperty(key, value);
      assert(getComputedStyle(box, "::selection").backgroundColor.includes("0.25"), "Classic Light selection obscures syntax");
      paint(false);
      await place(2 + long.length);
      assert(depth() === full, "moving within a source line changed its band");
      await place(3 + long.length);
      assert(depth() === 24, "empty line must span one row " + depth());
      await place(source.length);
      assert(depth() === full, "final wrapped line clipped " + depth());
      box.wrap = "off";
      await Promise.resolve();
      box.scrollTop = box.scrollHeight;
      box.dispatchEvent(new Event("scroll"));
      await frame();
      assert(depth() === 24 && start() >= -1 && start() < box.clientHeight, "unwrapped scroll drift " + start());
      box.scrollTop = 0;
      box.dispatchEvent(new Event("scroll"));
      await place(source.indexOf("f("));
      panel.querySelector("[data-typst-fold-start]").click();
      await frame();
      assert(!painted(box) && painted(folded) && depth() === 24, "fold projection painted twice or lost band");
      panel.querySelector("[data-typst-fold-start]").click();
      for (const text of ["", "x\n", "x + ".repeat(600) + "\n"]) {
        box.value = text;
        box.dispatchEvent(new InputEvent("input", { bubbles:true, inputType:"insertText" }));
        await place(text.length);
        assert(painted(box) && depth() === 24, "empty final row missing for length " + text.length);
        if (text.length > 1024) assert(panel.querySelector('[data-typst-highlight="plain"]'), "plain fallback not exercised");
      }
      panel.style.removeProperty("--typst-editor-active-line");
      assert(!painted(box), "disabling line color left background visible");
      box.blur();
      assert(getComputedStyle(box).backgroundImage === "none", "blur left a stale band");
    } finally {
      editor.dispose();
      panel.remove();
      element.remove();
    }
  }));
  await attempt("fold groups share a line action, animate locally and leave short scripts alone", () => withFrames(() => withFixture(async f => {
    const fold = f.panel.querySelector('[data-typst-assist-action="fold"]');
    const view = f.panel.querySelector(".typst-assist-folded");
    const chevron = () => f.panel.querySelector("[data-typst-fold-start]");
    const paint = () => f.panel.querySelector("[data-typst-fold-motion]");
    f.box.focus();
    f.box.setSelectionRange(0, 0);
    f.box.dispatchEvent(new Event("selectionchange"));
    await new Promise(resolve => requestAnimationFrame(resolve));
    assert(fold.disabled && f.panel.querySelectorAll("[data-typst-fold-start]").length === 1,
      "short super/subscripts must not be foldable");
    const arrow = chevron();
    const lineButton = arrow.previousElementSibling;
    const color = getComputedStyle(arrow).color;
    assert(arrow.offsetWidth >= 17, "chevron too close to gutter edge");
    assert(chevron().tabIndex === 0 && getComputedStyle(chevron()).backgroundColor === "rgba(0, 0, 0, 0)",
      "chevron keyboard or styling");
    const start = f.box.value.indexOf("\n") + 1;
    f.box.setSelectionRange(start, start);
    f.box.dispatchEvent(new Event("selectionchange"));
    assert(!fold.disabled, "toolbar ignored active line");
    fold.click();
    assert(view.querySelectorAll("button").length === 2 && paint()?.childElementCount === 2, "did not fold both siblings");
    await new Promise(resolve => requestAnimationFrame(resolve));
    assert(arrow === chevron() && arrow.getAttribute("aria-expanded") === "false", "chevron replaced during fold");
    const transitions = arrow.getAnimations({subtree:true});
    if (matchMedia("(prefers-reduced-motion: no-preference)").matches) {
      assert(transitions.some(t => t.transitionProperty === "transform"), "missing chevron rotation");
    }
    transitions.forEach(t => t.finish());
    assert(getComputedStyle(arrow).color !== color, "folded chevron color unchanged");
    const second = view.querySelectorAll("button")[1];
    const at = Number(second.dataset.sourceStart) + 1;
    second.click();
    assert(f.box.selectionStart === at && view.querySelectorAll("button").length === 1 && paint()?.childElementCount === 1,
      "clicked placeholder failed to select only its group");
    document.documentElement.style.setProperty("--typst-motion-factor", "0");
    try {
      chevron().click();
      assert(view.hidden && !paint(), "zero-duration transition leaked");
      await new Promise(resolve => requestAnimationFrame(resolve));
      assert(arrow === chevron() && !arrow.getAnimations({subtree:true}).length, "zero-duration rotation leaked");
      assert(document.activeElement !== lineButton && getComputedStyle(lineButton).backgroundColor === "rgba(0, 0, 0, 0)",
        "expanding a fold highlighted the line number");
    } finally { document.documentElement.style.removeProperty("--typst-motion-factor"); }
    fold.click();
    f.api.dispose();
    assert(!paint(), "fold animation leaked on dispose");
  }, "typst", "x^(2) + x_(i)\na^(" + "x".repeat(24) + ")_(" + "𝛼".repeat(24) + ")", {checkSyntax:false})));
  await attempt("desktop line numbers expose mouse actions and preserve a continuation's equation", () => withFrames(async () => {
    Object.defineProperty(navigator, "userAgent", {value:"Mozilla/5.0 (X11; Linux x86_64)", configurable:true});
    try {
      await withFixture(async f => {
        const shortcut = document.createElement("button");
        shortcut.dataset.typstNativeNumbering = "1";
        f.panel.append(shortcut);
        f.api.render(f.tokens);
        await wait(35);
        const line = f.panel.querySelector('[data-typst-source-line="4"]');
        assert(line.title === "L4 左键单击选中 右键单击管理编号与引用", "wrong desktop tooltip " + line.title);
        const marker = f.panel.querySelector("[data-typst-number-row]");
        assert(getComputedStyle(marker, "::before").transitionProperty.includes("transform"), "missing stripe transition");
        const blank = f.panel.querySelector('[data-typst-source-line="2"]');
        for (const action of [blank, marker, line]) {
          const stripe = getComputedStyle(action, "::before");
          assert(stripe.width === "3px" && stripe.opacity === "0", "missing or visible idle stripe on " + action.title);
          assert(getComputedStyle(action).paddingLeft === "5px", "unaligned line numbers");
        }
        blank.click();
        assert(f.box.selectionStart === 2 && f.box.selectionEnd === 2, "blank line selection");
        let selected;
        f.box.addEventListener("typst-number-row", e => selected = e.detail);
        line.click();
        assert(f.box.value.slice(f.box.selectionStart, f.box.selectionEnd) === " + x" && selected === undefined, "wrong source selection");
        line.dispatchEvent(new MouseEvent("contextmenu", {button:2, bubbles:true, cancelable:true}));
        assert(selected === 1, "wrong equation for continuation");
      }, "typst", "a\n\n + b \\\n + x\n + y");
    } finally { delete navigator.userAgent; }
  }));
  await attempt("line numbers select source lines and long-press opens numbering once", () => withFrames(() => withFixture(async f => {
    const action = document.createElement("button");
    action.dataset.typstNativeNumbering = "1";
    f.panel.append(action);
    f.api.render(f.tokens);
    const calls = [];
    f.box.addEventListener("typst-number-row", e => calls.push(e.detail));
    const num = () => f.panel.querySelector('[data-typst-source-line="2"]');
    const pointer = (type, x = 8) => num().dispatchEvent(new PointerEvent(type, {
      pointerId:7, pointerType:"touch", isPrimary:true, bubbles:true, clientX:x, clientY:5,
    }));
    await wait(60);
    pointer("pointerdown");
    pointer("pointerup");
    num().click();
    assert(f.box.value.slice(f.box.selectionStart, f.box.selectionEnd) === "  + b" &&
      !calls.length, "tap did not select continuation line");
    f.box.setSelectionRange(0,0);
    pointer("pointerdown");
    pointer("pointermove",40);
    await wait(530);
    pointer("pointerup");
    assert(!calls.length, "pan opened menu");
    pointer("pointerdown");
    await wait(530);
    num().dispatchEvent(new MouseEvent("contextmenu", {bubbles:true,cancelable:true}));
    pointer("pointerup");
    num().click();
    assert(calls.length === 1 && calls[0] === 0 && !f.box.selectionEnd, "long press leaked a click or duplicated the dialog");
    pointer("pointerdown");
    pointer("pointerup");
    num().click();
    assert(f.box.selectionEnd === 7, "next tap was swallowed");
  }, "typst", "a\n  + b\n  + c")));
  await attempt("Ctrl wheel belongs only to an open help card, even at the scroll boundary", () => withFixture(async f => {
    const wheel = ctrlKey => new WheelEvent("wheel", { ctrlKey, deltaY: 70, bubbles: true, cancelable: true });
    assert(f.box.dispatchEvent(wheel(true)), "zoom blocked before hover");
    f.move("integral", { ctrlKey: true }); await wait(180);
    const card = f.popup();
    card.style.maxHeight = "50px";
    assert(!f.box.dispatchEvent(wheel(true)) && card.scrollTop > 0, "hover did not consume and scroll");
    card.scrollTop = card.scrollHeight;
    assert(!card.dispatchEvent(wheel(true)), "zoom leaked at boundary");
    assert(card.dispatchEvent(wheel(false)), "normal scrolling intercepted");
    f.release();
    assert(f.box.dispatchEvent(wheel(true)), "zoom blocked after closing");
  }));
  await attempt("Ctrl-hover prefers definitions, lists later references and cleans up stale results", () => withFixture(async f => {
    const root = document.createElement("div");
    root.className = "protyle-wysiwyg";
    const element = document.createElement("div");
    element.className = "render-node";
    element.dataset.type = "NodeMathBlock";
    element.dataset.nodeId = "20261214110000-bbbbbbb";
    element.dataset.content = f.box.value;
    root.append(element);
    document.body.append(root);
    const firstId = "20261214110000-aaaaaaa", opened = [];
    const rows = [{ locator: { blockId: "20261214110000-ddddddd", slot: 0, source: "f(0)" } },
      { locator: { blockId: firstId, slot: 0, source: "f(x) := x^2 \\ g_T(t) := t" } },
      { locator: { blockId: firstId, slot: 1, source: "f(x) + ".repeat(18) } },
      { locator: { blockId: element.dataset.nodeId, slot: 0, source: f.box.value } },
      { locator: { blockId: "20261214110000-eeeeeee", slot: 0, source: "f + a" } }];
    let reads = 0;
    const tracker = installKeywordTracker(document, {
      admit: () => true, defaultTypst: () => true, decode: x => x,
      preview: node => ({ output:node.firstChild, source:"g_T(t)" }),
      documentId: () => "20261214110000-ccccccc", openBlock: id => opened.push(id),
    }, async () => { reads++; return { ok: true, overrides: new Map(), formulas: { rows } }; });
    const life = new AbortController();
    try {
      tracker.bind(element, f.box, f.overlay, () => true, life.signal);
      f.move("f");
      f.box.dispatchEvent(new KeyboardEvent("keydown", { key: "Control", ctrlKey: true, bubbles: true }));
      await wait(200);
      const card = document.querySelector("[data-typst-keywords]");
      assert(card?.querySelectorAll("button").length === 20, "related locations missing");
      assert(card.querySelector("button").dataset.role === "definition" &&
        card.querySelectorAll('button[data-role="call"]').length === 18 &&
        card.querySelector('button[data-role="reference"]').textContent.includes("f + a"), "wrong symbol roles");
      assert(f.overlay.querySelector("[data-typst-tracked]"), "no highlight");
      const wheel = new WheelEvent("wheel", { ctrlKey:true, bubbles:true, cancelable:true, deltaY:80 });
      assert(!card.dispatchEvent(wheel) && card.scrollTop > 0, "card did not scroll");
      f.click("f", { ctrlKey:true });
      assert(opened[0] === firstId && card.inert, "definition did not open");
      f.move("f", { ctrlKey: true }); await wait(160);
      assert(reads === 1 && !card.inert, "failed rapid reopen or cache reuse");
      life.abort();
      assert(!card.isConnected && !f.overlay.querySelector("[data-typst-tracked]"), "leaked on dispose");
      element.dataset.content = "\\t{g_T(t)}";
      element.innerHTML = "<math><msub><mi>g</mi><mi>T</mi></msub><mo>(</mo><mi>t</mi><mo>)</mo></math>";
      const sub = element.querySelector("msub");
      const rect = sub.getBoundingClientRect();
      sub.dispatchEvent(new MouseEvent("mousemove", { bubbles:true, ctrlKey:true, clientX:rect.left + 2, clientY:rect.top + 2 }));
      await wait(300);
      assert(card.isConnected && card.querySelector("button strong")?.textContent === "g_T", "subscript binding in preview");
    } finally { life.abort(); tracker.dispose(); root.remove(); }
  }, "typst", "f(y)"));
  await attempt("touch editing actions, formatting rules and wide targets in a narrow panel", () => withFixture(async f => {
    const toolbar = f.panel.firstElementChild;
    toolbar.className = "block__icons";
    const title = document.createElement("span");
    title.className = "resize__move";
    title.textContent = "公式块";
    toolbar.prepend(title);
    f.panel.style.width = "288px";
    const style = document.createElement("style");
    style.textContent = ".block__icons { display:flex;align-items:center;min-height:42px;font-weight:600;font-size:16px }"
      + formulaToolbarCss + typstSettingsStyles;
    f.panel.append(style);
    const layout = installFormulaToolbar(f.panel, ["issues", "export"]);
    const menu = f.panel.querySelector("[data-typst-edit-menu]");
    const layoutStyle = style.sheet;
    // Headless Chrome normally has no pointing device. Exercise both branches
    // via CSSOM so this assertion uses the actual touch selectors and cascade.
    function touch(sheet, primary = true) {
      for (const rule of sheet.cssRules) {
        if (rule instanceof CSSMediaRule && rule.conditionText.includes(primary ? "pointer:" : "any-pointer:")) {
          rule.media.mediaText = "all";
        }
      }
    }
    const wide = node => node.offsetWidth >= 44 && node.offsetHeight >= 44;
    const settings = document.createElement("div");
    settings.className = "typst-toolbar-settings";
    settings.innerHTML = '<div data-toolbar-item><button class="b3-button">+</button></div>';
    f.panel.append(settings);
    const find = installFormulaFind(f.panel, f.box);
    try {
      if (!matchMedia("(pointer: coarse)").matches) {
        touch(layoutStyle, false);
        assert(!menu.offsetWidth, "secondary touch input enabled the touch toolbar");
        assert(toolbar.offsetHeight === 34, "oversized desktop toolbar");
        assert(getComputedStyle(title).fontSize === "12px" && getComputedStyle(title).fontWeight === "400", "large or bold title");
        assert(toolbar.querySelector('[data-type="export"]').offsetHeight === 24, "oversized desktop action");
      }
      touch(layoutStyle);
      assert(wide(menu) && wide(settings.querySelector("button")), "small touch control");
      assert(!toolbar.querySelector('[data-typst-assist-action="format"]').offsetWidth, "hidden format button came back");
      menu.click();
      const popup = f.popup();
      const rules = [...popup.querySelectorAll("button")].find(b => b.textContent === "代码美化规则");
      assert(wide(rules) && menu.getAttribute("aria-expanded") === "true", "rules not accessible from touch menu");
      assert(popup.getAnimations().some(a => a.id === "typst-menu-open"), "missing menu motion");
      menu.click();
      const exit = f.panel.querySelector(".typst-assist-exit");
      assert(exit?.inert && exit.getAnimations().some(a => a.id === "typst-menu-close"), "missing menu exit");
      assert(popup.hidden && menu.getAttribute("aria-expanded") === "false" && document.activeElement === f.box, "close did not restore editing");
      menu.click();
      assert(!exit.isConnected, "stale exit");
      [...popup.querySelectorAll("button")].find(b => b.textContent === "代码美化规则").click();
      const spaces = popup.querySelector('[data-typst-format-rule="spaces"]');
      assert(wide(spaces) && menu.getAttribute("aria-expanded") === "false", "rule replaced menu incorrectly");
      spaces.click();
      spaces.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
      assert(f.box.value === "x+y" && popup.hidden, "touch action changed source or captured Escape");
      find.open(true);
      const widget = f.panel.querySelector("[data-typst-find]");
      touch(widget.querySelector("style").sheet);
      assert([...widget.querySelectorAll("button")].every(wide), "small search control");
      assert(widget.scrollWidth <= widget.clientWidth, "touch search overflows");
    } finally { find.dispose(); layout.dispose(); }
  }, "typst", "x+y"));
  await attempt("code formatting rules toggle in place, preserve source and share panel motion", () => withFixture(async f => {
    const format = f.panel.querySelector('[data-typst-assist-action="format"]');
    assert(format.getAttribute("aria-label") === "代码美化", "toolbar still describes rendering");
    format.style.cssText += ";position:fixed;bottom:1px;right:1px";
    const open = () => format.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true }));
    open();
    const popup = f.popup();
    const items = popup.querySelectorAll('[role="switch"]');
    const entrance = popup.getAnimations().find(a => a.id === "typst-rules-open");
    assert(entrance?.effect.getTiming().duration === 180, "missing panel entrance");
    assert(items.length === 2 && [...items].every(item => item.getAttribute("aria-checked") === "true"), "initial rule state");
    assert(document.activeElement === items[0], "first switch should receive focus");
    const track = items[0].querySelector("span");
    const rule = [...popup.querySelector("style").sheet.cssRules].find(r => r.conditionText?.includes("prefers-reduced-motion"));
    assert(rule, "format switch lacks reduced motion guard");
    const originalMedia = rule.media.mediaText;
    rule.media.mediaText = "all";
    for (const factor of [1, .375, 2, 0]) {
      popup.style.setProperty("--typst-motion-factor", String(factor));
      for (const pseudo of [null, "::before"]) {
        const style = getComputedStyle(track, pseudo);
        assert(Math.abs(parseFloat(style.transitionDuration) * 1000 - 120 * factor) < .01 &&
          style.transitionTimingFunction.startsWith("cubic-bezier"), "incorrect format switch motion");
      }
    }
    popup.style.setProperty("--typst-motion-factor", "2");
    rule.media.mediaText = "not all";
    assert(getComputedStyle(track).transitionDuration === "0s" &&
      getComputedStyle(track, "::before").transitionDuration === "0s", "format switch ignores reduced motion");
    rule.media.mediaText = originalMedia;
    popup.style.removeProperty("--typst-motion-factor");
    items[0].click();
    assert(items[0].isConnected && items[0].getAttribute("aria-checked") === "false", "rule did not toggle in place");
    assert(popup.getAnimations().includes(entrance), "toggle restarted entrance");
    items[0].dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowDown", bubbles: true }));
    assert(document.activeElement === items[1], "arrow navigation");
    entrance.finish();
    const rect = popup.getBoundingClientRect();
    assert(rect.right <= innerWidth && rect.bottom <= innerHeight, "menu extends past viewport");
    items[1].dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    assert(popup.hidden && document.activeElement === f.box && f.box.value === "x+y", "Escape changed the draft or lost focus");
    const ghost = f.panel.querySelector(".typst-assist-exit");
    assert(ghost?.inert && ghost.getAnimations().some(a => a.id === "typst-rules-close"), "inert exit missing");
    open();
    const spaces = popup.querySelector('[data-typst-format-rule="spaces"]');
    assert(!ghost.isConnected && spaces.getAttribute("aria-checked") === "false", "reopen lost state or retained exit");
    spaces.click();
    format.click();
    assert(popup.hidden && f.box.value === "x + y", "format action did not update source spacing");
    f.api.render(tokenizeMathSource(f.box.value, "typst"));
    f.box.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true }));
    const commands = popup.querySelectorAll('[role="menuitem"]');
    assert(popup.offsetTop >= f.box.getBoundingClientRect().top, "keyboard menu landed at viewport origin");
    assert(popup.role === "menu" && popup.ariaLabel === "更多编辑操作" && document.activeElement === commands[0], "source menu lost focus or label");
    for (const [key, index] of [["ArrowUp", commands.length - 1], ["ArrowDown", 0], ["End", commands.length - 1], ["Home", 0]]) {
      document.activeElement.dispatchEvent(new KeyboardEvent("keydown", {key,bubbles:true,cancelable:true}));
      assert(document.activeElement === commands[index] && popup.querySelectorAll('[tabindex="0"]').length === 1, "menu navigation failed: " + key);
    }
    commands[0].click();
    assert(popup.hidden && document.activeElement === f.box, "no-op formatting lost editor focus");
  }, "typst", "x+y"));
  await attempt("default Ctrl hover, structured card, SVG renderer and pointer", () => withFixture(async f => {
    f.move("integral"); await wait(470);
    assert(f.popup().hidden, "default hover must require Ctrl");
    assert(f.box.style.cursor === "text", "unmodified hover changed cursor");
    f.move("integral", { ctrlKey: true });
    assert(getComputedStyle(f.box).cursor === "pointer", "Ctrl hover did not set pointer");
    await wait(160);
    const popup = f.popup();
    assert(!popup.hidden && popup.getAttribute("role") === "tooltip", "card not shown");
    for (const part of ["heading", "title", "engine", "detail", "examples", "notes", "footer", "action"])
      assert(popup.querySelector(".typst-help-" + part), "missing card section " + part);
    assert(popup.querySelectorAll(".typst-help-example").length >= 2, "missing additional usage examples");
    assert(!popup.textContent.includes("·"), "card contains middle-dot separator");
    assert(popup.querySelector(".typst-help-engine").textContent === "Typst", "wrong engine badge");
    assert(popup.querySelector(".typst-help-action").textContent === "按住 Ctrl 单击以查看文档", "wrong default action hint");
    const link = popup.querySelector("a");
    assert(link.textContent === "查看文档", "unexpected documentation label");
    assert(getComputedStyle(link).textDecorationLine === "none", "documentation link is underlined");
    assert(!f.overlay.querySelector('[data-word="integral"]').style.borderBottom, "keyword gained underline");
    assert(f.calls.length >= 2 && f.calls.every(c => c.dialect === "typst"), "Typst renderer not called per example");
    assert(popup.querySelectorAll("svg").length === f.calls.length, "SVG results not mounted");
    assert(popup.querySelector("svg").getBoundingClientRect().height > 0, "SVG has no layout");
  }));
  await attempt("card motion matches the editor and cancels safely on reopen", () => withFixture(async f => {
    f.move("integral", { ctrlKey: true }); await wait(160);
    const popup = f.popup();
    const open = popup.getAnimations().find(animation => animation.id === "typst-help-open");
    assert(open, "missing entrance animation");
    const timing = open.effect.getTiming();
    assert(timing.duration === 180 && timing.easing === "cubic-bezier(0.2, 0, 0, 1)", "entrance differs from editor");
    const frames = open.effect.getKeyframes();
    assert(frames[0].transform === "translateY(6px)" && Number(frames[0].opacity) === 0, "entrance keyframes differ from editor");
    for (const pending of f.pending) pending.resolve(preview("typst"));
    await wait(0);
    assert(popup.getAnimations().includes(open), "formula mount restarted entrance");
    open.finish();
    f.leave();
    const ghost = f.panel.querySelector(".typst-assist-exit");
    assert(popup.hidden && ghost && ghost.inert && ghost.getAttribute("aria-hidden") === "true", "exit did not immediately deactivate the real card");
    assert(getComputedStyle(ghost).pointerEvents === "none", "exit blocks input");
    const close = ghost.getAnimations().find(animation => animation.id === "typst-help-close");
    assert(close?.effect.getTiming().duration === 140, "exit differs from editor");
    assert(close.effect.getKeyframes().at(-1).transform === "translateY(4px) scale(0.985)", "exit keyframes differ from editor");
    f.move("frac", { ctrlKey: true }); await wait(160);
    assert(!ghost.isConnected && !f.popup().hidden, "reopen retained stale exit copy");
    close.onfinish?.();
    assert(!f.popup().hidden && f.popup().querySelector(".typst-help-title").textContent === "frac", "old exit closed new card");
    f.leave();
    assert(f.panel.querySelector(".typst-assist-exit"), "exit was not started");
    await wait(240);
    assert(!f.panel.querySelector(".typst-assist-exit"), "exit snapshot leaked after completion");
    f.move("integral", { ctrlKey: true }); await wait(160); f.leave();
    f.api.dispose();
    assert(!f.panel.querySelector(".typst-assist-exit"), "dispose leaked exit snapshot");
  }, "typst", "integral + frac(a, b)", {}, true));
  await attempt("reduced motion and unavailable animations preserve direct show and hide", async () => {
    const matchMedia = window.matchMedia;
    try {
      window.matchMedia = query => query === "(prefers-reduced-motion: reduce)" ? { matches: true } : matchMedia.call(window, query);
      await withFixture(async f => {
        f.move("integral", { ctrlKey: true }); await wait(160);
        assert(!f.popup().hidden && !f.popup().getAnimations().length, "reduced motion still animates");
        f.leave();
        assert(f.popup().hidden && !f.panel.querySelector(".typst-assist-exit"), "reduced motion exit is delayed");
      });
    } finally { window.matchMedia = matchMedia; }
    await withFixture(async f => {
      f.popup().animate = () => { throw new Error("animation unavailable"); };
      f.move("integral", { ctrlKey: true }); await wait(160);
      assert(!f.popup().hidden, "failed animation prevented card display");
      f.leave(); await wait(240);
      assert(f.popup().hidden && !f.panel.querySelector(".typst-assist-exit"), "failed animation prevented cleanup");
    });
  });
  await attempt("KaTeX lexical command routes native TeX examples to MathML", () => withFixture(async f => {
    f.move("\\frac", { ctrlKey: true }); await wait(160);
    const popup = f.popup();
    assert(!popup.hidden, "KaTeX command card not shown");
    assert(popup.querySelector(".typst-help-engine").textContent === "KaTeX", "KaTeX badge missing");
    assert(f.calls.length >= 2 && f.calls.every(c => c.dialect === "katex" && c.source.startsWith("\\frac{")), "wrong dialect or examples passed to renderer");
    const math = popup.querySelector("math");
    assert(math?.namespaceURI === "http://www.w3.org/1998/Math/MathML", "native MathML not mounted");
    assert(math.getBoundingClientRect().height > 0 && math.querySelector("mfrac"), "fraction MathML not laid out");
  }, "katex", "\\frac{a}{b}"));
  await attempt("live docs trigger updates hint and exact click matching", () => withFixture(async f => {
    f.move("integral", { ctrlKey: true }); await wait(160);
    f.click("integral", { ctrlKey: true });
    assert(f.opened.length === 1, "default Ctrl click did not open documentation");
    f.settings({ docsTrigger: "altClick" }); f.api.syncLayout(); await wait(160);
    assert(f.popup().querySelector(".typst-help-action").textContent === "按住 Alt 单击以查看文档", "syncLayout retained stale action hint");
    f.click("integral", { ctrlKey: true });
    assert(f.opened.length === 1, "obsolete Ctrl trigger still opens documentation");
    f.move("integral", { altKey: true });
    assert(f.box.style.cursor === "pointer", "Alt click action lacks pointer");
    f.click("integral", { altKey: true, shiftKey: true });
    assert(f.opened.length === 1, "unexpected modifier chord opens documentation");
    f.click("integral", { altKey: true });
    assert(f.opened.length === 2, "configured Alt click did not open documentation");
    f.settings({ docsTrigger: "click", ctrlHover: false }); f.api.render(f.tokens);
    f.move("integral"); await wait(470);
    assert(f.popup().querySelector(".typst-help-action").textContent === "单击以查看文档", "render retained stale action hint");
    f.click("integral"); assert(f.opened.length === 3, "plain click trigger failed");
  }));
  await attempt("releaseHide closes or retains the card according to settings", () => withFixture(async f => {
    f.move("integral", { ctrlKey: true }); await wait(160); f.release();
    assert(f.popup().hidden && f.box.style.cursor === "text", "key release did not close default card and restore cursor");
    f.settings({ releaseHide: false });
    f.move("integral", { ctrlKey: true }); await wait(160); f.release();
    assert(!f.popup().hidden, "releaseHide=false did not retain card");
    f.leave(); assert(f.popup().hidden, "retained card did not close on leave");
  }));
  await attempt("hoverTips and ctrlDocs disable independently and update live", () => withFixture(async f => {
    f.move("integral", { ctrlKey: true }); await wait(160);
    f.settings({ ctrlDocs: false }); f.api.syncLayout(); await wait(160);
    assert(f.popup().querySelector(".typst-help-action").textContent === "点击下方链接以查看文档", "disabled action has stale modifier hint");
    assert(f.popup().querySelector("a").href.startsWith("https://"), "card lost direct documentation link");
    f.click("integral", { ctrlKey: true }); assert(f.opened.length === 0, "disabled click action opened documentation");
    f.settings({ hoverTips: false }); f.api.syncLayout(); await wait(160);
    assert(f.popup().hidden && f.box.style.cursor === "text", "disabled help remained visible or pointer remained");
    f.settings({ ctrlDocs: true }); f.api.syncLayout();
    assert(f.box.style.cursor === "pointer", "documentation action should remain available with help disabled");
    f.click("integral", { ctrlKey: true }); assert(f.opened.length === 1, "documentation action disabled together with help");
  }));
  await attempt("late async results cannot replace another keyword or reopen closed card", () => withFixture(async f => {
    f.move("integral", { ctrlKey: true }); await wait(160);
    const old = [...f.pending]; assert(old.length >= 2, "missing deferred integral renders");
    f.move("frac", { ctrlKey: true }); await wait(160);
    const next = f.pending.slice(old.length); assert(next.length >= 2, "missing deferred fraction renders");
    assert(old.every(p => p.signal.aborted), "switching tokens did not abort old render signals");
    for (const pending of old) pending.resolve(preview("typst", "STALE"));
    await wait(0);
    assert(f.popup().querySelector(".typst-help-title").textContent === "frac", "late result replaced current card");
    assert(!f.popup().textContent.includes("STALE"), "late old preview inserted into new card");
    const detachedCard = f.popup().querySelector(".typst-help-card");
    f.leave();
    assert(next.every(p => p.signal.aborted), "closing card did not abort pending renders");
    for (const pending of next) pending.resolve(preview("typst", "LATE"));
    await wait(0);
    assert(f.popup().hidden && !f.popup().childElementCount, "late results reopened card");
    assert(!detachedCard.querySelector("svg"), "late results mounted into detached card");
  }, "typst", "integral + frac(a, b)", {}, true));
  await attempt("dispose restores cursor, removes controls and aborts async work", () => withFixture(async f => {
    f.move("integral", { ctrlKey: true }); await wait(160);
    const calls = f.pending.length;
    f.api.dispose();
    assert(f.box.style.cursor === "text", "dispose did not restore original cursor");
    assert(!f.panel.querySelector(".typst-assist-popup,.typst-assist-controls,.typst-assist-folded"), "dispose left assistance DOM");
    assert(f.pending.every(p => p.signal.aborted), "dispose did not abort render signals");
    for (const pending of f.pending) pending.resolve(preview("typst", "DISPOSED"));
    f.move("integral", { ctrlKey: true }); await wait(160);
    assert(f.pending.length === calls && f.box.style.cursor === "text", "listeners remained after dispose");
  }, "typst", "integral + frac(a, b)", {}, true));
}
main().catch(error => results.push({ id: "runner", ok: false, error: error.stack || String(error) })).finally(() => {
  const output = document.createElement("pre"); output.id = "assistance-results";
  output.textContent = encodeURIComponent(JSON.stringify({ userAgent: navigator.userAgent, results }));
  document.body.append(output);
});
`;

let exitCode = 1;
try {
  const entryPath = path.join(dir, "entry.mjs"), bundlePath = path.join(dir, "bundle.js"), htmlPath = path.join(dir, "verify.html");
  await writeFile(entryPath, entry);
  await run(esbuild, [entryPath, "--bundle", "--format=iife", "--platform=browser", "--target=chrome120", "--outfile=" + bundlePath]);
  const bundle = await readFile(bundlePath, "utf8");
  await writeFile(htmlPath, '<!doctype html><meta charset="utf-8"><title>Assistance browser verification</title><body><script>' + bundle.replace(/<\/script/gi, "<\\/script") + "</script>");
  const { stdout } = await run(chrome, ["--headless=new", "--user-agent=Mozilla/5.0 (Linux; Android 14) Mobile", "--no-sandbox", "--disable-gpu", "--disable-dev-shm-usage", "--user-data-dir=" + path.join(dir, "profile"), "--virtual-time-budget=15000", "--dump-dom", pathToFileURL(htmlPath).href], { timeout: 45000, maxBuffer: 4 * 1024 * 1024 });
  const output = /<pre id="assistance-results">([^<]+)<\/pre>/.exec(stdout);
  if (!output) throw new Error("Browser produced no test report: " + stdout.slice(-3000));
  const payload = JSON.parse(decodeURIComponent(output[1]));
  console.log("[assistance-browser] " + payload.userAgent);
  for (const result of payload.results) console.log("[assistance-browser] " + (result.ok ? "PASS " : "FAIL ") + result.id + (result.error ? "\n" + result.error : ""));
  const passed = payload.results.filter(result => result.ok).length;
  console.log("[assistance-browser] " + passed + "/" + payload.results.length + " passed");
  exitCode = payload.results.length === 37 && passed === payload.results.length ? 0 : 1;
} catch (error) {
  console.error("[assistance-browser] " + (error.stack || String(error)));
} finally {
  // execFile waits for Chromium to exit and kills it on timeout. Its unique
  // profile and generated bundle are always removed, including on failures.
  await rm(dir, { recursive: true, force: true }).catch(error => console.error("[assistance-browser] cleanup: " + error.message));
}
process.exitCode = exitCode;
