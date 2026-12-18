import { t } from "../i18n/index.ts";
import { installSelectButton } from "./select-controls.ts";

type Display = "block" | "inline";

export function installFormulaTypeSelect(
  panel: Element, box: HTMLTextAreaElement, current: Display, convert: () => void,
) {
  const title = panel.querySelector<HTMLElement>(".block__icons > .resize__move");
  if (!title || title.querySelector("[data-typst-math-type]")) return;
  const original = Array.from(title.childNodes);
  const trigger = title.ownerDocument.createElement("button");
  trigger.dataset.typstMathType = "";
  trigger.disabled = box.disabled || box.readOnly;
  trigger.setAttribute("aria-label", t("editor.mathType"));
  const values = ["inline", "block"] as const;
  const dispose = installSelectButton({
    trigger, container: panel,
    selected: () => values.indexOf(current),
    choices: () => values.map(value => ({label: t("editor.mathType." + value)})),
    commit() { if (!box.disabled && !box.readOnly) convert(); },
  });
  title.replaceChildren(trigger);
  return () => {
    dispose();
    if (trigger.parentElement === title) title.replaceChildren(...original);
  };
}
