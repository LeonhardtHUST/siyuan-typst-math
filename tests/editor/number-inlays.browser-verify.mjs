// Run with node tests/editor/number-inlays.browser-verify.mjs
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL, fileURLToPath } from "node:url";
import assert from "node:assert/strict";

function verify(install) {
  const box = document.querySelector("textarea"), ink = document.querySelector("pre");
  const assert = (ok, message) => { if (!ok) throw Error(message); };
  const marker = "/* <eq:x> */";
  const source = box.value = "😀 y " + marker + " \\ x /* <eq:y> */\n";
  const start = source.indexOf(marker), end = start + marker.length;
  const token = document.createElement("span");
  token.textContent = source.slice(start + 3, start + 7);
  token.style.color = "navy";
  ink.append(source.slice(0, start + 3), token, source.slice(start + 7), "\u200b");
  const original = ink.textContent;
  const geometry = () => [ink.scrollWidth, ink.scrollHeight].join(",");
  const initial = geometry();
  const controller = new AbortController();
  const editor = install(box, ink, controller.signal);
  const select = (a, b = a) => { box.setSelectionRange(a, b); box.dispatchEvent(new Event("select")); };
  select(0, source.length);
  editor.render(true);
  const hint = () => ink.querySelector("[data-hint]");
  const visible = () => getComputedStyle(hint(), "::before").content !== "none";
  const key = (key, repeat = false) => box.dispatchEvent(new KeyboardEvent("keydown", {key, repeat, cancelable:true}));
  assert(ink.textContent === original && geometry() === initial, "layout and source intact");
  assert(ink.querySelectorAll("[data-hint]").length === 2 && visible(), "one badge per marker even when selected all");
  assert([...ink.querySelectorAll('[data-typst-marker="eq:x"]')].map(s => s.textContent).join("") === marker, "exact token fragments");
  select(start + 1);
  assert(!visible() && getComputedStyle(token.firstElementChild).color === "rgb(0, 0, 128)", "caret restores syntax color");
  select(0, end - 1);
  assert(!visible(), "partial selection");
  select(end);
  assert(visible(), "end boundary");
  assert(!key("Backspace") && !visible() && box.selectionStart === start && box.selectionEnd === end, "backspace selects");
  assert(!key("Backspace", true), "holding backspace does not count as a second press");
  assert(key("Backspace"), "second backspace delegated");
  select(start);
  assert(!key("Delete") && !visible() && key("Delete"), "delete selects then delegates");
  select(end);
  box.dispatchEvent(new CompositionEvent("compositionstart"));
  assert(!visible() && key("Backspace"), "IME");
  box.dispatchEvent(new CompositionEvent("compositionend"));
  const find = document.createElement("div");
  find.dataset.typstFind = "";
  box.parentElement.append(find);
  assert(!visible(), "find reveals labels");
  find.remove();
  assert(visible(), "find closed");
  const mobile = new InputEvent("beforeinput", { inputType:"deleteContentBackward", cancelable:true });
  assert(!box.dispatchEvent(mobile) && box.selectionStart === start && box.selectionEnd === end, "touch keyboard");
  editor.render(false);
  assert(!hint() && ink.textContent === original && key("Backspace"), "disabled");
  editor.render(true);
  editor.render(true);
  assert(ink.querySelectorAll("[data-hint]").length === 2, "no nested badges");
  select(end);
  controller.abort();
  assert(!hint() && ink.textContent === original && key("Backspace"), "cleanup");
}

const dir = mkdtempSync(join(tmpdir(), "number-inlays-"));
try {
  const root = fileURLToPath(new URL("../../", import.meta.url));
  const module = JSON.stringify(join(root, "src/editor/number-inlays.ts"));
  const entry = join(dir, "entry.js");
  writeFileSync(entry, `import {installNumberInlays} from ${module};
    try { (${verify})(installNumberInlays); document.body.textContent="PASS"; }
    catch (e) { document.body.textContent="FAIL "+e.stack; }`);
  execFileSync(join(root, "node_modules/.bin/esbuild"), [entry, "--bundle", "--outfile=" + join(dir, "bundle.js")]);
  const page = join(dir, "verify.html");
  writeFileSync(page, '<!doctype html><meta charset=utf-8><body class=protyle-util><textarea></textarea><pre style="white-space:pre-wrap;width:175px;font:16px/24px monospace"></pre><script src="bundle.js"></script></body>');
  const html = execFileSync(process.env.CHROME ?? "/usr/bin/google-chrome", [
    "--headless=new", "--no-sandbox", "--disable-gpu", "--disable-background-networking", "--disable-dev-shm-usage",
    "--user-data-dir=" + join(dir, "profile"), "--dump-dom", pathToFileURL(page).href,
  ], { encoding:"utf8", timeout:30000, stdio:["ignore", "pipe", "pipe"] });
  assert.match(html, />PASS<\/body>/);
  console.log("Number inlays passed in Chromium.");
} finally {
  rmSync(dir, { recursive:true, force:true });
}
