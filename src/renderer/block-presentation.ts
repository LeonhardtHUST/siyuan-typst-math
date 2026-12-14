import { replacePreviewOutput } from "./render-preview.ts";
import {
  defaultSvgLayoutUnitsPerEm,
  layoutBlockMathSvg,
  type SvgLayoutStatus,
  type SvgLayoutTarget,
} from "./svg-layout.ts";
import { SvgPresentationError, svgPresentationMarkerAttribute } from "./svg-presentation.ts";

export const blockPresentationThemeAttribute = "data-typst-theme";

export const blockPresentationStateAttribute = "data-typst-layout";

export const blockPresentationRenderKeyAttribute = "data-render-typst";
/** 编译期间标记：保留上一帧布局，但禁止 shouldSkip 把在途 request 当成已完成。 */
export const blockPresentationRenderingAttribute = "data-typst-rendering";

export const blockPresentationClassToken = "katex-display";
/**
 * 本插件给 holder 加上 katex-display 类的记录。宿主自己的 holder 通常没有这个类，
 * 卸载/清理时必须摘掉，否则停用插件后会留下外来样式（真实宿主实测：宿主原本是空
 * class，插件渲染后变成 katex-display 且无人回收）。只回收"我们自己加的那次"。
 */
const addedPresentationClassHolders = new WeakSet<object>();

export const blockPresentationSvgStyle = "margin: 0 auto;display:block;";

export const blockPresentationUnitsPerEm = defaultSvgLayoutUnitsPerEm;

export type BlockPresentationState = "measured" | "unmeasured" | "invalid" | "skipped" | "absent";

export type BlockPresentationWarning = {
  state: BlockPresentationState;
  reason: string | null;
};

export type BlockPresentationOptions = {
  raw: boolean;
  onWarning?: (warning: BlockPresentationWarning) => void;
};

export type BlockPresentationResult = {
  state: BlockPresentationState;
  layoutStatus: SvgLayoutStatus | null;
  layoutChanged: boolean;
  reason: string | null;
};

export type BlockPresentationElement = {
  firstElementChild: {
    classList: { add(token: string): void; remove(token: string): void; contains(token: string): boolean };
  } | null;
  getAttribute(name: string): string | null;
  setAttribute(name: string, value: string): void;
  removeAttribute(name: string): void;
};

export type BlockPresentationSvg = SvgLayoutTarget & {
  firstElementChild: unknown;
};

export type BlockPresentationShadowRoot = {
  firstElementChild: unknown;
};

export type BlockPresentationPreviewRoot = BlockPresentationShadowRoot & {
  replaceChildren(...nodes: Node[]): void;
};

type BlockPresentationStyleNode = {
  tagName: string;
  textContent: string | null;
  getAttribute(name: string): string | null;
  setAttribute(name: string, value: string): void;
};

function asBlockPresentationSvg(value: unknown): BlockPresentationSvg | null {
  if (value === null || value === undefined || typeof value !== "object") {
    return null;
  }
  const candidate = value as { tagName?: unknown } & Partial<SvgLayoutTarget>;
  if (typeof candidate.tagName !== "string" || candidate.tagName.toLowerCase() !== "svg") {
    return null;
  }
  if (
    typeof candidate.getAttribute !== "function" ||
    typeof candidate.setAttribute !== "function" ||
    typeof candidate.getBBox !== "function"
  ) {
    return null;
  }
  return candidate as BlockPresentationSvg;
}

function asBlockPresentationStyle(value: unknown): BlockPresentationStyleNode | null {
  if (value === null || value === undefined || typeof value !== "object") {
    return null;
  }
  const candidate = value as Partial<BlockPresentationStyleNode>;
  if (typeof candidate.tagName !== "string" || candidate.tagName.toLowerCase() !== "style") {
    return null;
  }
  if (
    typeof candidate.getAttribute !== "function" ||
    typeof candidate.setAttribute !== "function"
  ) {
    return null;
  }
  return candidate as BlockPresentationStyleNode;
}

export function applyBlockPresentationTheme(svg: BlockPresentationSvg): void {
  const style = asBlockPresentationStyle(svg.firstElementChild);
  if (style === null) {
    return;
  }
  const currentText = typeof style.textContent === "string" ? style.textContent : "";
  // 旧版本/旧缓存可能已标记 applied，但映射目标还是 --b3-graph-doc-point；
  // 仅看标记会跳过，导致 dark mode 仍是黑字。必须按“是否已映射到新变量”判断，
  // 并把旧的 doc-point 也重映射，插件热更新后无需等整页刷新。
  if (
    style.getAttribute(blockPresentationThemeAttribute) === "applied" &&
    currentText.includes("--typst-math-fill") &&
    currentText.includes("--typst-math-stroke") &&
    currentText.includes(".typst-text")
  ) {
    return;
  }
  let nextText = currentText
    .split("var(--glyph_fill)").join("var(--typst-math-fill)")
    .split("var(--glyph_stroke)").join("var(--typst-math-stroke)")
    .split("var(--b3-graph-doc-point)").join("var(--typst-math-fill)");
  // 0.1.6 及更早缓存只给 outline_glyph 上了色，正文的 .typst-text 仍带 fill="#000"。
  // 旧 SVG 没有 text 规则时补一条局部规则；新 sanitizer 已自带完整规则。
  if (
    nextText.includes("--typst-math-fill") &&
    nextText.includes("--typst-math-stroke") &&
    !nextText.includes(".typst-text")
  ) {
    nextText +=
      "svg .typst-text,svg .typst-text use" +
      "{fill:var(--glyph_fill,var(--typst-math-fill,currentColor))!important;stroke:none!important}" +
      "svg .typst-shape{stroke:var(--glyph_stroke,var(--typst-math-stroke,currentColor))!important}" +
      "svg .typst-shape[fill]:not([fill=\"none\"]){fill:var(--glyph_fill,var(--typst-math-fill,currentColor))!important}";
  }
  if (nextText !== currentText) style.textContent = nextText;
  style.setAttribute(blockPresentationThemeAttribute, "applied");
}

function applyBlockPresentationSize(svg: BlockPresentationSvg): void {
  const dataWidth = Number.parseFloat(svg.getAttribute("data-width") ?? "");
  const dataHeight = Number.parseFloat(svg.getAttribute("data-height") ?? "");
  svg.setAttribute("width", `${dataWidth / blockPresentationUnitsPerEm}em`);
  svg.setAttribute("style", blockPresentationSvgStyle);
  svg.setAttribute("height", `${dataHeight / blockPresentationUnitsPerEm}em`);
}

function toBlockPresentationState(status: SvgLayoutStatus): BlockPresentationState {
  if (status === "unmeasured" || status === "invalid" || status === "skipped") {
    return status;
  }
  return "measured";
}

const lastBlockPresentationWarning = new WeakMap<object, string>();
const pendingMeasurements = new WeakMap<BlockPresentationElement, {
  svg: BlockPresentationSvg;
  observer: ResizeObserver;
}>();

function cancelMeasurement(element: BlockPresentationElement): void {
  pendingMeasurements.get(element)?.observer.disconnect();
  pendingMeasurements.delete(element);
}

// Folded blocks, background tabs and detached previews may all have zero ink.
// Observe just the existing SVG, without remounting or compiling on every scan.
function waitForLayout(
  element: BlockPresentationElement,
  shadowRoot: BlockPresentationShadowRoot,
  svg: BlockPresentationSvg,
  options: BlockPresentationOptions,
): void {
  const target = svg as SVGSVGElement;
  const Observer = target.ownerDocument?.defaultView?.ResizeObserver;
  if (!Observer) return; // A later host scan can still retry.
  const holder = element.firstElementChild;
  const key = element.getAttribute(blockPresentationRenderKeyAttribute);
  const observer = new Observer(entries => {
    if (pendingMeasurements.get(element)?.observer !== observer) return;
    if (element.firstElementChild !== holder || shadowRoot.firstElementChild !== svg ||
        element.getAttribute(blockPresentationRenderKeyAttribute) !== key ||
        element.getAttribute(blockPresentationStateAttribute) !== "unmeasured") {
      cancelMeasurement(element);
      return;
    }
    if (!target.isConnected || !entries.some(({ contentRect }) => contentRect.width > 0 && contentRect.height > 0)) return;
    const layout = layoutBlockMathSvg(svg, { unitsPerEm: blockPresentationUnitsPerEm });
    if (layout.status === "unmeasured") return;
    cancelMeasurement(element);
    const state = toBlockPresentationState(layout.status);
    element.setAttribute(blockPresentationStateAttribute, state);
    if (state === "invalid") reportBlockPresentationWarning(element, options, state, layout.reason);
    else lastBlockPresentationWarning.delete(element);
  });
  observer.observe(target);
  pendingMeasurements.set(element, {svg, observer});
}

function reportBlockPresentationWarning(
  element: BlockPresentationElement,
  options: BlockPresentationOptions,
  state: BlockPresentationState,
  reason: string | null,
): void {
  const notify = options.onWarning;
  if (notify === undefined) {
    return;
  }
  const signature = `${state}:${reason ?? ""}`;
  if (lastBlockPresentationWarning.get(element) === signature) {
    return;
  }
  lastBlockPresentationWarning.set(element, signature);
  notify({ state, reason });
}

export function isBlockPresentationSettled(state: string | null): boolean {
  return state === "measured" || state === "skipped";
}

function isSafeBlockPreviewNode(value: unknown): value is Node {
  if (value === null || typeof value !== "object") {
    return false;
  }
  const candidate = value as { tagName?: unknown; getAttribute?: unknown };
  if (typeof candidate.tagName !== "string" || candidate.tagName.toLowerCase() !== "svg") {
    return false;
  }
  if (typeof candidate.getAttribute !== "function") {
    return false;
  }
  return candidate.getAttribute(svgPresentationMarkerAttribute) !== null;
}

export function guardBlockPresentationPreview(
  previewRoot: BlockPresentationPreviewRoot,
  previousPreview: unknown,
  presentation: BlockPresentationResult,
): void {
  if (presentation.state !== "invalid") {
    return;
  }
  if (isSafeBlockPreviewNode(previousPreview)) {
    replacePreviewOutput(previewRoot, previousPreview);
  } else {
    previewRoot.replaceChildren();
  }
  throw new SvgPresentationError(
    "invalid-geometry",
    presentation.reason ?? "block presentation layout is invalid",
  );
}

export function shouldSkipBlockPresentation(
  previous: {
    renderedKey: string | null; layoutState: string | null; hasShadowRoot: boolean; inFlight?: boolean;
    element?: BlockPresentationElement; svg?: unknown;
  },
  nextKey: string,
): boolean {
  if (previous.inFlight === true) {
    return false;
  }
  if (!previous.hasShadowRoot) {
    return false;
  }
  if (previous.renderedKey !== nextKey) {
    return false;
  }
  if (previous.layoutState === "unmeasured" && previous.element) {
    const pending = pendingMeasurements.get(previous.element);
    return pending !== undefined && pending.svg === previous.svg;
  }
  return isBlockPresentationSettled(previous.layoutState);
}

/** 清理本插件加在 holder 上的呈现类；宿主自己加过的类不受影响。 */
export function clearBlockPresentation(element: BlockPresentationElement): void {
  cancelMeasurement(element);
  element.removeAttribute(blockPresentationRenderingAttribute);
  const holder = element.firstElementChild;
  if (holder === null || holder === undefined) {
    return;
  }
  if (!addedPresentationClassHolders.has(holder)) {
    return;
  }
  addedPresentationClassHolders.delete(holder);
  holder.classList.remove(blockPresentationClassToken);
}

export function beginBlockPresentation(
  element: BlockPresentationElement,
  nextKey: string,
): void {
  cancelMeasurement(element);
  // 不在编译开始时摘掉 data-typst-layout：否则每次输入都会先退回宿主 62px
  // 默认高度、渲染完成再缩回 measured，公式块上下跳。保留上一帧状态，
  // 另设 in-flight 标记，让 shouldSkipBlockPresentation 知道新 key 尚未完成。
  if (element.getAttribute(blockPresentationStateAttribute) !== null) {
    element.setAttribute(blockPresentationRenderingAttribute, "1");
  }
  element.setAttribute(blockPresentationRenderKeyAttribute, nextKey);
}

export function presentBlockMath(
  element: BlockPresentationElement,
  shadowRoot: BlockPresentationShadowRoot,
  options: BlockPresentationOptions,
): BlockPresentationResult {
  cancelMeasurement(element);
  const svg = asBlockPresentationSvg(shadowRoot.firstElementChild);
  if (svg === null) {
    element.removeAttribute(blockPresentationStateAttribute);
    return {
      state: "absent",
      layoutStatus: null,
      layoutChanged: false,
      reason: "shadow root does not start with an svg element",
    };
  }
  const holder = element.firstElementChild;
  if (holder !== null && holder !== undefined && !holder.classList.contains(blockPresentationClassToken)) {
    holder.classList.add(blockPresentationClassToken);
    addedPresentationClassHolders.add(holder);
  }
  applyBlockPresentationTheme(svg);
  applyBlockPresentationSize(svg);
  if (options.raw) {
    element.removeAttribute(blockPresentationRenderingAttribute);
    element.setAttribute(blockPresentationStateAttribute, "skipped");
    lastBlockPresentationWarning.delete(element);
    return {
      state: "skipped",
      layoutStatus: null,
      layoutChanged: false,
      reason: "raw output keeps its deliberate crop",
    };
  }
  const layout = layoutBlockMathSvg(svg, {
    unitsPerEm: blockPresentationUnitsPerEm,
  });
  const state = toBlockPresentationState(layout.status);
  element.removeAttribute(blockPresentationRenderingAttribute);
  element.setAttribute(blockPresentationStateAttribute, state);
  if (state === "unmeasured") {
    waitForLayout(element, shadowRoot, svg, options);
  } else if (state === "measured" || state === "skipped") {
    lastBlockPresentationWarning.delete(element);
  } else {
    reportBlockPresentationWarning(element, options, state, layout.reason);
  }
  return {
    state,
    layoutStatus: layout.status,
    layoutChanged: layout.changed,
    reason: layout.reason,
  };
}
