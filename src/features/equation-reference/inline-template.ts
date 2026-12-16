import { t } from "../../i18n/index.ts";
import { parseInlineEquationAnchor } from "./outline.ts";
import { isReferenceTemplate } from "./template.ts";

type Update = { action: "update"; id: string; data: string };
type Editor = {
  disabled?: boolean;
  block?: { rootID?: string };
  wysiwyg?: { element?: HTMLElement };
  getInstance?(): { destroyed?: boolean; transaction(doOperations: Update[], undoOperations: Update[]): void };
};

const blockId = /^\d{14}-[a-z0-9]{7}$/;
const reference = 'span[data-type~="block-ref"][data-subtype="s"][data-id][data-typst-inline-equation-number]';

function timestamp(): string {
  const now = new Date();
  return String(now.getFullYear()) + [now.getMonth() + 1, now.getDate(), now.getHours(), now.getMinutes(), now.getSeconds()]
    .map(part => String(part).padStart(2, "0")).join("");
}

export function inlineTemplateTarget(element: HTMLElement, protyle: unknown): null | {
  value: string;
  save: (template: string) => boolean;
} {
  const editor = protyle as Editor | null;
  const root = editor?.wysiwyg?.element;
  const documentId = editor?.block?.rootID;
  const instance = editor?.getInstance?.();
  const block = element.closest<HTMLElement>("[data-node-id]");
  const id = block?.getAttribute("data-node-id");
  const target = element.getAttribute("data-id");
  const original = element.textContent;
  const referenceAnchor = parseInlineEquationAnchor(original);
  if (!editor || !root || !instance || typeof instance.transaction !== "function" ||
      !block || !id || !blockId.test(id) || !target || !blockId.test(target) || !referenceAnchor) return null;

  // The menu can outlive a tab, an editor refresh or a native edit of this link.
  const current = () => element.isConnected && !editor.disabled && !instance.destroyed &&
    editor.block?.rootID === documentId && editor.getInstance?.() === instance && editor.wysiwyg?.element === root &&
    element.closest(".protyle-wysiwyg") === root && element.closest("[data-node-id]") === block &&
    block.getAttribute("data-node-id") === id && block.matches('[data-type="NodeParagraph"],[data-type="NodeHeading"]') &&
    element.parentElement?.closest("[contenteditable]")?.getAttribute("contenteditable") !== "false" &&
    element.matches(reference) && element.getAttribute("data-id") === target &&
    element.childElementCount === 0 && element.textContent === original;
  if (!current()) return null;

  return {
    value: referenceAnchor.template,
    save(template) {
      if (!current() || (template !== "" && !isReferenceTemplate(template))) return false;
      // Reset only the presentation. The label still selects the same row.
      const next = referenceAnchor.label
        ? referenceAnchor.label + (template ? " | " + template : "")
        : template || t("equation.anchor");
      if (next === original) return true;

      // Snapshot at save time to preserve intervening edits. Even identical links
      // to one target are separate occurrences. Never persist their display text.
      const index = [...block.querySelectorAll(reference)].indexOf(element);
      const copy = block.cloneNode(true) as HTMLElement;
      const anchor = copy.querySelectorAll(reference)[index];
      if (!anchor) return false;
      stripReferencePresentation(copy);
      const before = copy.outerHTML;
      const updated = block.getAttribute("updated");
      const stamp = timestamp();
      anchor.textContent = next;
      copy.setAttribute("updated", stamp);
      element.textContent = next;
      block.setAttribute("updated", stamp);
      try {
        instance.transaction([{ action: "update", id, data: copy.outerHTML }], [{ action: "update", id, data: before }]);
        return true;
      } catch {
        element.textContent = original;
        if (updated === null) block.removeAttribute("updated");
        else block.setAttribute("updated", updated);
        return false;
      }
    },
  };
}

export function stripReferencePresentation(copy: HTMLElement) {
  for (const link of copy.querySelectorAll("[data-typst-inline-equation-number],[data-typst-reference-text],[data-typst-ref-state]")) {
    link.removeAttribute("data-typst-inline-equation-number");
    link.removeAttribute("data-typst-reference-text");
    for (const name of link.getAttributeNames?.() ?? []) if (name.startsWith("data-typst-ref-")) link.removeAttribute(name);
  }
  for (const link of copy.querySelectorAll('.protyle-attr > a[data-typst-equation-link]:empty')) link.remove();
}
