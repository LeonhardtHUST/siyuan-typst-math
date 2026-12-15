import { clearRowNumbers, placeRowNumbers } from "./row-layout.ts";
export { equationLinksCss } from "./links.ts";
import { clearEquationLinks, refreshEquationLinks, hasInlineEquationReferences, inlineEquationSelector } from "./links.ts";
import { equationRowSelector, type EquationTarget, formatEquationNumber, equationRefAttribute, equationLabelAttribute, equationOutlineSelector, readLoadedEquationOutline, type EquationOutline } from "./outline.ts";

export const displayAttribute = "data-typst-equation-number";
const marked = `[${displayAttribute}]`;
const relevant = `${equationOutlineSelector}, ${marked}, ${inlineEquationSelector}`;

export function needsEquationDisplay(root: HTMLElement, admit: (node: HTMLElement) => boolean): boolean {
  for (const node of root.querySelectorAll<HTMLElement>(`[${equationLabelAttribute}], [${equationRefAttribute}], ${equationRowSelector}`)) {
    if (node.closest(".protyle-wysiwyg") === root && admit(node)) return true;
  }
  return hasInlineEquationReferences(root, admit);
}

// Ignore text edits and ordinary preview updates. A replacement holder must
// receive its number even if the surrounding block itself didn't move.
export function affectsEquationDisplay(change: MutationRecord): boolean {
  if (change.type === "attributes") {
    if (change.attributeName !== "data-content") return change.attributeName !== "data-editing";
    const block = change.target as Element;
    return !!(block.matches?.(equationRowSelector) || block.firstElementChild?.hasAttribute?.(displayAttribute));
  }
  if (change.type === "characterData") return !!change.target.parentElement?.closest?.(inlineEquationSelector);
  // Adding/removing our own decorations must not restart a read after LRU eviction.
  const nodes = [...(change.addedNodes ?? []), ...(change.removedNodes ?? [])];
  if (nodes.length && nodes.every(node => (node as Element).hasAttribute?.("data-typst-equation-link"))) return false;
  const target = change.target as Element;
  if (target.closest?.(inlineEquationSelector)) return true;
  if (target.hasAttribute?.(displayAttribute) || target.matches?.(equationRowSelector) || target.hasAttribute?.(equationLabelAttribute) || target.hasAttribute?.(equationRefAttribute) ||
      target.classList?.contains("protyle-attr")) return true;
  return nodes.some(node => node.nodeType === 1 &&
    ((node as Element).matches?.(relevant) || !!(node as Element).querySelector?.(relevant)));
}

export function clearEquationDisplay(root: HTMLElement, keepInline = false): void {
  clearEquationLinks(root, keepInline);
  for (const holder of root.querySelectorAll(marked)) {
    clearRowNumbers(holder);
    holder.removeAttribute(displayAttribute);
  }
}

export function refreshEquationDisplay(root: HTMLElement, admit: (node: HTMLElement) => boolean, documentId?: string,
  session?: {referenceTemplate?: string; outline: EquationOutline; current: () => EquationOutline | null; openBlock: (id:string) => boolean}): void {
  const labels = root.querySelectorAll<HTMLElement>(`[data-type="NodeMathBlock"][${equationLabelAttribute}], ${equationRowSelector}`);
  const desired = new Map<Element, EquationTarget[]>();
  if (session || labels.length) {
    const outline = session?.outline ?? readLoadedEquationOutline(root, admit, documentId);
    refreshEquationLinks(root, outline, admit, documentId, session);
    if (outline.ok) {
      const numbers = new Map<string, EquationTarget[]>();
      for (const row of outline.targets) if (row.state === "unique") {
        const group = numbers.get(row.blockId);
        if (group) group.push(row); else numbers.set(row.blockId, [row]);
      }
      for (const block of labels) {
        if (block.closest(".protyle-wysiwyg") !== root || !admit(block)) continue;
        const number = numbers.get(block.getAttribute("data-node-id") ?? "");
        if (number && block.firstElementChild) desired.set(block.firstElementChild, number);
      }
    }
  } else clearEquationLinks(root);
  for (const holder of root.querySelectorAll(marked)) {
    if (!desired.has(holder) && holder.closest(".protyle-wysiwyg") === root) {
      clearRowNumbers(holder);
      holder.removeAttribute(displayAttribute);
    }
  }
  for (const [holder, rows] of desired) {
    const number = rows.map(row => formatEquationNumber(row.number)).reduce((a,b) => a.length >= b.length ? a : b);
    if (holder.getAttribute(displayAttribute) !== number) holder.setAttribute(displayAttribute, number);
    placeRowNumbers(holder, (holder.parentElement?.getAttribute("data-content") ?? "").replace(/&quot;/g, '"'), rows);
  }
}
