export { equationLinksCss } from "./links.ts";
import { clearEquationLinks, refreshEquationLinks, hasInlineEquationReferences, inlineEquationSelector } from "./links.ts";
import { formatEquationNumber, equationRefAttribute, equationLabelAttribute, equationOutlineSelector, readLoadedEquationOutline, type EquationOutline } from "./outline.ts";

export const displayAttribute = "data-typst-equation-number";
const marked = `[${displayAttribute}]`;
const relevant = `${equationOutlineSelector}, ${marked}, ${inlineEquationSelector}`;

export function needsEquationDisplay(root: HTMLElement, admit: (node: HTMLElement) => boolean): boolean {
  for (const node of root.querySelectorAll<HTMLElement>(`[${equationLabelAttribute}], [${equationRefAttribute}]`)) {
    if (node.closest(".protyle-wysiwyg") === root && admit(node)) return true;
  }
  return hasInlineEquationReferences(root, admit);
}

// Ignore text edits and ordinary preview updates. A replacement holder must
// receive its number even if the surrounding block itself didn't move.
export function affectsEquationDisplay(change: MutationRecord): boolean {
  if (change.type === "attributes") return change.attributeName !== "data-content" && change.attributeName !== "data-editing";
  if (change.type === "characterData") return !!change.target.parentElement?.closest?.(inlineEquationSelector);
  // Adding/removing our own decorations must not restart a read after LRU eviction.
  const nodes = [...(change.addedNodes ?? []), ...(change.removedNodes ?? [])];
  if (nodes.length && nodes.every(node => (node as Element).hasAttribute?.("data-typst-equation-link"))) return false;
  const target = change.target as Element;
  if (target.closest?.(inlineEquationSelector)) return true;
  if (target.hasAttribute?.(equationLabelAttribute) || target.hasAttribute?.(equationRefAttribute) ||
      target.classList?.contains("protyle-attr")) return true;
  return nodes.some(node => node.nodeType === 1 &&
    ((node as Element).matches?.(relevant) || !!(node as Element).querySelector?.(relevant)));
}

export function clearEquationDisplay(root: HTMLElement): void {
  clearEquationLinks(root);
  for (const holder of root.querySelectorAll(marked)) holder.removeAttribute(displayAttribute);
}

export function refreshEquationDisplay(root: HTMLElement, admit: (node: HTMLElement) => boolean, documentId?: string,
  session?: {referenceTemplate?: string; outline: EquationOutline; current: () => EquationOutline | null; openBlock: (id:string) => boolean}): void {
  const labels = root.querySelectorAll<HTMLElement>(`[data-type="NodeMathBlock"][${equationLabelAttribute}]`);
  const desired = new Map<Element, string>();
  if (session || labels.length) {
    const outline = session?.outline ?? readLoadedEquationOutline(root, admit, documentId);
    refreshEquationLinks(root, outline, admit, documentId, session);
    if (outline.ok) {
      const numbers = new Map(outline.targets.filter(row => row.state === "unique").map(row => [row.blockId, row.number]));
      for (const block of labels) {
        if (block.closest(".protyle-wysiwyg") !== root || !admit(block)) continue;
        const number = numbers.get(block.getAttribute("data-node-id") ?? "");
        if (number && block.firstElementChild) desired.set(block.firstElementChild, formatEquationNumber(number));
      }
    }
  } else clearEquationLinks(root);
  for (const holder of root.querySelectorAll(marked)) {
    if (!desired.has(holder) && holder.closest(".protyle-wysiwyg") === root) holder.removeAttribute(displayAttribute);
  }
  for (const [holder, number] of desired) {
    if (holder.getAttribute(displayAttribute) !== number) holder.setAttribute(displayAttribute, number);
  }
}
