import { copyEditorSelection } from "./formula-copy.ts";
import { installTypingFocus } from "./typing-focus.ts";
import { revealEditorCaret } from "./editor-caret.ts";
import { panelPopupMotion } from "./panel-motion.ts";
import { installPanelViewport, revealOption, trackPanelPopup } from "./panel-viewport.ts";
import { revealFormula } from "./formula-visibility.ts";
import { installExpressionHover, type ExpressionHover } from "./expression-hover.ts";
import { editorMetrics, type AppearanceSource } from "./appearance.ts";
import { installAssistance, type AssistanceOptions } from "./assistance.ts";
import { isMathText } from "./correction.ts";
import { currentLocale } from "../i18n/index.ts";
import type { CompileDiagnostic } from "../renderer/compile-outcome.ts";
import {
  getMathCompletions,
  tokenizeMathSource,
  type MathCompletion,
  type MathDialect,
  type MathTokenKind,
} from "./math-language.ts";
import {
  installSelectionWrapping,
  type SelectionWrapFailureReason,
  type SelectionWrappingController,
} from "./selection-wrapping.ts";
import {
  applyShiftTab,
  applyTab,
  defaultIndentOptions,
  normalizeIndentOptions,
  type IndentOptions,
} from "../features/editor-indent/indent-policy.ts";
import {
  installIndentGuides,
  type IndentGuides,
} from "../features/editor-indent/indent-guides.ts";
import { planIndentedNewline } from "../features/editor-indent/newline.ts";
import { commitIndentEdit } from "../features/editor-indent/textarea-indent.ts";

export type NativeMathEditorContext = Readonly<{
  protyle: unknown;
  renderElement: HTMLElement;
  blockElement: HTMLElement | null;
  textarea: HTMLTextAreaElement;
  source: string;
}>;

export type NativeMathEditorNoticeReason =
  | "block-replaced"
  | "dialect-fallback"
  | "highlight-plain"
  | "completion-stale"
  | "completion-unavailable"
  | "completion-mismatch"
  | `wrap-failed:${SelectionWrapFailureReason}`;

/** 缩进设定以闭包注入（PLAN-20261208 §3.1）：本模块不读取设置，运行中每次按键重新取值。 */
export type NativeMathEditorIndentOptions = Readonly<{
  options: () => { mode: "tab" | "spaces"; width: number };
  guides: () => boolean;
}>;

export type NativeMathEditorSourceInput = Readonly<{
  source: string;
  composing: boolean;
  renderElement: HTMLElement;
  textarea: HTMLTextAreaElement;
  protyle: unknown;
}>;

export type NativeMathEditorEnterAction = "finish" | "newline";

export type NativeMathEditorEnterTarget =
  | "nextLineStart"
  | "nextLineEnd"
  | "newLine";

/** finish 提交后的焦点移动上下文；只读，调用方不得借此改写编辑器 DOM。 */
export type NativeMathEditorFinishContext = Readonly<{
  renderElement: HTMLElement;
  textarea: HTMLTextAreaElement;
  panel: Element;
  blockElement: HTMLElement | null;
}>;

/** Enter / Shift+Enter 语义以闭包注入（PLAN-20261209 §2.3）；缺省时完全不接管 Enter。 */
export type NativeMathEditorEnterOptions = Readonly<{
  /** 按真实 shiftKey 解析动作；抛异常/返回非法值时放弃接管，交宿主默认行为。 */
  resolve: (shiftKey: boolean) => Readonly<{
    action: NativeMathEditorEnterAction;
    target: NativeMathEditorEnterTarget;
  }>;
  /** finish 提交后移动焦点；返回 false 表示未移动。异常不得影响提交。 */
  moveAfterFinish?: (
    target: NativeMathEditorEnterTarget,
    context: NativeMathEditorFinishContext,
  ) => boolean | void;
}>;

export type NativeMathEditorEnhancerOptions = Readonly<{
  hover?: (element: HTMLElement) => ExpressionHover;
  assistance?: AssistanceOptions;
  appearance?: AppearanceSource;
  resolveDialect: (context: NativeMathEditorContext) => MathDialect;
  onNotice?: (reason: string) => void;
  /** 缺省时保持改动前的 Tab 行为（交给宿主）与固定 `tab-size: 4`。 */
  indent?: NativeMathEditorIndentOptions;
  /** 输入变化通知（公式历史捕获用）；IME 组合期间不调用，异常不影响编辑。 */
  onSourceChange?: (input: NativeMathEditorSourceInput) => void;
  /** Ctrl/Cmd+S：立即提交公式，保持面板打开。 */
  onSaveShortcut?: (input: NativeMathEditorSourceInput) => void;
  /**
   * 公式编辑器开关通知。宿主在关闭后可能仍残留 `data-editing="true"`，因此索引不能
   * 只依赖 DOM 属性判断冻结；这里给出显式生命周期（打开一次、关闭一次）。
   */
  onEditingChange?: (open: boolean, renderElement: HTMLElement) => void;
  /** Enter/Shift+Enter 语义；缺省时 Enter 保持宿主默认换行、不派发任何合成事件。 */
  enter?: NativeMathEditorEnterOptions;
  /** 面板文案注入（#6 刷新按钮改名）；缺省或不返回非空文案时不改宿主 DOM。 */
  labels?: () => { autoRefresh: string };
  /**
   * 面板就绪后的增强入口（#7 导出菜单）：返回值在 dispose 时调用一次，用于移除
   * capture 监听、关闭菜单并恢复宿主按钮文案。异常不影响编辑。
   */
  onPanelReady?: (panel: Element, renderElement: HTMLElement) => (() => void) | null | void;
}>;

export type NativeMathEditorEnhancer = Readonly<{
  reconcileReplacements: (protyle: unknown, records: readonly MutationRecord[]) => void;
  diagnostics: (target: HTMLElement, body: string, items: readonly CompileDiagnostic[]) => void;
  enhance: (detail: unknown) => boolean;
  dispose: () => void;
}>;

type StyleField = {
  element: HTMLElement;
  property: string;
  previousValue: string;
  previousPriority: string;
  appliedValue: string;
};

type ListenerRecord = Readonly<{
  target: Element;
  type: string;
  listener: EventListener;
  capture: boolean;
}>;

type AttributeField = {
  original: string | null;
  applied: string;
};

/** #6：面板 header 刷新按钮的文案覆盖记录；dispose 时只恢复仍是我们写入的字段。 */
type RefreshLabelField = {
  element: Element;
  originalTitle: string | null;
  originalAriaLabel: string | null;
  applied: string;
};

type SuggestionOption = Readonly<{
  element: HTMLElement;
  entry: MathCompletion;
}>;

type SuggestionState = {
  listeners: ListenerRecord[];
  options: SuggestionOption[];
  selectedIndex: number;
  sourceAtOpen: string;
  selectionStart: number;
  selectionEnd: number;
  listbox: HTMLElement;
  placement: ReturnType<typeof trackPanelPopup>;
};

type ResizeObserverLike = Readonly<{
  observe: (target: Element) => void;
  disconnect: () => void;
}>;

type ResizeObserverConstructor = new (
  callback: () => void,
) => ResizeObserverLike;

type NativeMathEditor = {
  binding?: ReturnType<typeof captureBlockBinding>;
  panel: Element;
  renderElement: HTMLElement;
  blockElement: HTMLElement | null;
  protyle: unknown;
  document: Document;
  textarea: HTMLTextAreaElement;
  originalParent: Element;
  wrapper: HTMLElement;
  overlay: HTMLElement;
  listboxId: string;
  styleFields: StyleField[];
  listeners: ListenerRecord[];
  attributes: Map<string, AttributeField>;
  disposeTypingFocus?: () => void;
  disposeHover?: () => void;
  disposeViewport?: () => void;
  completionMotion: ReturnType<typeof panelPopupMotion>;
  assist?: ReturnType<typeof installAssistance>;
  stopAppearance?: () => void;
  wrapping: SelectionWrappingController;
  mutationObserver: MutationObserver | null;
  resizeObserver: ResizeObserverLike | null;
  revealPending?: boolean;
  trackingPreview?: boolean;
  suggestion: SuggestionState | null;
  guides: IndentGuides | null;
  refreshLabel: RefreshLabelField | null;
  panelDispose: (() => void) | null;
  /** 已向索引报告的编辑状态，避免重复回调。 */
  editingActive: boolean;
  /** finish 提交窗口内的防重入标记；微任务收尾或 dispose 时清除。 */
  enterPending: boolean;
  saveAfterComposition: boolean;
  composing: boolean;
  suppressSuggestions: boolean;
  lastSource: string | null;
  lastDialect: MathDialect | null;
  notified: Set<string>;
  disposed: boolean;
};

const maxHighlightTokens = 1024;

const refreshButtonSelector = '[data-type="refresh"]';
const autoRefreshLabelMarker = "data-typst-auto-refresh-label";
const enterActions: ReadonlySet<string> = new Set(["finish", "newline"]);
const enterTargets: ReadonlySet<string> = new Set([
  "nextLineStart",
  "nextLineEnd",
  "newLine",
]);

type EnterIntent = Readonly<{
  action: NativeMathEditorEnterAction;
  target: NativeMathEditorEnterTarget;
}>;

type KeyboardEventConstructor = new (
  type: string,
  init?: KeyboardEventInit,
) => KeyboardEvent;

type InputEventConstructor = new (
  type: string,
  init?: InputEventInit,
) => InputEvent;

type EventConstructor = new (type: string, init?: EventInit) => Event;

const tokenColors: Record<MathTokenKind, string> = {
  plain: "var(--b3-theme-on-background, #1f2328)",
  comment: "var(--b3-theme-on-surface, #6e7781)",
  string: "var(--b3-card-success-color, #116329)",
  command: "var(--b3-theme-primary, #6639ba)",
  keyword: "var(--b3-card-error-color, #cf222e)",
  symbol: "var(--b3-card-info-color, #0550ae)",
  // 标识符与普通文本分开着色：否则像 A x_i = lambda_i x_i 这种公式
  // 看起来“没有高亮”，用户无法确认语法层是否生效。
  identifier: "var(--b3-card-info-color, #0550ae)",
  function: "var(--b3-card-warning-color, #953800)",
  number: "var(--b3-card-error-color, #953800)",
  bracket: "var(--b3-theme-on-surface, #57606a)",
  operator: "var(--b3-theme-on-surface, #57606a)",
};

type ExecCommand = (
  commandId: string,
  showUI?: boolean,
  value?: string,
) => boolean;

const asRecord = (value: unknown): Record<string, unknown> | null => {
  if (typeof value !== "object" || value === null) {
    return null;
  }
  return value as Record<string, unknown>;
};

const isElement = (value: unknown): value is Element => {
  const record = asRecord(value);
  if (!record) {
    return false;
  }
  return (
    typeof record.getAttribute === "function" &&
    typeof record.setAttribute === "function" &&
    typeof record.removeAttribute === "function" &&
    typeof record.addEventListener === "function" &&
    typeof record.removeEventListener === "function" &&
    typeof record.appendChild === "function" &&
    typeof record.insertBefore === "function" &&
    typeof record.querySelector === "function"
  );
};

const isTextarea = (value: unknown): value is HTMLTextAreaElement => {
  const record = asRecord(value);
  if (!record || !isElement(value)) {
    return false;
  }
  return (
    typeof record.value === "string" &&
    typeof record.setSelectionRange === "function" &&
    typeof record.focus === "function"
  );
};

const isMathRenderElement = (renderElement: Element): boolean => {
  const dataType = renderElement.getAttribute("data-type");
  if (typeof dataType !== "string" || dataType.length === 0) {
    return false;
  }
  if (renderElement.getAttribute("data-subtype") !== "math") {
    return false;
  }
  const types = dataType.split(/\s+/);
  return types.includes("NodeMathBlock") || types.includes("inline-math");
};

const resolvePanel = (toolbar: unknown): Element | null => {
  const record = asRecord(toolbar);
  if (!record) {
    return null;
  }
  return isElement(record.subElement) ? record.subElement : null;
};

const findMathTextarea = (panel: Element): HTMLTextAreaElement | null => {
  const found = panel.querySelector("textarea");
  if (!isTextarea(found)) {
    return null;
  }
  if (found.readOnly === true || found.disabled === true) {
    return null;
  }
  if (!isElement(found.parentElement)) {
    return null;
  }
  return found;
};

const resolveView = (textarea: HTMLTextAreaElement): Window | null => {
  const ownerDocument = textarea.ownerDocument;
  const view = ownerDocument?.defaultView ?? null;
  if (view) {
    return view;
  }
  return typeof window === "undefined" ? null : window;
};

const readEventConstructor = <T>(view: Window | null, name: string): T | null => {
  const record = asRecord(view);
  if (!record) {
    return null;
  }
  const value = record[name];
  return typeof value === "function" ? (value as T) : null;
};

/** 合成 Escape：让宿主走自己的 closeRender/commit；构造器缺失时退回普通 Event。 */
const createSyntheticEscape = (view: Window | null): Event | null => {
  const init: KeyboardEventInit = {
    key: "Escape",
    code: "Escape",
    keyCode: 27,
    bubbles: true,
    cancelable: true,
  };
  const keyboardConstructor = readEventConstructor<KeyboardEventConstructor>(
    view,
    "KeyboardEvent",
  );
  if (keyboardConstructor) {
    try {
      return new keyboardConstructor("keydown", init);
    } catch {
      // 浏览器拒绝 KeyboardEvent 构造时退回 Event。
    }
  }
  const eventConstructor = readEventConstructor<EventConstructor>(view, "Event");
  if (!eventConstructor) {
    return null;
  }
  try {
    return new eventConstructor("keydown", { bubbles: true, cancelable: true });
  } catch {
    return null;
  }
};

/** 合成 input：让现有 onInput（高亮、历史、候选）与宿主刷新都感知换行插入。 */
const createSyntheticInput = (view: Window | null, data: string): Event | null => {
  const inputConstructor = readEventConstructor<InputEventConstructor>(
    view,
    "InputEvent",
  );
  if (inputConstructor) {
    try {
      return new inputConstructor("input", {
        bubbles: true,
        inputType: "insertLineBreak",
        data,
      });
    } catch {
      // 浏览器拒绝 InputEvent 构造时退回 Event。
    }
  }
  const eventConstructor = readEventConstructor<EventConstructor>(view, "Event");
  if (!eventConstructor) {
    return null;
  }
  try {
    return new eventConstructor("input", { bubbles: true });
  } catch {
    return null;
  }
};

/** #6：面板内宿主自己的刷新按钮（存在与否都不影响 enhance 成功）。 */
const findRefreshButton = (panel: Element): Element | null => {
  let found: Element | null = null;
  try {
    found = panel.querySelector(refreshButtonSelector);
  } catch {
    return null;
  }
  return isElement(found) ? found : null;
};

/** 解析注入的 Enter 语义；抛异常或非法值一律返回 null（fail-closed，交宿主默认）。 */
const resolveEnterIntent = (
  enter: NativeMathEditorEnterOptions,
  shiftKey: boolean,
): EnterIntent | null => {
  let raw: unknown;
  try {
    raw = enter.resolve(shiftKey);
  } catch {
    return null;
  }
  const record = asRecord(raw);
  if (!record) {
    return null;
  }
  const action = record.action;
  const target = record.target;
  if (typeof action !== "string" || !enterActions.has(action)) {
    return null;
  }
  if (typeof target !== "string" || !enterTargets.has(target)) {
    return null;
  }
  return {
    action: action as NativeMathEditorEnterAction,
    target: target as NativeMathEditorEnterTarget,
  };
};

const readComputedStyle = (
  textarea: HTMLTextAreaElement,
): CSSStyleDeclaration | null => {
  const view = resolveView(textarea);
  if (!view || typeof view.getComputedStyle !== "function") {
    return null;
  }
  try {
    return view.getComputedStyle(textarea);
  } catch {
    return null;
  }
};

const setStyle = (
  element: HTMLElement,
  property: string,
  value: string,
): void => {
  if (!element.style || typeof element.style.setProperty !== "function") {
    return;
  }
  element.style.setProperty(property, value);
};

const resolveExecCommand = (
  target: HTMLTextAreaElement,
): ExecCommand | null => {
  const ownerDocument = target.ownerDocument;
  if (!ownerDocument || typeof ownerDocument.execCommand !== "function") {
    return null;
  }
  return ownerDocument.execCommand.bind(ownerDocument);
};

const isEditorAlive = (editor: NativeMathEditor): boolean => {
  if (editor.disposed) {
    return false;
  }
  if (editor.textarea.isConnected === false) {
    return false;
  }
  if (editor.panel.isConnected === false) {
    return false;
  }
  if (!editor.panel.contains(editor.textarea)) {
    return false;
  }
  if (!editor.originalParent.contains(editor.wrapper)) {
    return false;
  }
  if (!editor.wrapper.contains(editor.textarea)) {
    return false;
  }
  return true;
};

// SiYuan's input and commit callbacks close over the original block. Updating
// the plugin's renderElement alone would leave both callbacks pointing at it.
function captureBlockBinding(editor: NativeMathEditor, toolbar: unknown) {
  const { renderElement: block, panel } = editor;
  if (editor.blockElement !== block || block.getAttribute("data-type") !== "NodeMathBlock") return;
  const host = editor.protyle as {
    block?: { rootID?: string };
    wysiwyg?: { element?: HTMLElement };
    toolbar?: { subElement?: Element; subElementCloseCB?: unknown };
    disabled?: boolean;
  } | null;
  const root = host?.wysiwyg?.element;
  const docId = host?.block?.rootID;
  const parent = block.parentElement;
  const id = block.getAttribute("data-node-id");
  const commit = host?.toolbar?.subElementCloseCB;
  if (!root || !docId || !parent || !id || !root.contains(block) || host.toolbar !== toolbar ||
      host.toolbar?.subElement !== panel || typeof commit !== "function") return;
  return { host, root, docId, parent, id, toolbar: host.toolbar, commit };
}

function restoreBlockIdentity(editor: NativeMathEditor, record: MutationRecord): boolean {
  const { binding, renderElement: block } = editor;
  if (!binding || block.parentNode || record.removedNodes.length !== 1 || record.addedNodes.length !== 1) return false;
  const { host, root, docId, parent, id } = binding;
  const clone = record.addedNodes[0];
  if (host.disabled || host.block?.rootID !== docId || host.wysiwyg?.element !== root ||
      record.target !== parent || clone.parentNode !== parent || !root.contains(clone) ||
      clone.previousSibling !== record.previousSibling || clone.nextSibling !== record.nextSibling ||
      block.getAttribute("data-node-id") !== id || block.getAttribute("data-editing") !== "true" ||
      block.getAttribute("data-render-typst") === null || !isMathRenderElement(block) ||
      !block.isEqualNode(clone)) return false;
  // isEqualNode compares attributes and light DOM, deliberately ignoring the
  // shadow preview. Don't displace a new owner or a second projection of this ID.
  const replacement = clone as HTMLElement;
  if (replacement.querySelector("[data-typst-preview]")?.shadowRoot) return false;
  for (const other of root.querySelectorAll("[data-node-id]")) {
    if (other !== clone && other.getAttribute("data-node-id") === id) return false;
  }
  replacement.replaceWith(block);
  return true;
}

export function createNativeMathEditorEnhancer(
  options: NativeMathEditorEnhancerOptions,
): NativeMathEditorEnhancer {
  const editors = new Map<Element, NativeMathEditor>();
  let nextEditorId = 1;

  const notify = (editor: NativeMathEditor, reason: string): void => {
    if (editor.notified.has(reason)) {
      return;
    }
    editor.notified.add(reason);
    if (typeof options.onNotice !== "function") {
      return;
    }
    try {
      options.onNotice(reason);
    } catch {
      return;
    }
  };

  const writeTrackedStyle = (
    editor: NativeMathEditor,
    element: HTMLElement,
    property: string,
    value: string,
  ): void => {
    const style = element.style;
    if (!style || typeof style.setProperty !== "function") {
      return;
    }
    const existing = editor.styleFields.find(
      (field) => field.element === element && field.property === property,
    );
    if (existing) {
      style.setProperty(property, value);
      existing.appliedValue = value;
      return;
    }
    const previousValue = style.getPropertyValue(property) ?? "";
    const previousPriority =
      typeof style.getPropertyPriority === "function"
        ? style.getPropertyPriority(property)
        : "";
    style.setProperty(property, value);
    editor.styleFields.push({
      element,
      property,
      previousValue,
      previousPriority,
      appliedValue: value,
    });
  };

  const readIndentOptions = (): IndentOptions | null => {
    if (!options.indent) {
      return null;
    }
    try {
      return normalizeIndentOptions(options.indent.options());
    } catch {
      return defaultIndentOptions;
    }
  };

  const indentGuidesEnabled = (): boolean => {
    if (!options.indent) {
      return false;
    }
    try {
      return options.indent.guides() === true;
    } catch {
      return false;
    }
  };

  /** 覆盖层与 textarea 必须使用同一 `tab-size`，高亮才与光标对齐；dispose 时恢复。 */
  const applyIndentTabSize = (editor: NativeMathEditor): void => {
    const indent = readIndentOptions();
    if (!indent) {
      return;
    }
    const size = String(indent.width);
    writeTrackedStyle(editor, editor.overlay, "tab-size", size);
    writeTrackedStyle(editor, editor.textarea, "tab-size", size);
  };

  const applyIndentKey = (
    editor: NativeMathEditor,
    outdent: boolean,
  ): void => {
    const textarea = editor.textarea;
    const indent = readIndentOptions();
    if (!indent) {
      return;
    }
    applyIndentTabSize(editor);
    const from = textarea.selectionStart;
    const to = textarea.selectionEnd;
    const edit = outdent
      ? applyShiftTab(textarea.value, from, to, indent)
      : applyTab(textarea.value, from, to, indent);
    if (edit) {
      commitIndentEdit(textarea, edit);
    }
  };

  const restoreTrackedStyles = (editor: NativeMathEditor): void => {
    for (let index = editor.styleFields.length - 1; index >= 0; index -= 1) {
      const field = editor.styleFields[index];
      const style = field.element.style;
      if (!style) {
        continue;
      }
      if (style.getPropertyValue(field.property) !== field.appliedValue) {
        continue;
      }
      if (field.previousValue) {
        style.setProperty(
          field.property,
          field.previousValue,
          field.previousPriority,
        );
      } else {
        style.removeProperty(field.property);
      }
    }
    editor.styleFields.length = 0;
  };

  const setOwnAttribute = (
    editor: NativeMathEditor,
    name: string,
    value: string,
  ): void => {
    const textarea = editor.textarea;
    const existing = editor.attributes.get(name);
    if (existing) {
      existing.applied = value;
    } else {
      editor.attributes.set(name, {
        original: textarea.getAttribute(name),
        applied: value,
      });
    }
    textarea.setAttribute(name, value);
  };

  const restoreOwnAttributes = (editor: NativeMathEditor): void => {
    for (const [name, field] of editor.attributes) {
      if (editor.textarea.getAttribute(name) !== field.applied) {
        continue;
      }
      if (field.original === null) {
        editor.textarea.removeAttribute(name);
      } else {
        editor.textarea.setAttribute(name, field.original);
      }
    }
    editor.attributes.clear();
  };

  const readAutoRefreshLabel = (): string | null => {
    if (typeof options.labels !== "function") {
      return null;
    }
    try {
      const record = asRecord(options.labels());
      const text = record ? record.autoRefresh : undefined;
      if (typeof text === "string" && text.trim().length > 0) {
        return text;
      }
    } catch {
      return null;
    }
    return null;
  };

  /**
   * #6：只把宿主 header 的“刷新”文案改名为“自动刷新”，不改变点击行为；
   * 找不到按钮或没有非空文案时静默跳过。
   */
  const applyRefreshLabel = (editor: NativeMathEditor): void => {
    const text = readAutoRefreshLabel();
    if (!text) {
      return;
    }
    const button = findRefreshButton(editor.panel);
    if (!button) {
      return;
    }
    editor.refreshLabel = {
      element: button,
      originalTitle: button.getAttribute("title"),
      originalAriaLabel: button.getAttribute("aria-label"),
      applied: text,
    };
    button.setAttribute("title", text);
    button.setAttribute("aria-label", text);
    button.setAttribute(autoRefreshLabelMarker, "1");
  };

  const restoreRefreshLabel = (editor: NativeMathEditor): void => {
    const field = editor.refreshLabel;
    if (!field) {
      return;
    }
    editor.refreshLabel = null;
    const element = field.element;
    try {
      // 宿主中途自己改过文案时保留宿主值，只撤销仍等于我们写入值的字段。
      if (element.getAttribute("title") === field.applied) {
        if (field.originalTitle === null) {
          element.removeAttribute("title");
        } else {
          element.setAttribute("title", field.originalTitle);
        }
      }
      if (element.getAttribute("aria-label") === field.applied) {
        if (field.originalAriaLabel === null) {
          element.removeAttribute("aria-label");
        } else {
          element.setAttribute("aria-label", field.originalAriaLabel);
        }
      }
      element.removeAttribute(autoRefreshLabelMarker);
    } catch {
      // 宿主已移除按钮时恢复退化为 no-op。
    }
  };

  const addTrackedListener = (
    editor: NativeMathEditor,
    target: Element,
    type: string,
    listener: (event: Event) => void,
    capture: boolean,
    listeners = editor.listeners,
  ): void => {
    const wrapped = listener as EventListener;
    target.addEventListener(type, wrapped, capture);
    listeners.push({ target, type, listener: wrapped, capture });
  };

  const removeTrackedListeners = (listeners: ListenerRecord[]): void => {
    for (const record of listeners) {
      record.target.removeEventListener(
        record.type,
        record.listener,
        record.capture,
      );
    }
    listeners.length = 0;
  };

  const syncScroll = (editor: NativeMathEditor): void => {
    editor.overlay.scrollTop = editor.textarea.scrollTop;
    editor.overlay.scrollLeft = editor.textarea.scrollLeft;
  };

  const syncWrap = (editor: NativeMathEditor): void => {
    const { textarea, overlay } = editor;
    const wrap = textarea.wrap !== "off";
    // Host themes may set white-space explicitly, overriding the wrap attribute.
    for (const [property, value] of [
      ["white-space", wrap ? "pre-wrap" : "pre"],
      ["overflow-wrap", wrap ? "break-word" : "normal"],
      ["word-break", "normal"],
    ]) {
      writeTrackedStyle(editor, textarea, property, value);
      setStyle(overlay, property, value);
    }
    writeTrackedStyle(editor, textarea, "overflow-x", wrap ? "hidden" : "auto");
    if (editor.originalParent.querySelector?.(".protyle-linenumber__rows")) {
      writeTrackedStyle(editor, textarea, "overflow-y", wrap ? "hidden" : "auto");
    }
    if (wrap) textarea.scrollLeft = 0;
  };

  const syncOverlayLayout = (editor: NativeMathEditor): void => {
    const overlay = editor.overlay;
    const textarea = editor.textarea;
    const computed = readComputedStyle(textarea);
    const read = (property: string, fallback: string): string => {
      if (computed && typeof computed.getPropertyValue === "function") {
        const value = computed.getPropertyValue(property);
        if (value) {
          return value;
        }
      }
      return fallback;
    };
    const fontProperties: ReadonlyArray<readonly [string, string]> = [
      ["font-family", "var(--b3-font-family-code, monospace)"],
      ["font-size", "14px"],
      ["font-weight", "400"],
      ["font-style", "normal"],
      ["font-variant-ligatures", "none"],
      ["line-height", "1.5"],
      ["letter-spacing", "0"],
      ["word-spacing", "0"],
      ["tab-size", "4"],
      ["text-indent", "0"],
      ["text-transform", "none"],
    ];
    for (const [property, fallback] of fontProperties) {
      setStyle(overlay, property, read(property, fallback));
    }
    const sides = ["top", "right", "bottom", "left"] as const;
    const padding = sides.map((side) => {
      const base = read(
        `padding-${side}`,
        side === "top" || side === "bottom" ? "4px" : "8px",
      );
      const border = read(`border-${side}-width`, "0px");
      return `calc(${base} + ${border})`;
    });
    setStyle(overlay, "padding", padding.join(" "));
    // The transparent textarea owns both scrollbars. Exclude their tracks
    // from the paint area, otherwise the overlay stops scrolling too early.
    const border = (side: string) => parseFloat(read(`border-${side}-width`, "0")) || 0;
    const vertical = textarea.offsetWidth - textarea.clientWidth - border("left") - border("right");
    const horizontal = textarea.offsetHeight - textarea.clientHeight - border("top") - border("bottom");
    setStyle(overlay, "width", vertical > 0 ? `calc(100% - ${vertical}px)` : "100%");
    setStyle(overlay, "height", horizontal > 0 ? `calc(100% - ${horizontal}px)` : "100%");
    syncScroll(editor);
    applyIndentTabSize(editor);
    editor.guides?.requestRefresh();
  };

  const resolveDialectFor = (
    editor: NativeMathEditor,
    source: string,
  ): MathDialect => {
    const context: NativeMathEditorContext = {
      protyle: editor.protyle,
      renderElement: editor.renderElement,
      blockElement: editor.blockElement,
      textarea: editor.textarea,
      source,
    };
    try {
      const dialect = options.resolveDialect(context);
      if (dialect === "typst" || dialect === "katex") {
        return dialect;
      }
    } catch {
      notify(editor, "dialect-fallback");
      return "typst";
    }
    notify(editor, "dialect-fallback");
    return "typst";
  };

  const renderOverlay = (editor: NativeMathEditor): void => {
    if (editor.disposed) {
      return;
    }
    const source = editor.textarea.value;
    const dialect = resolveDialectFor(editor, source);
    const overlay = editor.overlay;
    // 宿主重绘可能只把 overlay 的 <pre> 摘掉，textarea 和包装层仍在；
    // 这时 textarea 仍是透明文字，必须先把 overlay 挂回原位再着色。
    if (overlay.parentNode !== editor.wrapper) {
      try { editor.wrapper.appendChild(overlay); } catch { /* ignore */ }
    }
    const highlighted = overlay.getAttribute?.("data-typst-highlight") === "tokens";
    const tokensIntact = highlighted && (overlay.querySelector?.("[data-typst-token]") ?? null) !== null;
    if (editor.lastSource === source && editor.lastDialect === dialect && (tokensIntact || source.length === 0)) {
      syncScroll(editor);
      editor.guides?.requestRefresh();
      return;
    }
    editor.lastSource = source;
    editor.lastDialect = dialect;
    const guidesLayer = editor.guides?.element ?? null;
    for (const child of [...overlay.childNodes]) {
      if (child !== guidesLayer) {
        overlay.removeChild(child);
      }
    }
    const tokens = tokenizeMathSource(source, dialect);
    if (tokens.length > maxHighlightTokens) {
      overlay.setAttribute("data-typst-highlight", "plain");
      overlay.appendChild(editor.document.createTextNode(source));
      notify(editor, "highlight-plain");
    } else {
      overlay.setAttribute("data-typst-highlight", "tokens");
      for (const token of tokens) {
        const span = editor.document.createElement("span");
        span.setAttribute("data-typst-token", token.kind);
        span.textContent = token.text;
        const role = token.kind === "plain" ? "foreground" : token.kind;
        span.style.setProperty("color", `var(--typst-editor-${role}, ${tokenColors[token.kind]})`);
        overlay.appendChild(span);
      }
    }
    if (/[\r\n]$/.test(source)) {
      overlay.appendChild(editor.document.createTextNode("\u200b"));
    }
    editor.assist?.render(tokens.length > maxHighlightTokens ? [] : tokens);
    syncScroll(editor);
    editor.guides?.requestRefresh();
  };

  const closeSuggestions = (editor: NativeMathEditor, refreshing = false): void => {
    const state = editor.suggestion;
    if (!state) {
      return;
    }
    editor.suggestion = null;
    removeTrackedListeners(state.listeners);
    state.placement.dispose();
    const listbox = state.listbox;
    editor.completionMotion.close(listbox, () => listbox.parentNode?.removeChild(listbox), refreshing || editor.disposed);
    restoreOwnAttributes(editor);
  };

  const updateSelectedOption = (
    editor: NativeMathEditor,
    index: number,
  ): void => {
    const state = editor.suggestion;
    if (!state || index < 0 || index >= state.options.length) {
      return;
    }
    state.selectedIndex = index;
    state.options.forEach((option, optionIndex) => {
      const selected = optionIndex === index;
      option.element.setAttribute("aria-selected", selected ? "true" : "false");
      setStyle(
        option.element,
        "background",
        selected ? "var(--b3-theme-primary-lightest, #e8f0fe)" : "transparent",
      );
    });
    const active = state.options[index].element;
    setOwnAttribute(editor, "aria-activedescendant", active.id);
    revealOption(state.listbox, active);
  };

  function candidateVisible(state: SuggestionState): boolean {
    const list = state.listbox;
    const doc = list.ownerDocument;
    if (!list.isConnected || list.hidden || list.inert) return false;
    if (typeof doc.elementFromPoint !== "function") return true;
    const row = state.options[state.selectedIndex].element;
    if (row.checkVisibility && !row.checkVisibility({ opacityProperty: true, visibilityProperty: true })) return false;
    const label = row.firstElementChild ?? row;
    const bounds = label.getBoundingClientRect();
    if (!bounds.width || !bounds.height) return false;
    const hit = doc.elementFromPoint(bounds.left + bounds.width / 2, bounds.top + bounds.height / 2);
    return !!hit && row.contains(hit);
  }

  const showSuggestions = (
    editor: NativeMathEditor,
    entries: readonly MathCompletion[],
  ): void => {
    const refreshing = editor.suggestion !== null;
    closeSuggestions(editor, true);
    const textarea = editor.textarea;
    const listbox = editor.document.createElement("div");
    listbox.id = `${editor.listboxId}-listbox`;
    listbox.setAttribute("role", "listbox");
    listbox.setAttribute("aria-label", "数学补全");
    setStyle(listbox, "position", "absolute");
    setStyle(listbox, "z-index", "10002");
    setStyle(listbox, "box-sizing", "border-box");
    setStyle(listbox, "left", "0");
    setStyle(listbox, "top", "calc(100% + 6px)");
    setStyle(listbox, "width", "100%");
    setStyle(listbox, "overscroll-behavior", "contain");
    setStyle(listbox, "overflow-wrap", "anywhere");
    setStyle(listbox, "max-height", "240px");
    setStyle(listbox, "overflow-y", "auto");
    setStyle(listbox, "padding", "4px");
    setStyle(listbox, "margin", "0");
    setStyle(listbox, "background", "var(--b3-theme-background, #ffffff)");
    setStyle(listbox, "border", "1px solid var(--b3-border-color, #d0d7de)");
    setStyle(listbox, "border-radius", "var(--b3-border-radius, 4px)");
    setStyle(listbox, "box-shadow", "0 2px 8px rgba(0, 0, 0, 0.16)");
    setStyle(listbox, "font-size", "12px");
    setStyle(listbox, "line-height", "20px");
    setStyle(listbox, "color", "var(--b3-theme-on-background, #1f2328)");
    const options: SuggestionOption[] = [];
    const listeners: ListenerRecord[] = [];
    entries.forEach((entry, index) => {
      const option = editor.document.createElement("div");
      option.id = `${editor.listboxId}-option-${index}`;
      option.setAttribute("role", "option");
      option.setAttribute("aria-selected", index === 0 ? "true" : "false");
      setStyle(option, "display", "flex");
      setStyle(option, "gap", "6px");
      setStyle(option, "padding", "2px 6px");
      setStyle(option, "margin", "0");
      setStyle(option, "cursor", "pointer");
      setStyle(option, "border-radius", "3px");
      setStyle(option, "background", "transparent");
      const label = editor.document.createElement("span");
      label.textContent = entry.label;
      setStyle(label, "font-weight", "600");
      const signature = editor.document.createElement("span");
      signature.textContent = entry.signature;
      setStyle(signature, "color", "var(--b3-theme-on-surface, #57606a)");
      setStyle(signature, "font-family", "var(--b3-font-family-code, monospace)");
      const detail = editor.document.createElement("span");
      detail.textContent = entry.detail;
      setStyle(detail, "color", "var(--b3-theme-on-surface, #57606a)");
      setStyle(detail, "font-size", "11px");
      option.appendChild(label);
      option.appendChild(signature);
      option.appendChild(detail);
      addTrackedListener(editor, option, "mousedown", (event) => {
        event.preventDefault();
      }, false, listeners);
      addTrackedListener(editor, option, "click", (event) => {
        event.preventDefault();
        acceptSuggestion(editor, index);
      }, false, listeners);
      options.push({ element: option, entry });
      listbox.appendChild(option);
    });
    editor.panel.appendChild(listbox);
    editor.suggestion = {
      listeners,
      options,
      selectedIndex: 0,
      sourceAtOpen: textarea.value,
      selectionStart: textarea.selectionStart,
      selectionEnd: textarea.selectionEnd,
      listbox,
      placement: trackPanelPopup(editor.panel, listbox, "completion"),
    };
    setOwnAttribute(editor, "role", "combobox");
    setOwnAttribute(editor, "aria-autocomplete", "list");
    setOwnAttribute(editor, "aria-controls", listbox.id);
    setOwnAttribute(editor, "aria-expanded", "true");
    setOwnAttribute(editor, "aria-activedescendant", options[0].element.id);
    if (!refreshing) editor.completionMotion.open(listbox);
    updateSelectedOption(editor, 0);
  };

  const refreshSuggestions = (
    editor: NativeMathEditor,
    explicit: boolean,
  ): void => {
    if (editor.disposed || editor.composing) {
      return;
    }
    const textarea = editor.textarea;
    if (textarea.readOnly === true || textarea.disabled === true) {
      closeSuggestions(editor);
      return;
    }
    const start = textarea.selectionStart;
    const end = textarea.selectionEnd;
    if (start !== end) {
      closeSuggestions(editor);
      return;
    }
    const source = textarea.value;
    const dialect = resolveDialectFor(editor, source);
    if (dialect === "typst" && (source.startsWith("\\traw{") || isMathText(source, start))) {
      closeSuggestions(editor);
      return;
    }
    const entries = getMathCompletions({
      lang: currentLocale(),
      preferred: options.assistance?.preferred,
      source,
      position: start,
      dialect,
      explicit,
      composing: false,
    });
    if (entries.length === 0) {
      closeSuggestions(editor);
      return;
    }
    showSuggestions(editor, entries);
  };

  const acceptSuggestion = (
    editor: NativeMathEditor,
    index: number,
  ): void => {
    const state = editor.suggestion;
    if (!state || editor.disposed) {
      return;
    }
    const option = state.options[index];
    if (!option) {
      return;
    }
    const entry = option.entry;
    const textarea = editor.textarea;
    const isAvailable = (): boolean =>
      isEditorAlive(editor) &&
      !editor.composing &&
      textarea.readOnly !== true &&
      textarea.disabled !== true;
    if (!isAvailable()) {
      closeSuggestions(editor);
      notify(editor, "completion-unavailable");
      return;
    }
    const source = textarea.value;
    const start = textarea.selectionStart;
    const end = textarea.selectionEnd;
    if (
      source !== state.sourceAtOpen ||
      start !== state.selectionStart ||
      end !== state.selectionEnd ||
      entry.from < 0 ||
      entry.from > entry.to ||
      entry.to > source.length
    ) {
      closeSuggestions(editor);
      notify(editor, "completion-stale");
      return;
    }
    const expectedValue = `${source.slice(0, entry.from)}${entry.insertText}${source.slice(entry.to)}`;
    closeSuggestions(editor);
    const command = resolveExecCommand(textarea);
    if (!command) {
      notify(editor, "completion-unavailable");
      return;
    }
    editor.suppressSuggestions = true;
    try {
      try {
        textarea.focus();
      } catch {
        notify(editor, "completion-unavailable");
        return;
      }
      if (
        !isAvailable() ||
        editor.document.activeElement !== textarea
      ) {
        notify(editor, "completion-unavailable");
        return;
      }
      if (
        textarea.value !== source ||
        textarea.selectionStart !== start ||
        textarea.selectionEnd !== end
      ) {
        notify(editor, "completion-stale");
        return;
      }
      textarea.setSelectionRange(entry.from, entry.to);
      let applied = false;
      try {
        applied = command("insertText", false, entry.insertText) === true;
      } catch {
        applied = false;
      }
      if (!applied && textarea.value !== expectedValue) {
        if (textarea.value === source) {
          textarea.setSelectionRange(start, end);
        }
        notify(editor, "completion-unavailable");
        return;
      }
      if (textarea.value !== expectedValue) {
        notify(editor, "completion-mismatch");
        return;
      }
      textarea.setSelectionRange(entry.selectionStart, entry.selectionEnd);
    } finally {
      editor.suppressSuggestions = false;
    }
  };

  const onInput = (editor: NativeMathEditor, event: Event): void => {
    if (editor.disposed) {
      return;
    }
    if (!isEditorAlive(editor)) {
      disposeEditor(editor);
      return;
    }
    const inputEvent = event as InputEvent;
    if (editor.composing || inputEvent.isComposing === true) {
      return;
    }
    renderOverlay(editor);
    notifyInput(editor);
    if (editor.suppressSuggestions) {
      return;
    }
    refreshSuggestions(editor, false);
  };

  // Measure after the host has repositioned its fixed panel. A later render
  // can also resize the formula while the same textarea is still focused.
  const scheduleReveal = (editor: NativeMathEditor): void => {
    if (editor.revealPending) return;
    editor.revealPending = true;
    queueMicrotask(() => {
      editor.revealPending = false;
      if (editor.disposed || editor.composing || editor.document.activeElement !== editor.textarea) return;
      revealFormula(editor.renderElement, editor.panel);
    });
  };

  const notifyInput = (editor: NativeMathEditor): void => {
    notifySourceChange(editor, options.onSourceChange);
    if (!editor.trackingPreview) {
      editor.trackingPreview = true;
      editor.resizeObserver?.observe(editor.renderElement);
    }
    scheduleReveal(editor);
  };

  const notifySourceChange = (editor: NativeMathEditor, listener: NativeMathEditorEnhancerOptions["onSourceChange"]): void => {
    if (editor.composing || !listener) {
      return;
    }
    try {
      listener({
        source: editor.textarea.value,
        composing: false,
        renderElement: editor.renderElement,
        textarea: editor.textarea,
        protyle: editor.protyle,
      });
    } catch {
      // 捕获失败不能打断输入。
    }
  };

  const dispatchSyntheticEscape = (editor: NativeMathEditor): void => {
    const event = createSyntheticEscape(resolveView(editor.textarea));
    if (!event) {
      return;
    }
    try {
      editor.textarea.dispatchEvent(event);
    } catch {
      // 宿主提交监听器异常不能影响编辑器。
    }
  };

  /** 在选区插入换行，并让宿主与插件各自的 input 监听感知；不关闭面板。 */
  const applyEnterNewline = (editor: NativeMathEditor): void => {
    const textarea = editor.textarea;
    if (typeof textarea.setRangeText !== "function") {
      return;
    }
    const start = textarea.selectionStart;
    const end = textarea.selectionEnd;
    const scrollTop = textarea.scrollTop;
    const scrollLeft = textarea.scrollLeft;
    const indent = readIndentOptions();
    const edit = indent && planIndentedNewline(
      textarea.value, start, end, indent, editor.lastDialect ?? "typst",
    );
    const insert = edit?.insert ?? "\n";
    try {
      textarea.setRangeText(insert, start, end, "end");
    } catch {
      return;
    }
    if (edit && edit.selectionFrom !== start + insert.length) {
      try {
        textarea.setSelectionRange(edit.selectionFrom, edit.selectionTo);
      } catch {
        // 文本已经写入，即使无法移动光标也要继续通知宿主。
      }
    }
    // 原生替换可能把滚动位置带向插入点，恢复用户原来的滚动视口。
    textarea.scrollTop = scrollTop;
    textarea.scrollLeft = scrollLeft;
    const inputEvent = createSyntheticInput(resolveView(textarea), insert);
    if (!inputEvent) {
      return;
    }
    try {
      textarea.dispatchEvent(inputEvent);
    } catch {
      // 宿主输入监听异常不能打断编辑。
    }
  };

  /**
   * #3：注入 enter 选项时接管 Enter。
   * 候选列表分支已在其之前消费 Enter；这里只处理真实键盘事件，IME/只读/非法 resolve 一律放行。
   */
  const handleEnterKey = (
    editor: NativeMathEditor,
    event: KeyboardEvent,
  ): boolean => {
    const enter = options.enter;
    if (!enter || event.key !== "Enter") {
      return false;
    }
    if (event.ctrlKey === true || event.metaKey === true || event.altKey === true) {
      return false;
    }
    const textarea = editor.textarea;
    if (event.target !== textarea) {
      return false;
    }
    if (textarea.readOnly === true || textarea.disabled === true) {
      return false;
    }
    if (editor.composing || event.isComposing === true || event.keyCode === 229) {
      return false;
    }
    if (editor.enterPending) {
      // 上一次 finish 的提交尚在收尾：吞掉重复按键，绝不再派发 Escape。
      event.preventDefault();
      event.stopImmediatePropagation();
      return true;
    }
    const intent = resolveEnterIntent(enter, event.shiftKey === true);
    if (!intent) {
      return false;
    }
    if (intent.action === "newline" && typeof textarea.setRangeText !== "function") {
      return false;
    }
    event.preventDefault();
    event.stopImmediatePropagation();
    if (intent.action === "newline") {
      applyEnterNewline(editor);
      return true;
    }
    editor.enterPending = true;
    dispatchSyntheticEscape(editor);
    queueMicrotask(() => {
      editor.enterPending = false;
      if (!editor.disposed) notifyEditingChange(editor, false);
      if (editor.disposed) {
        // 宿主可能已同步关闭面板并 dispose；此时不再访问任何宿主元素。
        return;
      }
      try {
        enter.moveAfterFinish?.(intent.target, {
          renderElement: editor.renderElement,
          textarea: editor.textarea,
          panel: editor.panel,
          blockElement: editor.blockElement,
        });
      } catch {
        // 焦点移动失败不影响已完成的提交。
      }
    });
    return true;
  };

  const onKeyDownCapture = (
    editor: NativeMathEditor,
    event: KeyboardEvent,
  ): void => {
    if (editor.disposed) {
      return;
    }
    if (!isEditorAlive(editor)) {
      disposeEditor(editor);
      return;
    }
    const textarea = editor.textarea;
    if (textarea.readOnly === true || textarea.disabled === true) {
      return;
    }
    // Tab and Enter on gutter and fold buttons belong to the control.
    if ((event.target as Element | null)?.closest?.(".typst-ide-gutter, .typst-assist-folded")) return;
    // 输入法组词时先接收保存请求，等到上屏后再提交。
    if ((event.ctrlKey || event.metaKey) && !event.altKey && (event.key === "s" || event.key === "S")) {
      event.preventDefault();
      event.stopImmediatePropagation();
      if (editor.composing || event.isComposing) editor.saveAfterComposition = true;
      else if (options.onSaveShortcut) notifySourceChange(editor, options.onSaveShortcut);
      return;
    }
    if (editor.composing || event.isComposing === true || event.keyCode === 229) {
      return;
    }
    const state = editor.suggestion;
    if (state) {
      const key = event.key;
      if (key === "ArrowDown" || key === "ArrowUp") {
        event.preventDefault();
        event.stopImmediatePropagation();
        const delta = key === "ArrowDown" ? 1 : -1;
        const next =
          (state.selectedIndex + delta + state.options.length) %
          state.options.length;
        updateSelectedOption(editor, next);
        return;
      }
      if (key === "Enter" || key === "Tab") {
        // A hidden, clipped, manually scrolled-away or occluded choice must
        // never silently replace source. Keep the editor's ordinary key path.
        if (!candidateVisible(state)) {
          closeSuggestions(editor, true);
        } else {
          event.preventDefault();
          event.stopImmediatePropagation();
          acceptSuggestion(editor, state.selectedIndex);
          return;
        }
      }
      if (key === "Escape") {
        event.preventDefault();
        event.stopImmediatePropagation();
        closeSuggestions(editor);
        return;
      }
      if (
        key === "ArrowLeft" ||
        key === "ArrowRight" ||
        key === "Home" ||
        key === "End" ||
        key === "PageUp" ||
        key === "PageDown"
      ) {
        closeSuggestions(editor);
      }
    }
    // #3：Enter/Shift+Enter 由注入的 resolve 决定 finish/newline；缺省时完全不介入。
    if (handleEnterKey(editor, event)) {
      return;
    }
    // 候选列表关闭时，Tab / Shift+Tab 改为缩进（设置以闭包注入；IME 与只读态已在上面放行）。
    if (
      options.indent &&
      event.key === "Tab" &&
      event.ctrlKey !== true &&
      event.metaKey !== true &&
      event.altKey !== true &&
      (event.target === null ||
        event.target === undefined ||
        event.target === textarea)
    ) {
      event.preventDefault();
      event.stopImmediatePropagation();
      applyIndentKey(editor, event.shiftKey === true);
      return;
    }
    if (
      event.ctrlKey === true &&
      event.metaKey !== true &&
      event.altKey !== true &&
      (event.key === " " || event.code === "Space")
    ) {
      event.preventDefault();
      event.stopImmediatePropagation();
      refreshSuggestions(editor, true);
    }
  };

  const createEditor = (
    panel: Element,
    renderElement: HTMLElement,
    blockElement: HTMLElement | null,
    protyle: unknown,
    textarea: HTMLTextAreaElement,
    toolbar: unknown,
  ): NativeMathEditor | null => {
    const ownerDocument = textarea.ownerDocument;
    if (!ownerDocument || typeof ownerDocument.createElement !== "function") {
      return null;
    }
    const originalParent = textarea.parentElement;
    if (!originalParent) {
      return null;
    }
    // 宿主 showRender 先 select() 再 emit；包装会移动焦点元素并丢失焦点/保留全选。
    const hadFocus = ownerDocument.activeElement === textarea;
    const initialSelectionStart = textarea.selectionStart;
    const initialSelectionEnd = textarea.selectionEnd;
    const wrapper = ownerDocument.createElement("div");
    const overlay = ownerDocument.createElement("pre");
    const editorId = nextEditorId;
    nextEditorId += 1;
    const editor: NativeMathEditor = {
      panel,
      renderElement,
      blockElement,
      protyle,
      document: ownerDocument,
      textarea,
      originalParent,
      wrapper,
      overlay,
      listboxId: `typst-math-editor-${editorId}`,
      styleFields: [],
      listeners: [],
      attributes: new Map(),
      wrapping: installSelectionWrapping(textarea, {
        skip: (start, end) => resolveDialectFor(editor, textarea.value) === "typst" &&
          (isMathText(textarea.value, start) || (start !== end && isMathText(textarea.value, end))),
        onFailure: (failure) => {
          notify(editor, `wrap-failed:${failure.reason}`);
        },
      }),
      mutationObserver: null,
      resizeObserver: null,
      suggestion: null,
      completionMotion: panelPopupMotion("typst-completion"),
      guides: null,
      refreshLabel: null,
      panelDispose: null,
      editingActive: false,
      enterPending: false,
      saveAfterComposition: false,
      composing: false,
      suppressSuggestions: false,
      lastSource: null,
      lastDialect: null,
      notified: new Set(),
      disposed: false,
    };
    try {
      setStyle(wrapper, "position", "relative");
      setStyle(wrapper, "display", "flex");
      setStyle(wrapper, "flex-direction", "column");
      setStyle(wrapper, "flex", "1 1 auto");
      setStyle(wrapper, "min-width", "0");
      setStyle(wrapper, "min-height", "0");
      setStyle(overlay, "position", "absolute");
      setStyle(overlay, "top", "0");
      setStyle(overlay, "left", "0");
      setStyle(overlay, "width", "100%");
      setStyle(overlay, "height", "100%");
      setStyle(overlay, "margin", "0");
      setStyle(overlay, "box-sizing", "border-box");
      setStyle(overlay, "border", "0");
      setStyle(overlay, "overflow", "hidden");
      setStyle(overlay, "pointer-events", "none");
      syncWrap(editor);
      setStyle(overlay, "color", "var(--typst-editor-foreground, var(--b3-theme-on-background, #1f2328))");
      originalParent.insertBefore(wrapper, textarea);
      // 普通 appendChild 会让宿主刚 select() 的输入框失焦，事后 focus 无法撤销 blur。
      const movable = wrapper as HTMLElement & { moveBefore?: (node: Node, before: Node | null) => void };
      if (hadFocus && typeof movable.moveBefore === "function") {
        movable.moveBefore(textarea, null);
      } else {
        wrapper.appendChild(textarea);
      }
      wrapper.appendChild(overlay);
      writeTrackedStyle(editor, textarea, "width", "100%");
      writeTrackedStyle(editor, textarea, "box-sizing", "border-box");
      writeTrackedStyle(editor, textarea, "display", "block");
      writeTrackedStyle(editor, textarea, "flex", "1 1 auto");
      writeTrackedStyle(editor, textarea, "min-height", "0");
      writeTrackedStyle(
        editor,
        textarea,
        "-webkit-text-fill-color",
        "transparent",
      );
      const appearance = options.appearance;
      if (appearance) {
        const gutter = originalParent.querySelector<HTMLElement>(".protyle-linenumber__rows");
        const size = parseFloat(readComputedStyle(textarea)?.getPropertyValue("font-size") ?? "") || 14;
        const family = textarea.style.getPropertyValue("font-family");
        const remeasure = () => {
          const host = asRecord(toolbar);
          if (!gutter || host?.subElement !== panel || typeof host.subElementResizeCB !== "function") return;
          try { host.subElementResizeCB(); } catch { /* Older hosts may have already dismissed the panel. */ }
        };
        const applyAppearance = () => {
          if (!isEditorAlive(editor)) return;
          const settings = appearance.read();
          const m = editorMetrics(settings, size);
          writeTrackedStyle(editor, textarea, "font-family", settings.monoFont || family);
          writeTrackedStyle(editor, textarea, "font-size", m.size + "px");
          writeTrackedStyle(editor, textarea, "line-height", m.line + "px");
          // Keep SiYuan's measurement mirror and the editable content equally wide.
          // The extra horizontal space goes outside the field, within the flex row.
          writeTrackedStyle(editor, textarea, "padding-block", m.vertical + "px");
          writeTrackedStyle(editor, textarea, "padding-inline", "8px");
          setStyle(wrapper, "margin-inline", (m.horizontal - 8) + "px");
          if (gutter) {
            writeTrackedStyle(editor, gutter, "line-height", m.line + "px");
            writeTrackedStyle(editor, gutter, "padding-block", m.vertical + "px");
          }
          syncOverlayLayout(editor);
          remeasure();
          editor.assist?.syncLayout();
        };
        applyAppearance();
        const unsubscribe = appearance.subscribe(applyAppearance);
        editor.stopAppearance = () => {
          unsubscribe();
          if (panel.contains(textarea) && gutter?.isConnected) {
            setStyle(wrapper, "margin-inline", "0");
            remeasure();
          }
        };
      } else syncOverlayLayout(editor);
      // 恢复焦点；全选（宿主 select()）折叠到末尾，避免用户随手一点清空整条公式。
      try {
        if (ownerDocument.activeElement !== textarea &&
            (hadFocus || textarea.selectionStart === 0 && textarea.selectionEnd === textarea.value.length)) {
          textarea.focus?.({ preventScroll: true } as FocusOptions);
        }
      } catch {
        try { textarea.focus?.(); } catch { /* 忽略宿主焦点限制 */ }
      }
      try {
        const length = textarea.value.length;
        const selectsAll = initialSelectionStart === 0 && initialSelectionEnd === length && length > 0;
        if (selectsAll) {
          textarea.setSelectionRange(length, length);
        } else if (typeof initialSelectionStart === "number" && typeof initialSelectionEnd === "number" &&
                   initialSelectionStart >= 0 && initialSelectionEnd <= length) {
          textarea.setSelectionRange(initialSelectionStart, initialSelectionEnd);
        }
      } catch {
        // 选区恢复失败不影响编辑。
      }
      if (options.indent) {
        editor.guides = installIndentGuides({
          container: overlay,
          getSource: () => textarea.value,
          getOptions: () => readIndentOptions() ?? defaultIndentOptions,
          enabled: indentGuidesEnabled,
          offset: () => options.appearance?.read().guideOffset ?? 4,
          sentinel: "\u200b",
        }) ?? null;
      }
      addTrackedListener(editor, wrapper, "keydown", (event) => {
        onKeyDownCapture(editor, event as KeyboardEvent);
      }, true);
      editor.disposeTypingFocus = installTypingFocus(panel, textarea, () => isEditorAlive(editor));
      addTrackedListener(editor, textarea, "copy", event => {
        if (isEditorAlive(editor) && !editor.composing) copyEditorSelection(event as ClipboardEvent, textarea,
          editor.renderElement.getAttribute("data-type") === "NodeMathBlock" ? "block" : "inline");
      }, true);
      addTrackedListener(editor, textarea, "input", (event) => {
        onInput(editor, event);
      }, false);
      addTrackedListener(editor, textarea, "compositionstart", () => {
        editor.composing = true;
        closeSuggestions(editor);
      }, false);
      addTrackedListener(editor, textarea, "compositionend", () => {
        editor.composing = false;
        renderOverlay(editor);
        notifyInput(editor);
        if (editor.saveAfterComposition) {
          editor.saveAfterComposition = false;
          if (options.onSaveShortcut) notifySourceChange(editor, options.onSaveShortcut);
        }
      }, false);
      addTrackedListener(editor, textarea, "scroll", () => {
        if (editor.disposed) {
          return;
        }
        syncScroll(editor);
      }, false);
      addTrackedListener(editor, textarea, "click", () => {
        if (editor.disposed) {
          return;
        }
        closeSuggestions(editor);
      }, false);
      addTrackedListener(editor, textarea, "blur", () => {
        const state = editor.suggestion;
        if (!state || editor.disposed) return;
        // SiYuan focuses the block during a save. commitFormula restores the
        // textarea and selection synchronously, before this microtask runs.
        queueMicrotask(() => {
          if (editor.disposed || editor.suggestion !== state) return;
          if (ownerDocument.activeElement !== textarea || textarea.value !== state.sourceAtOpen ||
              textarea.selectionStart !== state.selectionStart || textarea.selectionEnd !== state.selectionEnd ||
              textarea.readOnly || textarea.disabled || !isEditorAlive(editor)) {
            closeSuggestions(editor);
          }
        });
      }, false);
      const view = resolveView(textarea);
      const mutationConstructor = view
        ? (view as unknown as { MutationObserver?: typeof MutationObserver })
            .MutationObserver
        : undefined;
      if (typeof mutationConstructor === "function") {
        const observer = new mutationConstructor((records) => {
          if (!isEditorAlive(editor)) {
            disposeEditor(editor);
            return;
          }
          // 宿主通过隐藏面板结束编辑时，不一定移除 data-editing；显式通知一次关闭。
          try {
            const view = ownerDocument.defaultView;
            if (panel.classList?.contains("fn__none") || view?.getComputedStyle(panel).display === "none") {
              // Enter finishes moving the caret in a microtask after synthetic
              // Escape. Let it complete before tearing down the hidden editor.
              if (editor.enterPending) queueMicrotask(() => disposeEditor(editor));
              else disposeEditor(editor);
              return;
            }
          } catch {
            // 面板在宿主销毁中不可测量时忽略。
          }
          if (records.some(record => record.target === textarea && record.attributeName === "wrap")) {
            syncWrap(editor);
            syncOverlayLayout(editor);
            editor.assist?.syncLayout();
            revealEditorCaret(textarea, overlay);
          }
          // 宿主代码编辑器有时会重绘自己的 pre 子节点；若我们的 token 标记消失，
          // 重新着色一次，避免 textarea 透明后只剩纯文本/无高亮。
          if ((editor.overlay.isConnected === false ||
               (editor.overlay.getAttribute?.("data-typst-highlight") === "tokens" &&
                (editor.overlay.querySelector?.("[data-typst-token]") ?? null) === null)) &&
              editor.textarea.value.length > 0) {
            renderOverlay(editor);
          }
        });
        observer.observe(panel, {
          childList: true,
          subtree: true,
          attributes: true,
          attributeFilter: ["class", "style", "wrap"],
        });
        editor.mutationObserver = observer;
      }
      const resizeConstructor = view
        ? (view as unknown as { ResizeObserver?: ResizeObserverConstructor })
            .ResizeObserver
        : undefined;
      if (typeof resizeConstructor === "function") {
        const observer = new resizeConstructor(() => {
          if (editor.disposed) {
            return;
          }
          if (!isEditorAlive(editor)) {
            disposeEditor(editor);
            return;
          }
          syncOverlayLayout(editor);
          if (editor.trackingPreview) scheduleReveal(editor);
        });
        observer.observe(textarea);
        observer.observe(wrapper);
        editor.resizeObserver = observer;
      }
      if (options.hover && view && typeof ownerDocument.elementsFromPoint === "function") {
        editor.disposeHover = installExpressionHover(textarea, overlay,
          () => resolveDialectFor(editor, textarea.value) === "typst", options.hover(renderElement));
      }
      if (options.assistance && view && typeof ownerDocument.elementFromPoint === "function") {
        editor.assist = installAssistance(textarea, overlay, panel, options.assistance,
          () => resolveDialectFor(editor, textarea.value) === "typst", () => closeSuggestions(editor),
          renderElement, () => { editor.lastSource = null; renderOverlay(editor); });
      }
      renderOverlay(editor);
      applyRefreshLabel(editor);
      if (typeof options.onPanelReady === "function") {
        try {
          const cleanup = options.onPanelReady(panel, renderElement);
          editor.panelDispose = typeof cleanup === "function" ? cleanup : null;
        } catch {
          // 面板增强失败不能阻止公式编辑。
        }
      }
      editor.disposeViewport = installPanelViewport(panel as HTMLElement);
      editor.binding = captureBlockBinding(editor, toolbar);
      notifyEditingChange(editor, true);
    } catch {
      disposeEditor(editor);
      return null;
    }
    return editor;
  };

  /** 只在前端状态变化时回调；打开后的派生失败不能反向报告“已关闭”。 */
  const notifyEditingChange = (editor: NativeMathEditor, open: boolean): void => {
    if (editor.editingActive === open) return;
    editor.editingActive = open;
    try {
      options.onEditingChange?.(open, editor.renderElement);
    } catch {
      // 生命周期观察者失败不能影响编辑。
    }
  };

  const disposeEditor = (editor: NativeMathEditor): void => {
    if (editor.disposed) {
      return;
    }
    editor.disposed = true;
    editor.enterPending = false;
    notifyEditingChange(editor, false);
    const panelDispose = editor.panelDispose;
    editor.panelDispose = null;
    if (panelDispose !== null) {
      try { panelDispose(); } catch { /* 面板增强清理失败不影响编辑 */ }
    }
    closeSuggestions(editor);
    editor.completionMotion.reset();
    editor.disposeViewport?.();
    editor.disposeTypingFocus?.();
    editor.disposeHover?.();
    editor.assist?.dispose();
    editor.guides?.dispose();
    editor.guides = null;
    removeTrackedListeners(editor.listeners);
    editor.wrapping.dispose();
    if (editor.mutationObserver) {
      editor.mutationObserver.disconnect();
      editor.mutationObserver = null;
    }
    if (editor.resizeObserver) {
      editor.resizeObserver.disconnect();
      editor.resizeObserver = null;
    }
    restoreTrackedStyles(editor);
    editor.stopAppearance?.();
    restoreOwnAttributes(editor);
    restoreRefreshLabel(editor);
    const wrapper = editor.wrapper;
    const textarea = editor.textarea;
    const overlay = editor.overlay;
    const relationsIntact =
      editor.panel.contains(wrapper) &&
      wrapper.parentNode === editor.originalParent &&
      textarea.parentNode === wrapper;
    if (relationsIntact) {
      editor.originalParent.insertBefore(textarea, wrapper);
      wrapper.parentNode?.removeChild(wrapper);
    } else if (overlay.parentNode) {
      overlay.parentNode.removeChild(overlay);
      if (
        wrapper.parentNode &&
        !wrapper.contains(textarea) &&
        wrapper.childNodes.length === 0
      ) {
        wrapper.parentNode.removeChild(wrapper);
      }
    }
    if (editors.get(editor.panel) === editor) {
      editors.delete(editor.panel);
    }
  };

  const enhance = (rawDetail: unknown): boolean => {
    const detail = asRecord(rawDetail);
    if (!detail) {
      return false;
    }
    const panel = resolvePanel(detail.toolbar);
    if (!panel) {
      return false;
    }
    if (!isElement(detail.renderElement)) {
      return false;
    }
    const renderElement = detail.renderElement as HTMLElement;
    if (!isMathRenderElement(renderElement)) {
      return false;
    }
    const textarea = findMathTextarea(panel);
    if (!textarea) {
      return false;
    }
    const existing = editors.get(panel);
    if (existing) {
      if (!isEditorAlive(existing)) {
        disposeEditor(existing);
      } else if (existing.textarea === textarea && existing.renderElement === renderElement) {
        return false;
      } else {
        disposeEditor(existing);
      }
    }
    const blockElement = isElement(detail.blockElement)
      ? (detail.blockElement as HTMLElement)
      : null;
    const editor = createEditor(
      panel,
      renderElement,
      blockElement,
      detail.protyle,
      textarea,
      detail.toolbar,
    );
    if (!editor) {
      return false;
    }
    editors.set(panel, editor);
    return true;
  };

  const dispose = (): void => {
    for (const editor of [...editors.values()]) {
      disposeEditor(editor);
    }
    editors.clear();
  };

  const diagnostics: NativeMathEditorEnhancer["diagnostics"] = (target, body, items) => {
    for (const editor of editors.values()) {
      if (editor.renderElement !== target || editor.disposed || editor.composing) continue;
      if (editor.assist?.diagnostics(body, items)) {
        editor.lastSource = null;
        renderOverlay(editor);
      }
    }
  };
  const reconcileReplacements: NativeMathEditorEnhancer["reconcileReplacements"] = (protyle, records) => {
    for (const editor of editors.values()) {
      const { binding, renderElement, panel, textarea } = editor;
      if (!binding || protyle !== editor.protyle || renderElement.isConnected || !editor.editingActive) continue;
      const removal = records.find(record => record.type === "childList" &&
        Array.from(record.removedNodes).includes(renderElement));
      if (!removal || !isEditorAlive(editor) || textarea.disabled || textarea.readOnly ||
          binding.host.toolbar !== binding.toolbar || binding.toolbar.subElement !== panel ||
          binding.toolbar.subElementCloseCB !== binding.commit || panel.classList?.contains("fn__none") ||
          editor.document.defaultView?.getComputedStyle(panel).display === "none") continue;
      if (!restoreBlockIdentity(editor, removal)) notify(editor, "block-replaced");
    }
  };
  return { enhance, diagnostics, dispose, reconcileReplacements };
}
