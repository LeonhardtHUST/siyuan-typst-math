import { createBacklinkView, type BacklinkSource } from "./backlinks.ts";
import { rowEditor } from "./row-editor.ts";
import { mountToolPopup, type ToolAnchor } from "../../editor/tool-popup.ts";
import { panelPopupMotion } from "../../editor/panel-motion.ts";
import { t } from "../../i18n/index.ts";
import { defaultEquationStyle, equationStyle, equationStyles, formatEquationNumber, parseEquationReference, type EquationStyle, type EquationTarget } from "./outline.ts";
export { backlinkCss, installBacklinkCounter } from "./backlinks.ts";
export { saveEquationLabel, saveEquationReference } from "./attributes.ts";

export function openLabelDialog(document: Document, initial: string, save: (label: string | null, style: EquationStyle) => Promise<void>,
  isDuplicate: (label: string) => boolean, onClose: () => void,
  initialStyle: EquationStyle = defaultEquationStyle, references?: readonly EquationTarget[],
  motion = panelPopupMotion("typst-numbering"), source?: ToolAnchor | HTMLElement, rowOptions?: { base: string; hasBlockLabel: boolean; inherited: EquationStyle },
  backlinks?: BacklinkSource): (immediate?: boolean) => void {
  const anchor = source && "panel" in source ? source : undefined;
  const modal = document.createElement("dialog");
  modal.setAttribute("open", "");
  const title = t(references ? "equation.reference" : "equation.manage").replace(/…$/, "");
  modal.setAttribute("aria-label", title);
  const header = document.createElement("header");
  const heading = document.createElement("strong");
  heading.textContent = title;
  const dismiss = document.createElement("button");
  dismiss.type = "button";
  dismiss.className = "b3-button b3-button--text";
  dismiss.setAttribute("aria-label", t("common.close"));
  dismiss.textContent = "×";
  header.append(heading, dismiss);
  const body = document.createElement("section");
  modal.append(header, body);
  const field = document.createElement("label");
  field.textContent = t("equation.label");
  const input = document.createElement("input");
  input.className = "b3-text-field";
  input.value = initial;
  const select = document.createElement("select");
  select.className = "b3-select";
  const option = (value: string, text: string) => {
    const item = document.createElement("option");
    item.value = value;
    item.textContent = text;
    select.append(item);
  };
  const hint = document.createElement("p");
  const editor = anchor && rowOptions && !references ? rowEditor(anchor.box, rowOptions.base, rowOptions.inherited) : null;
  const position = document.createElement("select");
  let line = -1;
  if (editor) {
    const scope = document.createElement("label");
    scope.textContent = t("equation.position");
    position.className = "b3-select";
    position.setAttribute("data-equation-position", "");
    const add = (index:number, name:string) => {
      const item = document.createElement("option");
      item.value = String(index);
      item.textContent = name;
      position.append(item);
    };
    if (!editor.labels.length) add(-1, t("equation.whole"));
    for (const row of editor.rows) add(row.line, t("equation.row", {line:row.line+1, text:row.text}));
    position.value = String(anchor?.equationRow ?? (!editor.labels.length && rowOptions?.hasBlockLabel ? -1 : editor.selected));
    scope.append(position);
    body.append(scope);
  }
  if (references) {
    field.textContent = t("equation.referenceTarget");
    option("", t("equation.none"));
    if (initial && !references.some(row => row.label === initial)) option(initial, initial);
    for (const row of references) option(row.label, `${formatEquationNumber(row.number)} ${row.label}`);
    select.value = initial;
    field.append(select);
  } else {
    field.append(input);
    const styleField = document.createElement("label");
    styleField.textContent = t("equation.style");
    for (const style of equationStyles) option(style, t(`equation.style.${style}`));
    select.value = initialStyle;
    styleField.append(select);
    body.append(styleField, hint);
  }
  const message = document.createElement("p");
  const help = t(references ? "equation.referenceHelp" : "equation.help");
  const reset = () => {
    if (!references) hint.textContent = t(`equation.order.${equationStyle(select.value)}`);
    message.removeAttribute("data-error");
    input.removeAttribute("aria-invalid");
    message.textContent = line < 0 ? help : t(rowOptions?.hasBlockLabel ? "equation.rowOverride" : "equation.rowHelp");
  };
  let suggested = "";
  const remove = document.createElement("button");
  remove.className = "b3-button b3-button--text";
  remove.textContent = t("equation.removeNumber");
  remove.setAttribute("data-equation-remove", "");
  remove.onclick = () => {
    suggested = input.value = "";
    confirm.click();
  };
  const choose = () => {
    if (editor) {
      line = Number(position.value);
      const values = line < 0 ? {label:initial, style:initialStyle} : editor.initial(line);
      suggested = anchor?.equationRow !== undefined && line >= 0 && !editor.labels.some(row => row.line === line)
        ? values.label : "";
      input.placeholder = suggested ? t("equation.autoLabel") : "";
      input.value = suggested ? "" : values.label;
      select.value = values.style;
    }
    remove.hidden = line < 0 ? !rowOptions?.hasBlockLabel : !editor?.labels.some(row => row.line === line);
    reset();
  };
  position.onchange = choose;
  choose();
  input.oninput = select.onchange = reset;
  message.setAttribute("role", "status");
  const controls = document.createElement("footer");
  const confirm = document.createElement("button");
  confirm.setAttribute("data-equation-save", "1");
  confirm.className = "b3-button";
  confirm.textContent = t("equation.save");
  const cancel = document.createElement("button");
  cancel.className = "b3-button b3-button--outline";
  cancel.textContent = t("index.cancel");
  if (rowOptions) controls.append(remove);
  controls.append(cancel, confirm);
  body.append(field, message, controls);
  const view = backlinks && !references ? createBacklinkView(modal, body, heading, backlinks) : null;
  const popup = mountToolPopup(modal, header, "numbering", motion, source, () => {
    view?.dispose();
    onClose();
  });
  const { close } = popup;
  view?.start(popup);
  hint.id = modal.id + "-order";
  if (!references) select.setAttribute("aria-describedby", hint.id);
  message.id = modal.id + "-hint";
  (references ? select : input).setAttribute("aria-describedby", message.id);
  cancel.onclick = dismiss.onclick = modal.onclose = () => close();
  const invalid = (reason: string) => {
    message.setAttribute("data-error", "");
    message.textContent = reason;
    input.setAttribute("aria-invalid", "true");
    input.focus?.();
  };
  confirm.onclick = async () => {
    if (!modal.isConnected || confirm.disabled) return;
    const label = (references ? select.value : input.value.trim() || suggested) || null;
    if (label !== null && parseEquationReference(label)?.label !== label) {
      invalid(t("equation.invalid"));
      return;
    }
    if (label && (isDuplicate(label) || editor?.labels.some(row => row.line !== line && row.label === label))) {
      invalid(t("equation.duplicate"));
      return;
    }
    if (editor && line >= 0) {
      if (editor.apply(line, label, equationStyle(select.value))) close();
      else invalid(t("equation.rowStale"));
      return;
    }
    position.disabled = select.disabled = input.disabled = confirm.disabled = true;
    try {
      await save(label, equationStyle(select.value));
      close();
    } catch {
      message.setAttribute("data-error", "");
      message.textContent = t("equation.failed");
      position.disabled = select.disabled = input.disabled = confirm.disabled = false;
    }
  };
  input.onkeydown = event => {
    if (event.key === "Enter" && !event.isComposing) {
      event.preventDefault();
      confirm.click();
    }
  };
  if (references) select.focus();
  else if (!backlinks?.showFirst && !backlinks?.rowsOnly) {
    input.focus();
    input.select();
  }
  return close;
}
