#!/usr/bin/env node
/**
 * 设置面板布局探针（#8）。
 *
 * 目的：用无头 Chrome 在 900 / 600 / 360 三种视口宽度下渲染与插件设置项同构的
 * HTML，实测：
 *   - 文档没有横向溢出；
 *   - 每个 `.typst-settings-control` 都在对话框内容区内；
 *   - 同一行按钮不重叠、不被压成 0 宽；
 *   - 说明文字/状态文字不因固定宽度被裁切；
 *   - ≤720px 时控件列改为纵向堆叠（b3 按钮占满行）。
 *
 * 边界：不是真实 SiYuan 设置窗口，只验证样式与结构；不断言字体/主题真实外观。
 * 证据写入 docs/engineering/evidence/UX-20261209/settings-layout.json。
 *
 * 用法：node scripts/test/settings-layout-probe.mjs [--chrome /path/to/chrome]
 */
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { typstSettingsStyles } from "../../src/features/settings/settings-layout.ts";

const TOOL = "settings-layout-probe";
const REPO = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..");
const EVIDENCE = join(REPO, "docs", "engineering", "evidence", "UX-20261209", "settings-layout.json");
const CANDIDATES = [
  process.env.CHROME_BIN,
  "/usr/bin/google-chrome",
  "/usr/bin/google-chrome-stable",
  "/usr/bin/chromium",
  "/usr/bin/chromium-browser",
].filter((value) => typeof value === "string" && value.length > 0);
const WIDTHS = [900, 600, 360];

const row = (title, description, control) => `
<div class="b3-label">
  <div class="b3-label__text"><strong>${title}</strong><div class="b3-label__desc">${description}</div></div>
  <span class="fn__space"></span>
  <div class="fn__size200">${control}</div>
</div>`;

const rows = [
  row("数学渲染档位", "katex-first：默认 KaTeX，文档加自定义属性才用 Typst；typst-first 相反。公式内容带反斜杠-t 前缀时始终用 Typst。",
    `<div class="typst-settings-control"><select class="b3-select"><option>katex-first（默认 KaTeX，按文档开启 Typst）</option><option>typst-first（默认 Typst，按文档退回 KaTeX）</option></select></div>`),
  row("全局预设", "Preamble 与宏定义会套用到所有未单独覆盖的公式；保存失败时保留原值。",
    `<div class="typst-settings-control"><textarea class="b3-text-field" rows="4">#set text(size: 13pt)</textarea><button class="b3-button b3-button--outline">保存全局预设</button><button class="b3-button b3-button--outline">导出预设备份</button><div role="status" class="typst-settings-status">已保存</div></div>`),
  row("导入字体", "只接受校验通过的 TTF；单个字体与总量都有体积预算。",
    `<div class="typst-settings-control"><input type="file" class="typst-settings-native" accept=".ttf"><button class="b3-button b3-button--outline">导入字体</button><div role="status" class="typst-settings-status">字体现状加载中…</div></div>`),
  row("安装 Universe 包（@preview）", "选择全局或粘贴目标文档 ID；远程必须 HTTPS，确认下载详情后才联网。",
    `<div class="typst-settings-control"><input class="b3-text-field" placeholder="包名"><input class="b3-text-field" placeholder="精确版本"><input class="b3-text-field" placeholder="归档地址"><input class="b3-text-field" placeholder="SHA-256"><select class="b3-select"><option>全局</option></select><button class="b3-button b3-button--outline">校验并安装</button><button class="b3-button b3-button--outline">安装本地归档</button><div role="status" class="typst-settings-status">尚未开始下载</div></div>`),
  row("公式历史记录", "按下面的频率为公式保存检查点；历史只存插件私有目录，可随时清空。",
    `<div class="typst-settings-control"><div class="typst-settings-summary">已存 12 个文档 / 240 条检查点 / 压缩后 3.2 MiB</div><button class="b3-button b3-button--outline">打开公式历史记录…</button><button class="b3-button b3-button--outline">清空全部历史…</button><div role="status" class="typst-settings-status">已清空</div></div>`),
  row("静态资产源", "公式编译器与字体等静态资源的来源。默认使用思源服务器同源目录；切换后需要重新加载页面。jsDelivr 选项仍在实验阶段。",
    `<div class="typst-settings-control"><select class="b3-select"><option>服务器（同源，推荐）</option><option>jsDelivr CDN（静态资产）</option></select><div role="status" class="typst-settings-status">已保存；重新加载页面后生效</div></div>`),
  row("导出格式", "公式块快捷操作里的“导出”可用格式；只选一种时按钮直接导出并显示该格式。",
    `<div class="typst-settings-control fn__flex-center fn__size200"><label><input type="checkbox">SVG</label><label><input type="checkbox" checked>PNG</label><label><input type="checkbox">WebP</label><div role="status" class="typst-settings-status">已保存</div></div>`),
  row("Enter 与 Shift+Enter", "默认 Enter 换行；选择“完成并离开输入框”后 Enter 提交公式，Shift+Enter 仍在框内换行。",
    `<div class="typst-settings-control"><select class="b3-select"><option>换行</option><option>完成并离开输入框</option></select><select class="b3-select"><option>下一行末尾</option><option>新建一行</option></select><div role="status" class="typst-settings-status">已保存</div></div>`),
];

const probeHtml = `<!doctype html>
<meta charset="utf-8">
<title>settings layout probe</title>
<style>
  body { margin: 0; font: 14px/1.5 sans-serif; background: #f5f5f5; }
  .b3-dialog { width: min(100vw, 920px); margin: 0 auto; }
  .b3-dialog__content { width: min(760px, calc(100vw - 32px)); margin: 12px auto; background: #fff;
    padding: 16px; box-sizing: border-box; }
  .b3-label { display: flex; gap: 8px; padding: 8px 0; border-bottom: 1px solid #eee; align-items: flex-start; }
  .b3-label__text { flex: 1 1 auto; min-width: 0; }
  .b3-label__desc { color: #666; font-size: 12px; }
  .fn__size200 { flex: 0 0 200px; min-width: 0; }
  .typst-settings-status { width: 100%; font-size: 12px; color: #666; }
  .typst-settings-control pre { margin: 0; font-size: 12px; }
  ${typstSettingsStyles}
</style>
<div class="b3-dialog"><div class="b3-dialog__content" id="content">
${rows.join("\n")}
</div></div>
<pre id="probe-result"></pre>
<script>
(() => {
  const content = document.getElementById("content");
  const contentRect = content.getBoundingClientRect();
  const labels = [...content.querySelectorAll(".b3-label")].map((label, index) => {
    const action = label.querySelector(".typst-settings-control");
    const text = label.querySelector(".b3-label__text");
    const actionRect = action.getBoundingClientRect();
    const textRect = text.getBoundingClientRect();
    const buttons = [...label.querySelectorAll("button")].map((button) => {
      const r = button.getBoundingClientRect();
      return { left: r.left, right: r.right, top: r.top, bottom: r.bottom, width: r.width, height: r.height };
    });
    let overlap = false;
    for (let i = 0; i < buttons.length; i++) for (let j = i + 1; j < buttons.length; j++) {
      const a = buttons[i], b = buttons[j];
      if (Math.min(a.right, b.right) - Math.max(a.left, b.left) > 0.5 &&
          Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 0.5) overlap = true;
    }
    return {
      index,
      actionRight: Math.round(actionRect.right * 10) / 10,
      actionWidth: Math.round(actionRect.width * 10) / 10,
      actionScrollWidth: action.scrollWidth,
      actionClientWidth: action.clientWidth,
      textRight: Math.round(textRect.right * 10) / 10,
      textOverflow: text.scrollWidth > text.clientWidth + 1,
      controlOverflow: action.scrollWidth > action.clientWidth + 1,
      buttons: buttons.map((button) => Math.round(button.width * 10) / 10),
      buttonOverlap: overlap,
      flexDirection: getComputedStyle(action).flexDirection,
      rightWithinContent: actionRect.right <= contentRect.right + 1,
    };
  });
  document.getElementById("probe-result").textContent = JSON.stringify({
    innerWidth: window.innerWidth,
    contentRight: Math.round(contentRect.right * 10) / 10,
    documentScrollWidth: document.documentElement.scrollWidth,
    documentClientWidth: document.documentElement.clientWidth,
    labels,
  });
})();
</script>`;

function chromePath() {
  for (const candidate of CANDIDATES) if (existsSync(candidate)) return candidate;
  throw new Error(`headless Chrome not found; tried: ${CANDIDATES.join(", ")} (set CHROME_BIN)`);
}

const wrapperHtml = (inner, width) => `<!doctype html>
<meta charset="utf-8">
<style>html,body{margin:0;background:#f5f5f5;} iframe{border:0;display:block;}</style>
<iframe id="frame" style="width:${width}px;height:900px"></iframe>
<pre id="probe-result"></pre>
<script id="probe-config" type="application/json">${JSON.stringify(inner).replace(/</g, "\\u003c")}</script>
<script>
(() => {
  const frame = document.getElementById("frame");
  frame.srcdoc = JSON.parse(document.getElementById("probe-config").textContent);
  frame.addEventListener("load", () => {
    try {
      const payload = frame.contentDocument.getElementById("probe-result").textContent;
      document.getElementById("probe-result").textContent = payload;
    } catch (error) {
      document.getElementById("probe-result").textContent = JSON.stringify({ error: String(error) });
    }
  });
})();
</script>`;

function run(chrome, htmlPath, width) {
  const out = execFileSync(chrome, [
    "--headless=new", "--disable-gpu", "--no-sandbox", "--allow-file-access-from-files",
    "--window-size=1000,1000", "--virtual-time-budget=3000", "--dump-dom",
    pathToFileURL(htmlPath).href,
  ], { encoding: "utf8", timeout: 60_000, maxBuffer: 8 * 1024 * 1024, stdio: ["ignore", "pipe", "pipe"] });
  const matches = [...out.matchAll(/<pre id="probe-result">([\s\S]*?)<\/pre>/g)];
  if (matches.length === 0) throw new Error("headless Chrome DOM did not contain probe-result");
  // The outer pre is the last one (iframe srcdoc markup is escaped into a script tag,
  // so its own pre is not part of the parsed outer DOM).
  const text = matches[matches.length - 1][1]
    .replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, "&");
  return JSON.parse(text);
}

const temp = mkdtempSync(join(tmpdir(), "typst-settings-layout-"));
/** @type {{width:number, innerWidth:number, ok:boolean, failures:string[], measured:unknown}[]} */
const cases = [];
try {
  const chrome = chromePath();
  for (const width of WIDTHS) {
    const htmlPath = join(temp, `probe-${width}.html`);
    writeFileSync(htmlPath, wrapperHtml(probeHtml, width), "utf8");
    const measured = run(chrome, htmlPath, width);
    const failures = [];
    if (measured.innerWidth !== width) failures.push(`innerWidth ${measured.innerWidth} != requested ${width}`);
    if (measured.documentScrollWidth > measured.innerWidth + 1) {
      failures.push(`document scrollWidth ${measured.documentScrollWidth} > innerWidth ${measured.innerWidth}`);
    }
    for (const label of measured.labels) {
      if (!label.rightWithinContent) failures.push(`row ${label.index}: control right ${label.actionRight} escapes content`);
      if (label.actionWidth <= 0) failures.push(`row ${label.index}: control has zero width`);
      if (label.controlOverflow) failures.push(`row ${label.index}: control scrollWidth ${label.actionScrollWidth} > clientWidth ${label.actionClientWidth}`);
      if (label.textOverflow) failures.push(`row ${label.index}: description overflows horizontally`);
      if (label.buttonOverlap) failures.push(`row ${label.index}: buttons overlap`);
      if (label.buttons.some((value) => value < 24)) failures.push(`row ${label.index}: a button is narrower than 24px`);
      if (width <= 720 && label.flexDirection !== "column") {
        failures.push(`row ${label.index}: narrow viewport must stack controls, got ${label.flexDirection}`);
      }
    }
    cases.push({ width, innerWidth: measured.innerWidth, ok: failures.length === 0, failures, measured });
  }
} finally {
  rmSync(temp, { recursive: true, force: true });
}

const evidence = {
  tool: TOOL,
  schema: "settings-layout/v1",
  generatedAt: new Date().toISOString(),
  source: "src/features/settings/settings-layout.ts",
  viewportWidths: WIDTHS,
  cases,
  ok: cases.every((item) => item.ok),
};
mkdirSync(dirname(EVIDENCE), { recursive: true });
writeFileSync(EVIDENCE, `${JSON.stringify(evidence, null, 2)}\n`, "utf8");
for (const item of cases) {
  console.log(`[${TOOL}] ${item.ok ? "ok" : "FAIL"} width=${item.width} inner=${item.innerWidth}${item.failures.length ? ` :: ${item.failures.join("; ")}` : ""}`);
}
console.log(`[${TOOL}] evidence: ${EVIDENCE}`);
process.exitCode = evidence.ok ? 0 : 1;
