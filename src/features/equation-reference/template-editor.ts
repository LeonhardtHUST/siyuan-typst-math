import { phoneTouchMedia } from "../../editor/control-density.ts";
import { t } from "../../i18n/index.ts";
import { formatReference } from "./template.ts";

export const templateEditorCss = `
div.typst-ref-template {
  display:grid; gap:8px; grid-template-columns:minmax(0,1fr); min-width:0; width:100%;
  container-type:inline-size;
  color:var(--b3-theme-on-background,CanvasText); font-size:13px; line-height:1.5;
}
.typst-ref-template :is(.ref-heading,.ref-presets,.ref-insert,.ref-result) {
  display:flex; align-items:center; gap:4px; flex-wrap:wrap;
}
.typst-ref-template .ref-heading { justify-content:space-between; font-weight:500; }
.typst-ref-template button.b3-button {
  display:inline-flex; align-items:center; justify-content:center; box-sizing:border-box;
  min-width:28px; min-height:26px; height:auto; max-width:100%; padding:3px 7px;
  font-family:inherit; font-size:12px; font-weight:400;
  line-height:1.4; color:var(--b3-theme-on-surface,CanvasText); background:transparent;
  border:0; box-shadow:none; border-radius:5px; cursor:pointer; white-space:normal;
  overflow-wrap:anywhere;
}
.typst-ref-template .ref-heading button { color:var(--b3-theme-primary,Highlight); padding-inline:3px; }
.typst-ref-template .ref-heading button[aria-disabled=true] {
  color:var(--b3-theme-on-surface,GrayText); cursor:default;
}
.typst-ref-template .ref-presets {
  display:grid; grid-template-columns:repeat(4,minmax(0,1fr)); align-items:stretch;
}
@container (max-width:285px) {
  .typst-ref-template .ref-presets { grid-template-columns:repeat(2,minmax(0,1fr)); }
}
.typst-ref-template .ref-presets button {
  min-height:30px; font-size:13px; background:var(--b3-theme-surface,#8881);
}
.typst-ref-template button.b3-button:hover:not([aria-disabled=true]) { background:var(--b3-list-hover,#8882); }
.typst-ref-template button.b3-button[aria-pressed=true] {
  color:var(--b3-theme-primary,Highlight); box-shadow:inset 0 0 0 1px currentColor;
  background:var(--b3-theme-primary-lightest,#3975cf14);
}
.typst-ref-template input.b3-text-field {
  box-sizing:border-box; width:100%; min-width:0; height:34px; padding:5px 9px;
  border-radius:6px; background:var(--b3-theme-background,Canvas); color:inherit;
  border:1px solid var(--b3-border-color,#8885); font:400 13px/1.5 var(--b3-font-family-code,monospace);
}
.typst-ref-template :is(input,button):focus-visible {
  outline:2px solid var(--b3-theme-primary,Highlight); outline-offset:1px;
}
.typst-ref-template .ref-insert { gap:2px; }
.typst-ref-template .ref-insert button { min-width:24px; padding-inline:4px; }
.typst-ref-template :is(.ref-insert,.ref-result) > span {
  font-size:12px; margin-inline-end:5px; color:var(--b3-theme-on-surface,GrayText);
}
.typst-ref-template .ref-result {
  flex-wrap:nowrap; padding:8px 10px; border-radius:6px; background:var(--b3-theme-surface,#8881);
}
.typst-ref-template .ref-result > span { flex:none; }
.typst-ref-template output { font-family:"Typst Equation Numbers",var(--b3-font-family-editor,serif); min-width:0; white-space:pre-wrap; overflow-wrap:anywhere; font-size:15px; }
.typst-ref-template input[aria-invalid=true] { border-color:var(--b3-theme-error,#b3261e); }
.typst-ref-template [data-invalid] output { font-size:13px; color:var(--b3-theme-error,#b3261e); }
@media ${phoneTouchMedia} {
  .typst-ref-template button.b3-button { min-height:44px; min-width:44px; }
  .typst-ref-template input.b3-text-field { min-height:44px; font-size:16px; }
}
`;

type Options = {
  value: string;
  number: string;
  label: string;
  reset: string;
  onChange: (value: string) => void;
  local?: boolean;
};

let sequence = 0;
export function createTemplateEditor(document: Document, options: Options) {
  const element = document.createElement("div");
  element.className = "typst-ref-template";
  const group = (name: string) => {
    const row = document.createElement("div");
    row.className = "ref-" + name;
    element.append(row);
    return row;
  };
  const heading = group("heading");
  const title = document.createElement("label");
  title.textContent = t("refTemplate.title");
  heading.append(title);
  const presets = group("presets");
  presets.setAttribute("role", "group");
  presets.setAttribute("aria-label", t("refTemplate.presets"));
  const input = document.createElement("input");
  input.type = "text";
  input.className = "b3-text-field";
  input.id = "typst-ref-template-" + ++sequence;
  input.spellcheck = false;
  input.autocomplete = "off";
  title.htmlFor = input.id;
  element.append(input);
  const insert = group("insert");
  insert.setAttribute("role", "group");
  insert.setAttribute("aria-label", t("refTemplate.insert"));
  const result = group("result");
  const output = document.createElement("output");
  output.id = input.id + "-preview";
  output.setAttribute("aria-live", "polite");
  input.setAttribute("aria-describedby", output.id);
  for (const [row, text] of [[insert,t("refTemplate.insert")], [result,t("refTemplate.preview")]] as const) {
    const caption = document.createElement("span");
    caption.textContent = text;
    row.append(caption);
  }
  result.append(output);

  const button = (row: HTMLElement, text: string, run: () => void, hint = text) => {
    const control = document.createElement("button");
    control.type = "button";
    control.className = "b3-button b3-button--text";
    control.textContent = text;
    control.title = hint;
    control.setAttribute("aria-label", hint);
    // Keep the selected part of the template visible while clicking an insertion.
    control.onmousedown = event => { if (event.button === 0) event.preventDefault(); };
    control.onclick = run;
    row.append(control);
    return control;
  };
  const focus = () => input.focus({preventScroll:true});
  const reset = button(heading, "", () => {
    if (reset.getAttribute("aria-disabled") === "true") return;
    const value = options.local ? "" : options.reset;
    setValue(value);
    options.onChange(value);
  });
  const choices = ["式 {number}", "公式 {number}", "{number}", "Eq. {number}"].map(value => {
    const example = formatReference(value, options.number, options.label) ?? value;
    const item = button(presets, example, () => {
      setValue(value);
      options.onChange(value);
    });
    return { value, item };
  });

  function refresh(inherited: boolean) {
    const value = input.value;
    const formatted = formatReference(value, options.number, options.label);
    input.setAttribute("aria-invalid", String(formatted === null));
    if (formatted === null) result.setAttribute("data-invalid","");
    else result.removeAttribute("data-invalid");
    output.textContent = formatted ?? t(value.length > 120 ? "refTemplate.limit" : "refTemplate.invalid");
    for (const { value: preset, item } of choices) item.setAttribute("aria-pressed", String(preset === value));
    const caption = t(!options.local ? "refTemplate.reset" : inherited ? "refTemplate.inherited" : "refTemplate.follow");
    reset.textContent = reset.title = caption;
    reset.setAttribute("aria-label", caption);
    reset.setAttribute("aria-disabled", String(options.local ? inherited : value === options.reset));
  }
  function setValue(value: string) {
    const inherited = !!options.local && value === "";
    input.value = inherited ? options.reset : value;
    refresh(inherited);
  }
  function change() {
    refresh(false);
    // An empty local value is reserved for the explicit 'use global setting' action.
    options.onChange(options.local && !input.value ? " " : input.value);
  }
  input.oninput = change;
  function replace(text: string, wrap = false) {
    let start = input.selectionStart ?? input.value.length;
    let end = input.selectionEnd ?? start;
    if (start === end && (text === "{number}" || text === "{value}")) {
      // Switch the existing number field in place, avoiding an invalid second number.
      const current = /\{(?:number|value)\}/.exec(input.value);
      if (current) { start = current.index; end = start + current[0].length; }
    }
    const replacement = wrap ? text[0] + input.value.slice(start, end) + text[1] : text;
    input.setRangeText(replacement, start, end, "end");
    if (wrap) input.setSelectionRange(start + 1, end + 1);
    focus();
    change();
  }
  for (const [value, key, icon] of [
    ["{number}", "number", "(1)"], ["{value}", "value", "1"], ["{label}", "label"],
    [" ", "space"], ["\u00a0", "nbsp"],
  ]) {
    const hint = t("refTemplate." + key);
    button(insert, icon ?? hint, () => replace(value), hint).setAttribute("data-insert", value);
  }
  for (const pair of ["()", "[]"]) {
    button(insert, pair[0] + " " + pair[1], () => replace(pair, true), t("refTemplate.wrap", {pair})).setAttribute("data-wrap", pair);
  }
  setValue(options.value);
  return { element, setValue, focus };
}
