// Run with node tests/renderer/responsive-layout.browser-verify.mjs.
// Exercise the shipped styles and shadow-root geometry in Chrome without a SiYuan installation.
import { execFile } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { promisify } from "node:util";
import { typstMathBlockLayoutStyles } from "../../src/renderer/math-block-style.ts";

const chrome = ["/usr/bin/google-chrome", "/usr/bin/google-chrome-stable", "/usr/bin/chromium", "/usr/bin/chromium-browser"].find(existsSync);
if (!chrome) throw new Error("Chrome or Chromium required");
const entry = await readFile(new URL("../../src/index.ts", import.meta.url), "utf8");
const css = entry.split('style_element.id = "siyuan-typst-math-style";')[1].split("`")[1].replace(/\$\{\w+\}/g, "") + typstMathBlockLayoutStyles;

function verify(css) {
  const frame = document.querySelector("iframe");
  const doc = frame.contentDocument;
  const assert = (ok, message) => { if (!ok) throw Error(message); };
  const rect = el => el.getBoundingClientRect();
  const style = doc.createElement("style");
  style.textContent = `
    body { margin: 0; font: 16px/24px Arial; }
    .katex-display { max-width: 100%; padding: 4px 0; overflow: auto hidden; }
    .protyle-cursor { position: absolute; }
    span[data-type="inline-math"]::after { content: "\u200e"; }
    :root { --typst-inline-margin-left: 8px; --typst-inline-margin-right: 12px; }
  ` + css;
  doc.head.append(style);
  doc.body.innerHTML = `
    <main class="protyle-wysiwyg">
      <div class="render-node" data-type="NodeMathBlock" data-render-typst="test" data-typst-layout="measured">
        <div class="katex-display" data-typst-equation-number="(1.1)">
          <div data-typst-preview="block"></div><span class="protyle-cursor">&#8203;</span>
        </div>
      </div>
      <div><span data-type="inline-math" data-typst-inline-margin-left="1" data-typst-inline-margin-right="1">&#8203;<span data-typst-preview="inline"></span>&#8203;</span><i style="display:inline-block;width:1px;height:1px"></i></div>
    </main>
    <dialog class="typst-conversion-preview typst-formula-png-options" data-typst-conversion-modal="1">
      <select><option>LaTeX → Typst</option></select>
      <section><div class="typst-conversion-diff__columns">
        <pre class="typst-conversion-diff__source"></pre><pre class="typst-conversion-diff__target"></pre>
      </div></section>
      <div><button>Copy</button><button>Close</button></div><p>Preview</p>
    </dialog>`;
  const find = selector => doc.querySelector(selector);
  const block = find('[data-typst-preview="block"]');
  const inline = find('[data-typst-preview="inline"]');
  const holder = block.parentElement;
  for (const preview of [block, inline]) {
    const svg = doc.createElementNS("http://www.w3.org/2000/svg", "svg");
    svg.setAttribute("width", "1300");
    svg.setAttribute("height", "25");
    svg.style.cssText = preview === block ? "display:block;margin:0 auto" : "vertical-align:-10px";
    preview.attachShadow({ mode: "open" }).append(svg);
  }
  for (const pre of doc.querySelectorAll("pre")) pre.textContent = "abcdefgh".repeat(500);
  const dialog = find("dialog");
  dialog.showModal();
  for (const width of [320, 390, 768, 1024, 320]) {
    frame.width = width;
    frame.height = 390;
    frame.getBoundingClientRect();
    assert(doc.documentElement.scrollWidth === width, "page overflow at " + width);
    for (const preview of [block, inline]) {
      preview.scrollLeft = 100;
      assert(preview.scrollLeft === 100 && preview.scrollWidth >= 1300, "local scroll " + preview.tagName + " at " + width);
      preview.scrollLeft = 0;
    }
    assert(holder.scrollWidth === holder.clientWidth, "number moves with formula at " + width);
    assert((block.clientWidth === holder.clientWidth) === (width < 480), "number placement at " + width);
    assert((rect(holder).bottom - rect(block).bottom > 24) === (width < 480), "number row at " + width);
    assert(rect(block).left === 0, "unused left gutter beside overflow at " + width);
    const formula = block.shadowRoot.firstChild;
    formula.setAttribute("width", "150");
    assert(Math.abs(rect(formula).left + rect(formula).right - width) < 1, "short formula off center at " + width);
    formula.setAttribute("width", "1300");
    assert((rect(find(".typst-conversion-diff__source")).top === rect(find(".typst-conversion-diff__target")).top) === (width >= 768), "diff layout at " + width);
    assert(dialog.scrollWidth === dialog.clientWidth && rect(find("button")).bottom <= 390, "dialog overflow at " + width);
    assert(find("section").scrollHeight > find("section").clientHeight, "long diff not scrollable");
  }
  frame.width = 1024;
  frame.getBoundingClientRect();
  find("main").style.width = "230px";
  holder.dataset.typstEquationNumber = "(T-" + "1234567890".repeat(6) + ")";
  assert(block.clientWidth === 230 && holder.scrollWidth === 230, "narrow split with long number");
  holder.removeAttribute("data-typst-equation-number");
  assert(block.clientWidth === 230 && block.scrollWidth >= 1300, "unnumbered block");
  inline.shadowRoot.firstChild.setAttribute("width", "40");
  assert(rect(inline.shadowRoot.firstChild).bottom - rect(find("i")).bottom === 10, "short inline baseline changed");
}

const dir = await mkdtemp(join(tmpdir(), "typst-responsive-"));
try {
  const page = join(dir, "verify.html");
  await writeFile(page, `<!doctype html><iframe></iframe><script>
    try { (${verify})(${JSON.stringify(css)}); document.body.dataset.result = "passed"; }
    catch (error) { document.body.dataset.result = error.message; }
  </script>`);
  const { stdout } = await promisify(execFile)(chrome, [
    "--headless=new", "--disable-gpu", "--no-sandbox", "--user-data-dir=" + join(dir, "profile"),
    "--dump-dom", pathToFileURL(page).href,
  ], { timeout: 30000 });
  const result = /<body data-result="([^"]+)"/.exec(stdout)?.[1];
  if (result !== "passed") throw Error(result ?? "Browser returned no result");
  console.log("Responsive formula and conversion layouts passed");
} finally {
  await rm(dir, { recursive: true, force: true });
}
