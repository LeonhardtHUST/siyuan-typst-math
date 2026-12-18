import { decodeFormulaAttribute } from "../features/formula-history/source.ts";

type Display = "inline" | "block";

export function formulaMarkdown(source: string, display: Display): string {
  return display === "block" ? "$$\n" + source + "\n$$" : "$" + source + "$";
}

function copyPlain(event: ClipboardEvent, source: string, display: Display) {
  if (!event.clipboardData || !source.trim()) return;
  event.clipboardData.setData("text/plain", formulaMarkdown(source, display));
  event.preventDefault();
}

export function copyEditorSelection(event: ClipboardEvent, box: {
  value?: string; selectionStart?: number; selectionEnd?: number;
}, display: Display) {
  const source = box.value;
  if (!event.defaultPrevented && source && box.selectionStart === 0 && box.selectionEnd === source.length) {
    copyPlain(event, source, display);
  }
}

const formula = '[data-type="NodeMathBlock"][data-content], [data-type~="inline-math"][data-content]';

// A range around an inline atom can start/end in adjacent cursor placeholders.
function boundary(node: Node, offset: number, start: boolean): Node | null {
  if (node.nodeType === Node.TEXT_NODE) {
    const text = node.textContent ?? "";
    if (!/^[\u200b\ufeff]*$/.test(start ? text.slice(offset) : text.slice(0, offset))) return null;
    return start ? node.nextSibling : node.previousSibling;
  }
  return node.childNodes[start ? offset : offset - 1] ?? null;
}

export function selectedFormula(root: HTMLElement): HTMLElement | null {
  const blocks = root.querySelectorAll<HTMLElement>(".protyle-wysiwyg--select");
  if (blocks.length) return blocks.length === 1 && blocks[0].matches(formula) ? blocks[0] : null;
  const selection = root.ownerDocument.getSelection();
  if (!selection || selection.rangeCount !== 1 || selection.isCollapsed) return null;
  const range = selection.getRangeAt(0);
  const parent = range.commonAncestorContainer;
  if (!root.contains(parent)) return null;
  if (parent instanceof HTMLElement && parent.matches(formula) &&
      range.startContainer === parent && range.endContainer === parent &&
      range.startOffset === 0 && range.endOffset === parent.childNodes.length) return parent;
  const first = boundary(range.startContainer, range.startOffset, true);
  if (!(first instanceof HTMLElement) || !first.matches(formula)) return null;
  return first === boundary(range.endContainer, range.endOffset, false) ? first : null;
}

export function installFormulaCopy(doc: Document) {
  const capture = (event: ClipboardEvent) => {
    if (!event.clipboardData || event.defaultPrevented || !(event.target instanceof HTMLElement) ||
        event.target.closest("textarea,input,select")) return;
    const root = event.target.closest<HTMLElement>(".protyle-wysiwyg");
    if (!root) return;
    const block = selectedFormula(root);
    if (!block) return;
    const source = decodeFormulaAttribute(block.dataset.content ?? "");
    const display = block.dataset.type === "NodeMathBlock" ? "block" : "inline";
    // Run after SiYuan's own copy listener on this root. Keep text/siyuan and
    // text/html so paste within the host retains its original rich content.
    const finish = (current: ClipboardEvent) => {
      if (current === event) copyPlain(event, source, display);
    };
    root.addEventListener("copy", finish, { once: true });
    setTimeout(() => root.removeEventListener("copy", finish), 0);
  };
  doc.addEventListener("copy", capture, true);
  return () => doc.removeEventListener("copy", capture, true);
}
