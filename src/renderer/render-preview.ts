import type { RenderRequest } from "./render-requests.ts";

export type RenderPreviewDisplay = "block" | "inline";

const previewOwnerAttribute = "data-typst-preview";
const selectionSources = new WeakMap<Node, HTMLElement>();
const ownedPreviewParents = new WeakMap<Node, Element>();
/**
 * 接管前父节点原有的子节点。插件用自己的容器替换它们（宿主 KaTeX 等内容），
 * 清理时必须原位恢复：真实 SiYuan 的 Web 前端里没有可用的宿主重渲染钩子
 * （`window.Protyle` 不存在），不恢复就会在停用插件后留下空白公式。
 */
const displacedPreviewChildren = new WeakMap<Node, readonly Node[]>();
const retainedPreviewAnchors = new WeakMap<Node, ReadonlyMap<Node, Node>>();
/**
 * 恢复动作产生的一次性自有插入。用一次性集合而不是 ownedPreviewParents：
 * 恢复出来的是**宿主**节点，只应把这一次插入判为自有，之后宿主再改动同一父节点
 * 必须仍被观察器看到（否则会把宿主的重渲染一并吞掉）。
 */
const pendingOwnedAdditions = new WeakSet<Node>();
/**
 * 插件自己移除容器的**一次性**登记。不能把"移除任何本插件容器"都当作自有变更：
 * 宿主 `genRenderFrame`/innerHTML 重建同样会移除我们的容器，但它是**外部**改动，
 * 必须让观察器看到并重渲染，否则节点会停在"已认领但无输出"的空白态。
 */
const pendingOwnedRemovals = new WeakSet<Node>();

export type RenderPreviewOptions = {
  /**
   * 导出烘焙在主窗口的临时容器里渲染，元素允许 detached。
   * 只有宿主显式给出 surface === "export-bake" 时开启；其余表面仍要求活文档。
   */
  readonly allowDetached?: boolean;
  /** Keep the live host's caret boundaries and do not make the preview a desktop keyboard button. */
  readonly nativeCaret?: boolean;
  /** Bound to the original live native preview; never used for detached export. */
  readonly isProjectionCurrent?: () => boolean;
};

export function isOwnedPreviewMutation(mutation: MutationRecord): boolean {
  if (mutation.type !== "childList") {
    return false;
  }
  // Saving a neighbouring block can trigger a late native KaTeX pass. It
  // writes into our light DOM even while the shadow SVG is still valid.
  const source = selectionSources.get(mutation.target);
  if (source && mutation.target.parentNode === ownedPreviewParents.get(mutation.target)) {
    const container = mutation.target as HTMLElement;
    if (container.firstElementChild !== source || container.childNodes.length !== 1) {
      container.classList.remove("ft__error");
      container.replaceChildren(source);
    }
    return true;
  }
  const addedNodes = Array.from(mutation.addedNodes ?? []);
  const removedNodes = Array.from(mutation.removedNodes ?? []);
  // 自己插入/移除预览容器的 childList 变更不能再触发一次扫描；容器可能在
  // 清理后已经脱离，因此只认创建时登记的父节点，不要求仍相连。
  // 插入：要么是我们创建的容器，要么是"清理时把宿主内容放回去"的一次性插入。
  // 后者用一次性集合登记，避免把恢复出来的宿主节点永久标成自有——否则宿主随后
  // 对同一父节点的重渲染会被一并吞掉。
  const addedByPlugin = addedNodes.some(
    (node) =>
      ownedPreviewParents.get(node) === mutation.target
      || pendingOwnedAdditions.delete(node),
  );
  const removedByPlugin = removedNodes.some((node) => pendingOwnedRemovals.delete(node));
  return addedByPlugin || removedByPlugin;
}

/**
 * 在父节点的直接子元素里按属性找插件容器。
 * 不能用 firstElementChild：宿主可能在容器之前插入节点（例如游标/装饰 span），
 * 那时首个子元素不是容器，会误判成"还没有容器"并新建一个，旧容器随后会被
 * 当成宿主内容保存下来。
 */
function findPreviewContainer(
  element: HTMLElement,
  display: RenderPreviewDisplay,
): Element | null {
  const parent = display === "block" ? element.firstElementChild : element;
  if (parent === null || parent === undefined) {
    return null;
  }
  for (const child of Array.from(parent.children)) {
    if (child.getAttribute(previewOwnerAttribute) === display) {
      return child;
    }
  }
  return null;
}

export function renderPreviewRootOf(
  element: HTMLElement,
  display: RenderPreviewDisplay,
): ShadowRoot | null {
  return findPreviewContainer(element, display)?.shadowRoot ?? null;
}

/** 已提交的可视输出（svg 或诊断面板）；克隆节点没有 shadow root，会返回 null。 */
export function renderPreviewOutputOf(
  element: HTMLElement,
  display: RenderPreviewDisplay,
): Element | null {
  return renderPreviewRootOf(element, display)?.firstElementChild ?? null;
}

/**
 * 移除本插件挂在元素上的预览容器。只动 data-typst-preview 容器，不碰宿主的
 * data-render；宿主自己负责清认领标记。
 */
export function clearRenderPreview(
  element: HTMLElement,
  display: RenderPreviewDisplay,
): boolean {
  const parent = display === "block" ? element.firstElementChild : element;
  if (parent === null || parent === undefined) {
    return false;
  }
  const container = findPreviewContainer(element, display);
  if (container === null) {
    return false;
  }
  const displaced = displacedPreviewChildren.get(container);
  const anchors = retainedPreviewAnchors.get(container);
  pendingOwnedRemovals.add(container);
  container.remove();
  selectionSources.delete(container);
  displacedPreviewChildren.delete(container);
  retainedPreviewAnchors.delete(container);
  // 原位恢复被接管时挤掉的宿主内容；顺序保持接管前状态。
  if (displaced !== undefined && displaced.length > 0) {
    // 恢复本身也是一次 childList 变更；登记成自有变更，否则变更观察器会把这次
    // "把宿主内容放回去"当成新的宿主改动，触发一轮无意义的重扫甚至循环。
    for (const node of displaced) {
      pendingOwnedAdditions.add(node);
    }
    if (anchors === undefined) parent.append(...displaced);
    else for (const node of displaced) {
      const anchor = anchors.get(node);
      parent.insertBefore(node, anchor?.parentNode === parent ? anchor : null);
    }
  }
  return true;
}

// Selection.toString() only sees rendered text. Keep the Markdown in the light
// DOM for Range/cloneContents and project it after the visual output so that
// firstElementChild remains the SVG, MathML or diagnostic.
const selectionSlots = new WeakMap<object, HTMLSlotElement>();

// The source's line boxes have no geometric relationship to the formula.
// Paint the actual output, keeping transient styles outside the exported SVG.
// Display MathML fills the row, so highlight its contents instead of the row.
const selectionStyle = `
:host > math ::selection, :host > svg ::selection { background-color: transparent; color: currentColor; }
:host > svg:first-child, :host > math:first-child:not([display="block"]),
:host > math:first-child[display="block"] > * {
  background-color: var(--b3-theme-primary-light, rgba(66, 133, 244, .32));
}`;

export function observePreviewSelection(doc: Document): () => void {
  const active = new Map<HTMLSlotElement, HTMLStyleElement>();
  const update = () => {
    const selection = doc.getSelection();
    const selected = new Set<HTMLSlotElement>();
    if (selection && !selection.isCollapsed) {
      for (let i = 0; i < selection.rangeCount; i++) {
        const range = selection.getRangeAt(i);
        const ancestor = range.commonAncestorContainer;
        const scope = ancestor.nodeType === 1 ? ancestor as Element : ancestor.parentElement;
        if (!scope) continue;
        const source = scope.closest("[data-typst-source]");
        if (!source && ancestor.nodeType === 3) continue;
        for (const node of source ? [source] : scope.querySelectorAll("[data-typst-source]")) {
          const root = node.parentElement?.shadowRoot;
          const slot = root && selectionSlots.get(root);
          if (!slot || !range.intersectsNode(node)) continue;
          selected.add(slot);
          if (active.has(slot)) continue;
          // The slot survives redraws and its fallback is not part of the light DOM.
          const style = doc.createElement("style");
          style.textContent = selectionStyle;
          slot.append(style);
          active.set(slot, style);
        }
      }
    }
    for (const [slot, style] of active) {
      if (selected.has(slot)) continue;
      style.remove();
      active.delete(slot);
    }
  };
  doc.addEventListener("selectionchange", update);
  return () => {
    doc.removeEventListener("selectionchange", update);
    for (const style of active.values()) style.remove();
    active.clear();
  };
}

export function replacePreviewOutput(
  target: { replaceChildren(...nodes: Node[]): void },
  ...nodes: Node[]
): void {
  const slot = selectionSlots.get(target);
  if (slot && nodes.length) nodes.push(slot);
  target.replaceChildren(...nodes);
}

function syncSelectionSource(element: HTMLElement, container: Element, display: RenderPreviewDisplay): void {
  const source = element.getAttribute("data-content") ?? "";
  const text = display === "inline" ? `$${source}$` : `\n$$\n${source}\n$$\n`;
  const span = container.firstElementChild;
  if (span?.hasAttribute("data-typst-source") && span.textContent !== text) span.textContent = text;
}

function createPreviewContainer(
  element: HTMLElement,
  display: RenderPreviewDisplay,
  keyboardFocusable: boolean,
  nativeCaret: boolean,
  selectable: boolean,
): ShadowRoot | null {
  const existing = findPreviewContainer(element, display);
  if (existing?.shadowRoot) {
    if (selectable) syncSelectionSource(element, existing, display);
    return existing.shadowRoot;
  }
  const parent = display === "block" ? element.firstElementChild : element;
  if (parent === null) {
    return null;
  }
  const container = element.ownerDocument.createElement(display === "block" ? "div" : "span");
  container.setAttribute(previewOwnerAttribute, display);
  // 让公式可聚焦：宿主把块内容渲染成 contenteditable="false" 的 KaTeX 回退，
  // 用户点公式时 caret 落不到块里，Ctrl+Enter（依赖事件目标在块内）就永远不成立。
  // 加 tabindex 后点击即可聚焦宿主，键盘入口随之可用（E2-07「无鼠标」）。
  if (keyboardFocusable) {
    container.setAttribute("tabindex", "0");
    container.setAttribute("role", "button");
    container.setAttribute("aria-label", "Typst 公式（点击后按 Ctrl/Cmd+Enter 编辑）");
  }
  if (display === "inline") {
    container.setAttribute("class", "typst-display");
  } else if (nativeCaret) {
    container.setAttribute("contenteditable", "false");
  }
  const shadowRoot = container.attachShadow({ mode: "open" });
  if (selectable) {
    const span = element.ownerDocument.createElement("span");
    span.setAttribute("data-typst-source", "");
    span.setAttribute("aria-hidden", "true");
    // Never project arbitrary native text/error nodes alongside the formula.
    span.setAttribute("slot", "typst-selection");
    selectionSources.set(container, span);
    container.append(span);
    if (display === "block") container.setAttribute("contenteditable", "false");
    syncSelectionSource(element, container, display);
    const slot = element.ownerDocument.createElement("slot");
    slot.setAttribute("name", "typst-selection");
    selectionSlots.set(shadowRoot, slot);
  }
  ownedPreviewParents.set(container, parent);
  // 先记住将被挤掉的宿主内容，再接管；清理时据此恢复（见 displacedPreviewChildren）。
  // 快照只收宿主内容：任何带 data-typst-preview 的节点都是本插件的容器（包括宿主
  // 克隆出来的无 shadow 陈旧副本），恢复它们只会把插件痕迹写回 DOM。
  const children = Array.from(parent.childNodes);
  // Desktop focusBlock also relies on this cursor. Without it genRenderFrame
  // replaces the whole block preview with an empty span on the next focus.
  const keep = new Set(display === "block" || nativeCaret ? children.filter((node) => display === "block"
    ? node.nodeType === 1 && (node as Element).classList?.contains("protyle-cursor") === true
    : node.nodeType === 3 && /^[\u200B\uFEFF]+$/.test(node.textContent ?? "")) : []);
  const isPluginChild = (node: Node) => (node as Element).getAttribute?.(previewOwnerAttribute) != null;
  const displaced = children.filter((node) => !keep.has(node) && !isPluginChild(node));
  displacedPreviewChildren.set(container, displaced);
  if (keep.size === 0) parent.replaceChildren(container);
  else {
    const anchors = new Map<Node, Node>();
    let next: Node | undefined;
    for (const node of [...children].reverse()) {
      if (keep.has(node)) next = node;
      else if (next !== undefined) anchors.set(node, next);
    }
    retainedPreviewAnchors.set(container, anchors);
    // Never detach a retained cursor/boundary: moving it can invalidate the selection.
    const firstContent = children.find((node) => !keep.has(node));
    parent.insertBefore(container, firstContent ?? (display === "block" ? children[0] ?? null : null));
    for (const node of children) if (!keep.has(node)) parent.removeChild(node);
  }
  return shadowRoot;
}

export function ensureRenderPreview(
  element: HTMLElement,
  display: RenderPreviewDisplay,
  request: RenderRequest,
  options?: RenderPreviewOptions,
): ShadowRoot | null {
  if (!request.isCurrent() || request.signal.aborted) {
    return null;
  }
  const projection = options?.isProjectionCurrent;
  if (projection !== undefined) {
    if (!element.isConnected || !projection()) return null;
  } else if (options?.allowDetached !== true) {
    const root = element.closest(".protyle-wysiwyg");
    if (!element.isConnected || root === null || !root.isConnected) {
      return null;
    }
  }
  const nativeCaret = options?.allowDetached !== true && options?.nativeCaret === true;
  return createPreviewContainer(element, display, projection === undefined && !nativeCaret, nativeCaret,
    projection === undefined && options?.allowDetached !== true);
}


/**
 * 编辑期间宿主可能把公式内容重绘成 KaTeX（stock 3.8.10 实测），移除本插件的预览容器。
 * 这条路径只重建容器，不启动编译；调用方负责把上次成功的 SVG 重新挂回去。
 */
export function ensureEditingPreview(
  element: HTMLElement,
  display: RenderPreviewDisplay,
  nativeCaret = false,
): ShadowRoot | null {
  if (!element.isConnected) return null;
  const root = element.closest(".protyle-wysiwyg");
  if (root === null || !root.isConnected) return null;
  return createPreviewContainer(element, display, false, nativeCaret, true);
}
