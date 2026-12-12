/**
 * WP-B R6：缩进对齐线。
 *
 * 纯逻辑 `computeIndentGuides` 只看源码；`installIndentGuides` 把它画到一个「镜像层」上
 * （宿主原生编辑器的 `<pre>` 覆盖层、草稿对话框的 `__ink`）。对齐线不靠猜字宽：
 * 用 DOM Range 量取目标字符的实际矩形，所以比例字体、CJK、`tab-size` 与软换行都成立。
 *
 * 辅助层 `aria-hidden`、`pointer-events:none`、不含任何文本，因此不进入复制/无障碍树。
 * 测量失败（没有 Range、矩形为 0、元素未布局）时静默不画，绝不抛出。
 */
import {
  nextTabStop,
  normalizeIndentOptions,
  type IndentOptions,
} from "./indent-policy.ts";

export type { IndentOptions } from "./indent-policy.ts";

/** 一条对齐线：第 `line` 行（从 0 起）、视觉列 `column`、该列字符在源码中的偏移 `offset`。 */
export type IndentGuide = Readonly<{
  line: number;
  column: number;
  offset: number;
}>;

/** 最多分析的行数与最多绘制的对齐线条数，避免长文档拖慢输入。 */
export const maxIndentGuideLines = 200;
export const maxIndentGuides = 400;

const isIndentChar = (char: string): boolean => char === " " || char === "\t";

/**
 * 计算缩进对齐线：每行行首空白每越过一个完整的制表位（tab stop）记一条。
 * - 制表符按 `width` 展开，空格按 1 列计，混用同样成立；
 * - 跳过纯空白行；
 * - 最多分析前 200 行、最多返回 400 条。
 */
export function computeIndentGuides(
  source: string,
  options: Partial<IndentOptions> | null | undefined,
): IndentGuide[] {
  const guides: IndentGuide[] = [];
  if (typeof source !== "string" || source.length === 0) {
    return guides;
  }
  const { width } = normalizeIndentOptions(options);
  const lines = source.split("\n");
  const count = Math.min(lines.length, maxIndentGuideLines);
  let lineStart = 0;
  for (let line = 0; line < count; line += 1) {
    const text = lines[line];
    if (text.trim() === "") {
      lineStart += text.length + 1;
      continue;
    }
    let column = 0;
    let index = 0;
    while (index < text.length && isIndentChar(text[index])) {
      column = text[index] === "\t" ? nextTabStop(column, width) : column + 1;
      index += 1;
      if (column % width === 0) {
        guides.push({ line, column, offset: lineStart + index });
        if (guides.length >= maxIndentGuides) {
          return guides;
        }
      }
    }
    lineStart += text.length + 1;
  }
  return guides;
}

export type IndentGuidesOptions = Readonly<{
  /** 镜像层：其中的文本节点必须与 `getSource()` 的偏移一一对应。 */
  container: HTMLElement;
  getSource: () => string;
  getOptions: () => Partial<IndentOptions>;
  enabled: () => boolean;
  offset?: () => number;
  /** 镜像层末尾可能附加、但源码里没有的占位字符（默认零宽空格），量取时跳过。 */
  sentinel?: string;
}>;

export type IndentGuides = Readonly<{
  /** 立即重算并绘制。 */
  refresh: () => void;
  /** 合并到下一帧重算（没有 requestAnimationFrame 时立即执行）。 */
  requestRefresh: () => void;
  dispose: () => void;
  readonly element: HTMLElement;
}>;

const layerAttribute = "data-typst-indent-guides";
const guideAttribute = "data-typst-indent-guide";

type TextSpan = Readonly<{ node: Text; start: number; end: number }>;

const collectTextSpans = (root: Node, skip: Node, sentinel: string): TextSpan[] => {
  const nodes: Text[] = [];
  const visit = (node: Node): void => {
    if (node === skip) {
      return;
    }
    if (node.nodeType === 3) {
      const text = node as Text;
      const data = text.data ?? "";
      if (sentinel !== "" && data !== "" && [...data].every((char) => sentinel.includes(char))) {
        return;
      }
      nodes.push(text);
      return;
    }
    for (let index = 0; index < node.childNodes.length; index += 1) {
      const child = node.childNodes[index];
      if (child) {
        visit(child);
      }
    }
  };
  visit(root);
  const spans: TextSpan[] = [];
  let offset = 0;
  for (const node of nodes) {
    const start = offset;
    offset += (node.data ?? "").length;
    spans.push({ node, start, end: offset });
  }
  return spans;
};

const spanAt = (spans: readonly TextSpan[], offset: number): TextSpan | null => {
  let low = 0;
  let high = spans.length - 1;
  while (low <= high) {
    const middle = (low + high) >> 1;
    const span = spans[middle];
    if (span === undefined || offset < span.start) {
      high = middle - 1;
    } else if (offset >= span.end) {
      low = middle + 1;
    } else {
      return span;
    }
  }
  return null;
};

type Rect = Readonly<{ left: number; top: number; width: number; height: number }>;

const isRect = (rect: unknown): rect is Rect =>
  typeof rect === "object" &&
  rect !== null &&
  Number.isFinite((rect as Rect).left) &&
  Number.isFinite((rect as Rect).top) &&
  Number.isFinite((rect as Rect).width) &&
  Number.isFinite((rect as Rect).height);

const styleOf = (element: HTMLElement): CSSStyleDeclaration | null => {
  const style = element?.style as CSSStyleDeclaration | undefined;
  return style && typeof style.setProperty === "function" ? style : null;
};

/**
 * 在镜像层内安装对齐线辅助层。DOM 替身或缺少 Range 的旧宿主上返回 undefined。
 */
export function installIndentGuides(
  options: IndentGuidesOptions,
): IndentGuides | undefined {
  const container = options.container as HTMLElement | null | undefined;
  const doc = container?.ownerDocument as Document | null | undefined;
  const view = doc?.defaultView as (Window & typeof globalThis) | null | undefined;
  if (
    !container ||
    !doc ||
    typeof doc.createElement !== "function" ||
    typeof doc.createRange !== "function" ||
    typeof container.appendChild !== "function" ||
    typeof container.removeChild !== "function"
  ) {
    return undefined;
  }

  const sentinel = options.sentinel ?? "\u200b";
  const layer = doc.createElement("div") as HTMLElement;
  layer.setAttribute?.(layerAttribute, "");
  layer.setAttribute?.("aria-hidden", "true");
  const layerStyle = styleOf(layer);
  layerStyle?.setProperty("position", "absolute");
  layerStyle?.setProperty("top", "0");
  layerStyle?.setProperty("left", "0");
  layerStyle?.setProperty("width", "0");
  layerStyle?.setProperty("height", "0");
  layerStyle?.setProperty("pointer-events", "none");
  layerStyle?.setProperty("user-select", "none");
  layerStyle?.setProperty("display", "none");
  // 竖线绝对定位需要最近的定位祖先；镜像层若未定位则就地提升为 relative（布局不变）。
  let previousPosition: string | null = null;
  try {
    const computed =
      view && typeof view.getComputedStyle === "function"
        ? view.getComputedStyle(container)
        : null;
    if (computed?.getPropertyValue("position") === "static") {
      const containerStyle = styleOf(container);
      previousPosition = containerStyle?.getPropertyValue("position") ?? "";
      containerStyle?.setProperty("position", "relative");
    }
  } catch {
    previousPosition = null;
  }
  container.appendChild(layer);

  let disposed = false;
  let frame: number | null = null;
  const requestFrame =
    view && typeof view.requestAnimationFrame === "function"
      ? view.requestAnimationFrame.bind(view)
      : null;
  const cancelFrame =
    view && typeof view.cancelAnimationFrame === "function"
      ? view.cancelAnimationFrame.bind(view)
      : null;

  const clearGuides = (): void => {
    while (layer.firstChild) {
      layer.removeChild(layer.firstChild);
    }
  };

  const forcedColors = (): boolean => {
    try {
      const query =
        view && typeof view.matchMedia === "function"
          ? view.matchMedia("(forced-colors: active)")
          : null;
      return query?.matches === true;
    } catch {
      return false;
    }
  };

  const paint = (): void => {
    frame = null;
    if (disposed) {
      return;
    }
    clearGuides();
    let enabled = false;
    try {
      enabled = options.enabled() === true;
    } catch {
      enabled = false;
    }
    if (!enabled || container.isConnected === false || forcedColors()) {
      layerStyle?.setProperty("display", "none");
      return;
    }
    let source = "";
    let offset = 4;
    let indentOptions: Partial<IndentOptions> | null | undefined;
    try {
      source = options.getSource();
      const requested = options.offset?.();
      if (requested !== undefined && Number.isFinite(requested)) offset = Math.min(6, Math.max(2, requested));
      indentOptions = options.getOptions();
    } catch {
      layerStyle?.setProperty("display", "none");
      return;
    }
    const guides = computeIndentGuides(
      typeof source === "string" ? source : "",
      indentOptions,
    );
    if (guides.length === 0) {
      layerStyle?.setProperty("display", "none");
      return;
    }
    layerStyle?.setProperty("display", "block");
    const containerRect = isRect(container.getBoundingClientRect?.())
      ? (container.getBoundingClientRect() as Rect)
      : null;
    if (!containerRect) {
      return;
    }
    const clientLeft = Number(container.clientLeft) || 0;
    const clientTop = Number(container.clientTop) || 0;
    const scrollLeft = Number(container.scrollLeft) || 0;
    const scrollTop = Number(container.scrollTop) || 0;
    const spans = collectTextSpans(container, layer, sentinel);
    let range: Range | null = null;
    try {
      range = doc.createRange();
    } catch {
      range = null;
    }
    if (!range) {
      return;
    }
    for (const guide of guides) {
      const span = spanAt(spans, guide.offset);
      if (!span || guide.offset + 1 > span.end) {
        continue;
      }
      const local = guide.offset - span.start;
      let rect: Rect | null = null;
      try {
        range.setStart(span.node, local);
        range.setEnd(span.node, local + 1);
        const charRect = range.getBoundingClientRect() as unknown;
        if (isRect(charRect) && charRect.width > 0 && charRect.height > 0) {
          rect = charRect;
        } else {
          // 个别引擎不返回制表符等字符的区间矩形，退用折叠区间的插入点。
          range.collapse(true);
          const caretRect = range.getBoundingClientRect() as unknown;
          rect = isRect(caretRect) && caretRect.height > 0 ? caretRect : null;
        }
      } catch {
        rect = null;
      }
      if (!rect) {
        continue;
      }
      const bar = doc.createElement("div") as HTMLElement;
      bar.setAttribute?.(guideAttribute, String(guide.column));
      const barStyle = styleOf(bar);
      barStyle?.setProperty("position", "absolute");
      barStyle?.setProperty(
        "left",
        `${rect.left - containerRect.left - clientLeft + scrollLeft - offset}px`,
      );
      barStyle?.setProperty(
        "top",
        `${rect.top - containerRect.top - clientTop + scrollTop}px`,
      );
      barStyle?.setProperty("width", "1px");
      barStyle?.setProperty("height", `${rect.height}px`);
      barStyle?.setProperty(
        "background-color",
        "color-mix(in srgb, var(--b3-theme-on-surface, #57606a) 38%, transparent)",
      );
      barStyle?.setProperty("pointer-events", "none");
      layer.appendChild(bar);
    }
  };

  return {
    element: layer,
    refresh: () => {
      if (disposed) {
        return;
      }
      if (frame !== null && cancelFrame) {
        cancelFrame(frame);
      }
      frame = null;
      paint();
    },
    requestRefresh: () => {
      if (disposed || frame !== null) {
        return;
      }
      if (!requestFrame) {
        paint();
        return;
      }
      frame = requestFrame(() => paint());
    },
    dispose: () => {
      if (disposed) {
        return;
      }
      disposed = true;
      if (frame !== null && cancelFrame) {
        cancelFrame(frame);
      }
      frame = null;
      clearGuides();
      if (layer.parentNode) {
        layer.parentNode.removeChild(layer);
      }
      if (previousPosition !== null) {
        const containerStyle = styleOf(container);
        if (previousPosition === "") {
          containerStyle?.removeProperty("position");
        } else {
          containerStyle?.setProperty("position", previousPosition);
        }
      }
    },
  };
}
