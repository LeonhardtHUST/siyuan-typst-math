// OPT-FID-02 · controlled em-basis retest of the Typlet fidelity arms.
//
// Question: was the previous 8/8 mismatch a layout difference or a measurement-basis
// difference? Typlet's HTML box is `font: normal 1em "Typlet NewCM Math"` (1em = inherited
// font-size); the production SVG is laid out at 13pt (1em = 17.3333 CSS px). The previous
// A/B measured Typlet at the page default (16px/em). Here all three arms are put on the
// SAME explicit basis, 1em = 32px, and a 13pt/17.3333px production control is also run.
//
// Arms (same 8 fixtures as OPT-FID-01):
//   svg-scaled : production SVG, width/height attrs + style multiplied by k = 32/17.3333
//   mathml-32  : Typlet MathML with <math> font-size:32px
//   html-32    : Typlet HTML in an open shadow root, container font-size:32px, typlet.css
//   svg-native : production SVG untouched (13pt basis)
//   html-prod  : Typlet HTML in shadow root, container font-size:17.3333px (production basis)
//
// Measurements: bbox, above/below baseline, ink coverage mismatch (canvas paint of both
// arms, 1px tolerance), and an independent horizontal check from Typlet's own em widths
// (`.f` style width in em × basis px) against the scaled SVG width.
//
// Read-only: no src/**, package.json, bun.lock or existing tests are changed.
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import { extname, join, relative, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { inflateSync } from "node:zlib";
import { compileOne, createEngine, loadPinnedAssetBytes, sha256Hex } from "./opt-bench-engine.mjs";
import { renderMathSource } from "./opt-bench-fixtures.mjs";
import { FIDELITY_FIXTURES } from "./opt-bench-fidelity.mjs";
import { connectCdp, evaluateUntilResult, findChrome, launchChrome } from "./opt-benchmark.mjs";

const REPOSITORY_ROOT = resolve(import.meta.dirname, "..", "..");
const TMP = join(REPOSITORY_ROOT, "tmp", "opt-bench");
const OUTPUT = join(TMP, "fidelity-embasis.json");
const TYPLET_ROOT = join(REPOSITORY_ROOT, "node_modules", "typlet");
// Empirical basis: the production SVG has unitless width/height (browser renders them as
// CSS px) and its embedded layout is 13 user units per em (13pt text with 1pt == 1 user
// unit). Typlet's own em box cross-checks this: e.g. frac HTML box 4.3469em * 13 = 56.5 ≈
// SVG width 57. Therefore scaling by 32/17.3333 (the "13pt = 17.333 CSS px" physical
// route) undershoots by 13/17.3333 = 0.75; the DOM-correct factor is 32/13.
const SVG_USER_UNITS_PER_EM = 13;
const SVG_PHYSICAL_EM_PX = 13 * (96 / 72); // 17.3333 CSS px, only used for documentation
const TARGET_EM_PX = 32;
const SCALE_K = TARGET_EM_PX / SVG_USER_UNITS_PER_EM;
const PHYSICAL_ROUTE_SCALE_K = TARGET_EM_PX / SVG_PHYSICAL_EM_PX;

function log(message) {
  console.error(`[opt-embasis] ${message}`);
}

function describeError(error) {
  return error instanceof Error ? error.message : String(error);
}

function contentType(filePath) {
  const map = {
    ".html": "text/html; charset=utf-8",
    ".css": "text/css; charset=utf-8",
    ".woff2": "font/woff2",
    ".js": "text/javascript; charset=utf-8",
    ".json": "application/json",
  };
  return map[extname(filePath).toLowerCase()] ?? "application/octet-stream";
}

export function startServer(roots) {
  const requests = [];
  const server = createServer(async (request, response) => {
    const url = new URL(request.url ?? "/", "http://127.0.0.1");
    const pathname = decodeURIComponent(url.pathname);
    requests.push({ path: pathname, status: 200 });
    try {
      const candidates = [
        ["/page/", roots.page],
        ["/fonts/", roots.fonts],
      ];
      const match = candidates.find(([prefix]) => pathname.startsWith(prefix));
      if (match === undefined) {
        requests[requests.length - 1].status = 404;
        response.writeHead(404).end("not found");
        return;
      }
      const targetPath = resolve(match[1], pathname.slice(match[0].length));
      if (relative(match[1], targetPath).startsWith("..")) {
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

// ---------------------------------------------------------------------------
// Minimal PNG decoder (8-bit RGB/RGBA, filters 0-4) for ink comparison.
// ---------------------------------------------------------------------------

export function decodePng(buffer) {
  const signature = buffer.subarray(0, 8).toString("hex");
  if (signature !== "89504e470d0a1a0a") throw new Error("not a PNG");
  let offset = 8;
  let width = 0;
  let height = 0;
  let colorType = 0;
  let bitDepth = 0;
  const idat = [];
  while (offset < buffer.length) {
    const length = buffer.readUInt32BE(offset);
    const type = buffer.subarray(offset + 4, offset + 8).toString("ascii");
    const data = buffer.subarray(offset + 8, offset + 8 + length);
    if (type === "IHDR") {
      width = data.readUInt32BE(0);
      height = data.readUInt32BE(4);
      bitDepth = data[8];
      colorType = data[9];
    } else if (type === "IDAT") {
      idat.push(data);
    } else if (type === "IEND") break;
    offset += 12 + length;
  }
  if (bitDepth !== 8 || (colorType !== 2 && colorType !== 6)) throw new Error(`unsupported PNG colorType=${colorType} bitDepth=${bitDepth}`);
  const channels = colorType === 6 ? 4 : 3;
  const raw = inflateSync(Buffer.concat(idat));
  const stride = width * channels;
  const pixels = new Uint8Array(width * height * 4);
  let previous = new Uint8Array(stride);
  for (let y = 0; y < height; y += 1) {
    const filter = raw[y * (stride + 1)];
    const line = raw.subarray(y * (stride + 1) + 1, (y + 1) * (stride + 1));
    const current = Uint8Array.from(line);
    for (let x = 0; x < stride; x += 1) {
      const left = x >= channels ? current[x - channels] : 0;
      const up = previous[x];
      const upLeft = x >= channels ? previous[x - channels] : 0;
      let value = current[x];
      if (filter === 1) value = (value + left) & 0xff;
      else if (filter === 2) value = (value + up) & 0xff;
      else if (filter === 3) value = (value + ((left + up) >> 1)) & 0xff;
      else if (filter === 4) {
        const p = left + up - upLeft;
        const pa = Math.abs(p - left);
        const pb = Math.abs(p - up);
        const pc = Math.abs(p - upLeft);
        value = (value + (pa <= pb && pa <= pc ? left : pb <= pc ? up : upLeft)) & 0xff;
      } else if (filter !== 0) throw new Error(`unsupported PNG filter ${filter}`);
      current[x] = value;
    }
    for (let x = 0; x < width; x += 1) {
      const source = x * channels;
      const target = (y * width + x) * 4;
      pixels[target] = current[source];
      pixels[target + 1] = current[source + 1];
      pixels[target + 2] = current[source + 2];
      pixels[target + 3] = channels === 4 ? current[source + 3] : 255;
    }
    previous = current;
  }
  return { width, height, pixels };
}

export function cropMask(png, rect, threshold = 240) {
  const x0 = Math.max(0, Math.round(rect.x));
  const y0 = Math.max(0, Math.round(rect.y));
  const width = Math.max(1, Math.round(rect.width));
  const height = Math.max(1, Math.round(rect.height));
  const mask = new Uint8Array(width * height);
  let ink = 0;
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const px = x0 + x;
      const py = y0 + y;
      if (px >= png.width || py >= png.height) continue;
      const index = (py * png.width + px) * 4;
      const alpha = png.pixels[index + 3];
      const luminance = 0.2126 * png.pixels[index] + 0.7152 * png.pixels[index + 1] + 0.0722 * png.pixels[index + 2];
      if (alpha > 100 && luminance < threshold) {
        mask[y * width + x] = 1;
        ink += 1;
      }
    }
  }
  return { mask, width, height, ink, rect: { x: x0, y: y0, width, height } };
}

/** Fraction of A ink with no B ink within ±1 px (and the reverse). */
export function inkMismatch(a, b) {
  const compare = (source, target) => {
    let total = 0;
    let unmatched = 0;
    for (let y = 0; y < source.height; y += 1) {
      for (let x = 0; x < source.width; x += 1) {
        if (source.mask[y * source.width + x] === 0) continue;
        total += 1;
        let found = false;
        for (let dy = -1; dy <= 1 && !found; dy += 1) {
          for (let dx = -1; dx <= 1 && !found; dx += 1) {
            const nx = x + dx;
            const ny = y + dy;
            if (nx < 0 || ny < 0 || nx >= target.width || ny >= target.height) continue;
            if (target.mask[ny * target.width + nx] === 1) found = true;
          }
        }
        if (!found) unmatched += 1;
      }
    }
    return { total, unmatched, ratio: total === 0 ? null : unmatched / total };
  };
  const aToB = compare(a, b);
  const bToA = compare(b, a);
  return {
    aInk: a.ink,
    bInk: b.ink,
    aToB,
    bToA,
    maxRatio: Math.max(aToB.ratio ?? 0, bToA.ratio ?? 0),
    meanRatio: ((aToB.ratio ?? 0) + (bToA.ratio ?? 0)) / 2,
  };
}

// ---------------------------------------------------------------------------
// Page
// ---------------------------------------------------------------------------

function buildPage({ rows, css, fontFaceCss }) {
  const payload = Buffer.from(JSON.stringify({ rows, css, fontFaceCss, k: SCALE_K, svgEmPx: SVG_PHYSICAL_EM_PX, targetEmPx: TARGET_EM_PX }), "utf8").toString("base64");
  return `<!doctype html>
<html><head><meta charset="utf-8"><title>em-basis A/B</title>
<style>
  body{font-family:serif;color:#000;margin:0;padding:12px;background:#fff}
  .eb-row{margin:6px 0}
  .eb-line{font-size:32px;line-height:2.4;white-space:nowrap}
  .eb-probe{display:inline-block;width:0;height:0}
  .eb-host{display:inline-block;vertical-align:baseline}
</style></head><body>
<pre id="opt-payload" style="display:none">${payload}</pre>
<script>
(async () => {
  try {
    const payload = JSON.parse(new TextDecoder('utf-8').decode(Uint8Array.from(atob(document.getElementById('opt-payload').textContent), (c) => c.charCodeAt(0))));
    const style = document.createElement('style');
    style.textContent = payload.fontFaceCss;
    document.head.appendChild(style);
    const out = { userAgent: navigator.userAgent, rows: [], k: payload.k, fonts: {} };
    const k = payload.k;
    for (const row of payload.rows) {
      const wrapper = document.createElement('div');
      wrapper.className = 'eb-row';
      const line = document.createElement('div');
      line.className = 'eb-line';
      if (row.fontSizePx !== null) line.style.fontSize = row.fontSizePx + 'px';
      line.appendChild(document.createTextNode('前'));
      const probe = document.createElement('span');
      probe.className = 'eb-probe';
      line.appendChild(probe);
      const host = document.createElement('span');
      host.className = 'eb-host';
      host.dataset.key = row.key;
      line.appendChild(host);
      line.appendChild(document.createTextNode('后'));
      wrapper.appendChild(line);
      document.body.appendChild(wrapper);
      if (row.kind === 'html') {
        const shadow = host.attachShadow({ mode: 'open' });
        const shadowStyle = document.createElement('style');
        shadowStyle.textContent = payload.css;
        shadow.appendChild(shadowStyle);
        const container = document.createElement('span');
        if (row.fontSizePx !== null) container.style.fontSize = row.fontSizePx + 'px';
        container.innerHTML = row.markup;
        shadow.appendChild(container);
      } else {
        host.innerHTML = row.markup;
        if (row.kind === 'svg' && row.scale !== null) {
          const svg = host.querySelector('svg');
          const width = parseFloat(svg.getAttribute('width'));
          const height = parseFloat(svg.getAttribute('height'));
          const scale = row.scale;
          svg.setAttribute('width', String(width * scale));
          svg.setAttribute('height', String(height * scale));
          svg.style.width = (width * scale) + 'px';
          svg.style.height = (height * scale) + 'px';
        }
      }
      const artifact = row.kind === 'html'
        ? (host.shadowRoot.querySelector('.typlet-html .f') || host.shadowRoot.querySelector('.typlet-html') || host)
        : (host.querySelector('svg') || host.querySelector('math') || host);
      await Promise.resolve();
      const probeRect = probe.getBoundingClientRect();
      const rect = artifact.getBoundingClientRect();
      const computed = getComputedStyle(artifact);
      out.rows.push({
        key: row.key, fixtureId: row.fixtureId, arm: row.arm, kind: row.kind,
        x: rect.x, y: rect.y, width: rect.width, height: rect.height,
        aboveBaseline: probeRect.top - rect.top,
        belowBaseline: rect.bottom - probeRect.top,
        fontSize: computed.fontSize, fontFamily: computed.fontFamily,
        textContent: (row.kind === 'html' ? (host.shadowRoot ? host.shadowRoot.textContent : '') : artifact.textContent).replace(/\\s+/g, ' ').trim().slice(0, 80),
      });
    }
    await document.fonts.ready;
    for (const family of ['"Typlet NewCM Math"', 'serif']) {
      try { out.fonts[family] = document.fonts.check('32px ' + family, 'x+='); } catch (error) { out.fonts[family] = String(error); }
    }
    window.__optResult = out;
  } catch (error) {
    window.__optError = String(error && error.stack ? error.stack : error);
  }
})();
</script></body></html>`;
}

function captureFullPage(cdp) {
  return new Promise(async (settle, fail) => {
    try {
      const metrics = await cdp.send("Page.getLayoutMetrics");
      const size = metrics.cssContentSize ?? metrics.contentSize;
      const shot = await cdp.send("Page.captureScreenshot", {
        format: "png",
        captureBeyondViewport: true,
        clip: { x: 0, y: 0, width: Math.ceil(size.width), height: Math.ceil(size.height), scale: 1 },
      });
      settle(Buffer.from(shot.data, "base64"));
    } catch (error) {
      fail(error);
    }
  });
}

export async function runPage({ port, chromePort, html, pageName }) {
  const dir = join(TMP, "embasis-dom");
  await mkdir(dir, { recursive: true });
  await writeFile(join(dir, `${pageName}.html`), html);
  const url = `http://127.0.0.1:${port}/page/${pageName}.html`;
  const targetResponse = await fetch(`http://127.0.0.1:${chromePort}/json/new?${encodeURIComponent(url)}`, { method: "PUT" });
  if (!targetResponse.ok) throw new Error(`/json/new failed: ${targetResponse.status}`);
  const target = await targetResponse.json();
  const cdp = connectCdp(target.webSocketDebuggerUrl);
  try {
    await cdp.opened;
    const measured = await evaluateUntilResult(cdp, url, { timeoutMs: 60_000 });
    const pngBuffer = await captureFullPage(cdp);
    return { measured, pngBuffer, url };
  } finally {
    cdp.close();
    try {
      await fetch(`http://127.0.0.1:${chromePort}/json/close/${target.id}`);
    } catch {
      // gone
    }
  }
}

// ---------------------------------------------------------------------------
// Fixtures + arms
// ---------------------------------------------------------------------------

function parseEmBox(html) {
  const match = /class="f"[^>]*style="width:([0-9.]+)em;height:([0-9.]+)em/.exec(html);
  return match === null ? null : { widthEm: Number(match[1]), heightEm: Number(match[2]) };
}

function pct(value) {
  return value === null || value === undefined ? null : value;
}

async function main() {
  const startedAt = performance.now();
  const chromePath = findChrome();
  if (chromePath === null) {
    console.log(JSON.stringify({ status: "unsuitable", reason: "no headless Chrome" }));
    process.exitCode = 1;
    return;
  }
  const typletMain = await import(pathToFileURL(join(TYPLET_ROOT, "dist", "index.js")).href);
  const typletMathml = await import(pathToFileURL(join(TYPLET_ROOT, "dist", "mathml.js")).href);
  const fullCss = await readFile(join(TYPLET_ROOT, "fonts", "typlet.css"), "utf8");
  const css = fullCss.replace(/url\((["']?)(typlet-[a-z0-9-]+\.woff2)\1\)/g, 'url("/fonts/$2")');
  const fontFaceCss = (fullCss.match(/@font-face\s*\{[^}]*\}/g) ?? []).join("\n").replace(/url\((["']?)(typlet-[a-z0-9-]+\.woff2)\1\)/g, 'url("/fonts/$2")');

  // SVG baseline.
  log("compiling SVG baseline (full Worker path, 13pt template)");
  const assets = await loadPinnedAssetBytes({ verify: true });
  const engine = await createEngine(assets);
  const templateModule = await import(pathToFileURL(join(REPOSITORY_ROOT, "src", "renderer", "math-source-template.ts")).href);
  const fixtures = [];
  for (const fixture of FIDELITY_FIXTURES) {
    const templateSource = fixture.block
      ? renderMathSource(fixture.source)
      : templateModule.prepareMathSource({ content: fixture.source, raw: false, display: "inline" }).source;
    const svg = await compileOne(engine, templateSource, `/embasis/${fixture.id}.typ`, { captureSvg: true });
    const mathml = typletMathml.renderToResult(fixture.source, { displayMode: fixture.block, strict: false, throwOnError: true, output: "mathml", trust: false });
    const html = typletMain.renderToResult(fixture.source, { displayMode: fixture.block, strict: false, throwOnError: true, output: "html", trust: false });
    fixtures.push({
      id: fixture.id,
      block: fixture.block,
      cjk: fixture.cjk,
      source: fixture.source,
      svgMarkup: svg.status === "success" ? svg.svgText : null,
      svgBytes: svg.status === "success" ? Buffer.byteLength(svg.svgText) : 0,
      mathmlMarkup: mathml.markup,
      mathmlBytes: Buffer.byteLength(mathml.markup),
      htmlMarkup: html.markup,
      htmlBytes: Buffer.byteLength(html.markup),
      htmlEmBox: parseEmBox(html.markup),
      warnings: { mathml: mathml.warnings, html: html.warnings },
      svgCompileMs: svg.compileMs,
    });
  }

  const rows = [];
  for (const fixture of fixtures) {
    rows.push({ key: `${fixture.id}::svg-scaled`, fixtureId: fixture.id, arm: "svg-scaled", kind: "svg", markup: fixture.svgMarkup, scale: SCALE_K, fontSizePx: null });
    rows.push({ key: `${fixture.id}::mathml-32`, fixtureId: fixture.id, arm: "mathml-32", kind: "mathml", markup: fixture.mathmlMarkup, scale: null, fontSizePx: TARGET_EM_PX });
    rows.push({ key: `${fixture.id}::html-32`, fixtureId: fixture.id, arm: "html-32", kind: "html", markup: fixture.htmlMarkup, scale: null, fontSizePx: TARGET_EM_PX });
    rows.push({ key: `${fixture.id}::svg-native`, fixtureId: fixture.id, arm: "svg-native", kind: "svg", markup: fixture.svgMarkup, scale: null, fontSizePx: null });
    rows.push({ key: `${fixture.id}::html-prod`, fixtureId: fixture.id, arm: "html-prod", kind: "html", markup: fixture.htmlMarkup, scale: null, fontSizePx: SVG_PHYSICAL_EM_PX });
  }

  const pageHtml = buildPage({ rows, css, fontFaceCss });
  const server = await startServer({ page: join(TMP, "embasis-dom"), fonts: join(TYPLET_ROOT, "fonts") });
  const profileDir = join(TMP, `chrome-embasis-${process.pid}`);
  await mkdir(profileDir, { recursive: true });
  let chrome = null;
  const report = {
    schema: "opt-bench-fidelity-embasis/v1",
    status: "ok",
    generatedAt: new Date().toISOString(),
    protocol: {
      svgUserUnitsPerEm: SVG_USER_UNITS_PER_EM,
      svgPhysicalEmPx: SVG_PHYSICAL_EM_PX,
      targetEmPx: TARGET_EM_PX,
      scaleK: SCALE_K,
      physicalRouteScaleK: PHYSICAL_ROUTE_SCALE_K,
      fixtureCount: FIDELITY_FIXTURES.length,
      arms: ["svg-scaled", "mathml-32", "html-32", "svg-native", "html-prod"],
      notes: [
        "svg-scaled multiplies the production SVG width/height attributes and style by k = 32/13 (empirically calibrated; the 13pt physical route k = 32/17.3333 is reported as the deviating basis)",
        "mathml-32 sets <math> font-size to 32px",
        "html-32 sets the shadow container font-size to 32px and injects typlet.css inside the shadow root",
        "html-prod sets the same container to 17.3333px (13pt) and compares against the unscaled SVG",
      ],
    },
    environment: { node: process.version, chrome: null },
    measurements: { rows: [], inks: [], emChecks: [] },
    verdict: null,
    errors: [],
  };
  try {
    chrome = await launchChrome(chromePath, profileDir);
    if (!chrome.ok) throw new Error(chrome.error);
    report.environment.chrome = chromePath;
    log("measuring rows in headless Chrome");
    const { measured, pngBuffer } = await runPage({ port: server.port, chromePort: chrome.port, html: pageHtml, pageName: "embasis" });
    report.measurements.rows = measured.rows;
    report.measurements.fonts = measured.fonts;
    report.measurements.userAgent = measured.userAgent;
    report.pageSize = { width: (() => { try { return decodePng(pngBuffer).width; } catch { return null; } })(), height: (() => { try { return decodePng(pngBuffer).height; } catch { return null; } })() };
    const png = decodePng(pngBuffer);
    report.png = { width: png.width, height: png.height, sha256: sha256Hex(pngBuffer), bytes: pngBuffer.length };

    const rowByKey = new Map(measured.rows.map((row) => [row.key, row]));
    const maskByKey = new Map();
    for (const row of measured.rows) maskByKey.set(row.key, cropMask(png, row));
    const pairs = [
      ["svg-scaled", "html-32", "main-html-vs-svg"],
      ["svg-scaled", "mathml-32", "main-mathml-vs-svg"],
      ["html-32", "mathml-32", "main-html-vs-mathml"],
      ["svg-native", "html-prod", "control-prod-html-vs-native-svg"],
    ];
    for (const fixture of fixtures) {
      for (const [a, b, label] of pairs) {
        const rowA = rowByKey.get(`${fixture.id}::${a}`);
        const rowB = rowByKey.get(`${fixture.id}::${b}`);
        if (rowA === undefined || rowB === undefined) continue;
        const widthRelDiff = rowA.width === 0 && rowB.width === 0 ? 0 : Math.abs(rowA.width - rowB.width) / Math.max(rowA.width, rowB.width, 1);
        const heightRelDiff = rowA.height === 0 && rowB.height === 0 ? 0 : Math.abs(rowA.height - rowB.height) / Math.max(rowA.height, rowB.height, 1);
        const ink = inkMismatch(maskByKey.get(rowA.key), maskByKey.get(rowB.key));
        report.measurements.inks.push({
          fixtureId: fixture.id,
          comparison: label,
          armA: a,
          armB: b,
          widthA: rowA.width,
          widthB: rowB.width,
          heightA: rowA.height,
          heightB: rowB.height,
          widthRelDiff,
          heightRelDiff,
          aboveA: rowA.aboveBaseline,
          aboveB: rowB.aboveBaseline,
          belowA: rowA.belowBaseline,
          belowB: rowB.belowBaseline,
          ink,
        });
      }
    }
    // Independent horizontal dimension check from Typlet em widths.
    for (const fixture of fixtures) {
      const emBox = fixture.htmlEmBox;
      const svgScaled = rowByKey.get(`${fixture.id}::svg-scaled`);
      const svgNative = rowByKey.get(`${fixture.id}::svg-native`);
      const html32 = rowByKey.get(`${fixture.id}::html-32`);
      const htmlProd = rowByKey.get(`${fixture.id}::html-prod`);
      if (emBox === null || svgScaled === undefined) continue;
      report.measurements.emChecks.push({
        fixtureId: fixture.id,
        emBox,
        expectedPxAt32: emBox.widthEm * TARGET_EM_PX,
        svgScaledWidth: svgScaled.width,
        svgScaledWidthPhysicalRoute: svgNative === undefined ? null : svgNative.width * PHYSICAL_ROUTE_SCALE_K,
        svgNativeWidth: svgNative === undefined ? null : svgNative.width,
        html32Width: html32 === undefined ? null : html32.width,
        emWidthRatioVsSvgScaled: emBox.widthEm * TARGET_EM_PX / Math.max(svgScaled.width, 1e-9),
        emWidthRatioVsPhysicalRoute: svgNative === undefined ? null : emBox.widthEm * TARGET_EM_PX / Math.max(svgNative.width * PHYSICAL_ROUTE_SCALE_K, 1e-9),
        svgNativeUnitsPerEm: svgNative === undefined ? null : svgNative.width / emBox.widthEm,
        expectedPxAtProd: emBox.widthEm * SVG_PHYSICAL_EM_PX,
        htmlProdWidth: htmlProd === undefined ? null : htmlProd.width,
      });
    }
  } catch (error) {
    report.status = "unsuitable";
    report.errors.push(describeError(error));
  } finally {
    if (chrome !== null && chrome.child !== undefined) chrome.child.kill("SIGKILL");
    server.server.close();
  }

  // Verdict.
  const byComparison = (label) => report.measurements.inks.filter((entry) => entry.comparison === label);
  const summarize = (label) => {
    const rows = byComparison(label);
    return {
      fixtures: rows.length,
      maxWidthRelDiff: rows.length === 0 ? null : Math.max(...rows.map((row) => row.widthRelDiff)),
      maxHeightRelDiff: rows.length === 0 ? null : Math.max(...rows.map((row) => row.heightRelDiff)),
      meanWidthRelDiff: rows.length === 0 ? null : rows.reduce((total, row) => total + row.widthRelDiff, 0) / rows.length,
      meanHeightRelDiff: rows.length === 0 ? null : rows.reduce((total, row) => total + row.heightRelDiff, 0) / rows.length,
      maxInkMismatch: rows.length === 0 ? null : Math.max(...rows.map((row) => row.ink.maxRatio)),
      meanInkMismatch: rows.length === 0 ? null : rows.reduce((total, row) => total + row.ink.meanRatio, 0) / rows.length,
      passUnder5Pct: rows.filter((row) => row.widthRelDiff < 0.05 && row.heightRelDiff < 0.05).length,
      realDifferenceOver15Pct: rows.filter((row) => row.widthRelDiff > 0.15 || row.heightRelDiff > 0.15).length,
    };
  };
  const mainHtml = summarize("main-html-vs-svg");
  const mainMathml = summarize("main-mathml-vs-svg");
  const control = summarize("control-prod-html-vs-native-svg");
  const blockNonCjkIds = ["fid-frac", "fid-matrix3", "fid-cases", "fid-integral", "fid-advanced"];
  const blockNonCjk = report.measurements.inks.filter((row) => row.comparison === "main-html-vs-svg" && blockNonCjkIds.includes(row.fixtureId));
  const blockNonCjkPass = blockNonCjk.filter((row) => row.widthRelDiff < 0.05 && row.heightRelDiff < 0.05);
  const inlineRow = report.measurements.inks.find((row) => row.comparison === "main-html-vs-svg" && row.fixtureId === "fid-inline") ?? null;
  const cjkRows = report.measurements.inks.filter((row) => row.comparison === "main-html-vs-svg" && row.fixtureId.startsWith("fid-cjk"));
  report.verdict = {
    blockNonCjk: {
      fixtures: blockNonCjk.length,
      passUnder5Pct: blockNonCjkPass.length,
      ids: blockNonCjkPass.map((row) => row.fixtureId),
      maxWidthRelDiff: blockNonCjk.length === 0 ? null : Math.max(...blockNonCjk.map((row) => row.widthRelDiff)),
      maxHeightRelDiff: blockNonCjk.length === 0 ? null : Math.max(...blockNonCjk.map((row) => row.heightRelDiff)),
      maxInkMismatch: blockNonCjk.length === 0 ? null : Math.max(...blockNonCjk.map((row) => row.ink.maxRatio)),
    },
    inlineFixture: inlineRow === null ? null : { widthRelDiff: inlineRow.widthRelDiff, heightRelDiff: inlineRow.heightRelDiff, note: "inline SVG uses the inline template (pin/measure machinery) and is not a like-for-like artifact; treat as unsuitable measurement, not as layout evidence" },
    cjkFixtures: cjkRows.map((row) => ({ id: row.fixtureId, widthRelDiff: row.widthRelDiff, heightRelDiff: row.heightRelDiff, inkMax: row.ink.maxRatio })),
    mainHtml32VsScaledSvg: mainHtml,
    mainMathml32VsScaledSvg: mainMathml,
    controlHtmlProdVsNativeSvg: control,
    thresholds: { pass: 0.05, realDifference: 0.15, inkSmall: 0.15 },
    conclusions: {
      previous8of8WasMeasurementArtifact: blockNonCjk.length > 0 && blockNonCjkPass.length === blockNonCjk.length,
      under5PctGate: mainHtml !== null && mainHtml.passUnder5Pct === mainHtml.fixtures,
      blockNonCjkUnder5Pct: blockNonCjkPass.length === blockNonCjk.length,
      stillRealLayoutDifference: mainHtml !== null && mainHtml.realDifferenceOver15Pct > 0,
    },
  };
  report.totalRunMs = performance.now() - startedAt;
  await writeFile(OUTPUT, JSON.stringify(report, null, 2));
  log(`written ${relative(REPOSITORY_ROOT, OUTPUT)}`);
  return report;
}

function printSummary(report) {
  console.log(`embasis status=${report.status} totalMs=${report.totalRunMs?.toFixed(0)}`);
  if (report.status === "ok") {
    console.log(`  k=${report.protocol.scaleK.toFixed(4)} svgUserUnitsPerEm=${report.protocol.svgUserUnitsPerEm} svgPhysicalEmPx=${report.protocol.svgPhysicalEmPx.toFixed(4)} target=${report.protocol.targetEmPx}`);
    const summary = report.verdict;
    const pct = (value) => (value === null || value === undefined ? "n/a" : (value * 100).toFixed(2));
    for (const [label, value] of Object.entries(summary)) {
      if (!["mainHtml32VsScaledSvg", "mainMathml32VsScaledSvg", "controlHtmlProdVsNativeSvg"].includes(label)) continue;
      console.log(`  ${label}: widthMean=${pct(value.meanWidthRelDiff)}% widthMax=${pct(value.maxWidthRelDiff)}% heightMean=${pct(value.meanHeightRelDiff)}% heightMax=${pct(value.maxHeightRelDiff)}% inkMean=${pct(value.meanInkMismatch)}% inkMax=${pct(value.maxInkMismatch)}% pass<5%=${value.passUnder5Pct}/${value.fixtures} real>15%=${value.realDifferenceOver15Pct}/${value.fixtures}`);
    }
    console.log(`  conclusions ${JSON.stringify(summary.conclusions)}`);
    for (const row of report.measurements.inks) {
      console.log(`  ${row.fixtureId} ${row.comparison}: w ${row.widthA.toFixed(1)}->${row.widthB.toFixed(1)} (${(row.widthRelDiff * 100).toFixed(1)}%) h ${row.heightA.toFixed(1)}->${row.heightB.toFixed(1)} (${(row.heightRelDiff * 100).toFixed(1)}%) above ${row.aboveA.toFixed(1)}->${row.aboveB.toFixed(1)} ink ${(row.ink.maxRatio * 100).toFixed(1)}%`);
    }
  }
  for (const error of report.errors) console.log(`  error: ${error}`);
}

const invokedPath = process.argv[1] === undefined ? "" : resolve(process.argv[1]);
if (invokedPath.length > 0 && invokedPath === resolve(fileURLToPath(import.meta.url))) {
  try {
    const report = await main();
    if (report === undefined) process.exitCode = 1;
    else if (process.argv.includes("--json")) console.log(JSON.stringify(report));
    else printSummary(report);
    if (report !== undefined && report.status !== "ok") process.exitCode = 1;
  } catch (error) {
    console.error(error instanceof Error ? error.stack : String(error));
    process.exitCode = 2;
  }
}
