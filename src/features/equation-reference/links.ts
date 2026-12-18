import { referenceReturn } from "./return.ts";
import { motionDuration } from "../../editor/motion.ts";
import { equationFontUrl } from "./math-font.ts";
import { present, presentationCss, clearParts, problemText } from "./presentation.ts";
import { keyOf, type ReferenceMap } from "./interdoc.ts";
import { defaultReferenceTemplates, type ReferenceTemplates, isReferenceTemplate, referenceTemplateAttribute } from "./template.ts";
import { t } from "../../i18n/index.ts";
import {
  parseInlineEquationAnchor, equationLabelAttribute, equationRefAttribute, formatEquationNumber, parseEquationReference, readLoadedEquationOutline,
  type EquationOutline, type EquationTarget,
} from "./outline.ts";

const marker = "data-typst-equation-link";
const selector = `a[${marker}]`;
const owned = new WeakSet<HTMLAnchorElement>();
const rowLinks = new WeakMap<HTMLElement, EquationTarget>();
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
  /* SiYuan transitions all properties. Hide the native anchor immediately
     so it never occupies space alongside the generated number. */
  transition-property: background-color, color, border-radius;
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
${presentationCss}
`;

function retire(link: HTMLAnchorElement): void {
  // A cloned decoration has no listener or WeakSet entry. Only remove clones
  // with the generated shape, never an authored link containing note content.
  if (!owned.has(link) && (link.childNodes?.length || link.getAttribute("contenteditable") !== "false" ||
      !/^siyuan:\/\/blocks\/\d{14}-[a-z0-9]{7}$/.test(link.getAttribute("href") ?? ""))) return;
  owned.delete(link);
  rowLinks.delete(link);
  link.onclick = link.onmousedown = null;
  link.remove();
}

export function clearEquationLinks(root: HTMLElement, keepInline = false): void {
  if (!keepInline) for (const node of root.querySelectorAll<HTMLElement>(`[${inlineNumber}]`)) {
    if (root === root.ownerDocument.body || node.closest(".protyle-wysiwyg") === root) { rowLinks.delete(node); clearParts(node); node.removeAttribute(inlineNumber); node.removeAttribute(referenceText); }
  }
  for (const link of root.querySelectorAll<HTMLAnchorElement>(selector)) {
    if (root === root.ownerDocument.body || link.closest(".protyle-wysiwyg") === root) retire(link);
  }
}

type Admit = (node: HTMLElement) => boolean;
export type Navigation = Readonly<{
  remote?: ReferenceMap;
  templates?: ReferenceTemplates;
  referenceTemplate?: string;
  current: () => EquationOutline | null;
  openBlock: (blockId: string) => boolean;
}>;

function inlineTarget(node: HTMLElement, root: HTMLElement, admit: Admit) {
  const id = node.getAttribute("data-id");
  const anchor = parseInlineEquationAnchor(node.textContent);
  return id && nativeId.test(id) && anchor &&
    node.closest(".protyle-wysiwyg") === root && admit(node) ? { id, ...anchor } : null;
}

export function hasInlineEquationReferences(root: HTMLElement, admit: Admit): boolean {
  for (const node of root.querySelectorAll<HTMLElement>(inlineEquationSelector)) {
    if (inlineTarget(node, root, admit)) return true;
  }
  return false;
}

// Legacy and localized static equation references opt in. SiYuan owns their text, edit
// behavior, backlinks and navigation. Lute discards this presentation attribute.
export function refreshInline(root: HTMLElement, outline: Extract<EquationOutline, {ok:true}>, admit: Admit,
  template = t("equation.anchor") + " {number}", pending = false, remote?:ReferenceMap, templates = defaultReferenceTemplates(template)): void {
  const stale = new Set([...root.querySelectorAll<HTMLElement>(`[${inlineNumber}]`)]
    .filter(node => node.closest(".protyle-wysiwyg") === root));
  // Native anchors without a label are unambiguous only for a single target.
  // Include conflicts when determining multiplicity so they cannot redirect a link.
  const targets = new Map<string, EquationTarget | null>();
  for (const row of outline.targets) {
    targets.set(row.blockId, targets.has(row.blockId) ? null : row);
    targets.set(row.blockId + "#" + row.label, row);
  }
  for (const node of root.querySelectorAll<HTMLElement>(inlineEquationSelector)) {
    const anchor = inlineTarget(node, root, admit);
    if (!anchor) continue;
    const resolved = remote?.get(keyOf({blockId:anchor.id,label:anchor.label}));
    if (resolved?.state === "unrelated") continue;
    const local = targets.get(anchor.label ? anchor.id + "#" + anchor.label : anchor.id);
    const target = local ?? (resolved?.state === "resolved" ? resolved.target : undefined);
    if ((!target || target.state !== "unique") && resolved && resolved.state !== "resolved") {
      rowLinks.delete(node);
      const previous = resolved.state === "unavailable" && resolved.previous;
      const value = previous ? formatEquationNumber(previous.number) : problemText(resolved.state);
      const text = previous ? present(node,value,previous.label,anchor.template,templates,resolved)
        : present(node,value,"","{number}",templates,resolved);
      if (node.getAttribute(inlineNumber)!==value) node.setAttribute(inlineNumber,value);
      if (node.getAttribute(referenceText)!==text) node.setAttribute(referenceText,text);
      stale.delete(node);
      continue;
    }
    if (target?.state !== "unique") continue;
    if (!pending && target.line !== undefined) rowLinks.set(node, target);
    else rowLinks.delete(node);
    const formatted = formatEquationNumber(target.number);
    const text = present(node,formatted,target.label,anchor.template,templates,resolved);
    if (node.getAttribute(inlineNumber) !== formatted) node.setAttribute(inlineNumber, formatted);
    if (node.getAttribute(referenceText) !== text) node.setAttribute(referenceText, text);
    stale.delete(node);
  }
  for (const node of stale) { rowLinks.delete(node); clearParts(node); node.removeAttribute(inlineNumber); node.removeAttribute(referenceText); }
}

export function refreshEquationLinks(root: HTMLElement, outline: EquationOutline, admit: Admit, documentId?: string,
  options?: Navigation): void {
  if (!outline.ok) {
    clearEquationLinks(root);
    return;
  }
  const template = options?.referenceTemplate ?? t("equation.anchor") + " {number}";
  const templates = options?.templates ?? defaultReferenceTemplates(template);
  refreshInline(root, outline, admit, template, false, options?.remote, templates);
  const stale = new Set([...root.querySelectorAll<HTMLAnchorElement>(selector)]
    .filter(link => link.closest(".protyle-wysiwyg") === root));
  const refs = new Map(outline.references.map(ref => [ref.blockId, ref]));
  for (const source of root.querySelectorAll<HTMLElement>(`[${equationRefAttribute}]`)) {
    if (source.closest(".protyle-wysiwyg") !== root || !admit(source)) continue;
    const sourceId = source.getAttribute("data-node-id") ?? "";
    const ref = refs.get(sourceId);
    if (!ref) continue;
    const resolved = options?.remote?.get(keyOf({documentId:ref.targetDocumentId ?? documentId,label:ref.label}));
    const matchesSource = () => {
      const value = parseEquationReference(source.getAttribute(equationRefAttribute) ?? "");
      return value?.label === ref.label && (!value.documentId || value.documentId === (ref.targetDocumentId ?? documentId));
    };
    if (!matchesSource()) continue;
    // The native attribute area is outside the contenteditable paragraph. A
    // stripped-down host can omit it but must still have a non-editable wrapper.
    const area = [...source.children].find(child => child.classList.contains("protyle-attr") &&
      child.getAttribute("contenteditable") === "false") ?? source;
    if (area === source && (source.isContentEditable || source.getAttribute("contenteditable") === "true")) continue;
    const existing = [...area.children].find(child => owned.has(child as HTMLAnchorElement)) as HTMLAnchorElement | undefined;
    const link = existing ?? root.ownerDocument.createElement("a");
    const update = (name: string, value: string) => {
      if (link.getAttribute(name) !== value) link.setAttribute(name, value);
    };
    const local = source.getAttribute(referenceTemplateAttribute);
    if (ref.resolution !== "resolved" || !ref.target || ref.target.state !== "unique") {
      if (!resolved || resolved.state === "resolved" || resolved.state === "unrelated") continue;
      const previous = resolved.state === "unavailable" && resolved.previous;
      const value = previous ? formatEquationNumber(previous.number) : problemText(resolved.state);
      const text = present(link,value,ref.label,previous ? (isReferenceTemplate(local) ? local : "") : "{number}",templates,resolved);
      update(marker,value);
      update(referenceText,text);
      update("contenteditable","false");
      update("title",problemText(resolved.state));
      update("aria-label",text);
      link.removeAttribute("href");
      link.onclick = link.onmousedown = null;
      rowLinks.delete(link);
      stale.delete(link);
      if (!existing) { owned.add(link); area.append(link); }
      continue;
    }
    const target = ref.target;
    if (!nativeId.test(target.blockId)) continue;
    const number = formatEquationNumber(target.number);
    const text = present(link,number,target.label,isReferenceTemplate(local) ? local : "",templates,resolved);
    if (target.line !== undefined) rowLinks.set(link, target);
    else rowLinks.delete(link);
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
          live.target.label !== target.label || live.target.number !== target.number || live.target.line !== target.line) return;
      const candidates = [...root.querySelectorAll<HTMLElement>(`[data-node-id="${target.blockId}"]`)]
        .filter(node => node.closest(".protyle-wysiwyg") === root && admit(node));
      const open = () => {
        if (options?.openBlock(target.blockId)) {
          returns.get(link.ownerDocument)?.begin(link, target.blockId);
          followRow(link);
        }
      };
      if (!candidates.length) return open();
      const [destination] = candidates;
      if (candidates.length !== 1 || destination.getAttribute("data-type") !== "NodeMathBlock" ||
          (target.line === undefined && destination.getAttribute(equationLabelAttribute) !== target.label)) return;
      // A folded ancestor may keep its descendants in the DOM but remove
      // their layout boxes. Only the host can reveal such a target.
      if (options && destination.getClientRects?.().length === 0) {
        return open();
      }
      returns.get(link.ownerDocument)?.begin(link, target.blockId);
      if (target.line === undefined || !focusRow(destination, target)) {
        reveal(destination);
        followRow(link);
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

function reveal(element: Element) {
  element.scrollIntoView({ block: "center", inline: "nearest" });
  const duration = motionDuration(900, element.ownerDocument.defaultView);
  if (duration) {
    element.animate?.([{backgroundColor:"var(--b3-theme-primary-light, #3575f033)"},
      {backgroundColor:"transparent"}], {duration, easing: "ease-out"});
  }
}

function focusRow(block: HTMLElement, target: EquationTarget): boolean {
  const preview = block.querySelector?.('[data-typst-preview="block"]');
  const row = preview?.shadowRoot?.querySelector(`[data-typst-row-label="${target.label}"]`);
  if (!row?.getClientRects().length) return false;
  reveal(row);
  return true;
}

const returns = new WeakMap<Document, ReturnType<typeof referenceReturn>>();
export function visitBacklink(formula: HTMLElement, id: string): boolean {
  return returns.get(formula.ownerDocument)?.visitBacklink(formula, id) ?? false;
}
const pending = new WeakMap<Document, (target: EquationTarget) => void>();
function followRow(anchor: HTMLElement) {
  const target = rowLinks.get(anchor);
  if (target) pending.get(anchor.ownerDocument)?.(target);
}

// Only intercept plain clicks when the precise row is already rendered.
// For paged or folded blocks SiYuan opens the block first. A bounded follow-up
// locates the row once its shadow DOM appears, without loading any pages.
export function installEquationRowNavigation(document: Document, open: (id: string) => boolean) {
  const back = referenceReturn(document, open);
  returns.set(document, back);
  const win = document.defaultView!;
  let timer: number | undefined;
  const cancel = () => win.clearTimeout(timer);
  const follow = (target: EquationTarget) => {
    cancel();
    const until = win.performance.now() + 2500;
    const poll = () => {
      if (win.performance.now() > until) return;
      const blocks = [...document.querySelectorAll<HTMLElement>(
        `.protyle-wysiwyg [data-type="NodeMathBlock"][data-node-id="${target.blockId}"]`
      )].filter(block => block.getClientRects().length && !block.closest(".protyle-wysiwyg__embed"));
      if (blocks.length > 1 || (blocks[0] && focusRow(blocks[0], target))) return;
      timer = win.setTimeout(poll, 100);
    };
    timer = win.setTimeout(poll, 100);
  };
  pending.set(document, follow);
  function jump(anchor: HTMLElement) {
    const target = rowLinks.get(anchor);
    const root = anchor.closest(".protyle-wysiwyg");
    if (!target || !root) return false;
    if (!owned.has(anchor as HTMLAnchorElement)) {
      const value = parseInlineEquationAnchor(anchor.textContent);
      if (anchor.getAttribute("data-id") !== target.blockId || !value ||
          (value.label && value.label !== target.label)) return false;
    }
    const blocks = root.querySelectorAll<HTMLElement>(`[data-type="NodeMathBlock"][data-node-id="${target.blockId}"]`);
    if (blocks.length === 1 && focusRow(blocks[0], target)) return true;
    follow(target);
    return false;
  }
  const click = (event: MouseEvent) => {
    if (event.button || event.ctrlKey || event.metaKey || event.altKey || event.shiftKey || event.defaultPrevented) return;
    const anchor = (event.target as Element)?.closest?.<HTMLElement>(inlineEquationSelector);
    if (!anchor) return;
    if (anchor.hasAttribute(inlineNumber) && !anchor.hasAttribute("data-typst-ref-state")) back.begin(anchor, anchor.dataset.id!);
    if (!jump(anchor)) return;
    event.preventDefault();
    event.stopPropagation();
  };
  document.addEventListener("click", click, true);
  const abort = ["pointerdown", "keydown", "wheel", "touchstart"];
  for (const event of abort) document.addEventListener(event, cancel, {capture:true, passive:true});
  return {
    visit(anchor: HTMLElement, id: string) {
      if (jump(anchor) || open(id)) back.begin(anchor, id);
    },
    dispose() {
      cancel();
      returns.delete(document);
      back.reset();
      pending.delete(document);
      document.removeEventListener("click", click, true);
      for (const event of abort) document.removeEventListener(event, cancel, true);
    },
  };
}
