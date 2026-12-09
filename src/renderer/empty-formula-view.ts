/**
 * 空公式/空渲染输出的占位视图（用户问题 #5）。
 *
 * 背景：空源或 `renderer page info must expose finite positive point sizes`
 * 会让完整编译器失败；旧路径把失败当基础设施错误并回退 KaTeX，宿主写入空
 * `.katex-display` 后公式块就"消失"了。这里提供一个不依赖编译器的行内占位：
 * 灰色圆角方块 `f_x` + 提示文字；它只是呈现层，不碰 data-content、不写缓存。
 */

export const emptyFormulaAttribute = "data-typst-empty-formula";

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
      ? "display:flex;align-items:center;justify-content:center;gap:.6em;min-height:2.4em;color:var(--typst-math-muted, var(--b3-theme-on-surface-light, #8a8f98));font-size:.95em;"
      : "display:inline-flex;align-items:center;gap:.6em;vertical-align:middle;color:var(--typst-math-muted, var(--b3-theme-on-surface-light, #8a8f98));font-size:.95em;line-height:1;",
  );
  const badge = documentRef.createElement("span");
  badge.setAttribute(
    "style",
    "display:inline-flex;align-items:center;justify-content:center;box-sizing:border-box;width:1.7em;height:1.7em;border:1px dashed var(--typst-math-muted, var(--b3-border-color, #d0d3d8));border-radius:5px;color:var(--typst-math-muted, var(--b3-theme-on-surface-light, #8a8f98));font-size:.9em;line-height:1;",
  );
  badge.textContent = "f_x";
  wrap.append(badge);
  if (isNonEmpty(labels.hint)) {
    const hint = documentRef.createElement("span");
    hint.setAttribute("style", "white-space:nowrap;");
    hint.textContent = labels.hint;
    wrap.append(hint);
  }
  target.replaceChildren(wrap);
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
