// Run with node tests/renderer/presentation.browser-verify.mjs.
import { build } from "esbuild";
import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

function verify({ preview, empty, diagnostic, classifyCompileOutcome, svg, block, styles }) {
  const check = (ok, message) => { if (!ok) throw Error(message); };
  const style = document.createElement("style");
  style.textContent = ".render-node { min-height:62px !important } .katex-display { margin:8px }" + styles;
  document.head.append(style);
  const host = document.body.appendChild(document.createElement("main"));
  const source = '<svg xmlns="http://www.w3.org/2000/svg" class="typst-doc" viewBox="0 0 29 11" data-width="29" data-height="11" width="29" height="11"><defs class="glyph"><path id="gA" class="outline_glyph" d="M0 0L29 12"/></defs><g class="typst-group"><use href="#gA" x="0" y="-1"/></g></svg>';
  const outcome = (...messages) => classifyCompileOutcome({
    result: Uint8Array.of(1),
    diagnostics: messages.map(message => ({ severity: "error", message, package: "pkg", path: "main.typ", range: "1:1-1:2" })),
  });
  const warning = classifyCompileOutcome({
    result: Uint8Array.of(1), diagnostics: [{ severity: "warning", message: "literal <img> warning" }],
  }).diagnostics[0];

  // Real getBBox() uses single-precision SVG coordinates. Include measured
  // Typst glyph extents, nonzero origins, preserved padding and anisotropic scale.
  function measureInk(node, target) {
    const close = (a, b) => Math.abs(a - b) < 0.0001;
    for (const [box, ink, expected, scaleX = 1, scaleY = 1] of [
      [[0,0,138,13], [0,-0.7290410995,137.9730072,13.7290410995], [0,-0.7290410995,138,13.7290410995]],
      [[0,0,329,13], [0,-0.7550401688,328.4040527,13.7030410767], [0,-0.7550401688,329,13.7550401688]],
      [[0,0,175,22], [0,3.7559595,174.6019745,14.71704], [0,0,175,22]],
      [[0,0,138,13], [0,-20,138,33], [0,-20,138,33]],
      [[0,0,100,10], [10,0,60,25], [0,0,100,25]],
      [[100,50,40,20], [80,55,100,10], [80,50,100,20]],
      [[10,20,100,50], [2,5,120,80], [2,5,120,80]],
      [[-12.5,7.25,30,12], [-10,8,10,5], [-12.5,7.25,30,12]],
      [[-5,-7,20,9], [-8,-10,40,30], [-8,-10,40,30]],
      [[0,0,100,10], [-5,-2,120,20], [-5,-2,120,20], 2, 3],
    ]) {
      const [x,y,w,h] = ink;
      const xml = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${box.join(", ")}"
        data-width="${box[2] * scaleX}" data-height="${box[3] * scaleY}">
        <rect x="${x}" y="${y}" width="${w}" height="${h}"/></svg>`;
      const output = svg.mountSanitizedSvg(target, xml);
      const result = block.presentBlockMath(node, target, { raw: false });
      check(result.state === "measured" && result.layoutChanged === (box.join() !== expected.join()), "layout " + box);
      const bounds = output.viewBox.baseVal;
      check(["x","y","width","height"].every((key, i) => close(bounds[key], expected[i])), "ink " + ink);
      for (const [axis, size] of [["width", expected[2] * scaleX], ["height", expected[3] * scaleY]]) {
        const em = output.getAttribute(axis);
        check(close(+output.getAttribute("data-" + axis), size) && em.endsWith("em") &&
          close(parseFloat(em), size / 11), axis + " scale " + box);
      }
    }
  }

  function verifyBlockLifecycle() {
    const node = document.body.appendChild(document.createElement("div"));
    const holder = node.appendChild(document.createElement("div"));
    holder.className = "native";
    const root = holder.attachShadow({mode:"open"});
    const warnings = [];
    const present = (raw = false) => block.presentBlockMath(node, root, {raw, onWarning: w => warnings.push(w)});
    const state = () => node.getAttribute(block.blockPresentationStateAttribute);
    const skip = key => block.shouldSkipBlockPresentation({
      renderedKey: node.getAttribute(block.blockPresentationRenderKeyAttribute),
      layoutState: state(), hasShadowRoot: true,
      inFlight: node.hasAttribute(block.blockPresentationRenderingAttribute),
    }, key);
    const load = () => {
      root.innerHTML = '<svg viewBox="0 0 138 13" data-width="138" data-height="13"><rect y="-1" width="137" height="14"/></svg>';
      return root.firstElementChild;
    };
    block.beginBlockPresentation(node, "first");
    check(!skip("first") && present().state === "absent" && state() === null, "empty preview cannot settle");
    for (const tag of ["style", "STYLE", "defs", "path", "g"]) {
      const image = load();
      const child = document.createElementNS(image.namespaceURI, tag);
      child.textContent = "path { fill: var(--glyph_fill); stroke: var(--glyph_stroke); }";
      image.prepend(child);
      const before = child.outerHTML;
      check(present().state === "measured" && image.getAttribute("viewBox") === "0 -1 138 14", tag + " geometry");
      if (tag.toLowerCase() === "style") {
        check(child.dataset.typstTheme === "applied" &&
          child.textContent.startsWith("path { fill: var(--typst-math-fill); stroke: var(--typst-math-stroke); }") &&
          child.textContent.includes("svg .typst-text") && child.textContent.includes("svg .typst-shape"), tag + " theme");
        const cached = root.innerHTML;
        root.innerHTML = cached;
        const parsed = root.innerHTML;
        check(present().layoutStatus === "unchanged" && root.innerHTML === parsed, tag + " replay changed theme");
      } else check(child.outerHTML === before, "changed " + tag);
    }
    check(skip("first") && !skip("next"), "source key mismatch");
    block.beginBlockPresentation(node, "next");
    check(state() === "measured" && node.getAttribute(block.blockPresentationRenderingAttribute) === "1" &&
      !skip("next") && holder.matches(".native.katex-display"), "in-flight layout lost or skipped");
    const raw = load();
    raw.getBBox = () => { throw Error("raw must not measure"); };
    check(present(true).state === "skipped" && skip("next") && raw.getAttribute("viewBox") === "0 0 138 13" &&
      raw.getAttribute("width") === 138/11 + "em" && raw.getAttribute("height") === 13/11 + "em" &&
      raw.getAttribute("style") === "margin: 0 auto;display:block;", "raw sizing");
    root.innerHTML = "<div>" + source + "</div>";
    const card = root.innerHTML;
    check(present().state === "absent" && state() === null && root.innerHTML === card &&
      holder.matches(".native.katex-display") && !warnings.length, "diagnostic card changed");
    block.clearBlockPresentation(node);
    check(holder.className === "native", "plugin class leaked");
    holder.classList.add("katex-display");
    const safe = svg.mountSanitizedSvg(root, source);
    const scoped = safe.querySelector("style").textContent;
    check(present().state === "measured" && safe.querySelector("style").textContent === scoped, "lost sanitizer scope");
    for (const previous of [safe, null, load(), document.createElement("div")]) {
      const broken = load();
      broken.removeAttribute("viewBox");
      const result = present();
      check(result.state === "invalid" && state() === "invalid" && !broken.hasAttribute("viewBox") &&
        broken.getAttribute("width") === 138/11 + "em" && broken.getAttribute("height") === 13/11 + "em", "invalid size");
      let failure;
      try { block.guardBlockPresentationPreview(root, previous, result); } catch (error) { failure = error; }
      check(failure instanceof svg.SvgPresentationError && failure.reason === "invalid-geometry" &&
        failure.detail === result.reason && root.firstElementChild === (previous === safe ? safe : null), "unsafe rollback");
    }
    check(warnings.length === 1 && warnings[0].state === "invalid" && typeof warnings[0].reason === "string" &&
      Object.keys(warnings[0]).sort().join() === "reason,state", "layout warning not deduplicated");
    const retry = load();
    check(present().state === "measured" && skip("next"), "layout retry");
    retry.setAttribute("viewBox", "invalid");
    check(present().state === "invalid" && warnings.length === 2, "warning did not reset");
    for (const layout of ["measured", "unmeasured", "skipped", "absent"]) {
      block.guardBlockPresentationPreview(root, safe, {state:layout, layoutStatus:layout === "absent" ? null : layout});
      check(root.firstElementChild === retry, "unwanted rollback " + layout);
    }
    block.clearBlockPresentation(node);
    block.clearBlockPresentation(node);
    check(holder.matches(".native.katex-display"), "host class removed");
    node.remove();
  }
  verifyBlockLifecycle();

  function edit(display) {
    const inline = display === "inline";
    const assert = (ok, message) => check(ok, display + " " + message);
    host.className = "protyle-wysiwyg";
    host.innerHTML = inline ? '<span data-type="inline-math">original</span>'
      : '<div class="render-node" data-type="NodeMathBlock" data-render-typst="key"><div class="native">original<span class="protyle-cursor"></span></div></div>';
    const node = host.firstElementChild;
    const frame = inline ? node : node.firstElementChild;
    const native = frame.firstChild;
    const root = preview.ensureRenderPreview(node, display, { isCurrent: () => true, signal: new AbortController().signal });
    const current = () => root.firstElementChild;
    const outputs = () => [...root.children].filter(el => el.localName !== "slot");
    const message = () => inline ? outputs().at(-1).title : outputs().at(-1).textContent;
    const error = result => diagnostic.presentCompileDiagnostic(root, result, { display });
    const warnings = list => diagnostic.presentCompileWarnings(root, list, { display });
    const checkPanel = kind => {
      const panel = outputs().at(-1);
      assert(panel.dataset.typstDiagnostic === kind, kind + " panel");
      assert(!panel.querySelector("img, script"), "diagnostics must be plain text");
      if (inline) {
        assert(panel.matches("span[role=img]") && (kind === "inline-warning" ? panel.textContent === "⚠" : /^✕\s\S/.test(panel.textContent)) && !root.querySelector("div"), "inline marker");
        assert(panel.title && panel.title === panel.getAttribute("aria-label"), "accessible marker");
      } else {
        assert(panel.matches("div") && [...panel.children].every(el => el.matches("div") && !el.childElementCount), "plain block rows");
      }
    };

    warnings([warning]);
    if (inline) checkPanel("inline-warning");
    else assert(!current(), "warning without output");
    for (const hint of ["", "Edit <x>"]) {
      empty.presentEmptyFormula(root, display, { hint });
      const placeholder = current();
      assert(outputs().length === 1 && empty.isEmptyFormulaView(placeholder) &&
        empty.hasRenderPreviewOutput(placeholder), "placeholder ownership");
      assert(placeholder.matches(inline ? "span" : "div") &&
        getComputedStyle(placeholder).display === (inline ? "inline-flex" : "flex"), "placeholder layout");
      assert(placeholder.matches('[role="img"]') && placeholder.getAttribute("aria-label") === ("f_x " + hint).trim() &&
        placeholder.textContent === hint && placeholder.querySelector("svg use"), "placeholder label and glyph");
    }
    assert(svg.secureExistingSvg(root) === "absent", "placeholder classified as SVG");

    // A failure before the first successful compile has no last-good preview.
    for (const [failure, detail] of [
      [classifyCompileOutcome({ result: "not bytes" }), "Uint8Array"],
      [classifyCompileOutcome({ diagnostics: [warning] }), "literal <img> warning"],
    ]) {
      assert(!error(failure).stalePreview && outputs().length === 1, failure.status);
      checkPanel(inline ? "inline-error" : failure.status);
      assert(message().includes(detail), failure.status + " context");
    }
    error({ status: "infrastructure-error", message: "requires WebCrypto SHA-256", diagnostics: [] });
    assert(["安全上下文", "https://", "localhost", "KaTeX"].every(word => message().includes(word)), "WebCrypto recovery hint");
    const literal = "<img src=x><script>literal</script>";
    if (inline) {
      error(outcome("unknown variable: nT, hints: try adding spaces between each letter", "another error"));
      const summary = current();
      assert(summary.textContent === "✕\u00a0unknown variable: nT" && summary.title.includes("try adding spaces") &&
        summary.title.includes("another error") && getComputedStyle(summary).display === "inline", "compact inline message");
    }
    const many = error(outcome(...Array.from({ length: 12 }, (_, i) => "error " + i)));
    assert(many.entryCount === (inline ? 2 : 8) && message().includes("error 1") &&
      !message().includes(inline ? "error 2" : "error 8"), "entry limit");
    const long = error(outcome("😀".repeat(3000), "discarded"));
    assert(long.textLength <= (inline ? 500 : 4096) && message().isWellFormed() &&
      message().includes("😀") && !message().includes("discarded"), "bounded Unicode diagnostics");
    if (inline) assert(current().textContent.length <= 55 && current().textContent.endsWith("…") &&
      current().textContent.isWellFormed(), "short Unicode error summary");
    if (!inline) {
      const pkg = "package not found (searched for @preview/oxifmt:0.2.1)";
      for (const text of [pkg, pkg + " extra", pkg.replace("@preview", "@local"),
        pkg.replace("0.2.1", "0.*"), pkg.replace("package not", "file not")]) {
        error(outcome(text));
        assert(message().includes(text) && message().includes("安装本地归档") === (text === pkg), "package hint " + text);
      }
    }

    if (!inline) measureInk(node, root);
    const first = svg.mountSanitizedSvg(root, source);
    assert(svg.secureExistingSvg(root) === "trusted" && current() === first, "trusted SVG reused");
    const cached = svg.serializePresentedSvg(first);
    const mounted = svg.mountSanitizedSvg(root, cached);
    assert(current() === mounted && mounted.getAttribute("class") !== first.getAttribute("class") &&
      mounted.dataset.typstSanitized === svg.svgPresentationPolicyVersion, "cache replay gets a fresh scope");
    for (const invalid of ["<svg>", source.replace("<svg ", '<svg onload="bad()" ')]) {
      let reason;
      try { svg.mountSanitizedSvg(root, invalid); } catch (e) { reason = e.reason; }
      assert(reason === "sanitize-failed" && current() === mounted, "bad SVG replaced last-good output");
    }
    if (!inline) {
      const measure = () => block.presentBlockMath(node, root, { raw: false });
      assert(measure().state === "measured" && mounted.getAttribute("viewBox") === "0 -1 29 12", "ink bounds");
      const themed = mounted.querySelector("style");
      assert(themed.dataset.typstTheme === "applied" && themed.textContent.includes("--typst-math-fill") &&
        themed.textContent.includes("--typst-math-stroke"), "scoped glyph theme");
      const rendered = mounted.outerHTML;
      assert(!measure().layoutChanged && mounted.outerHTML === rendered, "stable repeated layout");
      assert(frame.matches(".native.katex-display") && frame.querySelector(".protyle-cursor"), "native frame");
      for (const container of ["protyle-wysiwyg", "table__cell-rich", "outside"]) {
        host.className = container;
        for (const state of ["unmeasured", "invalid", "skipped", "measured"]) {
          node.dataset.typstLayout = state;
          const applies = container !== "outside" && state === "measured";
          assert(getComputedStyle(node).minHeight === (applies ? "0px" : "62px"), container + " " + state);
          assert((getComputedStyle(frame).margin === "0px") === applies, "frame margin " + state);
          if (applies) assert(getComputedStyle(node).alignItems === "center" &&
            frame.offsetWidth === node.clientWidth && getComputedStyle(frame).boxSizing === "border-box", "frame layout");
        }
      }
      host.className = "protyle-wysiwyg";
      node.removeAttribute("data-render-typst");
      assert(getComputedStyle(node).minHeight === "62px", "unclaimed block affected");
    }

    warnings([]);
    assert(outputs().length === 1, "spurious warning");
    warnings([{ ...warning, origin: "user", userRange: "1:17-1:42" }, ...outcome("ignore").diagnostics]);
    checkPanel(inline ? "inline-warning" : "warning");
    assert(current() === mounted && !mounted.hasAttribute("data-typst-diagnostic") &&
      message().includes("[warning] <1:17-1:42>") && message().includes(warning.message) &&
      !message().includes("[error]"), "warning coexists with current SVG");
    const width = mounted.getAttribute("width");
    for (const origin of ["user", "unknown", "template"]) {
      const result = outcome(literal, "second error");
      const diagnostics = result.diagnostics.map(entry => ({ ...entry, origin, userRange: null }));
      const view = error({ ...result, diagnostics });
      assert(view.stalePreview && view.entryCount === 2 && current() === mounted && outputs().length === 2 &&
        mounted.dataset.typstDiagnostic === "stale-preview" && mounted.getAttribute("width") === width, "kept stale SVG");
      checkPanel(inline ? "inline-error" : "compile-error");
      assert(message().includes("<pkg, main.typ, 1:1-1:2>") && message().includes(literal) &&
        message().includes("second error") && !message().includes(warning.message), "raw diagnostic range and text");
    }
    if (!inline) {
      const markup = root.innerHTML;
      diagnostic.presentCompileDiagnostic(root, outcome(literal, "second error"));
      assert(root.innerHTML === markup && message().includes("预览已过期"), "default block diagnostics");
    }
    const fresh = svg.mountSanitizedSvg(root, cached);
    assert(outputs().length === 1 && current() === fresh && !fresh.dataset.typstDiagnostic, "recovery");
    fresh.removeAttribute("data-typst-sanitized");
    assert(svg.secureExistingSvg(root) === "sanitized" && current() !== fresh, "unmarked SVG revalidated");
    if (!inline) {
      block.clearBlockPresentation(node);
      assert(frame.className === "native", "native classes restored");
    }
    assert(preview.clearRenderPreview(node, display) && frame.firstChild === native, "restore host content");
  }

  edit("block");
  edit("inline");
}

const chrome = ["/usr/bin/google-chrome", "/usr/bin/google-chrome-stable", "/usr/bin/chromium"].find(existsSync);
if (!chrome) throw Error("Chrome or Chromium required");
const dir = mkdtempSync(join(tmpdir(), "typst-presentation-"));
try {
  const html = join(dir, "preview.html");
  await build({
    stdin: {
      resolveDir: fileURLToPath(new URL("../../src/renderer/", import.meta.url)),
      contents: `
        import { setLocaleForTesting } from "../i18n/index.ts";
        import * as preview from "./render-preview.ts";
        import * as empty from "./empty-formula-view.ts";
        import * as diagnostic from "./diagnostic-view.ts";
        import * as svg from "./svg-presentation.ts";
        import * as block from "./block-presentation.ts";
        import { classifyCompileOutcome } from "./compile-outcome.ts";
        import { typstMathBlockLayoutStyles as styles } from "./math-block-style.ts";
        setLocaleForTesting("zh_CN");
        try {
          (${verify})({ preview, empty, diagnostic, classifyCompileOutcome, svg, block, styles });
          document.title = "PASS";
        } catch (error) { document.title = error.message; }`,
    },
    bundle: true, outfile: join(dir, "verify.js"),
  });
  writeFileSync(html, '<!doctype html><meta charset="utf-8"><body><script src="verify.js"></script>');
  const result = execFileSync(chrome, [
    "--headless=new", "--disable-gpu", "--no-sandbox", "--user-data-dir=" + join(dir, "profile"),
    "--dump-dom", pathToFileURL(html).href,
  ], { encoding: "utf8", timeout: 30000, stdio: ["ignore", "pipe", "pipe"] });
  const title = result.match(/<title>(.*?)<\/title>/s)?.[1];
  if (title !== "PASS") throw Error(title ?? "preview script failed to run");
  console.log("PASS: inline and block previews, diagnostics, SVG replay, layout and recovery");
} finally {
  rmSync(dir, { recursive: true, force: true });
}
