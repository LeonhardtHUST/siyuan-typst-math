/**
 * 公式历史的两个 UI（§9.4）：
 * 1. 公式编辑器右上角的检查点面板（只针对当前公式）；
 * 2. 插件设置里的文档浏览器（文档 → 公式 → 检查点）。
 *
 * 两者都不直接读写存储或内核：通过 `HistoryUiPort` 注入 index.ts 的实现，
 * 这样可以在 Node 里用极简 DOM 替身测试交互，也不会让 UI 持有第二个写路径。
 * 恢复必须显式二次确认；失败原因原样显示，不吞错。
 */

import {
  formulaKeyOf,
  type DocumentSummary,
  type FormulaCheckpoint,
  type HistoryDocument,
  type HistoryIndex,
} from "./types.ts";
import type { InlineInspection } from "./restore.ts";
import { t } from "../../i18n/index.ts";

export type HistoryUiResult<T> =
  | { readonly ok: true; readonly value: T }
  | { readonly ok: false; readonly reason: string };

export type HistoryUsage = Readonly<{
  documents: number;
  checkpoints: number;
  compressedBytes: number;
}>;

export type HistoryRestoreOutcome = Readonly<{
  ok: boolean;
  reason?: string;
  detail?: string;
  previousSource?: string;
}>;

export type HistoryUiPort = Readonly<{
  index: () => Promise<HistoryUiResult<HistoryIndex>>;
  document: (docId: string) => Promise<HistoryUiResult<HistoryDocument>>;
  inspectInline?: (checkpoint: FormulaCheckpoint) => Promise<InlineInspection>;
  restore: (checkpoint: FormulaCheckpoint, expectedMarkdown?: string) => Promise<HistoryRestoreOutcome>;
  clearAll: () => Promise<{ ok: boolean; reason?: string }>;
  stats: () => Promise<HistoryUiResult<HistoryUsage>>;
  copy?: (text: string) => Promise<boolean>;
}>;

type DocumentLike = { createElement(tag: string): any };
type ElementLike = {
  setAttribute(name: string, value: string): void;
  append(...nodes: any[]): void;
  addEventListener(type: string, listener: (event: unknown) => void): void;
  textContent?: string | null;
  focus?(): void;
  hidden?: boolean;
  disabled?: boolean;
  children?: unknown;
  value?: string;
};

export type FormulaFilter = Readonly<{
  docId: string;
  blockId: string;
  display: "block" | "inline";
  slot: number | null;
}>;

export type HistoryPanel = Readonly<{
  element: ElementLike;
  refresh: () => Promise<void>;
  dispose: () => void;
}>;

const zeroWidth = /[\u200b-\u200d\ufeff]/g;
const uiFont = 'var(--typst-math-ui-font, var(--b3-font-family, -apple-system, BlinkMacSystemFont, "Segoe UI", "HarmonyOS Sans", sans-serif))';
const monoFont = 'var(--typst-math-mono, var(--b3-font-family-code, "SFMono-Regular", Consolas, "Liberation Mono", monospace))';

const clean = (text: string, limit: number): string => {
  const value = String(text ?? "").replace(zeroWidth, "").replace(/\s+/g, " ").trim();
  return value.length <= limit ? value : `${value.slice(0, Math.max(0, limit - 1))}…`;
};

const formatTime = (epochMillis: number): string => {
  try {
    const date = new Date(epochMillis);
    const pad = (value: number) => String(value).padStart(2, "0");
    return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`;
  } catch {
    return String(epochMillis);
  }
};

const formatBytes = (bytes: number): string => {
  if (!Number.isFinite(bytes) || bytes <= 0) return "0 B";
  if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MiB`;
  if (bytes >= 1024) return `${Math.round(bytes / 1024)} KiB`;
  return `${bytes} B`;
};

const clearChildren = (container: ElementLike): void => {
  const target = container as unknown as {
    replaceChildren?: (...nodes: unknown[]) => void;
    children?: unknown;
    removeChild?: (node: unknown) => void;
  };
  if (typeof target.replaceChildren === "function") { target.replaceChildren(); return; }
  while ((target.children as unknown[] | undefined)?.length) {
    const first = (target.children as unknown[])[0];
    if (first === undefined || target.removeChild === undefined) break;
    target.removeChild(first);
  }
};

const button = (documentRef: DocumentLike, label: string, attributes: Record<string, string> = {}): ElementLike => {
  const element = documentRef.createElement("button") as ElementLike;
  element.setAttribute("type", "button");
  element.setAttribute("class", "b3-button b3-button--outline");
  for (const [name, value] of Object.entries(attributes)) element.setAttribute(name, value);
  element.textContent = label;
  return element;
};

const statusLine = (documentRef: DocumentLike, marker: string): ElementLike => {
  const status = documentRef.createElement("div") as ElementLike;
  status.setAttribute("role", "status");
  status.setAttribute("aria-live", "polite");
  status.setAttribute("data-history-status", marker);
  status.setAttribute("style", `margin-top:6px;font-size:11px;min-height:1em;font-family:${uiFont};color:var(--b3-theme-on-surface, #5f6368);`);
  return status;
};

const defaultCopy = async (text: string): Promise<boolean> => {
  try {
    const clipboard = (globalThis as { navigator?: { clipboard?: { writeText?: (value: string) => Promise<void> } } }).navigator?.clipboard;
    if (typeof clipboard?.writeText !== "function") return false;
    await clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
};

type CheckpointListOptions = Readonly<{
  documentRef: DocumentLike;
  port: HistoryUiPort;
  container: ElementLike;
  checkpoints: readonly FormulaCheckpoint[];
  emptyText: string;
  onChanged?: () => void;
  /** 原生编辑器历史浮窗：直接应用检查点到输入框，不写文档。 */
  onApply?: (checkpoint: FormulaCheckpoint) => void;
}>;

/** 前文靠右、后文靠左，让最接近公式的文字始终留在分隔线两侧。 */
const checkpointContext = (documentRef: DocumentLike, checkpoint: FormulaCheckpoint): ElementLike => {
  const context = documentRef.createElement("div") as ElementLike;
  context.setAttribute("data-history-context", "1");
  context.setAttribute("style", `display:flex;align-items:center;justify-content:center;gap:8px;min-width:0;overflow:hidden;white-space:nowrap;font-size:11px;line-height:18px;color:var(--b3-theme-on-surface,#5f6368);font-family:${uiFont};`);
  const { before, after } = checkpoint.context;
  if (!before && !after) {
    context.textContent = t("historyUi.contextNone");
    return context;
  }
  const excerpt = (side: "before" | "after", value: string): ElementLike => {
    const slot = documentRef.createElement("span") as ElementLike;
    const left = side === "before";
    const mask = `linear-gradient(to ${left ? "right" : "left"},transparent,#000 min(2em,25%))`;
    slot.setAttribute("data-history-context-side", side);
    slot.setAttribute("style", `display:flex;justify-content:${left ? "flex-end" : "flex-start"};min-width:0;max-width:${before && after ? "calc(50% - 9px)" : "calc(100% - 10px)"};overflow:hidden;-webkit-mask-image:${mask};mask-image:${mask};`);
    const text = documentRef.createElement("span") as ElementLike;
    text.setAttribute("style", "flex:none;");
    text.textContent = value;
    slot.append(text);
    return slot;
  };
  const divider = documentRef.createElement("span") as ElementLike;
  divider.setAttribute("data-history-divider", "1");
  divider.setAttribute("aria-hidden", "true");
  divider.setAttribute("style", "flex:0 0 2px;height:1em;border-radius:1px;background:currentColor;opacity:.45;");
  if (before) context.append(excerpt("before", before));
  context.append(divider);
  if (after) context.append(excerpt("after", after));
  return context;
};

/** 检查点列表：最新在前；恢复是两段式（先确认，再写）。 */
const renderCheckpoints = (options: CheckpointListOptions): void => {
  const { documentRef, port, container, checkpoints } = options;
  clearChildren(container);
  const status = statusLine(documentRef, "panel");
  let previousCopyStatus: ElementLike | undefined;
  if (checkpoints.length === 0) {
    const empty = documentRef.createElement("div") as ElementLike;
    empty.setAttribute("data-history-empty", "1");
    empty.setAttribute("style", `padding:18px 8px;text-align:center;font-size:12px;color:var(--b3-theme-on-surface, #5f6368);font-family:${uiFont};`);
    empty.textContent = options.emptyText;
    container.append(empty);
    return;
  }
  const ordered = [...checkpoints].sort((left, right) => right.capturedAt - left.capturedAt);
  const applyMode = typeof options.onApply === "function";
  let dismissConfirmation: (() => void) | undefined;
  const actionButton = (label: string, attributes: Record<string, string>): ElementLike => {
    const action = button(documentRef, label, attributes);
    action.setAttribute("class", "b3-button b3-button--text");
    // 浮窗的触屏样式会用 min-height 扩大热区。
    action.setAttribute("style", `${applyMode ? "height:28px;padding:0 6px;" : "min-height:28px;padding:0 8px;"}font-size:12px;font-family:${uiFont};`);
    return action;
  };
  let busy = false;
  ordered.forEach((checkpoint, index) => {
    const copyOnly = checkpoint.display === "inline" &&
      (checkpoint.context.inlineSiblings === undefined || (!applyMode && !port.inspectInline));
    const row = documentRef.createElement("div") as ElementLike;
    row.setAttribute("data-history-checkpoint", checkpoint.id);
    row.setAttribute("style", `padding:${applyMode ? 5 : 10}px 2px;${index === 0 ? "" : "border-top:1px solid var(--b3-border-color,#ddd);"}`);
    row.setAttribute("data-history-row", "1");
    const time = documentRef.createElement("div") as ElementLike;
    time.setAttribute("style", `display:flex;flex-wrap:wrap;align-items:center;gap:2px 6px;font-size:11px;line-height:16px;color:var(--b3-theme-on-surface, #5f6368);font-family:${uiFont};`);
    const date = documentRef.createElement("span") as ElementLike;
    date.textContent = formatTime(checkpoint.capturedAt);
    const badge = documentRef.createElement("span") as ElementLike;
    badge.setAttribute("data-history-kind", checkpoint.display);
    badge.setAttribute("style", `padding:1px 5px;border-radius:3px;background:var(--b3-theme-primary-lightest, rgba(53,117,240,.12));color:var(--b3-theme-primary, #3575f0);font-size:10px;line-height:15px;font-family:${uiFont};`);
    badge.textContent = checkpoint.display === "block" ? t("historyUi.kind.block") : t("historyUi.kind.inline", { index: (checkpoint.slot ?? 0) + 1 });
    time.append(date, badge);
    const source = documentRef.createElement("pre") as ElementLike;
    source.setAttribute("data-history-source", "1");
    const spacing = applyMode ? "margin:2px 0;padding:3px 6px;" : "margin:6px 0;padding:6px 8px;";
    source.setAttribute("style", `${spacing}border-radius:4px;background:var(--b3-theme-surface-light, rgba(127,127,127,.08));white-space:pre-wrap;word-break:break-word;font-family:${monoFont};font-size:12px;line-height:18px;font-weight:400;max-height:54px;overflow:hidden;display:-webkit-box;-webkit-line-clamp:3;-webkit-box-orient:vertical;color:var(--b3-theme-on-background, #222);`);
    source.textContent = clean(checkpoint.source, 400);
    const context = checkpointContext(documentRef, checkpoint);
    const actions = documentRef.createElement("div") as ElementLike;
    actions.setAttribute("style", applyMode
      ? "display:flex;flex-wrap:wrap;justify-content:flex-end;gap:2px;margin-left:auto;"
      : "display:flex;flex-wrap:wrap;justify-content:flex-end;gap:6px;margin-top:6px;");
    const copyStatus = applyMode ? statusLine(documentRef, "copy") : status;
    if (applyMode) {
      copyStatus.setAttribute("style", "text-align:right;font-size:11px;color:var(--b3-theme-on-surface,#5f6368);");
      time.append(actions);
    }
    const copy = actionButton(t("historyUi.copy"), { "data-history-copy": checkpoint.id });
    copy.addEventListener("click", (event) => {
      try { (event as { stopPropagation?: () => void }).stopPropagation?.(); } catch { /* ignore */ }
      if (previousCopyStatus) previousCopyStatus.textContent = "";
      previousCopyStatus = copyStatus;
      void (async () => {
        const ok = await (port.copy ?? defaultCopy)(checkpoint.source).catch(() => false);
        if (previousCopyStatus === copyStatus) copyStatus.textContent = ok ? t("historyUi.copied") : t("historyUi.copyFailed");
      })();
    });
    const restore = applyMode || copyOnly ? null : actionButton(t("historyUi.restore"), { "data-history-restore": checkpoint.id });
    actions.append(copy);
    if (restore !== null) actions.append(restore);
    row.append(time, source, context, applyMode ? copyStatus : actions);
    if (copyOnly) {
      const note = documentRef.createElement("div") as ElementLike;
      note.textContent = t("historyUi.inlineUnverified");
      row.append(note);
      container.append(row);
      return;
    }
    if (applyMode) {
      const apply = actionButton(t("historyUi.apply"), { "data-history-apply": checkpoint.id });
      apply.addEventListener("click", () => options.onApply?.(checkpoint));
      actions.append(apply);
      container.append(row);
      return;
    }

    const confirmBox = documentRef.createElement("div") as ElementLike;
    confirmBox.setAttribute("data-history-confirm", checkpoint.id);
    confirmBox.setAttribute("style", "margin-top:4px;font-size:12px;display:none;");
    const warning = documentRef.createElement("div") as ElementLike;
    warning.textContent = t("historyUi.restoreWarning");
    const yes = button(documentRef, t("historyUi.restoreConfirm"), { "data-history-confirm-yes": checkpoint.id });
    const no = button(documentRef, t("common.cancel"), { "data-history-confirm-no": checkpoint.id });
    const change = documentRef.createElement("pre") as ElementLike;
    change.setAttribute("style", "white-space:pre-wrap;overflow-wrap:anywhere;max-height:12em;overflow:auto");
    confirmBox.setAttribute("role", "group");
    confirmBox.setAttribute("aria-label", t("historyUi.restoreWarning"));
    confirmBox.append(warning, change, yes, no);
    row.append(confirmBox);

    let expectedMarkdown: string | undefined;
    const setConfirm = (visible: boolean) => {
      if (!visible) expectedMarkdown = undefined;
      dismissConfirmation = visible ? () => setConfirm(false) : undefined;
      confirmBox.setAttribute("style", `margin-top:4px;font-size:12px;display:${visible ? "block" : "none"};`);
      confirmBox.hidden = !visible;
      if (restore !== null) {
        restore.disabled = visible;
        restore.setAttribute("aria-expanded", String(visible));
      }
      if (visible) no.focus?.();
    };
    const markUnverified = () => {
      if (restore !== null) restore.hidden = true;
      status.textContent = t("historyUi.inlineUnverified");
    };
    setConfirm(false);
    restore?.addEventListener("click", (event) => {
      try { (event as { stopPropagation?: () => void }).stopPropagation?.(); } catch { /* ignore */ }
      if (busy || restore.hidden) return;
      dismissConfirmation?.();
      status.textContent = t("historyUi.restoreRecheck");
      if (checkpoint.display === "block") {
        setConfirm(true);
        return;
      }
      busy = true;
      void (async () => {
        try {
          const inspected = await port.inspectInline?.(checkpoint);
          if (inspected?.ok !== true) {
            markUnverified();
            return;
          }
          expectedMarkdown = inspected.before;
          change.textContent = `− ${inspected.previousSource}\n+ ${checkpoint.source}`;
          setConfirm(true);
        } catch {
          markUnverified();
        } finally {
          busy = false;
        }
      })();
    });
    yes.addEventListener("click", () => {
      if (busy || confirmBox.hidden || (checkpoint.display === "inline" && expectedMarkdown === undefined)) return;
      busy = true;
      yes.disabled = no.disabled = true;
      status.textContent = t("historyUi.restoring");
      void (async () => {
        let result: HistoryRestoreOutcome;
        try {
          result = await port.restore(checkpoint, expectedMarkdown);
        } catch (error) {
          result = { ok: false, reason: "write-failed", detail: String(error) };
        } finally {
          setConfirm(false);
          yes.disabled = no.disabled = false;
          busy = false;
        }
        if (result.ok) {
          status.textContent = result.previousSource !== undefined ? t("historyUi.restoredReplaced") : t("historyUi.restored");
          options.onChanged?.();
          return;
        }
        if (result.reason === "slot-unverified" || result.reason === "slot-missing") {
          markUnverified();
          return;
        }
        status.textContent = result.detail === undefined
          ? t("historyUi.restoreFailed", { reason: result.reason ?? "unknown" })
          : t("historyUi.restoreFailedDetail", { reason: result.reason ?? "unknown", detail: result.detail });
        if (result.reason === "readback-failed" || result.reason === "readback-mismatch" || result.reason === "slot-count-changed") {
          status.textContent += " " + t("historyUi.checkNote");
        }
      })();
    });
    const cancel = () => {
      if (busy) return;
      setConfirm(false);
      restore?.focus?.();
    };
    no.addEventListener("click", cancel);
    confirmBox.addEventListener("keydown", event => {
      const key = event as KeyboardEvent;
      if (key.key !== "Escape" || key.isComposing || confirmBox.hidden) return;
      key.preventDefault();
      key.stopPropagation();
      cancel();
    });
    container.append(row);
  });
  if (!applyMode) container.append(status);
};

export type SessionHistory = Readonly<{
  read(): { states: readonly { value: string; end?: number; origin?: "document" | "checkpoint" | "edit" }[]; current: number };
  jump(index: number): void;
  subscribe(refresh: () => void): () => void;
}>;

export type FormulaHistoryPanelOptions = Readonly<{
  session?: SessionHistory;
  port: HistoryUiPort;
  filter: FormulaFilter;
  onClose?: () => void;
  /** 直接在公式输入框中应用；设置面板浏览器不传。 */
  onApply?: (checkpoint: FormulaCheckpoint) => void;
}>;

const compactButton = (doc: DocumentLike, label: string, key: string, action: () => void) => {
  const control = button(doc, label, { ["data-history-" + key]: "1" });
  control.setAttribute("class", "b3-button b3-button--text");
  control.setAttribute("style", `font:12px/18px ${uiFont};padding:2px 6px;min-height:24px;flex:none;`);
  control.addEventListener("click", action);
  return control;
};

// Keep the current state in view without mounting hundreds of full formula sources.
function mountSession(doc: DocumentLike, panel: ElementLike, session: SessionHistory) {
  const list = doc.createElement("section") as ElementLike;
  list.setAttribute("data-history-session", "1");
  list.setAttribute("style", "margin:0 10px;");
  panel.append(list);
  const pageSize = 6;
  let disposed = false;
  const render = (page?: number) => {
    if (disposed) return;
    clearChildren(list);
    const { states, current } = session.read();
    if (!states[current]) return;
    const count = states.length;
    const offset = page ?? Math.floor((count - current - 1) / pageSize) * pageSize;
    const heading = doc.createElement("div") as ElementLike;
    heading.setAttribute("style", "display:flex;align-items:center;gap:4px;padding:5px 0;font-size:12px;");
    const title = doc.createElement("span") as ElementLike;
    title.setAttribute("style", "flex:1;");
    title.textContent = t("historyUi.session", { current: current + 1, count });
    heading.append(title);
    if (count > pageSize) {
      const newer = compactButton(doc, t("historyUi.newer"), "newer", () => render(offset - pageSize));
      const older = compactButton(doc, t("historyUi.older"), "older", () => render(offset + pageSize));
      newer.disabled = offset === 0;
      older.disabled = offset + pageSize >= count;
      heading.append(newer, older);
    }
    list.append(heading);
    for (let i = count - offset - 1; i >= Math.max(0, count - offset - pageSize); i--) {
      const state = states[i];
      const row = doc.createElement("div") as ElementLike;
      row.setAttribute("data-history-state", String(i));
      row.setAttribute("style", "display:flex;align-items:center;gap:6px;padding:1px 4px;border-radius:4px;min-height:24px;" +
        (i === current ? "background:var(--b3-theme-primary-lightest,#3575f01f);" : ""));
      // Crop around the caret so successive edits far into a draft are distinguishable.
      const from = Math.max(0, (state.end ?? 0) - 18);
      const code = doc.createElement("span") as ElementLike;
      code.setAttribute("style", `font:12px/18px ${monoFont};flex:1;min-width:0;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;`);
      code.textContent = state.value ? (from ? "…" : "") + clean(state.value.slice(from, from + 120), 120) : t("historyUi.blank");
      if (state.origin === "document" || state.origin === "checkpoint") {
        const origin = doc.createElement("span") as ElementLike;
        origin.setAttribute("style", "flex:none;font-size:11px;color:var(--b3-theme-on-surface);");
        origin.textContent = t(state.origin === "document" ? "historyUi.documentVersion" : "historyUi.filled");
        row.append(origin);
      }
      row.append(code);
      if (i === current) {
        row.setAttribute("aria-current", "step");
        const marker = doc.createElement("span") as ElementLike;
        marker.setAttribute("style", "font-size:12px;padding:0 6px;color:var(--b3-theme-primary);");
        marker.textContent = t("historyUi.current");
        row.append(marker);
      } else {
        const key = i > current ? "redo" : "undo";
        const action = compactButton(doc, t("historyUi." + key), key, () => {
          if (!disposed && session.read().states[i]?.value === state.value) session.jump(i);
        });
        row.append(action);
      }
      list.append(row);
    }
    const saved = doc.createElement("div") as ElementLike;
    saved.setAttribute("style", "margin-top:6px;padding-top:6px;border-top:1px solid var(--b3-border-color,#ddd);font-size:12px;");
    saved.textContent = t("historyUi.saved");
    list.append(saved);
  };
  render();
  const unsubscribe = session.subscribe(() => render());
  return () => { disposed = true; unsubscribe(); };
}

/** 当前公式的会话状态与持久检查点。 */
export function createFormulaHistoryPanel(
  documentRef: DocumentLike,
  options: FormulaHistoryPanelOptions,
): HistoryPanel {
  const element = documentRef.createElement("div") as ElementLike;
  element.setAttribute("data-formula-history", "1");
  element.setAttribute("role", "dialog");
  element.setAttribute("aria-label", t("historyUi.title"));
  element.setAttribute("style", `border:0;border-radius:0;padding:0;background:transparent;max-height:none;overflow:visible;font-family:${uiFont};`);
  const header = documentRef.createElement("div") as ElementLike;
  header.setAttribute("data-history-header", "1");
  header.setAttribute("style", `display:flex;align-items:center;justify-content:space-between;gap:8px;padding:2px 2px 8px;border-bottom:1px solid var(--b3-border-color,#ddd);font-family:${uiFont};`);
  const title = documentRef.createElement("strong") as ElementLike;
  title.textContent = t("historyUi.panelTitle");
  title.setAttribute("style", "font-size:13px;font-weight:600;line-height:20px;letter-spacing:.01em;");
  const close = button(documentRef, "×", { "data-history-close": "1" });
  close.setAttribute("class", "b3-button b3-button--text");
  close.setAttribute("aria-label", t("common.close"));
  close.setAttribute("title", t("common.close"));
  close.setAttribute("style", `min-width:24px;height:24px;padding:0;font-size:18px;line-height:22px;font-family:${uiFont};`);
  close.addEventListener("click", () => options.onClose?.());
  header.append(title, close);
  const body = documentRef.createElement("div") as ElementLike;
  body.setAttribute("data-history-list", "1");
  element.append(header);
  const disposeSession = options.session && mountSession(documentRef, element, options.session);
  element.append(body);
  let disposed = false;
  const refresh = async (): Promise<void> => {
    if (disposed) return;
    clearChildren(body);
    const loading = documentRef.createElement("div") as ElementLike;
    loading.textContent = t("historyUi.loading");
    body.append(loading);
    const result = await options.port.document(options.filter.docId);
    if (disposed) return;
    if (result.ok === false) {
      clearChildren(body);
      const error = documentRef.createElement("div") as ElementLike;
      error.setAttribute("data-history-error", "1");
      error.textContent = t("historyUi.readFailed", { reason: result.reason });
      body.append(error);
      return;
    }
    const key = `${options.filter.docId}\u0000${options.filter.blockId}\u0000${options.filter.display}\u0000${options.filter.slot === null ? "" : String(options.filter.slot)}`;
    const mine = result.value.checkpoints.filter((checkpoint) => formulaKeyOf(checkpoint) === key);
    renderCheckpoints({
      documentRef, port: options.port, container: body, checkpoints: mine,
      emptyText: t("historyUi.emptyFormula"),
      onChanged: () => { void refresh(); },
      ...(options.onApply === undefined ? {} : { onApply: options.onApply }),
    });
  };
  return {
    element,
    refresh,
    dispose() { if (!disposed) disposeSession?.(); disposed = true; clearChildren(element); },
  };
}

export type HistoryBrowserOptions = Readonly<{
  port: HistoryUiPort;
  onClose?: () => void;
  initialDocId?: string;
}>;

/** 设置面板里的文档历史浏览器。 */
export function createHistoryBrowser(
  documentRef: DocumentLike,
  options: HistoryBrowserOptions,
): HistoryPanel {
  const element = documentRef.createElement("div") as ElementLike;
  element.setAttribute("data-history-browser-panel", "1");
  element.setAttribute("style", "border:1px solid var(--b3-border-color,#ddd);border-radius:4px;padding:8px;max-height:60vh;overflow:auto;background:var(--b3-theme-background,#fff);");
  const header = documentRef.createElement("div") as ElementLike;
  header.setAttribute("style", "display:flex;gap:8px;align-items:center;justify-content:space-between;margin-bottom:6px;");
  const title = documentRef.createElement("strong") as ElementLike;
  title.textContent = t("historyUi.title");
  const close = button(documentRef, t("common.close"), { "data-history-close": "1" });
  close.addEventListener("click", () => options.onClose?.());
  header.append(title, close);
  const summary = documentRef.createElement("div") as ElementLike;
  summary.setAttribute("data-history-usage", "1");
  summary.setAttribute("style", "font-size:12px;opacity:.85;margin-bottom:6px;");
  const body = documentRef.createElement("div") as ElementLike;
  body.setAttribute("data-history-browser-list", "1");
  const status = statusLine(documentRef, "browser");
  element.append(header, summary, body, status);

  let disposed = false;
  let selectedDocId: string | null = null;
  let confirmClear = false;

  const showDocuments = async (): Promise<void> => {
    selectedDocId = null;
    clearChildren(body);
    const indexResult = await options.port.index();
    if (disposed) return;
    if (indexResult.ok === false) {
      summary.textContent = t("historyUi.usageUnavailable");
      const error = documentRef.createElement("div") as ElementLike;
      error.setAttribute("data-history-error", "1");
      error.textContent = t("historyUi.indexReadFailed", { reason: indexResult.reason });
      body.append(error);
      return;
    }
    const index: HistoryIndex = indexResult.value;
    const stats = await options.port.stats();
    if (disposed) return;
    summary.textContent = stats.ok
      ? t("historyUi.usage", {
          documents: stats.value.documents,
          checkpoints: stats.value.checkpoints,
          bytes: formatBytes(stats.value.compressedBytes),
        })
      : t("historyUi.usageUnavailable");
    const documents = [...index.documents].sort((left, right) => right.updatedAt - left.updatedAt);
    if (documents.length === 0) {
      const empty = documentRef.createElement("div") as ElementLike;
      empty.setAttribute("data-history-empty", "1");
      empty.textContent = t("historyUi.emptyBrowser");
      body.append(empty);
      return;
    }
    const list = documentRef.createElement("div") as ElementLike;
    for (const document of documents) {
      const row = documentRef.createElement("button") as ElementLike;
      row.setAttribute("type", "button");
      row.setAttribute("class", "b3-button b3-button--outline");
      row.setAttribute("data-history-document", document.docId);
      row.setAttribute("style", "display:block;text-align:start;width:100%;margin:2px 0;white-space:normal;overflow-wrap:anywhere;height:auto;");
      row.textContent = [
        clean(document.title || document.docId, 60),
        t("historyUi.checkpointCount", { count: document.checkpointCount }),
        formatBytes(document.compressedBytes),
      ].join(" · ");
      row.addEventListener("click", () => { void showDocument(document); });
      list.append(row);
    }
    body.append(list);

    const clear = button(documentRef, confirmClear ? t("historyUi.clearConfirm") : t("historyUi.clearAll"), { "data-history-clear": confirmClear ? "confirm" : "ask" });
    clear.addEventListener("click", () => {
      if (!confirmClear) {
        confirmClear = true;
        status.textContent = t("historyUi.clearWarning");
        void showDocuments();
        return;
      }
      confirmClear = false;
      status.textContent = t("historyUi.clearing");
      void (async () => {
        const result = await options.port.clearAll();
        if (disposed) return;
        status.textContent = result.ok ? t("historyUi.cleared") : t("historyUi.clearFailed", { reason: result.reason ?? "unknown" });
        await showDocuments();
      })();
    });
    body.append(clear);
  };

  const showDocument = async (document: DocumentSummary): Promise<void> => {
    selectedDocId = document.docId;
    clearChildren(body);
    const back = button(documentRef, t("historyUi.backToDocuments"), { "data-history-back": "1" });
    back.addEventListener("click", () => { void showDocuments(); });
    const heading = documentRef.createElement("div") as ElementLike;
    heading.setAttribute("style", "font-weight:600;margin:6px 0;");
    heading.textContent = clean(document.title || document.docId, 80);
    body.append(back, heading);
    const result = await options.port.document(document.docId);
    if (disposed) return;
    if (result.ok === false) {
      const error = documentRef.createElement("div") as ElementLike;
      error.setAttribute("data-history-error", "1");
      error.textContent = t("historyUi.documentReadFailed", { reason: result.reason });
      body.append(error);
      return;
    }
    const groups = new Map<string, FormulaCheckpoint[]>();
    for (const checkpoint of result.value.checkpoints) {
      const key = formulaKeyOf(checkpoint);
      const group = groups.get(key);
      if (group === undefined) groups.set(key, [checkpoint]);
      else group.push(checkpoint);
    }
    const list = documentRef.createElement("div") as ElementLike;
    list.setAttribute("data-history-formulas", "1");
    for (const [key, checkpoints] of groups) {
      const latest = [...checkpoints].sort((left, right) => right.capturedAt - left.capturedAt)[0];
      const row = documentRef.createElement("button") as ElementLike;
      row.setAttribute("type", "button");
      row.setAttribute("class", "b3-button b3-button--outline");
      row.setAttribute("data-history-formula", key);
      row.setAttribute("style", "display:block;text-align:start;width:100%;margin:2px 0;white-space:normal;overflow-wrap:anywhere;height:auto;");
      row.textContent = [
        latest.display === "block" ? t("historyUi.kind.block") : t("historyUi.kind.inlineShort", { index: (latest.slot ?? 0) + 1 }),
        t("historyUi.checkpointCount", { count: checkpoints.length }),
        clean(latest.source, 40),
      ].join(" · ");
      row.addEventListener("click", () => {
          clearChildren(body);
        const backButton = button(documentRef, t("historyUi.backToDocuments"), { "data-history-back": "1" });
        backButton.addEventListener("click", () => { void showDocuments(); });
        const backFormula = button(documentRef, t("historyUi.backToFormulas"), { "data-history-back-formula": "1" });
        backFormula.addEventListener("click", () => { void showDocument(document); });
        const label = documentRef.createElement("div") as ElementLike;
        label.setAttribute("style", "font-weight:600;margin:6px 0;");
        label.textContent = clean(latest.source, 80);
        const checkpointsBox = documentRef.createElement("div") as ElementLike;
        checkpointsBox.setAttribute("data-history-checkpoints", "1");
        body.append(backButton, backFormula, label, checkpointsBox);
        renderCheckpoints({
          documentRef, port: options.port, container: checkpointsBox, checkpoints,
          emptyText: t("historyUi.emptyFormulaInDocument"),
          onChanged: () => { void showDocument(document); },
        });
      });
      list.append(row);
    }
    body.append(list);
  };

  return {
    element,
    refresh: async () => {
      if (disposed) return;
      if (selectedDocId !== null) return;
      await showDocuments();
    },
    dispose() { disposed = true; clearChildren(element); },
    // 初始化时按需加载：index.ts 打开面板后调用 refresh()，避免设置页一打开就读存储。
  };
}
