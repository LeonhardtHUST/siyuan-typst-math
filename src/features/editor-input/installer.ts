/**
 * WP-C:R2 快捷建式 + R3 符号回退的接线层（唯一写 DOM 事件的地方）。
 *
 * 冻结接口（PLAN-20261208 §3.1 / 任务契约）：
 * ```ts
 * installEditorInput(doc, {
 *   settings: () => ({autoInlineMath, restoreSymbols}),
 *   protyleOf: (root: Element) => unknown | null,
 *   hostEvents?: { onEditorOpen?: (listener) => () => void },
 * }): { dispose(): void }
 * ```
 *
 * 分工：
 * - `symbol-shortcut.ts`：纯文本/事件形态判定；
 * - `session.ts`：回退会话与有效性；
 * - `host-bridge.ts`：protyle 能力探测与最小宿主动作；
 * - 本文件：document 捕获阶段的 input/keydown、会话登记、回退决策。
 *
 * 原则：任何能力缺失都不改 DOM（零副作用），只 console.warn 一次。
 */
import {
  asRecord,
  closestElement,
  collectElements,
  containsNode,
  deleteTrailingSymbols,
  dispatchPanelEscape,
  findActivePanel,
  findBlockElement,
  findEmptyMathBlock,
  findNewEmptyInlineMathElement,
  findPanelTextarea,
  hasClass,
  hostUndoFunction,
  isConnectedElement,
  isEditableWysiwygRoot,
  isElementLike,
  isExcludedCaretContext,
  isEmptyFormulaElement,
  isInlineMathElement,
  isInsideProtyleUtil,
  isMathBlockElement,
  isMathRenderElement,
  isProtyleEditable,
  isTextareaLike,
  isTextLike,
  openInlineMathMark,
  probeProtyle,
  queryDocumentSelection,
  resolvePanelFromToolbar,
  resolveProtyleRoot,
  restoreInlineSymbols,
  restoreSymbolsAtCaret,
  runHostUndo,
  singleRangeOf,
  syntheticInputMarker,
  textDataOf,
  textContentOf,
  type UnknownRecord,
} from "./host-bridge.ts";
import {
  createSessionRegistry,
  hasEmptyFormulaContent,
  type FormulaSession,
  type FormulaSessionKind,
  type FormulaSessionOrigin,
} from "./session.ts";
import {
  caretImmediatelyAfter,
  hasCommandModifier,
  hasOtherContentBeyondShortcut,
  hostBlockSessionGraceMs,
  isImeComposition,
  isRangeCollapsed,
  isShortcutInputType,
  matchTrailingShortcut,
  type ShortcutSymbols,
} from "./symbol-shortcut.ts";

export type EditorInputSettings = Readonly<{
  autoInlineMath: boolean;
  restoreSymbols: boolean;
}>;

export type EditorInputHostEvents = Readonly<{
  /** 宿主 `open-noneditableblock` 的转发；返回退订函数，dispose 时调用。 */
  onEditorOpen?: (listener: (detail: unknown) => void) => (() => void);
}>;

export type EditorInputOptions = Readonly<{
  settings: () => EditorInputSettings;
  protyleOf: (root: Element) => unknown | null;
  hostEvents?: EditorInputHostEvents;
}>;

export type EditorInputController = Readonly<{
  dispose: () => void;
}>;

type PendingInlineCreation = {
  root: Element | null;
  symbols: ShortcutSymbols;
  createdAt: number;
};

type PendingBlockSession = {
  root: Element;
  blockElement: Element | null;
  symbols: ShortcutSymbols;
  protyle: unknown;
  createdAt: number;
  done: boolean;
};

type PanelTarget = {
  protyle: unknown;
  renderElement: Element;
  panel: Element | null;
};

const noopController: EditorInputController = {
  dispose: () => {
    // 环境缺 DOM 能力时的 no-op 控制器。
  },
};

const readSettings = (options: EditorInputOptions): EditorInputSettings => {
  try {
    const value = options.settings();
    if (value !== null && typeof value === "object") {
      return {
        autoInlineMath: value.autoInlineMath === true,
        restoreSymbols: value.restoreSymbols === true,
      };
    }
  } catch {
    // fail-closed：设置读取失败视为全关
  }
  return { autoInlineMath: false, restoreSymbols: false };
};

const isUndoCombo = (event: UnknownRecord): boolean =>
  (event.ctrlKey === true || event.metaKey === true) &&
  event.shiftKey !== true &&
  (event.key === "z" || event.key === "Z" || event.code === "KeyZ");

const isBackspaceKey = (event: UnknownRecord): boolean => event.key === "Backspace";

const textareaValueOf = (textarea: unknown): string => {
  const record = asRecord(textarea);
  return record !== null && typeof record.value === "string" ? record.value : "";
};

const textareaSelectionStartOf = (textarea: unknown): number => {
  const record = asRecord(textarea);
  return record !== null && typeof record.selectionStart === "number" ? record.selectionStart : 0;
};

const stopEventPropagation = (event: UnknownRecord): void => {
  const preventDefault = event.preventDefault;
  if (typeof preventDefault === "function") {
    (preventDefault as () => void).call(event);
  }
  const stopImmediate = event.stopImmediatePropagation;
  if (typeof stopImmediate === "function") {
    (stopImmediate as () => void).call(event);
  }
  const stop = event.stopPropagation;
  if (typeof stop === "function") {
    (stop as () => void).call(event);
  }
};

export const installEditorInput = (
  doc: Document | null | undefined,
  options: EditorInputOptions,
): EditorInputController => {
  const docRecord = asRecord(doc);
  if (docRecord === null || typeof docRecord.addEventListener !== "function") {
    return noopController;
  }
  const addEventListenerOf = docRecord.addEventListener as (
    type: string,
    listener: (event: unknown) => void,
    capture?: boolean,
  ) => void;
  const removeEventListenerOf =
    typeof docRecord.removeEventListener === "function"
      ? (docRecord.removeEventListener as (
          type: string,
          listener: (event: unknown) => void,
          capture?: boolean,
        ) => void)
      : null;
  const addListener = (
    type: string,
    listener: (event: unknown) => void,
    capture: boolean,
  ): void => {
    addEventListenerOf.call(doc, type, listener, capture);
  };
  const removeListener: (
    type: string,
    listener: (event: unknown) => void,
    capture: boolean,
  ) => void = removeEventListenerOf === null
    ? () => {
        // 没有 removeEventListener 时无需移除
      }
    : (type, listener, capture) => {
        removeEventListenerOf.call(doc, type, listener, capture);
      };

  let disposed = false;
  const warnSeen = new Set<string>();
  const rootProtyles = new WeakMap<object, unknown>();
  const panelTargets = new WeakMap<object, PanelTarget>();
  const hostUnsubscribes: Array<() => void> = [];
  const timerIds = new Set<unknown>();
  const pendingBlocks: PendingBlockSession[] = [];
  let pendingInline: PendingInlineCreation | null = null;

  const now = (): number => Date.now();

  const warnOnce = (key: string, message: string): void => {
    if (warnSeen.has(key)) {
      return;
    }
    warnSeen.add(key);
    try {
      console.warn(`[typst] ${message}`);
    } catch {
      // console 不可用时静默
    }
  };

  const registry = createSessionRegistry({
    now,
    isEditable: (session: FormulaSession): boolean => {
      const root = session.root;
      if (root !== null && !isEditableWysiwygRoot(root)) {
        return false;
      }
      return isProtyleEditable(session.protyle);
    },
  });

  const resolveProtyle = (root: Element | null): unknown => {
    if (root === null) {
      return null;
    }
    try {
      const fromHost = options.protyleOf(root);
      if (fromHost !== null && fromHost !== undefined) {
        rootProtyles.set(root, fromHost);
        return fromHost;
      }
    } catch {
      // 宿主回调异常按“拿不到 protyle”处理（fail-closed）
    }
    const cached = rootProtyles.get(root);
    return cached ?? null;
  };

  const resolveProtyleForSession = (session: FormulaSession): unknown => {
    const direct = session.protyle;
    if (direct !== null && direct !== undefined) {
      return direct;
    }
    return resolveProtyle(session.root);
  };

  const scheduleTimer = (callback: () => void, delayMs: number): void => {
    const setTimer = (globalThis as { setTimeout?: unknown }).setTimeout;
    if (typeof setTimer !== "function") {
      return;
    }
    let id: unknown;
    try {
      id = (setTimer as (handler: () => void, timeout?: number) => unknown)(callback, delayMs);
    } catch {
      return;
    }
    const handle = asRecord(id);
    if (handle !== null && typeof handle.unref === "function") {
      try {
        (handle.unref as () => void).call(id);
      } catch {
        // 忽略 unref 失败
      }
    }
    timerIds.add(id);
  };

  const scheduleMicrotask = (callback: () => void): void => {
    try {
      Promise.resolve().then(callback).catch(() => undefined);
    } catch {
      // 极端环境：微任务不可用时由 0ms 定时器兜底
    }
  };

  const registerSession = (input: Readonly<{
    element: Element;
    kind: FormulaSessionKind;
    symbols: ShortcutSymbols;
    origin: FormulaSessionOrigin;
    root: Element | null;
    protyle: unknown;
  }>): FormulaSession | null => {
    if (!readSettings(options).restoreSymbols) {
      return null;
    }
    try {
      return registry.register(input);
    } catch {
      return null;
    }
  };

  const bindPanel = (
    session: FormulaSession,
    panel: Element | null,
    textarea: HTMLTextAreaElement | null,
  ): void => {
    try {
      registry.associatePanel(session, panel, textarea);
    } catch {
      // 关联失败只会让面板路径失效，不影响元素路径
    }
  };

  const bindActivePanel = (session: FormulaSession): void => {
    const panel = findActivePanel(doc);
    const textarea = panel === null ? null : findPanelTextarea(panel);
    if (panel !== null || textarea !== null) {
      bindPanel(session, panel, textarea);
    }
  };

  const registerInlineSession = (
    element: Element,
    symbols: ShortcutSymbols,
    root: Element | null,
    protyle: unknown,
    panel: Element | null,
    textarea: HTMLTextAreaElement | null,
  ): FormulaSession | null => {
    if (registry.byElement(element) !== null) {
      return registry.byElement(element);
    }
    const session = registerSession({
      element,
      kind: "inline",
      symbols,
      origin: "shortcut",
      root,
      protyle,
    });
    if (session === null) {
      return null;
    }
    if (panel !== null || textarea !== null) {
      bindPanel(session, panel, textarea);
    } else {
      bindActivePanel(session);
    }
    return session;
  };

  const registerBlockSession = (
    element: Element,
    symbols: ShortcutSymbols,
    root: Element,
    protyle: unknown,
    panel: Element | null,
    textarea: HTMLTextAreaElement | null,
  ): FormulaSession | null => {
    if (registry.byElement(element) !== null) {
      return null;
    }
    const session = registerSession({
      element,
      kind: "block",
      symbols,
      origin: "host",
      root,
      protyle,
    });
    if (session === null) {
      return null;
    }
    if (panel !== null || textarea !== null) {
      bindPanel(session, panel, textarea);
    } else {
      bindActivePanel(session);
    }
    return session;
  };

  // -------------------------------------------------------------------------
  // 宿主 open-noneditableblock：面板 textarea ↔ renderElement、root → protyle，
  // 以及刚创建公式的会话绑定。
  // -------------------------------------------------------------------------
  const takePendingInline = (root: Element | null): PendingInlineCreation | null => {
    const pending = pendingInline;
    if (pending === null) {
      return null;
    }
    if (root !== null && pending.root !== null && pending.root !== root) {
      return null;
    }
    if (now() - pending.createdAt > 5_000) {
      return null;
    }
    pendingInline = null;
    return pending;
  };

  const takePendingBlock = (root: Element | null): PendingBlockSession | null => {
    for (const pending of pendingBlocks) {
      if (pending.done) {
        continue;
      }
      if (root !== null && pending.root !== root) {
        continue;
      }
      if (now() - pending.createdAt > hostBlockSessionGraceMs) {
        continue;
      }
      pending.done = true;
      return pending;
    }
    return null;
  };

  const onEditorOpen = (detail: unknown): void => {
    if (disposed) {
      return;
    }
    const record = asRecord(detail);
    if (record === null) {
      return;
    }
    const renderElement = record.renderElement;
    if (!isElementLike(renderElement)) {
      return;
    }
    const protyle = record.protyle ?? null;
    const root =
      closestElement(renderElement, (element) => hasClass(element, "protyle-wysiwyg")) ??
      resolveProtyleRoot(protyle);
    if (root !== null && protyle !== null && protyle !== undefined) {
      rootProtyles.set(root, protyle);
    }
    const panel =
      resolvePanelFromToolbar(record.toolbar) ??
      resolvePanelFromToolbar(asRecord(protyle)?.toolbar);
    const textarea = panel === null ? null : findPanelTextarea(panel);
    if (textarea !== null) {
      panelTargets.set(textarea, { protyle, renderElement, panel });
    }
    if (!isMathRenderElement(renderElement)) {
      return;
    }
    if (isInlineMathElement(renderElement) && isEmptyFormulaElement(renderElement, "inline")) {
      const inlinePending = takePendingInline(root);
      if (inlinePending !== null) {
        registerInlineSession(
          renderElement,
          inlinePending.symbols,
          root ?? inlinePending.root,
          protyle,
          panel,
          textarea,
        );
        return;
      }
    }
    if (isMathBlockElement(renderElement) && isEmptyFormulaElement(renderElement, "block")) {
      const blockPending = takePendingBlock(root);
      if (blockPending !== null) {
        registerBlockSession(
          renderElement,
          blockPending.symbols,
          root ?? blockPending.root,
          protyle ?? blockPending.protyle,
          panel,
          textarea,
        );
      }
    }
  };

  // -------------------------------------------------------------------------
  // 块公式会话：input 捕获后等宿主把段落归一化成空 NodeMathBlock。
  // -------------------------------------------------------------------------
  const checkPendingBlock = (pending: PendingBlockSession): void => {
    if (disposed || pending.done) {
      return;
    }
    const mathBlock = findEmptyMathBlock(pending.root, pending.blockElement);
    if (mathBlock === null) {
      return;
    }
    if (registry.byElement(mathBlock) !== null) {
      pending.done = true;
      return;
    }
    const session = registerBlockSession(
      mathBlock,
      pending.symbols,
      pending.root,
      pending.protyle,
      null,
      null,
    );
    if (session !== null) {
      pending.done = true;
    }
  };

  const watchBlockSession = (
    root: Element,
    blockElement: Element | null,
    symbols: ShortcutSymbols,
    protyle: unknown,
  ): void => {
    const pending: PendingBlockSession = {
      root,
      blockElement,
      symbols,
      protyle,
      createdAt: now(),
      done: false,
    };
    pendingBlocks.push(pending);
    const check = (): void => {
      checkPendingBlock(pending);
    };
    scheduleMicrotask(check);
    scheduleTimer(check, 0);
    scheduleTimer(check, hostBlockSessionGraceMs);
  };

  // -------------------------------------------------------------------------
  // 行内建式
  // -------------------------------------------------------------------------
  const probeCreation = (
    root: Element,
  ): { protyle: unknown; capabilities: ReturnType<typeof probeProtyle> } | null => {
    const protyle = resolveProtyle(root);
    if (protyle === null || protyle === undefined) {
      warnOnce("protyle", "未找到宿主 protyle，保留字面量符号（$$ / ￥￥ 不建式）");
      return null;
    }
    const capabilities = probeProtyle(protyle);
    if (!capabilities.canCreateInlineMath) {
      warnOnce("api", "宿主缺少 inline-mark 接口（toolbar.setInlineMark / 可写 range），保留字面量符号");
      return null;
    }
    return { protyle, capabilities };
  };

  /**
   * 宿主 `setInlineMark` 若没有同步派发 open-noneditableblock，就在 DOM 里找新建的空
   * inline-math。找不到说明宿主没有真正建出公式，调用方必须恢复符号（fail-closed）。
   */
  const adoptCreatedInline = (
    root: Element,
    symbols: ShortcutSymbols,
    protyle: unknown,
    before: readonly Element[],
  ): FormulaSession | null => {
    const created = findNewEmptyInlineMathElement(root, before);
    if (created === null) {
      return null;
    }
    return registerInlineSession(created, symbols, root, protyle, null, null);
  };

  const createInlineFormula = (
    root: Element,
    node: unknown,
    offset: number,
    symbols: ShortcutSymbols,
    event: UnknownRecord,
  ): void => {
    const probed = probeCreation(root);
    if (probed === null) {
      return;
    }
    const before = collectElements(
      root,
      (element) => isInlineMathElement(element) && isEmptyFormulaElement(element, "inline"),
    );
    const pending: PendingInlineCreation = { root, symbols, createdAt: now() };
    pendingInline = pending;
    const caret = deleteTrailingSymbols(doc, node, offset, symbols);
    if (caret === null) {
      pendingInline = null;
      return;
    }
    const opened = openInlineMathMark({
      doc,
      protyle: probed.protyle,
      toolbar: probed.capabilities.toolbar,
      range: caret,
    });
    if (!opened) {
      restoreSymbolsAtCaret(node, offset - symbols.length, symbols);
      if (pendingInline === pending) {
        pendingInline = null;
      }
      warnOnce("api", "宿主 inline-mark 事务失败，符号已恢复、未改 DOM 结构");
      return;
    }
    if (pendingInline === pending) {
      pendingInline = null;
      const adopted = adoptCreatedInline(root, symbols, probed.protyle, before);
      if (adopted === null) {
        // 宿主没有建出元素：把符号放回去，并把按键交还宿主（不 preventDefault）。
        restoreSymbolsAtCaret(node, offset - symbols.length, symbols);
        warnOnce("api", "宿主 setInlineMark 未创建公式元素，符号已恢复、未拦截输入");
        return;
      }
    }
    stopEventPropagation(event);
  };

  // -------------------------------------------------------------------------
  // input（document 捕获阶段）
  // -------------------------------------------------------------------------
  const onInput = (event: unknown): void => {
    if (disposed) {
      return;
    }
    const record = asRecord(event);
    if (record === null || record[syntheticInputMarker] === true) {
      return;
    }
    const target = record.target;
    // 数学编辑面板里的输入：会话作废，按键/输入交还宿主。
    const panelSession = registry.markPanelInput(target);
    if (panelSession !== null) {
      return;
    }
    if (isInsideProtyleUtil(target)) {
      return;
    }
    const settings = readSettings(options);
    if (!settings.autoInlineMath && !settings.restoreSymbols) {
      return;
    }
    if (isImeComposition(record) || !isShortcutInputType(record.inputType) || hasCommandModifier(record)) {
      return;
    }
    const selection = queryDocumentSelection(doc);
    const range = singleRangeOf(selection);
    if (range === null || !isRangeCollapsed(range)) {
      return;
    }
    const node = range.startContainer;
    if (!isElementLike(target) && !isTextLike(target)) {
      return;
    }
    const root = closestElement(target, (element) => hasClass(element, "protyle-wysiwyg"));
    if (root === null || !isEditableWysiwygRoot(root)) {
      return;
    }
    if (!containsNode(root, node) || !containsNode(target, node)) {
      return;
    }
    if (isExcludedCaretContext(node, root)) {
      return;
    }
    const offset = range.startOffset ?? 0;
    const beforeCaret = textDataOf(node).slice(0, offset);
    const symbols = matchTrailingShortcut(beforeCaret);
    if (symbols === null) {
      return;
    }
    const blockElement = findBlockElement(node, root);
    const blockText = blockElement === null ? "" : textContentOf(blockElement);
    if (!hasOtherContentBeyondShortcut(blockText, symbols)) {
      // 整块只有符号：不拦截，交宿主原生行为；只为宿主的空块公式登记回退会话。
      if (settings.restoreSymbols) {
        watchBlockSession(root, blockElement, symbols, resolveProtyle(root));
      }
      return;
    }
    if (!settings.autoInlineMath) {
      return;
    }
    createInlineFormula(root, node, offset, symbols, record);
  };

  // -------------------------------------------------------------------------
  // keydown（document 捕获阶段）：回退
  // -------------------------------------------------------------------------
  const sessionAfterCaret = (root: Element): FormulaSession | null => {
    const selection = queryDocumentSelection(doc);
    const range = singleRangeOf(selection);
    if (range === null || !isRangeCollapsed(range)) {
      return null;
    }
    for (const session of registry.all()) {
      if (session.kind !== "inline") {
        continue;
      }
      if (session.root !== null && session.root !== root) {
        continue;
      }
      if (!registry.isValid(session)) {
        continue;
      }
      if (caretImmediatelyAfter(range, session.element)) {
        return session;
      }
    }
    return null;
  };

  const panelIsEmptyAtStart = (session: FormulaSession, target: unknown): boolean => {
    const textarea =
      session.textarea ?? (isTextareaLike(target) ? (target as HTMLTextAreaElement) : null);
    if (textarea === null) {
      return false;
    }
    return textareaValueOf(textarea) === "" && textareaSelectionStartOf(textarea) === 0;
  };

  /**
   * 回退决策（先探测能力，再决定是否拦截）：
   * - 宿主 undo 可用：拦截 + 关面板 + 宿主 undo；
   * - 否则只对空 inline 公式做 DOM 回退；
   * - 块公式没有 undo 时不动（交给宿主）。
   */
  const rollbackSession = (session: FormulaSession, event: UnknownRecord): boolean => {
    if (!registry.isValid(session)) {
      return false;
    }
    const protyle = resolveProtyleForSession(session);
    const undoAvailable = hostUndoFunction(protyle) !== null;
    const inlineFallback =
      session.kind === "inline" &&
      isConnectedElement(session.element) &&
      hasEmptyFormulaContent(session.element);
    if (!undoAvailable && !inlineFallback) {
      return false;
    }
    stopEventPropagation(event);
    const textarea =
      session.textarea ?? (isTextareaLike(event.target) ? (event.target as HTMLTextAreaElement) : null);
    if (textarea !== null) {
      dispatchPanelEscape(textarea);
    }
    if (undoAvailable) {
      runHostUndo(protyle);
    } else {
      restoreInlineSymbols({
        doc,
        element: session.element,
        symbols: session.symbols,
        root: session.root,
      });
    }
    registry.consume(session);
    return true;
  };

  const onKeydown = (event: unknown): void => {
    if (disposed) {
      return;
    }
    const record = asRecord(event);
    if (record === null || record.isComposing === true) {
      return;
    }
    if (!readSettings(options).restoreSymbols) {
      return;
    }
    const target = record.target;
    const panelSession = registry.byPanel(target);
    if (panelSession !== null) {
      if (!registry.isValid(panelSession)) {
        return;
      }
      if (isBackspaceKey(record)) {
        if (!panelIsEmptyAtStart(panelSession, target)) {
          return;
        }
        rollbackSession(panelSession, record);
        return;
      }
      if (isUndoCombo(record)) {
        if (!panelIsEmptyAtStart(panelSession, target)) {
          return;
        }
        rollbackSession(panelSession, record);
      }
      return;
    }
    if (isInsideProtyleUtil(target)) {
      return;
    }
    if (!isBackspaceKey(record) || hasCommandModifier(record) || record.shiftKey === true) {
      return;
    }
    if (!isElementLike(target)) {
      return;
    }
    const root = closestElement(target, (element) => hasClass(element, "protyle-wysiwyg"));
    if (root === null || !isEditableWysiwygRoot(root)) {
      return;
    }
    const session = sessionAfterCaret(root);
    if (session === null) {
      return;
    }
    rollbackSession(session, record);
  };

  // -------------------------------------------------------------------------
  // 安装 / 卸载
  // -------------------------------------------------------------------------
  addListener("input", onInput, true);
  addListener("keydown", onKeydown, true);
  if (options.hostEvents?.onEditorOpen !== undefined) {
    try {
      const unsubscribe = options.hostEvents.onEditorOpen(onEditorOpen);
      if (typeof unsubscribe === "function") {
        hostUnsubscribes.push(unsubscribe);
      }
    } catch {
      warnOnce("host-events", "宿主事件订阅失败，快捷建式仍可用但面板会话不会绑定");
    }
  }

  return {
    dispose: (): void => {
      if (disposed) {
        return;
      }
      disposed = true;
      if (removeListener !== null) {
        try {
          removeListener("input", onInput, true);
          removeListener("keydown", onKeydown, true);
        } catch {
          // 卸载失败不抛
        }
      }
      for (const unsubscribe of hostUnsubscribes) {
        try {
          unsubscribe();
        } catch {
          // 退订失败不抛
        }
      }
      hostUnsubscribes.length = 0;
      for (const id of timerIds) {
        try {
          const clearTimer = (globalThis as { clearTimeout?: unknown }).clearTimeout;
          if (typeof clearTimer === "function") {
            (clearTimer as (handle: unknown) => void)(id);
          }
        } catch {
          // 忽略
        }
      }
      timerIds.clear();
      pendingBlocks.length = 0;
      pendingInline = null;
      registry.clear();
    },
  };
};
