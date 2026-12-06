/**
 * E3-06 代码块预览：把块内源码包成**独立文档**去编译，并给出与其他渲染互不干扰的键。
 *
 * 为什么自己包一层 `#set page(...)`：
 *   - 代码块是完整 Typst 文档（不是数学片段），必须自己定页面尺寸与边距；
 *   - 我们用 `height: auto` 让单页按内容高度展开，这样常见的代码块都能一次编译出图。
 *
 * **已知边界（写在代码里，避免误解）**：worker 目前对 `pages.length !== 1` 直接返回
 * `unsupported-multipage`，所以这里强制单页（自动高度）；真正的多页预览需要放开 worker 的那条限制。
 */

import { typstBlockRenderKey, type TypstBlockRenderOptions } from "./isolation.ts";

export type TypstBlockPreviewOptions = {
  readonly source: string;
  /** 页面宽度（pt）。代码块宽度通常跟随容器，先给固定值，后续可接容器测量。 */
  readonly pageWidthPt: number;
  /**
   * 页面高度（pt）：`null` = 按内容展开。显式分页仍可生成多页。
   * SVG 预览不支持多页，Worker 返回结构化错误而不是截取第一页。
   */
  readonly pageHeightPt?: number | null;
  readonly themeVersion: string;
  readonly fontStack: readonly string[];
};

export type TypstBlockPreviewRequest = {
  /** 交给 worker 的完整文档源码。 */
  readonly documentSource: string;
  /** 代码块专属渲染键（与数学键不同命名空间）。 */
  readonly renderKey: string;
  /** 供诊断定位的偏移：用户源码在 documentSource 中的起始下标。 */
  readonly userOffset: number;
};

/** 边距（pt）：与数学块的 0 边距不同，代码块需要一点呼吸空间。 */
export const typstBlockPageMarginPt = 8;

/**
 * 构造代码块预览请求。
 * 前缀只放页面设置（**不放字体规则**：字体由 worker 侧统一装，避免与数学模板重复定义）。
 */
export const buildTypstBlockPreviewRequest = (options: TypstBlockPreviewOptions): TypstBlockPreviewRequest => {
  const width = Number.isFinite(options.pageWidthPt) && options.pageWidthPt > 0 ? Math.round(options.pageWidthPt) : 720;
  const margin = typstBlockPageMarginPt;
  const height = typeof options.pageHeightPt === "number" && Number.isFinite(options.pageHeightPt) && options.pageHeightPt > 0
    ? `${Math.round(options.pageHeightPt)}pt`
    : "auto";
  const prefix = `#set page(width: ${width}pt, height: ${height}, margin: ${margin}pt)\n`;
  const documentSource = `${prefix}${options.source}`;
  const keyOptions: TypstBlockRenderOptions = {
    source: options.source,
    pageWidthPt: width,
    pageHeightPt: typeof options.pageHeightPt === "number" && Number.isFinite(options.pageHeightPt) && options.pageHeightPt > 0
      ? Math.round(options.pageHeightPt)
      : null,
    themeVersion: options.themeVersion,
    fontStack: options.fontStack,
  };
  return {
    documentSource,
    renderKey: typstBlockRenderKey(keyOptions),
    userOffset: prefix.length,
  };
};

/** 源/预览切换的状态机：只允许两种取值，非法值回落到 source。 */
export type TypstBlockView = "source" | "preview";

export const typstBlockViewAttribute = "data-typst-block-view";

export const normalizeTypstBlockView = (value: string | null | undefined): TypstBlockView =>
  value === "preview" ? "preview" : "source";

/** 点击语言标签时的下一个状态（source ⇄ preview）。 */
export const toggleTypstBlockView = (current: TypstBlockView): TypstBlockView =>
  current === "preview" ? "source" : "preview";
