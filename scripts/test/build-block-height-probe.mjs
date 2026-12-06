#!/usr/bin/env node
import { createHash } from "node:crypto";
import { existsSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import { dirname, isAbsolute, join, normalize, relative, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const TOOL_NAME = "build-block-height-probe";
const PROBE_KIND = "synthetic-siyuan-block-css";
const STYLE_SOURCE = "src/renderer/math-block-style.ts";
const STYLE_EXPORT_NAME = "typstMathBlockLayoutStyles";
const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..");
const TEMP_ROOT = join(REPO_ROOT, "tmp");
const NOT_CLAIMS = Object.freeze(["remote-host", "full-plugin-runtime", "original-screenshot"]);
const EXPECTED_CASE_COUNT = 14;
const REQUIRED_CSS_FRAGMENTS = [":is(.protyle-wysiwyg, .table__cell-rich)", 'div.render-node[data-type="NodeMathBlock"]',
  "[data-render-typst]", '[data-typst-layout="measured"]', "min-height: 0", "display: flex"];
const BASE_FIXTURE_CSS = [
  ".protyle-wysiwyg, .table__cell-rich { display: block; width: 420px; font-size: 16px; line-height: 26px; }",
  ".render-node { display: block; min-height: 32px; margin: 2px; padding: 4px; }",
  'div.render-node[data-type="NodeMathBlock"] { min-height: 62px; }',
  "div.render-node > .katex-display { display: block; margin: 0; padding: 4px 0; font-size: 16px; line-height: 26px; box-sizing: content-box; }",
  ".protyle-wysiwyg .katex { display: inline-block; }",
  '.render-node[data-type="inline-math"] { display: inline; min-height: 32px; }',
].join("\n");
const DOCUMENT_HEAD = '<!doctype html>\n<html lang="en">\n<head><meta charset="utf-8"><title>synthetic SiYuan math-block height probe</title>'
  + '<style>body{margin:16px;font:16px/1.5 system-ui,sans-serif}#probe-output{white-space:pre-wrap}</style></head>'
  + '<body data-probe-status="pending">\n<h1>synthetic SiYuan math-block height probe</h1>'
  + `<p>Two isolated shadow-root panels; the right one adds the stylesheet exported by ${STYLE_SOURCE}. Every value below is a real DOM measurement.</p>`
  + '\n<div id="probe-stage"></div><pre id="probe-output">pending: the probe has not completed yet</pre>\n<script>\n';
const DOCUMENT_TAIL = '\n</script></body></html>\n';

const PAGE_SCRIPT = String.raw`
var PROBE_META = __PROBE_META__;
var SVG_NAMESPACE = "http://www.w3.org/2000/svg";
var PX_TOLERANCE = PROBE_META.tolerancePx;
var stageElement = document.getElementById("probe-stage"), outputElement = document.getElementById("probe-output");
var basePanel = null, styledPanel = null;
var result = {
  ok: false, status: "fail", kind: PROBE_META.kind, cases: [], failures: [], source: PROBE_META.source,
  remoteResourceCount: 0, notClaims: PROBE_META.notClaims.slice(), environment: null,
  expectedCaseCount: PROBE_META.expectedCaseCount, caseCount: 0, assertionCount: 0,
  failedCaseCount: 0, failureCount: 0, startedAt: new Date().toISOString(), finishedAt: null
};
window.__blockHeightProbe = result;
function roundPx(value) { return Math.round(value * 1000) / 1000; }
function within(actual, expected) { return typeof actual === "number" && isFinite(actual) && Math.abs(actual - expected) <= PX_TOLERANCE; }
function equalText(actual, expected) { return String(actual) === String(expected); }
function check(record, label, passed, detail) {
  record.assertions.push({ label: label, ok: passed === true, detail: detail === undefined ? null : String(detail) });
  if (passed !== true) { result.failures.push(record.name + ": " + label); }
}
function setAttributes(element, values) { Object.keys(values).forEach(function (name) { element.setAttribute(name, values[name]); }); }
function createPanel(label) {
  var hostElement = document.createElement("div");
  hostElement.setAttribute("data-panel", label);
  stageElement.appendChild(hostElement);
  var shadowRoot = hostElement.attachShadow({ mode: "open" });
  var baseStyle = document.createElement("style"), importedStyle = null;
  baseStyle.setAttribute("data-typst-math-block-style", "fixture-base");
  baseStyle.textContent = PROBE_META.baseFixtureCss;
  shadowRoot.appendChild(baseStyle);
  if (label === "styled") {
    importedStyle = document.createElement("style");
    importedStyle.setAttribute("data-typst-math-block-style", "imported");
    importedStyle.textContent = PROBE_META.productionCss;
    shadowRoot.appendChild(importedStyle);
  }
  return shadowRoot;
}
function buildFixture(shadowRoot, spec) {
  var wrapper = document.createElement("div");
  wrapper.className = spec.wrapperClass;
  var node = document.createElement(spec.tagName);
  node.className = "render-node";
  setAttributes(node, spec.attributes);
  if (typeof spec.authorHeight === "string") { node.style.height = spec.authorHeight; }
  var frame = document.createElement("div");
  if (typeof spec.frameClassName === "string") { frame.className = spec.frameClassName; }
  if (spec.rendersSvg) {
    var svg = document.createElementNS(SVG_NAMESPACE, "svg");
    setAttributes(svg, { viewBox: spec.viewBox, width: spec.widthEm + "em", height: spec.heightEm + "em", style: "display:block;margin:0 auto;overflow:hidden;" });
    frame.appendChild(svg);
  } else { frame.style.color = "red"; frame.textContent = spec.frameText; }
  node.appendChild(frame);
  wrapper.appendChild(node);
  shadowRoot.appendChild(wrapper);
  return { node: node, frame: frame, svg: frame.querySelector("svg") };
}
function measureFixture(fixture) {
  var nodeRect = fixture.node.getBoundingClientRect();
  var frameRect = fixture.frame.getBoundingClientRect();
  var svgRect = fixture.svg === null ? null : fixture.svg.getBoundingClientRect();
  var nodeStyle = window.getComputedStyle(fixture.node);
  var frameStyle = window.getComputedStyle(fixture.frame);
  var svgFields = svgRect === null ? {} : { svgWidth: roundPx(svgRect.width), svgHeight: roundPx(svgRect.height), svgBottom: roundPx(svgRect.bottom), topGap: roundPx(svgRect.top - nodeRect.top), bottomGap: roundPx(nodeRect.bottom - svgRect.bottom) };
  return Object.assign({ nodeHeight: roundPx(nodeRect.height), nodeWidth: roundPx(nodeRect.width), frameWidth: roundPx(frameRect.width), frameHeight: roundPx(frameRect.height), frameBottom: roundPx(frameRect.bottom), minHeight: nodeStyle.minHeight, display: nodeStyle.display, alignItems: nodeStyle.alignItems, frameMargin: frameStyle.marginTop + "/" + frameStyle.marginBottom, framePadding: frameStyle.paddingTop + "/" + frameStyle.paddingBottom, frameBoxSizing: frameStyle.boxSizing }, svgFields);
}
function checkNumbers(record, measurements, expectations) {
  Object.keys(expectations).forEach(function (path) {
    var parts = path.split(".");
    var actual = measurements[parts[0]][parts[1]];
    check(record, path + " ~ " + expectations[path], within(actual, expectations[path]), actual);
  });
}
function checkStyles(record, before, after, spec) {
  check(record, "measured state drops the host min-height", equalText(after.minHeight, "0px"), after.minHeight);
  if (spec.flexBlock) { check(record, "block becomes a centred flex box", equalText(after.display, "flex") && equalText(after.alignItems, "center"), after.display + " " + after.alignItems); }
  if (spec.frameCoversSvg) { check(record, "frame is at least as tall as the svg", after.frameBottom >= after.svgBottom - PX_TOLERANCE, after.frameHeight + " vs " + after.svgHeight); }
  if (spec.centered) { check(record, "content is vertically centred", Math.abs(after.topGap - after.bottomGap) <= PX_TOLERANCE, after.topGap + " vs " + after.bottomGap); }
  if (!spec.compacted) { return; }
  check(record, "block shrinks below the host minimum", after.nodeHeight < before.nodeHeight, before.nodeHeight + " -> " + after.nodeHeight);
  check(record, "frame margin is reset and its own padding kept", equalText(after.frameMargin, "0px/0px") && equalText(after.framePadding, "4px/4px"), after.frameMargin + " " + after.framePadding);
  check(record, "frame becomes border-box", equalText(after.frameBoxSizing, "border-box"), after.frameBoxSizing);
  check(record, "frame spans the block content width", within(after.frameWidth, after.nodeWidth - 8), after.frameWidth);
  check(record, "svg size is untouched", within(after.svgWidth, before.svgWidth) && within(after.svgHeight, before.svgHeight), after.svgWidth + "x" + after.svgHeight);
}
function checkInert(record, before, after, spec) {
  check(record, "block height matches the base panel", within(after.nodeHeight, before.nodeHeight), before.nodeHeight + " -> " + after.nodeHeight);
  check(record, "host min-height and display are untouched", equalText(after.minHeight, spec.expectedMinHeight) && equalText(after.display, spec.expectedDisplay), after.minHeight + " " + after.display);
  if (before.svgHeight === undefined) { return; }
  check(record, "svg size matches the base panel", within(after.svgHeight, before.svgHeight) && within(after.svgWidth, before.svgWidth), before.svgHeight + " -> " + after.svgHeight);
  check(record, "gaps match the base panel", within(after.topGap, before.topGap) && within(after.bottomGap, before.bottomGap), before.bottomGap + " -> " + after.bottomGap);
}
function pushRecord(record) {
  record.assertionCount = record.assertions.length;
  record.failedAssertions = record.assertions.filter(function (assertion) { return assertion.ok !== true; }).length;
  record.ok = record.error === null && record.assertions.length > 0 && record.failedAssertions === 0;
  result.cases.push(record);
}
function runCase(spec) {
  var record = { name: spec.name, description: spec.description, ok: false, assertions: [], error: null, observations: {} };
  try {
    record.observations.before = measureFixture(buildFixture(basePanel, spec));
    record.observations.after = measureFixture(buildFixture(styledPanel, spec));
    var before = record.observations.before, after = record.observations.after;
    if (spec.compacted || spec.centered || spec.opened) { checkStyles(record, before, after, spec); }
    if (spec.inert) { checkInert(record, before, after, spec); }
    if (spec.numbers) { checkNumbers(record, record.observations, spec.numbers); }
  } catch (error) { record.error = String(error); result.failures.push(spec.name + ": threw " + record.error); }
  pushRecord(record);
}
function buildCase(name, description, flags) {
  var spec = { name: name, description: description, wrapperClass: "protyle-wysiwyg", tagName: "div", attributes: { "data-type": "NodeMathBlock", "data-render-typst": "fixture", "data-typst-layout": "measured" }, viewBox: "0 0 138 13", widthEm: 138 / 11, heightEm: 13 / 11, frameClassName: "katex-display", rendersSvg: true, frameText: "", expectedMinHeight: "62px", expectedDisplay: "block" };
  return Object.assign(spec, flags);
}
var caseSpecs = [
  buildCase("single-line-block-compacted", "one-line formula: the 70px host box becomes a 34.909px centred box and the svg keeps its size", { compacted: true, flexBlock: true, numbers: { "before.nodeHeight": 70, "before.topGap": 8, "before.bottomGap": 43.091, "after.nodeHeight": 34.909, "after.topGap": 8, "after.bottomGap": 8 } }),
  buildCase("tall-formula-grows-without-clipping", "a tall formula grows past the host minimum instead of being clamped to it", { opened: true, flexBlock: true, frameCoversSvg: true, viewBox: "0 0 138 60", heightEm: 60 / 11, numbers: { "before.nodeHeight": 103.273, "after.nodeHeight": 103.273 } }),
  buildCase("author-inline-height-preserved-and-centered", "an author inline height:120px survives and its formula becomes vertically centred", { centered: true, flexBlock: true, authorHeight: "120px", numbers: { "before.nodeHeight": 128, "before.topGap": 8, "after.nodeHeight": 128, "after.topGap": 54.545, "after.bottomGap": 54.545 } }),
  buildCase("table-cell-rich-compacted", "the measured rule also fires inside a table__cell-rich container", { compacted: true, flexBlock: true, wrapperClass: "table__cell-rich", numbers: { "after.nodeHeight": 34.909, "after.topGap": 8, "after.bottomGap": 8 } }),
  buildCase("inline-span-not-affected", "an inline math span keeps its host box", { inert: true, tagName: "span", attributes: { "data-type": "inline-math", "data-render-typst": "fixture", "data-typst-layout": "measured" }, frameClassName: "katex", expectedMinHeight: "32px", expectedDisplay: "inline" }),
  buildCase("raw-and-skipped-state-inert", "the skipped state written for raw output keeps the original crop", { inert: true, attributes: { "data-type": "NodeMathBlock", "data-render-typst": "fixture", "data-typst-layout": "skipped" } }),
  buildCase("unmeasured-state-inert", "an unmeasured block keeps the original box", { inert: true, attributes: { "data-type": "NodeMathBlock", "data-render-typst": "fixture", "data-typst-layout": "unmeasured" } }),
  buildCase("invalid-state-inert", "an invalid block keeps the original box", { inert: true, attributes: { "data-type": "NodeMathBlock", "data-render-typst": "fixture", "data-typst-layout": "invalid" } }),
  buildCase("katex-without-attributes-inert", "a plain KaTeX block without plugin attributes keeps the original box", { inert: true, attributes: { "data-type": "NodeMathBlock" } }),
  buildCase("error-card-absent-state-inert", "the compile error card has no layout state and keeps the original box", { inert: true, attributes: { "data-type": "NodeMathBlock", "data-render-typst": "fixture" }, rendersSvg: false, frameClassName: null, frameText: "synthetic compile error card" }),
  buildCase("missing-data-render-typst-inert", "without data-render-typst the measured rule does not fire", { inert: true, attributes: { "data-type": "NodeMathBlock", "data-typst-layout": "measured" } }),
  buildCase("missing-data-typst-layout-inert", "without data-typst-layout the measured rule does not fire", { inert: true, attributes: { "data-type": "NodeMathBlock", "data-render-typst": "fixture" } }),
  buildCase("missing-data-type-inert", "without data-type the measured rule does not fire", { inert: true, attributes: { "data-render-typst": "fixture", "data-typst-layout": "measured" }, expectedMinHeight: "32px" })
];
function runEnvironmentCase() {
  var record = { name: "page-isolation-and-source", description: "local page, two isolated panels, imported stylesheet, no remote resource", ok: false, assertions: [], error: null, observations: {} };
  try {
    var entries = performance.getEntriesByType("resource");
    var remoteNames = entries.map(function (entry) { return String(entry.name); }).filter(function (name) { return /^https?:/i.test(name); });
    result.remoteResourceCount = remoteNames.length;
    result.environment = { href: String(location.href), protocol: String(location.protocol), userAgent: String(navigator.userAgent), innerWidth: window.innerWidth, innerHeight: window.innerHeight, devicePixelRatio: window.devicePixelRatio, resourceEntryCount: entries.length, remoteResourceNames: remoteNames };
    record.observations.environment = result.environment;
    check(record, "page is a local document", ["file:", "data:", "blob:"].indexOf(String(location.protocol)) >= 0, String(location.protocol));
    check(record, "no remote resource was requested", remoteNames.length === 0, remoteNames.join(" "));
    check(record, "two panels are mounted and only the styled one imports the stylesheet", stageElement.querySelectorAll("[data-panel]").length === 2 && styledPanel.querySelectorAll('style[data-typst-math-block-style="imported"]').length === 1 && basePanel.querySelectorAll('style[data-typst-math-block-style="imported"]').length === 0);
    check(record, "imported css targets the measured state", PROBE_META.productionCss.indexOf('[data-typst-layout="measured"]') >= 0);
    check(record, "source identity is recorded", typeof result.source.path === "string" && /^[0-9a-f]{64}$/.test(String(result.source.sha256)), result.source.path);
  } catch (error) { record.error = String(error); result.failures.push("page-isolation-and-source: threw " + record.error); }
  pushRecord(record);
}
function publish() {
  var failedCases = result.cases.filter(function (record) { return record.ok !== true; }).length;
  result.caseCount = result.cases.length;
  if (result.cases.length !== PROBE_META.expectedCaseCount) { result.failures.push("case count " + result.cases.length + " does not match " + PROBE_META.expectedCaseCount); }
  result.assertionCount = result.cases.reduce(function (total, record) { return total + record.assertionCount; }, 0);
  result.failedCaseCount = failedCases;
  result.failureCount = result.failures.length;
  result.ok = result.cases.length > 0 && failedCases === 0 && result.failures.length === 0 && result.remoteResourceCount === 0;
  result.status = result.ok ? "pass" : "fail";
  result.finishedAt = new Date().toISOString();
  document.body.setAttribute("data-probe-status", result.status);
  outputElement.textContent = JSON.stringify(result, null, 2);
}
try {
  basePanel = createPanel("base");
  styledPanel = createPanel("styled");
  runEnvironmentCase();
  for (var caseIndex = 0; caseIndex < caseSpecs.length; caseIndex += 1) { runCase(caseSpecs[caseIndex]); }
} catch (error) {
  result.failures.push("probe harness threw " + String(error));
}
publish();
`;

function fail(message) { throw new Error(message); }
function sha256(value) { return createHash("sha256").update(value).digest("hex"); }
function printHelp() {
  process.stdout.write(`${TOOL_NAME} — synthetic SiYuan math-block height probe generator\nUsage: node scripts/test/build-block-height-probe.mjs --out tmp/<NEW>.html\nTwo isolated shadow-root panels: base reproduces the measured SiYuan host box, styled adds the stylesheet exported by ${STYLE_SOURCE}. Proves only synthetic DOM geometry in the browser: generation success is not browser acceptance, not the original screenshot, not the remote host and not the full plugin runtime. Read window.__blockHeightProbe after the page loads.\n`);
}

function parseArguments(argv) {
  if (argv.length === 0 || argv[0] === "--help" || argv[0] === "-h") { return { out: null }; }
  if (argv.length !== 2 || argv[0] !== "--out" || argv[1].startsWith("--")) { fail("usage: --out tmp/<NEW>.html (exactly one output path is accepted)"); }
  return { out: argv[1] };
}

function resolveOutputPath(rawOut) {
  const candidate = isAbsolute(rawOut) ? normalize(rawOut) : resolve(REPO_ROOT, rawOut);
  if (!candidate.toLowerCase().endsWith(".html")) { fail("--out must end with .html"); }
  const parent = dirname(candidate);
  if (!existsSync(parent)) { fail(`--out parent directory does not exist: ${parent}`); }
  const realTempRoot = realpathSync(TEMP_ROOT), realParent = realpathSync(parent);
  const fromTemp = relative(realTempRoot, realParent);
  if (realTempRoot !== join(realpathSync(REPO_ROOT), "tmp") || fromTemp.startsWith("..") || isAbsolute(fromTemp)) { fail(`--out must stay inside the real ${TEMP_ROOT} (resolved parent ${realParent})`); }
  if (existsSync(candidate)) { fail(`refusing to overwrite an existing path: ${candidate}`); }
  return candidate;
}

async function main() {
  const options = parseArguments(process.argv.slice(2));
  if (options.out === null) { printHelp(); return; }
  const stylePath = join(REPO_ROOT, STYLE_SOURCE);
  const styleBytes = readFileSync(stylePath);
  const productionCss = (await import(pathToFileURL(stylePath).href))[STYLE_EXPORT_NAME];
  if (typeof productionCss !== "string" || productionCss.trim().length === 0) { fail(`${STYLE_SOURCE} does not export a non-empty ${STYLE_EXPORT_NAME} string`); }
  for (const fragment of REQUIRED_CSS_FRAGMENTS) {
    if (!productionCss.includes(fragment)) { fail(`${STYLE_EXPORT_NAME} lost the fragment ${JSON.stringify(fragment)}; refusing to probe a different rule set`); }
  }
  if (productionCss.includes("</script") || productionCss.includes("</style")) { fail(`${STYLE_EXPORT_NAME} would break out of an inline element`); }
  const meta = {
    tool: "scripts/test/build-block-height-probe.mjs", kind: PROBE_KIND, notClaims: [...NOT_CLAIMS],
    expectedCaseCount: EXPECTED_CASE_COUNT, baseFixtureCss: BASE_FIXTURE_CSS, productionCss: productionCss,
    tolerancePx: 1, nodeVersion: process.version,
    source: { path: STYLE_SOURCE, sha256: sha256(styleBytes), bytes: styleBytes.length, export: STYLE_EXPORT_NAME, transform: "native TypeScript import of the module; no second copy of the production rules" },
  };
  const scriptSource = PAGE_SCRIPT.replace("__PROBE_META__", JSON.stringify(meta, null, 2));
  if (scriptSource.includes("__PROBE_META__")) { fail("probe metadata placeholder was not replaced"); }
  if (/<\/script/i.test(scriptSource)) { fail("generated script source contains an early script close sequence"); }
  const html = DOCUMENT_HEAD + scriptSource + DOCUMENT_TAIL;
  const outPath = resolveOutputPath(options.out);
  try { writeFileSync(outPath, html, { encoding: "utf8", flag: "wx" }); }
  catch (error) { fail(`cannot write ${outPath}: ${error.message}`); }
  const summary = [
    `[${TOOL_NAME}] kind: ${PROBE_KIND}`, `[${TOOL_NAME}] cases: ${EXPECTED_CASE_COUNT}`,
    `[${TOOL_NAME}] bytes: ${Buffer.byteLength(html, "utf8")}`, `[${TOOL_NAME}] sha256: ${sha256(html)}`,
    `[${TOOL_NAME}] path: ${outPath}`, `[${TOOL_NAME}] file-url: ${pathToFileURL(outPath).href}`,
    `[${TOOL_NAME}] source: ${STYLE_SOURCE} sha256=${meta.source.sha256}`,
    `[${TOOL_NAME}] note: generation is NOT browser acceptance; read window.__blockHeightProbe and body[data-probe-status]`,
  ];
  process.stdout.write(summary.join("\n") + "\n");
}

try { await main(); }
catch (error) { process.stderr.write(`[${TOOL_NAME}] error: ${error.message}\n`); process.exitCode = 1; }
