// Run: node tests/editor/panel-viewport.browser-verify.mjs
// A DOM shim cannot reproduce a host stacking context clipping the suggestion list.
import { build } from "esbuild";
import { execFileSync } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

function verifyScrollbars(css) {
  if (!CSS.supports("scrollbar-color", "red transparent")) return;
  const style = document.createElement("style");
  document.head.append(style);
  const fixture = document.createElement("div");
  fixture.innerHTML = `
    <div id="host"></div>
    <div data-typst-formula-toolbar tabindex="0"><div style="width:400px;height:200px"></div></div>
    <textarea></textarea><pre data-typst-highlight="tokens"></pre>
    <div data-typst-tool-popup><div data-equation-locations></div></div>
    <div class="typst-settings-pages"></div><div data-typst-preview></div>`;
  document.body.append(fixture);
  const bar = fixture.querySelector("[data-typst-formula-toolbar]");
  bar.style.cssText = "width:128px;height:48px;overflow:auto";
  const size = () => [bar.clientWidth, bar.clientHeight].join();
  const color = () => getComputedStyle(bar).scrollbarColor;
  const check = (ok, message) => { if (!ok) throw Error(message); };
  const desktop = css.replace("(hover: hover) and (pointer: fine)", "all");
  style.textContent = desktop.replace("(prefers-reduced-motion: no-preference)", "all");
  check(getComputedStyle(fixture.firstElementChild).scrollbarWidth === "auto", "host scrollbar affected");
  for (const el of fixture.querySelectorAll("textarea, [data-equation-locations], .typst-settings-pages, [data-typst-preview]")) {
    check(getComputedStyle(el).scrollbarWidth === "thin", "scrollbar missed " + el.outerHTML);
  }
  const initial = size(), idle = color();
  bar.focus();
  const fade = bar.getAnimations().find(item => item.transitionProperty === "scrollbar-color");
  check(fade, "missing scrollbar transition");
  check(fade.effect.getTiming().duration === 140 &&
    getComputedStyle(bar).transitionTimingFunction.startsWith("cubic-bezier"), "wrong default scrollbar motion");
  fade.pause();
  fade.currentTime = fade.effect.getTiming().duration / 2;
  const middle = color();
  fade.finish();
  check(middle !== idle && middle !== color() && size() === initial, "abrupt or resizing scrollbar");
  bar.blur();
  for (const animation of bar.getAnimations()) animation.finish();
  check(size() === initial && color() === idle, "scrollbar did not return to idle");
  for (const factor of [0.375, 2, 0]) {
    fixture.style.setProperty("--typst-motion-factor", String(factor));
    check(Math.abs(parseFloat(getComputedStyle(bar).transitionDuration) * 1000 - factor * 140) < .01,
      "wrong scrollbar duration for " + factor);
  }
  bar.focus();
  check(!bar.getAnimations().length && color() !== idle, "zero factor delayed scrollbar change");
  bar.blur();
  fixture.style.setProperty("--typst-motion-factor", "2");
  for (const quiet of [desktop.replace("(prefers-reduced-motion: no-preference)", "not all"),
      css.replace("(hover: hover) and (pointer: fine)", "not all")]) {
    style.textContent = quiet;
    check(size() === initial, "quiet scrollbar layout changed");
    bar.focus();
    check(!bar.getAnimations().length, "unexpected motion on touch or reduced motion");
    bar.blur();
  }
  fixture.remove();
  style.remove();
}

function verifyToolbar(installPanelViewport, installFormulaToolbar, toolbarCss) {
  const style = document.createElement("style");
  style.textContent = ".block__icons{display:flex}.resize__move{flex:1}.b3-tooltips::before{content:'hint'}" + toolbarCss;
  const panel = document.createElement("div");
  panel.style.cssText = "position:fixed;left:90%;width:320px;box-sizing:border-box;border:1px solid";
  const actions = ["refresh", "before", "after", "format", "fold", "wrap", "find", "numbering", "history", "export", "pin"];
  panel.innerHTML = '<div class="block__icons"><span class="resize__move">公式块</span>'
    + actions.map(id => '<button class="b3-tooltips" data-typst-assist-action="' + id + '" style="width:32px"></button>').join("")
    + '<button data-type="close"></button></div>';
  document.head.append(style);
  document.body.append(panel);
  const header = panel.firstElementChild;
  const get = id => panel.querySelector('[data-typst-assist-action="' + id + '"]');
  const refresh = get("refresh"), find = get("find"), format = get("format");
  refresh.setAttribute("aria-label","Refresh");
  find.title = "Ctrl+F";
  const group = document.createElement("span");
  group.className = "typst-assist-controls";
  format.replaceWith(group);
  group.append(format);
  const original = [...header.children];
  const layout = installFormulaToolbar(panel, actions);
  installFormulaToolbar(panel, []).dispose();
  const strip = panel.querySelector("[data-typst-formula-toolbar]");
  const stop = installPanelViewport(panel);
  if (strip.scrollWidth > strip.clientWidth || panel.getBoundingClientRect().right > innerWidth - 7)
    throw Error("opening width failed to fit toolbar or viewport");
  const lines = [...strip.querySelectorAll(".typst-toolbar-divider")];
  const wheel = (fields = {}) => !strip.dispatchEvent(new WheelEvent("wheel", {cancelable:true, deltaY:20, ...fields}));
  if (lines.length !== 4 || lines.some(line => line.parentElement !== strip || line.ariaHidden !== "true"))
    throw Error("wrong divider count or ownership");
  if (wheel() || refresh.title !== "Refresh" || find.title !== "Ctrl+F" || format.parentElement !== group ||
      header.firstElementChild !== original[0] || header.lastElementChild !== original.at(-1))
    throw Error("toolbar changed native controls or intercepted scrolling");
  for (const id of ["before", "fold", "find", "export"]) {
    const button = strip.querySelector('[data-typst-toolbar-item="' + id + '"]');
    const line = lines.find(node => node.style.order === button.style.order);
    button.style.color = "red";
    button.disabled = true;
    if (!line || getComputedStyle(line).borderInlineStartColor !== getComputedStyle(lines[0]).borderInlineStartColor ||
        getComputedStyle(line).opacity !== "0.28" || button.offsetLeft - line.offsetLeft !== 6)
      throw Error("inconsistent divider " + id);
    if (getComputedStyle(line).borderInlineStartWidth !== "1px" || line.offsetWidth !== 1 ||
        line.offsetHeight !== 13 || getComputedStyle(button, "::before").display !== "none")
      throw Error("divider missing or coupled to tooltip " + id);
  }
  stop();
  if (panel.style.width !== "320px") throw Error("opening width leaked");
  const dispose = installPanelViewport(panel);
  panel.style.width = "280px";
  if (strip.scrollWidth <= strip.clientWidth) throw Error("manual resize lost scrolling");
  dispose();
  if (panel.style.width !== "280px") throw Error("manual width overwritten");
  if (wheel({ctrlKey:true}) || wheel({shiftKey:true}) || wheel({deltaX:5}) || !wheel() || strip.scrollLeft !== 20)
    throw Error("wheel routing");
  layout.update(["find","format","refresh"]);
  if (!(find.offsetLeft < format.offsetLeft && format.offsetLeft < refresh.offsetLeft) ||
      strip.querySelectorAll(".typst-toolbar-divider").length !== 2) throw Error("reordering");
  format.hidden = true;
  layout.update(["find","format"]);
  if (!format.hidden || strip.querySelector(".typst-toolbar-divider") || !refresh.hasAttribute("data-typst-toolbar-hidden"))
    throw Error("native or custom visibility");
  layout.update([]);
  if (strip.querySelectorAll("[data-typst-toolbar-hidden]").length !== actions.length) throw Error("empty toolbar");
  layout.dispose(); layout.update(["find"]);
  if (wheel() || original.some((node,i) => node !== header.children[i]) || header.children.length !== original.length ||
      refresh.hasAttribute("title") || find.title !== "Ctrl+F" || find.style.order || header.querySelector("[data-typst-toolbar-hidden]"))
    throw Error("toolbar cleanup");
  const replacement = installFormulaToolbar(panel, actions);
  header.replaceChildren();
  replacement.dispose(); replacement.dispose();
  if (header.children.length) throw Error("restored detached controls");
  header.remove();
  installFormulaToolbar(panel, []).dispose();
  panel.remove();
  style.remove();
}

function verifyAxes(installPanelViewport, toolbarCss) {
  const style = document.createElement("style");
  style.textContent = ".fn__flex-column { display:flex; flex-direction:column; min-height:100%; }"
    + ".protyle-util__scroll { border-radius:0 0 12px 12px; }" + toolbarCss;
  const panel = document.createElement("div");
  panel.style.cssText = "position:fixed;left:14px;top:14px;width:510px;display:flex;flex-direction:column;box-sizing:border-box";
  panel.innerHTML = `
    <div class="fn__flex-column">
      <div class="block__icons"><div data-typst-formula-toolbar></div></div>
      <div class="protyle-util__scroll"><div style="height:90px"></div></div>
      <div class="typst-editor-status">L1, C1</div>
    </div>
    <div class="resize__r"></div><div class="resize__t"></div><div class="resize__rd"></div>`;
  document.head.append(style);
  document.body.append(panel);
  const pane = panel.querySelector(".protyle-util__scroll");
  const status = panel.querySelector(".typst-editor-status");
  const corners = getComputedStyle(pane);
  if (corners.borderBottomLeftRadius !== "0px" || corners.borderBottomRightRadius !== "0px")
    throw Error("rounded inner corners above the status bar");
  status.remove();
  if (corners.borderBottomLeftRadius !== "12px") throw Error("overrode native corners without status bar");
  pane.after(status);
  const drag = (side, styles) => {
    panel.querySelector(".resize__" + side).dispatchEvent(new MouseEvent("mousedown", { bubbles:true }));
    Object.assign(panel.style, styles);
    document.dispatchEvent(new MouseEvent("mouseup", { bubbles:true }));
  };
  const stop = installPanelViewport(panel);
  const height = panel.offsetHeight;
  drag("r", {});
  if (panel.style.height) throw Error("clicking a resize handle froze auto height");
  drag("r", { width:"262px" });
  // On mouseup SiYuan remeasures its hidden line-number mirror with the narrower width.
  pane.firstElementChild.style.height = "440px";
  if (panel.offsetHeight !== height || panel.offsetWidth !== 262) throw Error("horizontal resize also resized height");
  if (pane.scrollHeight <= pane.clientHeight || status.getBoundingClientRect().bottom > panel.getBoundingClientRect().bottom + 1)
    throw Error("resize clipped source or status");
  stop();
  if (panel.style.height || panel.style.width !== "262px") throw Error("resize lock leaked");
  panel.style.width = "";
  panel.style.height = "180px";
  pane.firstElementChild.style.width = "240px";
  const stopVertical = installPanelViewport(panel);
  const width = panel.offsetWidth;
  drag("t", { height:"204px" });
  pane.firstElementChild.style.width = "340px";
  if (panel.offsetWidth !== width || panel.offsetHeight !== 204) throw Error("vertical resize also resized width");
  drag("rd", { width:"395px", height:"240px" });
  stopVertical();
  if (panel.style.width !== "395px" || panel.style.height !== "240px") throw Error("corner resize lost");
  panel.remove();
  style.remove();
}

function verifySelects(selectCss, settingsCss) {
  if (!CSS.supports("appearance", "base-select")) return;
  const style = document.createElement("style");
  style.textContent = `.b3-select { appearance:base-select; align-items:start; border:0;
    padding:4px 26px 4px 8px; height:36px; line-height:16px; }` + selectCss + settingsCss;
  document.head.append(style);
  const fixture = document.createElement("div");
  fixture.innerHTML = `
    <select class="b3-select" id="host"></select>
    <div class="b3-dialog__content typst-settings-host" style="width:320px">
      <div class="typst-settings-browser"><nav><select></select></nav></div>
    </div>
    <select class="typst-settings-leaf"></select>
    <div class="typst-settings-control"><label><select></select></label></div>
    <div data-typst-tool-popup="numbering"><select></select></div>
    <div class="typst-formula-editor"><select></select></div>
    <div class="typst-formula-png-options"><select></select></div>
    <select data-typst-document-scale></select>
    <select class="typst-form-select"></select>`;
  document.body.append(fixture);
  if (getComputedStyle(fixture.querySelector("#host")).alignItems !== "start") throw Error("host select restyled");
  for (const el of fixture.querySelectorAll("select:not(#host)")) {
    el.classList.add("b3-select");
    // The explicit selectedcontent makes the normally internal text box measurable.
    el.innerHTML = "<button><selectedcontent></selectedcontent></button><option>全文数字 (1)</option>";
    const field = el.getBoundingClientRect();
    const text = el.querySelector("selectedcontent").getBoundingClientRect();
    const delta = (text.top + text.bottom - field.top - field.bottom) / 2;
    if (!text.height || Math.abs(delta) > 1) throw Error("select offset " + delta + " in " + el.parentElement.outerHTML);
  }
  fixture.remove();
  style.remove();
}

function verify({ createNativeMathEditorEnhancer, openLabelDialog, panelPopupMotion, toolPopupCss, mountToolPopup,
  installBacklinkCounter, anchorToolDialog, createFormulaEditorDialog, createFormulaEditorModel }) {
  const check = (condition, message) => { if (!condition) throw new Error(message); };
  const frame = document.querySelector("iframe");
  const win = frame.contentWindow;
  const doc = frame.contentDocument;
  for (const [width, height] of [[920, 580], [320, 220]]) {
    frame.width = width;
    frame.height = height;
    doc.body.innerHTML = `
      <div data-type="NodeMathBlock" data-subtype="math"></div>
      <div class="protyle-util" style="position:fixed;left:507px;top:275px;overflow:hidden;
          isolation:isolate;width:615px;height:200px;box-sizing:border-box">
        <div><textarea style="position:relative;z-index:50000"></textarea></div>
      </div>`;
    const panel = doc.querySelector(".protyle-util");
    const editor = createNativeMathEditorEnhancer({ resolveDialect: () => "typst" });
    check(editor.enhance({ toolbar: { subElement: panel }, renderElement: doc.body.firstElementChild }), "panel");
    const box = panel.querySelector("textarea");
    const press = key => box.dispatchEvent(new win.KeyboardEvent("keydown", { key, bubbles: true, cancelable: true }));
    const open = () => {
      box.focus();
      box.value = "al";
      box.dispatchEvent(new win.InputEvent("input", { bubbles: true }));
      const list = panel.querySelector('[role="listbox"]');
      check(list, "missing candidates");
      for (const animation of list.getAnimations()) animation.finish();
      return list;
    };
    const visible = list => {
      const row = list.querySelector('[aria-selected="true"]');
      const { left, top, width, height } = row.firstElementChild.getBoundingClientRect();
      const hit = doc.elementsFromPoint(left + width / 2, top + height / 2)[0];
      check(row.contains(hit), "selected candidate occluded at " + frame.width);
      const panelRect = panel.getBoundingClientRect();
      const popup = list.getBoundingClientRect();
      check(popup.top >= 0 && popup.bottom <= win.innerHeight && popup.left >= 0 && popup.right <= win.innerWidth, "outside viewport");
      check(popup.bottom <= panelRect.top || popup.top >= panelRect.bottom, "overlapping editor");
    };
    const list = open();
    visible(list);
    press("ArrowUp");
    check(list.lastElementChild.ariaSelected === "true", "last row");
    visible(list);
    press("ArrowDown");
    visible(list);
    press("Tab");
    check(box.value === "alpha", "visible Tab");
    const hidden = open();
    hidden.style.visibility = "hidden";
    check(press("Enter") && box.value === "al", "invisible Enter");
    open();
    press("Escape");
    const style = doc.createElement("style");
    style.textContent = ".b3-select { appearance:base-select; border:0; padding:4px 26px 4px 8px; }" + toolPopupCss;
    doc.head.append(style);
    // Emulate primary touch without overriding the UA or width restrictions.
    for (const rule of style.sheet.cssRules) {
      if (rule instanceof win.CSSMediaRule && rule.conditionText.includes("pointer: coarse")) {
        rule.media.mediaText = rule.conditionText.replace("(pointer: coarse)", "all");
      }
    }
    const toggle = doc.createElement("button");
    panel.append(toggle);
    const anchor = { panel, toggle, box };
    const motion = panelPopupMotion("typst-numbering");
    let closes = 0;
    const show = () => openLabelDialog(doc, "eq:b20261204202954-cj75000", async () => {}, () => false,
      () => ++closes, "section", undefined, motion, anchor);
    const query = () => doc.querySelector('[data-typst-tool-popup="numbering"]');
    const matchMedia = win.matchMedia;
    win.matchMedia = () => ({ matches: false });
    show();
    const first = query();
    check(!first.matches(":modal") && first.scrollWidth === first.clientWidth, "nonmodal numbering fits");
    const selectStyle = win.getComputedStyle(first.querySelector("select"));
    if (selectStyle.appearance === "base-select") {
      check(selectStyle.alignItems === "center", "numbering select text aligned to the top");
    }
    if (width > 500) {
      const field = first.querySelector("input");
      check(first.offsetWidth === 328 && first.offsetHeight <= 230, "compact desktop numbering " + first.offsetHeight);
      check(first.querySelector("header").offsetHeight <= 35, "compact title bar");
      check(field.offsetHeight === 28 && field.offsetLeft === first.querySelector("select").offsetLeft,
        "aligned numbering controls");
    }
    if (width === 320) {
      const phone = navigator.userAgent.includes("iPhone");
      check(first.querySelector("input").offsetHeight === (phone ? 44 : 28),
        "wrong control size at narrow width " + navigator.userAgent);
    }
    check(first.getAnimations()[0]?.id === "typst-numbering-open", "numbering entrance");
    check(toggle.ariaExpanded === "true" && doc.activeElement === first.querySelector("input"), "initial focus");
    first.dispatchEvent(new win.KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }));
    check(first.inert && first.getAnimations()[0]?.id === "typst-numbering-close", "numbering exit");
    check(closes === 1 && toggle.ariaExpanded === "false" && doc.activeElement === box, "Escape restores focus");
    const dispose = show();
    check(!first.isConnected && query() !== first, "rapid reopen");
    dispose(true);
    check(!query() && closes === 2, "host disposal");
    win.matchMedia = () => ({ matches: true });
    show();
    check(query().getAnimations().length === 0, "reduced motion");
    query().querySelector("header button").click();
    check(!query() && closes === 3 && !toggle.hasAttribute("aria-controls"), "close button");
    const block = doc.body.firstElementChild;
    block.innerHTML = '<div><button class="protyle-attr--refcount" style="position:fixed;top:12px;right:10px;height:20px">1</button></div>';
    const badge = block.querySelector("button");
    const detach = installBacklinkCounter(win, (target, origin) => {
      check(target === block && origin === badge, "refcount click origin");
      openLabelDialog(doc, "eq:a", async () => {}, () => false, () => {}, "section", undefined, motion, origin,
        undefined, { showFirst: true, targets: async () => [], post: async () => ({ data: [] }) });
      return true;
    });
    badge.click();
    const anchored = query();
    check(anchored.querySelector("[data-equation-backlinks]").getAttribute("aria-pressed") === "true", "backlinks first");
    check(anchored.offsetTop === badge.getBoundingClientRect().bottom + 6 &&
      anchored.offsetLeft === width - 8 - anchored.offsetWidth, "next to badge");
    badge.style.top = (height - 32) + "px";
    doc.dispatchEvent(new win.Event("scroll"));
    check(anchored.offsetTop + anchored.offsetHeight === height - 38, "flip above badge on scroll");
    anchored.querySelector("header button").click();
    detach();
    const native = doc.createElement("dialog");
    native.textContent = "Export";
    doc.body.append(native);
    native.showModal();
    const release = anchorToolDialog(native, badge);
    check(native.matches(":modal") && native.offsetTop + native.offsetHeight === height - 38, "contextual native dialog");
    release();
    native.close();
    native.remove();
    const draft = createFormulaEditorDialog(doc, createFormulaEditorModel({
      source: "x", dialect: "typst", display: "block", id: "draft", reviewOnly: true,
    }), {
      origin: badge, onCancel: () => draft.destroy(false),
      onComposition() {}, onInput() {}, onSave() {}, onCopy() {},
    });
    check(draft.element.matches(":modal") && draft.element.contains(doc.activeElement), "draft dialog and focus");
    check(draft.element.offsetLeft + draft.element.offsetWidth === width - 8, "draft near source");
    draft.element.dispatchEvent(new win.Event("cancel", { cancelable: true }));
    check(!draft.element.isConnected, "draft cancel cleanup");
    if (width === 920) {
      panel.style.height = "460px";
      panel.style.top = "60px";
      win.matchMedia = () => ({ matches: false });
      const root = doc.createElement("div");
      root.innerHTML = '<header><strong>Title</strong><button class="b3-button">×</button></header><div style="height:285px"></div>';
      const header = root.firstElementChild;
      const tool = mountToolPopup(root, header, "numbering", motion, anchor, () => {});
      const finish = el => el.getAnimations().forEach(a => a.finish());
      const layout = el => el.getAnimations().find(a => a.id === "typst-panel-layout");
      check(layout(panel), "editor failed to make room smoothly");
      finish(panel);
      finish(root);
      const y = root.offsetTop, editorTop = panel.offsetTop, editorHeight = panel.offsetHeight;
      check(editorHeight < 460, "large editor did not yield space");
      check(Math.abs(header.firstElementChild.getBoundingClientRect().top -
        header.lastElementChild.getBoundingClientRect().top) < 1, "misaligned title");
      for (const h of [68, 380, 120]) {
        root.lastElementChild.style.height = h + "px";
        tool.refresh();
        check(layout(root), "missing tab resize motion");
        finish(root);
        check(root.offsetTop === y && panel.offsetTop === editorTop && panel.offsetHeight === editorHeight,
          "switching tabs moved the header or editor");
      }
      tool.close();
      check(layout(panel), "editor failed to restore smoothly");
      finish(panel);
      check(panel.offsetHeight === 460, "editor height not restored");
      motion.reset();
      panel.style.height = "200px";
    }
    win.matchMedia = matchMedia;
    for (const kind of ["history", "numbering"]) {
      const root = doc.createElement("div");
      root.style.cssText = "position:fixed;overflow:auto;box-sizing:border-box";
      root.innerHTML = '<header style="height:36px"><button>Close</button></header><div style="height:360px"></div>';
      const header = root.firstElementChild;
      const placement = mountToolPopup(root, header, kind, panelPopupMotion("typst-" + kind), anchor, () => {});
      root.getAnimations()[0].finish();
      const pos = root.getBoundingClientRect();
      check(pos.top >= 0 && pos.bottom <= height && pos.left >= 0 && pos.right <= width, kind + " initial bounds");
      const pointer = (target, type, clientX, clientY) => target.dispatchEvent(new win.PointerEvent(type, {
        clientX, clientY, pointerId: 1, isPrimary: true, bubbles: true, cancelable: true, pointerType: "touch",
      }));
      check(pointer(header.firstElementChild, "pointerdown", pos.left, pos.top), "close button captured");
      check(!pointer(header, "pointerdown", pos.left + 5, pos.top + 5), "drag did not start");
      pointer(win, "pointermove", 12, 45);
      pointer(win, "pointerup", 12, 45);
      placement.refresh();
      const moved = { left: root.offsetLeft, top: root.offsetTop, height: root.offsetHeight };
      check(moved.left === 8 && moved.top === Math.min(40, height - 8 - moved.height), kind + " drag and clamp " + JSON.stringify(moved));
      doc.body.dispatchEvent(new win.PointerEvent("pointerdown", { bubbles:true }));
      check(toggle.ariaExpanded === "false" && root.inert, "outside dismissal");
      root.getAnimations()[0].onfinish();
      check(!root.isConnected, "exit cleanup");
    }
    editor.dispose();
    check(!panel.querySelector("[popover], [data-typst-safe-area]") && panel.style.left === "507px", "cleanup");
  }
}

const chrome = ["/usr/bin/google-chrome", "/usr/bin/chromium", "/usr/bin/google-chrome-stable"].find(existsSync);
if (!chrome) throw new Error("Chrome or Chromium required");
const dir = await mkdtemp(join(tmpdir(), "panel-viewport-"));
try {
  const page = join(dir, "verify.html");
  const bundle = await build({
    stdin: {
      contents: `import {createNativeMathEditorEnhancer} from "./src/editor/native-math-editor.ts";
        import {createFormulaEditorDialog} from "./src/features/formula-editor/dialog.ts";
        import {createFormulaEditorModel} from "./src/features/formula-editor/editor.ts";
        import {openLabelDialog, installBacklinkCounter, backlinkCss} from "./src/features/equation-reference/label.ts";
        import {panelPopupMotion} from "./src/editor/panel-motion.ts";
        import {toolPopupCss, mountToolPopup, anchorToolDialog} from "./src/editor/tool-popup.ts";
        import {selectControlsCss} from "./src/editor/select-controls.ts";
        import {installPanelViewport} from "./src/editor/panel-viewport.ts";
        import {formulaToolbarCss, installFormulaToolbar} from "./src/editor/formula-toolbar.ts";
        import {pluginScrollbarCss} from "./src/editor/scrollbars.ts";
        import {typstSettingsStyles} from "./src/features/settings/settings-layout.ts";
        try {
          (${verifyToolbar})(installPanelViewport, installFormulaToolbar, formulaToolbarCss);
          (${verifyAxes})(installPanelViewport, formulaToolbarCss);
          (${verifyScrollbars})(pluginScrollbarCss);
          (${verifySelects})(selectControlsCss, typstSettingsStyles);
          (${verify})({ createNativeMathEditorEnhancer, openLabelDialog, panelPopupMotion,
            toolPopupCss: toolPopupCss + backlinkCss + selectControlsCss + pluginScrollbarCss,
            mountToolPopup, installBacklinkCounter, anchorToolDialog, createFormulaEditorDialog, createFormulaEditorModel });
          document.title = "PASS";
        }
        catch (error) { document.title = String(error.stack || error); }`,
      resolveDir: fileURLToPath(new URL("../../", import.meta.url)),
    },
    bundle: true, platform: "browser", format: "iife", write: false,
  });
  await writeFile(join(dir, "app.js"), bundle.outputFiles[0].contents);
  await writeFile(page, '<!doctype html><meta charset="utf-8"><iframe></iframe><script src="app.js"></script>');
  for (const ua of ["X11; Linux x86_64", "iPad; CPU OS 18", "iPhone; CPU iPhone OS 18"]) {
    const html = execFileSync(chrome, [
      "--headless=new", "--user-agent=Mozilla/5.0 (" + ua + ")", "--no-sandbox", "--disable-gpu", "--disable-dev-shm-usage",
      "--user-data-dir=" + join(dir, "profile"), "--dump-dom", pathToFileURL(page).href,
    ], { encoding: "utf8", timeout: 30000, stdio: ["ignore", "pipe", "pipe"] });
    if (!html.includes("<title>PASS</title>")) throw new Error(html);
  }
  console.log("PASS: select alignment, scrollbar transitions, completion visibility, history/numbering drag, refcount and dialog placement, cleanup");
} finally {
  await rm(dir, { recursive: true, force: true });
}
