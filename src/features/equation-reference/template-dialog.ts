import { t } from "../../i18n/index.ts";
import { mountToolPopup } from "../../editor/tool-popup.ts";
import type { panelPopupMotion } from "../../editor/panel-motion.ts";
import { createTemplateEditor } from "./template-editor.ts";
import { isReferenceTemplate, type ReferenceContext } from "./template.ts";

export function openReferenceEditor(document: Document, options: {
  value: string; reset: string; number: string; label: string;
  context?: ReferenceContext;
  origin?: HTMLElement;
  motion: ReturnType<typeof panelPopupMotion>;
  save: (template: string) => Promise<boolean>;
  onClose: () => void;
}) {
  const modal = document.createElement("dialog");
  modal.setAttribute("open", "");
  modal.setAttribute("data-typst-reference-editor", "");
  modal.setAttribute("aria-label", t("refTemplate.edit"));
  const header = document.createElement("header");
  const title = document.createElement("strong");
  title.textContent = t("refTemplate.edit");
  function button(text: string, primary = false) {
    const el = document.createElement("button");
    el.type = "button";
    el.className = primary ? "b3-button" : "b3-button b3-button--text";
    el.textContent = text;
    return el;
  }
  const dismiss = button("×");
  dismiss.setAttribute("aria-label", t("common.close"));
  header.append(title, dismiss);
  const body = document.createElement("section");
  const controls = document.createElement("footer");
  const save = button(t("equation.save"), true);
  save.setAttribute("data-save-reference", "");
  const cancel = button(t("index.cancel"));
  controls.append(cancel, save);
  const status = document.createElement("p");
  status.setAttribute("role","alert");
  status.hidden = true;
  let value = options.value;
  const editor = createTemplateEditor(document, {
    ...options, local: true,
    onChange(next) {
      value = next;
      save.disabled = value !== "" && !isReferenceTemplate(value);
      status.hidden = true;
    },
  });
  body.append(editor.element, status, controls);
  modal.append(header, body);
  const {close} = mountToolPopup(modal, header, "numbering", options.motion, options.origin, options.onClose);
  dismiss.onclick = cancel.onclick = modal.onclose = () => close();
  save.onclick = async () => {
    if (save.disabled) return;
    save.disabled = true;
    editor.element.inert = true;
    try {
      if (value === options.value || await options.save(value)) {
        close();
        return;
      }
    } catch { /* The source may have changed while editing. */ }
    editor.element.inert = false;
    status.hidden = false;
    status.setAttribute("data-error", "");
    status.textContent = t("refTemplate.failed");
    save.disabled = false;
  };
  editor.focus();
  return close;
}
