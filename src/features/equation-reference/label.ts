import { mountToolPopup, type ToolAnchor } from "../../editor/tool-popup.ts";
import { panelPopupMotion } from "../../editor/panel-motion.ts";
import { t } from "../../i18n/index.ts";
import type { KernelPostLike } from "../document-mode/host.ts";
import { equationLabelAttribute, equationRefAttribute, equationStyleAttribute, equationStyle, equationStyles,
  formatEquationNumber, parseEquationReference, type EquationStyle, type EquationTarget } from "./outline.ts";

type Attributes = Record<string, string | null>;

async function updateAttributes(post: KernelPostLike, id: string, before: Attributes, after: Attributes,
  current: () => boolean): Promise<void> {
  if (!/^\d{14}-[a-z0-9]{7}$/.test(id)) throw new Error("Invalid block");
  const matches = async (expected: Attributes) => {
    const { code, data } = await post("/api/attr/getBlockAttrs", { id });
    if (code !== 0 || !data || typeof data !== "object" || Array.isArray(data)) throw new Error("Cannot read block");
    const attrs = "attrs" in data ? data.attrs : data;
    if (!attrs || typeof attrs !== "object" || Array.isArray(attrs)) throw new Error("Invalid attributes");
    return Object.entries(expected).every(([key,value]) => ((attrs as Record<string, unknown>)[key] ?? null) === value);
  };
  if (!current() || !await matches(before) || !current()) throw new Error("Block changed");
  const attrs = Object.fromEntries(Object.entries(after).filter(([key,value]) => before[key] !== value));
  if (Object.keys(attrs).length === 0) return;
  const result = await post("/api/attr/setBlockAttrs", { id, attrs });
  if (result.code !== 0 || !await matches(after)) throw new Error("Unconfirmed attributes");
}

export function saveEquationLabel(post: KernelPostLike, id: string, previous: string | null,
  label: string | null, current: () => boolean, previousStyle: string | null = null,
  style: EquationStyle = "section"): Promise<void> {
  if (label !== null && parseEquationReference(label)?.label !== label) throw new Error("Invalid label");
  return updateAttributes(post, id, { [equationLabelAttribute]: previous, [equationStyleAttribute]: previousStyle },
    { [equationLabelAttribute]: label, [equationStyleAttribute]: label && style !== "section" ? style : null }, current);
}

export function saveEquationReference(post: KernelPostLike, id: string, previous: string | null,
  label: string | null, current: () => boolean): Promise<void> {
  if (label !== null && parseEquationReference(label)?.label !== label) throw new Error("Invalid reference");
  return updateAttributes(post, id, { [equationRefAttribute]: previous }, { [equationRefAttribute]: label }, current);
}

export function openLabelDialog(document: Document, initial: string, save: (label: string | null, style: EquationStyle) => Promise<void>,
  isDuplicate: (label: string) => boolean, onClose: () => void,
  initialStyle: EquationStyle = "section", references?: readonly EquationTarget[],
  motion = panelPopupMotion("typst-numbering"), anchor?: ToolAnchor): (immediate?: boolean) => void {
  const modal = document.createElement("dialog");
  modal.setAttribute("open", "");
  const title = t(references ? "equation.reference" : "equation.menu").replace(/…$/, "");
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
    if (!references) hint.textContent = t("equation.order", { rule: t(`equation.order.${equationStyle(select.value)}`) });
    message.removeAttribute("data-error");
    input.removeAttribute("aria-invalid");
    message.textContent = help;
  };
  reset();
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
  controls.append(cancel, confirm);
  body.append(field, message, controls);
  const { close } = mountToolPopup(modal, header, "numbering", motion, anchor, onClose);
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
    const label = (references ? select.value : input.value.trim()) || null;
    if (label !== null && parseEquationReference(label)?.label !== label) {
      invalid(t("equation.invalid"));
      return;
    }
    if (label && isDuplicate(label)) {
      invalid(t("equation.duplicate"));
      return;
    }
    select.disabled = input.disabled = confirm.disabled = true;
    try {
      await save(label, equationStyle(select.value));
      close();
    } catch {
      message.setAttribute("data-error", "");
      message.textContent = t("equation.failed");
      select.disabled = input.disabled = confirm.disabled = false;
    }
  };
  input.onkeydown = event => {
    if (event.key === "Enter" && !event.isComposing) {
      event.preventDefault();
      confirm.click();
    }
  };
  if (references) select.focus();
  else {
    input.focus();
    input.select();
  }
  return close;
}
