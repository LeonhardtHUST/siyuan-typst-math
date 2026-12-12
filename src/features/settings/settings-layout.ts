/**
 * 设置面板的统一布局与思源风格控件（用户需求 #8）。
 *
 * 宿主的 `Setting.addItem` 会把 `actionElement` 放进 `.b3-label` 的右侧列
 * （通常带 `fn__size200`）。历史实现直接塞原生 `<input>`/`<button>`，导致：
 * - 原生控件与 `b3-*` 组件混用，视觉不一致；
 * - 多个按钮/输入并排时被压扁、溢出；
 * - 窄窗口（900/600/360）下固定 200px 列与说明文字互相挤压。
 *
 * 本模块只做**样式与结构归一**，不改任何设置行为：
 * - `typst-settings-control` 作为 actionElement 自身的 flex 容器（不额外包一层，
 *   避免改变宿主/测试对 actionElement 的引用）；
 * - 控件按标签补 `b3-button` / `b3-select` / `b3-text-field`；
 * - 文件选择等无法完全 b3 化的原生控件放入 `typst-settings-native` 容器样式；
 * - `:has()` 只命中包含本插件控件的行，不影响其它插件或宿主设置。
 */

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
  title: string;
  description: string;
};

const searchable = (text: string) => text.normalize("NFKC").toLowerCase();

/** Match all query terms across category, heading, description and control labels. */
export function matchesSetting(query: string, text: string): boolean {
  const indexed = searchable(text);
  return searchable(query).trim().split(/\s+/).every(term => indexed.includes(term));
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
  const register = (element: HTMLElement, group: string, title: string, description: string) => {
    items.push({ element, group, title, description });
  };
  function mount() {
    dispose();
    const content = items[0]?.element.closest?.<HTMLElement>(".b3-dialog__content");
    if (!content) return;
    const entries: Array<{ row: HTMLElement; group: string; text: string }> = [];
    for (const item of items) {
      const row = item.element.closest<HTMLElement>(".b3-label.config-item");
      if (!row || row.parentElement !== content) return;
      // Include compound controls (e.g. hover and Ctrl), never textarea/input values.
      const labels = Array.from(item.element.querySelectorAll("label, summary, button, [aria-label], [placeholder]"),
        el => el.getAttribute("aria-label") ?? el.getAttribute("placeholder") ?? el.textContent);
      const text = [item.group, item.title, item.description, ...labels].join(" ");
      entries.push({ row, group: item.group, text });
    }
    if (new Set(entries.map(item => item.row)).size !== content.childElementCount) return;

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
    const list = doc.createElement("div");
    const select = doc.createElement("select");
    select.className = "b3-select";
    select.setAttribute("aria-label", name);
    rail.append(search, list, select);
    const pane = doc.createElement("div");
    pane.className = "typst-settings-pages";
    const empty = doc.createElement("p");
    empty.setAttribute("role", "status");
    empty.textContent = zh ? "没有找到匹配的设置" : "No matching settings";
    pane.append(empty);
    root.append(rail, pane);

    const names = [...new Set(entries.map(item => item.group))];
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
      list.append(button);
      const option = doc.createElement("option");
      option.value = group;
      select.append(option);
      return { button, option, count, group };
    });
    function choose(group: string) {
      selected = group;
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
      empty.hidden = total > 0;
      for (const { button, option, count, group } of choices) {
        const n = counts.get(group) ?? total;
        button.disabled = option.disabled = group !== "" && n === 0;
        button.setAttribute("aria-pressed", String(group === selected));
        count.textContent = String(n);
        option.textContent = (group || all) + " (" + n + ")";
      }
      select.value = selected;
      pane.scrollTop = 0;
    }
    search.oninput = () => choose("");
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
.${typstSettingsControlClass} > .b3-button { flex: 0 0 auto; white-space: nowrap; }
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
  display: grid;
  grid-template-columns: clamp(164px, 24%, 216px) minmax(0, 1fr);
  grid-template-rows: minmax(0, 1fr);
  height: 100%;
  font-family: var(--typst-math-ui-font, var(--b3-font-family, sans-serif));
}
.typst-settings-browser > nav {
  display: flex;
  flex-direction: column;
  gap: 12px;
  min-height: 0;
  padding: 14px 10px;
  border-inline-end: 1px solid var(--b3-border-color);
  background-color: var(--b3-theme-surface);
}
.typst-settings-browser > nav > div { overflow: auto; }
.typst-settings-browser > nav > select { display: none; }
.typst-settings-browser > nav > :is(select,input) { width: 100%; min-width: 0; box-sizing: border-box; }
.typst-settings-browser > nav button {
  display: flex;
  align-items: center;
  justify-content: space-between;
  width: 100%;
  gap: 6px;
  margin-block: 2px;
  padding: 8px 10px;
  border: none;
  border-radius: var(--b3-border-radius, 5px);
  cursor: pointer;
  font: inherit;
  font-size: 14px;
  text-align: start;
  color: inherit;
  background: transparent;
  overflow-wrap: anywhere;
}
.typst-settings-browser > nav button > span { font-size: 12px; font-variant-numeric: tabular-nums; opacity: .75; }
.typst-settings-browser > nav button:disabled { cursor: default; opacity: .45; }
.typst-settings-browser > nav button:hover:enabled { background: var(--b3-list-hover, #80808018); }
.typst-settings-browser > nav button[aria-pressed="true"] {
  color: var(--b3-theme-primary);
  background: var(--b3-theme-primary-lightest, #4285cc18);
  font-weight: 600;
}
.typst-settings-pages {
  overflow: auto;
  overscroll-behavior: contain;
  overflow-wrap: anywhere;
  padding: 0 20px 16px;
  background-color: var(--b3-theme-background);
}
.typst-settings-pages h3 { font-size: 16px; margin: 18px 0 4px; line-height: 1.5; }
.typst-settings-pages .config-item { padding: 14px 0; gap: 8px; flex-wrap: wrap; }
.typst-settings-pages .config-item > .fn__space,
.typst-settings-pages .config-item > .fn__flex-1:has(.config-name:empty):not(:has(.b3-label__text)),
.typst-settings-pages [role=status]:empty,
/* SiYuan gives section an explicit display value, overriding the UA [hidden] rule. */
.typst-settings-pages > section[hidden],
.typst-settings-pages .typst-settings-filtered { display: none !important; }
.typst-settings-pages .config-item > :is(.fn__block, .fn__flex-1, .fn__size200) { min-width: 0; max-width: 100%; }
.typst-settings-pages .config-item > .fn__size200:not(.typst-settings-leaf) { flex: 1 1 100%; width: 100% !important; }
.typst-settings-pages :is(input,select,textarea,button,details,label,pre) { box-sizing: border-box; max-width: 100%; }
.typst-settings-pages .typst-settings-control > .b3-button { white-space: normal; height: auto; }
.typst-settings-pages .typst-settings-control label { flex-wrap: wrap; }
.typst-settings-pages details { width: 100%; }
.typst-settings-pages summary { cursor: pointer; }
@container typst-settings (max-width: 640px) {
  .typst-settings-browser { grid-template-columns: minmax(0, 1fr); grid-template-rows: auto minmax(0, 1fr); }
  .typst-settings-browser > nav { flex-direction: row; gap: 8px; padding: 10px; border: 0; border-bottom: 1px solid var(--b3-border-color); }
  .typst-settings-browser > nav > div { display: none; }
  .typst-settings-browser > nav > select { display: block; }
  .typst-settings-pages { padding-inline: 12px; }
  .typst-settings-pages .config-item > .fn__size200 { width: 100% !important; }
  .typst-settings-pages .config-item > .fn__flex-1 { flex-basis: 100%; }
  .typst-settings-pages .typst-settings-control { flex-direction: column; align-items: stretch; }
}
`;
