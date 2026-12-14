/**
 * 从真实 DOM 读取一次捕获请求（§9.2）：公式身份 + 当时冻结的上下文摘要。
 *
 * 只做有界读取：向前最多 60 个兄弟找标题路径、标题路径最多 6 级、文本摘要各自截断；
 * 不调用内核、不扫描整篇文档。任何不确定（找不到块 ID、行内槽位）都返回 null，
 * 交给调用方跳过这次捕获，绝不写一条身份错误的检查点。
 */

import { decodeFormulaAttribute } from "./source.ts";
import { inlineSiblingSnapshot, type FormulaContext } from "./types.ts";
import { formulaExcerpt, type HistoryCaptureRequest } from "./capture.ts";

type AttributeReader = { getAttribute(name: string): string | null };
type ElementLike = AttributeReader & {
  tagName: string;
  textContent?: string | null;
  children?: ArrayLike<ElementLike>;
  previousSibling?: { nodeType: number; textContent: string | null } | null;
  nextSibling?: { nodeType: number; textContent: string | null } | null;
  previousElementSibling?: ElementLike | null;
  nextElementSibling?: ElementLike | null;
  parentElement?: ElementLike | null;
  hasAttribute?(name: string): boolean;
  closest?(selector: string): ElementLike | null;
  querySelectorAll?(selector: string): ArrayLike<ElementLike>;
  matches?(selector: string): boolean;
};
type DocumentLike = { title?: string; querySelector?(selector: string): ElementLike | null };

const zeroWidth = /[\u200b-\u200d\ufeff]/g;

const textOf = (element: ElementLike | null | undefined): string =>
  String(element?.textContent ?? "").replace(zeroWidth, "").replace(/\s+/g, " ").trim();

const hasType = (element: ElementLike, type: string): boolean =>
  (element.getAttribute("data-type") ?? "").split(/\s+/).includes(type);

const clampText = (value: string, limit: number): string =>
  value.length <= limit ? value : `${value.slice(0, Math.max(0, limit - 1))}…`;

const isMathElement = (element: ElementLike): boolean =>
  hasType(element, "inline-math") || element.getAttribute("data-type") === "NodeMathBlock";

const hasNodeId = (element: ElementLike): boolean => (element.getAttribute("data-node-id") ?? "").length > 0;

const blockOf = (element: ElementLike): ElementLike | null => {
  let cursor: ElementLike | null = element;
  for (let depth = 0; cursor !== null && depth < 64; depth += 1) {
    if (hasNodeId(cursor)) return cursor;
    cursor = cursor.parentElement ?? null;
  }
  return null;
};

const documentIdOf = (element: ElementLike): string => {
  let cursor: ElementLike | null = element;
  for (let depth = 0; cursor !== null && depth < 64; depth += 1) {
    const id = cursor.getAttribute("data-doc-id") ?? cursor.getAttribute("data-node-id");
    const className = cursor.getAttribute("class") ?? "";
    if (id && (className.split(/\s+/).includes("protyle") || cursor.getAttribute("data-doc-id") !== null)) {
      return id;
    }
    cursor = cursor.parentElement ?? null;
  }
  return "";
};

/** 只数本块直接拥有的公式，避免混入子块的槽位。 */
const inlinePosition = (element: ElementLike, block: ElementLike) => {
  const candidates = block.querySelectorAll?.('span[data-type~="inline-math"]');
  if (!candidates) return null;
  const direct = Array.from(candidates).filter((candidate) => blockOf(candidate) === block);
  const slot = direct.indexOf(element);
  if (slot < 0) return null;
  const inlineSiblings = inlineSiblingSnapshot(direct.map(node => decodeFormulaAttribute(node.getAttribute("data-content") ?? "")), slot);
  return { slot, inlineSiblings };
};

const headingPathOf = (block: ElementLike): string => {
  const headings: string[] = [];
  let cursor: ElementLike | null = block.previousElementSibling ?? null;
  for (let steps = 0; cursor !== null && steps < 60 && headings.length < 6; steps += 1) {
    if (hasType(cursor, "NodeHeading")) {
      const text = clampText(textOf(cursor), 64);
      if (text.length > 0) headings.push(text);
    }
    cursor = cursor.previousElementSibling ?? null;
  }
  return clampText(headings.reverse().join(" / "), 256);
};

const siblingText = (element: ElementLike, direction: "previousElementSibling" | "nextElementSibling"): string => {
  const before = direction === "previousElementSibling";
  const side = before ? "before" : "after";
  // 行内公式经常紧邻文本节点，previousElementSibling 会跳过它。
  const adjacent = before ? element.previousSibling : element.nextSibling;
  if (adjacent?.nodeType === 3) {
    const text = formulaExcerpt(adjacent.textContent ?? "", side, 120);
    if (text) return text;
  }
  const sibling = element[direction] ?? null;
  if (sibling === null) return "";
  // 相邻公式/图片本身没有有意义的正文，不要用它们的源码冒充上下文。
  if (isMathElement(sibling)) return "";
  return formulaExcerpt(sibling.textContent ?? "", side, 120);
};

const blockTextOf = (block: ElementLike): string => {
  if (block.querySelectorAll === undefined) return clampText(textOf(block), 160);
  const editable = Array.from(block.querySelectorAll("[contenteditable], [spellcheck]"))
    .find((candidate) => !isMathElement(candidate));
  return clampText(textOf(editable ?? block), 160);
};

const titleOf = (element: ElementLike, docId: string): string => {
  let cursor: ElementLike | null = element;
  for (let depth = 0; cursor !== null && depth < 64; depth++, cursor = cursor.parentElement ?? null) {
    if (!(cursor.getAttribute("class") ?? "").split(/\s+/).includes("protyle")) continue;
    const owner = cursor.getAttribute("data-doc-id") ?? cursor.getAttribute("data-node-id");
    if (owner && owner !== docId) break;
    const title = cursor.querySelectorAll?.(".protyle-title__input, .protyle-title, .protyle-title__title")[0];
    return clampText(textOf(title) || docId, 64);
  }
  return clampText(docId, 64);
};

export type CaptureReadOptions = Readonly<{
  docId?: string | null;
  mode?: string | null;
  /** 由调用方已知的槽位（例如从渲染索引读取）；缺省时按 DOM 顺序计算。 */
  slot?: number | null;
}>;

/** 读取失败（缺 ID/槽位/空源）返回 null；不抛异常。 */
export function readFormulaCapture(
  element: ElementLike,
  _documentRef: DocumentLike,
  options: CaptureReadOptions = {},
): HistoryCaptureRequest | null {
  const source = decodeFormulaAttribute(element.getAttribute("data-content") ?? "");
  if (source.trim().length === 0) return null;
  const display = element.tagName.toUpperCase() === "DIV" ? "block" : "inline";
  const block = display === "block" ? element : blockOf(element);
  if (block === null) return null;
  const blockId = block.getAttribute("data-node-id") ?? "";
  if (blockId.length === 0) return null;
  const docId = options.docId ?? documentIdOf(element);
  if (typeof docId !== "string" || docId.length === 0) return null;
  const position = display === "inline" ? inlinePosition(element, block) : null;
  const slot = position?.slot ?? null;
  if (display === "inline" && (slot === null || (options.slot != null && options.slot !== slot))) return null;
  const mode = options.mode ??
    (element.getAttribute("data-render-typst") !== null || /^\s*\\t(?:raw)?\{/.test(source) ? "typst" : "katex");
  const context: FormulaContext = {
    title: titleOf(element, docId),
    ...(position?.inlineSiblings === undefined ? {} : { inlineSiblings: position.inlineSiblings }),
    headingPath: headingPathOf(block),
    before: siblingText(element, "previousElementSibling"),
    after: siblingText(element, "nextElementSibling"),
    blockText: blockTextOf(block),
  };
  return {
    docId,
    blockId,
    display,
    slot,
    source,
    mode,
    context,
  };
}

export { clampText as clampCaptureText };
