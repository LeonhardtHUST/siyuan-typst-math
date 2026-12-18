// Run with node tests/renderer/equation-preview.browser-verify.mjs [--screenshots].
// Chrome renders a standalone fixture with real event dispatch, focus, shadow DOM and motion.
import { execFile } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { promisify } from "node:util";
import { build } from "esbuild";

async function verify(install, links, refresh, outline, visitBacklink) {
  const assert = (ok, message) => { if (!ok) throw Error(message); };
  const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
  const find = selector => document.querySelector(selector);
  const card = () => find('.typst-equation-card[role="dialog"]');
  const action = name => card().querySelector('button[data-action="' + name + '"]');
  const mouse = (target, type, relatedTarget = document.body) => target.dispatchEvent(
    new MouseEvent(type, { bubbles: true, relatedTarget, clientX: target.getBoundingClientRect().left + 1 }),
  );
  const over = target => mouse(target, "mouseover");
  const out = target => mouse(target, "mouseout");
  const style = document.createElement("style");
  // SiYuan transitions native block references, including their font size.
  style.textContent = '.protyle-wysiwyg span[data-type~="block-ref"]:not(.av__celltext) { transition: all 150ms ease; }' + links;
  document.head.append(style);
  const [first, second, ordinary] = document.querySelectorAll("[data-id]");
  assert(getComputedStyle(second).fontSize === "0px" && second.textContent === "Typst" &&
    getComputedStyle(second, "::after").content.includes("式 (2)"), "legacy reference label not replaced in presentation");
  assert(getComputedStyle(first, "::after").fontFamily.includes("Typst Equation Numbers"), "unexpected numbering typeface");
  // A rebuilt span can be laid out before the observer reapplies its number.
  const rebuilt = second.cloneNode(true);
  rebuilt.removeAttribute("data-typst-inline-equation-number");
  rebuilt.removeAttribute("data-typst-reference-text");
  second.after(rebuilt);
  assert(parseFloat(getComputedStyle(rebuilt).fontSize) > 0, "native text must start visible");
  rebuilt.dataset.typstInlineEquationNumber = "(2)";
  rebuilt.dataset.typstReferenceText = "式 (2)";
  assert(getComputedStyle(rebuilt).fontSize === "0px" &&
    rebuilt.getBoundingClientRect().width === second.getBoundingClientRect().width,
    "native text took up space alongside the equation number");
  rebuilt.remove();
  const opened = [], pending = [];
  let defer = false, wide = false;
  const formula = () => {
    const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    svg.setAttribute("width", wide ? "1280" : "178");
    svg.setAttribute("height", "48");
    svg.setAttribute("viewBox", "0 0 178 48");
    svg.innerHTML = '<g font-family="serif" font-size="18" fill="currentColor" text-anchor="middle">' +
      '<text x="47" y="17">sin(2πTu)</text><path stroke="currentColor" d="M4 24H90"/>' +
      '<text x="47" y="43">πu</text><text x="132" y="30">⟶ δ(u)</text></g>';
    return svg;
  };
  const options = {
    read: async (anchor, id, signal) => {
      assert(anchor.dataset.id === id, "read received the wrong block");
      if (!defer) return formula();
      return new Promise(resolve => pending.push({ signal, resolve }));
    },
    open: id => { opened.push(id); return true; },
  };
  let stop = install(document, options);
  const motion = (element, ms) => element.getAnimations().some(a => a.effect.getTiming().duration === ms);
  const escape = () => document.dispatchEvent(new KeyboardEvent("keydown", { bubbles: true, key: "Escape", cancelable: true }));
  const enter = async anchor => {
    over(anchor);
    await wait(100);
    assert(card(), "hover did not open promptly");
    return card();
  };
  over(ordinary);
  await wait(120);
  assert(!card(), "took over an ordinary block reference");
  out(ordinary);

  const initial = await enter(first);
  assert(motion(initial, 180), "missing panel entrance");
  const math = element => element.querySelector(".typst-equation-card__math");
  assert(math(initial).shadowRoot.querySelector("svg")?.getBoundingClientRect().width === 178, "empty formula");
  assert(initial.offsetHeight < 155 && initial.offsetWidth < 500, "excessive whitespace around short formula");
  mouse(first, "mouseout", initial);
  mouse(initial, "mouseover", first);
  await wait(150);
  assert(card() === initial, "crossing from link to card dismissed preview");
  out(initial);
  await wait(110);
  assert(!card() && initial.inert && motion(initial, 140), "slow or interactive exit");
  const next = await enter(second);
  await wait(250);
  assert(card() === next && !initial.isConnected, "stale animation disturbed new preview");
  action("open").click();
  assert(opened.length === 1 && opened[0] === second.dataset.id, "jump used stale block ID");
  await wait(250);

  const pinned = await enter(first);
  action("pin").click();
  out(first);
  await wait(260);
  assert(card() === pinned && action("pin").getAttribute("aria-pressed") === "true", "pin did not retain preview");
  action("close").click();
  assert(!card(), "close failed");
  first.focus();
  await wait(100);
  assert(card(), "keyboard focus did not open preview");
  first.blur();
  assert(!card(), "keyboard blur did not dismiss preview");
  wide = true;
  const large = await enter(first);
  const scroller = math(large);
  scroller.scrollLeft = 100;
  assert(scroller.scrollLeft === 100 && large.getBoundingClientRect().right <= innerWidth &&
    document.documentElement.scrollWidth <= innerWidth, "long formula not locally scrollable");
  wide = false;
  escape();
  assert(!card(), "Escape did not dismiss preview");

  defer = true;
  over(first);
  await wait(120);
  assert(pending.length === 1, "missing delayed read");
  out(first);
  await wait(120);
  assert(pending[0].signal.aborted, "read not cancelled on mouseout");
  pending[0].resolve(formula());
  await wait(250);
  assert(!find(".typst-equation-card"), "late formula reopened a dismissed card");
  const loading = await enter(first);
  const replacement = await enter(second);
  assert(!loading.isConnected && pending[1].signal.aborted, "moving between references retained stale state");
  pending[2].resolve(formula());
  pending[1].resolve(null);
  await wait(0);
  assert(card() === replacement && math(replacement).shadowRoot.querySelector("svg") &&
    replacement.getAttribute("aria-label").endsWith("(2)"), "late failure replaced the new preview");
  stop();

  const nativeMatch = window.matchMedia.bind(window);
  window.matchMedia = query => query.includes("prefers-reduced-motion") ? {matches:true} : nativeMatch(query);
  defer = false;
  stop = install(document, options);
  const still = await enter(first);
  assert(!still.getAnimations().length, "reduced motion animated on entry");
  action("close").click();
  assert(!still.isConnected, "reduced motion left an exit");
  window.matchMedia = nativeMatch;
  const last = await enter(first);
  stop();
  assert(!last.isConnected, "unload left a card");
  over(second);
  await wait(120);
  assert(!find(".typst-equation-card"), "unload leaked event handlers");

  // A row-specific static reference keeps SiYuan's native behavior if the
  // destination has yet to mount, then follows its marker once rendered.
  const group = document.createElement("div");
  group.className = "protyle-wysiwyg";
  const ref = '<span tabindex="0" data-type="block-ref" data-subtype="s" data-id="20261214100003-abcdefg">eq:b</span>';
  group.innerHTML = '<div data-type="NodeParagraph" data-node-id="20261214100004-abcdefg">' + ref + ' 和 ' + ref + '<span>。</span></div>' +
    '<div tabindex="-1" data-type="NodeMathBlock" data-node-id="20261214100003-abcdefg"><div data-typst-preview="block"></div></div>';
  document.body.append(group);
  const source = group.firstElementChild;
  const row = source.children[1];
  const block = group.lastElementChild;
  block.setAttribute("data-content", "a /* <eq:a> */ \\ b /* <eq:b> */");
  const shadow = block.firstElementChild.attachShadow({ mode: "open" });
  shadow.innerHTML = '<span data-typst-row-label="eq:a">(1)</span><span data-typst-row-label="eq:b">(2)</span>';
  let visits = 0;
  shadow.lastElementChild.scrollIntoView = () => visits++;
  stop = install(document, options);
  refresh(group, outline(group, () => true), () => true);
  const click = ctrlKey => row.dispatchEvent(new MouseEvent("click", { bubbles:true, cancelable:true, ctrlKey }));
  const back = () => find(".typst-reference-return");
  const button = () => back().querySelector("button");
  let clock = performance.now();
  Object.defineProperty(performance, "now", { configurable:true, value:() => clock });
  const advance = ms => {
    clock += ms;
    document.dispatchEvent(new Event("scroll"));
  };
  assert(row.getAttribute("data-typst-reference-text") === "式 (2)", "wrong row reference");
  assert(click(true) && visits === 0, "intercepted modified click");
  await wait(20);
  assert(!back(), "modified click created a return control");
  assert(!click(false) && visits === 1, "did not scroll to the correct row");
  await wait(20);
  assert(button().textContent === "返回引用" && !back().hidden && !group.contains(back()), "missing return control outside editable content");
  assert(button().querySelector('svg[aria-hidden="true"] > use[href="#iconBack"]'), "missing SiYuan back icon");
  const rect = back().getBoundingClientRect(), target = block.getBoundingClientRect();
  assert(Math.abs(rect.bottom - target.top) < 1 && Math.abs(rect.right - target.right + 12) < 1, "incorrect return placement");
  document.body.dispatchEvent(new PointerEvent("pointerdown", {bubbles:true}));
  assert(back().hidden, "unrelated pointer kept return visible");
  block.focus();
  advance(9000);
  assert(!back().hidden && back().style.opacity === "1", "focus failed to reveal control at full life");
  advance(1500);
  assert(back().style.opacity === "0.5", "last quarter did not fade linearly");
  back().dispatchEvent(new PointerEvent("pointerenter"));
  assert(back().style.opacity === "1", "hover failed to renew fading control");
  back().dispatchEvent(new PointerEvent("pointerleave"));
  advance(1500);
  assert(back().style.opacity === "1", "original deadline survived renewal");
  button().click();
  assert(document.activeElement === row && opened.length === 1, "return missed the second occurrence or unnecessarily reopened the block");
  row.blur();
  block.remove();
  assert(click(false), "prevented the host from opening an unloaded block");
  await wait(20);
  assert(!back(), "return appeared before the target mounted");
  group.append(block);
  await wait(160);
  assert(visits === 2 && back(), "did not follow the newly loaded row");
  source.remove();
  button().click();
  assert(opened.length === 2 && opened[1] === source.dataset.nodeId, "paged-out source was not requested from the host");
  const restored = source.cloneNode(true);
  group.prepend(restored);
  await wait(30);
  assert(document.activeElement === restored.children[1], "return did not find the same occurrence after remount");
  restored.replaceWith(source);
  click(false);
  await wait(20);
  const expiring = back();
  advance(12000);
  assert(expiring && !expiring.isConnected, "expired return survived its deadline");
  expiring.dispatchEvent(new PointerEvent("pointerenter"));
  assert(!back(), "expired return revived");
  assert(visitBacklink(block, source.dataset.nodeId) && opened.at(-1) === source.dataset.nodeId, "backlink did not open reference");
  await wait(20);
  assert(button().textContent === "返回公式" && !back().hidden, "missing reverse return");
  button().click();
  assert(document.activeElement === block && opened.at(-1) === source.dataset.nodeId, "reverse return missed mounted formula");
  block.blur();
  assert(visitBacklink(block, source.dataset.nodeId), "second backlink failed");
  await wait(20);
  advance(12000);
  assert(!back(), "reverse return did not expire");
  // Opening a different document can replace the original editor entirely.
  const other = group.cloneNode(false);
  other.append(source);
  assert(visitBacklink(block, source.dataset.nodeId), "cross-document backlink failed");
  group.replaceWith(other);
  await wait(20);
  assert(button().textContent === "返回公式" && !back().hidden, "missing cross-document return");
  button().click();
  assert(opened.at(-1) === block.dataset.nodeId, "did not reopen formula by ID");
  other.replaceWith(group);
  group.prepend(source);
  await wait(20);
  assert(document.activeElement === block, "did not reveal remounted formula");
  block.blur();
  click(false);
  await wait(20);
  assert(back(), "subsequent jump lost return control");
  stop();
  assert(!back(), "unload did not destroy return control");
  stop = install(document, options);
  const before = visits;
  block.remove();
  click(false);
  stop();
  group.append(block);
  await wait(160);
  assert(visits === before && !back(), "disposal left stale navigation");
  delete performance.now;
  group.remove();

  // Leave the final card in view for the optional screenshots.
  window.matchMedia = query => query.includes("prefers-reduced-motion") ? {matches:true} : nativeMatch(query);
  install(document, options);
  const bounds = (await enter(first)).getBoundingClientRect();
  assert(bounds.left >= 0 && bounds.right <= innerWidth && bounds.bottom <= innerHeight, "card outside viewport");
}

const root = fileURLToPath(new URL("../../", import.meta.url));
const chrome = ["/usr/bin/google-chrome", "/usr/bin/google-chrome-stable", "/usr/bin/chromium", "/usr/bin/chromium-browser"].find(existsSync);
if (!chrome) throw Error("Chrome or Chromium required");
const bundle = await build({
  stdin: { resolveDir: root, contents: `
    import { installEquationPreview } from "./src/features/equation-reference/preview.ts";
    import { equationLinksCss, refreshEquationLinks, visitBacklink } from "./src/features/equation-reference/links.ts";
    import { readLoadedEquationOutline } from "./src/features/equation-reference/outline.ts";
    import { setLocaleForTesting } from "./src/i18n/index.ts";
    setLocaleForTesting("zh_CN");
    (${verify})(installEquationPreview, equationLinksCss, refreshEquationLinks, readLoadedEquationOutline, visitBacklink)
      .then(() => document.body.dataset.result = "passed")
      .catch(error => document.body.dataset.result = encodeURIComponent(error.stack || String(error)));
  ` },
  write: false, bundle: true, platform: "browser", format: "iife",
});
const dir = await mkdtemp(join(tmpdir(), "equation-preview-"));
try {
  const page = join(dir, "verify.html");
  await writeFile(join(dir, "bundle.js"), bundle.outputFiles[0].contents);
  await writeFile(page, `<!doctype html><html lang="zh-CN"><meta charset="utf-8"><style>
    :root { --b3-theme-background:#fff; --b3-theme-surface:#f5f5f5; --b3-theme-on-background:#262626;
      --b3-theme-on-surface:#60666c; --b3-theme-surface-lighter:#ddd; --b3-theme-primary:#3974c2; }
    :root:has(#dark:target) { --b3-theme-background:#1e1e1e; --b3-theme-surface:#292929; --b3-theme-on-background:#ddd;
      --b3-theme-on-surface:#aaa; --b3-theme-surface-lighter:#424242; --b3-theme-primary:#94baff; color-scheme:dark; }
    body { margin: 28px; font:16px/1.7 sans-serif; color:var(--b3-theme-on-background); background:var(--b3-theme-background) }
    [data-type="block-ref"] { border-bottom:1px dashed #9080c9 }
    [data-id]:last-of-type { position:absolute; left:-200px }
    </style><body id="dark"><main class="protyle-wysiwyg">由
    <span tabindex="0" data-type="block-ref" data-subtype="s" data-id="20261214100000-abcdefg" data-typst-inline-equation-number="(1)" data-typst-reference-text="式 (1)">公式</span>
    与 <span tabindex="0" data-type="block-ref" data-subtype="s" data-id="20261214100001-abcdefg" data-typst-inline-equation-number="(2)" data-typst-reference-text="式 (2)">Typst</span>
    可得极限。
    <span data-type="block-ref" data-subtype="s" data-id="20261214100002-abcdefg">其他</span>
    </main><script src="./bundle.js"></script>`);
  const shots = process.argv.includes("--screenshots");
  if (shots) await mkdir(join(root, "tmp"), { recursive: true });
  for (const theme of ["light", "dark"]) {
    const { stdout } = await promisify(execFile)(chrome, [
      "--headless=new", "--disable-gpu", "--no-sandbox", "--user-data-dir=" + join(dir, theme),
      "--window-size=" + (theme === "dark" ? "630,320" : "360,320"),
      "--virtual-time-budget=5500", "--dump-dom",
      ...(shots ? ["--screenshot=" + join(root, "tmp", "equation-preview-" + theme + ".png")] : []),
      pathToFileURL(page).href + "#" + theme,
    ], { timeout: 30000 });
    const result = /data-result="([^"]+)"/.exec(stdout)?.[1];
    if (result !== "passed") throw Error(decodeURIComponent(result ?? "Browser returned no result"));
    console.log("Equation preview passed in " + theme + " theme");
  }
} finally {
  await rm(dir, { recursive: true, force: true });
}
