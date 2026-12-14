import { equationFontUrl } from "./math-font.ts";
import { formatReference, isReferenceTemplate, referenceTemplateAttribute } from "./template.ts";
import { t } from "../../i18n/index.ts";
import {
  isEquationAnchor, equationLabelAttribute, equationRefAttribute, formatEquationNumber, parseEquationReference, readLoadedEquationOutline,
  type EquationOutline,
} from "./outline.ts";

const marker = "data-typst-equation-link";
const selector = `a[${marker}]`;
const owned = new WeakSet<HTMLAnchorElement>();
export const inlineEquationSelector = 'span[data-type~="block-ref"][data-subtype="s"][data-id]';
const referenceText = "data-typst-reference-text";
const inlineNumber = "data-typst-inline-equation-number";
const nativeId = /^\d{14}-[a-z0-9]{7}$/;

// Keep generated text out of the editable DOM, including textContent, clipboard
// text and the source that SiYuan saves. Native links retain keyboard activation.
export const equationLinksCss = `
@font-face { font-family: "Typst Equation Numbers"; src: url("${equationFontUrl}") format("woff2"); font-display: swap; }
:root { --typst-number-font: "Typst Equation Numbers", "New Computer Modern Math", "KaTeX_Main", math, serif; }
[data-typst-tool-popup="numbering"] select.b3-select { font-family: "Typst Equation Numbers", var(--b3-font-family, sans-serif); }
[data-typst-index-number],
.protyle-wysiwyg [data-typst-equation-number]::before,
.protyle-wysiwyg [data-typst-equation-number]::after,
.protyle-wysiwyg a[data-typst-equation-link]::after,
.protyle-wysiwyg ${inlineEquationSelector}[${inlineNumber}]::after {
  font-family: "Typst Equation Numbers", var(--b3-font-family-editor, serif);
  font-weight: 400;
  font-style: normal;
}
.protyle-wysiwyg ${inlineEquationSelector}[${inlineNumber}][${referenceText}] {
  font-size: 0;
}
.protyle-wysiwyg ${inlineEquationSelector}[${inlineNumber}][${referenceText}]::after {
  content: attr(${referenceText});
  font-size: var(--b3-font-size-editor, 16px);
  white-space: pre-wrap;
  overflow-wrap: anywhere;
  user-select: none;
}
.protyle-wysiwyg .protyle-attr:has(> a[data-typst-equation-link]) {
  display: inline-flex !important;
  visibility: visible !important;
  opacity: 1 !important;
}
.protyle-wysiwyg a[data-typst-equation-link] {
  display: inline-flex;
  pointer-events: auto;
  cursor: pointer;
  user-select: none;
  white-space: nowrap;
  font-size: var(--b3-font-size, 14px);
  line-height: 1.5;
  color: var(--b3-theme-primary, #3575f0);
  text-decoration: underline;
  text-underline-offset: .16em;
  margin-inline: .35em;
}
.protyle-wysiwyg a[data-typst-equation-link]::after { content: attr(${referenceText}); white-space: pre; }
`;

function retire(link: HTMLAnchorElement): void {
  // A cloned decoration has no listener or WeakSet entry. Only remove clones
  // with the generated shape, never an authored link containing note content.
  if (!owned.has(link) && (link.childNodes?.length || link.getAttribute("contenteditable") !== "false" ||
      !/^siyuan:\/\/blocks\/\d{14}-[a-z0-9]{7}$/.test(link.getAttribute("href") ?? ""))) return;
  owned.delete(link);
  link.onclick = link.onmousedown = null;
  link.remove();
}

export function clearEquationLinks(root: HTMLElement): void {
  for (const node of root.querySelectorAll<HTMLElement>(`[${inlineNumber}]`)) {
    if (root === root.ownerDocument.body || node.closest(".protyle-wysiwyg") === root) { node.removeAttribute(inlineNumber); node.removeAttribute(referenceText); }
  }
  for (const link of root.querySelectorAll<HTMLAnchorElement>(selector)) {
    if (root === root.ownerDocument.body || link.closest(".protyle-wysiwyg") === root) retire(link);
  }
}

type Admit = (node: HTMLElement) => boolean;
type Navigation = Readonly<{
  referenceTemplate?: string;
  current: () => EquationOutline | null;
  openBlock: (blockId: string) => boolean;
}>;

function inlineTarget(node: HTMLElement, root: HTMLElement, admit: Admit): string | null {
  const id = node.getAttribute("data-id");
  return id && nativeId.test(id) && isEquationAnchor(node.textContent) &&
    node.closest(".protyle-wysiwyg") === root && admit(node) ? id : null;
}

export function hasInlineEquationReferences(root: HTMLElement, admit: Admit): boolean {
  for (const node of root.querySelectorAll<HTMLElement>(inlineEquationSelector)) {
    if (inlineTarget(node, root, admit)) return true;
  }
  return false;
}

// Legacy and localized static equation references opt in. SiYuan owns their text, edit
// behavior, backlinks and navigation. Lute discards this presentation attribute.
function refreshInline(root: HTMLElement, outline: Extract<EquationOutline, {ok:true}>, admit: Admit, template: string): void {
  const stale = new Set([...root.querySelectorAll<HTMLElement>(`[${inlineNumber}]`)]
    .filter(node => node.closest(".protyle-wysiwyg") === root));
  const targets = new Map(outline.targets.filter(row => row.state === "unique").map(row => [row.blockId, row]));
  for (const node of root.querySelectorAll<HTMLElement>(inlineEquationSelector)) {
    const id = inlineTarget(node, root, admit);
    const target = id && targets.get(id);
    if (!target) continue;
    const formatted = formatEquationNumber(target.number);
    const custom = node.textContent;
    const text = formatReference(isReferenceTemplate(custom) ? custom : template, formatted, target.label) ?? formatted;
    if (node.getAttribute(inlineNumber) !== formatted) node.setAttribute(inlineNumber, formatted);
    if (node.getAttribute(referenceText) !== text) node.setAttribute(referenceText, text);
    stale.delete(node);
  }
  for (const node of stale) { node.removeAttribute(inlineNumber); node.removeAttribute(referenceText); }
}

export function refreshEquationLinks(root: HTMLElement, outline: EquationOutline, admit: Admit, documentId?: string,
  options?: Navigation): void {
  if (!outline.ok) {
    clearEquationLinks(root);
    return;
  }
  const template = options?.referenceTemplate ?? t("equation.anchor") + " {number}";
  refreshInline(root, outline, admit, template);
  const stale = new Set([...root.querySelectorAll<HTMLAnchorElement>(selector)]
    .filter(link => link.closest(".protyle-wysiwyg") === root));
  const refs = new Map(outline.references.map(ref => [ref.blockId, ref]));
  for (const source of root.querySelectorAll<HTMLElement>(`[${equationRefAttribute}]`)) {
    if (source.closest(".protyle-wysiwyg") !== root || !admit(source)) continue;
    const sourceId = source.getAttribute("data-node-id") ?? "";
    const ref = refs.get(sourceId);
    if (ref?.resolution !== "resolved" || !ref.target || ref.target.state !== "unique") continue;
    const target = ref.target;
    const matchesSource = () => {
      const value = parseEquationReference(source.getAttribute(equationRefAttribute) ?? "");
      return value?.label === target.label && (!value.documentId || value.documentId === documentId);
    };
    if (!nativeId.test(target.blockId) || !matchesSource()) continue;
    // The native attribute area is outside the contenteditable paragraph. A
    // stripped-down host can omit it but must still have a non-editable wrapper.
    const area = [...source.children].find(child => child.classList.contains("protyle-attr") &&
      child.getAttribute("contenteditable") === "false") ?? source;
    if (area === source && (source.isContentEditable || source.getAttribute("contenteditable") === "true")) continue;
    const existing = [...area.children].find(child => owned.has(child as HTMLAnchorElement)) as HTMLAnchorElement | undefined;
    const link = existing ?? root.ownerDocument.createElement("a");
    const number = formatEquationNumber(target.number);
    const update = (name: string, value: string) => {
      if (link.getAttribute(name) !== value) link.setAttribute(name, value);
    };
    const local = source.getAttribute(referenceTemplateAttribute);
    const text = formatReference(isReferenceTemplate(local) ? local : template, number, target.label) ?? number;
    update(marker, number);
    update(referenceText, text);
    update("contenteditable", "false");
    update("href", `siyuan://blocks/${target.blockId}`);
    update("aria-label", `${text} ${target.label}`);
    update("title", target.label);
    link.onmousedown = event => {
      event.preventDefault();
      event.stopPropagation();
    };
    link.onclick = event => {
      event.preventDefault();
      event.stopPropagation();
      if (!owned.has(link) || !link.isConnected || link.parentElement !== area ||
          (area !== source && area.parentElement !== source) ||
          source.closest(".protyle-wysiwyg") !== root || !admit(source) ||
          source.getAttribute("data-node-id") !== sourceId || !matchesSource()) return;
      // Re-read before acting: the host can clone, remount or relabel blocks
      // between a mutation and delivery of the observer callback.
      const current = options ? options.current() : readLoadedEquationOutline(root, admit, documentId);
      if (!current?.ok) return;
      const live = current.references.find(row => row.blockId === sourceId);
      if (live?.resolution !== "resolved" || live.target?.blockId !== target.blockId ||
          live.target.label !== target.label || live.target.number !== target.number) return;
      const candidates = [...root.querySelectorAll<HTMLElement>(`[data-node-id="${target.blockId}"]`)]
        .filter(node => node.closest(".protyle-wysiwyg") === root && admit(node));
      if (!candidates.length) {
        options?.openBlock(target.blockId);
        return;
      }
      const [destination] = candidates;
      if (candidates.length !== 1 || destination.getAttribute("data-type") !== "NodeMathBlock" ||
          destination.getAttribute(equationLabelAttribute) !== target.label) return;
      // A folded ancestor may keep its descendants in the DOM but remove
      // their layout boxes. Only the host can reveal such a target.
      if (options && destination.getClientRects?.().length === 0) {
        options.openBlock(target.blockId);
        return;
      }
      destination.scrollIntoView({ block: "center", inline: "nearest" });
      if (!destination.ownerDocument.defaultView?.matchMedia?.("(prefers-reduced-motion: reduce)").matches) {
        destination.animate?.([{backgroundColor:"var(--b3-theme-primary-light, #3575f033)"},
          {backgroundColor:"transparent"}], {duration: 900, easing: "ease-out"});
      }
    };
    stale.delete(link);
    if (!existing) {
      owned.add(link);
      area.append(link);
    }
  }
  for (const link of stale) retire(link);
}
