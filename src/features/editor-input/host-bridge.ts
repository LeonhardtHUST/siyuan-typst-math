/**
 * WP-C 宿主桥：只做「能力探测 + 最小动作」。
 *
 * 设计约束（PLAN-20261208 §2.2/§2.3、任务契约）：
 * - 任何能力缺失都 fail-closed：调用方在动手前先探测，探测失败就零 DOM 改动；
 * - 不直接写宿主数据，不`execCommand`，不伪造创建：行内公式只经宿主
 *   `toolbar.setInlineMark(protyle, "inline-math", "range", {type: "inline-math"})`；
 * - DOM 回退只用于「空的行内公式」，块公式没有安全入口，一律交给宿主 undo。
 *
 * 本模块结构性地读取 DOM 形态（`nodeType` / `getAttribute` / `parentNode`），
 * 不依赖全局 `Element` 构造器：真实宿主与 Node 测试替身都能运行。
 */

export type UnknownRecord = Record<string, unknown>;

/** 合成 InputEvent 的标记：插件自己派发的 input 不再参与快捷建式，避免反馈循环。 */
export const syntheticInputMarker = "__typstEditorInputSynthetic";

export const asRecord = (value: unknown): UnknownRecord | null => {
  if (typeof value !== "object" || value === null) {
    return null;
  }
  return value as UnknownRecord;
};

export const nodeTypeOf = (value: unknown): number => {
  const record = asRecord(value);
  return record !== null && typeof record.nodeType === "number" ? record.nodeType : 0;
};

export const isElementLike = (value: unknown): value is Element => {
  const record = asRecord(value);
  if (record === null || record.nodeType !== 1) {
    return false;
  }
  return (
    typeof record.getAttribute === "function" &&
    typeof record.appendChild === "function" &&
    typeof record.insertBefore === "function"
  );
};

export const isTextLike = (value: unknown): boolean => nodeTypeOf(value) === 3;

export const isTextareaLike = (value: unknown): value is HTMLTextAreaElement => {
  const record = asRecord(value);
  if (record === null || !isElementLike(value)) {
    return false;
  }
  return typeof record.value === "string" && typeof record.setSelectionRange === "function";
};

export const parentNodeOf = (node: unknown): unknown => {
  const record = asRecord(node);
  return record === null ? null : record.parentNode ?? null;
};

export const parentElementOf = (node: unknown): Element | null => {
  const parent = parentNodeOf(node);
  return isElementLike(parent) ? parent : null;
};

export const childNodesOf = (node: unknown): unknown[] => {
  const record = asRecord(node);
  const list = record?.childNodes;
  if (list && typeof (list as ArrayLike<unknown>).length === "number") {
    return Array.from(list as ArrayLike<unknown>);
  }
  return [];
};

export const ownerDocumentOf = (node: unknown): unknown => {
  let current: unknown = node;
  for (let guard = 0; guard < 200; guard += 1) {
    if (current === null || current === undefined) {
      return null;
    }
    const record = asRecord(current);
    if (record === null) {
      return null;
    }
    if (nodeTypeOf(current) === 9) {
      return current;
    }
    if (record.ownerDocument) {
      return record.ownerDocument;
    }
    current = record.parentNode ?? null;
  }
  return null;
};

export const attributeOf = (element: Element | null | undefined, name: string): string | null => {
  if (!isElementLike(element)) {
    return null;
  }
  try {
    const value = (element as Element).getAttribute(name);
    return typeof value === "string" ? value : value === null || value === undefined ? null : String(value);
  } catch {
    return null;
  }
};

export const classNameOf = (element: Element | null | undefined): string => {
  if (!isElementLike(element)) {
    return "";
  }
  const direct = attributeOf(element, "class");
  if (typeof direct === "string") {
    return direct;
  }
  const className = asRecord(element)?.className;
  return typeof className === "string" ? className : "";
};

export const hasClass = (element: Element | null | undefined, name: string): boolean => {
  if (!isElementLike(element)) {
    return false;
  }
  const classList = asRecord(asRecord(element)?.classList);
  if (classList !== null && typeof classList.contains === "function") {
    try {
      return (classList.contains as (token: string) => boolean)(name) === true;
    } catch {
      // 落到 className 判定
    }
  }
  return classNameOf(element).split(/\s+/).includes(name);
};

export const tagNameOf = (element: Element | null | undefined): string => {
  if (!isElementLike(element)) {
    return "";
  }
  const tagName = asRecord(element)?.tagName;
  return typeof tagName === "string" ? tagName.toUpperCase() : "";
};

export const hasDataTypeToken = (element: Element | null | undefined, token: string): boolean => {
  const dataType = attributeOf(element, "data-type");
  return typeof dataType === "string" && dataType.split(/\s+/).includes(token);
};

export const textDataOf = (node: unknown): string => {
  const record = asRecord(node);
  if (record === null) {
    return "";
  }
  if (typeof record.data === "string") {
    return record.data;
  }
  return typeof record.textContent === "string" ? record.textContent : "";
};

export const textContentOf = (node: unknown): string => {
  const record = asRecord(node);
  if (record === null) {
    return "";
  }
  if (typeof record.textContent === "string") {
    return record.textContent;
  }
  return childNodesOf(node)
    .map((child) => (isTextLike(child) ? textDataOf(child) : textContentOf(child)))
    .join("");
};

export const closestElement = (
  node: unknown,
  predicate: (element: Element) => boolean,
  stopAt?: Element | null,
): Element | null => {
  let current: unknown = isElementLike(node) ? node : parentElementOf(node);
  for (let guard = 0; guard < 500; guard += 1) {
    if (!isElementLike(current)) {
      return null;
    }
    if (predicate(current)) {
      return current;
    }
    if (stopAt !== undefined && stopAt !== null && current === stopAt) {
      return null;
    }
    current = parentElementOf(current);
  }
  return null;
};

export const containsNode = (ancestor: unknown, node: unknown): boolean => {
  let current: unknown = node;
  for (let guard = 0; guard < 500; guard += 1) {
    if (current === ancestor) {
      return true;
    }
    if (current === null || current === undefined) {
      return false;
    }
    current = parentNodeOf(current);
  }
  return false;
};

export const isConnectedElement = (element: Element | null | undefined): boolean => {
  if (!isElementLike(element)) {
    return false;
  }
  const record = asRecord(element);
  if (record?.isConnected === true) {
    return true;
  }
  let current: unknown = element;
  for (let guard = 0; guard < 500; guard += 1) {
    const node = asRecord(current);
    if (node === null) {
      return false;
    }
    if (node.nodeType === 9 || node.isDocument === true) {
      return true;
    }
    current = node.parentNode ?? null;
  }
  return false;
};

/** 深度优先收集后代元素（不包含 root 自身）。 */
export const collectElements = (
  root: unknown,
  predicate: (element: Element) => boolean,
): Element[] => {
  const results: Element[] = [];
  const stack: unknown[] = childNodesOf(root).slice();
  while (stack.length > 0) {
    const node = stack.pop();
    if (!isElementLike(node)) {
      continue;
    }
    if (predicate(node)) {
      results.push(node);
    }
    stack.push(...childNodesOf(node));
  }
  return results;
};

export const queryAllElements = (root: unknown): Element[] =>
  collectElements(root, () => true);

// ---------------------------------------------------------------------------
// 公式元素识别
// ---------------------------------------------------------------------------

export const isInlineMathElement = (element: Element | null | undefined): boolean =>
  hasDataTypeToken(element, "inline-math");

export const isMathBlockElement = (element: Element | null | undefined): boolean =>
  hasDataTypeToken(element, "NodeMathBlock");

export const isMathRenderElement = (element: Element | null | undefined): boolean =>
  isInlineMathElement(element) || isMathBlockElement(element);

/** `data-content` 为空/缺失 → 公式还没有内容。 */
export const isEmptyFormulaElement = (
  element: Element | null | undefined,
  kind: "inline" | "block",
): boolean => {
  if (element === null || element === undefined) {
    return false;
  }
  if (kind === "inline" && !isInlineMathElement(element)) {
    return false;
  }
  if (kind === "block" && !isMathBlockElement(element)) {
    return false;
  }
  const content = attributeOf(element, "data-content");
  return content === null || content.trim() === "";
};

// ---------------------------------------------------------------------------
// protyle 能力探测
// ---------------------------------------------------------------------------

export type HostCapabilities = Readonly<{
  toolbar: UnknownRecord | null;
  undo: UnknownRecord | null;
  /** `toolbar.setInlineMark` 是函数且 `toolbar.range` 可写。 */
  canCreateInlineMath: boolean;
  rangeWritable: boolean;
  /** `undo.undo` 是函数。 */
  canUndo: boolean;
  /** `protyle.wysiwyg.element`（`.protyle-wysiwyg`）。 */
  wysiwygElement: Element | null;
}>;

export const toolbarOf = (protyle: unknown): UnknownRecord | null =>
  asRecord(asRecord(protyle)?.toolbar);

export const undoOf = (protyle: unknown): UnknownRecord | null => asRecord(asRecord(protyle)?.undo);

export const resolveProtyleRoot = (protyle: unknown): Element | null => {
  const wysiwyg = asRecord(asRecord(protyle)?.wysiwyg);
  const element = wysiwyg?.element;
  return isElementLike(element) ? element : null;
};

/**
 * `toolbar.range` 可写探测：用哨兵做一次“写入→回读→恢复”。
 * 只读属性（严格模式下抛错）或忽略写入的 setter 都返回 false。
 */
export const canWriteToolbarRange = (toolbar: UnknownRecord | null): boolean => {
  if (toolbar === null) {
    return false;
  }
  try {
    const sentinel = { typstEditorInputRangeProbe: true };
    const previous = toolbar.range;
    toolbar.range = sentinel;
    const accepted = toolbar.range === sentinel;
    try {
      toolbar.range = previous;
    } catch {
      // 恢复失败不影响探测结论；真实宿主是普通数据属性。
    }
    return accepted;
  } catch {
    return false;
  }
};

export const probeProtyle = (protyle: unknown): HostCapabilities => {
  const toolbar = toolbarOf(protyle);
  const undo = undoOf(protyle);
  const rangeWritable = canWriteToolbarRange(toolbar);
  const canCreateInlineMath =
    toolbar !== null && typeof toolbar.setInlineMark === "function" && rangeWritable;
  const canUndo = undo !== null && typeof undo.undo === "function";
  return {
    toolbar,
    undo,
    canCreateInlineMath,
    rangeWritable,
    canUndo,
    wysiwygElement: resolveProtyleRoot(protyle),
  };
};

export const hostUndoFunction = (protyle: unknown): ((target: unknown) => unknown) | null => {
  const undo = undoOf(protyle);
  if (undo === null || typeof undo.undo !== "function") {
    return null;
  }
  return undo.undo as (target: unknown) => unknown;
};

/** 调宿主 undo：异步执行并吞掉异常（宿主事务失败不能影响插件其余输入处理）。 */
export const runHostUndo = (protyle: unknown): boolean => {
  const undo = undoOf(protyle);
  const fn = hostUndoFunction(protyle);
  if (fn === null) {
    return false;
  }
  try {
    const result = fn.call(undo, protyle);
    const thenable = asRecord(result);
    if (thenable !== null && typeof thenable.then === "function") {
      try {
        (thenable.then as (onOk?: unknown, onError?: unknown) => unknown).call(
          result,
          undefined,
          () => undefined,
        );
      } catch {
        // 忽略 then 链异常
      }
    }
    return true;
  } catch {
    return false;
  }
};

// ---------------------------------------------------------------------------
// Range / Selection / 事件
// ---------------------------------------------------------------------------

export const createDocumentRange = (doc: unknown): Range | null => {
  const record = asRecord(doc);
  if (record === null || typeof record.createRange !== "function") {
    return null;
  }
  try {
    return (record.createRange as () => Range).call(doc);
  } catch {
    return null;
  }
};

export const createDocumentTextNode = (doc: unknown, text: string): unknown => {
  const record = asRecord(doc);
  if (record === null || typeof record.createTextNode !== "function") {
    return null;
  }
  try {
    return (record.createTextNode as (value: string) => unknown).call(doc, text);
  } catch {
    return null;
  }
};

export const queryDocumentSelection = (doc: unknown): Selection | null => {
  const record = asRecord(doc);
  if (record === null) {
    return null;
  }
  try {
    if (typeof record.getSelection === "function") {
      const selection = (record.getSelection as () => Selection | null).call(doc);
      if (selection !== null && selection !== undefined) {
        return selection;
      }
    }
    const view = asRecord(record.defaultView);
    if (view !== null && typeof view.getSelection === "function") {
      return (view.getSelection as () => Selection | null).call(view) ?? null;
    }
  } catch {
    return null;
  }
  return null;
};

export const singleRangeOf = (selection: Selection | null): Range | null => {
  const record = asRecord(selection);
  if (record === null || record.rangeCount !== 1) {
    return null;
  }
  try {
    return (record.getRangeAt as (index: number) => Range).call(selection, 0);
  } catch {
    return null;
  }
};

export const writeToolbarRange = (toolbar: UnknownRecord | null, range: Range): boolean => {
  if (toolbar === null) {
    return false;
  }
  try {
    toolbar.range = range;
    return toolbar.range === range;
  } catch {
    return false;
  }
};

export const syncSelectionToRange = (doc: unknown, range: Range): boolean => {
  const selection = queryDocumentSelection(doc);
  const record = asRecord(selection);
  if (record === null) {
    return false;
  }
  try {
    if (typeof record.removeAllRanges === "function") {
      (record.removeAllRanges as () => void).call(selection);
    }
    if (typeof record.addRange === "function") {
      (record.addRange as (value: Range) => void).call(selection, range);
      return true;
    }
  } catch {
    return false;
  }
  return false;
};

export const collapseRangeAt = (range: Range, node: unknown, offset: number): boolean => {
  try {
    const record = asRecord(range) as (UnknownRecord & { collapse?: unknown }) | null;
    if (record === null) {
      return false;
    }
    (record.setStart as (target: unknown, value: number) => void).call(range, node, offset);
    if (typeof record.setEnd === "function") {
      (record.setEnd as (target: unknown, value: number) => void).call(range, node, offset);
    }
    if (typeof record.collapse === "function") {
      (record.collapse as (toStart?: boolean) => void).call(range, true);
    }
    return true;
  } catch {
    return false;
  }
};

export const setRangeBoundary = (
  range: Range,
  startNode: unknown,
  startOffset: number,
  endNode: unknown,
  endOffset: number,
): boolean => {
  try {
    const record = asRecord(range) as (UnknownRecord & { setStart?: unknown; setEnd?: unknown }) | null;
    if (record === null || typeof record.setStart !== "function" || typeof record.setEnd !== "function") {
      return false;
    }
    (record.setStart as (target: unknown, value: number) => void).call(range, startNode, startOffset);
    (record.setEnd as (target: unknown, value: number) => void).call(range, endNode, endOffset);
    return true;
  } catch {
    return false;
  }
};

export const deleteRangeContents = (range: Range): boolean => {
  try {
    const record = asRecord(range) as (UnknownRecord & { deleteContents?: unknown }) | null;
    if (record === null || typeof record.deleteContents !== "function") {
      return false;
    }
    (record.deleteContents as () => void).call(range);
    return true;
  } catch {
    return false;
  }
};

type EventView = Readonly<{
  KeyboardEvent?: new (type: string, init?: UnknownRecord) => unknown;
  InputEvent?: new (type: string, init?: UnknownRecord) => unknown;
  Event?: new (type: string, init?: UnknownRecord) => unknown;
}>;

const eventViewOf = (node: unknown): EventView | null => {
  const doc = ownerDocumentOf(node);
  const view = asRecord(asRecord(doc)?.defaultView);
  if (view !== null) {
    return view as EventView;
  }
  const globalRecord = asRecord(globalThis);
  return globalRecord === null ? null : (globalRecord as unknown as EventView);
};

const createEventFor = (
  node: unknown,
  kind: "keyboard" | "input" | "plain",
  type: string,
  init: UnknownRecord,
): unknown => {
  const view = eventViewOf(node);
  const candidates: Array<unknown> =
    kind === "keyboard"
      ? [view?.KeyboardEvent, view?.Event]
      : kind === "input"
        ? [view?.InputEvent, view?.Event]
        : [view?.Event];
  for (const candidate of candidates) {
    if (typeof candidate !== "function") {
      continue;
    }
    try {
      return new (candidate as new (eventType: string, eventInit?: UnknownRecord) => unknown)(type, init);
    } catch {
      // 继续尝试下一个构造器
    }
  }
  return null;
};

const dispatchTo = (target: unknown, event: unknown): boolean => {
  const record = asRecord(target);
  if (record === null || typeof record.dispatchEvent !== "function") {
    return false;
  }
  try {
    (record.dispatchEvent as (value: unknown) => boolean).call(target, event);
    return true;
  } catch {
    return false;
  }
};

/**
 * 向数学编辑面板的 textarea 派发合成 `Escape`（宿主 keydown 处理会调用 closeRender，
 * 只收面板；不会提交空值文本）。
 */
export const dispatchPanelEscape = (target: unknown): boolean => {
  const event = createEventFor(target, "keyboard", "keydown", {
    key: "Escape",
    code: "Escape",
    bubbles: true,
    cancelable: true,
  });
  if (event === null) {
    return false;
  }
  return dispatchTo(target, event);
};

/**
 * 向 `.protyle-wysiwyg` 派发合成 `input`，让宿主自己持久化并记一次事务。
 * 事件带标记，插件的 input 监听会跳过它，避免 DOM 回退再次触发建式。
 */
export const dispatchSyntheticInput = (root: unknown): boolean => {
  const event = createEventFor(root, "input", "input", { bubbles: true, cancelable: true });
  if (event === null) {
    return false;
  }
  const record = asRecord(event);
  if (record !== null) {
    try {
      record[syntheticInputMarker] = true;
      record.isComposing = false;
      record.inputType = "insertText";
    } catch {
      // 事件对象不可写时忽略标记，最坏情况只是多一次无害的判定。
    }
  }
  return dispatchTo(root, event);
};

// ---------------------------------------------------------------------------
// 编辑态 / 上下文排除
// ---------------------------------------------------------------------------

export const isWysiwygRoot = (element: Element | null | undefined): boolean =>
  hasClass(element, "protyle-wysiwyg");

export const isEditableWysiwygRoot = (root: Element | null | undefined): boolean => {
  if (!isElementLike(root)) {
    return false;
  }
  if (attributeOf(root, "data-readonly") === "true") {
    return false;
  }
  if (attributeOf(root, "contenteditable") === "false") {
    return false;
  }
  const readonlyAncestor = closestElement(root, (element) => attributeOf(element, "data-readonly") === "true");
  return readonlyAncestor === null;
};

export const isProtyleEditable = (protyle: unknown): boolean => {
  const record = asRecord(protyle);
  if (record === null) {
    return true;
  }
  return record.disabled !== true;
};

export const isInsideProtyleUtil = (node: unknown): boolean =>
  closestElement(node, (element) => hasClass(element, "protyle-util")) !== null;

/** 代码块 / 行内代码 / kbd / 既有 inline-math / 不可编辑容器内不建式。 */
export const isExcludedCaretContext = (node: unknown, root: Element | null): boolean => {
  let current: unknown = isElementLike(node) ? node : parentElementOf(node);
  for (let guard = 0; guard < 500; guard += 1) {
    if (!isElementLike(current) || current === root) {
      return false;
    }
    if (
      hasDataTypeToken(current, "NodeCodeBlock") ||
      hasDataTypeToken(current, "code") ||
      hasDataTypeToken(current, "kbd") ||
      hasDataTypeToken(current, "inline-math")
    ) {
      return true;
    }
    const tagName = tagNameOf(current);
    if (tagName === "CODE" || tagName === "KBD" || tagName === "PRE") {
      return true;
    }
    if (attributeOf(current, "contenteditable") === "false") {
      return true;
    }
    current = parentElementOf(current);
  }
  return false;
};

/** 最近的块元素（带 `data-node-id` 的祖先）；找不到则退到文本节点的父元素。 */
export const findBlockElement = (node: unknown, root: Element | null): Element | null => {
  const block = closestElement(node, (element) => {
    const nodeId = attributeOf(element, "data-node-id");
    return typeof nodeId === "string" && nodeId.length > 0;
  });
  if (block !== null && (root === null || containsNode(root, block))) {
    return block;
  }
  return parentElementOf(node);
};

// ---------------------------------------------------------------------------
// 面板解析与公式元素查找
// ---------------------------------------------------------------------------

export const resolvePanelFromToolbar = (toolbar: unknown): Element | null => {
  const panel = asRecord(toolbar)?.subElement;
  return isElementLike(panel) ? panel : null;
};

export const findPanelTextarea = (panel: Element | null | undefined): HTMLTextAreaElement | null => {
  if (!isElementLike(panel)) {
    return null;
  }
  const candidates = collectElements(panel, (element) => tagNameOf(element) === "TEXTAREA");
  if (candidates.length === 0) {
    const direct = asRecord(panel)?.querySelector;
    if (typeof direct === "function") {
      try {
        const found = (direct as (selector: string) => unknown).call(panel, "textarea");
        if (isTextareaLike(found)) {
          return found;
        }
      } catch {
        return null;
      }
    }
    return null;
  }
  const textarea = candidates[0];
  if (!isTextareaLike(textarea)) {
    return null;
  }
  const record = asRecord(textarea);
  if (record?.readOnly === true || record?.disabled === true) {
    return null;
  }
  return textarea;
};

/** 面板被 `fn__none` 隐藏时不算当前面板；只在选择“活动面板”的兜底路径使用。 */
export const findActivePanel = (doc: unknown): Element | null => {
  const record = asRecord(doc);
  if (record === null) {
    return null;
  }
  const roots = [record.body, record.documentElement].filter((value) => value !== null && value !== undefined);
  for (const root of roots) {
    const panels = collectElements(root, (element) => hasClass(element, "protyle-util"));
    for (const panel of panels) {
      if (!hasClass(panel, "fn__none")) {
        return panel;
      }
    }
  }
  return null;
};

export const collectEmptyInlineMathElements = (root: Element | null | undefined): Element[] => {
  if (!isElementLike(root)) {
    return [];
  }
  return collectElements(
    root,
    (element) => isInlineMathElement(element) && isEmptyFormulaElement(element, "inline"),
  );
};

export const findNewEmptyInlineMathElement = (
  root: Element | null | undefined,
  before: readonly Element[],
): Element | null => {
  for (const element of collectEmptyInlineMathElements(root)) {
    if (!before.includes(element)) {
      return element;
    }
  }
  return null;
};

/**
 * 宿主把段落转成 `NodeMathBlock` 后找到那个空块：
 * 1. 原块元素本身就地变成数学块；
 * 2. 同 `data-node-id` 的新元素；
 * 3. 原块已断开且根内只有一个空数学块（宿主替换 DOM 的兜底）。
 */
export const findEmptyMathBlock = (
  root: Element | null | undefined,
  blockElement: Element | null | undefined,
): Element | null => {
  if (!isElementLike(root)) {
    return null;
  }
  if (
    isMathBlockElement(blockElement) &&
    isConnectedElement(blockElement) &&
    isEmptyFormulaElement(blockElement, "block")
  ) {
    return blockElement as Element;
  }
  const nodeId = attributeOf(blockElement, "data-node-id");
  const candidates = collectElements(
    root,
    (element) => isMathBlockElement(element) && isEmptyFormulaElement(element, "block"),
  );
  if (typeof nodeId === "string" && nodeId.length > 0) {
    for (const candidate of candidates) {
      if (attributeOf(candidate, "data-node-id") === nodeId) {
        return candidate;
      }
    }
  }
  if (!isConnectedElement(blockElement) && candidates.length === 1) {
    return candidates[0];
  }
  return null;
};

// ---------------------------------------------------------------------------
// 五类动作：删除符号 / 建行内公式 / 回退
// ---------------------------------------------------------------------------

/** 用 Range 删除刚输入的两个符号；返回删除后的折叠光标位置（同一文本节点）。 */
export const deleteTrailingSymbols = (
  doc: unknown,
  node: unknown,
  offset: number,
  symbols: string,
): Range | null => {
  if (!isTextLike(node) || offset < symbols.length) {
    return null;
  }
  const range = createDocumentRange(doc);
  if (range === null) {
    return null;
  }
  const at = offset - symbols.length;
  if (!setRangeBoundary(range, node, at, node, offset)) {
    return null;
  }
  if (!deleteRangeContents(range)) {
    return null;
  }
  const caret = createDocumentRange(doc);
  if (caret === null) {
    return null;
  }
  if (!collapseRangeAt(caret, node, at)) {
    return null;
  }
  return caret;
};

/** 删除失败/宿主调用失败时把符号插回文本节点（尽力而为，不抛错）。 */
export const restoreSymbolsAtCaret = (node: unknown, at: number, symbols: string): boolean => {
  const record = asRecord(node);
  if (record === null || !isTextLike(node)) {
    return false;
  }
  try {
    if (typeof record.insertData === "function") {
      (record.insertData as (offset: number, data: string) => void).call(node, at, symbols);
      return true;
    }
  } catch {
    // 落到 data 拼接
  }
  try {
    const data = textDataOf(node);
    const position = Math.max(0, Math.min(at, data.length));
    record.data = `${data.slice(0, position)}${symbols}${data.slice(position)}`;
    return true;
  } catch {
    return false;
  }
};

/**
 * 借用宿主自己的 inline-mark 事务建行内公式：
 * 写入 `toolbar.range` → 同步 selection → `toolbar.setInlineMark(...)`。
 * 任一步失败返回 false（调用方负责恢复符号，不改宿主数据）。
 */
export const openInlineMathMark = (input: Readonly<{
  doc: unknown;
  protyle: unknown;
  toolbar: UnknownRecord | null;
  range: Range;
}>): boolean => {
  if (input.toolbar === null) {
    return false;
  }
  if (!writeToolbarRange(input.toolbar, input.range)) {
    return false;
  }
  syncSelectionToRange(input.doc, input.range);
  try {
    (input.toolbar.setInlineMark as (
      protyle: unknown,
      type: string,
      action: string,
      options: UnknownRecord,
    ) => unknown).call(input.toolbar, input.protyle, "inline-math", "range", {
      type: "inline-math",
    });
    return true;
  } catch {
    return false;
  }
};

export type InlineSymbolRollbackInput = Readonly<{
  doc: unknown;
  element: Element;
  symbols: ShortcutSymbolsLike;
  root: Element | null;
}>;

type ShortcutSymbolsLike = "$$" | "￥￥";

/**
 * 宿主 undo 不可用时的唯一安全回退：移除空的行内公式元素，在父节点原位插入
 * 符号文本节点，光标置于符号之后，再向 `.protyle-wysiwyg` 派发合成 input
 * 让宿主自己持久化。块公式不提供该路径。
 */
export const restoreInlineSymbols = (input: InlineSymbolRollbackInput): boolean => {
  const parent = parentNodeOf(input.element);
  if (parent === null || parent === undefined) {
    return false;
  }
  const doc = input.doc ?? ownerDocumentOf(input.element);
  const text = createDocumentTextNode(doc, input.symbols);
  if (text === null) {
    return false;
  }
  const parentRecord = asRecord(parent);
  if (parentRecord === null || typeof parentRecord.insertBefore !== "function") {
    return false;
  }
  try {
    (parentRecord.insertBefore as (node: unknown, reference: unknown) => unknown).call(
      parent,
      text,
      input.element,
    );
  } catch {
    return false;
  }
  try {
    if (typeof parentRecord.removeChild === "function") {
      (parentRecord.removeChild as (child: unknown) => unknown).call(parent, input.element);
    }
  } catch {
    // 元素已不在父节点上也继续：文本已插入即可
  }
  const caret = createDocumentRange(doc);
  if (caret !== null && collapseRangeAt(caret, text, input.symbols.length)) {
    syncSelectionToRange(doc, caret);
  }
  const root = input.root ?? closestElement(parent, isWysiwygRoot);
  if (root !== null) {
    dispatchSyntheticInput(root);
  }
  return true;
};
