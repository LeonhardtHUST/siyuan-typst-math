import { replacePreviewOutput } from "./render-preview.ts";
/**
 * 空公式/空渲染输出的占位视图（用户问题 #5）。
 *
 * 背景：空源或 `renderer page info must expose finite positive point sizes`
 * 会让完整编译器失败；旧路径把失败当基础设施错误并回退 KaTeX，宿主写入空
 * `.katex-display` 后公式块就"消失"了。这里提供一个不依赖编译器的行内占位：
 * 灰色圆角方块 `f_x` + 提示文字；它只是呈现层，不碰 data-content、不写缓存。
 */

export const emptyFormulaAttribute = "data-typst-empty-formula";

/** 13×13 Typst 渲染的 f_x SVG；常量只为占位，不参与用户公式编译。 */
const emptyFormulaGlyphMarkup = `<defs><path id="typst-placeholder-f" d="M 552 633 C 552 677 509 705 462 705 C 400 705 357 665 334 586 C 329 568 318 517 302 433 L 237 433 C 215 433 204 432 204 411 C 204 400 214 395 235 395 L 295 395 L 222 8 C 211 -49 201 -91 192 -119 C 180 -156 163 -175 141 -175 C 126 -175 114 -171 103 -164 C 135 -159 151 -140 151 -108 C 151 -82 138 -69 111 -69 C 77 -69 53 -99 53 -133 C 53 -177 94 -205 141 -205 C 166 -205 189 -195 208 -174 C 240 -141 265 -94 283 -31 C 294 8 304 46 311 84 L 369 395 L 451 395 C 474 395 484 396 484 419 C 484 428 474 433 454 433 L 377 433 C 383 474 411 625 420 644 C 430 665 444 675 462 675 C 477 675 490 671 501 664 C 470 657 454 639 454 608 C 454 582 467 569 494 569 C 528 569 552 599 552 633 Z "/><path id="typst-placeholder-x" d="M 583 365 C 583 416 531 441 477 441 C 432 441 395 419 367 375 C 343 419 303 441 248 441 C 211 441 172 425 133 392 C 92 358 71 323 71 287 C 71 276 78 270 91 270 C 102 270 109 276 114 289 C 132 343 181 406 245 406 C 282 406 300 386 300 345 C 300 332 293 298 280 243 L 246 109 C 237 71 200 25 157 25 C 140 25 125 28 113 35 C 133 44 151 66 151 89 C 151 113 132 130 108 130 C 74 130 48 100 48 66 C 48 16 101 -10 155 -10 C 201 -10 238 12 265 56 C 289 12 328 -10 383 -10 C 438 -10 482 12 516 56 C 545 95 560 125 560 144 C 560 155 554 161 541 161 C 530 161 522 154 518 141 C 501 88 450 25 387 25 C 350 25 331 45 331 85 C 331 100 348 175 382 308 C 399 373 429 406 474 406 L 483 405 C 495 405 507 402 518 397 C 493 386 481 368 481 342 C 481 318 500 301 524 301 C 558 301 583 331 583 365 Z "/></defs><g fill="currentColor"><g transform="translate(0,9.165) scale(0.013,-0.013)"><use href="#typst-placeholder-f"/></g><g transform="translate(6.370,12.376) scale(0.0091,-0.0091)"><use href="#typst-placeholder-x"/></g></g>`;


export type EmptyFormulaTarget = Pick<ShadowRoot, "ownerDocument" | "replaceChildren" | "firstElementChild">;

export type EmptyFormulaLabels = Readonly<{ hint: string }>;

const isNonEmpty = (value: string | null | undefined): value is string =>
  typeof value === "string" && value.trim().length > 0;

export function presentEmptyFormula(
  target: EmptyFormulaTarget,
  display: "block" | "inline",
  labels: EmptyFormulaLabels,
): void {
  const documentRef = target.ownerDocument;
  const wrap = documentRef.createElement(display === "block" ? "div" : "span");
  wrap.setAttribute(emptyFormulaAttribute, "1");
  wrap.setAttribute("role", "img");
  wrap.setAttribute(
    "aria-label",
    isNonEmpty(labels.hint) ? `f_x ${labels.hint}` : "f_x",
  );
  // 只用内联样式：行内保持 inline 格式上下文；块级居中但不额外占整行高度。
  wrap.setAttribute(
    "style",
    display === "block"
      ? "display:flex;align-items:center;justify-content:center;gap:.3em;width:100%;box-sizing:border-box;min-height:2.4em;color:var(--typst-math-muted, var(--b3-theme-on-surface-light, #8a8f98));font-size:.95em;"
      : "display:inline-flex;align-items:center;gap:.3em;vertical-align:middle;color:var(--typst-math-muted, var(--b3-theme-on-surface-light, #8a8f98));font-size:.95em;line-height:1;",
  );
  const badge = documentRef.createElement("span");
  badge.setAttribute(
    "style",
    "display:inline-flex;align-items:center;justify-content:center;box-sizing:border-box;width:1.7em;height:1.7em;border:1px solid var(--typst-math-muted, var(--b3-border-color, #d0d3d8));border-radius:5px;background:transparent;color:var(--typst-math-muted, var(--b3-theme-on-surface-light, #8a8f98));font-size:.9em;line-height:1;",
  );
  const createSvgElement = (tag: string): Element =>
    typeof documentRef.createElementNS === "function"
      ? documentRef.createElementNS("http://www.w3.org/2000/svg", tag)
      : documentRef.createElement(tag);
  const glyph = createSvgElement("svg");
  glyph.setAttribute("xmlns", "http://www.w3.org/2000/svg");
  glyph.setAttribute("viewBox", "0 0 13 13");
  glyph.setAttribute("aria-hidden", "true");
  glyph.setAttribute("style", "width:1.15em;height:1.15em;display:block;color:inherit;");
  glyph.setAttribute("focusable", "false");
  glyph.setAttribute("data-typst-empty-glyph", "1");
  // 真实 Typst 输出的 f/x 轮廓与变换；不是用系统字体拼字，缩放后仍是数学字形。
  glyph.innerHTML = emptyFormulaGlyphMarkup;
  badge.append(glyph);
  wrap.append(badge);
  if (isNonEmpty(labels.hint)) {
    const hint = documentRef.createElement("span");
    hint.setAttribute("style", "white-space:nowrap;");
    hint.textContent = labels.hint;
    wrap.append(hint);
  }
  replacePreviewOutput(target, wrap);
}

export function isEmptyFormulaView(node: Element | null | undefined): boolean {
  return node?.getAttribute?.(emptyFormulaAttribute) === "1";
}

/** 占位视图算作"已呈现输出"：避免同一键反复排队重试（挡住空白循环）。 */
export function hasRenderPreviewOutput(node: Element | null | undefined): boolean {
  if (node === null || node === undefined) return false;
  const tag = node.tagName?.toLowerCase?.();
  return tag === "svg" || isEmptyFormulaView(node) || node.getAttribute?.("data-typst-diagnostic") !== null;
}
