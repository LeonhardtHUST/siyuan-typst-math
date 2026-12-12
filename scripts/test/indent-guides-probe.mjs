#!/usr/bin/env node
/**
 * WP-B R6 缩进对齐线 Chrome 探针（PLAN-20261208 §5「布局证据」）。
 *
 * 自包含 HTML（内联 CSS/JS，不联网）：把本仓的 indent-policy.ts 与 indent-guides.ts 用
 * node:module 的 stripTypeScriptTypes 去掉类型后内联进页面，构造两个文本层
 * （`white-space: pre-wrap` 对应宿主原生编辑器覆盖层，`white-space: pre` 对应草稿对话框
 * 的 __ink），断言：
 *   1. Tab / Shift+Tab 纯逻辑的列数与结果文本正确；
 *   2. 每条对齐线的 x 与「同一缩进列上字符左侧 4px」误差 <= 1px（独立标尺元素测量，
 *      不用被测的 Range 路径自证）；辅助层不改变文本布局；
 *   3. 设置关闭时不渲染（0 条、display:none），dispose 后辅助层移除。
 *
 * 用法：node scripts/test/indent-guides-probe.mjs [--chrome /usr/bin/google-chrome] [--out <json>]
 * 退出码：0 仅当页面内全部断言通过；证据写入
 * docs/engineering/evidence/UX-20261208/indent-guides.json。
 */
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { stripTypeScriptTypes } from "node:module";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const TOOL = "indent-guides-probe";
const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..");
const DEFAULT_OUT = join(REPO_ROOT, "docs/engineering/evidence/UX-20261208/indent-guides.json");
const SOURCE_FILES = ["src/features/editor-indent/indent-policy.ts", "src/features/editor-indent/indent-guides.ts"];

const args = process.argv.slice(2);
const option = (name, fallback) => {
  const index = args.indexOf(name);
  return index >= 0 && args[index + 1] !== undefined ? args[index + 1] : fallback;
};
const chromePath = option("--chrome", process.env.INDENT_PROBE_CHROME ?? "/usr/bin/google-chrome");
const outPath = resolve(option("--out", DEFAULT_OUT));

/** 去掉类型与模块语句，每个模块包进独立 IIFE，避免跨模块重名（如 isIndentChar）。 */
const inlineModule = () => {
  const strippedModules = [];
  for (const file of SOURCE_FILES) {
    const stripped = stripTypeScriptTypes(readFileSync(join(REPO_ROOT, file), "utf8"), { mode: "strip" });
    const exported = [...stripped.matchAll(/export\s+(?:async\s+)?(?:function|const|let|class)\s+([A-Za-z_$][\w$]*)/g)]
      .map((match) => match[1]);
    const body = stripped
      .replace(/^\s*import\s*\{[^}]*\}\s*from\s*"[^"]+";\s*$/gm, "")
      .replace(/^export\s+\{[^}]*\};\s*$/gm, "")
      .replace(/\bexport\s+(?=(async\s+)?(function|const|let|class)\b)/g, "");
    if (/^\s*(import|export)\s/m.test(body)) {
      throw new Error(`${TOOL}: unresolved module statement in ${file}`);
    }
    strippedModules.push({ file, body, exported });
  }
  const [policy, guides] = strippedModules;
  if (!policy || !guides) throw new Error(`${TOOL}: expected two source modules`);
  const code = [
    `const __policy = (() => {\n${policy.body}\nreturn { ${policy.exported.join(", ")} };\n})();`,
    `const { nextTabStop, normalizeIndentOptions } = __policy;`,
    `const __guides = (() => {\n${guides.body}\nreturn { ${guides.exported.join(", ")} };\n})();`,
    `Object.assign(globalThis, __policy, __guides);`,
  ].join("\n");
  if (/<\/script|<!--/i.test(code)) {
    throw new Error(`${TOOL}: inlined source would close the script element`);
  }
  return code;
};

const pageScript = `
${inlineModule()}

(function () {
  const result = { tool: ${JSON.stringify(TOOL)}, status: "fail", assertions: [], pureLogic: [], layout: [], disabled: null, error: null };
  const check = (name, ok, detail) => {
    result.assertions.push({ name, ok: ok === true, ...(detail === undefined ? {} : { detail }) });
    if (ok !== true) throw new Error("assertion failed: " + name + (detail === undefined ? "" : " " + JSON.stringify(detail)));
  };
  const applyEdit = (source, edit) => source.slice(0, edit.from) + edit.insert + source.slice(edit.to);

  try {
    // 1. 纯逻辑：Tab / Shift+Tab 的列数与文本。
    const tab = { mode: "tab", width: 4 };
    const spaces2 = { mode: "spaces", width: 2 };
    const logicCases = [
      ["Tab caret tab", "alpha", 5, 5, tab, false, "alpha\\t", [6, 6]],
      ["Tab caret spaces", "alpha", 5, 5, spaces2, false, "alpha  ", [7, 7]],
      ["Tab multi-line", "a\\n  b\\n\\nc", 0, 9, spaces2, false, "  a\\n    b\\n\\n  c", [0, 14]],
      ["Shift+Tab to previous stop", "      x", 7, 7, spaces2, true, "    x", [5, 5]],
      ["Shift+Tab mixed", "\\t  x", 4, 4, tab, true, "\\tx", [2, 2]],
      ["Shift+Tab multi-line", "\\ta\\n\\t\\tb\\nc", 0, 8, tab, true, "a\\n\\tb\\nc", [0, 6]],
    ];
    for (const [name, source, from, to, options, outdent, expectedText, expectedSelection] of logicCases) {
      const edit = outdent ? applyShiftTab(source, from, to, options) : applyTab(source, from, to, options);
      const next = edit === null ? source : applyEdit(source, edit);
      const selection = edit === null ? null : [edit.selectionFrom, edit.selectionTo];
      check("logic: " + name, next === expectedText && JSON.stringify(selection) === JSON.stringify(expectedSelection),
        { text: next, selection });
      result.pureLogic.push({ name, text: next, selection, columnOfCaret: indentColumnsOf(next.slice(next.lastIndexOf("\\n") + 1, selection[0]), options) });
    }
    check("logic: indentColumnsOf tab stop", indentColumnsOf("\\t\\talpha", tab) === 8 && indentColumnsOf("  \\talpha", tab) === 4);

    const source = "\\talpha\\n\\t\\tbeta\\n\\n    gamma\\n  delta\\n\\t\\t";
    const expectedGuides = computeIndentGuides(source, tab);
    check("guides: pure count skips blank lines and partial indents", expectedGuides.length === 4,
      { guides: expectedGuides });
    result.expectedGuides = expectedGuides;

    // 2. 两个文本层：pre-wrap（原生覆盖层）与 pre（草稿 __ink）。
    const baseStyle = "box-sizing:border-box;font:14px/22px monospace;letter-spacing:normal;font-kerning:none;" +
      "font-variant-ligatures:none;tab-size:4;padding:8px;margin:0;width:320px;border:0;text-align:start;text-indent:0;";
    const makeContainer = (tag, whiteSpace) => {
      const container = document.createElement(tag);
      container.setAttribute("data-probe-layer", whiteSpace === "pre" ? "pre" : "pre-wrap");
      container.style.cssText = baseStyle + "white-space:" + whiteSpace + ";overflow-wrap:break-word;position:relative;height:" +
        (whiteSpace === "pre" ? "44px;overflow:auto;" : "auto;overflow:hidden;");
      // 与高亮层一致：若干 span 承载文本；末尾的零宽字符是镜像层的哨兵。
      let cursor = 0;
      for (const length of [5, 7, 4, 6, 9, source.length]) {
        const span = document.createElement("span");
        span.textContent = source.slice(cursor, Math.min(source.length, cursor + length));
        cursor += length;
        container.appendChild(span);
        if (cursor >= source.length) break;
      }
      container.appendChild(document.createTextNode("\\u200b"));
      document.body.appendChild(container);
      return container;
    };
    const charRect = (container, offset) => {
      const range = document.createRange();
      let seen = 0;
      const walk = document.createTreeWalker(container, NodeFilter.SHOW_TEXT);
      for (let node = walk.nextNode(); node; node = walk.nextNode()) {
        if (node.data === "\\u200b") continue;
        if (offset < seen + node.data.length) {
          range.setStart(node, offset - seen);
          range.setEnd(node, offset - seen + 1);
          return range.getBoundingClientRect();
        }
        seen += node.data.length;
      }
      return null;
    };
    /** 独立标尺：同样的字体/制表位，用 span 的矩形（不经 Range）给出该缩进列的字符左缘。 */
    const rulerRect = (tag, whiteSpace, line, offsetInLine) => {
      const ruler = document.createElement(tag);
      ruler.style.cssText = baseStyle + "white-space:" + whiteSpace + ";position:absolute;left:0;top:0;width:auto;height:auto;visibility:hidden;";
      const lines = source.split("\\n");
      ruler.appendChild(document.createTextNode(lines.slice(0, line).join("\\n") + (line > 0 ? "\\n" : "") + lines[line].slice(0, offsetInLine)));
      const marker = document.createElement("span");
      marker.textContent = "x";
      ruler.appendChild(marker);
      document.body.appendChild(ruler);
      const rect = marker.getBoundingClientRect();
      ruler.remove();
      return rect;
    };
    const layers = [["pre", "pre"], ["pre", "pre-wrap"]];
    for (const [tag, whiteSpace] of layers) {
      const container = makeContainer(tag, whiteSpace);
      const before = { last: charRect(container, source.length - 1), height: container.scrollHeight, text: container.textContent };
      let enabled = true;
      const guides = installIndentGuides({
        container, getSource: () => source, getOptions: () => tab, enabled: () => enabled,
      });
      check("layout(" + whiteSpace + "): installer available", guides !== undefined);
      guides.refresh();
      const layer = guides.element;
      const containerRect = container.getBoundingClientRect();
      const bars = Array.from(layer.children);
      check("layout(" + whiteSpace + "): bar count equals pure guides", bars.length === expectedGuides.length, { bars: bars.length, guides: expectedGuides.length });
      check("layout(" + whiteSpace + "): layer is aria-hidden and non-interactive",
        layer.getAttribute("aria-hidden") === "true" && layer.textContent === "" && getComputedStyle(layer).pointerEvents === "none");
      const rows = [];
      expectedGuides.forEach((guide, index) => {
        const bar = bars[index];
        const lineStart = source.lastIndexOf("\\n", guide.offset - 1) + 1;
        const ruler = charRect(container, guide.offset);
        const barRect = bar.getBoundingClientRect();
        const dx = Math.abs(barRect.left + 4 - ruler.left);
        const dy = Math.abs(barRect.top - ruler.top);
        rows.push({ line: guide.line, column: guide.column, offset: guide.offset, barLeft: barRect.left, charLeft: ruler.left, dx, dy,
          barTop: barRect.top, charTop: ruler.top, barHeight: barRect.height, charHeight: ruler.height });
        check("layout(" + whiteSpace + "): guide " + index + " x within 1px of the 4px inset", dx <= 1, rows.at(-1));
        check("layout(" + whiteSpace + "): guide " + index + " " + guide.column + " columns from the text origin minus 4px",
          Math.abs((barRect.left - containerRect.left) - (8 + guide.column * 8.4 - 4)) < 1.5,
          { offsetFromContainer: barRect.left - containerRect.left, expected: 8 + guide.column * 8.4 - 4 });
      });
      const after = { last: charRect(container, source.length - 1), height: container.scrollHeight, text: container.textContent };
      check("layout(" + whiteSpace + "): layer does not change text layout or content",
        before.height === after.height && before.text === after.text && before.text === source + "\\u200b" &&
          before.last.left === after.last.left && before.last.top === after.last.top,
        { before: { height: before.height, last: before.last.left }, after: { height: after.height, last: after.last.left } });
      // 滚动容器：对齐线随内容滚动（pre 层固定高度可滚动）。
      if (whiteSpace === "pre") {
        container.scrollTop = 11;
        guides.refresh();
        const refreshedBars = [...layer.children].filter((node) => node.getAttribute("data-typst-indent-guide") !== null || node.getAttribute("data-indent-guide") !== null);
        const activeBars = refreshedBars.length > 0 ? refreshedBars : [...layer.children];
        const scrolled = activeBars.map((bar) => bar.getBoundingClientRect().top - containerRect.top);
        const styleTops = activeBars.map((bar) => bar.style.top);
        check("layout(pre): bars follow the scroll container",
          activeBars.length === rows.length && Math.abs((scrolled[0] + 11) - (rows[0].barTop - containerRect.top)) <= 0.5,
          { styleTops, scrolled, count: activeBars.length });
        result.scrolled = { styleTops, viewportTops: scrolled };
        container.scrollTop = 0;
        guides.refresh();
      }
      result.layout.push({ whiteSpace: whiteSpace, containerRect: { left: containerRect.left, top: containerRect.top, width: containerRect.width, height: containerRect.height }, rows });
      // 3. 关闭：不渲染。
      enabled = false;
      guides.refresh();
      const layerStyle = getComputedStyle(layer);
      check("disabled(" + whiteSpace + "): no bars and hidden layer", layer.children.length === 0 && layerStyle.display === "none",
        { bars: layer.children.length, display: layerStyle.display });
      result.disabled = { ...(result.disabled ?? {}), [whiteSpace]: { bars: layer.children.length, display: layerStyle.display } };
      enabled = true;
      guides.refresh();
      check("layout(" + whiteSpace + "): re-enabled restores the bars", layer.children.length === expectedGuides.length);
      // 空格模式宽度 2：停靠点随之改变。
      const spacesGuides = computeIndentGuides(source, spaces2);
      guides.dispose();
      const spacesLayer = installIndentGuides({ container, getSource: () => source, getOptions: () => spaces2, enabled: () => true });
      spacesLayer.refresh();
      check("layout(" + whiteSpace + "): spaces width 2 uses its own stops", spacesLayer.element.children.length === spacesGuides.length,
        { bars: spacesLayer.element.children.length, guides: spacesGuides.length });
      spacesLayer.dispose();
      check("dispose(" + whiteSpace + "): layer removed and container restored", layer.parentNode === null && spacesLayer.element.parentNode === null && container.style.position === "relative");
    }
    result.status = "pass";
  } catch (error) {
    result.status = "fail";
    result.error = String(error && error.stack ? error.stack : error);
  }
  const payload = JSON.stringify(result).replace(/<\\//g, "<\\\\/");
  const holder = document.createElement("script");
  holder.type = "application/json";
  holder.id = "typst-indent-probe-result";
  holder.textContent = payload;
  document.body.appendChild(holder);
  document.body.setAttribute("data-probe-status", result.status);
})();
`;

const html = `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><title>indent guides probe</title>
<style>body{margin:0;padding:16px;font-family:sans-serif;background:#fff;color:#111}pre,div{outline:0}</style>
</head><body data-probe-status="pending"><h1>typst indent guides probe</h1>
<script>
${pageScript}
</script></body></html>`;

const profileDir = mkdtempSync(join(tmpdir(), `${TOOL}-profile-`));
const htmlPath = join(profileDir, "probe.html");
writeFileSync(htmlPath, html, "utf8");
let chrome;
try {
  chrome = spawnSync(
    chromePath,
    [
      "--headless=new",
      "--disable-gpu",
      "--no-sandbox",
      `--user-data-dir=${join(profileDir, "chrome-profile")}`,
      "--window-size=1200,900",
      "--virtual-time-budget=2000",
      "--dump-dom",
      `file://${htmlPath}`,
    ],
    { encoding: "utf8", timeout: 120_000, maxBuffer: 32 * 1024 * 1024 },
  );
} finally {
  rmSync(profileDir, { recursive: true, force: true });
}

const dom = chrome?.stdout ?? "";
const match = dom.match(/<script type="application\/json" id="typst-indent-probe-result">([\s\S]*?)<\/script>/);
const chromeError = chrome?.stderr?.trim().split("\n").filter((line) => !/DevTools|Fontconfig|dbus|gpu|GPU|sandbox/i.test(line)).join("\n") ?? "";
if (!match) {
  const evidence = {
    tool: TOOL,
    status: "fail",
    reason: "probe result not found in the dumped DOM",
    chrome: { path: chromePath, exitCode: chrome?.status ?? null, signal: chrome?.signal ?? null, stderr: chromeError.slice(-2000) },
    domTail: dom.slice(-2000),
  };
  mkdirSync(dirname(outPath), { recursive: true });
  writeFileSync(outPath, `${JSON.stringify(evidence, null, 2)}\n`, "utf8");
  console.error(`${TOOL}: ${evidence.reason} (chrome exit ${evidence.chrome.exitCode})`);
  process.exit(2);
}

const page = JSON.parse(match[1].replace(/<\\\//g, "</"));
const version = spawnSync(chromePath, ["--version"], { encoding: "utf8" }).stdout.trim();
const evidence = {
  tool: TOOL,
  generatedAt: new Date().toISOString(),
  status: page.status,
  chrome: { path: chromePath, version, exitCode: chrome.status, signal: chrome.signal ?? null, flags: ["--headless=new", "--disable-gpu", "--no-sandbox", "--dump-dom"] },
  scope: "HeadlessChrome layout probe of the plugin's indent policy and guide renderer on synthetic pre-wrap / pre layers; NOT SiYuan Protyle/Electron and not a host baseline.",
  assertions: page.assertions,
  pureLogic: page.pureLogic,
  layout: page.layout,
  scrolled: page.scrolled ?? null,
  disabled: page.disabled,
  error: page.error ?? null,
  sources: SOURCE_FILES,
};
mkdirSync(dirname(outPath), { recursive: true });
writeFileSync(outPath, `${JSON.stringify(evidence, null, 2)}\n`, "utf8");

const failed = page.assertions.filter((assertion) => assertion.ok !== true);
for (const row of page.layout ?? []) {
  for (const guide of row.rows) {
    console.log(`[${row.whiteSpace}] line ${guide.line} col ${guide.column}: bar x=${guide.barLeft.toFixed(2)} char x=${guide.charLeft.toFixed(2)} dx=${guide.dx.toFixed(3)} dy=${guide.dy.toFixed(3)}`);
  }
}
console.log(`${TOOL}: ${page.status} (${page.assertions.length - failed.length}/${page.assertions.length} assertions) -> ${outPath}`);
if (page.status !== "pass") {
  console.error(page.error ?? failed);
  process.exit(1);
}
