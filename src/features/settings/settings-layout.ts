import { phoneTouchMedia } from "../../editor/control-density.ts";
/** Normalize SiYuan controls in place. Keep their values and event handlers
 * when switching categories, searching or reopening the settings dialog. */
import { currentLocale } from "../../i18n/index.ts";

export const typstSettingsControlClass = "typst-settings-control";
export const typstSettingsNativeClass = "typst-settings-native";
export const typstSettingsLeafClass = "typst-settings-leaf";

const textInputTypes = new Set(["text", "search", "url", "number", "password", "email", "tel"]);

const addClasses = (element: Element, ...classes: string[]): void => {
  for (const name of classes) {
    if (element.classList) element.classList.add(name);
    else element.setAttribute("class", [element.getAttribute("class") ?? "", name].join(" ").trim());
  }
};

const hasB3Button = (element: Element): boolean =>
  typeof element.classList?.contains === "function" && element.classList.contains("b3-button") ||
  (typeof element.getAttribute("class") === "string" &&
    /(^|\s)b3-button(\s|$)/.test(element.getAttribute("class") ?? ""));

/**
 * 递归补齐 b3 控件类；已经是 b3 组件的元素不重复加。
 * 只处理表单控件，不碰文本/状态节点。
 */
export function applySettingsControlClasses(root: ParentNode): void {
  const query = (selector: string): Element[] => {
    try {
      return Array.from(root.querySelectorAll?.(selector) ?? []);
    } catch {
      return [];
    }
  };
  for (const button of query("button")) {
    if (!hasB3Button(button)) addClasses(button, "b3-button", "b3-button--outline");
  }
  for (const select of query("select")) addClasses(select, "b3-select");
  for (const textarea of query("textarea")) addClasses(textarea, "b3-text-field", "b3-text-field--text");
  for (const input of query("input")) {
    const type = (input.getAttribute("type") ?? "text").toLowerCase();
    if (type === "file") {
      addClasses(input, typstSettingsNativeClass);
      continue;
    }
    if (textInputTypes.has(type)) addClasses(input, "b3-text-field", "b3-text-field--text");
  }
}

const leafControls = new Set(["INPUT", "TEXTAREA", "SELECT", "BUTTON"]);

/** 给单个控件补 b3 类（根元素自身也要处理，querySelectorAll 不含根）。 */
function applyControlClass(element: Element): void {
  const tag = element.tagName?.toUpperCase?.() ?? "";
  if (tag === "BUTTON") {
    if (!hasB3Button(element)) addClasses(element, "b3-button", "b3-button--outline");
    return;
  }
  if (tag === "SELECT") {
    addClasses(element, "b3-select");
    return;
  }
  if (tag === "TEXTAREA") {
    addClasses(element, "b3-text-field", "b3-text-field--text");
    return;
  }
  if (tag === "INPUT") {
    const type = (element.getAttribute("type") ?? "text").toLowerCase();
    if (type === "file") addClasses(element, typstSettingsNativeClass);
    else if (textInputTypes.has(type)) addClasses(element, "b3-text-field", "b3-text-field--text");
  }
}

/**
 * 就地归一一个 actionElement：容器加布局类并递归补控件类；**叶控件**只补 b3 类，
 * 不加 flex/宽度容器类（否则会给 textarea/select 套上 display:flex 破坏宿主布局）。
 * 返回同一个元素（不包 wrapper），保持宿主 `addItem` 与既有测试的引用不变。
 */
export function prepareSettingsActionElement<T extends HTMLElement>(element: T): T {
  if (leafControls.has(element.tagName?.toUpperCase?.() ?? "")) {
    addClasses(element, typstSettingsLeafClass);
    applyControlClass(element);
    return element;
  }
  addClasses(element, typstSettingsControlClass);
  applySettingsControlClasses(element);
  return element;
}

type NavigationItem = {
  element: HTMLElement;
  group: string;
  category: string;
  title: string;
  description: string;
};

const searchable = (text: string) => text.normalize("NFKC").toLowerCase();

/** Match all query terms across category, heading, description and control labels. */
export function matchesSetting(query: string, text: string): boolean {
  const indexed = searchable(text);
  return searchable(query).trim().split(/\s+/).every(term => indexed.includes(term));
}

// Only format literal keys and formula syntax. Descriptions come from the
// existing host row and stay plain text for searching and screen readers.
const settingToken = /(custom-(?:typstmath|katexmath)=1|\\t(?:raw)?\{\}|\$\$|￥￥|(?:Ctrl\+|Shift\+|Alt\+)+(?:[A-Z]\b|Tab|Enter)|\b(?:Backspace|Enter|Tab|Ctrl|Esc)\b|⌘(?:\+Z)?)/g;
let nextToggleId = 0;

function formatSettingDescription(doc: Document, row: HTMLElement): void {
  const description = row.querySelector<HTMLElement>(".b3-label__text");
  if (!description || description.childElementCount) return;
  const parts = (description.textContent ?? "").split(settingToken);
  const checkbox = row.querySelector<HTMLInputElement>(".typst-settings-control > input[type=checkbox]:first-child");
  const label = checkbox ? doc.createElement("label") : null;
  const content = label ?? description;
  if (label && checkbox) {
    checkbox.id ||= "typst-setting-toggle-" + (++nextToggleId);
    label.htmlFor = checkbox.id;
    description.replaceChildren(label);
  }
  if (!label && parts.length === 1) return;
  content.replaceChildren(...parts.map((part, index) => {
    if (index % 2 === 0) return part;
    const code = doc.createElement("code");
    code.textContent = part;
    return code;
  }));
}

/**
 * SiYuan builds new rows synchronously on each Setting.open(), reusing our controls.
 * Resolve rows from registered elements only. Leave an unfamiliar dialog untouched.
 */
export function createSettingsNavigation(doc: Document) {
  const items: NavigationItem[] = [];
  let unmount: (() => void) | undefined;
  const dispose = () => {
    unmount?.();
    unmount = undefined;
  };
  const register = (element: HTMLElement, group: string, title: string, description: string, category = "") => {
    items.push({ element, group, title, description, category });
  };
  function mount() {
    dispose();
    const content = items[0]?.element.closest?.<HTMLElement>(".b3-dialog__content");
    if (!content) return;
    const categories = new Map(items.map(item => [item.group, item.category]));
    const entries: Array<{ row: HTMLElement; group: string; text: string }> = [];
    for (const item of items) {
      const row = item.element.closest<HTMLElement>(".b3-label.config-item");
      if (!row || row.parentElement !== content) return;
      // Include compound controls (e.g. hover and Ctrl), never textarea/input values.
      const labels = Array.from(item.element.querySelectorAll("label, summary, button, option, [aria-label], [placeholder]"),
        el => el.getAttribute("aria-label") ?? el.getAttribute("placeholder") ?? el.textContent);
      const text = [item.category, item.group, item.title, item.description, ...labels].join(" ");
      entries.push({ row, group: item.group, text });
    }
    if (new Set(entries.map(item => item.row)).size !== content.childElementCount) return;

    for (const { row } of entries) formatSettingDescription(doc, row);

    const zh = currentLocale() === "zh_CN";
    const all = zh ? "全部设置" : "All settings";
    const name = zh ? "设置分类" : "Categories";
    const root = doc.createElement("div");
    root.className = "typst-settings-browser";
    const rail = doc.createElement("nav");
    rail.setAttribute("aria-label", name);
    const search = doc.createElement("input");
    search.type = "search";
    search.placeholder = zh ? "搜索设置" : "Search settings";
    search.setAttribute("aria-label", search.placeholder);
    search.className = "b3-text-field";
    const toolbar = doc.createElement("div");
    toolbar.className = "typst-settings-search";
    const result = doc.createElement("span");
    result.setAttribute("role", "status");
    toolbar.append(search, result);
    const list = doc.createElement("div");
    const select = doc.createElement("select");
    select.className = "b3-select";
    select.setAttribute("aria-label", name);
    rail.append(list, select);
    const pane = doc.createElement("div");
    pane.className = "typst-settings-pages";
    const empty = doc.createElement("p");
    empty.setAttribute("role", "status");
    empty.textContent = zh ? "没有找到匹配的设置" : "No matching settings";
    pane.append(empty);
    root.append(toolbar, rail, pane);

    const branches = new Map<string, HTMLDetailsElement>();
    const names = [...new Set(categories.values())].flatMap(category =>
      [...categories.keys()].filter(group => categories.get(group) === category));
    let selected = names[0];
    const sections = names.map(group => {
      const section = doc.createElement("section");
      const heading = doc.createElement("h3");
      heading.textContent = group;
      section.append(heading);
      const members = entries.filter(entry => entry.group === group);
      section.append(...members.map(entry => entry.row));
      pane.append(section);
      return { group, section, members };
    });
    const choices = ["", ...names].map(group => {
      const button = doc.createElement("button");
      button.type = "button";
      const count = doc.createElement("span");
      button.append(group || all, count);
      button.onclick = () => choose(group);
      const category = categories.get(group);
      if (category) {
        let branch = branches.get(category);
        if (!branch) {
          branch = doc.createElement("details");
          const summary = doc.createElement("summary");
          summary.textContent = category;
          branch.open = true;
          branch.append(summary);
          branches.set(category, branch);
          list.append(branch);
        }
        branch.append(button);
      } else list.append(button);
      const option = doc.createElement("option");
      option.value = group;
      select.append(option);
      return { button, option, count, group };
    });
    function choose(group: string) {
      selected = group;
      const branch = branches.get(categories.get(group) ?? "");
      if (branch) branch.open = true;
      render();
    }
    function render() {
      const counts = new Map<string, number>();
      let total = 0;
      for (const { group, section, members } of sections) {
        let found = 0;
        for (const member of members) {
          const visible = matchesSetting(search.value, member.text);
          member.row.classList.toggle("typst-settings-filtered", !visible);
          if (visible) found++;
        }
        counts.set(group, found);
        total += found;
        section.hidden = !found || Boolean(selected && group !== selected);
      }
      const filtering = Boolean(search.value.trim());
      result.textContent = filtering && total ? (zh ? `${total} 项设置` : `${total} ${total === 1 ? "setting" : "settings"}`) : "";
      empty.hidden = total > 0;
      for (const { button, option, count, group } of choices) {
        const n = counts.get(group) ?? total;
        button.disabled = option.disabled = group !== "" && n === 0;
        button.setAttribute("aria-pressed", String(group === selected));
        count.textContent = filtering ? String(n) : "";
        option.textContent = (group || all) + " (" + n + ")";
      }
      select.value = selected;
      pane.scrollTop = 0;
    }
    search.oninput = () => {
      if (search.value.trim()) for (const branch of branches.values()) branch.open = true;
      choose("");
    };
    search.onkeydown = event => {
      if (event.key === "Escape" && search.value && !event.isComposing) {
        event.preventDefault();
        event.stopPropagation();
        search.value = "";
        choose("");
      }
    };
    select.onchange = () => choose(select.value);
    content.classList.add("typst-settings-host");
    content.append(root);
    unmount = () => {
      for (const { row } of entries) {
        row.classList.remove("typst-settings-filtered");
        if (root.contains(row)) content.append(row);
      }
      root.remove();
      content.classList.remove("typst-settings-host");
    };
    render();
  }
  return { register, mount, dispose };
}

/** 注入到插件样式表；`:has()` 只在 Chromium 系（思源桌面/浏览器）生效，降级不影响功能。 */
export const typstSettingsStyles = `
.${typstSettingsControlClass} {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
  width: 100%;
  max-width: 100%;
  min-width: 0;
  box-sizing: border-box;
  font-family: var(--typst-math-ui-font, var(--b3-font-family, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif));
}
.b3-label:has(.${typstSettingsControlClass}) { font-family: var(--typst-math-ui-font, var(--b3-font-family, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif)); }
/* 插件条目用更紧凑的上下留白，避免 section 尾部出现一块空高。 */
.b3-label.config-item:has(.${typstSettingsControlClass}) {
  padding-top: 10px;
  padding-bottom: 10px;
}
.${typstSettingsControlClass} textarea,
.${typstSettingsControlClass} pre,
.${typstSettingsControlClass} .typst-settings-mono {
  font-family: var(--typst-math-mono, var(--b3-font-family-code, "SFMono-Regular", Consolas, monospace));
}
.${typstSettingsControlClass} > * { min-width: 0; max-width: 100%; }
.${typstSettingsControlClass} > .b3-button { flex: 0 0 auto; white-space: normal; overflow-wrap: anywhere; height: auto; }
.${typstSettingsControlClass} > select.b3-select,
.${typstSettingsControlClass} > input.b3-text-field,
.${typstSettingsControlClass} > textarea.b3-text-field { max-width: min(420px, 100%); }
.${typstSettingsControlClass} > pre { white-space: pre-wrap; word-break: break-word; }
.${typstSettingsControlClass} > .${typstSettingsNativeClass} {
  box-sizing: border-box;
  max-width: 100%;
  padding: 4px 6px;
  border: 1px solid var(--b3-border-color, #d0d3d8);
  border-radius: var(--b3-border-radius, 4px);
  background: var(--b3-theme-surface, #fff);
  color: var(--b3-theme-on-surface, #333);
}
/* 宿主的两种放置方式：actionElement 自身带 fn__size200，或它被包在 fn__size200 里。 */
.fn__size200.${typstSettingsControlClass},
.fn__size200:has(> .${typstSettingsControlClass}) { width: 100% !important; flex: 1 1 100%; }
.${typstSettingsLeafClass} { max-width: 100%; box-sizing: border-box; }
select.${typstSettingsLeafClass}, textarea.${typstSettingsLeafClass} { min-width: 0; }
.b3-label:has(.${typstSettingsControlClass}) { flex-wrap: wrap; row-gap: 4px; }
.b3-label:has(.${typstSettingsControlClass}) > .b3-label__text { max-width: 100%; }
@media (max-width: 720px) {
  .${typstSettingsControlClass} { flex-direction: column; align-items: stretch; }
  .${typstSettingsControlClass} > .b3-button { width: 100%; }
}
.b3-dialog__content.typst-settings-host {
  container: typst-settings / inline-size;
  padding: 0;
  overflow: hidden;
  min-height: 0;
  word-break: normal;
}
.typst-settings-browser {
  --settings-accent: var(--b3-theme-primary, #3575f0);
  --settings-line: var(--b3-border-color, #80808040);
  --settings-hover: var(--b3-list-hover, #80808016);
  --settings-muted: var(--b3-theme-on-surface, #777);
  display: grid;
  grid-template-columns: clamp(180px, 23%, 224px) minmax(0, 1fr);
  grid-template-rows: auto minmax(0, 1fr);
  height: 100%;
  background: var(--b3-theme-background);
  color: var(--b3-theme-on-background);
  font: 14px/1.5 var(--typst-math-ui-font, var(--b3-font-family, sans-serif));
}
.typst-settings-search {
  grid-column: 1 / -1;
  display: flex;
  align-items: center;
  gap: 10px;
  margin: 16px 22px;
  padding: 0 10px;
  border-radius: 5px;
  border: 1px solid var(--settings-line);
  background: var(--b3-theme-surface);
}
.typst-settings-search:focus-within {
  border-color: var(--settings-accent);
  outline: 1px solid var(--settings-accent);
}
.typst-settings-browser > nav :is(summary,button,select):focus-visible,
.typst-settings-pages :is(summary,button,select,input,textarea):focus-visible {
  outline: 2px solid var(--settings-accent);
  outline-offset: 1px;
  scroll-margin-block: 8px;
}
.typst-settings-search::before {
  content: "";
  width: 16px;
  height: 16px;
  flex: none;
  background: var(--settings-muted);
  mask: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 20 20' fill='none' stroke='black' stroke-width='1.8'%3E%3Ccircle cx='8.5' cy='8.5' r='6'/%3E%3Cpath d='M13 13l5 5'/%3E%3C/svg%3E") center / contain no-repeat;
}
.typst-settings-search input.b3-text-field {
  flex: 1;
  min-width: 0;
  height: 34px;
  padding: 0;
  border: 0;
  background: transparent;
  box-shadow: none !important;
  font: inherit;
  outline: none;
}
.typst-settings-search span { font-size: 12px; color: var(--settings-muted); }
.typst-settings-browser > nav {
  min-height: 0;
  padding: 0 12px 16px;
  border-inline-end: 1px solid var(--settings-line);
  overflow-y: auto;
}
.typst-settings-browser > nav > select { display: none; }
.typst-settings-browser > nav :is(button,summary) {
  display: flex;
  align-items: center;
  width: 100%;
  box-sizing: border-box;
  gap: 7px;
  margin: 1px 0;
  padding: 5px 10px;
  border: 0;
  border-radius: 4px;
  cursor: pointer;
  font: inherit;
  text-align: start;
  color: inherit;
  background: transparent;
  overflow-wrap: anywhere;
}
.typst-settings-browser > nav summary { margin-top: 6px; font-weight: 600; }
.typst-settings-browser > nav summary::before {
  content: "";
  width: 6px;
  height: 6px;
  border-right: 1.5px solid currentColor;
  border-bottom: 1.5px solid currentColor;
  transform: rotate(-45deg);
  margin-inline-end: 3px;
}
.typst-settings-browser > nav details[open] summary::before { transform: translateY(-2px) rotate(45deg); }
.typst-settings-browser > nav button { justify-content: space-between; padding-inline-start: 27px; }
.typst-settings-browser > nav details button { padding-inline-start: 36px; }
.typst-settings-browser > nav button > span { font-size: 12px; font-variant-numeric: tabular-nums; }
.typst-settings-browser > nav button:disabled { cursor: default; opacity: .45; }
.typst-settings-browser > nav :is(button:enabled, summary):hover { background: var(--settings-hover); }
.typst-settings-browser > nav button[aria-pressed="true"] {
  color: var(--b3-theme-on-background);
  box-shadow: inset 3px 0 var(--settings-accent);
  background: var(--b3-theme-primary-lightest, #4285cc18);
  font-weight: 600;
}
.typst-toolbar-settings {
  --toolbar-line: var(--b3-border-color, #80808040);
  --toolbar-accent: var(--b3-theme-primary, #3575f0);
}
.typst-toolbar-settings > div { box-sizing: border-box; width: 100%; }
.typst-toolbar-preview, .typst-toolbar-settings [data-toolbar-list] {
  border: 1px solid var(--toolbar-line);
  border-radius: 10px;
  background: var(--b3-theme-background);
}
.typst-toolbar-preview {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 8px 10px;
}
.typst-toolbar-preview > div {
  display: flex;
  gap: 4px;
  overflow-x: auto;
  overscroll-behavior-x: contain;
}
.typst-toolbar-symbol {
  display: inline-grid;
  place-items: center;
  flex: 0 0 24px;
  height: 24px;
  font-size: 18px;
  font-weight: 600;
}
.typst-toolbar-symbol svg { width: 16px; height: 16px; fill: currentColor; }
.typst-toolbar-preview > .typst-toolbar-symbol {
  margin-inline-start: auto;
  background: var(--b3-theme-background);
}
.typst-toolbar-heading {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  min-height: 32px;
  margin: 4px 0;
}
.typst-toolbar-settings [data-toolbar-item] {
  display: flex;
  align-items: center;
  min-height: 38px;
  gap: 6px;
  padding: 1px 8px;
}
.typst-toolbar-settings [data-toolbar-item] + [data-toolbar-item] { border-top: 1px solid var(--toolbar-line); }
.typst-toolbar-settings [data-toolbar-item]:hover { background: var(--b3-list-hover, #80808016); }
.typst-toolbar-settings .typst-toolbar-label { flex: 1; min-width: 0; }
.typst-toolbar-settings [data-toolbar-item] .b3-button {
  flex: 0 0 28px;
  height: 28px;
  min-width: 0;
  padding: 0;
  border-radius: 50%;
  font: 18px/1 sans-serif;
}
.typst-toolbar-settings [data-toolbar-action="add"] { color: var(--b3-theme-success, #228551); }
.typst-toolbar-settings [data-toolbar-action="remove"] { color: var(--b3-theme-error, #ca3f3f); }
.typst-toolbar-settings [data-toolbar-item] :is([data-toolbar-action="add"], [data-toolbar-action="remove"]) {
  background: color-mix(in srgb, currentColor 12%, transparent);
}
.typst-toolbar-settings [data-toolbar-item] .b3-button:focus-visible { outline: 2px solid var(--toolbar-accent); }
.typst-toolbar-settings [data-toolbar-item] .b3-button:disabled { opacity: .28; }
.typst-toolbar-settings [data-toolbar-list] p { color: var(--b3-theme-on-surface); margin: 12px; }
.typst-toolbar-grip {
  width: 16px;
  height: 14px;
  margin-inline: 4px;
  background: repeating-linear-gradient(currentColor 0 2px, transparent 2px 6px);
  opacity: .55;
  cursor: grab;
}
.typst-toolbar-settings [data-drop="before"] { box-shadow: inset 0 2px var(--toolbar-accent); }
.typst-toolbar-settings [data-drop="after"] { box-shadow: inset 0 -2px var(--toolbar-accent); }
@media ${phoneTouchMedia} {
  .typst-settings-browser > nav :is(button,summary,select) { min-height: 44px; }
  .typst-toolbar-settings [data-toolbar-item] .b3-button {
    flex-basis: 44px;
    height: 44px;
    box-sizing: border-box;
  }
  .typst-toolbar-settings [data-toolbar-item] { min-height: 48px; }
  .typst-toolbar-grip { display: none; }
}
@media (max-width: 480px) {
  .typst-toolbar-settings [data-toolbar-item] { gap: 2px; padding-inline: 4px; }
  .typst-toolbar-settings .typst-toolbar-label { font-size: 14px; }
  .typst-toolbar-grip { display: none; }
}
.typst-settings-pages {
  overflow: auto;
  overscroll-behavior: contain;
  overflow-wrap: anywhere;
  padding: 0 22px 20px 16px;
}
.typst-settings-pages h3 { font-size: 21px; font-weight: 650; margin: 0 14px 6px; line-height: 1.55; }
.typst-settings-pages section:not([hidden]) ~ section h3 { margin-top: 18px; }
.typst-settings-pages .b3-label.config-item {
  display: block;
  margin: 1px 0;
  padding: 13px 14px;
  border: none;
  border-radius: 6px;
  font: inherit;
  box-sizing: border-box;
}
.typst-settings-pages .config-item:hover,
.typst-settings-pages .config-item:focus-within { background: var(--settings-hover); }
.typst-settings-pages .config-item:focus-within { box-shadow: inset 0 0 0 1px var(--settings-accent); }
.typst-settings-pages .config-item .config-name { font-size: 15px; font-weight: 600; line-height: 1.5; }
.typst-settings-pages .config-item .b3-label__text {
  font-size: 14px;
  line-height: 1.6;
  margin: 4px 0 0;
  color: var(--settings-muted);
  color: color-mix(in srgb, var(--settings-muted) 80%, var(--b3-theme-on-background));
  white-space: normal;
  text-align: start;
  overflow-wrap: anywhere;
}
.typst-settings-pages .b3-label__text label { cursor: pointer; }
.typst-settings-pages .b3-label__text code {
  padding: 1px 4px;
  border-radius: 3px;
  color: inherit;
  background: color-mix(in srgb, currentColor 10%, transparent);
  font: 0.92em var(--b3-font-family-code, monospace);
  overflow-wrap: anywhere;
}
.typst-settings-pages .config-item .fn__hr { height: 8px; margin: 0; }
.typst-settings-pages .config-item > .fn__block { min-width: 0; max-width: 100%; }
.typst-settings-pages [role=status]:empty,
.typst-settings-pages > section[hidden],
.typst-settings-pages .typst-settings-filtered { display: none !important; }
.typst-settings-pages :is(input,select,textarea,button,details,label,pre) { box-sizing: border-box; max-width: 100%; }
.typst-settings-pages :is(select.typst-settings-leaf, .typst-settings-control > select.b3-select) {
  width: min(340px, 100%);
  min-width: 0;
  height: 32px;
  font-size: 14px;
}
.typst-settings-pages .config-item :is(input,textarea).b3-text-field:not(:focus) {
  box-shadow: inset 0 0 0 1px var(--settings-line);
}
.typst-settings-pages .typst-settings-control label { flex-wrap: wrap; }
.typst-settings-pages input[type=checkbox] {
  margin: 0;
  width: 16px;
  height: 16px;
  accent-color: var(--settings-accent);
  cursor: pointer;
  order: -1;
}
.typst-settings-pages .typst-settings-control > [role=status] { flex-basis: 100%; }
/* A standalone checkbox shares the description line. Compound controls keep their labels. */
.typst-settings-pages .config-item > .fn__block:has(> .typst-settings-control > input[type=checkbox]:first-child) {
  display: grid;
  grid-template-columns: 16px minmax(0, 1fr);
  column-gap: 8px;
  align-items: start;
}
.typst-settings-pages .config-item .typst-settings-control:has(> input[type=checkbox]:first-child) { display: contents; }
.typst-settings-pages .config-item .typst-settings-control > input[type=checkbox]:first-child { grid-area: 2 / 1; margin-top: 7px; }
.typst-settings-pages .config-item .config-name,
.typst-settings-pages .config-item [role=status] { grid-column: 1 / -1; }
.typst-settings-pages .config-item .b3-label__text { grid-column: 2; }
.typst-settings-pages .config-item .fn__hr:has(+ .typst-settings-control > input[type=checkbox]:first-child) { display: none; }
.typst-settings-pages details { width: 100%; }
.typst-settings-pages summary { cursor: pointer; }
@container typst-settings (max-width: 640px) {
  .typst-settings-browser { grid-template-columns: minmax(0, 1fr); grid-template-rows: auto auto minmax(0, 1fr); }
  .typst-settings-search { margin: 10px 12px 8px; }
  .typst-settings-browser > nav { padding: 0 12px 8px; border: 0; }
  .typst-settings-browser > nav > div { display: none; }
  /* Restore the browser's select layout (inline-flex for base-select). */
  .typst-settings-browser > nav > select { display: revert; width: 100%; }
  .typst-settings-pages { padding-inline: 4px; }
  .typst-settings-pages h3 { font-size: 18px; margin: 6px 8px; }
  .typst-settings-pages .b3-label.config-item { padding: 10px 8px; }
  .typst-settings-pages .typst-settings-control { flex-direction: column; align-items: stretch; }
}
`;
