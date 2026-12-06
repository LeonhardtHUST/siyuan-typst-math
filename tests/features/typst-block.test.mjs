import assert from "node:assert/strict";
import test from "node:test";
import { detectTypstBlock } from "../../src/features/typst-block/detect.ts";
import {
  isTypstBlockRenderKey,
  typstBlockExportFileName,
  typstBlockRenderKey,
} from "../../src/features/typst-block/isolation.ts";

/** 按真机 DOM 形状构造替身：code-block > .protyle-action__language + .hljs */
const codeBlock = ({ language = "typst", code = "#let x = 1", nodeId = "n1", type = "NodeCodeBlock" } = {}) => ({
  tagName: "DIV",
  getAttribute: (name) => (name === "data-type" ? type : name === "data-node-id" ? nodeId : null),
  querySelector: (selector) =>
    selector === ".protyle-action__language" ? { textContent: language }
      : selector === ".hljs" ? { textContent: code }
        : null,
});

test("识别 typst 代码块并取出源码（语言来自 .protyle-action__language，源码来自 .hljs）", () => {
  const detected = detectTypstBlock(codeBlock());
  assert.equal(detected.ok, true);
  assert.equal(detected.source, "#let x = 1", "源码原样取出（替身里没有尾随换行）");
  assert.equal(detected.nodeId, "n1");
  // 语言标签大小写不敏感，typ/typst 都认
  assert.equal(detectTypstBlock(codeBlock({ language: "TYPST" })).ok, true);
  assert.equal(detectTypstBlock(codeBlock({ language: "typ" })).ok, true);
  // 尾部多个换行归一为一个（避免源码里带多余空行）
  assert.equal(detectTypstBlock(codeBlock({ code: "#let y = 2\n\n\n" })).source, "#let y = 2\n");
});

test("非 typst 语言、非代码块、空内容都明确拒绝（不误伤其它代码块）", () => {
  const rust = detectTypstBlock(codeBlock({ language: "rust" }));
  assert.equal(rust.ok, false);
  assert.equal(rust.reason, "not-typst-language");

  const math = detectTypstBlock({ ...codeBlock(), getAttribute: () => "NodeMathBlock" });
  assert.equal(math.reason, "not-code-block");

  const empty = detectTypstBlock(codeBlock({ code: "   \n" }));
  assert.equal(empty.ok, false);
  assert.equal(empty.reason, "empty-source");

  assert.equal(detectTypstBlock(null).reason, "not-code-block");
});

test("缓存隔离：代码块键带独立命名空间，数学键永不满足", () => {
  const key = typstBlockRenderKey({
    source: "x", pageWidthPt: 800, pageHeightPt: null, themeVersion: "t1", fontStack: ["A", "B"],
  });
  assert.equal(isTypstBlockRenderKey(key), true);
  // 典型数学键（compile-context 结构）不应被识别为代码块键
  assert.equal(isTypstBlockRenderKey("typst-compile-context/v1|block|..."), false);
  assert.equal(isTypstBlockRenderKey(""), false);
});

test("分页隔离：页宽/页高/主题/字体栈任一变化都会改变键", () => {
  const base = { source: "x", pageWidthPt: 800, pageHeightPt: null, themeVersion: "t1", fontStack: ["A"] };
  const key = typstBlockRenderKey(base);
  assert.notEqual(typstBlockRenderKey({ ...base, pageWidthPt: 900 }), key, "页宽必须进键");
  assert.notEqual(typstBlockRenderKey({ ...base, pageHeightPt: 600 }), key, "页高必须进键（null→固定页高也是变化）");
  assert.notEqual(typstBlockRenderKey({ ...base, themeVersion: "t2" }), key);
  assert.notEqual(typstBlockRenderKey({ ...base, fontStack: ["B"] }), key);
  assert.equal(typstBlockRenderKey({ ...base }), key, "同样输入必须稳定");
});

test("导出文件名：带 block 段、过滤危险字符、空 id 有兜底", () => {
  assert.equal(typstBlockExportFileName("20261127114812-852w6ku", "svg"), "typst-20261127114812-852w6ku.svg");
  assert.equal(typstBlockExportFileName("../../etc/passwd", "png"), "typst-etcpasswd.png", "只保留字母数字下划线连字符");
  assert.equal(typstBlockExportFileName("", "svg"), "typst-typst-block.svg");
});

test("预览请求：自带页面设置、宽高合法化、userOffset 指向用户源码", async () => {
  const { buildTypstBlockPreviewRequest, typstBlockPageMarginPt } = await import("../../src/features/typst-block/preview.ts");
  const request = buildTypstBlockPreviewRequest({
    source: "#let x = 1\n#x\n",
    pageWidthPt: 640,
    themeVersion: "t1",
    fontStack: ["A"],
  });
  assert.match(request.documentSource, /^#set page\(width: 640pt, height: auto, margin: \d+pt\)\n/, "必须以页面设置开头");
  assert.equal(request.documentSource.slice(request.userOffset), "#let x = 1\n#x\n", "userOffset 必须正好指向用户源码");
  assert.equal(request.documentSource.includes(`margin: ${typstBlockPageMarginPt}pt`), true);

  // 非法宽度回落到默认 720，不会生成 width: 0pt 这种非法页面
  const fallback = buildTypstBlockPreviewRequest({ source: "x", pageWidthPt: Number.NaN, themeVersion: "t1", fontStack: [] });
  assert.match(fallback.documentSource, /width: 720pt/);
  assert.equal((await import("../../src/features/typst-block/isolation.ts")).isTypstBlockRenderKey(fallback.renderKey), true);
});

test("源/预览切换：两态互转，非法值回落 source", async () => {
  const { normalizeTypstBlockView, toggleTypstBlockView } = await import("../../src/features/typst-block/preview.ts");
  assert.equal(normalizeTypstBlockView("preview"), "preview");
  assert.equal(normalizeTypstBlockView("bogus"), "source");
  assert.equal(normalizeTypstBlockView(null), "source");
  assert.equal(toggleTypstBlockView("source"), "preview");
  assert.equal(toggleTypstBlockView("preview"), "source");
});

test("固定页高才可能多页：auto 与固定值生成不同的页面设置与键", async () => {
  const { buildTypstBlockPreviewRequest } = await import("../../src/features/typst-block/preview.ts");
  const auto = buildTypstBlockPreviewRequest({ source: "x", pageWidthPt: 720, pageHeightPt: null, themeVersion: "t", fontStack: [] });
  assert.match(auto.documentSource, /height: auto/);

  const fixed = buildTypstBlockPreviewRequest({ source: "x", pageWidthPt: 720, pageHeightPt: 200, themeVersion: "t", fontStack: [] });
  assert.match(fixed.documentSource, /height: 200pt/);
  assert.notEqual(fixed.renderKey, auto.renderKey, "页高变化必须改变渲染键（分页隔离）");

  // 非法页高回落到 auto，而不是生成 height: NaNpt
  const bogus = buildTypstBlockPreviewRequest({ source: "x", pageWidthPt: 720, pageHeightPt: Number.NaN, themeVersion: "t", fontStack: [] });
  assert.match(bogus.documentSource, /height: auto/);
});
