import { tokenizeMathSource } from "./math-language.ts";
import { resolveEditorTypstDraft } from "../features/formula-editor/preview-source.ts";
import { findMatchingBracket } from "../features/formula-editor/brackets.ts";

export type HoverProbe = (body: string, raw: boolean, signal: AbortSignal) => Promise<SVGSVGElement | null>;
export type ExpressionHover = {
  preview: (source: string) => Element | null;
  probe: HoverProbe;
  mathml?: (body: string) => Element | null;
  previewHost?: HTMLElement;
};

const marker = "#1a7bc3";

// Work in UTF-16 offsets, as used by both the textarea and syntax mirror.
export function expressionAt(source: string, offset: number) {
  const tokens = tokenizeMathSource(source, "typst");
  const index = tokens.findIndex(t => t.from <= offset && offset < t.to);
  const token = tokens[index];
  if (!token || token.kind === "comment" || !token.text.trim()) return null;
  let { from, to } = token;
  if (token.kind === "bracket" || tokens[index + 1]?.text === "(" && /^(function|identifier|keyword|symbol)$/.test(token.kind)) {
    const pair = findMatchingBracket(source, token.kind === "bracket" ? to : to + 1);
    if (!pair.matched) return null;
    const open = tokens.findIndex(t => t.from === pair.from);
    const fn = tokens[open - 1];
    from = fn && /^(function|identifier|keyword|symbol)$/.test(fn.kind) && source[pair.from] === "(" ? fn.from : pair.from;
    to = pair.to + 1;
  } else if (token.kind === "operator") {
    if (/^[,;]$/.test(token.text)) return null;
    // Stop at the enclosing argument boundaries, skipping nested calls.
    const edge = (step: number) => {
      let depth = 0;
      let end = step < 0 ? from : to;
      for (let i = index + step; tokens[i]; i += step) {
        const t = tokens[i];
        if (t.kind === "bracket") depth += "([{".includes(t.text) ? step : -step;
        if (depth < 0 || !depth && (/^[,;]$/.test(t.text) || t.kind === "comment" ||
            (/^[_^/]$/.test(token.text) && /^[+=<>-]$/.test(t.text)))) break;
        if (t.text.trim()) end = step < 0 ? t.from : t.to;
      }
      return end;
    };
    from = edge(-1);
    to = edge(1);
  }
  // A base owns its attachments. Hovering inside a script still selects the inner atom.
  let next = tokens.findIndex(t => t.from === to);
  while (next >= 0 && /^[_^]$/.test(tokens[next]?.text)) {
    let arg = next + 1;
    while (tokens[arg]?.kind === "plain" && !tokens[arg].text.trim()) arg++;
    const atom = tokens[arg];
    if (!atom || atom.kind === "comment" || atom.kind === "operator") break;
    const open = atom.kind === "bracket" ? atom : tokens[arg + 1]?.text === "(" ? tokens[arg + 1] : null;
    if (open) {
      const pair = findMatchingBracket(source, open.to);
      if (!pair.matched || pair.from !== open.from) break;
      to = pair.to + 1;
      next = tokens.findIndex(t => t.from === to);
    } else {
      to = atom.to;
      next = arg + 1;
    }
  }
  return { from, to };
}

export function markedExpression(body: string, from: number, to: number) {
  if (body.toLowerCase().includes(marker.slice(1))) return null;
  return body.slice(0, from) + '#text(fill: rgb("' + marker + '"), $' + body.slice(from, to) + '$)' + body.slice(to);
}

// The renderer emits one use per glyph and separate paths for rules and radicals.
// Compare paint order, never character counts (a function may draw many glyphs).
export function locatePaint(probe: Element, preview: Element) {
  const selector = ".typst-text use, .typst-shape";
  const marked = probe.querySelectorAll(selector);
  const actual = preview.querySelectorAll(selector);
  if (marked.length !== actual.length) return [];
  const result: Element[] = [];
  for (let i = 0; i < marked.length; i++) {
    const item = marked[i];
    if (item.localName !== actual[i].localName) return [];
    const paint = item.localName === "use" ? item.closest(".typst-text") : item;
    if (paint?.getAttribute("fill")?.toLowerCase() === marker ||
        paint?.getAttribute("stroke")?.toLowerCase() === marker) result.push(actual[i]);
  }
  return result;
}

const placeholder = "918273645";

// In MathML a substituted atom can stand for an entire mfrac, msqrt or mrow.
// Follow the placeholder only while its ancestor structure agrees.
export function locateMathMl(probe: Element, preview: Element): Element | null {
  if (probe.localName === "mn" && probe.textContent === placeholder) return preview;
  if (probe.localName !== preview.localName || probe.children.length !== preview.children.length) return null;
  const index = [...probe.children].findIndex(child => child.textContent?.includes(placeholder));
  return index < 0 ? null : locateMathMl(probe.children[index], preview.children[index]);
}

function backdrop(doc: Document, rects: DOMRect[], clip?: DOMRect) {
  if (!rects.length) return;
  const left = Math.max(clip?.left ?? 0, Math.min(...rects.map(r => r.left)) - 3);
  const top = Math.max(clip?.top ?? 0, Math.min(...rects.map(r => r.top)) - 2);
  const right = Math.min(clip?.right ?? Infinity, Math.max(...rects.map(r => r.right)) + 3);
  const bottom = Math.min(clip?.bottom ?? Infinity, Math.max(...rects.map(r => r.bottom)) + 2);
  if (right <= left || bottom <= top) return;
  const box = doc.createElement("div");
  box.setAttribute("aria-hidden", "true");
  box.style.cssText = `position:fixed;pointer-events:none;z-index:2147483646;border-radius:5px;
    left:${left}px;top:${top}px;width:${right-left}px;height:${bottom-top}px;
    background:color-mix(in srgb,var(--typst-math-hover, #2563eb) 18%,transparent)`;
  doc.body.append(box);
  const motion = !doc.defaultView?.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
  if (motion) box.animate?.([{ opacity: 0, transform: "scale(.97)" }, { opacity: 1, transform: "none" }],
    { duration: 115, easing: "ease-out" });
  return () => {
    if (motion && box.animate) {
      box.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 80, fill: "forwards" });
      doc.defaultView?.setTimeout(() => box.remove(), 90);
    } else box.remove();
  };
}

export function installExpressionHover(field: HTMLTextAreaElement, ink: HTMLElement,
    enabled: () => boolean, options: ExpressionHover) {
  const doc = field.ownerDocument;
  const win = doc.defaultView!;
  const listeners = new win.AbortController();
  const { signal } = listeners;
  let target: Element | null = null;
  let timer: number | undefined;
  let pending: AbortController | undefined;
  let composing = false;
  const remove: Array<(() => void) | undefined> = [];
  function clear() {
    win.clearTimeout(timer);
    pending?.abort();
    target = null;
    for (const dispose of remove.splice(0)) dispose?.();
  }
  async function show(node: Element, source: string) {
    if (!node.isConnected || source !== field.value || !enabled()) return;
    const parsed = resolveEditorTypstDraft(source, "typst");
    if (!parsed) return;
    const spans = [...ink.querySelectorAll("[data-token],[data-typst-token]")];
    let cursor = 0;
    const parts = spans.map(span => {
      const from = cursor;
      cursor += span.textContent?.length ?? 0;
      return { span, from, to: cursor };
    });
    const part = parts.find(p => p.span === node);
    if (!part || cursor !== source.length) return;
    const range = expressionAt(parsed.content, part.from - parsed.offset);
    if (!range) return;
    const selected = parts.filter(p => p.to > range.from + parsed.offset && p.from < range.to + parsed.offset);
    const lines = new Map<number, DOMRect[]>();
    for (const { span } of selected) for (const rect of span.getClientRects()) {
      if (!rect.width) continue;
      const line = Math.round(rect.top);
      if (!lines.has(line)) lines.set(line, []);
      lines.get(line)!.push(rect);
    }
    const clip = field.getBoundingClientRect();
    for (const line of lines.values()) remove.push(backdrop(doc, line, clip));
    const paint = async () => {
      if (field.value !== source || !node.isConnected) return;
      const svg = options.preview(source);
      if (!svg) {
        // The dialog debounces its render. Resume a stationary hover on mount.
        if (options.previewHost) {
          const observer = new win.MutationObserver(() => {
            if (!options.preview(source)) return;
            observer.disconnect();
            if (target === node) void paint().catch(() => {});
          });
          observer.observe(options.previewHost, { childList: true });
          remove.push(() => observer.disconnect());
        }
        return;
      }
      let elements = [svg];
      if (parsed.content.slice(range.from, range.to).trim() !== parsed.content.trim()) {
        if (svg.localName === "math") {
          if (parsed.content.includes(placeholder)) return;
          const math = options.mathml?.(parsed.content.slice(0, range.from) + placeholder + parsed.content.slice(range.to));
          const match = math && locateMathMl(math, svg);
          if (match) remove.push(backdrop(doc, [match.getBoundingClientRect()]));
          return;
        }
        const body = markedExpression(parsed.content, range.from, range.to);
        if (!body) return;
        const controller = pending = new win.AbortController();
        const probe = await options.probe(body, parsed.raw, controller.signal);
        if (!probe || controller.signal.aborted || field.value !== source || options.preview(source) !== svg) return;
        elements = locatePaint(probe, svg);
      }
      remove.push(backdrop(doc, elements.map(el => el.getBoundingClientRect())));
    };
    await paint();
  }
  field.addEventListener("mousemove", event => {
    if (composing || event.buttons || !enabled()) return clear();
    const previous = ink.style.pointerEvents;
    let hit: Element | undefined;
    try {
      ink.style.pointerEvents = "auto";
      hit = doc.elementsFromPoint(event.clientX, event.clientY).find(el =>
        el.parentNode === ink && el.matches("[data-token],[data-typst-token]"));
    } finally { ink.style.pointerEvents = previous; }
    if (hit === target) return;
    clear();
    if (!hit) return;
    target = hit;
    const source = field.value;
    timer = win.setTimeout(() => { void show(hit, source).catch(() => { /* Keep source feedback if probing fails. */ }); }, 300);
  }, { signal });
  field.addEventListener("compositionstart", () => { composing = true; clear(); }, { signal });
  field.addEventListener("compositionend", () => { composing = false; }, { signal });
  for (const event of ["mouseleave", "pointerdown", "keydown", "input", "blur"]) field.addEventListener(event, clear, { signal });
  win.addEventListener("scroll", clear, { capture: true, signal });
  win.addEventListener("resize", clear, { signal });
  return () => { listeners.abort(); clear(); };
}
