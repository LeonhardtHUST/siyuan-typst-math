// Run: node tests/editor/panel-viewport.browser-verify.mjs
// A DOM shim cannot reproduce a host stacking context clipping the suggestion list.
import { build } from "esbuild";
import { execFileSync } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

function verify(createNativeMathEditorEnhancer, openLabelDialog, panelPopupMotion, toolPopupCss, mountToolPopup) {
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
    style.textContent = toolPopupCss;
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
        import {openLabelDialog} from "./src/features/equation-reference/label.ts";
        import {panelPopupMotion} from "./src/editor/panel-motion.ts";
        import {toolPopupCss, mountToolPopup} from "./src/editor/tool-popup.ts";
        try { (${verify})(createNativeMathEditorEnhancer, openLabelDialog, panelPopupMotion, toolPopupCss, mountToolPopup); document.title = "PASS"; }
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
  console.log("PASS: completion visibility, history/numbering drag and cleanup at desktop and phone sizes");
} finally {
  await rm(dir, { recursive: true, force: true });
}
