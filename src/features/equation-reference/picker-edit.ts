import { t } from "../../i18n/index.ts";
import { stripReferencePresentation } from "./inline-template.ts";
import { parseInlineEquationAnchor, type EquationTarget } from "./outline.ts";

type Update = { action: "update"; id: string; data: string };
type Protyle = {
  disabled?: boolean;
  block?: { rootID?: string };
  wysiwyg?: { element?: HTMLElement };
  getInstance?(): { destroyed?: boolean; transaction(forward: Update[], undo: Update[]): void };
};

const nativeId = /^\d{14}-[a-z0-9]{7}$/;
const staticLink = 'span[data-type~="block-ref"][data-subtype="s"][data-id]';

function snapshot(block: HTMLElement) {
  const copy = block.cloneNode(true) as HTMLElement;
  stripReferencePresentation(copy);
  return copy.outerHTML;
}

function timestamp() {
  const now = new Date();
  return String(now.getFullYear()) + [now.getMonth() + 1, now.getDate(), now.getHours(), now.getMinutes(), now.getSeconds()]
    .map(part => String(part).padStart(2, "0")).join("");
}

// Save the insertion point before the search field receives focus. A selection
// never becomes an implicit request to replace prose. A block-menu invocation
// outside the selection appends to the chosen paragraph.
export function pickerEdit(origin: HTMLElement, docId: string, protyle: unknown, repair?: HTMLElement, replaceQuery = false) {
  const host = protyle as Protyle | null;
  const instance = host?.getInstance?.();
  const root = host?.wysiwyg?.element;
  const block = origin.closest<HTMLElement>("[data-node-id]");
  const id = block?.dataset.nodeId;
  const editable = block?.querySelector<HTMLElement>(':scope > [contenteditable="true"]');
  if (!host || !root || !instance || typeof instance.transaction !== "function" || !block ||
      !id || !nativeId.test(id) || !editable || !block.matches('[data-type="NodeParagraph"],[data-type="NodeHeading"]')) return null;
  const doc = block.ownerDocument;
  const original = repair?.textContent;
  const oldId = repair?.dataset.id;
  const ref = parseInlineEquationAnchor(original);
  const current = () => !host.disabled && !instance.destroyed && host.block?.rootID === docId &&
    host.getInstance?.() === instance && host.wysiwyg?.element === root &&
    block.isConnected && block.closest(".protyle-wysiwyg") === root && !block.closest(".protyle-wysiwyg__embed") &&
    block.dataset.nodeId === id && editable.parentElement === block && editable.contentEditable === "true" &&
    (!repair || (ref && editable.contains(repair) && repair.matches(staticLink) && repair.dataset.id === oldId &&
      repair.childElementCount === 0 && repair.textContent === original));
  if (!current()) return null;
  const selection = doc.getSelection();
  const range = doc.createRange();
  range.selectNodeContents(editable);
  range.collapse(false);
  if (!repair && selection?.rangeCount && editable.contains(selection.focusNode)) {
    const end = selection.getRangeAt(0);
    if (editable.contains(end.endContainer)) {
      const element = end.endContainer.nodeType === Node.ELEMENT_NODE ?
        end.endContainer as Element : end.endContainer.parentElement;
      const island = element?.closest('[contenteditable="false"],[data-type]');
      if (island && editable.contains(island)) range.setStartAfter(island);
      else range.setStart(end.endContainer, end.endOffset);
      range.collapse(true);
    }
  }
  // SiYuan selects the slash query before invoking a plugin. Keep it intact
  // until confirmation so cancelling cannot delete prose or leave a partial edit.
  if (replaceQuery) {
    const query = selection?.rangeCount && selection.getRangeAt(0);
    if (!query || query.startContainer !== query.endContainer || query.startContainer.nodeType !== Node.TEXT_NODE ||
        !editable.contains(query.startContainer) || !(/^[、／/]/.test(query.toString()) || query.toString() === "((")) return null;
    range.setStart(query.startContainer, query.startOffset);
    range.setEnd(query.endContainer, query.endOffset);
  }
  const token = range.toString();
  const container = range.startContainer;
  const offset = range.startOffset;
  const content = editable.textContent;
  return (target: EquationTarget): boolean => {
    if (!current() || !nativeId.test(target.blockId) || target.state !== "unique" ||
        (!repair && (range.startContainer !== container || range.startOffset !== offset || range.toString() !== token ||
          !editable.contains(container) || editable.textContent !== content))) return false;
    const template = ref?.template || "";
    const text = target.line === undefined ? (template || t("equation.anchor"))
      : target.label + (template ? " | " + template : "");
    const before = snapshot(block);
    const updated = block.getAttribute("updated");
    const link = doc.createElement("span");
    link.dataset.type = repair?.dataset.type ?? "block-ref";
    link.dataset.subtype = "s";
    link.dataset.id = target.blockId;
    link.textContent = text;
    if (repair) {
      // Keep any inline formatting and per-occurrence template on reassignment.
      for (const key of ["style","class"]) if (repair.hasAttribute(key)) link.setAttribute(key,repair.getAttribute(key)!);
      repair.replaceWith(link);
    } else {
      if (replaceQuery) range.deleteContents();
      range.insertNode(link);
    }
    block.setAttribute("updated", timestamp());
    try {
      instance.transaction([{action:"update", id, data:snapshot(block)}], [{action:"update", id, data:before}]);
    } catch {
      if (repair) link.replaceWith(repair);
      else if (replaceQuery) link.replaceWith(token);
      else link.remove();
      if (updated === null) block.removeAttribute("updated");
      else block.setAttribute("updated", updated);
      return false;
    }
    if (link.isConnected && selection) {
      editable.focus({preventScroll:true});
      range.setStartAfter(link);
      range.collapse(true);
      selection.removeAllRanges();
      selection.addRange(range);
    }
    return true;
  };
}

// A copied shortcut is also a valid SiYuan Markdown reference. Only handle
// standalone, static equation anchors. Leave mixed content and files to SiYuan.
export function pasteEquationReference(event: CustomEvent) {
  const {textPlain, textHTML, siyuanHTML, files, protyle, resolve} = event.detail;
  if (!textPlain || textHTML || siyuanHTML || files?.length || !protyle ||
      typeof resolve !== "function" || protyle.disabled) return;
  const match = /^\(\((\d{14}-[a-z0-9]{7}) "(式|Eq\.|eq:[a-z][a-z0-9_-]{0,63})"\)\)$/.exec(textPlain);
  if (!match) return;
  // A complete Md2BlockDOM result starts a new paragraph in SiYuan.
  const link = document.createElement("span");
  link.dataset.type = "block-ref";
  link.dataset.subtype = "s";
  link.dataset.id = match[1];
  link.textContent = match[2];
  event.preventDefault();
  resolve({textPlain, textHTML:"", siyuanHTML:link.outerHTML});
}
