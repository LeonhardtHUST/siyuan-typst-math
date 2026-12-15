import { phoneTouchMedia } from "../../editor/control-density.ts";
import { equationStyles } from "../equation-reference/row-labels.ts";
import { type TagType } from "./catalog.ts";
import { defaultFormat, formatTag, presets, type TagFormat } from "./template.ts";

type Engine = "typst" | "katex";

export type TemplateOptions = {
  engine: () => Engine;
  get: () => TagFormat;
  save: (next:TagFormat) => Promise<void>;
  render: (source:string, signal:AbortSignal) => Promise<Element | null>;
};

const css = `
[data-tag-template] {
  display:grid;grid-template-columns:minmax(0,1fr);gap:8px;min-width:0;
  padding-block:0 14px;margin-bottom:14px;border-bottom:1px solid var(--b3-border-color,#8884);
}
[data-tag-template] .tag-format-head,
[data-tag-template] .tag-format-preview,
[data-tag-template] .tag-format-insert {display:flex;align-items:center;gap:6px;flex-wrap:wrap}
[data-tag-template] .tag-format-head strong {font-weight:500}
[data-tag-template] .tag-format-head label {
  display:flex;gap:8px;align-items:center;min-width:0;margin-inline-start:auto;
  font-size:12px;color:var(--b3-theme-on-surface)}
[data-tag-template] .tag-format-head select.b3-select {width:auto;max-width:100%;font-size:13px;line-height:normal}
[data-tag-template] .tag-format-head small {color:var(--b3-theme-primary);background:var(--b3-theme-primary-lightest);padding:1px 6px;border-radius:4px}
[data-tag-template] .tag-format-presets {display:grid;grid-template-columns:repeat(6,minmax(0,1fr));gap:4px}
[data-tag-template] .b3-button {min-height:26px;height:auto;min-width:0;font:inherit;font-size:12px;padding:3px 7px}
[data-tag-template] :is(.tag-format-insert,.tag-format-presets) button {
  color:var(--b3-theme-on-background);white-space:normal;overflow-wrap:anywhere;line-height:1.4
}
[data-tag-template] .tag-format-presets button {
  padding:5px 2px;background:var(--b3-theme-surface,#8881);font:14px/1.35 var(--b3-font-family-editor,serif)
}
[data-tag-template] .tag-format-presets button:nth-child(n+4) {font-weight:700}
[data-tag-template] .tag-format-presets button:hover {background:var(--b3-list-hover,#8882)}
[data-tag-template] .tag-format-presets button[aria-pressed=true] {
  color:var(--b3-theme-primary);box-shadow:inset 0 0 0 1px currentColor;background:var(--b3-theme-primary-lightest)
}
[data-tag-template] .tag-format-insert {gap:2px}
[data-tag-template] .tag-format-insert span,[data-tag-template] .tag-format-preview > span {
  color:var(--b3-theme-on-surface);font-size:12px;margin-inline-end:4px
}
[data-tag-template] textarea.b3-text-field {
  width:100%;resize:vertical;box-sizing:border-box;min-height:40px;height:58px;padding:7px 9px;
  font:13px/1.55 var(--b3-font-family-code,monospace);overflow:auto
}
[data-tag-template] textarea[aria-invalid=true] {box-shadow:inset 0 0 0 1px var(--b3-theme-error)}
[data-tag-template] .tag-format-preview {
  flex-wrap:nowrap;min-height:34px;border-radius:6px;background:var(--b3-theme-surface,#8881);padding:2px 10px
}
[data-tag-template] .tag-format-preview output {
  min-width:0;flex:1;overflow:auto;white-space:nowrap;max-height:9em;overscroll-behavior:contain;
  font-family:var(--b3-font-family-editor,serif);font-size:15px;padding-block:4px
}
[data-tag-template] .tag-actions [role] {font-size:12px;flex:1;min-width:80px;overflow-wrap:anywhere}
[data-tag-template] .tag-actions [role=status] {color:var(--b3-theme-on-surface)}
[data-tag-template] :is(button,textarea,select):focus-visible {outline:2px solid var(--b3-theme-primary);outline-offset:1px}
@container (max-width:585px) {
  [data-tag-template] .tag-format-presets {grid-template-columns:repeat(3,minmax(0,1fr))}
  [data-tag-template] .tag-format-head label {margin-inline-start:0}
}
@container (max-width:350px) {
  [data-tag-template] .tag-format-head label {width:100%}
  [data-tag-template] .tag-format-head select.b3-select {flex:1}
}
@media ${phoneTouchMedia} {
  [data-tag-template] :is(button.b3-button,select.b3-select) {min-height:44px}
}
`;

export function createTagTemplateEditor(
  doc: Document, english: boolean, sample: () => TagType, options: TemplateOptions,
) {
  const tr = (zh:string, en:string) => english ? en : zh;
  const node = <K extends keyof HTMLElementTagNameMap>(tag:K, name = "", text = "") => {
    const item = doc.createElement(tag);
    if (name) item.className = name;
    if (text) item.textContent = text;
    return item;
  };
  const button = (action:string, title:string, primary = false) => {
    const item = node("button", primary ? "b3-button" : "b3-button b3-button--text", title);
    item.type = "button";
    item.dataset.templateAction = action;
    return item;
  };
  const section = node("div");
  section.setAttribute("data-tag-template", "");
  const heading = node("div", "tag-format-head");
  const caption = tr("全局标签模板", "Global tag template");
  const syntax = node("small");
  syntax.title = tr("使用全局渲染引擎。Typst 和 KaTeX 各自保存模板。", "Follows the global engine. Each engine has its own template.");
  const numbers = node("label", "", tr("编号格式", "Number format"));
  const select = node("select", "b3-select");
  select.name = "tag-style";
  const styles = ["auto", ...equationStyles] as const;
  const labels = english ? [
    "Tag defaults", "Continuous (1)", "Chapter (1.1)", "Headings (1.2.1)", "Roman ⅰ", "Roman Ⅰ", "Circled ①", "Letters A",
  ] : ["按标签规则", "全文数字 1", "按章 1.1", "按标题层级 1.2.1", "小写罗马数字 ⅰ", "大写罗马数字 Ⅰ", "带圈数字 ①", "大写字母 A"];
  const examples = {auto:"1.1", decimal:"1", chapter:"1.1", section:"1.2.1", roman:"ⅰ", "roman-upper":"Ⅰ", circled:"①", alphabetic:"A"};
  styles.forEach((style, index) => {
    const choice = node("option", "", labels[index]);
    choice.value = style;
    select.append(choice);
  });
  numbers.append(select);
  heading.append(node("strong", "", caption), syntax, numbers);
  const choices = node("div", "tag-format-presets");
  choices.setAttribute("role", "group");
  choices.setAttribute("aria-label", tr("模板预设", "Template presets"));
  const source = node("textarea", "b3-text-field b3-text-field--text");
  source.name = "tag-format";
  source.spellcheck = false;
  source.maxLength = 512;
  source.wrap = "off";
  source.setAttribute("data-typst-scroll", "");
  const insert = node("div", "tag-format-insert");
  insert.append(node("span", "", tr("插入", "Insert")));
  const preview = node("div", "tag-format-preview");
  const output = node("output");
  output.setAttribute("data-tag-preview", "");
  output.setAttribute("data-typst-scroll", "");
  output.setAttribute("aria-live", "polite");
  preview.append(node("span", "", tr("预览", "Preview")), output);
  const footer = node("div", "tag-actions");
  const message = node("span");
  const reset = button("reset", tr("恢复默认", "Restore default"));
  const retry = button("retry", tr("重试", "Retry"));
  const submit = button("save", tr("保存模板", "Save template"), true);
  footer.append(message, retry, reset, submit);
  section.append(node("style", "", css), heading, choices, source, insert, preview, footer);

  let engine = options.engine();
  const draft = {...options.get()};
  let pending: AbortController | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let ready = false;
  let saving = false;
  let visible = false;
  const selection = () => styles.find(value => value === select.value) ?? "auto";

  function report(text = "", error = false) {
    message.setAttribute("role", error ? "alert" : "status");
    message.textContent = text;
  }
  function stop() {
    clearTimeout(timer);
    pending?.abort();
    pending = undefined;
    output.removeAttribute("aria-busy");
    ready = false;
    submit.disabled = true;
  }

  const fields = {
    en:tr("英文全称", "Full English name"), short:tr("英文简称", "English abbreviation"),
    zh:tr("中文名", "Chinese name"), note:tr("备注", "Note"),
    number:tr("编号", "Number"), title:tr("小标题", "Title"),
  };
  const names = [fields.en, fields.short, fields.zh];
  const buttons = Array.from({length:6}, (_, index) => {
    const item = button("preset", "");
    const hint = names[index % 3];
    item.title = index < 3 ? hint : tr(hint + "加粗", "Bold " + hint.toLowerCase());
    item.setAttribute("aria-label", item.title);
    item.onclick = () => {
      source.value = presets(engine)[index];
      source.focus({preventScroll:true});
      source.setSelectionRange(source.value.length, source.value.length);
      update();
    };
    choices.append(item);
    return item;
  });
  for (const [key, title] of Object.entries(fields)) {
    const item = button("insert", title);
    const token = "{" + key + "}";
    item.title = token;
    item.dataset.templateKey = key;
    item.onmousedown = event => { if (event.button === 0) event.preventDefault(); };
    item.onclick = () => {
      source.focus({preventScroll:true});
      if (source.value.length - (source.selectionEnd - source.selectionStart) + token.length > source.maxLength) {
        report(tr("模板最多 512 个字符。请先删减内容。", "Shorten the template to fit the 512-character limit."), true);
        return;
      }
      source.setRangeText(token, source.selectionStart, source.selectionEnd, "end");
      update();
    };
    insert.append(item);
  }

  async function render() {
    stop();
    const tag = sample();
    const format = presets(engine);
    const number = examples[selection()];
    const labels = [tag.en, tag.short, tag.zh];
    buttons.forEach((item, i) => {
      item.textContent = labels[i % 3] + " " + number;
      item.setAttribute("aria-pressed", String(source.value === format[i]));
    });
    retry.hidden = true;
    report();
    let value: ReturnType<typeof formatTag>;
    try {
      const title = source.value.includes("{title}") ? tr("采样定理", "Sampling theorem") : "";
      value = formatTag(source.value, engine, tag, number, title, english);
      source.setAttribute("aria-invalid", "false");
    } catch {
      source.setAttribute("aria-invalid", "true");
      output.replaceChildren();
      report(tr("请检查模板中的占位符和括号。可用上方预设重新开始。",
        "Check placeholders and brackets. Choose a preset to start over."), true);
      return;
    }
    output.textContent = value.text;
    if (!section.isConnected || !visible) return;
    const job = pending = new AbortController();
    output.setAttribute("aria-busy", "true");
    let result: Element | null;
    try { result = await options.render(value.source, job.signal); }
    catch { result = null; }
    if (job.signal.aborted || !section.isConnected || engine !== options.engine()) return;
    output.removeAttribute("aria-busy");
    if (!result) {
      retry.hidden = false;
      report(tr(`${syntax.textContent} 无法渲染预览。请检查语法或重试。`,
        `Could not render the ${syntax.textContent} preview. Check the syntax or retry.`), true);
      return;
    }
    output.replaceChildren(result);
    ready = true;
    submit.disabled = saving;
  }

  function update(debounce = false) {
    draft[engine] = source.value;
    draft.style = selection();
    stop();
    if (debounce) timer = setTimeout(render, 100);
    else void render();
  }
  function refresh() {
    engine = options.engine();
    syntax.textContent = engine === "typst" ? "Typst" : "KaTeX";
    source.setAttribute("aria-label", caption + " (" + syntax.textContent + ")");
    source.value = draft[engine];
    select.value = draft.style;
    void render();
  }
  source.oninput = () => update(true);
  select.onchange = retry.onclick = () => update();
  reset.onclick = () => {
    const defaults = defaultFormat(english);
    source.value = defaults[engine];
    select.value = defaults.style;
    update();
  };
  submit.onclick = async () => {
    if (saving || !ready || engine !== options.engine()) return;
    const active = engine;
    saving = true;
    submit.disabled = true;
    section.inert = true;
    try {
      // Persist only this engine's draft. The other may still be invalid.
      await options.save({...options.get(), [active]:draft[active], style:draft.style});
      if (active === engine) report(tr("模板已保存", "Template saved"));
    } catch {
      if (active === engine) report(tr("未能保存模板。请检查思源连接后重试。", "Could not save the template. Check your SiYuan connection and retry."), true);
    } finally {
      saving = false;
      section.inert = false;
      submit.disabled = !ready;
    }
  };
  section.addEventListener("typst-tag-engine-change", refresh);
  const resize = doc.defaultView?.ResizeObserver;
  if (resize) new resize(() => {
    const shown = section.isConnected && section.getClientRects().length > 0;
    if (visible === shown) return;
    visible = shown;
    if (shown) refresh();
    else stop();
  }).observe(section);
  else visible = true;
  refresh();
  return {section, refresh};
}
