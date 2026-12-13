import { replacePreviewOutput } from "./render-preview.ts";
/**
 * OPT-WIRE-01：轻量 Typst 数学路径的**呈现层**（与 fastpath 生成层分开）。
 *
 * 职责边界：
 * - 只负责把 `MathFastPathOutcome{kind:"rendered"}` 的 markup 安全地挂进**已有的** open shadow root；
 * - 只管引擎身份/呈现状态属性与 block 的 holder 类，不碰缓存、不碰调度、不碰宿主认领逻辑；
 * - 失败一律 fail-closed：任何净化/解析失败都返回 `ok:false`，由调用方继续走完整 Worker。
 *
 * 三条硬约束（来自 ARCHITECTURE-FREEZE §7/§9 与 SA-06 审计）：
 * 1. MathML 必须经 `sanitizeMathMlFragment` 重建后才允许进 DOM；这里**不接受**未净化 markup 直接挂载。
 * 2. 只写 open shadow root；不写 `window`、不改宿主 KaTeX、不用 `blob:`。
 * 3. 呈现属性只由本模块写，且都是纯数据（引擎名、布局状态），不含任何来自源文的内容。
 */

import {
  MathMlSanitizeError,
  sanitizeMathMlFragment,
  type MathMlDocumentLike,
} from "./fastpath/index.ts";
import {
  blockPresentationClassToken,
  blockPresentationRenderKeyAttribute,
  blockPresentationStateAttribute,
} from "./block-presentation.ts";

/** 标记该节点由那个轻量引擎产出；宿主/测试用它区分 SVG 与 MathML 输出。 */
export const lightMathEngineAttribute = "data-typst-engine";
export const lightMathEngineValue = "typlet";
/** `data-typst-layout` 的轻量状态：与 SVG 的 measured/skipped 并列但独立。 */
export const lightMathLayoutState = "mathml";
/** 缓存键身份后缀：`typlet@0.2.0` + `mathml`（架构冻结 §9）。 */
export const lightMathRenderKeySuffix = "|typlet@0.2.0|mathml";

/**
 * 字号基准：**13px**，不是 13pt。
 *
 * 依据（OPT-FID-02 实测）：生产 SVG 由 13pt 模板排版，但 typst.ts 渲染出的 SVG 里
 * **1 user unit = 1pt，且无单位 width/height 让浏览器按 1 unit = 1 CSS px 呈现**，
 * 因此该 SVG 在页面上的实际 em 基准是 **13px**，而不是 13pt（17.333px）。
 * 若这里写 `13pt`，轻量输出会比同位置的 SVG 整体大约 33%（FID-02 的"生产口径对照"列）。
 *
 * 常量而非读模板：呈现层不该反向解析 Typst 源文；模板的 `#set text(size: 13pt)`
 * 与这里的 `13px` 是**两个不同单位的意思**，改动任何一边都必须同步本注释。
 */
export const lightMathFontSize = "13px";

export function lightMathRenderKey(baseKey: string): string {
  return `${baseKey}${lightMathRenderKeySuffix}`;
}

// 用 kind 串字面量而不是布尔 ok 做判别：本仓 tsconfig 未开 strictNullChecks，
// 布尔字面量的联合在这里不会收窄。
export type LightMathMountResult =
  | { readonly kind: "mounted"; readonly math: Element }
  | { readonly kind: "failed"; readonly reason: "sanitize-failed" | "no-math"; readonly detail: string };

type LightPreviewRoot = {
  readonly ownerDocument: Document;
  readonly firstElementChild: Element | null;
  replaceChildren(...nodes: readonly Node[]): void;
};

type LightMathElement = {
  getAttribute(name: string): string | null;
  setAttribute(name: string, value: string): void;
  removeAttribute(name: string): void;
  readonly firstElementChild: Element | null;
  classList: { contains(token: string): boolean; add(token: string): void; remove(token: string): void };
};

function describeError(error: unknown): string {
  if (error instanceof MathMlSanitizeError) {
    return `${error.code}: ${error.message}`;
  }
  if (error instanceof Error) {
    return `${error.name}: ${error.message}`;
  }
  return String(error);
}

/**
 * 把 Typlet 的 MathML 挂进 shadow root。
 *
 * 净化在挂载**之前**完成：`sanitizeMathMlFragment` 会做预检、惰性解析、白名单重建、
 * 预算检查与序列化后复检；这里只负责把净化结果再解析一次并 `importNode` 进目标文档，
 * 取其中唯一的 `<math>` 作为输出（丢弃 Typlet 的 `<span class="typlet">` 外壳，
 * 避免把第三方包装类带进宿主 DOM）。
 *
 * 任何一步失败都不改动目标节点：只有全部成功后才 `replaceChildren`。
 */
export function mountLightMathMl(
  root: LightPreviewRoot,
  markup: string,
): LightMathMountResult {
  const ownerDocument = root.ownerDocument;
  let sanitized: string;
  try {
    sanitized = sanitizeMathMlFragment(ownerDocument as unknown as MathMlDocumentLike, markup).markup;
  } catch (error) {
    return { kind: "failed", reason: "sanitize-failed", detail: describeError(error) };
  }
  const template = ownerDocument.createElement("template");
  template.innerHTML = sanitized;
  const source = template.content.querySelector("math");
  if (source === null) {
    return { kind: "failed", reason: "no-math", detail: "sanitized markup has no <math> root" };
  }
  const imported = ownerDocument.importNode(source, true);
  // 对齐 Typst 模板的 em 基准；这是本模块自己的常量，不含任何源文内容。
  imported.style.fontSize = lightMathFontSize;
  replacePreviewOutput(root, imported);
  return { kind: "mounted", math: imported };
}

/**
 * 块级呈现：复用既有 `.katex-display` holder 类拿到与 KaTeX 块一致的居中/间距，
 * 把布局状态标成 `mathml`。
 *
 * 与 SVG 路径的区别：**不计算 svg 几何**。MathML 的尺寸由浏览器排版给出，
 * 硬塞 width/height 只会和字体度量打架；因此这里不写任何尺寸属性。
 */
export function presentLightBlockMath(element: LightMathElement, root: LightPreviewRoot): void {
  const holder = element.firstElementChild;
  if (holder !== null && holder !== undefined && !holder.classList.contains(blockPresentationClassToken)) {
    holder.classList.add(blockPresentationClassToken);
  }
  const math = root.firstElementChild;
  if (math !== null) {
    math.setAttribute("display", "block");
  }
  element.setAttribute(blockPresentationStateAttribute, lightMathLayoutState);
}

/** 标记引擎身份（block/inline 共用）。 */
export function markLightMathEngine(element: LightMathElement): void {
  element.setAttribute(lightMathEngineAttribute, lightMathEngineValue);
}

/**
 * 幂等判定：同一渲染键且引擎标记一致、shadow root 里确实有 `<math>` 时不再重挂。
 * 与 `shouldSkipBlockPresentation` 分开：后者只认 svg 首元素。
 */
export function shouldSkipLightMath(
  element: LightMathElement,
  key: string,
  root: { readonly firstElementChild: Element | null } | null,
): boolean {
  if (root === null) {
    return false;
  }
  if (element.getAttribute(blockPresentationRenderKeyAttribute) !== key) {
    return false;
  }
  if (element.getAttribute(lightMathEngineAttribute) !== lightMathEngineValue) {
    return false;
  }
  return root.firstElementChild?.tagName.toLowerCase() === "math";
}

/** 切回完整 Worker 或换引擎时的清理：只清本模块写的标记，不动物主的内容。 */
export function clearLightMathMarkers(element: LightMathElement): void {
  if (element.getAttribute(lightMathEngineAttribute) === lightMathEngineValue) {
    element.removeAttribute(lightMathEngineAttribute);
  }
  if (element.getAttribute(blockPresentationStateAttribute) === lightMathLayoutState) {
    element.removeAttribute(blockPresentationStateAttribute);
  }
  element.removeAttribute(blockPresentationRenderKeyAttribute);
}
