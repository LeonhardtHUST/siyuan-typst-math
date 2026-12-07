// OPT-FID-01 · three-arm fidelity A/B: full Worker SVG vs Typlet MathML vs Typlet HTML.
//
// Read-only w.r.t. production code. Uses the real shipped modules:
//   - full path   : pinned compiler/renderer WASM via scripts/test/opt-bench-engine.mjs
//   - MathML arm  : node_modules/typlet/dist/mathml.js (semantic MathML channel)
//   - HTML arm    : node_modules/typlet/dist/index.js (layout-engine HTML channel) +
//                   node_modules/typlet/fonts/typlet.css + the 19 woff2 chunks, served
//                   locally and injected INSIDE an open shadow root (plugin-like mount)
//
// Headless Chrome is a proxy, NOT the SiYuan/Electron host. No page style is changed
// beyond injecting Typlet's own CSS inside the shadow root.
//
// Writes tmp/opt-bench/fidelity.json (every raw measurement) and prints a summary.
import { existsSync, readFileSync } from "node:fs";
import { mkdir, readFile, readdir, stat, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import { extname, join, relative, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { loadPinnedAssetBytes, createEngine, compileOne, sha256Hex, summarizeSamples } from "./opt-bench-engine.mjs";
import { renderMathSource } from "./opt-bench-fixtures.mjs";
import {
  connectCdp,
  evaluateUntilResult,
  findChrome,
  launchChrome,
} from "./opt-benchmark.mjs";

export const FIDELITY_SCHEMA = "opt-bench-fidelity/v1";
const REPOSITORY_ROOT = resolve(import.meta.dirname, "..", "..");
const TMP = join(REPOSITORY_ROOT, "tmp", "opt-bench");
const OUTPUT = join(TMP, "fidelity.json");
const TYPLET_ROOT = join(REPOSITORY_ROOT, "node_modules", "typlet");
const CHILD_SENTINEL = "@@OPT_FIDELITY_CHILD@@";

function log(message) {
  console.error(`[opt-fidelity] ${message}`);
}

function describeError(error) {
  return error instanceof Error ? error.message : String(error);
}

export const FIDELITY_FIXTURES = Object.freeze([
  { id: "fid-frac", block: true, source: "frac(1, 2) + frac(a + b, c - d)", cjk: [] },
  { id: "fid-matrix3", block: true, source: "mat(1, 2, 3; 4, 5, 6; 7, 8, 9)", cjk: [] },
  { id: "fid-cases", block: true, source: 'cases(x &"if" x > 0, -x &"otherwise")', cjk: [] },
  { id: "fid-integral", block: true, source: "integral_0^infinity e^(-x^2) dif x", cjk: [] },
  { id: "fid-advanced", block: true, source: "sum_(k=1)^n k^2 + sqrt(a^2 + b^2)", cjk: [] },
  { id: "fid-inline", block: false, source: "a^2 + b^2 = c^2", cjk: [] },
  { id: "fid-cjk-words", block: true, source: '"酉空间"', cjk: ["酉", "空", "间"] },
  { id: "fid-cjk-sub", block: true, source: 'x_"阈值" + 1', cjk: ["阈", "值"] },
]);

function contentType(filePath) {
  const map = {
    ".html": "text/html; charset=utf-8",
    ".css": "text/css; charset=utf-8",
    ".js": "text/javascript; charset=utf-8",
    ".json": "application/json",
    ".woff2": "font/woff2",
    ".woff": "font/woff",
    ".ttf": "font/ttf",
    ".otf": "font/otf",
    ".svg": "image/svg+xml",
  };
  return map[extname(filePath).toLowerCase()] ?? "application/octet-stream";
}

function startLoggedServer(roots) {
  const requests = [];
  const server = createServer(async (request, response) => {
    const url = new URL(request.url ?? "/", "http://127.0.0.1");
    const pathname = decodeURIComponent(url.pathname);
    requests.push({ path: pathname, status: 200, atMs: performance.now() });
    try {
      let root = null;
      let suffix = null;
      if (pathname.startsWith("/page/") && /\/typlet-[a-z0-9-]+\.woff2$/.test(pathname)) {
        root = roots.fonts;
        suffix = pathname.slice(pathname.lastIndexOf("/") + 1);
      } else if (pathname.startsWith("/page/fonts/")) {
        root = roots.fonts;
        suffix = pathname.slice("/page/fonts/".length);
      } else if (pathname.startsWith("/fonts/")) {
        root = roots.fonts;
        suffix = pathname.slice("/fonts/".length);
      } else if (pathname.startsWith("/page/")) {
        root = roots.page;
        suffix = pathname.slice("/page/".length);
      } else if (pathname.startsWith("/dist/")) {
        root = roots.dist;
        suffix = pathname.slice("/dist/".length);
      }
      if (root === null) {
        requests[requests.length - 1].status = 404;
        response.writeHead(404).end("not found");
        return;
      }
      const targetPath = resolve(root, suffix);
      const relativePath = relative(root, targetPath);
      if (relativePath.startsWith("..")) {
        requests[requests.length - 1].status = 403;
        response.writeHead(403).end("forbidden");
        return;
      }
      const bytes = await readFile(targetPath);
      response.writeHead(200, { "content-type": contentType(targetPath), "cache-control": "no-store" });
      response.end(bytes);
    } catch (error) {
      requests[requests.length - 1].status = 404;
      requests[requests.length - 1].error = describeError(error);
      response.writeHead(404).end("missing");
    }
  });
  return new Promise((settle, fail) => {
    server.once("error", fail);
    server.listen(0, "127.0.0.1", () => settle({ server, port: server.address().port, requests }));
  });
}

function rewriteFontUrls(css) {
  return css.replace(/url\((["']?)(typlet-[a-z0-9-]+\.woff2)\1\)/g, 'url("/fonts/$2")');
}

/** Everything from the ported "Alignment" rules on; all @font-face blocks removed. */
function extractAlignmentCss(css) {
  const withoutFontFaces = css.replace(/@font-face\s*\{[^}]*\}\s*/g, "");
  const marker = withoutFontFaces.indexOf("Alignment");
  const body = marker >= 0
    ? withoutFontFaces.slice(Math.max(0, withoutFontFaces.lastIndexOf("/*", marker)))
    : withoutFontFaces.slice(Math.max(0, withoutFontFaces.search(/math\s*[,{]/)));
  return body;
}

/** @font-face blocks only (for the hoisted document-level font diagnostic). */
function extractFontFaceCss(css) {
  const blocks = css.match(/@font-face\s*\{[^}]*\}/g) ?? [];
  return blocks.join("\n");
}

function buildPage({ fixtures, cssAbsolute, cssRelative, alignmentCss, alignmentCssRelative, fontFaceCss, fontFaces = null, fontFamilyName }) {
  const payload = Buffer.from(
    JSON.stringify({ fixtures, cssAbsolute, cssRelative, alignmentCss, alignmentCssRelative, fontFaceCss, fontFaces, fontFamilyName }),
    "utf8",
  ).toString("base64");
  return `<!doctype html>
<html><head><meta charset="utf-8"><title>fidelity A/B</title>
<style>
  /* Neutral page for the A/B measurements (no Typlet-matching selectors). */
  body{font-family:monospace;color:rgb(11,22,33);margin:0;padding:20px}
  /* Scoped hostile styles: only used for the isolation probes. */
  #hostile .typlet{color:rgb(1,2,3);font-size:40px}
  #hostile math{color:rgb(9,9,9)}
  .fid-line{font-size:16px;line-height:2.2;margin:10px 0;width:640px}
  .fid-probe{display:inline-block;width:0;height:0}
  .fid-narrow{width:240px;border:1px solid #bbb;margin:6px 0;overflow:visible}
  .fid-host{display:inline-block;vertical-align:baseline}
  .fid-outside{}
</style></head><body>
<span class="typlet fid-outside" style="all:initial">outside-host</span>
<pre id="opt-payload" style="display:none">${payload}</pre>
<script>
(async () => {
  try {
    const payload = JSON.parse(new TextDecoder('utf-8').decode(Uint8Array.from(atob(document.getElementById('opt-payload').textContent), (c) => c.charCodeAt(0))));
    const out = { userAgent: navigator.userAgent, isolation: null, fixtures: [] };
    if (payload.fontFaces !== null) {
      const docStyle = document.createElement('style');
      docStyle.textContent = payload.fontFaces;
      document.head.appendChild(docStyle);
    }
    const cssFor = (arm) => {
      if (arm === 'relative') return payload.cssRelative;
      if (arm === 'mathml-css') return payload.alignmentCss;
      if (arm === 'html-hoisted') return payload.cssAbsolute;
      return payload.cssAbsolute;
    };
    const makeHost = (arm, markup, css, useShadow) => {
      const host = document.createElement('span');
      host.className = 'fid-host';
      host.dataset.arm = arm;
      if (useShadow) {
        const shadow = host.attachShadow({ mode: 'open' });
        const style = document.createElement('style');
        style.textContent = css;
        shadow.appendChild(style);
        const container = document.createElement('span');
        container.innerHTML = markup;
        shadow.appendChild(container);
      } else {
        host.innerHTML = markup;
      }
      return host;
    };
    const artifactOf = (host, arm) => {
      if ((arm === 'html' || arm === 'html-hoisted') && host.shadowRoot) {
        const htmlBox = host.shadowRoot.querySelector('.typlet-html .f') || host.shadowRoot.querySelector('.typlet-html');
        return htmlBox || Array.from(host.shadowRoot.children).find((child) => child.tagName !== 'STYLE') || host;
      }
      if (arm === 'mathml-css' && host.shadowRoot) {
        return host.shadowRoot.querySelector('math') || Array.from(host.shadowRoot.children).find((child) => child.tagName !== 'STYLE') || host;
      }
      return host.querySelector('svg') || host.querySelector('math') || host;
    };
    const measure = (fixture, arm) => {
      const entry = fixture.arms[arm] ?? (arm === 'mathml-css' ? fixture.arms.mathml : arm === 'html-hoisted' ? fixture.arms.html : null);
      if (entry === undefined || entry === null) return null;
      const css = cssFor(arm);
      const useShadow = arm === 'html' || arm === 'mathml-css' || arm === 'html-hoisted';
      const line = document.createElement('div');
      line.className = 'fid-line';
      line.appendChild(document.createTextNode('前文'));
      const probe = document.createElement('span');
      probe.className = 'fid-probe';
      line.appendChild(probe);
      const host = makeHost(arm, entry.markup, css, useShadow);
      line.appendChild(host);
      line.appendChild(document.createTextNode('后文'));
      document.body.appendChild(line);
      const probeTop = probe.getBoundingClientRect().top;
      const artifact = artifactOf(host, arm);
      const textSource = arm === 'html' || arm === 'html-hoisted' ? (host.shadowRoot ? host.shadowRoot.textContent : host.textContent) : artifact.textContent;
      const rect = artifact.getBoundingClientRect();
      const style = getComputedStyle(artifact);
      const inline = {
        width: rect.width,
        height: rect.height,
        top: rect.top,
        bottom: rect.bottom,
        aboveBaseline: probeTop - rect.top,
        belowBaseline: rect.bottom - probeTop,
        fontSize: style.fontSize,
        color: style.color,
        fontFamily: style.fontFamily,
      };
      const narrow = document.createElement('div');
      narrow.className = 'fid-narrow';
      const narrowHost = makeHost(arm, entry.markup, css, useShadow);
      narrow.appendChild(narrowHost);
      document.body.appendChild(narrow);
      const narrowArtifact = artifactOf(narrowHost, arm);
      const narrowRect = narrowArtifact.getBoundingClientRect();
      return {
        arm,
        inline,
        narrow: {
          containerWidth: 240,
          contentWidth: narrowRect.width,
          contentHeight: narrowRect.height,
          overflowPx: Math.max(0, narrow.scrollWidth - narrow.clientWidth, narrowRect.width - 240),
          overflow: narrow.scrollWidth > narrow.clientWidth + 0.5 || narrowRect.width > 240.5,
        },
        textContent: artifact.textContent.replace(/\\s+/g, ' ').trim().slice(0, 120),
        bytes: entry.bytes,
      };
    };
    for (const fixture of payload.fixtures) {
      const record = { id: fixture.id, block: fixture.block, cjk: fixture.cjk, arms: {}, cjkCheck: null, warnings: fixture.warnings };
      for (const arm of ['svg', 'mathml', 'mathml-css', 'html', 'html-hoisted']) record.arms[arm] = measure(fixture, arm);
      const htmlArm = record.arms.html;
      if (htmlArm !== null) {
        record.cjkCheck = {
          textPresent: fixture.cjk.length === 0 ? null : fixture.cjk.every((char) => htmlArm.textContent.includes(char)),
          htmlTextContent: htmlArm.textContent,
          computedFontFamily: htmlArm.inline.fontFamily,
          htmlFontLoaded: (() => { try { return document.fonts.check('16px "' + payload.fontFamilyName + '"'); } catch (error) { return String(error); } })(),
          cjkFontLoaded: fixture.cjk.length === 0 ? null : (() => { try { return document.fonts.check('16px "' + payload.fontFamilyName + '"', fixture.cjk.join('')); } catch (error) { return String(error); } })(),
        };
      }
      record.fixtureWarnings = fixture.typletWarnings ?? null;
      out.fixtures.push(record);
    }
    // Isolation probes inside a scoped hostile container: #hostile .typlet / #hostile math.
    const hostile = document.createElement('div');
    hostile.id = 'hostile';
    document.body.appendChild(hostile);
    const hostileOutside = document.createElement('span');
    hostileOutside.className = 'typlet';
    hostileOutside.textContent = 'hostile-outside';
    hostile.appendChild(hostileOutside);
    const htmlProbe = makeHost('html', payload.fixtures[0].arms.html.markup, payload.cssAbsolute, true);
    hostile.appendChild(htmlProbe);
    const hostileShadowArtifact = htmlProbe.shadowRoot
      ? (htmlProbe.shadowRoot.querySelector('.typlet-html') || htmlProbe.shadowRoot.querySelector('math'))
      : null;
    const outsideStyle = getComputedStyle(hostileOutside);
    const shadowStyle = hostileShadowArtifact === null ? null : getComputedStyle(hostileShadowArtifact);
    out.isolation = {
      outsideColor: outsideStyle.color,
      outsideFontSize: outsideStyle.fontSize,
      shadowColor: shadowStyle === null ? null : shadowStyle.color,
      shadowFontSize: shadowStyle === null ? null : shadowStyle.fontSize,
      hostSelectorPiercedShadow: shadowStyle === null ? null : shadowStyle.fontSize === '40px',
      shadowCssLeakedOutside: outsideStyle.color === 'rgb(1, 2, 3)',
      shadowRootCount: document.querySelectorAll('.fid-host[data-arm="html"]').length,
    };
    await document.fonts.ready;
    out.fontsReady = true;
    window.__optResult = out;
  } catch (error) {
    window.__optError = String(error && error.stack ? error.stack : error);
  }
})();
</script></body></html>`;
}

async function runPage({ port, chromePort, pageName, html, timeoutMs = 60_000 }) {
  const dir = join(TMP, "fidelity-dom");
  await mkdir(dir, { recursive: true });
  await writeFile(join(dir, `${pageName}.html`), html);
  const url = `http://127.0.0.1:${port}/page/${pageName}.html`;
  const targetResponse = await fetch(`http://127.0.0.1:${chromePort}/json/new?${encodeURIComponent(url)}`, { method: "PUT" });
  if (!targetResponse.ok) throw new Error(`/json/new failed: ${targetResponse.status}`);
  const target = await targetResponse.json();
  const cdp = connectCdp(target.webSocketDebuggerUrl);
  try {
    await cdp.opened;
    return await evaluateUntilResult(cdp, url, { timeoutMs });
  } finally {
    cdp.close();
    try {
      await fetch(`http://127.0.0.1:${chromePort}/json/close/${target.id}`);
    } catch {
      // target may already be gone
    }
  }
}

function relDiff(a, b) {
  if (!Number.isFinite(a) || !Number.isFinite(b)) return null;
  const denominator = Math.max(a, b);
  if (denominator === 0) return a === b ? 0 : null;
  return Math.abs(a - b) / denominator;
}

async function main() {
  const startedAt = performance.now();
  const checks = {
    typletMain: existsSync(join(TYPLET_ROOT, "dist", "index.js")),
    typletMathml: existsSync(join(TYPLET_ROOT, "dist", "mathml.js")),
    typletCss: existsSync(join(TYPLET_ROOT, "fonts", "typlet.css")),
    typletFonts: existsSync(join(TYPLET_ROOT, "fonts")),
    chrome: findChrome() !== null,
  };
  if (!Object.values(checks).every(Boolean)) {
    console.log(JSON.stringify({ schema: FIDELITY_SCHEMA, status: "unsuitable", checks }, null, 2));
    process.exit(1);
  }
  const typletMain = await import(pathToFileURL(join(TYPLET_ROOT, "dist", "index.js")).href);
  const typletMathml = await import(pathToFileURL(join(TYPLET_ROOT, "dist", "mathml.js")).href);
  const css = rewriteFontUrls(await readFile(join(TYPLET_ROOT, "fonts", "typlet.css"), "utf8"));
  const cssRelative = await readFile(join(TYPLET_ROOT, "fonts", "typlet.css"), "utf8");
  const alignmentCss = extractAlignmentCss(css);
  const alignmentCssRelative = extractAlignmentCss(cssRelative);
  const fontFaceCss = extractFontFaceCss(css);
  const fontFiles = (await readdir(join(TYPLET_ROOT, "fonts"))).filter((name) => name.endsWith(".woff2"));
  const fontBytes = [];
  for (const name of fontFiles) fontBytes.push((await stat(join(TYPLET_ROOT, "fonts", name))).size);
  const htmlEntry = await stat(join(TYPLET_ROOT, "dist", "index.js"));
  const mathmlEntry = await stat(join(TYPLET_ROOT, "dist", "mathml.js"));

  // --- SVG baseline: full compiler, production-shaped templates.
  log("compiling SVG baseline (full Worker path)");
  const assets = await loadPinnedAssetBytes({ verify: true });
  const engine = await createEngine(assets);
  const mathSourceTemplate = await import(pathToFileURL(join(REPOSITORY_ROOT, "src", "renderer", "math-source-template.ts")).href);
  const fixtures = [];
  for (const fixture of FIDELITY_FIXTURES) {
    const templateSource = fixture.block
      ? renderMathSource(fixture.source)
      : mathSourceTemplate.prepareMathSource({ content: fixture.source, raw: false, display: "inline" }).source;
    const svgRecord = await compileOne(engine, templateSource, `/fidelity/${fixture.id}.typ`, { captureSvg: true });
    const mathml = typletMathml.renderToResult(fixture.source, { displayMode: fixture.block, strict: false, throwOnError: true, output: "mathml", trust: false });
    const html = typletMain.renderToResult(fixture.source, { displayMode: fixture.block, strict: false, throwOnError: true, output: "html", trust: false });
    fixtures.push({
      id: fixture.id,
      block: fixture.block,
      source: fixture.source,
      cjk: fixture.cjk,
      warningFree: { svg: svgRecord.status === "success", mathml: mathml.warnings.length === 0, html: html.warnings.length === 0 },
      typletWarnings: { mathml: mathml.warnings, html: html.warnings },
      arms: {
        svg: svgRecord.status === "success" ? { markup: svgRecord.svgText, bytes: Buffer.byteLength(svgRecord.svgText) } : null,
        mathml: { markup: mathml.markup, bytes: Buffer.byteLength(mathml.markup) },
        html: { markup: html.markup, bytes: Buffer.byteLength(html.markup) },
      },
      svgCompileMs: svgRecord.compileMs,
    });
  }

  const domDir = join(TMP, "fidelity-dom");
  await mkdir(domDir, { recursive: true });
  const roots = { page: domDir, fonts: join(TYPLET_ROOT, "fonts"), dist: join(TYPLET_ROOT, "dist") };
  const server = await startLoggedServer(roots);
  const profileDir = join(TMP, `chrome-fidelity-${process.pid}`);
  await mkdir(profileDir, { recursive: true });
  let chrome = null;
  const report = {
    schema: FIDELITY_SCHEMA,
    status: "ok",
    generatedAt: new Date().toISOString(),
    machine: {
      node: process.version,
      cpu: (() => { try { return /^model name\s*:\s*(.+)$/m.exec(readFileSync("/proc/cpuinfo", "utf8"))[1].trim(); } catch { return null; } })(),
      gitHead: (() => { try { const h = readFileSync(join(REPOSITORY_ROOT, ".git", "HEAD"), "utf8").trim(); return h.startsWith("ref: ") ? readFileSync(join(REPOSITORY_ROOT, ".git", h.slice(5)), "utf8").trim() : h; } catch { return null; } })(),
    },
    checks,
    typlet: {
      version: typletMain.version,
      typstVersion: typletMain.typstVersion,
      mainEntryBytes: htmlEntry.size,
      mathmlEntryBytes: mathmlEntry.size,
      cssRawBytes: Buffer.byteLength(cssRelative),
      fontChunkCount: fontFiles.length,
      fontTotalBytes: fontBytes.reduce((total, value) => total + value, 0),
      warningsByArm: {},
    },
    fixtures: [],
    pages: {},
    serverRequests: [],
    comparison: null,
    errors: [],
  };
  try {
    chrome = await launchChrome(checks.chrome ? findChrome() : "", profileDir);
    if (!chrome.ok) throw new Error(chrome.error);
    const pageFixturePayload = fixtures.map((fixture) => ({
      id: fixture.id,
      block: fixture.block,
      cjk: fixture.cjk,
      arms: fixture.arms,
      typletWarnings: fixture.typletWarnings,
    }));
    log("measuring three arms in headless Chrome");
    const mainResult = await runPage({
      port: server.port,
      chromePort: chrome.port,
      pageName: "fidelity",
      html: buildPage({ fixtures: pageFixturePayload, cssAbsolute: css, cssRelative, alignmentCss, alignmentCssRelative, fontFaceCss, fontFaces: null, fontFamilyName: "Typlet NewCM Math" }),
    });
    report.pages.main = mainResult;
    log("measuring relative font-URL variant inside shadow root");
    const relativeResult = await runPage({
      port: server.port,
      chromePort: chrome.port,
      pageName: "fidelity-relative",
      html: buildPage({ fixtures: pageFixturePayload.slice(0, 3), cssAbsolute: cssRelative, cssRelative, alignmentCss: alignmentCssRelative, alignmentCssRelative, fontFaceCss: extractFontFaceCss(cssRelative), fontFaces: extractFontFaceCss(cssRelative), fontFamilyName: "Typlet NewCM Math" }),
    });
    report.pages.relative = relativeResult;
    log("measuring shadow-root @font-face vs document-level @font-face (diagnostic)");
    const hoistedResult = await runPage({
      port: server.port,
      chromePort: chrome.port,
      pageName: "fidelity-hoisted",
      html: buildPage({ fixtures: pageFixturePayload, cssAbsolute: css, cssRelative, alignmentCss, alignmentCssRelative, fontFaceCss, fontFaces: fontFaceCss, fontFamilyName: "Typlet NewCM Math" }),
    });
    report.pages.hoisted = hoistedResult;
    const hoistedById = new Map(hoistedResult.fixtures.map((fixture) => [fixture.id, fixture]));
    for (const fixture of mainResult.fixtures) {
      const hoisted = hoistedById.get(fixture.id);
      if (hoisted === undefined) continue;
      fixture.arms['mathml-css'] = hoisted.arms['mathml-css'];
      fixture.arms['html-hoisted'] = hoisted.arms['html-hoisted'];
    }
    report.fontFaceFinding = {
      shadowOnlyFontFaceRequests: server.requests.filter((request) => request.path.startsWith("/fonts/")).length,
      documentLevelFontFaceRequests: 0,
      note: "request counts annotated after the run (see comparison.fontRequests)",
    };
    report.serverRequests = server.requests.map((request) => ({ path: request.path, status: request.status }));
  } catch (error) {
    report.status = "unsuitable";
    report.errors.push(describeError(error));
  } finally {
    if (chrome !== null && chrome.child !== undefined) chrome.child.kill("SIGKILL");
    server.server.close();
  }

  // --- Comparison tables from measured values.
  if (report.status === "ok") {
    const measuredById = new Map(report.pages.main.fixtures.map((fixture) => [fixture.id, fixture]));
    const comparison = [];
    for (const fixture of fixtures) {
      const measured = measuredById.get(fixture.id);
      if (measured === undefined) continue;
      const svg = measured.arms.svg;
      const row = { id: fixture.id, block: fixture.block, cjk: fixture.cjk, arms: {}, diff: {}, mismatch: {} };
      for (const arm of ["svg", "mathml", "mathml-css", "html", "html-hoisted"]) {
        const value = measured.arms[arm];
        if (value === null) continue;
        row.arms[arm] = {
          width: value.inline.width,
          height: value.inline.height,
          aboveBaseline: value.inline.aboveBaseline,
          belowBaseline: value.inline.belowBaseline,
          narrowContentWidth: value.narrow.contentWidth,
          narrowOverflow: value.narrow.overflow,
          narrowOverflowPx: value.narrow.overflowPx,
          bytes: value.bytes,
          textContent: value.textContent,
        };
      }
      if (svg !== null) {
        for (const arm of ["mathml", "mathml-css", "html", "html-hoisted"]) {
          const value = measured.arms[arm];
          if (value === null) continue;
          const widthRelDiff = relDiff(svg.inline.width, value.inline.width);
          const heightRelDiff = relDiff(svg.inline.height, value.inline.height);
          row.diff[arm] = {
            widthPx: value.inline.width - svg.inline.width,
            heightPx: value.inline.height - svg.inline.height,
            widthRelDiff,
            heightRelDiff,
            aboveBaselinePx: value.inline.aboveBaseline - svg.inline.aboveBaseline,
            belowBaselinePx: value.inline.belowBaseline - svg.inline.belowBaseline,
          };
          row.mismatch[arm] = svg.inline.height === 0 || value.inline.height === 0 || (widthRelDiff ?? 0) > 0.15 || (heightRelDiff ?? 0) > 0.15;
        }
      }
      comparison.push(row);
    }
    const summarizeArm = (arm) => {
      const rows = comparison.filter((row) => row.mismatch[arm] !== undefined);
      return {
        fixtures: rows.length,
        mismatch: rows.filter((row) => row.mismatch[arm]).length,
        ids: rows.filter((row) => row.mismatch[arm]).map((row) => row.id),
        maxWidthRelDiff: Math.max(...rows.map((row) => row.diff[arm].widthRelDiff ?? 0)),
        maxHeightRelDiff: Math.max(...rows.map((row) => row.diff[arm].heightRelDiff ?? 0)),
        narrowOverflow: rows.filter((row) => row.arms[arm]?.narrowOverflow).map((row) => row.id),
      };
    };
    const requestStats = (prefixes) => {
      const list = Array.isArray(prefixes) ? prefixes : [prefixes];
      const rows = report.serverRequests.filter((request) => list.some((prefix) => request.path.startsWith(prefix)));
      return { requests: rows.length, ok: rows.filter((request) => request.status === 200).length, notFound: rows.filter((request) => request.status !== 200).length, sample: rows.slice(0, 4) };
    };
    report.comparison = {
      fixtures: comparison,
      summary: { mathml: summarizeArm("mathml"), mathmlCss: summarizeArm("mathml-css"), html: summarizeArm("html"), htmlHoisted: summarizeArm("html-hoisted") },
      isolation: report.pages.main.isolation,
      fontRequests: { absoluteShadowCss: requestStats("/fonts/"), relativeShadowCss: requestStats(["/page/fonts/", "/page/typlet-"]) },
      hashes: { cssSha256: sha256Hex(css), cssRelativeSha256: sha256Hex(cssRelative) },
      warnings: {
        mathmlPlain: fixtures.filter((fixture) => fixture.typletWarnings.mathml.length > 0).map((fixture) => ({ id: fixture.id, warnings: fixture.typletWarnings.mathml })),
        htmlPlain: fixtures.filter((fixture) => fixture.typletWarnings.html.length > 0).map((fixture) => ({ id: fixture.id, warnings: fixture.typletWarnings.html })),
      },
    };
    const fontCheck = report.pages.main.fixtures.filter((fixture) => fixture.cjkCheck !== null).map((fixture) => ({ id: fixture.id, ...fixture.cjkCheck }));
    report.cjk = fontCheck;
  }

  report.totalRunMs = performance.now() - startedAt;
  await writeFile(OUTPUT, JSON.stringify(report, null, 2));
  log(`written ${relative(REPOSITORY_ROOT, OUTPUT)} (${(await stat(OUTPUT)).size} bytes)`);
  return report;
}

function printSummary(report) {
  console.log(`fidelity status=${report.status} totalMs=${report.totalRunMs?.toFixed(0)}`);
  if (report.status === "ok") {
    for (const arm of ["mathml", "mathmlCss", "html", "htmlHoisted"]) {
      const summary = report.comparison.summary[arm];
      console.log(`  ${arm} mismatch ${summary.mismatch}/${summary.fixtures} ids=${summary.ids.join(",")}`);
    }
    console.log(`  isolation ${JSON.stringify(report.comparison.isolation)}`);
    console.log(`  fonts req absolute=${JSON.stringify(report.comparison.fontRequests.absoluteShadowCss)} relative=${JSON.stringify(report.comparison.fontRequests.relativeShadowCss)}`);
    for (const row of report.comparison.fixtures) {
      const m = row.arms.mathml;
      const h = row.arms.html;
      const fmt = (arm) => { const a = row.arms[arm]; return a === undefined ? "n/a" : `${a.width.toFixed(1)}x${a.height.toFixed(1)} (${((row.diff[arm].widthRelDiff ?? 0) * 100).toFixed(1)}%/${((row.diff[arm].heightRelDiff ?? 0) * 100).toFixed(1)}%)`; };
      console.log(`  ${row.id}: svg=${row.arms.svg.width.toFixed(1)}x${row.arms.svg.height.toFixed(1)} mathml=${fmt("mathml")} mathml-css=${fmt("mathml-css")} html=${fmt("html")} mismatch=${JSON.stringify(row.mismatch)}`);
    }
  }
  for (const error of report.errors ?? []) console.log(`  error: ${error}`);
}

const invokedPath = process.argv[1] === undefined ? "" : resolve(process.argv[1]);
if (invokedPath.length > 0 && invokedPath === resolve(fileURLToPath(import.meta.url))) {
  try {
    const report = await main();
    if (process.argv.includes("--json")) console.log(JSON.stringify(report));
    else printSummary(report);
    if (report.status !== "ok") process.exitCode = 1;
  } catch (error) {
    console.error(error instanceof Error ? error.stack : String(error));
    process.exitCode = 2;
  }
}
