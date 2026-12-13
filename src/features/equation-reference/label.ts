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
  initialStyle: EquationStyle = "section", references?: readonly EquationTarget[]): () => void {
  const modal = document.createElement("dialog");
  modal.className = "typst-formula-png-options";
  modal.setAttribute("aria-label", t(references ? "equation.reference" : "equation.menu"));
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
    modal.append(styleField);
  }
  const message = document.createElement("p");
  message.textContent = t(references ? "equation.referenceHelp" : "equation.help");
  message.setAttribute("role", "status");
  const controls = document.createElement("div");
  const confirm = document.createElement("button");
  confirm.className = "b3-button";
  confirm.textContent = t("equation.save");
  const cancel = document.createElement("button");
  cancel.className = "b3-button b3-button--outline";
  cancel.textContent = t("index.cancel");
  controls.append(confirm, cancel);
  modal.append(field, message, controls);
  const close = () => {
    if (!modal.isConnected) return;
    modal.remove();
    onClose();
  };
  cancel.onclick = close;
  modal.oncancel = close;
  modal.onclose = close;
  confirm.onclick = async () => {
    if (!modal.isConnected || confirm.disabled) return;
    const label = (references ? select.value : input.value.trim()) || null;
    if (label !== null && parseEquationReference(label)?.label !== label) {
      message.textContent = t("equation.invalid");
      return;
    }
    if (label && isDuplicate(label)) {
      message.textContent = t("equation.duplicate");
      return;
    }
    select.disabled = input.disabled = confirm.disabled = true;
    try {
      await save(label, equationStyle(select.value));
      close();
    } catch {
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
  document.body.append(modal);
  try {
    modal.showModal();
    if (references) select.focus();
    else input.select();
  } catch (error) {
    close();
    throw error;
  }
  return close;
}
