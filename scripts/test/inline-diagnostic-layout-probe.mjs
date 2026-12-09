#!/usr/bin/env node
/**
 * 行内公式诊断布局探针（R1 / PLAN-20261208-FORMULA-EDITOR-UX §2.1）。
 *
 * 目的：用无头 Chrome 实测「同一个行内公式 shadow root 里放块级诊断面板 vs 放行内
 * 标记」两种等价 HTML 的布局差异，证明修复后行内公式不再被撑成整行，同时 block
 * 分支仍保持块级布局（修复前基线见 tmp/r1-inline-line-probe/probe2.html：block 用例
 * 段落 3 行、host 宽 740px；正常用例 1 行 80px）。
 *
 * 边界：
 * - 只跑本地自包含 HTML（零网络、零字体加载、零编辑器依赖），中间产物放 os.tmpdir()
 *   并在结束时删除；仓库里只新增证据 JSON。
 * - 行内标记的 value / style / 文本直接来自 src/renderer/diagnostic-view.ts 的导出常量，
 *   避免探针与实现漂移；block 面板样式在生成前用源码字面量做一次一致性检查，漂移即失败。
 * - 结论只来自浏览器实测：段落行数、host 宽度、diagnostic 元素 tagName/display。
 * - exit 0 当且仅当 inline 用例 1 行且 host 宽 < 200px、block 用例仍为块级；
 *   证据 JSON 始终写入 docs/engineering/evidence/UX-20261208/inline-diagnostic-layout.json。
 *
 * 用法：
 *   node scripts/test/inline-diagnostic-layout-probe.mjs
 *   CHROME_BIN=/path/to/chrome node scripts/test/inline-diagnostic-layout-probe.mjs
 *
 * 不声明的结论：这不是真实 SiYuan 宿主 / 真实公式渲染，只验证 shadow root 内的
 * 诊断节点布局语义；完整诊断文案仍在草稿对话框里查看。
 */
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import {
  inlineDiagnosticMarkerText,
  inlineErrorDiagnosticValue,
  inlineErrorMarkerStyle,
  inlineWarningDiagnosticValue,
  inlineWarningMarkerStyle,
  maxInlineDiagnosticTextLength,
} from "../../src/renderer/diagnostic-view.ts";

const TOOL = "inline-diagnostic-layout-probe";
const SCHEMA = "inline-diagnostic-layout/v1";
const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..");
const SOURCE_PATH = join(REPO_ROOT, "src", "renderer", "diagnostic-view.ts");
const EVIDENCE_PATH = join(
  REPO_ROOT,
  "docs",
  "engineering",
  "evidence",
  "UX-20261208",
  "inline-diagnostic-layout.json",
);
const INLINE_HOST_WIDTH_LIMIT_PX = 200;
const CHROME_CANDIDATES = [
  process.env.CHROME_BIN,
  "/usr/bin/google-chrome",
  "/usr/bin/google-chrome-stable",
  "/usr/bin/chromium",
  "/usr/bin/chromium-browser",
].filter((candidate) => typeof candidate === "string" && candidate.length > 0);

/** block 面板的等价样式：与 diagnostic-view.ts 的 diagnosticPanelStyle 相同。 */
const BLOCK_PANEL_STYLE = "color: var(--b3-theme-error, #d32f2f); white-space: pre-wrap;";

/** 修复前基线（tmp/r1-inline-line-probe/probe2.html，Chrome 158 无头）。 */
const PRE_FIX_REFERENCE = Object.freeze({
  source: "tmp/r1-inline-line-probe/probe2.html",
  browser: "Google Chrome 158 headless",
  controlCase: { lines: 1, hostWidthPx: 80 },
  blockCase: { lines: 3, hostWidthPx: 740 },
});

function round(value) {
  return Math.round(value * 10) / 10;
}

function resolveChrome() {
  for (const candidate of CHROME_CANDIDATES) {
    if (existsSync(candidate)) return candidate;
  }
  throw new Error(
    `headless Chrome not found; tried: ${CHROME_CANDIDATES.join(", ")} (set CHROME_BIN)`,
  );
}

function buildHtml(config) {
  return `<!doctype html>
<meta charset="utf-8">
<title>inline diagnostic layout probe</title>
<style>
  body { font: 16px/1.7 sans-serif; margin: 20px; }
  .ed { white-space: break-spaces; margin: 0 0 24px; }
  .inline-math { direction: ltr; display: inline; }
</style>
<div id="root"></div>
<pre id="probe-result"></pre>
<script id="probe-config" type="application/json">${JSON.stringify(config).replace(/</g, "\\u003c")}</script>
<script>
(() => {
  const cfg = JSON.parse(document.getElementById("probe-config").textContent);
  const cases = [
    { id: "control-formula", diagnostic: null },
    { id: "block-formula", diagnostic: "block" },
    { id: "inline-formula", diagnostic: "inline" },
  ];
  const root = document.getElementById("root");
  const round = (value) => Math.round(value * 10) / 10;

  for (const item of cases) {
    const paragraph = document.createElement("div");
    paragraph.className = "ed";
    paragraph.dataset.case = item.id;
    paragraph.append(document.createTextNode("前文 AB "));
    const host = document.createElement("span");
    host.className = "inline-math";
    const shadow = host.attachShadow({ mode: "open" });
    const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    svg.setAttribute("width", "5em");
    svg.setAttribute("height", "2em");
    svg.setAttribute("style", "vertical-align: -0.5em;");
    const rect = document.createElementNS("http://www.w3.org/2000/svg", "rect");
    rect.setAttribute("width", "100%");
    rect.setAttribute("height", "100%");
    rect.setAttribute("fill", "#9ad");
    svg.append(rect);
    shadow.append(svg);
    if (item.diagnostic === "block") {
      // 等价于修复前的 block 诊断面板：块级 div 直接放进行内公式 shadow root。
      const panel = document.createElement("div");
      panel.setAttribute("data-typst-diagnostic", "compile-error");
      panel.setAttribute("style", cfg.blockPanelStyle);
      panel.textContent = "Typst 编译错误";
      shadow.append(panel);
    } else if (item.diagnostic === "inline") {
      // 等价于修复后的行内标记：属性/样式/文本都来自 diagnostic-view.ts 导出常量。
      const marker = document.createElement("span");
      marker.setAttribute("data-typst-diagnostic", cfg.inlineErrorValue);
      marker.setAttribute("role", "img");
      marker.setAttribute("title", cfg.inlineTitle);
      marker.setAttribute("aria-label", cfg.inlineTitle);
      marker.setAttribute("style", cfg.inlineErrorStyle);
      marker.textContent = cfg.markerText;
      shadow.append(marker);
    }
    paragraph.append(host);
    paragraph.append(document.createTextNode(" 后文 CD 结束。"));
    root.append(paragraph);
  }

  // 行数 = 段落内文本行盒 top 与 shadow root 里块级子元素 top 的聚类数。
  // 行内子元素（svg / 行内标记）不单独成行；它们的盒 top 是字形盒，不是行盒。
  function lineTopsOf(paragraph, shadowChildren) {
    const tops = [];
    const walker = document.createTreeWalker(paragraph, NodeFilter.SHOW_TEXT);
    let node;
    while ((node = walker.nextNode())) {
      if (node.textContent.trim().length === 0) continue;
      const range = document.createRange();
      range.selectNodeContents(node);
      for (const rect of range.getClientRects()) {
        if (rect.width > 0 && rect.height > 0) tops.push(rect.top);
      }
    }
    for (const child of shadowChildren) {
      const style = getComputedStyle(child);
      if (style.display === "inline") continue;
      const rect = child.getBoundingClientRect();
      if (rect.width > 0 && rect.height > 0) tops.push(rect.top);
    }
    tops.sort((a, b) => a - b);
    const clusters = [];
    for (const top of tops) {
      if (clusters.length === 0 || top - clusters[clusters.length - 1] > 3) {
        clusters.push(top);
      }
    }
    return { count: clusters.length, tops: clusters.map(round) };
  }

  const results = [];
  for (const paragraph of root.querySelectorAll(".ed")) {
    const host = paragraph.querySelector(".inline-math");
    const shadowChildren = [...host.shadowRoot.children];
    const diagnostic = shadowChildren.length > 1 ? shadowChildren[shadowChildren.length - 1] : null;
    const lines = lineTopsOf(paragraph, shadowChildren);
    const paragraphRect = paragraph.getBoundingClientRect();
    const hostRect = host.getBoundingClientRect();
    const svgRect = shadowChildren[0].getBoundingClientRect();
    const title = diagnostic === null ? null : diagnostic.getAttribute("title");
    results.push({
      case: paragraph.dataset.case,
      paragraph: {
        lines: lines.count,
        lineTops: lines.tops,
        width: round(paragraphRect.width),
        height: round(paragraphRect.height),
      },
      host: {
        width: round(hostRect.width),
        height: round(hostRect.height),
        left: round(hostRect.left),
        top: round(hostRect.top),
      },
      svg: { width: round(svgRect.width), height: round(svgRect.height) },
      shadowChildren: shadowChildren.map((child) => ({
        tag: child.tagName.toLowerCase(),
        display: getComputedStyle(child).display,
        width: round(child.getBoundingClientRect().width),
        height: round(child.getBoundingClientRect().height),
      })),
      diagnostic:
        diagnostic === null
          ? null
          : {
              tag: diagnostic.tagName.toLowerCase(),
              display: getComputedStyle(diagnostic).display,
              attribute: diagnostic.getAttribute("data-typst-diagnostic"),
              role: diagnostic.getAttribute("role"),
              style: diagnostic.getAttribute("style"),
              titleLength: title === null ? null : title.length,
              title,
              textContent: diagnostic.textContent,
            },
    });
  }

  document.getElementById("probe-result").textContent = JSON.stringify({
    cases: results,
    config: {
      markerText: cfg.markerText,
      inlineErrorValue: cfg.inlineErrorValue,
      inlineErrorStyle: cfg.inlineErrorStyle,
      inlineWarningValue: cfg.inlineWarningValue,
      inlineWarningStyle: cfg.inlineWarningStyle,
      maxInlineDiagnosticTextLength: cfg.maxInlineDiagnosticTextLength,
    },
  });
})();
</script>
`;
}

function extractProbeResult(dom) {
  const match = /<pre id="probe-result">([^<]*)<\/pre>/.exec(dom);
  if (match === null) {
    throw new Error("headless Chrome DOM did not contain the probe-result payload");
  }
  const text = match[1]
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&amp;/g, "&");
  return JSON.parse(text);
}

function runChrome(chrome, htmlPath) {
  const args = [
    "--headless=new",
    "--disable-gpu",
    "--no-sandbox",
    "--virtual-time-budget=2000",
    "--dump-dom",
    pathToFileURL(htmlPath).href,
  ];
  return execFileSync(chrome, args, {
    encoding: "utf8",
    timeout: 60_000,
    maxBuffer: 16 * 1024 * 1024,
    stdio: ["ignore", "pipe", "pipe"],
  });
}

function main() {
  const startedAt = new Date().toISOString();
  const source = readFileSync(SOURCE_PATH, "utf8");
  if (!source.includes(`"${BLOCK_PANEL_STYLE}"`)) {
    throw new Error(
      "block panel style no longer matches diagnostic-view.ts; update BLOCK_PANEL_STYLE in this probe",
    );
  }

  const chrome = resolveChrome();
  const chromeVersion = execFileSync(chrome, ["--version"], { encoding: "utf8" }).trim();
  const title = [
    "Typst 编译失败：2 个错误",
    "[error] <pkg, main.typ, 1:1-1:2>: unknown variable: x",
    "[error] <pkg, main.typ, 2:3-2:4>: unexpected token",
  ].join("\n");
  const config = {
    markerText: inlineDiagnosticMarkerText,
    inlineErrorValue: inlineErrorDiagnosticValue,
    inlineErrorStyle: inlineErrorMarkerStyle,
    inlineWarningValue: inlineWarningDiagnosticValue,
    inlineWarningStyle: inlineWarningMarkerStyle,
    maxInlineDiagnosticTextLength,
    blockPanelStyle: BLOCK_PANEL_STYLE,
    inlineTitle:
      title.length > maxInlineDiagnosticTextLength
        ? title.slice(0, maxInlineDiagnosticTextLength)
        : title,
  };

  const workDir = mkdtempSync(join(tmpdir(), "typst-inline-diagnostic-probe-"));
  const htmlPath = join(workDir, "probe.html");
  let result = null;
  let chromeError = null;
  try {
    writeFileSync(htmlPath, buildHtml(config), "utf8");
    const dom = runChrome(chrome, htmlPath);
    result = extractProbeResult(dom);
  } catch (error) {
    chromeError = error instanceof Error ? `${error.name}: ${error.message}` : String(error);
  } finally {
    rmSync(workDir, { recursive: true, force: true });
  }

  const evidence = {
    tool: TOOL,
    schema: SCHEMA,
    startedAt,
    finishedAt: new Date().toISOString(),
    chrome: { binary: chrome, version: chromeVersion },
    viewport: { note: "headless Chrome default window; body margin 20px" },
    preFixReference: PRE_FIX_REFERENCE,
    config,
    cases: null,
    assertions: null,
    checks: null,
    summary: { ok: false, failed: [] },
    error: chromeError,
  };

  if (result !== null) {
    const byCase = Object.fromEntries(result.cases.map((item) => [item.case, item]));
    const control = byCase["control-formula"];
    const block = byCase["block-formula"];
    const inline = byCase["inline-formula"];
    const assertions = [
      {
        name: "inline-paragraph-one-line",
        ok: inline.paragraph.lines === 1,
        actual: inline.paragraph.lines,
        expected: 1,
      },
      {
        name: "inline-host-width-under-200px",
        ok: inline.host.width < INLINE_HOST_WIDTH_LIMIT_PX,
        actual: inline.host.width,
        expected: `< ${INLINE_HOST_WIDTH_LIMIT_PX}`,
      },
      {
        name: "inline-diagnostic-tag-is-span",
        ok: inline.diagnostic !== null && inline.diagnostic.tag === "span",
        actual: inline.diagnostic === null ? null : inline.diagnostic.tag,
        expected: "span",
      },
      {
        name: "inline-diagnostic-display-is-inline",
        ok: inline.diagnostic !== null && inline.diagnostic.display === "inline",
        actual: inline.diagnostic === null ? null : inline.diagnostic.display,
        expected: "inline",
      },
      {
        name: "inline-shadow-root-has-no-block-level-child",
        ok: inline.shadowChildren.every((child) => child.tag === "svg" || child.display === "inline"),
        actual: inline.shadowChildren.map((child) => `${child.tag}:${child.display}`),
        expected: "only svg (inline) + inline marker",
      },
      {
        name: "block-diagnostic-tag-is-div",
        ok: block.diagnostic !== null && block.diagnostic.tag === "div",
        actual: block.diagnostic === null ? null : block.diagnostic.tag,
        expected: "div",
      },
      {
        name: "block-diagnostic-display-is-block",
        ok: block.diagnostic !== null && block.diagnostic.display === "block",
        actual: block.diagnostic === null ? null : block.diagnostic.display,
        expected: "block",
      },
      {
        name: "block-paragraph-stays-multi-line",
        ok: block.paragraph.lines >= 2,
        actual: block.paragraph.lines,
        expected: ">= 2",
      },
      {
        name: "block-host-stays-wider-than-inline-host",
        ok: block.host.width > inline.host.width * 2,
        actual: { block: block.host.width, inline: inline.host.width },
        expected: "block > 2 * inline",
      },
    ];
    const checks = [
      {
        name: "control-paragraph-one-line",
        ok: control.paragraph.lines === 1,
        actual: control.paragraph.lines,
      },
      {
        name: "control-host-width-under-200px",
        ok: control.host.width < INLINE_HOST_WIDTH_LIMIT_PX,
        actual: control.host.width,
      },
      {
        name: "inline-marker-title-bounded",
        ok:
          inline.diagnostic !== null &&
          inline.diagnostic.titleLength !== null &&
          inline.diagnostic.titleLength <= maxInlineDiagnosticTextLength,
        actual: inline.diagnostic === null ? null : inline.diagnostic.titleLength,
      },
      {
        name: "block-layout-matches-recorded-pre-fix-baseline",
        ok: block.paragraph.lines === PRE_FIX_REFERENCE.blockCase.lines,
        actual: block.paragraph.lines,
        expected: PRE_FIX_REFERENCE.blockCase.lines,
      },
    ];
    evidence.cases = result.cases;
    evidence.assertions = assertions;
    evidence.checks = checks;
    const failed = assertions.filter((item) => !item.ok).map((item) => item.name);
    evidence.summary = { ok: failed.length === 0, failed };
  }

  mkdirSync(dirname(EVIDENCE_PATH), { recursive: true });
  writeFileSync(EVIDENCE_PATH, `${JSON.stringify(evidence, null, 2)}\n`, "utf8");

  if (evidence.error !== null) {
    console.error(`[${TOOL}] FAILED: ${evidence.error}`);
    console.error(`[${TOOL}] evidence: ${EVIDENCE_PATH}`);
    process.exitCode = 1;
    return;
  }
  for (const item of evidence.assertions) {
    console.error(`[${TOOL}] ${item.ok ? "ok" : "FAIL"} ${item.name}: ${JSON.stringify(item.actual)}`);
  }
  for (const item of evidence.checks) {
    console.error(
      `[${TOOL}] ${item.ok ? "ok" : "note"} ${item.name}: ${JSON.stringify(item.actual)}`,
    );
  }
  const inline = evidence.cases.find((item) => item.case === "inline-formula");
  const block = evidence.cases.find((item) => item.case === "block-formula");
  console.error(
    `[${TOOL}] inline: lines=${inline.paragraph.lines} hostWidth=${inline.host.width} ` +
      `diagnostic=${inline.diagnostic.tag}/${inline.diagnostic.display}; ` +
      `block: lines=${block.paragraph.lines} hostWidth=${block.host.width} ` +
      `diagnostic=${block.diagnostic.tag}/${block.diagnostic.display}`,
  );
  console.error(`[${TOOL}] evidence: ${EVIDENCE_PATH}`);
  if (!evidence.summary.ok) {
    console.error(`[${TOOL}] FAILED assertions: ${evidence.summary.failed.join(", ")}`);
    process.exitCode = 1;
  }
}

try {
  main();
} catch (error) {
  console.error(`[${TOOL}] FAILED: ${error instanceof Error ? `${error.name}: ${error.message}` : String(error)}`);
  process.exitCode = 1;
}
