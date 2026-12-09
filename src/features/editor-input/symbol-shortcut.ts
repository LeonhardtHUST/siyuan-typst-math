/**
 * WP-C R2：`$$` / `￥￥` 连续输入的纯逻辑判定。
 *
 * 本模块只做「文本/事件形态」判定，不碰 DOM，也不调用宿主：
 * - 业务代码在这里集中维护符号集合、零宽字符、整块正文判定；
 * - installer 负责把这里的结论接到 DOM 事件上。
 *
 * 契约（PLAN-20261208 §2.2）：
 * 1. 只认 `$$` 与 `￥￥` 两种成对符号，混写（`$￥`）保持字面量；
 * 2. 光标前文本以成对符号结尾才算触发；
 * 3. 整块去掉这两个符号与零宽字符后仍有其它正文才建行内公式；
 *    整块只有符号时不拦截，交宿主原生行为（`￥￥` 会建空块公式）。
 */

export type ShortcutSymbols = "$$" | "￥￥";

/** 支持的成对符号，按“先匹配后检查”的顺序排列（两种长度相同，顺序只为确定性）。 */
export const shortcutSymbolPairs: readonly ShortcutSymbols[] = ["$$", "￥￥"];

/** 会话有效期（PLAN §2.3：距创建 < 15s）。 */
export const formulaSessionTtlMs = 15_000;

/**
 * 宿主由 `￥￥` 建块公式的观察窗口（PLAN §2.2：微任务或 `setTimeout(0)`，
 * 且不超过 300ms）。超过这个窗口就不再补登记会话。
 */
export const hostBlockSessionGraceMs = 300;

/** SiYuan 正文里常见的零宽字符：ZWSP / ZWNJ / ZWJ / WORD JOINER / BOM。 */
const zeroWidthChars = /[\u200b\u200c\u200d\u2060\ufeff]/g;

export const stripZeroWidth = (text: unknown): string =>
  typeof text === "string" ? text.replace(zeroWidthChars, "") : "";

/** 光标前文本是否以 `$$` / `￥￥` 结尾；混写返回 null。 */
export const matchTrailingShortcut = (textBeforeCaret: unknown): ShortcutSymbols | null => {
  if (typeof textBeforeCaret !== "string" || textBeforeCaret.length < 2) {
    return null;
  }
  for (const symbols of shortcutSymbolPairs) {
    if (textBeforeCaret.endsWith(symbols)) {
      return symbols;
    }
  }
  return null;
};

/**
 * 整块去掉该成对符号与零宽字符后是否还有其它正文（非空白）。
 * `false` 表示整块只有这对符号 → 不拦截，交宿主建块公式。
 */
export const hasOtherContentBeyondShortcut = (
  blockText: unknown,
  symbols: ShortcutSymbols,
): boolean => {
  const stripped = stripZeroWidth(blockText);
  if (stripped.length === 0) {
    return false;
  }
  return stripped.split(symbols).join("").trim().length > 0;
};

/**
 * 只接受“插入文本”类输入：
 * - 宿主原生输入是 `insertText`；粘贴/拖放是 `insertFromPaste` 等，仍以 insert 开头；
 * - IME 组合输入（`insertCompositionText`）一律放行给宿主。
 */
export const isShortcutInputType = (inputType: unknown): boolean =>
  typeof inputType === "string" &&
  inputType.startsWith("insert") &&
  inputType !== "insertCompositionText";

type EventLike = {
  isComposing?: unknown;
  inputType?: unknown;
  keyCode?: unknown;
};

/** IME 组合期（含 Safari 的 keyCode 229 兜底）不拦截。 */
export const isImeComposition = (event: EventLike | null | undefined): boolean => {
  if (event === null || event === undefined) {
    return false;
  }
  return (
    event.isComposing === true ||
    event.inputType === "insertCompositionText" ||
    event.keyCode === 229
  );
};

/** Ctrl / Cmd / Alt 任一按下：视为命令组合，不建式也不做回退。 */
export const hasCommandModifier = (event: EventLike | null | undefined): boolean => {
  if (event === null || event === undefined) {
    return false;
  }
  const record = event as EventLike & Record<string, unknown>;
  return record.ctrlKey === true || record.metaKey === true || record.altKey === true;
};

type RangeLike = {
  startContainer?: unknown;
  startOffset?: number;
  collapsed?: boolean;
};

type NodeLike = {
  nodeType?: unknown;
  previousSibling?: unknown;
  parentNode?: unknown;
  childNodes?: ArrayLike<unknown>;
  contains?: unknown;
  textContent?: unknown;
};

/** 真实 Range 的 `collapsed` 是只读属性；替身可能只实现 start/end，这里做等价兜底。 */
export const isRangeCollapsed = (range: RangeLike | null | undefined): boolean => {
  if (range === null || range === undefined) {
    return false;
  }
  if (range.collapsed === true) {
    return true;
  }
  if (range.collapsed === false) {
    return false;
  }
  return (
    range.startContainer !== undefined &&
    range.startContainer === (range as RangeLike & { endContainer?: unknown }).endContainer &&
    (range.startOffset ?? 0) === ((range as RangeLike & { endOffset?: number }).endOffset ?? -1)
  );
};

const childAt = (node: NodeLike, index: number): unknown =>
  node.childNodes && index >= 0 && index < node.childNodes.length
    ? node.childNodes[index]
    : undefined;

const precedingNodeOf = (container: NodeLike, offset: number): unknown => {
  if (container.nodeType === 1) {
    return childAt(container, offset - 1);
  }
  return container.previousSibling;
};

/**
 * 光标是否紧贴 `element` 之后：
 * - 容器是元素节点：`childNodes[offset - 1] === element`；
 * - 容器是文本节点：光标在该文本节点 offset 0，且它的前一个兄弟是 `element`；
 * - 光标落在公式元素内部的末尾（宿主把焦点放进 span）：也算紧贴。
 */
export const caretImmediatelyAfter = (
  range: RangeLike | null | undefined,
  element: unknown,
): boolean => {
  if (range === null || range === undefined || element === null || element === undefined) {
    return false;
  }
  const container = range.startContainer as NodeLike | undefined;
  if (container === undefined || typeof container !== "object") {
    return false;
  }
  const offset = range.startOffset ?? 0;
  if (container.nodeType === 1) {
    if (container === element) {
      return false;
    }
    if (precedingNodeOf(container, offset) === element) {
      return true;
    }
    if (
      typeof container.contains === "function" &&
      (container.contains as (node: unknown) => boolean)(element) &&
      offset === 0
    ) {
      return true;
    }
    return false;
  }
  if (container.nodeType === 3) {
    if (offset !== 0) {
      return false;
    }
    return precedingNodeOf(container, offset) === element;
  }
  return false;
};
