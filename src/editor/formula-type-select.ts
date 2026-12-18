import { t } from "../i18n/index.ts";
import { panelPopupMotion } from "./panel-motion.ts";
import { editorViewport } from "./panel-viewport.ts";

type Display = "block" | "inline";
let serial = 0;

export function installFormulaTypeSelect(
  panel: Element, box: HTMLTextAreaElement, current: Display, convert: () => void,
) {
  const title = panel.querySelector<HTMLElement>(".block__icons > .resize__move");
  if (!title || title.querySelector("[data-typst-math-type]")) return;
  const original = Array.from(title.childNodes);
  const doc = title.ownerDocument;
  const win = doc.defaultView!;
  const motion = panelPopupMotion("typst-math-type");
  const id = "typst-math-type-" + ++serial;
  const trigger = doc.createElement("button");
  trigger.type = "button";
  trigger.dataset.typstMathType = "";
  trigger.disabled = box.disabled || box.readOnly;
  trigger.setAttribute("role", "combobox");
  trigger.setAttribute("aria-label", t("editor.mathType"));
  trigger.setAttribute("aria-expanded", "false");
  const icon = (name: string) => {
    const svg = doc.createElementNS("http://www.w3.org/2000/svg", "svg");
    const use = doc.createElementNS(svg.namespaceURI, "use");
    svg.setAttribute("aria-hidden", "true");
    use.setAttribute("href", "#" + name);
    svg.append(use);
    return svg;
  };
  const values = ["inline", "block"] as const;
  const selected = values.indexOf(current);
  trigger.append(t("editor.mathType." + current), icon("iconDown"));
  title.replaceChildren(trigger);

  // Keep keyboard focus on the trigger. The menu stays in the panel's event
  // boundary, but paints above the scrollable toolbar and editor.
  const menu = doc.createElement("div");
  menu.id = id;
  menu.className = "typst-math-type-menu";
  menu.setAttribute("aria-label", t("editor.mathType"));
  let active = selected;
  let listeners: AbortController | undefined;
  const items = values.map((value, index) => {
    const item = doc.createElement("div");
    item.id = id + "-" + value;
    item.setAttribute("role", "option");
    item.setAttribute("aria-selected", String(value === current));
    item.append(t("editor.mathType." + value), icon("iconSelect"));
    item.onpointermove = () => highlight(index);
    item.onclick = event => { event.stopPropagation(); choose(index); };
    menu.append(item);
    return item;
  });
  function highlight(index: number) {
    active = index;
    items.forEach((item, i) => item.toggleAttribute("data-active", i === index));
    trigger.setAttribute("aria-activedescendant", items[index].id);
  }
  function position() {
    const view = editorViewport(win);
    const rect = trigger.getBoundingClientRect();
    const top = rect.bottom + 4;
    const above = top + menu.offsetHeight > view.bottom && rect.top - view.top > view.bottom - rect.bottom;
    const x = Math.max(view.left, Math.min(rect.left, view.right - menu.offsetWidth));
    const y = Math.max(view.top, Math.min(above ? rect.top - menu.offsetHeight - 4 : top, view.bottom - menu.offsetHeight));
    const parent = menu.offsetParent?.getBoundingClientRect();
    menu.style.left = x - (parent?.left ?? 0) + "px";
    menu.style.top = y - (parent?.top ?? 0) + "px";
  }
  function close(immediate = false) {
    if (!listeners) return;
    listeners.abort();
    listeners = undefined;
    trigger.setAttribute("aria-expanded", "false");
    trigger.removeAttribute("aria-controls");
    trigger.removeAttribute("aria-activedescendant");
    motion.close(menu, () => menu.remove(), immediate);
  }
  function choose(index: number) {
    if (!listeners) return;
    close();
    if (index !== selected && trigger.isConnected && !box.disabled && !box.readOnly) convert();
  }
  function open() {
    if (listeners || trigger.disabled) return;
    motion.reset();
    listeners = new win.AbortController();
    const { signal } = listeners;
    trigger.focus({ preventScroll: true });
    trigger.setAttribute("aria-expanded", "true");
    trigger.setAttribute("aria-controls", id);
    menu.inert = false;
    menu.removeAttribute("aria-hidden");
    menu.style.pointerEvents = "";
    menu.setAttribute("role", "listbox");
    highlight(selected);
    panel.append(menu);
    if (typeof menu.showPopover === "function") {
      menu.popover = "manual";
      menu.showPopover();
    }
    position();
    motion.open(menu);
    doc.addEventListener("pointerdown", event => {
      const target = event.target as Node;
      if (!menu.contains(target) && !trigger.contains(target)) close();
    }, { capture: true, signal });
    win.addEventListener("resize", position, { signal });
    win.visualViewport?.addEventListener("resize", position, { signal });
    win.addEventListener("blur", () => close(), { signal });
  }
  menu.onmousedown = event => { event.preventDefault(); event.stopPropagation(); };
  trigger.onmousedown = event => event.stopPropagation();
  trigger.onclick = event => { event.stopPropagation(); if (listeners) close(); else open(); };
  trigger.onblur = () => close();
  trigger.onkeydown = event => {
    if (event.isComposing || event.ctrlKey || event.metaKey) return;
    switch (event.key) {
      case "Escape": if (!listeners) return; close(); break;
      case "Enter": case " ": if (listeners) choose(active); else open(); break;
      case "ArrowUp": case "ArrowDown": case "Home": case "End":
        open();
        highlight(event.key === "Home" || event.key === "ArrowUp" ? 0 : 1);
        break;
      case "Tab": close(); return;
      default: return;
    }
    event.preventDefault();
    event.stopPropagation();
  };
  return () => {
    close(true);
    motion.reset();
    if (trigger.parentElement === title) title.replaceChildren(...original);
  };
}
