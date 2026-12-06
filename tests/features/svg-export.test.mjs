import assert from "node:assert/strict";
import test from "node:test";
import {
  buildExportSvg,
  exportFileName,
  ExportError,
  readIntrinsicSize,
  readThemeColors,
  resolveCssVariables,
} from "../../src/features/formula-export/svg-export.ts";

const base = '<svg viewBox="0 0 120 40" width="120" height="40"><path d="M0 0" fill="var(--b3-graph-doc-point)"/></svg>';
const colors = { "--b3-graph-doc-point": "#3b3b3b" };

test("CSS 变量解析：命中映射、使用 fallback、未知即报错", () => {
  assert.equal(resolveCssVariables("var(--b3-graph-doc-point)", colors), "#3b3b3b");
  assert.equal(resolveCssVariables("var(--nope, #fff)", colors), "#fff");
  assert.throws(() => resolveCssVariables("var(--nope)", colors), (error) => error instanceof ExportError && error.code === "unresolved-variable");
});

test("透明导出：默认不加背景，颜色变量已解析", () => {
  const svg = buildExportSvg(base, { colorMap: colors });
  assert.equal(svg.includes("<rect"), false, "默认透明不应插入背景矩形");
  assert.equal(svg.includes("var("), false, "导出结果不得残留 CSS 变量");
  assert.match(svg, /fill="#3b3b3b"/);
  assert.match(svg, /width="120px"/);
  assert.match(svg, /height="40px"/);
});

test("背景导出：插入最底层矩形且放在根元素之后", () => {
  const svg = buildExportSvg(base, { background: "#ffffff", colorMap: colors });
  assert.match(svg, /^<svg[^>]*><rect /);
  assert.match(svg, /fill="#ffffff"/);
});

test("倍率：width/height 按倍数放大，viewBox 保持不变", () => {
  const svg = buildExportSvg(base, { scale: 3, colorMap: colors });
  assert.match(svg, /width="360px"/);
  assert.match(svg, /height="120px"/);
  assert.match(svg, /viewBox="0 0 120 40"/);
});

test("外部引用一律拒绝（不静默清理）", () => {
  for (const bad of [
    '<svg viewBox="0 0 1 1"><image href="https://example.com/a.png"/></svg>',
    '<svg viewBox="0 0 1 1"><image href="data:image/png;base64,AAA"/></svg>',
    '<svg viewBox="0 0 1 1" style="background:url(https://x/y.png)"></svg>',
  ]) {
    assert.throws(() => buildExportSvg(bad, { colorMap: colors }), (error) => error.code === "external-reference", bad.slice(0, 40));
  }
  // data:image/png 也属于外部资源，但注释里说明我们只允许"非引用"的内容；
  // 本地引用（#id）是允许的。
  const internal = '<svg viewBox="0 0 1 1"><use href="#glyph"/></svg>';
  assert.doesNotThrow(() => buildExportSvg(internal, { colorMap: colors }));
});

test("非法输入：空、非 svg 根、倍率非正", () => {
  assert.throws(() => buildExportSvg("", {}), (error) => error.code === "empty-input");
  assert.throws(() => buildExportSvg("<div></div>", {}), (error) => error.code === "not-svg");
  assert.throws(() => buildExportSvg(base, { scale: 0, colorMap: colors }), (error) => error.code === "bad-scale");
});

test("尺寸推断：优先 viewBox，其次 width/height，都没有则报错", () => {
  assert.deepEqual(readIntrinsicSize("0 0 10 20", "999", "999"), { width: 10, height: 20 });
  assert.deepEqual(readIntrinsicSize(null, "12px", "34pt"), { width: 12, height: 34 });
  assert.throws(() => readIntrinsicSize(null, null, null), (error) => error.code === "missing-size");
});

test("文件名带内容摘要且扩展名正确", () => {
  const a = exportFileName("<svg/>", "svg");
  const b = exportFileName("<svg/>", "png");
  assert.match(a, /^typst-formula-[0-9a-f]{8}\.svg$/);
  assert.match(b, /^typst-formula-[0-9a-f]{8}\.png$/);
  assert.equal(a.slice(0, -4), b.slice(0, -4), "同一内容摘要一致");
  assert.notEqual(exportFileName("<svg><g/></svg>", "svg"), a, "不同内容摘要不同");
});

test("主题色读取：只取已知变量，缺失即跳过", () => {
  const map = readThemeColors((name) => (name === "--b3-graph-doc-point" ? " #123456 " : null));
  assert.deepEqual(map, { "--b3-graph-doc-point": "#123456" });
  assert.deepEqual(readThemeColors(() => null), {});
});
