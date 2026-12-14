// Run: node tests/editor/panel-viewport.browser-verify.mjs
// A DOM shim cannot reproduce a host stacking context clipping the suggestion list.
import { build } from "esbuild";
import { execFileSync } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

function verify(createNativeMathEditorEnhancer) {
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
        try { (${verify})(createNativeMathEditorEnhancer); document.title = "PASS"; }
        catch (error) { document.title = String(error.stack || error); }`,
      resolveDir: fileURLToPath(new URL("../../", import.meta.url)),
    },
    bundle: true, platform: "browser", format: "iife", write: false,
  });
  await writeFile(join(dir, "app.js"), bundle.outputFiles[0].contents);
  await writeFile(page, '<!doctype html><meta charset="utf-8"><iframe></iframe><script src="app.js"></script>');
  const html = execFileSync(chrome, [
    "--headless=new", "--no-sandbox", "--disable-gpu", "--disable-dev-shm-usage",
    "--user-data-dir=" + join(dir, "profile"), "--dump-dom", pathToFileURL(page).href,
  ], { encoding: "utf8", timeout: 30000, stdio: ["ignore", "pipe", "pipe"] });
  if (!html.includes("<title>PASS</title>")) throw new Error(html);
  console.log("PASS: clipped completion list, keyboard navigation, hidden Enter and cleanup at desktop and phone sizes");
} finally {
  await rm(dir, { recursive: true, force: true });
}
