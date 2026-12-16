import { phoneTouchMedia } from "../../editor/control-density.ts";
import { editorViewport } from "../../editor/panel-viewport.ts";
import { panelPopupMotion } from "../../editor/panel-motion.ts";
import { exportFailureDetail } from "../export-notices.ts";
/**
 * 公式块面板导出菜单（用户需求 #7）。
 *
 * 接管面板 header 的 `[data-type="export"]` 按钮（capture 阶段 click），
 * **不改宿主原生“导出图片”代码路径**：
 *   - 只选一种格式：按钮文案显示“导出为 PNG”，点击直接执行，不弹菜单；
 *   - 多选：点击弹出插件自建 `role="menu"` 菜单，逐项“导出为 SVG/PNG/WebP”；
 *   - 当前环境不支持 WebP 编码时，WebP 项禁用并给出原因，**不把 PNG 当 WebP 交付**。
 *
 * DOM 与副作用（document/panel/run/report）全部注入，状态机可单测：
 * 菜单节点带 `data-typst-export-menu="1"` 标记，便于测试与宿主样式隔离。
 */

import { t } from "../../i18n/index.ts";
import {
  exportFormatLabels,
  exportFormatOrder,
  type ExportFormat,
} from "../settings/export-settings.ts";

export type ExportMenuItem = Readonly<{
  format: ExportFormat;
  label: string;
  disabled: boolean;
  description?: string;
}>;

export type ExportRunResult =
  | { readonly ok: true }
  | { readonly ok: false; readonly reason: string };

export type FormulaPanelExportOptions = Readonly<{
  /** 宿主 document（创建菜单节点、绑定 document 级监听、读取视口）。 */
  document: Document;
  /** 公式块工具栏面板；导出按钮用 `[data-type="export"]` 查询。 */
  panel: Element;
  /** 每次点击时重新读取可用格式：设置变更无需重装。 */
  resolveFormats: () => readonly ExportFormat[];
  /** 默认用 `canvas.toDataURL("image/webp")` 探测；测试可注入。 */
  supportsWebp?: () => boolean;
  run: (format: ExportFormat) => Promise<ExportRunResult>;
  /** 失败/成功提示；缺省写 console（失败 `console.warn`，成功 `console.info`）。 */
  report?: (message: string, kind: "info" | "error") => void;
  onMenuOpen?: () => void;
}>;

export type FormulaPanelExportHandle = Readonly<{
  dispose: () => void;
  refresh: () => void;
  /** 测试用：当前是否打开了菜单。 */
  menuOpen: () => boolean;
}>;

const exportButtonSelector = '[data-type="export"]';
const menuMarkerAttribute = "data-typst-export-menu";
const disabledMarkerAttribute = "data-typst-export-disabled";
const menuGap = 4;
const menuItemHeight = 28;
const menuVerticalPadding = 4;

type AttributeRecord = {
  original: string | null;
  written: string | null;
};

type MenuItemRecord = Readonly<{
  element: HTMLDivElement;
  format: ExportFormat;
  disabled: boolean;
}>;

type ListenerRecord = Readonly<{
  target: EventTarget;
  type: string;
  listener: EventListener;
  capture: boolean;
}>;

type RectLike = Readonly<{
  left: number;
  top: number;
  right: number;
  bottom: number;
  width: number;
  height: number;
}>;

type StyledNode = Element & { style?: Record<string, string> };

type FocusableNode = { focus?: () => void };

const noopHandle: FormulaPanelExportHandle = Object.freeze({
  dispose: () => undefined,
  refresh: () => undefined,
  menuOpen: () => false,
});

const asRecord = (value: unknown): Record<string, unknown> | null => {
  if (typeof value !== "object" || value === null) {
    return null;
  }
  return value as Record<string, unknown>;
};

const focusNode = (node: Element): void => {
  try {
    (node as unknown as FocusableNode).focus?.();
  } catch {
    // 焦点失败不影响菜单状态。
  }
};

const removeNode = (node: Element): void => {
  try {
    if (typeof node.remove === "function") {
      node.remove();
      return;
    }
    const parent = node.parentNode as Node | null;
    if (parent !== null && typeof parent.removeChild === "function") {
      parent.removeChild(node);
    }
  } catch {
    // 节点可能已被宿主移除。
  }
};

const setStyles = (node: Element, styles: Readonly<Record<string, string>>): void => {
  const style = (node as StyledNode).style;
  if (style === undefined || style === null) {
    return;
  }
  for (const [property, value] of Object.entries(styles)) {
    try {
      style[property] = value;
    } catch {
      // 个别属性不被支持时忽略，不影响可达性。
    }
  }
};

const isWithin = (container: Element, target: unknown): boolean => {
  if (target === container) {
    return true;
  }
  if (target === null || target === undefined) {
    return false;
  }
  try {
    const contains = (container as unknown as { contains?: (node: unknown) => boolean }).contains;
    if (typeof contains === "function") {
      return contains.call(container, target) === true;
    }
  } catch {
    return false;
  }
  return false;
};

const readRect = (node: Element): RectLike => {
  let raw: Partial<RectLike> | null = null;
  try {
    const measure = node.getBoundingClientRect;
    if (typeof measure === "function") {
      raw = measure.call(node) as Partial<RectLike>;
    }
  } catch {
    raw = null;
  }
  const num = (value: unknown): number =>
    typeof value === "number" && Number.isFinite(value) ? value : 0;
  const left = num(raw?.left);
  const top = num(raw?.top);
  const width = num(raw?.width);
  const height = num(raw?.height);
  const right = num(raw?.right);
  const bottom = num(raw?.bottom);
  return {
    left,
    top,
    right: right !== 0 ? right : left + width,
    bottom: bottom !== 0 ? bottom : top + height,
    width,
    height,
  };
};

const clamp = (value: number, min: number, max: number): number => Math.min(Math.max(value, min), max);

/** 视口已知时限制在视口内：下方空间不足则翻到按钮上方。 */
const positionMenu = (
  menu: HTMLElement,
  anchor: Element,
  itemCount: number,
  documentRef: Document,
): void => {
  const anchorRect = readRect(anchor);
  const win = documentRef.defaultView;
  if (!win) return;
  const viewport = editorViewport(win);
  setStyles(menu, {
    minWidth: `${Math.min(140, viewport.width)}px`,
    maxWidth: `${Math.min(240, viewport.width)}px`,
    maxHeight: `${viewport.height}px`,
  });
  const measured = readRect(menu);
  const fallbackWidth = anchorRect.width > 0 ? anchorRect.width : 160;
  const width = measured.width > 0 ? measured.width : Math.max(120, Math.min(240, fallbackWidth));
  const height = measured.height > 0
    ? measured.height
    : itemCount * menuItemHeight + menuVerticalPadding * 2;
  let left = anchorRect.left;
  let top = anchorRect.bottom + menuGap;
  if (viewport.height > 0) {
    const spaceBelow = viewport.bottom - anchorRect.bottom - menuGap;
    const spaceAbove = anchorRect.top - menuGap - viewport.top;
    if (height > spaceBelow && spaceAbove > spaceBelow) {
      top = anchorRect.top - height - menuGap;
    }
    top = clamp(top, viewport.top, Math.max(viewport.top, viewport.bottom - height));
  }
  if (viewport.width > 0) {
    left = clamp(left, viewport.left, Math.max(viewport.left, viewport.right - width));
  }
  setStyles(menu, {
    position: "fixed",
    left: `${Math.round(left)}px`,
    top: `${Math.round(top)}px`,
  });
};

/** 按固定顺序（svg → png → webp）去重并过滤未知格式，避免菜单顺序漂移。 */
const normalizeFormats = (formats: readonly ExportFormat[]): readonly ExportFormat[] => {
  if (!Array.isArray(formats)) {
    return [];
  }
  const selected = new Set<ExportFormat>();
  for (const format of formats) {
    if (Object.prototype.hasOwnProperty.call(exportFormatLabels, format)) {
      selected.add(format);
    }
  }
  return exportFormatOrder.filter((format) => selected.has(format));
};

/** 单格式显示“导出为 PNG”；多格式（以及 0 格式）显示“导出”。 */
export function exportButtonLabel(formats: readonly ExportFormat[]): string {
  const ordered = normalizeFormats(formats);
  if (ordered.length === 1) {
    return t("export.button.format", { format: exportFormatLabels[ordered[0]] });
  }
  return t("export.button.menu");
}

/** 菜单项是纯数据：WebP 不支持时禁用并给出原因。 */
export function exportMenuItems(
  formats: readonly ExportFormat[],
  options: Readonly<{ webpSupported?: boolean }> = {},
): readonly ExportMenuItem[] {
  const webpSupported = options.webpSupported !== false;
  const items: ExportMenuItem[] = [];
  for (const format of normalizeFormats(formats)) {
    const label = t("export.menu.format", { format: exportFormatLabels[format] });
    if (format === "webp" && !webpSupported) {
      items.push({ format, label, disabled: true, description: t("export.webpUnsupported") });
      continue;
    }
    items.push({ format, label, disabled: false });
  }
  return items;
}

/** 探测当前 document 能否真正编码 WebP：返回的 data URL 必须以 `data:image/webp` 开头。 */
export function detectWebpEncoding(documentRef: Document): boolean {
  try {
    const canvas = documentRef?.createElement?.("canvas") as HTMLCanvasElement | null | undefined;
    if (canvas === null || canvas === undefined) {
      return false;
    }
    const encode = (canvas as unknown as { toDataURL?: unknown }).toDataURL;
    if (typeof encode !== "function") {
      return false;
    }
    const dataUrl = (encode as (type: string) => unknown).call(canvas, "image/webp");
    return typeof dataUrl === "string" && dataUrl.startsWith("data:image/webp");
  } catch {
    return false;
  }
}

const findExportButton = (panel: Element): Element | null => {
  try {
    const found = panel.querySelector(exportButtonSelector);
    return found ?? null;
  } catch {
    return null;
  }
};

const defaultReport = (message: string, kind: "info" | "error"): void => {
  try {
    if (kind === "error") {
      console.warn(message);
    } else {
      console.info(message);
    }
  } catch {
    // 日志失败不影响导出。
  }
};

const readFailureReason = (result: unknown): string => {
  const record = asRecord(result);
  const reason = record?.reason;
  if (typeof reason === "string" && reason.length > 0) {
    return reason;
  }
  return t("export.noOutput");
};

/**
 * 安装面板导出接管。找不到 `[data-type="export"]` 按钮时返回 no-op（不抛）。
 *
 * 按钮原始 title/aria-label 会被记录；dispose 时只恢复**仍等于我们写入值**的字段，
 * 宿主中途自己改过的文案保留。
 */
export function installFormulaPanelExport(
  options: FormulaPanelExportOptions,
): FormulaPanelExportHandle {
  const documentRef = options.document;
  const found = findExportButton(options.panel);
  if (found === null) {
    return noopHandle;
  }
  const exportButton: Element = found;

  const listeners: ListenerRecord[] = [];
  const attributeRecords = new Map<string, AttributeRecord>();
  let menu: HTMLDivElement | null = null;
  let items: readonly MenuItemRecord[] = [];
  let activeIndex = -1;
  let disposed = false;
  const motion = panelPopupMotion("typst-export-menu");
  let stopTracking: (() => void) | undefined;

  const register = (
    target: EventTarget,
    type: string,
    listener: EventListener,
    capture: boolean,
  ): void => {
    target.addEventListener(type, listener, capture);
    listeners.push({ target, type, listener, capture });
  };

  const removeListeners = (): void => {
    for (const record of listeners) {
      try {
        record.target.removeEventListener(record.type, record.listener, record.capture);
      } catch {
        // 目标已销毁时移除退化为 no-op。
      }
    }
    listeners.length = 0;
  };

  const writeAttribute = (name: string, value: string | null): void => {
    let record = attributeRecords.get(name);
    if (record === undefined) {
      record = { original: exportButton.getAttribute(name), written: null };
      attributeRecords.set(name, record);
    }
    record.written = value;
    if (value === null) {
      exportButton.removeAttribute(name);
    } else {
      exportButton.setAttribute(name, value);
    }
  };

  const restoreAttributes = (): void => {
    for (const [name, record] of attributeRecords) {
      try {
        // 宿主要是在此期间改过同一字段，就保留宿主的值。
        if (exportButton.getAttribute(name) !== record.written) {
          continue;
        }
        if (record.original === null) {
          exportButton.removeAttribute(name);
        } else {
          exportButton.setAttribute(name, record.original);
        }
      } catch {
        // 宿主已移除按钮时恢复退化为 no-op。
      }
    }
    attributeRecords.clear();
  };

  const setDisabled = (disabled: boolean): void => {
    if (disabled) {
      writeAttribute("aria-disabled", "true");
      writeAttribute(disabledMarkerAttribute, "1");
      return;
    }
    if (attributeRecords.get("aria-disabled")?.written === "true") {
      writeAttribute("aria-disabled", null);
    }
    if (attributeRecords.get(disabledMarkerAttribute)?.written === "1") {
      writeAttribute(disabledMarkerAttribute, null);
    }
  };

  const safeFormats = (): readonly ExportFormat[] => {
    try {
      const raw = options.resolveFormats();
      return Array.isArray(raw) ? raw : [];
    } catch {
      return [];
    }
  };

  /** 按当前格式同步按钮文案：0 种保持宿主原文案并禁用。 */
  const syncButton = (): void => {
    const formats = normalizeFormats(safeFormats());
    writeAttribute("aria-haspopup", formats.length > 1 ? "menu" : null);
    writeAttribute("aria-expanded", formats.length > 1 ? "false" : null);
    if (formats.length === 0) {
      setDisabled(true);
      return;
    }
    const label = exportButtonLabel(formats);
    writeAttribute("title", label);
    writeAttribute("aria-label", label);
    setDisabled(false);
  };

  const supportsWebp = (): boolean => {
    const probe = options.supportsWebp ?? (() => detectWebpEncoding(documentRef));
    try {
      return probe() === true;
    } catch {
      return false;
    }
  };

  const report = (message: string, kind: "info" | "error"): void => {
    const sink = options.report ?? defaultReport;
    try {
      sink(message, kind);
    } catch {
      // 提示失败不能影响导出结果。
    }
  };

  const closeMenu = (restoreFocus = true): void => {
    const current = menu;
    if (current === null) {
      return;
    }
    menu = null;
    items = [];
    activeIndex = -1;
    stopTracking?.();
    stopTracking = undefined;
    writeAttribute("aria-expanded", "false");
    if (restoreFocus) focusNode(exportButton);
    current.removeAttribute(menuMarkerAttribute);
    motion.close(current, () => removeNode(current), disposed);
  };

  const execute = (format: ExportFormat): void => {
    closeMenu();
    void (async (): Promise<void> => {
      let result: unknown;
      try {
        result = await options.run(format);
      } catch (error) {
        report(t("export.failed", { reason: exportFailureDetail(error) }), "error");
        return;
      }
      const record = asRecord(result);
      if (record !== null && record.ok === true) {
        report(t("export.done", { format: exportFormatLabels[format] }), "info");
        return;
      }
      report(t("export.failed", { reason: readFailureReason(result) }), "error");
    })();
  };

  const focusItem = (index: number): void => {
    const record = items[index];
    if (record === undefined) {
      return;
    }
    activeIndex = index;
    focusNode(record.element);
  };

  const moveActive = (delta: number): void => {
    const count = items.length;
    if (count === 0) {
      return;
    }
    let index = activeIndex;
    if (index < 0) {
      index = delta > 0 ? -1 : count;
    }
    for (let step = 0; step < count; step += 1) {
      index = (index + delta + count) % count;
      const record = items[index];
      if (record !== undefined && !record.disabled) {
        focusItem(index);
        return;
      }
    }
  };

  const activate = (index: number): void => {
    const record = items[index];
    if (record === undefined || record.disabled) {
      return;
    }
    execute(record.format);
  };

  const preventAndStop = (event: Event): void => {
    try {
      event.preventDefault();
    } catch {
      // 事件对象不完整时忽略。
    }
    try {
      event.stopPropagation();
    } catch {
      // 事件对象不完整时忽略。
    }
  };

  const onMenuKeydown = (event: Event): void => {
    const key = typeof (event as KeyboardEvent).key === "string" ? (event as KeyboardEvent).key : "";
    switch (key) {
      case "ArrowDown":
        preventAndStop(event);
        moveActive(1);
        return;
      case "ArrowUp":
        preventAndStop(event);
        moveActive(-1);
        return;
      case "Enter":
      case " ":
      case "Spacebar":
        preventAndStop(event);
        activate(activeIndex);
        return;
      case "Tab":
        // 不 preventDefault：关闭菜单后让焦点继续沿 Tab 序列移动。
        closeMenu();
        return;
      case "Escape":
        preventAndStop(event);
        closeMenu();
        return;
      default:
        return;
    }
  };

  const readMenuHost = (): Element | null => {
    try {
      const body = (documentRef as unknown as { body?: Element | null }).body;
      if (body !== null && body !== undefined) {
        return body;
      }
    } catch {
      // 读取 body 失败时退回 panel。
    }
    return options.panel;
  };

  const openMenu = (): void => {
    closeMenu(false);
    const formats = normalizeFormats(safeFormats());
    if (formats.length < 2) {
      return;
    }
    let menuElement: HTMLDivElement;
    try {
      menuElement = documentRef.createElement("div");
    } catch {
      return;
    }
    const entries = exportMenuItems(formats, { webpSupported: supportsWebp() });
    menuElement.setAttribute(menuMarkerAttribute, "1");
    menuElement.setAttribute("role", "menu");
    menuElement.setAttribute("aria-label", t("export.button.menu"));
    menuElement.setAttribute("tabindex", "-1");
    setStyles(menuElement, {
      position: "fixed",
      zIndex: "2147483000",
      width: "max-content",
      overflow: "auto",
      overscrollBehavior: "contain",
      padding: "4px",
      margin: "0",
      display: "flex",
      flexDirection: "column",
      gap: "2px",
      background: "var(--b3-theme-background, #fff)",
      color: "var(--b3-theme-on-background, #171717)",
      border: "1px solid var(--b3-border-color, rgba(0, 0, 0, 0.12))",
      borderRadius: "4px",
      boxShadow: "0 2px 8px rgba(0, 0, 0, 0.18)",
      fontSize: "13px",
      lineHeight: "1.4",
      boxSizing: "border-box",
    });

    const style = documentRef.createElement("style");
    style.textContent = `
      [${menuMarkerAttribute}] [role=menuitem]:not([aria-disabled=true]):is(:hover,:focus-visible) {
        background: var(--b3-list-hover, #80808024);
      }
      [${menuMarkerAttribute}] [role=menuitem]:focus-visible {
        outline: 2px solid var(--b3-theme-primary, Highlight);
        outline-offset: -2px;
      }
      @media ${phoneTouchMedia} {
        [${menuMarkerAttribute}] [role=menuitem] {
          display: flex;
          align-items: center;
          min-height: 44px;
          box-sizing: border-box;
        }
      }`;
    menuElement.append(style);
    const records: MenuItemRecord[] = [];
    entries.forEach((entry, index) => {
      const itemElement = documentRef.createElement("div");
      itemElement.setAttribute("role", "menuitem");
      itemElement.setAttribute("tabindex", "-1");
      itemElement.setAttribute("data-typst-export-format", entry.format);
      itemElement.setAttribute("aria-label", entry.label);
      itemElement.textContent = entry.label;
      if (entry.disabled) {
        itemElement.setAttribute("aria-disabled", "true");
        itemElement.setAttribute("title", entry.description ?? t("export.webpUnsupported"));
        itemElement.setAttribute(disabledMarkerAttribute, "1");
        setStyles(itemElement, {
          padding: "4px 10px",
          borderRadius: "3px",
          cursor: "not-allowed",
          opacity: "0.55",
          overflowWrap: "anywhere",
        });
      } else {
        setStyles(itemElement, {
          padding: "4px 10px",
          borderRadius: "3px",
          cursor: "pointer",
          overflowWrap: "anywhere",
        });
      }
      itemElement.addEventListener("click", (event) => {
        try {
          event.preventDefault();
        } catch {
          // 事件对象不完整时忽略。
        }
        activate(index);
      });
      menuElement.append(itemElement);
      records.push({ element: itemElement, format: entry.format, disabled: entry.disabled });
    });
    menuElement.addEventListener("keydown", onMenuKeydown);

    const host = readMenuHost();
    if (host === null) {
      return;
    }
    try {
      host.append(menuElement);
    } catch {
      return;
    }
    menu = menuElement;
    items = records;
    activeIndex = -1;
    writeAttribute("aria-expanded", "true");
    const reposition = () => positionMenu(menuElement, exportButton, records.length, documentRef);
    reposition();
    const win = documentRef.defaultView;
    win?.addEventListener("resize", reposition);
    win?.addEventListener("scroll", reposition, true);
    win?.visualViewport?.addEventListener("resize", reposition);
    win?.visualViewport?.addEventListener("scroll", reposition);
    stopTracking = () => {
      win?.removeEventListener("resize", reposition);
      win?.removeEventListener("scroll", reposition, true);
      win?.visualViewport?.removeEventListener("resize", reposition);
      win?.visualViewport?.removeEventListener("scroll", reposition);
    };
    motion.open(menuElement);
    const firstEnabled = records.findIndex((record) => !record.disabled);
    focusItem(firstEnabled >= 0 ? firstEnabled : 0);
    try {
      options.onMenuOpen?.();
    } catch {
      // 宿主回调失败不影响菜单可用性。
    }
  };

  const onClick = (event: Event): void => {
    // capture 阶段先拦截：绝不触发宿主原生图片导出。即使之后格式读取失败也要拦。
    try {
      event.preventDefault();
      event.stopImmediatePropagation();
      event.stopPropagation();
    } catch {
      // 事件对象不完整时继续接管。
    }
    if (disposed) {
      return;
    }
    const formats = normalizeFormats(safeFormats());
    if (formats.length === 0) {
      return;
    }
    if (formats.length === 1) {
      execute(formats[0]);
      return;
    }
    if (menu !== null) {
      closeMenu();
      return;
    }
    openMenu();
  };

  const onOutside = (event: Event): void => {
    if (menu === null) {
      return;
    }
    const target = event.target;
    if (isWithin(menu, target) || isWithin(exportButton, target)) {
      return;
    }
    closeMenu(isWithin(menu, documentRef.activeElement));
  };

  const onDocumentKeydown = (event: Event): void => {
    if (menu === null) {
      return;
    }
    const key = typeof (event as KeyboardEvent).key === "string" ? (event as KeyboardEvent).key : "";
    if (key === "Escape") {
      preventAndStop(event);
      closeMenu();
      return;
    }
    // 菜单内按键由菜单自己的 keydown 处理器消费，避免同一事件被处理两次。
    if (isWithin(menu, event.target)) {
      return;
    }
    switch (key) {
      case "ArrowDown":
        preventAndStop(event);
        moveActive(1);
        return;
      case "ArrowUp":
        preventAndStop(event);
        moveActive(-1);
        return;
      case "Enter":
      case " ":
      case "Spacebar":
        preventAndStop(event);
        activate(activeIndex);
        return;
      case "Tab":
        closeMenu();
        return;
      default:
        return;
    }
  };

  const refresh = (): void => {
    if (disposed) {
      return;
    }
    closeMenu();
    syncButton();
  };

  const dispose = (): void => {
    if (disposed) {
      return;
    }
    disposed = true;
    closeMenu(false);
    motion.reset();
    removeListeners();
    restoreAttributes();
  };

  syncButton();
  register(exportButton, "click", onClick, true);
  register(documentRef, "click", onOutside, true);
  register(documentRef, "focusin", onOutside, true);
  register(documentRef, "keydown", onDocumentKeydown, true);

  return {
    dispose,
    refresh,
    menuOpen: () => menu !== null,
  };
}
