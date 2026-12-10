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
`;
