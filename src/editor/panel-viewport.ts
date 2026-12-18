import { animatePanelLayout } from "./panel-motion.ts";

type Bounds = Pick<DOMRect, "left" | "top" | "right" | "bottom" | "width" | "height">;
type Widget = "find" | "history" | "numbering" | "completion" | "picker";
type Point = { left: number; top: number };
type Popup = { element: HTMLElement; kind: Widget; anchor?: HTMLElement | null; dragged?: Point; slot?: number; motion?: Animation };

const clamp = (n: number, min: number, max: number) => Math.max(min, Math.min(n, max));
const records = new WeakMap<Element, {
  refresh: () => void;
  add: (popup: Popup) => () => void;
}>();

/** Fixed-position elements use layout-viewport coordinates, even after a pinch/pan. */
export function editorViewport(win: Window): Bounds {
  const vv = win.visualViewport;
  const marker = win.document?.querySelector?.("[data-typst-safe-area]");
  const safe = marker ? win.getComputedStyle(marker) : null;
  const inset = (value?: string) => Math.max(8, parseFloat(value ?? "") || 0);
  const x = vv?.offsetLeft ?? 0;
  const y = vv?.offsetTop ?? 0;
  const left = x + inset(safe?.paddingLeft);
  const top = y + inset(safe?.paddingTop);
  const right = x + (vv?.width || win.innerWidth) - inset(safe?.paddingRight);
  const bottom = y + (vv?.height || win.innerHeight) - inset(safe?.paddingBottom);
  return { left, top, right, bottom, width: Math.max(0, right - left), height: Math.max(0, bottom - top) };
}

// Keep the source visible and move the editor only as far as necessary to fit
// the accessory. In very short viewports both regions scroll independently.
export function fitPanel(view: Bounds, panel: Pick<Bounds, "left" | "top" | "width" | "height">, reserve: number) {
  const left = clamp(panel.left, view.left, view.right - panel.width);
  const maxTop = view.bottom - panel.height;
  let top = clamp(panel.top, view.top, maxTop);
  const above = top - view.top;
  const below = maxTop - top;
  if (reserve > Math.max(above, below)) {
    top = above > below ? view.top + reserve : maxTop - reserve;
    top = clamp(top, view.top, maxTop);
  }
  return { left, top };
}

function size(popup: Popup, view: Bounds, panelWidth: number) {
  const { element, kind } = popup;
  const width = kind === "picker" ? 496 : kind === "history" ? 400 : kind === "numbering" ? (element.hasAttribute?.("data-typst-reference-editor") ? 352 : 328)
    : kind === "find" ? Math.min(400, panelWidth) : panelWidth;
  element.style.width = Math.min(width, view.width) + "px";
  const height = kind === "picker" ? Math.min(440,view.height) : kind === "history" ? Math.min(480, view.height * .6)
    : kind === "numbering" ? view.height
    : kind === "completion" ? Math.min(240, element.scrollHeight + 2) : element.scrollHeight + 2;
  // Keep a numbering dialog's slot for its lifetime. A loading message,
  // empty tab or a late backlink response must not move the editor again.
  const minimum = kind === "history" ? 140 : kind === "numbering"
    ? (popup.slot ??= Math.max(element.scrollHeight + 2, element.hasAttribute?.("data-typst-reference-editor") ? 0 : 240))
    : kind === "completion" ? 96 : height;
  return { height, reserve: popup.dragged ? 0 : Math.min(height, minimum, Math.max(0, view.height - 108)) + 6 };
}

function placeFixed(element: HTMLElement, view: Bounds, point: Point) {
  element.style.left = clamp(point.left, view.left, view.right - element.offsetWidth) + "px";
  element.style.top = clamp(point.top, view.top, view.bottom - element.offsetHeight) + "px";
}

// SiYuan measures its hidden line-number mirror again on mouseup. When the
// height is auto, merely narrowing the panel then makes it taller. Preserve
// the starting size of the untouched axis, leaving corner drags to SiYuan.
function preserveOtherAxis(panel: HTMLElement, win: Window) {
  type Axis = "height" | "width";
  const { style } = panel;
  const pinned = new Map<Axis, { original: string; value: string }>();
  let drag: { axis: Axis; start: string; other: Axis; size: string } | undefined;
  function begin(event: MouseEvent) {
    if (event.button !== 0 || event.defaultPrevented) return;
    const handle = (event.target as Element)?.closest?.(".resize__r,.resize__l,.resize__d,.resize__t");
    if (handle?.parentElement !== panel) return;
    const horizontal = handle.matches(".resize__r,.resize__l");
    const axis = horizontal ? "width" : "height";
    const other = horizontal ? "height" : "width";
    // An explicit user size may be temporarily capped by the keyboard or a popup.
    if (style[other] && style[other] !== "auto") return;
    drag = { axis, start: style[axis], other, size: win.getComputedStyle(panel)[other] };
    win.addEventListener("mouseup", finish, true);
    win.addEventListener("blur", finish);
  }
  function apply() {
    if (!drag || style[drag.axis] === drag.start) return;
    const { other, size } = drag;
    if ((!style[other] || style[other] === "auto") && parseFloat(size) > 0) {
      pinned.set(other, { original: style[other], value: size });
      style[other] = size;
    }
    stop();
  }
  function stop() {
    drag = undefined;
    win.removeEventListener("mouseup", finish, true);
    win.removeEventListener("blur", finish);
  }
  function finish() { apply(); stop(); }
  panel.addEventListener?.("mousedown", begin, true);
  return {
    apply,
    dispose() {
      stop();
      panel.removeEventListener?.("mousedown", begin, true);
      for (const [axis, { original, value }] of pinned) {
        if (style[axis] === value) style[axis] = original;
      }
    },
  };
}

/** One observer set per native editor, including its optional floating children.
 * Only cap user-selected sizes while space is tight. */
export function installPanelViewport(panel: HTMLElement): () => void {
  const view = panel.ownerDocument.defaultView;
  if (!view?.requestAnimationFrame || view.getComputedStyle(panel).position !== "fixed") return () => {};
  const win = view;
  const safe = panel.ownerDocument.createElement("i");
  safe.setAttribute("data-typst-safe-area", "");
  safe.style.cssText = "position:absolute;visibility:hidden;pointer-events:none;inset:0 auto auto 0;padding:env(safe-area-inset-top) env(safe-area-inset-right) env(safe-area-inset-bottom) env(safe-area-inset-left)";
  panel.append(safe);
  const popups = new Set<Popup>();
  const style = panel.style;
  const original = { left: style.left, top: style.top, maxWidth: style.maxWidth, maxHeight: style.maxHeight };
  const applied = { ...original };
  type Property = keyof typeof original;
  function set(key: Property, value: string) {
    if (style[key] !== value) style[key] = value;
    applied[key] = style[key];
  }
  let disposed = false;
  let frame = 0;
  let initial = true;
  let motion: Animation | undefined;
  let settledHeight = 0;
  function stopMotion() {
    motion?.cancel();
    motion = undefined;
  }
  function interruptDrag(event: PointerEvent) {
    if ((event.target as Element)?.closest?.('[class*="resize__"]')) stopMotion();
  }
  panel.addEventListener?.("pointerdown", interruptDrag, true);
  win.addEventListener("resize", stopMotion);
  win.visualViewport?.addEventListener("resize", stopMotion);
  let widened: { original: string; value: string } | undefined;
  function refresh() {
    if (disposed || !panel.isConnected || !panel.getClientRects().length) return;
    // SiYuan can reposition or drag the panel while it is open.
    for (const key of Object.keys(original) as Property[]) {
      if (style[key] !== applied[key]) original[key] = style[key];
    }
    const view = editorViewport(win);
    set("maxWidth", view.width + "px");
    // Only adjust the host's opening width. maxWidth caps it on small screens,
    // and subsequent manual resizes may scroll the toolbar freely.
    if (initial) {
      initial = false;
      const strip = panel.querySelector?.<HTMLElement>("[data-typst-formula-toolbar]");
      if (strip && strip.scrollWidth > strip.clientWidth) {
        const title = strip.parentElement?.querySelector<HTMLElement>(".resize__move");
        // Allow for the title growing to its CSS clamp limit and subpixel rounding.
        const extra = title ? Math.max(0, 80 - title.offsetWidth) : 0;
        const needed = panel.offsetWidth + strip.scrollWidth - strip.clientWidth + extra + 1;
        if (!style.width.endsWith("px") || parseFloat(style.width) < needed) {
          widened = { original: style.width, value: needed + "px" };
          style.width = widened.value;
        }
      }
    }
    const sizes = Array.from(popups, popup => ({ popup, ...size(popup, view, panel.clientWidth) }));
    const reserve = Math.max(0, ...sizes.map(item => item.reserve));
    set("maxHeight", "min(80vh, " + Math.max(0, view.height - reserve) + "px)");
    // offset* ignores the panel's entrance transform.
    const px = (value: string, fallback: number) => value.endsWith("px") ? parseFloat(value) : fallback;
    const desired = {
      left: px(original.left, panel.offsetLeft), top: px(original.top, panel.offsetTop),
      width: panel.offsetWidth, height: motion?.playState === "running" ? settledHeight : panel.offsetHeight,
    };
    const { left, top } = fitPanel(view, desired, reserve);
    set("left", left === desired.left ? original.left : left + "px");
    set("top", top === desired.top ? original.top : top + "px");
    // Give completion priority while the source has focus. If search remains
    // open in the background, prefer the opposite side whenever it fits.
    sizes.sort((a, b) => Number(b.popup.kind === "completion") - Number(a.popup.kind === "completion"));
    let occupiedAbove: boolean | undefined;
    for (const { popup, height, reserve: needed } of sizes) {
      const { element, kind, anchor } = popup;
      if (popup.dragged) {
        element.style.maxHeight = height + "px";
        placeFixed(element, view, popup.dragged);
        continue;
      }
      const below = view.bottom - top - desired.height - 6;
      const above = top - view.top - 6;
      const openAbove = occupiedAbove === false && above >= needed - 6 ? true
        : occupiedAbove === true && below >= needed - 6 ? false : below < needed - 6 && above > below;
      occupiedAbove = openAbove;
      const limit = Math.max(0, Math.min(height, openAbove ? above : below));
      const limitPx = limit + "px";
      const changed = element.style.maxHeight !== limitPx;
      element.style.maxHeight = limitPx;
      if (kind === "history" || kind === "numbering" || kind === "picker" || element.popover === "manual") {
        const end = anchor?.getBoundingClientRect().right ?? left + desired.width;
        element.style.left = clamp(end - element.offsetWidth, view.left, view.right - element.offsetWidth) + "px";
        // Keep tab buttons under the pointer when a shorter tab replaces a
        // taller one above the editor. Longer content scrolls inside its slot.
        const space = kind === "numbering" ? Math.min(limit, needed - 6) : element.offsetHeight;
        if (kind === "numbering" && openAbove) element.style.maxHeight = space + "px";
        element.style.top = (openAbove ? top - 6 - space : top + desired.height + 6) + "px";
      } else {
        element.style.top = openAbove ? "auto" : "calc(100% + 6px)";
        element.style.bottom = openAbove ? "calc(100% + 6px)" : "auto";
      }
      if (kind === "completion" && changed) {
        const active = element.querySelector<HTMLElement>('[aria-selected="true"]');
        if (active) revealOption(element, active);
      }
    }
  }
  function adjust(popup: Popup, closing: boolean) {
    if (popup.kind === "completion" || typeof panel.animate !== "function") {
      if (closing) schedule(); else refresh();
      return;
    }
    const from = { top: panel.getBoundingClientRect().top, height: panel.offsetHeight };
    stopMotion();
    refresh();
    settledHeight = panel.offsetHeight;
    if (!disposed && panel.isConnected) motion = animatePanelLayout(panel, from, closing);
  }
  function schedule() {
    if (!disposed && !frame) frame = win.requestAnimationFrame(() => { frame = 0; refresh(); });
  }
  const resize = win.ResizeObserver && new win.ResizeObserver(schedule);
  resize?.observe(panel);
  const edges = preserveOtherAxis(panel, win);
  const mutation = win.MutationObserver && new win.MutationObserver(() => {
    edges.apply();
    if ((Object.keys(applied) as Property[]).some(key => style[key] !== applied[key])) schedule();
  });
  mutation?.observe(panel, { attributes: true, attributeFilter: ["style"] });
  win.addEventListener("resize", schedule);
  win.visualViewport?.addEventListener("resize", schedule);
  win.visualViewport?.addEventListener("scroll", schedule);
  records.set(panel, {
    refresh,
    add(popup) {
      popups.add(popup);
      resize?.observe(popup.element);
      adjust(popup, false);
      return () => {
        resize?.unobserve(popup.element);
        popups.delete(popup);
        adjust(popup, true);
      };
    },
  });
  refresh();
  return () => {
    disposed = true;
    records.delete(panel);
    stopMotion();
    panel.removeEventListener?.("pointerdown", interruptDrag, true);
    win.removeEventListener("resize", stopMotion);
    win.visualViewport?.removeEventListener("resize", stopMotion);
    if (frame) win.cancelAnimationFrame(frame);
    win.removeEventListener("resize", schedule);
    win.visualViewport?.removeEventListener("resize", schedule);
    win.visualViewport?.removeEventListener("scroll", schedule);
    mutation?.disconnect();
    resize?.disconnect();
    edges.dispose();
    if (widened && style.width === widened.value) style.width = widened.original;
    safe.remove();
    for (const key of Object.keys(original) as Property[]) {
      if (style[key] === applied[key]) style[key] = original[key];
    }
  };
}

export function revealOption(list: HTMLElement, option: HTMLElement) {
  if (list.clientHeight <= 0) return;
  const top = option.offsetTop;
  const bottom = top + option.offsetHeight;
  if (top < list.scrollTop) list.scrollTop = top;
  else if (bottom > list.scrollTop + list.clientHeight) list.scrollTop = Math.min(top, bottom - list.clientHeight);
}

// Use the actual badge or reference. Block menu triggers are in the left
// gutter, so align to the start of a wide block rather than its far edge.
function nearOrigin(element: HTMLElement, view: Bounds, origin: HTMLElement): Point {
  const rect = origin.getBoundingClientRect();
  const gap = 6;
  const w = element.offsetWidth;
  const h = element.offsetHeight;
  const below = view.bottom - rect.bottom - gap;
  const above = rect.top - view.top - gap;
  if (Math.max(above, below) < h) {
    const top = rect.top + (rect.height - h) / 2;
    if (rect.right + gap + w <= view.right) return { left: rect.right + gap, top };
    if (rect.left - gap - w >= view.left) return { left: rect.left - gap - w, top };
  }
  return {
    left: rect.width > w ? rect.left : rect.left + (rect.width - w) / 2,
    top: below >= h || below >= above ? rect.bottom + gap : rect.top - gap - h,
  };
}

// Native action dialogs retain showModal() and their own content sizing.
export function anchorToolDialog(element: HTMLDialogElement, origin: HTMLElement) {
  const win = element.ownerDocument?.defaultView;
  if (!win?.innerWidth || !origin.isConnected) return () => {};
  Object.assign(element.style, { position: "fixed", inset: "auto", margin: "0", boxSizing: "border-box" });
  return watchPlacement(element, win, () => {
    const view = editorViewport(win);
    element.style.maxWidth = view.width + "px";
    element.style.maxHeight = view.height + "px";
    // Measure shrink-to-fit content with the full viewport width available.
    element.style.left = view.left + "px";
    placeFixed(element, view, nearOrigin(element, view, origin));
  }).dispose;
}

/** Context menus and non-fixed hosts have no editor viewport controller. */
function standalonePlacement(panel: Element, popup: Popup, win: Window & typeof globalThis) {
  const { element, anchor } = popup;
  let slot: { origin: number; top: number } | undefined;
  function refresh() {
    const view = editorViewport(win);
    const { height } = size(popup, view, view.width);
    element.style.maxHeight = height + "px";
    if (!popup.dragged && panel === panel.ownerDocument.body && anchor) {
      const rect = anchor.getBoundingClientRect();
      const point = nearOrigin(element, view, anchor);
      if (popup.kind === "numbering") {
        if (slot?.origin !== rect.top) slot = { origin: rect.top, top:point.top };
        // Preserve the header position while a stationary trigger swaps tabs.
        point.top = slot.top;
      }
      placeFixed(element, view, point);
      return;
    }
    const bounds = panel === panel.ownerDocument.body ? null : panel.getBoundingClientRect();
    const above = bounds && bounds.bottom + 6 + element.offsetHeight > view.bottom &&
      bounds.top - view.top > view.bottom - bounds.bottom;
    placeFixed(element, view, popup.dragged ?? (bounds ? {
      left: (anchor?.getBoundingClientRect().right ?? bounds.right) - element.offsetWidth,
      top: above ? bounds.top - 6 - element.offsetHeight : bounds.bottom + 6,
    } : {
      left: view.left + (view.width - element.offsetWidth) / 2,
      top: view.top + (view.height - element.offsetHeight) / 2,
    }));
  }
  return watchPlacement(element, win, refresh);
}

function watchPlacement(element: HTMLElement, win: Window & typeof globalThis, refresh: () => void) {
  const resize = win.ResizeObserver && new win.ResizeObserver(refresh);
  resize?.observe(element);
  win.addEventListener("resize", refresh);
  win.visualViewport?.addEventListener("resize", refresh);
  win.visualViewport?.addEventListener("scroll", refresh);
  refresh();
  return { refresh, dispose() {
    resize?.disconnect();
    win.removeEventListener("resize", refresh);
    win.visualViewport?.removeEventListener("resize", refresh);
    win.visualViewport?.removeEventListener("scroll", refresh);
  } };
}

function dragPopup(handle: HTMLElement, popup: Popup, win: Window, refresh: () => void) {
  const { element } = popup;
  handle.style.touchAction = "none";
  handle.style.userSelect = "none";
  handle.style.cursor = "grab";
  let drag: { id: number; x: number; y: number } | undefined;
  function start(event: PointerEvent) {
    if (drag || event.button !== 0 || event.isPrimary === false ||
      (event.target as Element)?.closest?.("button, input, select, textarea, a, [role=button]")) return;
    event.preventDefault();
    drag = { id: event.pointerId, x: event.clientX - element.offsetLeft, y: event.clientY - element.offsetTop };
    handle.style.cursor = "grabbing";
    win.addEventListener("pointermove", move, true);
    win.addEventListener("pointerup", end, true);
    win.addEventListener("pointercancel", end, true);
    win.addEventListener("blur", stop);
  }
  function move(event: PointerEvent) {
    if (!drag || event.pointerId !== drag.id) return;
    popup.dragged = { left: event.clientX - drag.x, top: event.clientY - drag.y };
    refresh();
  }
  function end(event: PointerEvent) {
    if (event.pointerId === drag?.id) stop();
  }
  function stop() {
    drag = undefined;
    handle.style.cursor = "grab";
    win.removeEventListener("pointermove", move, true);
    win.removeEventListener("pointerup", end, true);
    win.removeEventListener("pointercancel", end, true);
    win.removeEventListener("blur", stop);
  }
  handle.addEventListener("pointerdown", start);
  return () => {
    stop();
    handle.removeEventListener("pointerdown", start);
  };
}

export function trackPanelPopup(panel: Element, element: HTMLElement, kind: Widget, anchor?: HTMLElement | null,
  handle?: HTMLElement) {
  const record = records.get(panel);
  // A manual popover stays inside the host panel for focus and pointer
  // handling, but paints above its overflow and stacking contexts.
  if (record && kind === "completion" && typeof element.showPopover === "function") {
    element.popover = "manual";
    try {
      element.showPopover();
      element.style.position = "fixed";
      element.style.inset = "auto";
    } catch {
      element.removeAttribute("popover");
    }
  }
  const popup: Popup = { element, kind, anchor };
  const win = panel.ownerDocument?.defaultView;
  const floating = kind === "history" || kind === "numbering" || kind === "picker";
  const fallback = !record && floating && win?.addEventListener && win.innerWidth
    ? standalonePlacement(panel, popup, win) : undefined;
  const dispose = record?.add(popup);
  const place = record?.refresh ?? fallback?.refresh ?? (() => {});
  let last = {top:element.offsetTop, height:element.offsetHeight};
  function refresh() {
    if (kind !== "numbering" || popup.dragged) {
      popup.motion?.cancel();
      place();
      return;
    }
    const from = popup.motion?.playState === "running" ?
      {top:element.getBoundingClientRect().top, height:element.offsetHeight} : last;
    popup.motion?.cancel();
    place();
    last = {top:element.offsetTop, height:element.offsetHeight};
    if (last.height !== from.height) popup.motion = animatePanelLayout(element, from);
  }
  const detach = floating && handle && win?.addEventListener ? dragPopup(handle, popup, win, refresh) : undefined;
  return { refresh, reposition: place, dispose() { popup.motion?.cancel(); detach?.(); dispose?.(); fallback?.dispose(); } };
}
