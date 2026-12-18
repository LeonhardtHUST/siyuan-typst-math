import { phoneTouchMedia } from "./control-density.ts";
import { panelPopupMotion } from "./panel-motion.ts";
import { editorViewport } from "./panel-viewport.ts";

// Share the same ownership boundary for styles and event delegation. Never
// take over other plugins' controls or SiYuan's own settings.
const owners = ".typst-settings-browser, .typst-settings-control, [data-typst-tool-popup], " +
  ".typst-formula-editor, .typst-formula-png-options, [data-typst-tag-dialog], .typst-tag-settings, [data-tag-template]";
const fields = `:is(${owners}) select, select:is(.typst-settings-leaf, .typst-form-select, [data-typst-document-scale])`;
const single = `select:is(${fields}):not([multiple]):is(:not([size]), [size="0"], [size="1"])`;

const triggerSelector = `:is(${single}, button.typst-select-trigger)`;

export const selectControlsCss = `
${triggerSelector} {
  align-items: center;
  cursor: pointer;
  color: var(--b3-theme-on-background, currentColor);
  background-color: transparent;
  border: 0;
  border-radius: 6px;
  box-shadow: none;
  text-overflow: ellipsis;
}
${triggerSelector}:disabled { cursor: default; opacity: .55; }
${triggerSelector}:enabled:is(:hover, [aria-expanded=true]) { background-color: var(--b3-list-hover, #8882); }
${triggerSelector}:focus-visible {
  outline: 1px solid var(--b3-theme-primary, #4179d8);
  outline-offset: -1px;
}
@supports (appearance: base-select) {
  ${single} {
    appearance: base-select;
    background-image: none;
    padding-inline: 8px;
    gap: 6px;
  }
  ${single}::picker-icon {
    display: block;
    content: "";
    flex: none;
    width: 6px;
    height: 6px;
    margin: -3px 3px 0 auto;
    border: solid var(--b3-theme-on-surface, currentColor);
    border-width: 0 1px 1px 0;
    transform: rotate(45deg);
  }
}
button.typst-select-trigger {
  appearance: none;
  display: inline-flex;
  gap: 3px;
  padding: 0 5px;
  height: 24px;
  font: inherit;
}
button.typst-select-trigger svg, .typst-select-menu svg {
  width: 14px;
  height: 14px;
  flex: none;
  fill: currentColor;
  pointer-events: none;
}
button.typst-select-trigger svg { color: var(--b3-theme-on-surface, currentColor); }
.typst-select-menu {
  position: fixed;
  inset: auto;
  z-index: 20;
  box-sizing: border-box;
  margin: 0;
  padding: 4px;
  width: max-content;
  min-width: 120px;
  max-height: calc(100dvh - 16px);
  display: block;
  overflow: hidden auto;
  overscroll-behavior: contain;
  user-select: none;
  scrollbar-width: thin;
  text-align: left;
  color: var(--b3-theme-on-background);
  background: var(--b3-theme-background);
  border: 1px solid var(--b3-theme-surface-lighter, #8884);
  border-radius: 10px;
  box-shadow: 0 2px 4px #0001, 0 6px 18px #0002;
  font: 13px/20px var(--b3-font-family, system-ui);
}
.typst-select-menu > [role=option] {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 16px;
  padding: 0 7px 0 9px;
  min-height: 28px;
  white-space: normal;
  overflow-wrap: anywhere;
  scroll-margin-block: 4px;
  border-radius: 6px;
  cursor: pointer;
}
.typst-select-menu [aria-selected=false] svg { visibility: hidden; }
.typst-select-menu [aria-selected=true] svg { color: var(--b3-theme-primary); }
.typst-select-menu [data-active] { background: var(--b3-list-hover, #8882); }

.typst-select-menu [aria-disabled=true] { opacity: .5; cursor: default; }
@media (prefers-reduced-motion: no-preference) {
  ${triggerSelector}, .typst-select-menu > [role=option] {
    transition: background-color calc(120ms * var(--typst-motion-factor, 1)) cubic-bezier(.2, 0, 0, 1);
  }
}
@media ${phoneTouchMedia} {
  ${triggerSelector}, .typst-select-menu > [role=option] { min-height: 44px; }
}
`;

type Choice = { label: string; disabled?: boolean; hidden?: boolean };
type Source = {
  trigger: HTMLButtonElement | HTMLSelectElement;
  container: Element;
  choices: () => Choice[];
  selected: () => number;
  commit: (index: number) => void;
};
let serial = 0;

function icon(doc: Document, name: string) {
  const svg = doc.createElementNS("http://www.w3.org/2000/svg", "svg");
  const use = doc.createElementNS(svg.namespaceURI, "use");
  svg.setAttribute("aria-hidden", "true");
  use.setAttribute("href", "#" + name);
  svg.append(use);
  return svg;
}

function createMenu(doc: Document) {
  const win = doc.defaultView!;
  const motion = panelPopupMotion("typst-select");
  let current: Source | undefined;
  let listeners: AbortController | undefined;
  let menu: HTMLElement;
  let items: HTMLElement[] = [];
  let active = -1;
  let prefix = "", lastTyped = 0;

  function close(immediate = false) {
    if (!current) return;
    const { trigger } = current;
    const closing = menu;
    current = undefined;
    listeners?.abort();
    listeners = undefined;
    trigger.setAttribute("aria-expanded", "false");
    trigger.removeAttribute("aria-controls");
    trigger.removeAttribute("aria-activedescendant");
    items = [];
    motion.close(closing, () => { closing.replaceChildren(); closing.remove(); }, immediate);
  }

  function position() {
    if (!current) return;
    const view = editorViewport(win);
    const rect = current.trigger.getBoundingClientRect();
    const below = view.bottom - rect.bottom - 4;
    const above = rect.top - view.top - 4;
    menu.style.minWidth = Math.min(view.width, Math.max(rect.width, 120)) + "px";
    menu.style.maxWidth = Math.min(view.width, Math.max(360, rect.width)) + "px";
    const up = below < Math.min(320, menu.scrollHeight + 2) && above > below;
    menu.style.maxHeight = Math.min(320, view.height, Math.max(60, up ? above : below)) + "px";
    const x = Math.max(view.left, Math.min(rect.left, view.right - menu.offsetWidth));
    const y = Math.max(view.top, Math.min(up ? rect.top - menu.offsetHeight - 4 : rect.bottom + 4, view.bottom - menu.offsetHeight));
    const parent = menu.offsetParent?.getBoundingClientRect();
    menu.style.left = x - (parent?.left ?? 0) + "px";
    menu.style.top = y - (parent?.top ?? 0) + "px";
  }

  function highlight(index: number, reveal = true) {
    if (!current || !items[index] || items[index].hasAttribute("aria-disabled")) return;
    items[active]?.removeAttribute("data-active");
    active = index;
    const item = items[index];
    item.setAttribute("data-active", "");
    current.trigger.setAttribute("aria-activedescendant", item.id);
    if (reveal) {
      const top = item.offsetTop - 4;
      const bottom = item.offsetTop + item.offsetHeight + 4;
      if (top < menu.scrollTop) menu.scrollTop = top;
      else if (bottom > menu.scrollTop + menu.clientHeight) menu.scrollTop = bottom - menu.clientHeight;
    }
  }

  function choose(index: number) {
    if (!current || index < 0) return;
    const source = current;
    const choice = source.choices()[index];
    if (!choice || choice.disabled || choice.hidden || source.trigger.matches(":disabled")) return;
    close();
    if (index !== source.selected() && source.trigger.isConnected) source.commit(index);
  }

  function render() {
    if (!current) return;
    const selected = current.selected();
    const nodes: HTMLElement[] = [];
    items = [];
    active = -1;
    current.trigger.removeAttribute("aria-activedescendant");
    current.choices().forEach((choice, i) => {
      if (choice.hidden) return;
      const item = doc.createElement("div");
      item.id = menu.id + "-" + i;
      item.setAttribute("role", "option");
      item.setAttribute("aria-selected", String(i === selected));
      if (choice.disabled) item.setAttribute("aria-disabled", "true");
      item.append(choice.label, icon(doc, "iconSelect"));
      item.onpointermove = e => { if (e.pointerType !== "touch") highlight(i, false); };
      item.onclick = e => { e.stopPropagation(); choose(i); };
      nodes.push(items[i] = item);
    });
    if (!nodes.length) { close(true); return; }
    menu.replaceChildren(...nodes);
    position();
    highlight(selected);
    if (active < 0) highlight(items.findIndex(el => el && !el.hasAttribute("aria-disabled")));
  }

  function open(source: Source) {
    const { trigger, container } = source;
    if (trigger.matches(":disabled") || !trigger.isConnected) return;
    close(true);
    motion.reset();
    trigger.focus({ preventScroll: true });
    if (!trigger.isConnected) return;
    current = source;
    prefix = "";
    listeners = new win.AbortController();
    const { signal } = listeners;
    menu = doc.createElement("aside");
    menu.id = "typst-select-" + ++serial;
    menu.className = "typst-select-menu";
    menu.setAttribute("role", "listbox");
    menu.setAttribute("aria-label", trigger.getAttribute("aria-label") || trigger.labels?.[0]?.innerText || trigger.title);
    menu.onmousedown = e => { e.preventDefault(); e.stopPropagation(); };
    trigger.setAttribute("aria-expanded", "true");
    trigger.setAttribute("aria-controls", menu.id);
    if (typeof menu.showPopover === "function") menu.popover = "manual";
    container.append(menu);
    menu.showPopover?.();
    render();
    if (!current) return;
    motion.open(menu);
    trigger.addEventListener("blur", () => close(), { signal });
    trigger.addEventListener("change", render, { signal });
    doc.addEventListener("pointerdown", e => {
      if (!menu.contains(e.target as Node) && !trigger.contains(e.target as Node)) close();
    }, { capture: true, signal });
    win.addEventListener("resize", position, { signal });
    win.visualViewport?.addEventListener("resize", position, { signal });
    win.visualViewport?.addEventListener("scroll", position, { signal });
    win.addEventListener("blur", () => close(), { signal });
    doc.addEventListener("scroll", e => {
      if (!menu.contains(e.target as Node)) position();
    }, {capture:true, signal});
    // Watch only the open field and its ancestry, never the entire editor tree.
    const observer = new win.MutationObserver(records => {
      if (!trigger.isConnected || trigger.matches(":disabled") || !trigger.getClientRects().length) close(true);
      else if (records.some(record => trigger.contains(record.target))) render();
      else position();
    });
    observer.observe(trigger, {childList:true, subtree:true, characterData:true, attributes:true,
      attributeFilter:["label","disabled","selected","hidden","value"]});
    for (let node = trigger.parentElement; node; node = node.parentElement)
      observer.observe(node, {childList:true, attributes:true, attributeFilter:["hidden","disabled","open"]});
    signal.addEventListener("abort", () => observer.disconnect(), { once:true });
  }

  function keydown(source: Source, event: KeyboardEvent) {
    if (event.isComposing || event.keyCode === 229 || event.ctrlKey || event.metaKey || event.defaultPrevented) return;
    const expanded = current?.trigger === source.trigger;
    const key = event.key;
    if (key === "Tab") { if (expanded) close(); return; }
    if (key === "Escape" && !expanded) return;
    const letter = key.length === 1 && key !== " " && !event.altKey;
    if (!letter && !["Enter"," ","Escape","ArrowDown","ArrowUp","Home","End"].includes(key)) return;
    event.preventDefault();
    event.stopPropagation();
    if (key === "Escape") return close();
    if (key === " " || key === "Enter") {
      if (!event.repeat) { if (expanded) choose(active); else open(source); }
      return;
    }
    if (!expanded) open(source);
    if (letter) {
      prefix = (event.timeStamp - lastTyped < 700 ? prefix : "") + key.toLocaleLowerCase();
      lastTyped = event.timeStamp;
      highlight(items.findIndex(item => item && !item.hasAttribute("aria-disabled") &&
        item.textContent?.trim().toLocaleLowerCase().startsWith(prefix)));
      return;
    }
    const step = key === "Home" || key === "ArrowDown" ? 1 : -1;
    const start = key === "Home" ? 0 : key === "End" ? items.length - 1 : active + step;
    for (let i = start; i >= 0 && i < items.length; i += step) {
      if (items[i] && !items[i].hasAttribute("aria-disabled")) { highlight(i); break; }
    }
  }
  return {
    toggle(source: Source) { if (current?.trigger === source.trigger) close(); else open(source); },
    keydown,
    dispose() { close(true); motion.reset(); },
  };
}

// Inline title picker: keep the rest of the title available for dragging.
export function installSelectButton(source: Source & { trigger: HTMLButtonElement }) {
  const { trigger } = source;
  const menu = createMenu(trigger.ownerDocument);
  trigger.type = "button";
  trigger.classList.add("typst-select-trigger");
  trigger.setAttribute("role", "combobox");
  trigger.setAttribute("aria-expanded", "false");
  trigger.append(source.choices()[source.selected()].label, icon(trigger.ownerDocument, "iconDown"));
  trigger.onmousedown = e => e.stopPropagation();
  trigger.onclick = e => { e.stopPropagation(); menu.toggle(source); };
  trigger.onkeydown = e => menu.keydown(source, e);
  return () => {
    menu.dispose();
    trigger.onmousedown = trigger.onclick = trigger.onkeydown = null;
  };
}

// Retain the original form control, so .value, labels, focus, validation and
// settings rollback work even when a page rebuilds its controls dynamically.
export function installSelectControls(root: HTMLElement, selector = "select") {
  const win = root?.ownerDocument?.defaultView;
  if (!win?.AbortController || !win.HTMLSelectElement) return () => {};
  const abort = new win.AbortController();
  const menu = createMenu(root.ownerDocument);
  const handle = (event: MouseEvent | KeyboardEvent) => {
    const trigger = event.target;
    if (!(trigger instanceof win.HTMLSelectElement) || !root.contains(trigger) || trigger.multiple ||
        trigger.size > 1 || !trigger.matches(selector) || trigger.matches(":disabled")) return;
    if (event instanceof win.MouseEvent && event.button !== 0) return;
    if (event.type === "mousedown") {
      event.preventDefault();
      trigger.focus({preventScroll:true});
      return;
    }
    const source: Source = {
      trigger,
      container: trigger.closest("dialog, [data-typst-tool-popup], .typst-settings-browser, .b3-dialog, [data-typst-tag-dialog]") ?? root,
      selected: () => trigger.selectedIndex,
      choices: () => Array.from(trigger.options, option => ({
        label: option.label, disabled: option.matches(":disabled"), hidden: !!option.closest("[hidden]"),
      })),
      commit(index) {
        trigger.selectedIndex = index;
        for (const type of ["input", "change"]) trigger.dispatchEvent(new win.Event(type, {bubbles:true}));
      },
    };
    if (event instanceof win.KeyboardEvent) menu.keydown(source, event);
    else {
      event.preventDefault();
      event.stopPropagation();
      menu.toggle(source);
    }
  };
  // Capture before a dialog's Escape handler, but only for owned selects.
  for (const type of ["mousedown", "click", "keydown"] as const)
    win.addEventListener(type, handle, {capture:true, signal:abort.signal});
  return () => { abort.abort(); menu.dispose(); };
}

export function installPluginSelectControls(root: HTMLElement) {
  return installSelectControls(root, fields);
}
