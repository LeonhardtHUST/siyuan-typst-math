import { t } from "../../i18n/index.ts";

type Job = { source:string; abort:AbortController; preview?:HTMLElement };
type Render = (source: string, display: "inline" | "block", signal: AbortSignal) => Promise<SVGSVGElement | null>;
const sidebar = ".ai-sidebar";
const messages = ".ai-sidebar__messages";
const toolbar = ".ai-sidebar__header .ai-sidebar__actions";
const math = '.language-math[data-content][data-math-rendered="true"]:is(span,div)';
const marker = "data-typst-chat-preview";
const toggle = "data-typst-chat-engine";

// Typst mark from Simple Icons (see CREDITS.md). TeX uses a lowered E.
const engineMarks = {
  typst: "M12.654 17.846c0 1.114.16 1.861.479 2.242.32.381.901.572 1.743.572.872 0 1.99-.44 3.356-1.319l.871 1.45C16.547 22.931 14.44 24 12.785 24c-1.656 0-2.964-.395-3.922-1.187-.959-.82-1.438-2.256-1.438-4.307V6.989H5.246l-.349-1.626 2.528-.791V2.418L12.654 0v4.835l5.142-.395-.48 2.857-4.662-.176v10.725Z",
  katex: [
    "M0 2h10v4H9C9 3.8 8.4 3 6 3v11h2v1H2v-1h2V3C1.6 3 1 3.8 1 6H0Z",
    "M8 7h10v4h-1c0-2.5-1-3-3-3h-2v5h2q1 0 1-2h1v5h-1q0-2-1-2h-2v5h2q3 0 3.5-3h1L18 20H8v-1h2V8H8Z",
    "M18 2h6v1h-2l3 4.3L28 3h-2V2h5v1h-1.6l-3.8 5.3 4 5.7H31v1h-6v-1h2l-3-4.4-3 4.4h2v1h-5v-1h1.6l3.8-5.4L19.5 3H18Z",
  ].join(""),
};

function engineIcon(doc: Document, engine: keyof typeof engineMarks) {
  const ns = "http://www.w3.org/2000/svg";
  const svg = doc.createElementNS(ns, "svg");
  svg.setAttribute("viewBox", engine === "typst" ? "0 0 24 24" : "0 0 31 22");
  svg.setAttribute("aria-hidden", "true");
  const path = doc.createElementNS(ns, "path");
  path.setAttribute("d", engineMarks[engine]);
  svg.append(path);
  return svg;
}

// Copilot owns the original nodes and data-content (also used by copy/export).
// Mount a sibling preview only when the current source compiled successfully.
export function installCopilotChat(doc: Document, initialTypst: boolean, render: Render) {
  const win = doc.defaultView;
  if (!win?.MutationObserver || !doc.body) return {setTypst(_enabled:boolean) {}, dispose() {}};
  let disposed = false;
  let typst = initialTypst;
  const panels = new Map<HTMLElement, HTMLButtonElement>();
  const jobs = new Map<HTMLElement, Job>();
  const queue = new Set<HTMLElement>();
  let running = 0;
  const style = doc.createElement("style");
  style.textContent = `
    .ai-sidebar__actions > button[data-typst-chat-engine] {
      display: inline-flex; align-items: center; justify-content: center;
      box-sizing: border-box; flex: none; width: 28px; min-width: 0; height: 28px;
      padding: 0; border-radius: 6px; color: var(--b3-theme-on-surface, inherit);
    }
    .ai-sidebar__actions > button[data-typst-chat-engine]:not(:hover,:active) {
      background: transparent;
    }
    .ai-sidebar__actions > button[data-typst-chat-engine] > svg {
      width: 22px; height: 17px; margin: 0; fill: currentColor; pointer-events: none;
    }
    .ai-sidebar__actions > button[data-typst-chat-engine]:focus-visible {
      outline: 2px solid var(--b3-theme-primary, Highlight);
      outline-offset: 1px;
    }
    .ai-sidebar__messages .language-math:has(> [data-typst-chat-preview]) > :not([data-typst-chat-preview]) {
      display: none !important;
    }
    .ai-sidebar__messages div.language-math > [data-typst-chat-preview] {
      display: block; overflow-x: auto; margin-block: .5em; scrollbar-width: thin;
    }`;
  const retire = (el: HTMLElement) => {
    const job = jobs.get(el);
    queue.delete(el);
    jobs.delete(el);
    job?.abort.abort();
    job?.preview?.remove();
  };
  const active = (el: HTMLElement) => {
    const panel = el.closest<HTMLElement>(sidebar);
    return typst && el.isConnected && panel && panels.has(panel) &&
      el.matches(math) && el.closest(messages)?.closest(sidebar) === panel &&
      !el.closest('pre,code,[contenteditable="true"],.protyle-wysiwyg') &&
      el.querySelector(":scope > :is(.katex,.katex-display,.katex-error)");
  };
  const update = async (el: HTMLElement) => {
    const source = el.dataset.content ?? "";
    if (!source.trim() || source.length > 32768 || !active(el)) return;
    if (jobs.has(el)) return;
    const job: Job = {source, abort:new AbortController()};
    jobs.set(el, job);
    try {
      const block = el.tagName === "DIV";
      const svg = await render(source, block ? "block" : "inline", job.abort.signal);
      if (!svg || jobs.get(el) !== job || el.dataset.content !== source || !active(el)) return;
      const preview = doc.createElement("span");
      preview.setAttribute(marker, "");
      preview.setAttribute("role", "math");
      preview.setAttribute("aria-label", source);
      preview.attachShadow({mode:"open"}).append(svg);
      job.preview = preview;
      el.append(preview);
    } catch {
      // A mixed LaTeX/Typst answer can contain unsupported formulas. Keep KaTeX.
    }
  };
  // Limit chat work so a long answer cannot fill the shared compiler queue.
  function pump() {
    while (!disposed && typst && running < 2 && queue.size) {
      const el = queue.values().next().value!;
      queue.delete(el);
      running++;
      void update(el).finally(() => { running--; pump(); });
    }
  }
  function setTypst(enabled:boolean) {
    typst = enabled;
    sync();
  }
  function sync() {
    if (disposed) return;
    let removed = false;
    for (const [panel, button] of panels) {
      if (!panel.isConnected || button.parentElement !== panel.querySelector(toolbar) || !panel.querySelector(messages)) {
        button.remove();
        panels.delete(panel);
        removed = true;
      }
    }
    if (removed) {
      observer.disconnect();
      observer.observe(doc.body, {childList:true, subtree:true});
      for (const panel of panels.keys()) observePanel(panel);
    }
    for (const panel of doc.querySelectorAll<HTMLElement>(sidebar)) {
      const bar = panel.querySelector<HTMLElement>(toolbar);
      if (!bar || panels.has(panel) || !panel.querySelector(messages)) continue;
      const button = doc.createElement("button");
      button.type = "button";
      button.className = "b3-button b3-button--text";
      button.setAttribute(toggle, "");
      button.onclick = () => setTypst(!typst);
      panels.set(panel, button);
      observePanel(panel);
      bar.prepend(button);
      if (!style.isConnected) doc.head.append(style);
    }
    queue.clear();
    for (const [el, job] of jobs) {
      if (!active(el) || el.dataset.content !== job.source || (job.preview && job.preview.parentNode !== el)) retire(el);
    }
    for (const [panel, button] of panels) {
      // A DOM clone keeps the marker but loses its shadow root.
      for (const copy of panel.querySelectorAll<HTMLElement>(messages + " [" + marker + "]")) {
        if (!copy.shadowRoot) copy.remove();
      }
      const label = typst ? "Typst" : "KaTeX";
      const engine = typst ? "typst" : "katex";
      if (button.getAttribute(toggle) !== engine) {
        button.replaceChildren(engineIcon(doc, engine));
        button.setAttribute(toggle, engine);
      }
      button.title = t("copilot.chat.switch", {engine:typst ? "KaTeX" : "Typst"});
      button.setAttribute("aria-label", label + " / " + button.title);
      if (typst) for (const el of panel.querySelectorAll<HTMLElement>(messages + " " + math)) {
        if (!jobs.has(el)) queue.add(el);
      }
    }
    pump();
  }
  function observePanel(panel: HTMLElement) {
    observer.observe(panel, {
      childList:true, subtree:true, attributeFilter:["data-content","data-math-rendered"],
    });
  }
  const relevant = ".ai-sidebar,.ai-sidebar__header,.ai-sidebar__actions,.ai-sidebar__messages";
  const observer = new win.MutationObserver(records => {
    for (const record of records) {
      const target = record.target as Element;
      if (typst && target.matches?.(".language-math") && target.closest(sidebar)) {
        if (record.type === "childList" && [...record.addedNodes, ...record.removedNodes].every(n =>
          (n as Element).hasAttribute?.(marker))) continue;
        sync();
        return;
      }
      if (record.type === "attributes") continue;
      const inside = target.closest?.(sidebar);
      const selector = !inside ? sidebar : typst ? relevant + ",.language-math" : relevant;
      for (const n of [...record.addedNodes, ...record.removedNodes]) {
        const el = n as Element;
        if (el.nodeType !== 1 || el.hasAttribute(marker)) continue;
        if (el.matches(selector) || (el.childElementCount && el.querySelector(selector)) ||
            (el.hasAttribute(toggle) && !el.isConnected)) {
          sync();
          return;
        }
      }
    }
  });
  observer.observe(doc.body, {childList:true, subtree:true});
  sync();
  function dispose() {
    disposed = true;
    observer.disconnect();
    queue.clear();
    for (const el of jobs.keys()) retire(el);
    for (const button of panels.values()) button.remove();
    panels.clear();
    style.remove();
  }
  return {setTypst, dispose};
}

type ModeListener = (mode: unknown) => Promise<void>;
type Client = { kernel?: { rpc?: {
  bind(method: string, handler: ModeListener): void;
  unbind(method: string, handler: ModeListener): void;
} } };

export function listenForGlobalMode(plugin: unknown, listener: ModeListener) {
  const rpc = (plugin as Client).kernel?.rpc;
  if (!rpc?.bind) return () => {};
  rpc.bind("formulaGlobalMode", listener);
  return () => rpc.unbind("formulaGlobalMode", listener);
}
