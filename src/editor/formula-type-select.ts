import { t } from "../i18n/index.ts";

type Display = "block" | "inline";

// Keep the unused part of SiYuan's title available for dragging the panel.
// A native picker owns keyboard navigation, popup placement and dismissal.
export function installFormulaTypeSelect(
  panel: Element, box: HTMLTextAreaElement, current: Display, convert: () => void,
) {
  const title = panel.querySelector<HTMLElement>(".block__icons > .resize__move");
  if (!title || title.querySelector("[data-typst-math-type]")) return;
  const original = Array.from(title.childNodes);
  const doc = title.ownerDocument;
  const select = doc.createElement("select");
  select.dataset.typstMathType = "";
  select.setAttribute("aria-label", t("editor.mathType"));
  for (const value of ["inline", "block"] as const) {
    const option = doc.createElement("option");
    option.value = value;
    option.textContent = t("editor.mathType." + value);
    select.append(option);
  }
  select.value = current;
  select.disabled = box.disabled || box.readOnly;
  select.onmousedown = event => event.stopPropagation();
  select.onclick = event => event.stopPropagation();
  select.onchange = event => {
    event.stopPropagation();
    if (select.value === current) return;
    select.value = current;
    if (select.isConnected && !box.disabled && !box.readOnly) convert();
  };
  title.replaceChildren(select);
  return () => {
    select.onmousedown = select.onclick = select.onchange = null;
    if (select.parentElement === title) title.replaceChildren(...original);
  };
}
