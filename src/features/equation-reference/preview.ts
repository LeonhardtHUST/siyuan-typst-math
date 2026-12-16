import { returnCss } from "./return.ts";
import { installEquationRowNavigation } from "./links.ts";
import { panelPopupMotion } from "../../editor/panel-motion.ts";
import { t } from "../../i18n/index.ts";

const selector = "span[data-type~='block-ref'][data-typst-inline-equation-number],a[data-typst-equation-link]";
const css = `
.typst-equation-card {
  position:fixed; z-index:var(--b3-dialog-z-index, 1000); display:flex; flex-direction:column;
  width:max-content; min-width:min(184px, 90vw); max-width:min(560px, 94vw); box-sizing:border-box;
  border:1px solid var(--b3-border-color, #8884); border-radius:12px;
  background:var(--b3-theme-surface, Canvas); color:var(--b3-theme-on-surface, CanvasText);
  box-shadow:0 4px 20px #0002, 0 1px 4px #0001; overflow:hidden;
}
.typst-equation-card__math {
  display:flex; justify-content:safe center; align-items:safe center; min-height:0;
  overflow:auto; overscroll-behavior:contain; padding:11px 14px 7px;
  color:var(--b3-theme-on-background, inherit); font-size:var(--b3-font-size-editor, 16px);
}
.typst-equation-card footer {
  display:flex; align-items:center; gap:3px; padding:0 7px 6px 14px; font-size:12px;
  line-height:1.4; color:var(--b3-theme-on-surface, CanvasText);
}
.typst-equation-card footer span { margin-right:auto; font:15px var(--typst-number-font, serif); }
.typst-equation-card button {
  background:transparent; border:0; border-radius:6px; padding:0; display:grid; place-items:center;
  color:inherit; width:26px; height:26px; cursor:pointer;
}
.typst-equation-card button svg {fill:none; stroke:currentColor}
.typst-equation-card button:is(:hover,:focus-visible,[aria-pressed=true]) {
  background:var(--b3-list-hover, #8882); color:var(--b3-theme-on-background, CanvasText);
}
.typst-equation-card button:focus-visible {outline:2px solid var(--b3-theme-primary, Highlight)}
.typst-equation-card button[aria-pressed=true] {color:var(--b3-theme-primary, Highlight)}
`;

type Options = {
  read: (anchor: HTMLElement, id: string, signal: AbortSignal) => Promise<Element | null>;
  open: (id: string) => boolean;
  edit?: (anchor: HTMLElement) => (() => void) | null;
};

export function installEquationPreview(document: Document, options: Options) {
  const win = document.defaultView;
  if (!win?.addEventListener || !document.head?.append) return () => {};
  const style = document.createElement("style");
  style.textContent = css + returnCss;
  document.head.append(style);
  const navigation = installEquationRowNavigation(document, options.open);
  const motion = panelPopupMotion("typst-equation-preview");
  let active: {anchor: HTMLElement; card: HTMLElement; controller: AbortController; pinned: boolean} | undefined;
  let restoring = false;
  let timer: number | undefined;
  const cancel = () => win.clearTimeout(timer);
  function close(immediate = false) {
    cancel();
    const old = active;
    active = undefined;
    if (!old) return;
    old.controller.abort();
    if (old.card.contains(document.activeElement) && old.anchor.isConnected) {
      restoring = true;
      try { old.anchor.focus({preventScroll:true}); } finally { restoring = false; }
    }
    motion.close(old.card, () => old.card.remove(), immediate);
  }
  function position() {
    if (!active) return;
    const {anchor, card} = active;
    if (!anchor.isConnected) return close();
    const rect = anchor.getBoundingClientRect();
    const view = win!.visualViewport;
    const x = view?.offsetLeft ?? 0, y = view?.offsetTop ?? 0;
    const w = view?.width ?? win!.innerWidth, h = view?.height ?? win!.innerHeight;
    const below = y + h - rect.bottom - 14, above = rect.top - y - 14;
    card.style.maxWidth = Math.max(0, Math.min(560, w - 16)) + "px";
    card.style.maxHeight = Math.min(h * .65, Math.max(96, below, above)) + "px";
    const left = Math.min(rect.left, x + w - card.offsetWidth - 8);
    const top = below >= card.offsetHeight || below > above ? rect.bottom + 6 : rect.top - card.offsetHeight - 6;
    card.style.left = Math.max(x + 8, left) + "px";
    card.style.top = Math.max(y + 8, Math.min(top, y + h - card.offsetHeight - 8)) + "px";
  }
  function show(anchor: HTMLElement, id: string) {
    cancel();
    if (active?.anchor === anchor || active?.pinned) return;
    close(true);
    const card = document.createElement("div");
    card.className = "typst-equation-card";
    card.setAttribute("role", "dialog");
    const controller = new AbortController();
    active = {anchor, card, controller, pinned:false};
    const state = active;
    const math = document.createElement("div");
    math.className = "typst-equation-card__math";
    const root = math.attachShadow({mode:"open"});
    const rules = document.createElement("style");
    rules.textContent = ":host{--typst-math-fill:currentColor;--typst-math-stroke:currentColor} svg,math{display:block;flex:none;max-width:none;margin:auto} svg{overflow:visible}";
    const content = document.createElement("span");
    content.textContent = t("equation.loading");
    root.append(rules,content);
    const bar = document.createElement("footer");
    const number = document.createElement("span");
    number.textContent = anchor.getAttribute("data-typst-inline-equation-number") ?? anchor.getAttribute("data-typst-equation-link");
    card.setAttribute("aria-label", t("equation.anchor") + " " + number.textContent);
    bar.append(t("equation.anchor"), number);
    function button(action:string, label:string, path:string, click:()=>void) {
      const el = document.createElement("button");
      el.type = "button";
      el.dataset.action = action;
      el.setAttribute("aria-label", el.title = label);
      el.innerHTML = `<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="${path}"/></svg>`;
      el.onclick = click;
      bar.append(el);
      return el;
    }
    const edit = options.edit?.(anchor);
    if (edit) button("format", t("refTemplate.edit"), "M4 5h16M4 12h6M4 19h4M13 16l6-6 3 3-6 6-4 1z", () => { close(); edit(); });
    button("open", t("equation.openTarget"), "M14 4h6v6m0-6L10 14M10 5H5v14h14v-5", () => { close(); navigation.visit(anchor, id); });
    const pin = button("pin", t("settings.editor.shortcut.pin"), "M7 4h10l-2 3v4l4 4H5l4-4V7zM12 15v6", () => {
      if (!active || active !== state) return;
      active.pinned = !active.pinned;
      pin.setAttribute("aria-pressed", String(active.pinned));
    });
    pin.setAttribute("aria-pressed","false");
    button("close", t("common.close"), "M5 5l14 14M19 5L5 19", () => close());
    const path = anchor.getAttribute("data-typst-ref-path");
    const stateLabel = anchor.getAttribute("data-typst-ref-state");
    if (path || stateLabel) {
      const caption = document.createElement("div");
      caption.style.cssText = "padding:8px 14px 0;font-size:12px;overflow-wrap:anywhere;max-width:460px";
      caption.textContent = [path, stateLabel && t("equation.refUnavailable")].filter(Boolean).join("  ");
      card.append(caption);
    }
    card.append(math,bar);
    document.body.append(card);
    position();
    motion.open(card);
    void options.read(anchor,id,controller.signal).catch(() => null).then(image => {
      if (state !== active) return;
      if (!anchor.isConnected || !anchor.matches(selector) || (anchor.dataset.id && anchor.dataset.id !== id)) return close();
      if (image) content.replaceWith(image);
      else content.textContent = t("equation.previewFailed");
      position();
    });
  }
  const inside = (target: EventTarget | null) => target instanceof win.Node &&
    (active?.card.contains(target) || active?.anchor.contains(target));
  function enter(event: Event) {
    if (restoring) return;
    const target = event.target as HTMLElement;
    const anchor = target.closest?.<HTMLElement>(selector);
    if (!anchor?.closest(".protyle-wysiwyg")) {
      if (inside(target)) cancel();
      return;
    }
    const id = anchor.dataset.id ?? anchor.getAttribute("href")?.split("/").pop() ?? "";
    if (!/^\d{14}-[a-z0-9]{7}$/.test(id)) return;
    if (event.type === "mouseover") {
      const mouse = event as MouseEvent;
      const mode = (win as Window & {siyuan?: {config?: {editor?: {floatWindowMode?: number}}}}).siyuan?.config?.editor?.floatWindowMode;
      if (mouse.buttons || mode === 2 || (mode === 1 && !mouse.ctrlKey && !mouse.metaKey)) return;
      // Only suppress the host's delayed mouseover popover. SiYuan still owns clicks and backlinks.
      event.stopPropagation();
    }
    if (anchor.hasAttribute("data-typst-ref-state") && anchor.getAttribute("data-typst-ref-state") !== "unavailable") return;
    show(anchor,id);
  }
  function leave(event: Event) {
    if (!active || active.pinned || !inside(event.target) || inside((event as MouseEvent).relatedTarget)) return;
    cancel();
    if (event.type === "focusout") close();
    else timer = win!.setTimeout(() => { if (!active?.pinned) close(); }, 64);
  }
  const blur = () => { if (!active?.pinned) close(); };
  const press = (event: Event) => { if (!active?.card.contains(event.target as Node)) blur(); };
  const key = (event: Event) => {
    if (active && (event as KeyboardEvent).key === "Escape") {
      event.stopPropagation();
      event.preventDefault();
      close();
    }
  };
  const scroll = (event: Event) => { if (active && !active.card.contains(event.target as Node)) blur(); };
  const events: Record<string, EventListener> = {mouseover:enter, focusin:enter, mouseout:leave, focusout:leave,
    pointerdown:press, keydown:key, scroll};
  for (const [name,handler] of Object.entries(events)) document.addEventListener(name, handler, true);
  win.addEventListener("blur",blur);
  win.addEventListener("resize",position);
  win.visualViewport?.addEventListener("resize",position);
  return () => {
    for (const [name,handler] of Object.entries(events)) document.removeEventListener(name,handler,true);
    win.removeEventListener("blur",blur);
    win.removeEventListener("resize",position);
    win.visualViewport?.removeEventListener("resize",position);
    close(true);
    navigation.dispose();
    motion.reset();
    style.remove();
  };
}
