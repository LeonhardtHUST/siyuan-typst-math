/**
 * E3-06『代码块与数学缓存/分页隔离』的判定层。
 *
 * 两条隔离必须能被断言，而不是靠"用了不同的键前缀"这种口头承诺：
 *   1. **缓存隔离**：代码块渲染键带独立命名空间，永远不等于任何数学键；
 *   2. **分页隔离**：代码块按文档模式编译（可能多页），数学按单图；两者的分页设置
 *      参与键，因此"把数学页宽改大"不会让代码块命中旧缓存，反之亦然。
 */

export type TypstBlockRenderOptions = {
  readonly source: string;
  /** 文档模式的分页设置（代码块走文档模式；数学没有这两项）。 */
  readonly pageWidthPt: number;
  readonly pageHeightPt: number | null;
  readonly themeVersion: string;
  readonly fontStack: readonly string[];
};

export const typstBlockKeyNamespace = "typst-block-render/v1";

/** 代码块的渲染键（独立命名空间 + 分页设置；与数学键结构不同，永不相等）。 */
export const typstBlockRenderKey = (options: TypstBlockRenderOptions): string => {
  const pagination = options.pageHeightPt === null ? `auto:${options.pageWidthPt}` : `${options.pageWidthPt}x${options.pageHeightPt}`;
  return [
    typstBlockKeyNamespace,
    `page=${pagination}`,
    `theme=${options.themeVersion}`,
    `fonts=${options.fontStack.join(",")}`,
    `src=${options.source}`,
  ].join("\u0001");
};

/** 断言用：是否为代码块键（数学键恒不满足）。 */
export const isTypstBlockRenderKey = (key: string): boolean =>
  typeof key === "string" && key.startsWith(`${typstBlockKeyNamespace}\u0001`);

/** 代码块导出文件名：与数学导出共用命名规则，但带 block 段以免混淆。 */
export const typstBlockExportFileName = (nodeId: string, extension: "svg" | "png"): string => {
  const safe = (typeof nodeId === "string" ? nodeId : "").replace(/[^A-Za-z0-9_-]/g, "").slice(0, 32) || "typst-block";
  return `typst-${safe}.${extension}`;
};
