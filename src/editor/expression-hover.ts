import { findMatchingBracket } from "../features/formula-editor/brackets.ts";
import { expressionAt } from "./expression-range.ts";
import { motionDuration } from "./motion.ts";
import { resolveEditorTypstDraft } from "../features/formula-editor/preview-source.ts";

export type HoverProbe = (body: string, raw: boolean, signal: AbortSignal) => Promise<SVGSVGElement | null>;
export type ExpressionHover = {
  bindTracker?: (box: HTMLTextAreaElement, overlay: HTMLElement, enabled: () => boolean, signal: AbortSignal) => void;
  preview: (source: string) => Element | null;
  probe: HoverProbe;
  mathml?: (body: string) => Element | null;
  previewHost?: HTMLElement | ShadowRoot;
};

const marker = "#1a7bc3";

export function markedExpression(body: string, from: number, to: number) {
  if (body.toLowerCase().includes(marker.slice(1))) return null;
  // Typst consumes a fraction operand's outer parentheses. Keep them
  // outside #text so the probe doesn't turn them into two extra glyphs.
  if (body[from] === "(" && body[to - 1] === ")" &&
      (body.slice(0, from).trimEnd().endsWith("/") || body.slice(to).trimStart().startsWith("/"))) {
    const pair = findMatchingBracket(body, from + 1);
    if (pair.matched && pair.to === to - 1) {
      from++;
      to--;
    }
  }
  // End the embedded code before an adjacent argument list or content block.
  // Otherwise Typst reads e.g. #text(...)(v, x) as a second function call.
  const separator = body[to] === "(" || body[to] === "[" ? " " : "";
  return body.slice(0, from) + '#text(fill: rgb("' + marker + '"), $' + body.slice(from, to) + '$)' + separator + body.slice(to);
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

// A space has an advance but no outline. Use the gap between the adjacent
// glyphs only when their vertical extents overlap on the same line.
export function paintBounds(preview: Element, elements: Element[], expression: string) {
  const rects = elements.map(el => el.getBoundingClientRect());
  if (expression !== "space" || rects.length !== 1 || rects[0].width > 0) return rects;
  const glyphs = [...preview.querySelectorAll(".typst-text use")];
  const index = glyphs.indexOf(elements[0]);
  const left = glyphs[index - 1]?.getBoundingClientRect();
  const right = glyphs[index + 1]?.getBoundingClientRect();
  if (!left || !right || left.right >= right.left ||
      left.bottom <= right.top || right.bottom <= left.top ||
      right.left - left.right > Math.max(left.height, right.height) * 2) return [];
  return [new DOMRect(left.right, left.top, right.left - left.right, left.height)];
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

export function backdrop(doc: Document, rects: DOMRect[], { clip, preview }:
    { clip: DOMRect; preview?: never } | { preview: Element; clip?: never }) {
  if (!rects.length) return;
  const host = (preview?.parentNode as ShadowRoot | undefined)?.host;
  if (host?.hasAttribute("data-typst-preview")) clip = host.getBoundingClientRect();
  const left = Math.max(clip?.left ?? -Infinity, Math.min(...rects.map(r => r.left)) - 3);
  const top = Math.max(clip?.top ?? -Infinity, Math.min(...rects.map(r => r.top)) - 2);
  const right = Math.min(clip?.right ?? Infinity, Math.max(...rects.map(r => r.right)) + 3);
  const bottom = Math.min(clip?.bottom ?? Infinity, Math.max(...rects.map(r => r.bottom)) + 2);
  if (right <= left || bottom <= top) return;
  const box = doc.createElement("div");
  box.setAttribute("aria-hidden", "true");
  box.style.cssText = `pointer-events:none;border-radius:5px;
    background:color-mix(in srgb,var(--typst-math-hover, #2563eb) 18%,transparent)`;
  if (preview) {
    // A sibling keeps the output first and the exported SVG/MathML untouched.
    // Measure the local origin at the current scroll offset and zoom level.
    if (!preview.parentNode) return;
    box.style.cssText += ";position:absolute;z-index:-1;left:0;top:0;width:1px;height:1px";
    preview.parentNode.appendChild(box);
    const origin = box.getBoundingClientRect();
    if (!origin.width || !origin.height) { box.remove(); return; }
    box.style.left = `${(left - origin.left) / origin.width}px`;
    box.style.top = `${(top - origin.top) / origin.height}px`;
    box.style.width = `${(right - left) / origin.width}px`;
    box.style.height = `${(bottom - top) / origin.height}px`;
  } else {
    box.style.cssText += `;position:fixed;z-index:2147483646;left:${left}px;top:${top}px;
      width:${right-left}px;height:${bottom-top}px`;
    doc.body.append(box);
  }
  const enter = motionDuration(115, doc.defaultView);
  if (enter) box.animate?.([{ opacity: 0, transform: "scale(.97)" }, { opacity: 1, transform: "none" }],
    { duration: enter, easing: "ease-out" });
  return () => {
    const exit = motionDuration(80, doc.defaultView);
    if (exit && box.animate && doc.defaultView) {
      box.animate([{ opacity: 1 }, { opacity: 0 }], { duration: exit, easing: "ease-out", fill: "forwards" });
      doc.defaultView.setTimeout(() => box.remove(), exit + 10);
    } else box.remove();
  };
}

export function installExpressionHover(field: HTMLTextAreaElement, ink: HTMLElement,
    enabled: () => boolean, options: ExpressionHover) {
  const doc = field.ownerDocument;
  const win = doc.defaultView!;
  const listeners = new win.AbortController();
  const { signal } = listeners;
  options.bindTracker?.(field, ink, enabled, signal);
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
    for (const line of lines.values()) remove.push(backdrop(doc, line, { clip }));
    let output: Element | null = null;
    let unpaint: (() => void) | undefined;
    const paint = async () => {
      // Diagnostics can rebuild the token spans without changing the draft.
      // The editor and the original range still own this hover in that case.
      if (target !== node || field.value !== source || field.isConnected === false || !enabled()) return;
      const svg = options.preview(source);
      if (svg === output) return; // Ignore our own backdrop and row-number mutations.
      output = svg;
      pending?.abort();
      unpaint?.();
      unpaint = undefined;
      if (!svg) return;
      let elements = [svg];
      const expression = parsed.content.slice(range.from, range.to).trim();
      if (expression !== parsed.content.trim()) {
        if (svg.localName === "math") {
          if (parsed.content.includes(placeholder)) return;
          const math = options.mathml?.(parsed.content.slice(0, range.from) + placeholder + parsed.content.slice(range.to));
          const match = math && locateMathMl(math, svg);
          if (match) unpaint = backdrop(doc, [match.getBoundingClientRect()], { preview: svg });
          return;
        }
        const body = markedExpression(parsed.content, range.from, range.to);
        if (!body) return;
        const controller = pending = new win.AbortController();
        const probe = await options.probe(body, parsed.raw, controller.signal);
        if (!probe || controller.signal.aborted || field.value !== source || options.preview(source) !== svg) return;
        elements = locatePaint(probe, svg);
      }
      unpaint = backdrop(doc, paintBounds(svg, elements, expression), { preview: svg });
    };
    // SiYuan can replace either the SVG or its entire shadow host after the
    // source has been highlighted, including while the probe is compiling.
    let root = options.previewHost;
    if (root && win.MutationObserver) {
      const watch = (parent: HTMLElement | ShadowRoot) => {
        observer.disconnect();
        observer.observe(parent, { childList: true, subtree: !("host" in parent) });
        if ("host" in parent && parent.host.parentElement) {
          observer.observe(parent.host.parentElement, { childList: true });
        }
      };
      const observer = new win.MutationObserver(() => {
        const current = options.previewHost;
        if (current && current !== root) watch(root = current);
        void paint().catch(() => {});
      });
      watch(root);
      remove.push(() => observer.disconnect());
    }
    remove.push(() => unpaint?.());
    await paint();
  }
  function tokenAt(x: number, y: number) {
    const previous = ink.style.pointerEvents;
    try {
      ink.style.pointerEvents = "auto";
      return doc.elementsFromPoint(x, y).find(el =>
        el.parentNode === ink && el.matches("[data-token],[data-typst-token]"));
    } finally { ink.style.pointerEvents = previous; }
  }
  field.addEventListener("mousemove", event => {
    if (composing || event.buttons || event.ctrlKey || event.metaKey || !enabled()) return clear();
    const { clientX, clientY } = event;
    const hit = tokenAt(clientX, clientY);
    if (hit === target) return;
    clear();
    if (!hit) return;
    target = hit;
    const source = field.value;
    timer = win.setTimeout(() => {
      if (target !== hit || source !== field.value) return;
      if (!hit.isConnected) target = tokenAt(clientX, clientY) ?? null;
      if (target) void show(target, source).catch(() => { /* Keep source feedback if probing fails. */ });
    }, 300);
  }, { signal });
  field.addEventListener("compositionstart", () => { composing = true; clear(); }, { signal });
  field.addEventListener("compositionend", () => { composing = false; }, { signal });
  for (const event of ["mouseleave", "pointerdown", "keydown", "input", "blur"]) field.addEventListener(event, clear, { signal });
  win.addEventListener("scroll", clear, { capture: true, signal });
  win.addEventListener("resize", clear, { signal });
  return () => { listeners.abort(); clear(); };
}
