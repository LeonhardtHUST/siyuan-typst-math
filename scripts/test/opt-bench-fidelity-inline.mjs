// OPT-FID-03 · inline fidelity, production inline artifact like-for-like.
//
// Uses the REAL inline compile path: prepareMathSource({display:"inline"}) (page 13pt,
// pin/measure machinery) + compiler.query("<label>") baseline metadata, then presents the
// SVG exactly like src/index.ts apply_inline_svg_size(): width/height = data/11 em and
// vertical-align = -(height-baselinePt)/11 em inside a 16px host line.
//
// Arms: production inline SVG / Typlet HTML (shadow, font-size swept to find the anchor) /
// Typlet MathML (control). Metrics: boxDeltaPct, baselineDeltaPx, inkMismatchPct (1px).
//
// Read-only: no production files are changed.
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join, relative, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { compileOne, createEngine, loadPinnedAssetBytes, sha256Hex } from "./opt-bench-engine.mjs";
import { connectCdp, findChrome, launchChrome } from "./opt-benchmark.mjs";
import { cropMask, decodePng, inkMismatch, runPage, startServer } from "./opt-bench-fidelity-embasis.mjs";

const REPOSITORY_ROOT = resolve(import.meta.dirname, "..", "..");
const TMP = join(REPOSITORY_ROOT, "tmp", "opt-bench");
const OUTPUT = join(TMP, "fidelity-inline.json");
const TYPLET_ROOT = join(REPOSITORY_ROOT, "node_modules", "typlet");
const UNITS_PER_EM = 11; // src/renderer/svg-layout.ts defaultSvgLayoutUnitsPerEm
const HOST_FONT_PX = 16;
const THEORY_ANCHOR_RATIO = 13 / UNITS_PER_EM; // 1.1818: inline template text is 13pt, production divides data units by 11
const RATIOS = [1.0, 1.05, 1.1, 1.15, 1.1818181818, 1.2, 1.25, 1.3, 1.35, 1.4];

function log(message) { console.error(`[opt-inline] ${message}`); }
function describeError(error) { return error instanceof Error ? error.message : String(error); }

export const INLINE_FIXTURES = Object.freeze([
  { id: "inl-symbol", source: "alpha + beta + gamma" },
  { id: "inl-scripts", source: "x_i^2 + a_(n+1)" },
  { id: "inl-frac", source: "frac(a + b, c - d)" },
  { id: "inl-sqrt", source: "sqrt(x^2 + y^2)" },
  { id: "inl-cjk", source: '"速度" v = frac(dif x, dif t)' },
  { id: "inl-long", source: "sum_(k=1)^n k^2 + integral_0^1 x dif x + frac(a + b, c - d)" },
]);

function parseSvgSize(svgText) {
  const width = /data-width="([0-9.]+)"/.exec(svgText);
  const height = /data-height="([0-9.]+)"/.exec(svgText);
  if (width === null || height === null) throw new Error("inline SVG is missing data-width/data-height");
  return { dataWidth: Number(width[1]), dataHeight: Number(height[1]) };
}

function buildPage({ rows, css, fontFaceCss, hostFontPx, narrowRows }) {
  const payload = Buffer.from(JSON.stringify({ rows, narrowRows, css, fontFaceCss, hostFontPx }), "utf8").toString("base64");
  return `<!doctype html>
<html><head><meta charset="utf-8"><title>inline em A/B</title>
<style>
  body{font-family:serif;color:#000;margin:0;padding:10px;background:#fff}
  .il-line{font-size:${HOST_FONT_PX}px;line-height:2.6;white-space:nowrap;margin:4px 0}
  .il-probe{display:inline-block;width:0;height:0}
  .il-host{display:inline-block;vertical-align:baseline}
  .il-narrow{width:240px;border:1px solid #ccc;overflow:visible;margin:4px 0}
</style></head><body>
<pre id="opt-payload" style="display:none">${payload}</pre>
<script>
(async () => {
  try {
    const payload = JSON.parse(new TextDecoder('utf-8').decode(Uint8Array.from(atob(document.getElementById('opt-payload').textContent), (c) => c.charCodeAt(0))));
    const style = document.createElement('style');
    style.textContent = payload.fontFaceCss;
    document.head.appendChild(style);
    const out = { userAgent: navigator.userAgent, rows: [], narrow: [] };
    const makeHost = (row) => {
      const host = document.createElement('span');
      host.className = 'il-host';
      host.dataset.key = row.key;
      if (row.arm === 'html' || row.arm === 'mathml') {
        if (row.arm === 'html') {
          const shadow = host.attachShadow({ mode: 'open' });
          const shadowStyle = document.createElement('style');
          shadowStyle.textContent = payload.css;
          shadow.appendChild(shadowStyle);
          const container = document.createElement('span');
          container.style.fontSize = row.fontSizePx + 'px';
          container.innerHTML = row.markup;
          shadow.appendChild(container);
        } else {
          const container = document.createElement('span');
          container.style.fontSize = row.fontSizePx + 'px';
          container.innerHTML = row.markup;
          host.appendChild(container);
        }
      } else {
        host.innerHTML = row.markup;
        const svg = host.querySelector('svg');
        svg.setAttribute('width', row.widthEm + 'em');
        svg.setAttribute('height', row.heightEm + 'em');
        svg.setAttribute('style', 'vertical-align:' + row.verticalAlignEm + 'em;');
      }
      return host;
    };
    const artifactOf = (host, arm) => {
      if (arm === 'html') return host.shadowRoot.querySelector('.typlet-html .f') || host.shadowRoot.querySelector('.typlet-html') || host;
      if (arm === 'mathml') return host.querySelector('math') || host;
      return host.querySelector('svg') || host;
    };
    for (const row of payload.rows) {
      window.__optProgress = row.key;
      try {
      const line = document.createElement('div');
      line.className = 'il-line';
      const probe = document.createElement('span');
      probe.className = 'il-probe';
      line.appendChild(probe);
      const host = makeHost(row);
      line.appendChild(host);
      document.body.appendChild(line);
      const artifact = artifactOf(host, row.arm);
      const probeRect = probe.getBoundingClientRect();
      const rect = artifact.getBoundingClientRect();
      out.rows.push({
        key: row.key, fixtureId: row.fixtureId, arm: row.arm, ratio: row.ratio,
        x: rect.x, y: rect.y, width: rect.width, height: rect.height,
        baselineY: probeRect.top,
        textContent: (row.arm === 'html' ? (host.shadowRoot ? host.shadowRoot.textContent : '') : artifact.textContent).replace(/\s+/g, ' ').trim().slice(0, 80),
      });
      } catch (rowError) {
        out.rows.push({ key: row.key, fixtureId: row.fixtureId, arm: row.arm, ratio: row.ratio, error: String(rowError && rowError.stack ? rowError.stack : rowError) });
      }
    }
    window.__optProgress = 'narrow';
    for (const row of payload.narrowRows) {
      try {
      const narrow = document.createElement('div');
      narrow.className = 'il-narrow';
      const host = makeHost(row);
      narrow.appendChild(host);
      document.body.appendChild(narrow);
      const rect = host.getBoundingClientRect();
      out.narrow.push({ key: row.key, fixtureId: row.fixtureId, arm: row.arm, ratio: row.ratio,
        scrollWidth: narrow.scrollWidth, clientWidth: narrow.clientWidth, width: rect.width, height: rect.height,
        overflow: narrow.scrollWidth > narrow.clientWidth + 0.5 || rect.width > 240.5 });
      } catch (rowError) { out.narrow.push({ key: row.key, error: String(rowError && rowError.message ? rowError.message : rowError) }); }
    }
    window.__optProgress = 'fonts';
    await document.fonts.ready;
    window.__optProgress = 'done';
    window.__optResult = out;
  } catch (error) { window.__optError = String(error && error.stack ? error.stack : error); }
})();
</script></body></html>`;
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
  const templateModule = await import(pathToFileURL(join(REPOSITORY_ROOT, "src", "renderer", "math-source-template.ts")).href);
  const requestModule = await import(pathToFileURL(join(REPOSITORY_ROOT, "src", "renderer", "render-requests.ts")).href);

  log("compiling production inline artifacts (query baseline)");
  const assets = await loadPinnedAssetBytes({ verify: true });
  const engine = await createEngine(assets);
  const fixtures = [];
  for (const fixture of INLINE_FIXTURES) {
    const prepared = templateModule.prepareMathSource({ content: fixture.source, raw: false, display: "inline" });
    const virtualPath = `/inline-fid/${fixture.id}.typ`;
    const svgRecord = await compileOne(engine, prepared.source, virtualPath, { captureSvg: true });
    if (svgRecord.status !== "success") throw new Error(`${fixture.id} inline compile failed: ${svgRecord.failure}`);
    engine.compiler.addSource(virtualPath, prepared.source);
    let query = null;
    try {
      query = await engine.compiler.query({ mainFilePath: virtualPath, inputs: {}, selector: "<label>" });
    } finally {
      engine.compiler.unmapShadow(virtualPath);
    }
    const baselinePt = requestModule.parseInlineBaselineQuery(query);
    const { dataWidth, dataHeight } = parseSvgSize(svgRecord.svgText);
    const mathml = typletMathml.renderToResult(fixture.source, { displayMode: false, strict: false, throwOnError: true, output: "mathml", trust: false });
    const html = typletMain.renderToResult(fixture.source, { displayMode: false, strict: false, throwOnError: true, output: "html", trust: false });
    fixtures.push({
      id: fixture.id, source: fixture.source,
      inlineBaselineEm: baselinePt / UNITS_PER_EM, baselinePt, dataWidth, dataHeight, unitsPerEm: UNITS_PER_EM,
      widthEm: dataWidth / UNITS_PER_EM, heightEm: dataHeight / UNITS_PER_EM,
      verticalAlignEm: -(dataHeight - baselinePt) / UNITS_PER_EM,
      presentationWidthPx: (dataWidth / UNITS_PER_EM) * HOST_FONT_PX,
      svgMarkup: svgRecord.svgText, svgBytes: Buffer.byteLength(svgRecord.svgText),
      mathmlMarkup: mathml.markup, mathmlBytes: Buffer.byteLength(mathml.markup),
      htmlMarkup: html.markup, htmlBytes: Buffer.byteLength(html.markup),
      warnings: { mathml: mathml.warnings, html: html.warnings },
    });
  }

  const rows = [];
  for (const fixture of fixtures) {
    rows.push({ key: `${fixture.id}::svg-prod`, fixtureId: fixture.id, arm: "svg", ratio: null, markup: fixture.svgMarkup, widthEm: fixture.widthEm, heightEm: fixture.heightEm, verticalAlignEm: fixture.verticalAlignEm });
    for (const ratio of RATIOS) {
      const fontSizePx = +(HOST_FONT_PX * ratio).toFixed(4);
      rows.push({ key: `${fixture.id}::html@${ratio}`, fixtureId: fixture.id, arm: "html", ratio, markup: fixture.htmlMarkup, fontSizePx });
    }
    rows.push({ key: `${fixture.id}::mathml@theory`, fixtureId: fixture.id, arm: "mathml", ratio: THEORY_ANCHOR_RATIO, markup: fixture.mathmlMarkup, fontSizePx: +(HOST_FONT_PX * THEORY_ANCHOR_RATIO).toFixed(4) });
  }
  const longFixture = fixtures.find((fixture) => fixture.id === "inl-long");
  const narrowRows = [
    { key: "inl-long::svg-prod::narrow", fixtureId: "inl-long", arm: "svg", ratio: null, markup: longFixture.svgMarkup, widthEm: longFixture.widthEm, heightEm: longFixture.heightEm, verticalAlignEm: longFixture.verticalAlignEm },
    { key: `inl-long::html@${THEORY_ANCHOR_RATIO}::narrow`, fixtureId: "inl-long", arm: "html", ratio: THEORY_ANCHOR_RATIO, markup: longFixture.htmlMarkup, fontSizePx: +(HOST_FONT_PX * THEORY_ANCHOR_RATIO).toFixed(4) },
  ];

  const server = await startServer({ page: join(TMP, "embasis-dom"), fonts: join(TYPLET_ROOT, "fonts") });
  const profileDir = join(TMP, `chrome-inline-${process.pid}`);
  await mkdir(profileDir, { recursive: true });
  const report = {
    schema: "opt-bench-fidelity-inline/v1",
    status: "ok",
    generatedAt: new Date().toISOString(),
    protocol: {
      hostFontPx: HOST_FONT_PX,
      unitsPerEm: UNITS_PER_EM,
      theoryAnchorRatio: THEORY_ANCHOR_RATIO,
      theoryAnchorFontPx: HOST_FONT_PX * THEORY_ANCHOR_RATIO,
      ratiosSwept: RATIOS,
      definitions: {
        boxDeltaPct: "relative difference of measured artifact boxes vs the production inline SVG (element box), plus an ink-bbox variant",
        baselineDeltaPx: "distance between the two arms' ink bottoms, measured from the same text baseline probe",
        inkMismatchPct: "fraction of ink without a matching ink pixel within ±1 px, both directions, max",
        layoutVsPixel: "layout agreement is boxDeltaPct; pixel-level agreement additionally requires small inkMismatchPct",
      },
    },
    fixtures: [],
    measurements: { rows: [], inks: [], narrow: [], anchor: null },
    verdict: null,
    errors: [],
  };
  let chrome = null;
  try {
    chrome = await launchChrome(chromePath, profileDir);
    if (!chrome.ok) throw new Error(chrome.error);
    const pageHtml = buildPage({ rows, narrowRows, css, fontFaceCss, hostFontPx: HOST_FONT_PX });
    log("measuring inline rows");
    const { measured, pngBuffer } = await runPage({ port: server.port, chromePort: chrome.port, html: pageHtml, pageName: "inline" });
    report.measurements.rows = measured.rows;
    report.measurements.narrow = measured.narrow;
    report.measurements.userAgent = measured.userAgent;
    const png = decodePng(pngBuffer);
    report.png = { width: png.width, height: png.height, bytes: pngBuffer.length, sha256: sha256Hex(pngBuffer) };
    const rowByKey = new Map(measured.rows.map((row) => [row.key, row]));
    const maskByKey = new Map();
    for (const row of measured.rows) maskByKey.set(row.key, cropMask(png, { x: row.x - 10, y: row.y - 10, width: row.width + 20, height: row.height + 20 }));
    const inkBBox = (mask) => {
      let minX = Infinity; let minY = Infinity; let maxX = -1; let maxY = -1;
      for (let y = 0; y < mask.height; y += 1) for (let x = 0; x < mask.width; x += 1) {
        if (mask.mask[y * mask.width + x] === 0) continue;
        if (x < minX) minX = x; if (y < minY) minY = y; if (x > maxX) maxX = x; if (y > maxY) maxY = y;
      }
      if (maxX < 0) return { x: 0, y: 0, width: 0, height: 0, ink: 0 };
      return { x: mask.rect.x + minX, y: mask.rect.y + minY, width: maxX - minX + 1, height: maxY - minY + 1, ink: mask.ink };
    };
    const inkBoxByKey = new Map();
    for (const row of measured.rows) inkBoxByKey.set(row.key, inkBBox(maskByKey.get(row.key)));
    for (const fixture of fixtures) {
      const svgRow = rowByKey.get(`${fixture.id}::svg-prod`);
      const svgInk = inkBoxByKey.get(`${fixture.id}::svg-prod`);
      const svgInkBottom = svgInk.y + svgInk.height;
      const variants = [];
      for (const ratio of RATIOS) {
        const key = `${fixture.id}::html@${ratio}`;
        const row = rowByKey.get(key);
        const ink = inkBoxByKey.get(key);
        const boxWidthDelta = Math.abs(svgRow.width - row.width) / Math.max(svgRow.width, row.width, 1);
        const boxHeightDelta = Math.abs(svgRow.height - row.height) / Math.max(svgRow.height, row.height, 1);
        const inkWidthDelta = Math.abs(svgInk.width - ink.width) / Math.max(svgInk.width, ink.width, 1);
        const inkHeightDelta = Math.abs(svgInk.height - ink.height) / Math.max(svgInk.height, ink.height, 1);
        const svgOffset = (svgInk.y + svgInk.height) - svgRow.baselineY;
        const htmlOffset = (ink.y + ink.height) - row.baselineY;
        const baselineDeltaPx = Math.abs(htmlOffset - svgOffset);
        const inkCmp = inkMismatch(maskByKey.get(`${fixture.id}::svg-prod`), maskByKey.get(key));
        variants.push({ ratio, key, boxDeltaPct: { width: inkWidthDelta, height: inkHeightDelta }, elementBoxDelta: { width: boxWidthDelta, height: boxHeightDelta }, inkWidthDelta, inkHeightDelta, baselineDeltaPx, inkMismatchPct: inkCmp.maxRatio, inkMean: inkCmp.meanRatio, htmlInk: { x: ink.x, y: ink.y, width: ink.width, height: ink.height } });
      }
      variants.sort((left, right) => (left.inkWidthDelta + left.inkHeightDelta) - (right.inkWidthDelta + right.inkHeightDelta));
      const mathmlRow = rowByKey.get(`${fixture.id}::mathml@theory`);
      const mathmlInk = inkBoxByKey.get(`${fixture.id}::mathml@theory`);
      const mathmlMismatch = inkMismatch(maskByKey.get(`${fixture.id}::svg-prod`), maskByKey.get(`${fixture.id}::mathml@theory`));
      report.fixtures.push({
        id: fixture.id, source: fixture.source,
        inlinePresentation: { dataWidth: fixture.dataWidth, dataHeight: fixture.dataHeight, unitsPerEm: fixture.unitsPerEm, baselinePt: fixture.baselinePt, inlineBaselineEm: fixture.inlineBaselineEm, widthEm: fixture.widthEm, heightEm: fixture.heightEm, verticalAlignEm: fixture.verticalAlignEm, presentationWidthPx: fixture.presentationWidthPx },
        bytes: { svg: fixture.svgBytes, html: fixture.htmlBytes, mathml: fixture.mathmlBytes },
        warnings: fixture.warnings,
        svgInk,
        bestAnchor: variants[0],
        variants,
        mathmlAtTheory: { row: mathmlRow, ink: mathmlInk, baselineDeltaPx: Math.abs((mathmlInk.y + mathmlInk.height) - svgInkBottom), inkMismatchPct: mathmlMismatch.maxRatio, boxWidthDelta: Math.abs(svgRow.width - mathmlRow.width) / Math.max(svgRow.width, mathmlRow.width, 1), boxHeightDelta: Math.abs(svgRow.height - mathmlRow.height) / Math.max(svgRow.height, mathmlRow.height, 1) },
      });
    }
    const bestRatios = report.fixtures.map((fixture) => fixture.bestAnchor.ratio);
    bestRatios.sort((left, right) => left - right);
    const median = bestRatios[Math.floor(bestRatios.length / 2)];
    const atTheory = report.fixtures.map((fixture) => fixture.variants.find((variant) => Math.abs(variant.ratio - THEORY_ANCHOR_RATIO) < 1e-6));
    const cjkFixture = report.fixtures.find((fixture) => fixture.id === "inl-cjk");
    const narrow = {};
    for (const row of measured.narrow) narrow[row.key] = { ...row, overflow: row.overflow };
    report.verdict = {
      theoreticalAnchorRatio: THEORY_ANCHOR_RATIO,
      theoreticalAnchorFontPx: +(HOST_FONT_PX * THEORY_ANCHOR_RATIO).toFixed(4),
      measuredBestRatioMedian: median,
      measuredBestRatios: bestRatios,
      anchorConfirmed: Math.abs(median - THEORY_ANCHOR_RATIO) <= 0.05,
      atTheory: atTheory.map((variant) => variant === undefined ? null : ({ boxDeltaPct: variant.boxDeltaPct, elementBoxDelta: variant.elementBoxDelta, baselineDeltaPx: variant.baselineDeltaPx, inkMismatchPct: variant.inkMismatchPct })),
      under5PctLayoutGate: atTheory.filter((variant) => variant !== undefined && variant.inkWidthDelta < 0.05 && variant.inkHeightDelta < 0.05).length,
      under05PxBaselineGate: atTheory.filter((variant) => variant !== undefined && variant.baselineDeltaPx <= 0.5).length,
      fixtures: atTheory.length,
      cjkResidual: cjkFixture === undefined ? null : { id: cjkFixture.id, best: cjkFixture.bestAnchor, warnings: cjkFixture.warnings },
      narrowOverflow: narrow,
    };
  } catch (error) {
    report.status = "unsuitable";
    report.errors.push(describeError(error));
  } finally {
    if (chrome !== null && chrome.child !== undefined) chrome.child.kill("SIGKILL");
    server.server.close();
  }
  report.totalRunMs = performance.now() - startedAt;
  await writeFile(OUTPUT, JSON.stringify(report, null, 2));
  log(`written ${relative(REPOSITORY_ROOT, OUTPUT)}`);
  return report;
}

function printSummary(report) {
  console.log(`inline fidelity status=${report.status} totalMs=${report.totalRunMs?.toFixed(0)}`);
  if (report.status !== "ok") { for (const error of report.errors) console.log(`  error: ${error}`); return; }
  const pct = (value) => (value * 100).toFixed(2);
  console.log(`  theory anchor ratio=${report.verdict.theoreticalAnchorRatio.toFixed(4)} fontPx=${report.verdict.theoreticalAnchorFontPx}px (host ${report.protocol.hostFontPx}px)`);
  console.log(`  measured best ratio median=${report.verdict.measuredBestRatioMedian.toFixed(4)} confirmed=${report.verdict.anchorConfirmed}`);
  console.log(`  at theory: layout<5%=${report.verdict.under5PctLayoutGate}/${report.verdict.fixtures} baseline<=0.5px=${report.verdict.under05PxBaselineGate}/${report.verdict.fixtures}`);
  for (const fixture of report.fixtures) {
    const best = fixture.bestAnchor;
    console.log(`  ${fixture.id}: best ratio=${best.ratio.toFixed(3)} inkBox ${pct(best.inkWidthDelta)}%/${pct(best.inkHeightDelta)}% element ${pct(best.elementBoxDelta.width)}%/${pct(best.elementBoxDelta.height)}% baseline=${best.baselineDeltaPx.toFixed(2)}px ink=${pct(best.inkMismatchPct)}% | mathml inkBox ${pct(fixture.mathmlAtTheory.boxWidthDelta)}%/${pct(fixture.mathmlAtTheory.boxHeightDelta)}% ink=${pct(fixture.mathmlAtTheory.inkMismatchPct)}%`);
  }
  if (report.verdict.cjkResidual !== null) console.log(`  cjk residual: ${JSON.stringify({ box: report.verdict.cjkResidual.best.boxDeltaPct, ink: report.verdict.cjkResidual.best.inkMismatchPct, warnings: report.verdict.cjkResidual.warnings.html.length })}`);
  console.log(`  narrow: ${JSON.stringify(report.verdict.narrowOverflow)}`);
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
