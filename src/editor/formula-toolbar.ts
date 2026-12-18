import { createToolbarDivider, toolbarGroup } from "../features/settings/toolbar-settings.ts";
import { phoneTouchMedia } from "./control-density.ts";
// The title remains a native drag handle and the close button never scrolls.
// display:contents keeps assistance's event boundary without grouping its buttons.
export const formulaToolbarCss = `
.fn__flex-column:has(> .block__icons > [data-typst-formula-toolbar]) {
  min-width: 0;
  min-height: 0;
  flex: 1 1 auto;
}
.fn__flex-column:has(> .block__icons > [data-typst-formula-toolbar]) > .protyle-util__scroll {
  flex: 1 1 auto;
  min-height: 0;
  overflow: auto;
}
/* The paint layer must stay transparent above native selection and line shading. */
.protyle-util__scroll:has([data-typst-highlight]),
.typst-ide-surface, textarea:has(~ [data-typst-highlight]) {
  background-color:var(--typst-editor-background,var(--b3-theme-background)) !important;
  color:var(--typst-editor-foreground,var(--b3-theme-on-background));
}
textarea:has(~ [data-typst-highlight]) {
  caret-color:var(--typst-editor-foreground,currentColor);
}
textarea:has(~ [data-typst-highlight])::selection {
  background-color:var(--typst-editor-selection,Highlight);
  background-color:color-mix(in srgb, var(--typst-editor-selection,Highlight) var(--typst-editor-selection-ink,100%), transparent);
}
pre[data-typst-highlight] { background: transparent !important; }
.protyle-util__scroll:has(~ .typst-editor-status) {
  border-bottom-left-radius: 0;
  border-bottom-right-radius: 0;
}
.block__icons:has(> [data-typst-formula-toolbar]) {
  flex: none;
  min-height: 34px;
  height: auto;
  padding-inline: 9px 6px;
}
.block__icons:has(> [data-typst-formula-toolbar]) > .resize__move {
  align-self: center;
  line-height: 20px;
  padding-block: 0;
  min-width: clamp(40px, 15%, 80px);
  font-size: 12px;
  font-weight: 400;
  color: var(--b3-theme-on-surface, inherit);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.block__icons > .resize__move:has(> [data-typst-math-type]) {
  min-width: max-content;
  padding-inline-end: 10px;
  display: flex;
  align-items: center;
}
.resize__move > button[data-typst-math-type] {
  appearance: none;
  display: inline-flex;
  align-items: center;
  gap: 3px;
  padding: 0 5px;
  height: 24px;
  font: inherit;
  color: var(--b3-theme-on-background, currentColor);
  background: transparent;
  border: 0;
  border-radius: 6px;
  box-shadow: none;
  cursor: pointer;
}
[data-typst-math-type] svg, .typst-math-type-menu svg {
  width: 14px;
  height: 14px;
  flex: none;
  fill: currentColor;
  pointer-events: none;
}
[data-typst-math-type] svg { color: var(--b3-theme-on-surface, currentColor); }
.resize__move > button[data-typst-math-type]:disabled { opacity: .55; cursor: default; }
.resize__move > button[data-typst-math-type]:is(:hover, [aria-expanded=true]):enabled {
  background: var(--b3-list-hover, #8882);
}
.resize__move > button[data-typst-math-type]:focus-visible {
  outline: 1px solid var(--b3-theme-primary, #4179d8);
  outline-offset: -1px;
}
.typst-math-type-menu {
  position: fixed;
  inset: auto;
  z-index: 20;
  box-sizing: border-box;
  margin: 0;
  padding: 4px;
  width: max-content;
  min-width: 120px;
  max-height: calc(100dvh - 16px);
  overflow: auto;
  color: var(--b3-theme-on-background);
  background: var(--b3-theme-background);
  border: 1px solid var(--b3-theme-surface-lighter, #8884);
  border-radius: 10px;
  box-shadow: 0 2px 4px #0001, 0 6px 18px #0002;
  font: 13px/20px var(--b3-font-family, system-ui);
}
.typst-math-type-menu > [role=option] {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 16px;
  padding: 0 7px 0 9px;
  min-height: 28px;
  border-radius: 6px;
  cursor: pointer;
}
.typst-math-type-menu [aria-selected=false] svg { visibility: hidden; }
.typst-math-type-menu [aria-selected=true] svg { color: var(--b3-theme-primary); }
.typst-math-type-menu [data-active] { background: var(--b3-list-hover, #8882); }
.block__icons:has(> [data-typst-formula-toolbar]) > [data-type="close"],
[data-typst-formula-toolbar] button {
  box-sizing: border-box;
  min-width: 24px;
  min-height: 24px;
  padding: 4px;
  justify-content: center;
}
[data-typst-formula-toolbar] {
  display: flex;
  flex: 0 1 auto;
  min-width: 0;
  align-items: center;
  gap: 4px;
  margin-inline-end: 4px;
  overflow-x: auto;
  overflow-y: hidden;
  overscroll-behavior-x: contain;
  reading-flow: flex-visual;
}
[data-typst-formula-toolbar] > .typst-assist-controls { display: contents !important; }
[data-typst-formula-toolbar] [data-typst-toolbar-item] {
  flex: none;
  white-space: nowrap;
}
/* A border snaps to device pixels. A 1px background can round to different
   widths across the same row at fractional scale factors. */
.typst-toolbar-divider {
  align-self: center;
  flex: 0 0 0;
  height: 13px;
  margin-inline: 1px;
  pointer-events: none;
  border-inline-start: 1px solid var(--b3-theme-on-surface, currentColor);
  opacity: .28;
}
[data-typst-formula-toolbar] .b3-tooltips::before,
[data-typst-formula-toolbar] > .fn__space,
[data-typst-formula-toolbar] [data-typst-toolbar-hidden],
[data-typst-formula-toolbar] [data-typst-toolbar-item][hidden],
[data-typst-formula-toolbar] .b3-tooltips::after { display: none !important; }
.typst-assist-controls [data-typst-edit-menu] { display: none !important; }
.typst-editor-status {
  display:flex; align-items:center; flex:none; gap:12px;
  padding:2px 10px; min-width:0; min-height:22px;
  border-top:1px solid var(--b3-border-color, #8883);
  color:var(--b3-theme-on-surface, inherit);
  font-size:11px; font-weight:400; line-height:1.4; font-variant-numeric:tabular-nums;
  user-select:none; white-space:pre; overflow-x:auto;
}
.typst-editor-status > span:first-of-type { margin-inline-start:auto; }
.typst-editor-status button:not([hidden]) {
  display:inline-flex; align-items:center; padding:2px 4px; min-height:20px;
  font-size:inherit; color:inherit;
}
.typst-editor-status button[hidden] { display:none !important; }
.typst-editor-status button svg { width:13px; height:13px; }
[data-typst-formula-toolbar] button:focus-visible,
.typst-editor-status button:focus-visible,
.typst-assist-popup .b3-menu__item:focus-visible {
  outline: 2px solid var(--b3-theme-primary, #4179d8);
  outline-offset: -2px;
}
@media (prefers-reduced-motion: no-preference) {
  [data-typst-math-type], .typst-math-type-menu > [role=option],
  [data-typst-formula-toolbar] button, .typst-editor-status button,
  .typst-find-widget button, .typst-format-rules > button,
  [data-typst-tool-popup] button, .typst-equation-card button, .typst-ref-template button {
    transition-property: background-color, color, box-shadow;
    transition-duration: calc(120ms * var(--typst-motion-factor, 1));
    transition-timing-function: cubic-bezier(.2, 0, 0, 1);
  }
}
@media ${phoneTouchMedia} {
  .resize__move > button[data-typst-math-type], .typst-math-type-menu > [role=option] { min-height: 44px; }
  .typst-editor-status { gap:8px; padding:0 6px; }
  .typst-editor-status button:not([hidden]) { min-height:44px; min-width:44px; }
}
/* A touchscreen can be a secondary pointer on an otherwise mouse-driven desktop. */
@media ${phoneTouchMedia} {
  .block__icons:has(> [data-typst-formula-toolbar]) { min-height: 44px; height: auto; }
  .block__icons:has(> [data-typst-formula-toolbar]) > [data-type="close"],
  [data-typst-formula-toolbar] button,
  .typst-assist-controls button {
    box-sizing: border-box;
    min-width: 44px;
    min-height: 44px;
    justify-content: center;
  }
  .typst-assist-controls [data-typst-edit-menu] {
    display: inline-flex !important;
    order: -1;
  }
  .typst-assist-controls [data-typst-edit-menu][aria-expanded="true"] {
    color: var(--b3-theme-primary);
    background: var(--b3-theme-primary-lightest, #3975cf20);
  }
  :is(.typst-assist-popup, .typst-assist-exit) :is(.b3-menu__item, [role=switch]) {
    min-height: 44px !important;
  }
}
`;

function actionId(button: HTMLElement): string | null {
  if (button.hasAttribute("data-typst-native-autosave")) return "autosave";
  if (button.hasAttribute("data-typst-native-wrap")) return "wrap";
  if (button.hasAttribute("data-typst-native-find")) return "find";
  if (button.hasAttribute("data-typst-native-numbering")) return "numbering";
  if (button.hasAttribute("data-typst-native-history-toggle")) return "history";
  const type = button.getAttribute("data-type");
  if (type && ["refresh", "before", "after", "export", "pin"].includes(type)) return type;
  return button.getAttribute("data-typst-assist-action");
}

export function installFormulaToolbar(panel: Element, visible: readonly string[]) {
  const header = panel.querySelector<HTMLElement>(".block__icons");
  const noop = { update() {}, dispose() {} };
  if (!header || header.querySelector("[data-typst-formula-toolbar]")) return noop;

  const buttons = new Map<string, HTMLButtonElement>();
  const members = new Set<Element>();
  for (const node of header.children) {
    const assistance = node.classList.contains("typst-assist-controls");
    const candidates = assistance ? node.querySelectorAll("button") : [node];
    for (const candidate of candidates) {
      if (candidate.tagName !== "BUTTON") continue;
      const button = candidate as HTMLButtonElement;
      const id = actionId(button);
      if (!id || buttons.has(id)) continue;
      buttons.set(id, button);
      members.add(node);
      const spacer = node.nextElementSibling;
      if (spacer?.classList.contains("fn__space")) members.add(spacer);
    }
  }
  if (!buttons.size) return noop;

  // Move the actual nodes, keeping native event delegation, programmatic
  // clicks, visibility flags and shortcuts working even for hidden commands.
  const strip = panel.ownerDocument.createElement("div");
  strip.setAttribute("data-typst-formula-toolbar", "");
  const placements = Array.from(members, node => ({ node, next: node.nextSibling }));
  header.insertBefore(strip, placements[0].node);
  strip.append(...members);
  const cleanups: (() => void)[] = [];
  for (const [id, button] of buttons) {
    const order = button.style.order;
    // Native pseudo-element tooltips are clipped by a scrollport and can
    // themselves cause overflow. Keep the host's shortcut titles intact.
    const hint = button.getAttribute("aria-label");
    const addTitle = hint && !button.hasAttribute("title");
    if (addTitle) button.title = hint;
    button.setAttribute("data-typst-toolbar-item", id);
    cleanups.push(() => {
      if (addTitle && button.title === hint) button.removeAttribute("title");
      button.style.order = order;
      button.removeAttribute("data-typst-toolbar-item");
      button.removeAttribute("data-typst-toolbar-hidden");
    });
  }

  let disposed = false;
  let order = visible;
  const dividers: HTMLElement[] = [];
  function separators() {
    let count = 0;
    let previous: string | undefined;
    for (const id of order) {
      const button = buttons.get(id);
      if (!button || button.hasAttribute("hidden") || button.classList.contains("fn__none")) continue;
      const group = toolbarGroup(id);
      if (previous && group !== previous) {
        // Same flex order as the following button, earlier in DOM order.
        // Keep dividers outside SiYuan's hover and tooltip pseudo-elements.
        if (!dividers[count]) {
          const line = createToolbarDivider(panel.ownerDocument);
          strip.insertBefore(line, strip.children[0]);
          dividers.push(line);
        }
        dividers[count++].style.order = button.style.order;
      }
      previous = group;
    }
    while (dividers.length > count) dividers.pop()!.remove();
  }
  const Observer = panel.ownerDocument.defaultView?.MutationObserver;
  const observer = Observer && new Observer(separators);
  observer?.observe(strip, { subtree:true, attributes:true, attributeFilter:["hidden", "class"] });
  function update(ids: readonly string[]) {
    if (disposed) return;
    for (const [id, button] of buttons) {
      const index = ids.indexOf(id);
      button.toggleAttribute("data-typst-toolbar-hidden", index === -1);
      button.style.order = index === -1 ? "" : String(index);
    }
    order = ids;
    separators();
  }
  update(visible);

  // Trackpads, touch, Shift+wheel and tab-to-focus scroll natively. Translate
  // vertical mouse wheels only while there really is horizontal overflow.
  function wheel(event: WheelEvent) {
    if (event.ctrlKey || event.metaKey || event.shiftKey || event.deltaX || !event.deltaY ||
        strip.scrollWidth <= strip.clientWidth) return;
    const unit = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? strip.clientWidth : 1;
    strip.scrollLeft += event.deltaY * unit;
    event.preventDefault();
  }
  strip.addEventListener("wheel", wheel, { passive: false });

  function dispose() {
    if (disposed) return;
    disposed = true;
    observer?.disconnect();
    strip.removeEventListener("wheel", wheel);
    for (const cleanup of cleanups) cleanup();
    // The host can replace a panel in place. Don't reinsert retired controls.
    if (!header || strip.parentElement !== header) return;
    for (const { node, next } of placements.reverse()) {
      if (node.parentElement === strip) header.insertBefore(node, next?.parentNode === header ? next : null);
    }
    strip.remove();
  }
  return { update, dispose };
}
