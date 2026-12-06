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

export type NativeMathEditorContext = Readonly<{
  protyle: unknown;
  renderElement: HTMLElement;
  blockElement: HTMLElement | null;
  textarea: HTMLTextAreaElement;
  source: string;
}>;

export type NativeMathEditorNoticeReason =
  | "dialect-fallback"
  | "highlight-plain"
  | "completion-stale"
  | "completion-unavailable"
  | "completion-mismatch"
  | `wrap-failed:${SelectionWrapFailureReason}`;

export type NativeMathEditorEnhancerOptions = Readonly<{
  resolveDialect: (context: NativeMathEditorContext) => MathDialect;
  onNotice?: (reason: string) => void;
}>;

export type NativeMathEditorEnhancer = Readonly<{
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
};

type ResizeObserverLike = Readonly<{
  observe: (target: Element) => void;
  disconnect: () => void;
}>;

type ResizeObserverConstructor = new (
  callback: () => void,
) => ResizeObserverLike;

type NativeMathEditor = {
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
  wrapping: SelectionWrappingController;
  mutationObserver: MutationObserver | null;
  resizeObserver: ResizeObserverLike | null;
  suggestion: SuggestionState | null;
  composing: boolean;
  suppressSuggestions: boolean;
  lastSource: string | null;
  lastDialect: MathDialect | null;
  notified: Set<string>;
  disposed: boolean;
};

const maxHighlightTokens = 1024;

const tokenColors: Record<MathTokenKind, string> = {
  plain: "var(--b3-theme-on-background, #1f2328)",
  comment: "var(--b3-theme-on-surface, #6e7781)",
  string: "var(--b3-card-success-color, #116329)",
  command: "var(--b3-theme-primary, #6639ba)",
  keyword: "var(--b3-card-error-color, #cf222e)",
  symbol: "var(--b3-card-info-color, #0550ae)",
  identifier: "var(--b3-theme-on-background, #1f2328)",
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
    syncScroll(editor);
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
    if (editor.lastSource === source && editor.lastDialect === dialect) {
      syncScroll(editor);
      return;
    }
    editor.lastSource = source;
    editor.lastDialect = dialect;
    const overlay = editor.overlay;
    while (overlay.firstChild) {
      overlay.removeChild(overlay.firstChild);
    }
    const tokens = tokenizeMathSource(source, dialect);
    if (tokens.length > maxHighlightTokens) {
      overlay.appendChild(editor.document.createTextNode(source));
      notify(editor, "highlight-plain");
    } else {
      for (const token of tokens) {
        const span = editor.document.createElement("span");
        span.textContent = token.text;
        span.style.setProperty("color", tokenColors[token.kind]);
        overlay.appendChild(span);
      }
    }
    if (/[\r\n]$/.test(source)) {
      overlay.appendChild(editor.document.createTextNode("\u200b"));
    }
    syncScroll(editor);
  };

  const closeSuggestions = (editor: NativeMathEditor): void => {
    const state = editor.suggestion;
    if (!state) {
      return;
    }
    editor.suggestion = null;
    removeTrackedListeners(state.listeners);
    const parent = state.listbox.parentNode;
    if (parent) {
      parent.removeChild(state.listbox);
    }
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
    const offsetTop = active.offsetTop;
    const clientHeight = state.listbox.clientHeight;
    if (
      typeof offsetTop === "number" &&
      typeof clientHeight === "number" &&
      clientHeight > 0
    ) {
      if (offsetTop < state.listbox.scrollTop) {
        state.listbox.scrollTop = offsetTop;
      } else if (
        offsetTop + active.offsetHeight >
        state.listbox.scrollTop + clientHeight
      ) {
        state.listbox.scrollTop =
          offsetTop + active.offsetHeight - clientHeight;
      }
    }
  };

  const positionListbox = (
    editor: NativeMathEditor,
    listbox: HTMLElement,
  ): void => {
    let left = 8;
    let top = 0;
    let width = 0;
    if (
      typeof editor.textarea.getBoundingClientRect === "function" &&
      typeof editor.panel.getBoundingClientRect === "function"
    ) {
      try {
        const areaRect = editor.textarea.getBoundingClientRect();
        const panelRect = editor.panel.getBoundingClientRect();
        left = Math.max(0, areaRect.left - panelRect.left);
        top = Math.max(0, areaRect.bottom - panelRect.top);
        width = areaRect.width;
      } catch {
        left = 8;
        top = 0;
        width = 0;
      }
    }
    setStyle(listbox, "left", `${Math.round(left)}px`);
    setStyle(listbox, "top", `${Math.round(top)}px`);
    setStyle(listbox, "min-width", `${Math.max(220, Math.round(width))}px`);
  };

  const showSuggestions = (
    editor: NativeMathEditor,
    entries: readonly MathCompletion[],
  ): void => {
    closeSuggestions(editor);
    const textarea = editor.textarea;
    const listbox = editor.document.createElement("div");
    listbox.id = `${editor.listboxId}-listbox`;
    listbox.setAttribute("role", "listbox");
    listbox.setAttribute("aria-label", "数学补全");
    setStyle(listbox, "position", "absolute");
    setStyle(listbox, "z-index", "10");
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
    };
    setOwnAttribute(editor, "role", "combobox");
    setOwnAttribute(editor, "aria-autocomplete", "list");
    setOwnAttribute(editor, "aria-controls", listbox.id);
    setOwnAttribute(editor, "aria-expanded", "true");
    setOwnAttribute(editor, "aria-activedescendant", options[0].element.id);
    positionListbox(editor, listbox);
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
    const entries = getMathCompletions({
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
    if (editor.suppressSuggestions) {
      return;
    }
    refreshSuggestions(editor, false);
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
        event.preventDefault();
        event.stopImmediatePropagation();
        acceptSuggestion(editor, state.selectedIndex);
        return;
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
  ): NativeMathEditor | null => {
    const ownerDocument = textarea.ownerDocument;
    if (!ownerDocument || typeof ownerDocument.createElement !== "function") {
      return null;
    }
    const originalParent = textarea.parentElement;
    if (!originalParent) {
      return null;
    }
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
        onFailure: (failure) => {
          notify(editor, `wrap-failed:${failure.reason}`);
        },
      }),
      mutationObserver: null,
      resizeObserver: null,
      suggestion: null,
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
      setStyle(overlay, "white-space", "pre-wrap");
      setStyle(overlay, "overflow-wrap", "break-word");
      setStyle(overlay, "word-break", "normal");
      setStyle(overlay, "color", "var(--b3-theme-on-background, #1f2328)");
      originalParent.insertBefore(wrapper, textarea);
      wrapper.appendChild(textarea);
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
      syncOverlayLayout(editor);
      addTrackedListener(editor, wrapper, "keydown", (event) => {
        onKeyDownCapture(editor, event as KeyboardEvent);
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
        if (editor.disposed) {
          return;
        }
        closeSuggestions(editor);
      }, false);
      const view = resolveView(textarea);
      const mutationConstructor = view
        ? (view as unknown as { MutationObserver?: typeof MutationObserver })
            .MutationObserver
        : undefined;
      if (typeof mutationConstructor === "function") {
        const observer = new mutationConstructor(() => {
          if (!isEditorAlive(editor)) {
            disposeEditor(editor);
          }
        });
        observer.observe(panel, { childList: true, subtree: true });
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
        });
        observer.observe(textarea);
        observer.observe(wrapper);
        editor.resizeObserver = observer;
      }
      renderOverlay(editor);
    } catch {
      disposeEditor(editor);
      return null;
    }
    return editor;
  };

  const disposeEditor = (editor: NativeMathEditor): void => {
    if (editor.disposed) {
      return;
    }
    editor.disposed = true;
    closeSuggestions(editor);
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
    restoreOwnAttributes(editor);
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
      } else if (existing.textarea === textarea) {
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

  return { enhance, dispose };
}
