import { phoneTouchMedia } from "../../editor/control-density.ts";
import { panelPopupMotion } from "../../editor/panel-motion.ts";
import { editorViewport } from "../../editor/panel-viewport.ts";
import { t } from "../../i18n/index.ts";

export const returnCss = `
.typst-reference-return {
  position:fixed; z-index:var(--b3-dialog-z-index,1000); width:max-content;
  padding-bottom:4px; font:13px/1.4 var(--b3-font-family,sans-serif);
}
.typst-reference-return button {
  display:flex; align-items:center; gap:5px; cursor:pointer; font:inherit;
  color:var(--b3-theme-on-surface,CanvasText); background:var(--b3-theme-surface,Canvas);
  padding:4px 10px; min-height:28px; border:1px solid var(--b3-border-color,#8885);
  border-radius:9px; box-shadow:0 2px 10px #0002;
}
@supports (backdrop-filter:blur(1px)) {
  @media (forced-colors:none) and (not (prefers-reduced-transparency:reduce)) {
    .typst-reference-return button {
      background:color-mix(in srgb,var(--b3-theme-surface,Canvas) 80%,transparent);
      backdrop-filter:blur(14px) saturate(135%);
    }
  }
}
.typst-reference-return button:is(:hover,:focus-visible) {color:var(--b3-theme-primary,Highlight)}
.typst-reference-return button:focus-visible {outline:2px solid currentColor; outline-offset:1px}
@media ${phoneTouchMedia} { .typst-reference-return button {min-height:44px} }
`;

const lifetime = 12000;
const references = 'span[data-type~="block-ref"],a[data-typst-equation-link]';
function matching(source: Element, id: string) {
  return [...source.querySelectorAll<HTMLElement>(references)].filter(el =>
    el.dataset.id === id || el.getAttribute("href") === "siyuan://blocks/" + id);
}

// Keep the control out of contenteditable. SiYuan can page either end of the
// jump out of the DOM, so retain block IDs and the occurrence within the source.
export function referenceReturn(doc: Document, open: (id: string) => boolean) {
  const win = doc.defaultView!;
  const motion = panelPopupMotion("typst-reference-return");
  let clear = (_immediate: boolean) => {};
  type Visit = {
    root:Element; source:HTMLElement; sourceId:string; anchor:HTMLElement;
    id:string; index:number; top:number; left:number; pane:HTMLElement|null; fromFormula:boolean;
  };
  const trail:Visit[] = [];
  function reset() { trail.length = 0; clear(true); motion.reset(); }

  function locate(id: string, root: Element, ready: (el: HTMLElement) => void) {
    const until = win.performance.now() + 3000;
    let timer: number;
    clear = () => win.clearTimeout(timer);
    function check() {
      const blocks = [...doc.querySelectorAll<HTMLElement>(`.protyle-wysiwyg [data-node-id="${id}"]`)]
        .filter(el => el.getClientRects().length && !el.closest(".protyle-wysiwyg__embed"));
      const block = blocks.find(el => root.contains(el)) ?? (blocks.length === 1 ? blocks[0] : undefined);
      if (block) ready(block);
      else if (win.performance.now() < until) timer = win.setTimeout(check, 100);
      else reset();
    }
    timer = win.setTimeout(check, 0);
  }

  function begin(anchor: HTMLElement, id: string, fromFormula = false) {
    const root = anchor.closest(".protyle-wysiwyg");
    const source = anchor.closest<HTMLElement>("[data-node-id]");
    const sourceId = source?.dataset.nodeId;
    if (!root || !source || !sourceId || !/^\d{14}-[a-z0-9]{7}$/.test(id) ||
        !/^\d{14}-[a-z0-9]{7}$/.test(sourceId) || anchor.closest(".protyle-wysiwyg__embed")) return false;
    const index = fromFormula ? -1 : matching(source, id).indexOf(anchor);
    const pane = source.closest<HTMLElement>(".protyle-content");
    const documentId = root.closest(".protyle")?.querySelector<HTMLElement>(".protyle-background")?.dataset.nodeId;
    // Opening a backlink may immediately replace the editor. Snapshot the
    // formula and scroll position first, but only push a successful jump.
    const entry = {root,source,sourceId,anchor,id,index,pane,fromFormula,top:pane?.scrollTop ?? 0,left:pane?.scrollLeft ?? 0};
    if (fromFormula && !open(id)) return false;
    clear(true);
    motion.reset();
    const previous = trail[trail.length-1];
    if (previous && previous.anchor.dataset.typstRefDoc && documentId && previous.anchor.dataset.typstRefDoc !== documentId) trail.length = 0;
    trail.push(entry);
    if (trail.length>16) trail.shift();
    show(entry);
    return true;
  }
  function show(entry:Visit) {
    const {id,root,source,sourceId,anchor,index,pane} = entry;
    locate(id, root, block => {
      const host = doc.createElement("div");
      host.className = "typst-reference-return";
      const button = doc.createElement("button");
      button.type = "button";
      button.innerHTML = '<svg width="15" height="15" fill="currentColor" aria-hidden="true"><use href="#iconBack" xlink:href="#iconBack"></use></svg>';
      button.append(t(entry.fromFormula ? "equation.returnFormula" : "equation.return"));
      host.append(button);
      doc.body.append(host);
      const controller = new AbortController();
      const opts = {signal:controller.signal, capture:true};
      let deadline = win.performance.now() + lifetime;
      let timer = 0, frame = 0, expiry = 0;
      let hovering = false, arrived = true, visible = false;
      clear = immediate => {
        clear = () => {};
        controller.abort();
        host.onpointerenter = host.onpointerleave = button.onfocus = button.onblur = button.onclick = null;
        win.clearTimeout(expiry);
        win.clearTimeout(timer);
        win.cancelAnimationFrame(frame);
        motion.close(host, () => host.remove(), immediate || !visible);
      };
      function paintLife() {
        if (controller.signal.aborted) return;
        const life = Math.min(1, (deadline - win.performance.now()) / (lifetime / 4));
        if (life <= 0) return reset();
        host.style.opacity = String(life);
        if (life < 1) frame = win.requestAnimationFrame(paintLife);
      }
      function renew() {
        deadline = win.performance.now() + lifetime;
        win.clearTimeout(expiry);
        expiry = win.setTimeout(tick, lifetime);
      }
      function tick() {
        if (controller.signal.aborted) return;
        win.clearTimeout(timer);
        win.cancelAnimationFrame(frame);
        const now = win.performance.now();
        if (now >= deadline) return reset();
        if (!block.isConnected || block.dataset.nodeId !== id) return reset();
        if (hovering || doc.activeElement === button) renew();
        paintLife();
        if (controller.signal.aborted) return;
        const rect = block.getBoundingClientRect();
        const view = editorViewport(win);
        const pane = block.closest(".protyle-content")?.getBoundingClientRect() ?? view;
        const top = Math.max(view.top, pane.top);
        const right = Math.min(view.right, pane.right, rect.right);
        const left = Math.max(view.left, pane.left);
        const show = rect.width > 0 && rect.bottom > top && rect.top < Math.min(view.bottom,pane.bottom)
          && right > left && rect.left < right && (arrived || hovering || doc.activeElement === button ||
            block.matches(":hover,:focus-within") || block.contains(doc.getSelection()?.focusNode ?? null));
        host.hidden = !show;
        if (show) {
          host.style.left = Math.max(left, right - host.offsetWidth - 12) + "px";
          host.style.top = Math.max(top, rect.top - host.offsetHeight) + "px";
          if (!visible) motion.open(button);
        }
        visible = show;
        timer = win.setTimeout(tick, 100);
      }
      host.onpointerenter = () => { hovering = true; tick(); };
      host.onpointerleave = () => {
        if (hovering && win.performance.now() < deadline) renew();
        hovering = false;
        tick();
      };
      block.addEventListener("pointerenter", tick, opts);
      block.addEventListener("focusin", tick, opts);
      button.onfocus = button.onblur = tick;
      doc.addEventListener("pointerdown", event => {
        if (!host.contains(event.target as Node)) { arrived = false; tick(); }
      }, opts);
      doc.addEventListener("keydown", event => {
        if (event.key === "Escape" && visible) { trail.length = 0; clear(false); }
        else if (event.key !== "Tab") arrived = false;
      }, opts);
      doc.addEventListener("scroll", tick, opts);
      win.addEventListener("resize", tick, opts);
      button.onclick = () => {
        if (win.performance.now() >= deadline) return reset();
        clear(false);
        trail.pop();
        const reveal = (node: HTMLElement) => {
          const links = entry.fromFormula ? [] : matching(node, id);
          const link = links.includes(anchor) ? anchor : links[index] ?? node;
          if (pane?.isConnected && pane.contains(link)) {
            pane.scrollTop = entry.top;
            pane.scrollLeft = entry.left;
          }
          const rect = link.getBoundingClientRect();
          const viewport = pane?.getBoundingClientRect();
          if (!viewport || !pane?.contains(link) || rect.top < viewport.top || rect.bottom > viewport.bottom)
            link.scrollIntoView({block:"center", inline:"nearest"});
          link.focus({preventScroll:true});
          const previous = trail[trail.length-1];
          if (previous) { motion.reset(); show(previous); }
        };
        if (source.dataset.nodeId === sourceId && source.getClientRects().length) reveal(source);
        else if (open(sourceId)) locate(sourceId, root, reveal);
        else reset();
      };
      renew();
      tick();
    });
  }
  return {begin, visitBacklink: (formula: HTMLElement, id: string) => begin(formula, id, true), reset};
}
