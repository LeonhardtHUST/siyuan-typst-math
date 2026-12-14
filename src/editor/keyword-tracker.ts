import { resolveEditorTypstDraft } from "../features/formula-editor/preview-source.ts";
import { currentLocale } from "../i18n/index.ts";
import { collectFormulaCandidates, indexFormulaSnapshot } from "../features/formula-index/index.ts";
import { loadSavedFormulaIndex } from "../features/formula-index/saved.ts";
import { earlier, keywordProbe, keywords, mapPaint, type Keyword, type Location, type Occurrence } from "./keyword-index.ts";
import { backdrop } from "./expression-hover.ts";
import { panelPopupMotion } from "./panel-motion.ts";
import { editorViewport } from "./panel-viewport.ts";
import { scrollHover } from "./hover-scroll.ts";

type Options = {
  documentId: (element: HTMLElement) => string | null;
  admit: (element: HTMLElement) => boolean;
  defaultTypst: (root: HTMLElement) => boolean;
  decode: (source: string) => string;
  openBlock: (id: string) => boolean;
  preview: (element: HTMLElement) => { output: Element; source: string } | null;
  probe: (element: HTMLElement, body: string, raw: boolean, signal: AbortSignal) => Promise<SVGSVGElement | null>;
};
type Editor = { element: HTMLElement; box: HTMLTextAreaElement; overlay: HTMLElement; enabled: () => boolean };
type Target = { element: HTMLElement; source: string; word: Keyword; ink: Element[]; editor?: Editor; output?: Element };

export function installKeywordTracker(doc: Document, options: Options, readSaved = loadSavedFormulaIndex) {
  const win = doc.defaultView!;
  const life = new AbortController();
  const { signal } = life;
  const editors = new WeakMap<EventTarget, Editor>();
  const zh = currentLocale() === "zh_CN";
  const label = (cn: string, en: string) => zh ? cn : en;
  let cache: { id: string; typst: boolean; controller: AbortController; rows: Promise<Location[]> } | undefined;
  function invalidate() {
    cache?.controller.abort();
    cache = undefined;
  }
  function saved(id: string, root: HTMLElement) {
    const typst = options.defaultTypst(root);
    if (cache?.id !== id || cache.typst !== typst) {
      invalidate();
      const controller = new AbortController();
      const timeout = win.setTimeout(() => controller.abort(), 15000);
      const rows = readSaved(doc, id, controller.signal).finally(() => win.clearTimeout(timeout)).then(index => {
        if (index.ok === false) throw new Error(index.reason);
        return index.formulas.rows.map(({ locator }) => {
          const override = index.overrides.get(locator.blockId);
          const enabled = override ? override === "typst" : typst;
          return {
            blockId: locator.blockId, slot: locator.slot,
            source: enabled || /^\\t(?:raw)?\{/.test(locator.source) ? options.decode(locator.source) : "",
          };
        });
      });
      cache = { id, typst, controller, rows };
      void rows.catch(() => { if (cache?.controller === controller) cache = undefined; });
    }
    return cache.rows;
  }
  const card = doc.createElement("div");
  card.setAttribute("data-typst-keywords", "");
  card.style.cssText = `position:fixed;z-index:2147483647;box-sizing:border-box;padding:8px;border-radius:9px;
    background:var(--b3-theme-background,#fff);color:var(--b3-theme-on-background,#333);
    box-shadow:var(--b3-dialog-shadow,0 4px 20px #0003);font:13px/1.5 var(--b3-font-family,system-ui);
    overflow:auto;overscroll-behavior:contain;width:340px;overflow-wrap:anywhere`;
  let active: Target | undefined;
  let jump: (() => void) | undefined;
  let requested = false;
  let loading = false;
  let highlight: (() => void) | undefined;
  let feedback: (() => void) | undefined;
  const motion = panelPopupMotion("typst-keywords");
  const wheel = (event: WheelEvent) => scrollHover(event, card);
  let delay = 0;
  function retire() {
    card.remove();
    card.replaceChildren();
  }
  function clear(immediate = false) {
    win.clearTimeout(delay);
    if (card.isConnected) win.removeEventListener("wheel", wheel, true);
    active = undefined;
    requested = loading = false;
    jump = undefined;
    highlight?.();
    highlight = undefined;
    if (immediate) { motion.reset(); retire(); }
    else if (card.isConnected && !card.inert) motion.close(card, retire);
  }
  const valid = (target: Target) => active === target && target.element.isConnected && target.ink[0].isConnected &&
    (target.editor ? target.editor.box.value === target.source : options.preview(target.element)?.output === target.output);
  function show(target: Target, message: string, hits: Occurrence[] = [], navigate?: (row: Occurrence) => void) {
    const opening = !card.isConnected || card.inert;
    if (opening) { motion.reset(); card.scrollTop = 0; }
    card.style.pointerEvents = "";
    card.setAttribute("role", "group");
    card.inert = false;
    card.removeAttribute("aria-hidden");
    card.replaceChildren();
    const title = doc.createElement("div");
    title.style.cssText = "padding:3px 7px 6px;font-weight:600";
    title.textContent = target.word.name + " · " + message;
    card.setAttribute("aria-label", title.textContent);
    card.append(title);
    for (const row of hits.slice(0, 100)) {
      const item = doc.createElement("button");
      item.type = "button";
      item.className = "b3-button b3-button--text";
      item.style.cssText = "display:block;width:100%;text-align:start;padding:7px;white-space:pre-wrap;overflow-wrap:anywhere;color:inherit;font-family:var(--b3-font-family-code,monospace)";
      const name = doc.createElement("strong");
      name.style.color = "var(--b3-theme-primary)";
      name.textContent = row.source.slice(row.from, row.to);
      item.append((row.ordinal ? "№" + row.ordinal + "   " : "") + row.source.slice(Math.max(0, row.from - 32), row.from),
        name, row.source.slice(row.to, row.to + 48));
      item.onmousedown = event => event.preventDefault();
      item.onclick = event => { event.stopPropagation(); navigate?.(row); };
      card.append(item);
    }
    if (opening) {
      doc.body.append(card);
      win.addEventListener("wheel", wheel, { capture: true, passive: false });
    }
    const view = editorViewport(win);
    card.style.maxWidth = view.width + "px";
    card.style.maxHeight = view.height * .45 + "px";
    const rect = target.ink[0].getBoundingClientRect();
    card.style.left = Math.max(view.left, Math.min(rect.left, view.right - card.offsetWidth)) + "px";
    card.style.top = Math.max(view.top, rect.bottom + card.offsetHeight < view.bottom
      ? rect.bottom : rect.top - card.offsetHeight) + "px";
    if (opening) motion.open(card);
  }
  async function lookup(target: Target) {
    if (!valid(target)) return clear();
    const root = target.element.closest<HTMLElement>(".protyle-wysiwyg");
    const id = options.documentId(target.element);
    if (!root || !id) return clear();
    const live = indexFormulaSnapshot(id, collectFormulaCandidates(root, options.admit));
    if (!live.ok) return clear();
    const { byOwner } = live;
    const current = live.rows.find(row => row.node === target.element)?.locator;
    if (!current) return clear();
    const { blockId, slot } = current;
    const rows = await saved(id, root).catch(() => []);
    if (active !== target) return;
    if (!valid(target) || options.documentId(target.element) !== id) return clear();
    const { hits, complete } = earlier(rows, { blockId, slot, source: target.source }, target.word);
    function navigate(row: Occurrence) {
      if (!valid(target) || options.documentId(target.element) !== id) return;
      clear();
      if (target.editor && row.blockId === blockId && row.slot === slot) {
        target.editor.box.focus();
        target.editor.box.setSelectionRange(row.from, row.to);
        return;
      }
      const node = byOwner.get(row.blockId)?.[row.slot]?.node;
      if (node && node.isConnected && options.decode(node.getAttribute("data-content") ?? "") === row.source) {
        node.scrollIntoView({ block: "center", inline: "nearest" });
        void markDestination(node, row).catch(() => { /* The formula is already in view. */ });
      } else options.openBlock(row.blockId);
    }
    jump = hits.length ? () => navigate(hits[0]) : undefined;
    loading = false;
    if (requested && jump) return jump();
    requested = false;
    const message = !complete ? label("仅当前公式", "Current formula only") :
      hits.length ? label("此前出现", "Earlier occurrences") + " · " + (hits.length > 100 ? "100+" : hits.length)
        : label("首次出现", "First occurrence");
    show(target, message, hits, navigate);
  }
  function activate(target: Target) {
    if (active?.ink[0] === target.ink[0] && active.source === target.source) return;
    clear();
    active = target;
    loading = true;
    if (target.editor) {
      const span = target.ink[0] as HTMLElement;
      const { backgroundColor, borderRadius } = span.style;
      const box = target.editor.box;
      const cursor = box.style.cursor;
      span.setAttribute("data-typst-tracked", "");
      span.style.backgroundColor = "var(--b3-theme-primary-lightest,#cce2ff)";
      span.style.borderRadius = "4px";
      box.style.cursor = "pointer";
      highlight = () => {
        span.removeAttribute("data-typst-tracked");
        Object.assign(span.style, { backgroundColor, borderRadius });
        box.style.cursor = cursor;
      };
    } else if (target.output) {
      highlight = backdrop(doc, target.ink.map(el => el.getBoundingClientRect()), { preview: target.output });
    }
    delay = win.setTimeout(() => {
      if (!valid(target)) return clear();
      show(target, label("查询中…", "Searching…"));
      void lookup(target).catch(() => { if (active === target) clear(); });
    }, 110);
  }
  const paints = new WeakMap<Element, Map<Keyword, Element[]>>();
  async function glyphs(element: HTMLElement, source: string, output: Element, signal: AbortSignal) {
    const cached = paints.get(output);
    if (cached) return cached;
    const words = keywords(source);
    const map = new Map<Keyword, Element[]>();
    if (words.length > 128) { paints.set(output, map); return map; }
    if (output.localName === "math") {
      const identifiers = [...output.querySelectorAll("mi")];
      for (const name of new Set(words.map(w => w.name))) {
        const nodes = identifiers.filter(el => el.textContent?.normalize("NFKC") === name);
        const named = words.filter(w => w.name === name);
        if (nodes.length === named.length) nodes.forEach((node, i) => map.set(named[i], [node]));
      }
    } else {
      const plan = keywordProbe(source, words);
      if (plan) {
        const probe = await options.probe(element, plan.body, false, signal);
        if (!probe || signal.aborted) return;
        for (const [word, ink] of mapPaint(output, probe, plan.colors)) map.set(word, ink);
      }
    }
    if (signal.aborted || options.preview(element)?.output !== output) return;
    paints.set(output, map);
    return map;
  }
  async function markDestination(element: HTMLElement, row: Occurrence) {
    feedback?.();
    const preview = options.preview(element);
    if (!preview) return;
    const controller = new AbortController();
    let unmark: (() => void) | undefined;
    let timer = 0;
    const finish = () => {
      controller.abort();
      win.clearTimeout(timer);
      unmark?.();
      feedback = undefined;
    };
    feedback = finish;
    const { source, output } = preview;
    const map = await glyphs(element, source, output, controller.signal).catch(() => undefined);
    if (controller.signal.aborted) return;
    if (!map || !element.isConnected) return finish();
    const offset = resolveEditorTypstDraft(row.source, "typst")?.offset ?? 0;
    for (const [word, ink] of map) {
      if (word.from !== row.from - offset || word.name !== row.name) continue;
      ink[0].scrollIntoView({ block: "nearest", inline: "nearest" });
      unmark = backdrop(doc, ink.map(item => item.getBoundingClientRect()), { preview: output });
      timer = win.setTimeout(finish, 1400);
      return;
    }
    finish();
  }
  let pending: { element: HTMLElement; output: Element; clicked?: boolean; cancel: () => void } | undefined;
  let last: MouseEvent | undefined;
  function cancelProbe() { pending?.cancel(); pending = undefined; }
  function reset() { last = undefined; cancelProbe(); clear(); }
  function match(element: HTMLElement, source: string, output: Element, map: Map<Keyword, Element[]>) {
    if (!last) return;
    const { clientX: x, clientY: y } = last;
    for (const [word, ink] of map) {
      if (ink.some(el => {
        const r = el.getBoundingClientRect();
        return x >= r.left - 1 && x <= r.right + 1 && y >= r.top - 1 && y <= r.bottom + 1;
      })) return activate({ element, source, output, word, ink });
    }
    clear();
  }
  function preview(element: HTMLElement) {
    const data = options.preview(element);
    if (!data) return reset();
    const { source, output } = data;
    if (pending?.output === output) return;
    cancelProbe();
    const existing = paints.get(output);
    if (existing) return match(element, source, output, existing);
    clear();
    const controller = new AbortController();
    const timer = win.setTimeout(async () => {
      try {
        const map = await glyphs(element, source, output, controller.signal);
        if (!map || controller.signal.aborted) return;
        match(element, source, output, map);
        if (active && pending?.clicked) requested = true;
      } catch { /* Never infer an identifier from an unmatched render. */ }
      finally { if (pending?.output === output && !controller.signal.aborted) pending = undefined; }
    }, 90);
    pending = { element, output, cancel() { win.clearTimeout(timer); controller.abort(); } };
  }
  function move(e: MouseEvent, held: boolean) {
    if (card.isConnected && card.contains(e.target as Node)) return;
    const editor = editors.get(e.target!);
    const element = editor?.element ?? (e.target as Element)?.closest?.<HTMLElement>(
      'div[data-type="NodeMathBlock"],span[data-type~="inline-math"]');
    if (!element || (e.buttons && e.type === "mousemove") || (held && !options.admit(element))) return reset();
    last = e;
    if (!held) { clear(); cancelProbe(); return; }
    if (!editor) return preview(element);
    cancelProbe();
    if (!editor.enabled()) return clear();
    const { overlay, box } = editor;
    let span: HTMLElement | undefined;
    const previous = overlay.style.pointerEvents;
    try {
      overlay.style.pointerEvents = "auto";
      span = doc.elementsFromPoint(e.clientX, e.clientY).find(el =>
        el.parentElement === overlay && el.matches("[data-typst-token],[data-token]")) as HTMLElement | undefined;
    } finally { overlay.style.pointerEvents = previous; }
    if (!span || span.dataset.start === undefined) return clear();
    if (active?.ink[0] === span && active.source === box.value) return;
    const word = keywords(box.value).find(w => w.from === Number(span.dataset.start));
    if (word) activate({ element, word, source: box.value, editor, ink: [span] });
    else clear();
  }
  const capture = { signal, capture: true };
  doc.addEventListener("mousemove", e => {
    if (!e.ctrlKey && !e.metaKey && !active && !pending) { last = e; return; }
    move(e, e.ctrlKey || e.metaKey);
  }, capture);
  doc.addEventListener("keydown", e => {
    if (e.key === "Escape" && (active || pending)) {
      e.preventDefault();
      e.stopImmediatePropagation();
      reset();
    }
    else if (!e.repeat && last && (e.key === "Control" || e.key === "Meta")) move(last, true);
  }, capture);
  doc.addEventListener("keyup", e => {
    if ((e.key === "Control" || e.key === "Meta") && !requested && !pending?.clicked) { cancelProbe(); clear(); }
  }, capture);
  function press(event: MouseEvent) {
    if (card.contains(event.target as Node)) return;
    if (event.type === "pointerdown" && (event.ctrlKey || event.metaKey)) {
      move(event, true);
    }
    if (!active && pending && (event.ctrlKey || event.metaKey) && !event.button &&
        pending.element.contains(event.target as Node)) {
      if (event.type === "click") pending.clicked = true;
      event.preventDefault();
      event.stopImmediatePropagation();
      return;
    }
    if (!active || !valid(active) || !(event.ctrlKey || event.metaKey) || event.button !== 0 ||
        !(active.editor ? event.target === active.editor.box : active.element.contains(event.target as Node))) {
      if (event.type === "pointerdown") reset();
      return;
    }
    event.preventDefault();
    event.stopImmediatePropagation();
    if (event.type === "click") {
      if (jump) jump();
      else if (loading) requested = true;
    }
  }
  doc.addEventListener("pointerdown", press, capture);
  doc.addEventListener("mousedown", press, capture);
  doc.addEventListener("click", press, capture);
  win.addEventListener("scroll", e => { if (!(e.target instanceof win.Node && card.contains(e.target))) reset(); }, capture);
  win.addEventListener("resize", reset, { signal });
  win.visualViewport?.addEventListener("resize", reset, { signal });
  win.visualViewport?.addEventListener("scroll", reset, { signal });
  win.addEventListener("blur", reset, { signal });
  doc.addEventListener("mouseleave", reset, { signal });
  return {
    bind(element: HTMLElement, box: HTMLTextAreaElement, overlay: HTMLElement, enabled: () => boolean, signal: AbortSignal) {
      let composing = false;
      editors.set(box, { element, box, overlay, enabled: () => !composing && enabled() });
      box.addEventListener("input", reset, { signal });
      box.addEventListener("compositionstart", () => { composing = true; reset(); }, { signal });
      box.addEventListener("compositionend", () => { composing = false; }, { signal });
      signal.addEventListener("abort", () => {
        editors.delete(box);
        if (active?.editor?.box === box) { last = undefined; clear(true); }
      }, { once: true });
    },
    invalidate,
    dispose() { life.abort(); feedback?.(); invalidate(); cancelProbe(); clear(true); },
  };
}
