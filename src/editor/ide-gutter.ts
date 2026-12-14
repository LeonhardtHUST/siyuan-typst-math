import { equationRowRanges, parseEquationRows } from "../features/equation-reference/row-labels.ts";
import { phoneTouchMedia } from "./control-density.ts";

type Pairs = ReadonlyMap<number, { end: number; depth: number }>;
type Line = { start: number; fold?: number; row?: number; label?: string };

// Source lines and displayed equations use different delimiters. A continued
// expression gets its control beside the last token, even across blank lines.
export function gutterLines(
  source: string,
  pairs: Pairs,
  numbering: boolean,
  caret: number,
  collapsed: ReadonlySet<number> = new Set(),
  blockLabel: string | null = null,
) {
  const lines: Line[] = [{ start: 0 }];
  for (let i = 0; i < source.length; i++) if (source[i] === "\n") lines.push({ start: i + 1 });
  const lineAt = (offset: number) => {
    let lo = 0,
      hi = lines.length;
    while (lo + 1 < hi) {
      const mid = (lo + hi) >>> 1;
      if (lines[mid].start <= offset) lo = mid;
      else hi = mid;
    }
    return lines[lo];
  };
  for (const [start, pair] of pairs) {
    if (pair.end <= start + 1) continue;
    const line = lineAt(start);
    if (line.fold === undefined || pair.end - start > pairs.get(line.fold)!.end - line.fold)
      line.fold = start;
  }
  if (numbering) {
    // An equation ending inside a folded expression keeps its button beside
    // the placeholder. Walk only outer folds in source order.
    const folds = [...collapsed].sort((a, b) => a - b);
    let index = 0;
    const labels = new Map(parseEquationRows(source).map((item) => [item.line, item.label]));
    const ranges = equationRowRanges(source);
    ranges.forEach(({ start, end }, row) => {
      if (end <= start) return;
      while (index < folds.length && (pairs.get(folds[index])?.end ?? -1) < end - 1) index++;
      const line = lineAt(Math.min(folds[index] ?? end - 1, end - 1));
      // Multiple logical equations can share a physical line. Follow the caret.
      if (line.row === undefined || caret >= start) {
        line.row = row;
        line.label =
          labels.get(row) ??
          (!labels.size && ranges.length === 1 ? (blockLabel ?? undefined) : undefined);
      }
    });
  }
  return { lines, active: lineAt(caret) };
}

const css = `
/* SiYuan uses the native row spans to size the textarea. Keep them in flow. */
.typst-ide-surface { --rail:18px; --digits:24px; margin-inline-start:calc(var(--digits) + var(--rail))!important; }
.protyle-linenumber__rows:has(+ .typst-ide-surface) {
  visibility:hidden; width:0!important; min-width:0!important; flex:0 0 0!important; padding-inline:0!important;
}
.typst-ide-gutter { position:absolute; top:0; right:100%; height:100%; width:calc(var(--digits) + var(--rail));
  box-sizing:border-box; overflow:hidden; user-select:none; color:var(--b3-theme-on-surface,#888);
  box-shadow:inset -1px 0 var(--b3-border-color,#8883); background:color-mix(in srgb,currentColor 4%,transparent); }
.typst-ide-gutter > div { position:absolute; width:100%; display:grid; grid-template-columns:var(--digits) var(--rail);
  align-items:center; text-align:center; font:12px/1 var(--b3-font-family-code,monospace); font-variant-numeric:tabular-nums; }
.typst-ide-gutter [data-active] { color:var(--b3-theme-on-background); background:color-mix(in srgb,var(--b3-theme-primary) 10%,transparent); }
.typst-ide-gutter button { display:grid; place-items:center; appearance:none; padding:0; border:0; border-radius:4px; background:transparent;
  cursor:pointer; height:100%; width:100%; color:inherit; opacity:.52; font:500 14px/1 monospace; }
.typst-ide-gutter button[aria-expanded=false], .typst-ide-gutter button[data-typst-number-row], .typst-ide-gutter:hover button,
.typst-ide-gutter button:focus-visible { opacity:1; }
/* Use the line number as the hit target. The marker takes no layout space. */
.typst-ide-gutter [data-typst-number-row] { position:relative; font:inherit; }
.typst-ide-gutter [data-typst-number-row]::before {
  content:""; position:absolute; inset:25% auto 25% 2px; width:2px; border-radius:2px;
  background:var(--b3-theme-on-surface,#888); opacity:.38;
}
.typst-ide-gutter [data-numbered]::before,
.typst-ide-gutter [data-typst-number-row]:is(:hover,:focus-visible)::before {
  inset-block:12%; width:3px; background:var(--b3-theme-primary,#4285cc); opacity:1;
}
.typst-ide-gutter button:hover { background:var(--b3-list-hover,#8883); }
.typst-ide-gutter button:focus-visible { outline:2px solid var(--b3-theme-primary); outline-offset:-2px; }
.typst-ide-gutter [data-typst-fold-start]::before { content:""; width:5px; height:5px; border:solid currentColor; border-width:0 1.6px 1.6px 0; transform:translateY(-1px) rotate(45deg); }
.typst-ide-gutter [aria-expanded=false]::before { transform:translateX(-1px) rotate(-45deg); }
.typst-ide-line { position:absolute; pointer-events:none; inset-inline:0; background:color-mix(in srgb,var(--b3-theme-primary) 6%,transparent); }
@media ${phoneTouchMedia} { .typst-ide-surface { --rail:26px; } .typst-ide-gutter button { opacity:1; } }
`;

// Measure the same glyphs that are painted over the native textarea. A mirror
// with a fixed line height would drift on soft wraps, CJK text and zoom.
function positions(view: HTMLElement, folded: boolean, lines: Line[]) {
  const doc = view.ownerDocument;
  const walker = doc.createTreeWalker(view, 4);
  const range = doc.createRange();
  const result = new Map<Line, number>();
  let index = 0,
    offset = 0;
  for (let node = walker.nextNode(); node && index < lines.length; node = walker.nextNode()) {
    const length = node.nodeValue!.length;
    if (!length) continue;
    const parent = node.parentElement!;
    if (folded) {
      if (!parent.hasAttribute("data-source-start")) continue;
      offset = Number(parent.dataset.sourceStart);
    }
    while (index < lines.length && lines[index].start < offset + length) {
      const line = lines[index++];
      const local = line.start - offset;
      if (local < 0 || (folded && parent.tagName === "BUTTON" && local > 0)) continue;
      range.setStart(node, local);
      range.setEnd(node, local + 1);
      const rect = range.getBoundingClientRect();
      if (rect.height) result.set(line, rect.top + rect.height / 2);
    }
    offset += length;
  }
  return result;
}

export function installGutter(
  box: HTMLTextAreaElement,
  overlay: HTMLElement,
  folded: HTMLElement,
  panel: Element,
  element: HTMLElement,
  signal: AbortSignal,
  toggle: (start: number) => void,
  unfold: () => void,
  zh: boolean,
) {
  const doc = box.ownerDocument,
    win = doc.defaultView!,
    surface = box.parentElement!;
  const gutter = doc.createElement("div"),
    highlight = doc.createElement("div"),
    style = doc.createElement("style");
  style.textContent = css;
  gutter.className = "typst-ide-gutter";
  highlight.className = "typst-ide-line";
  doc.head.append(style);
  surface.prepend(highlight, gutter);
  const phone = win.matchMedia?.(phoneTouchMedia);
  let frame = 0;
  let current:
    | { source: string; pairs: Pairs; collapsed: Set<number>; palette: string[]; math: boolean }
    | undefined;
  const button = (title: string, action: () => void) => {
    const node = doc.createElement("button");
    node.type = "button";
    node.title = title;
    node.setAttribute("aria-label", title);
    node.onmousedown = (e) => e.preventDefault();
    node.onclick = (e) => {
      e.stopPropagation();
      action();
    };
    return node;
  };
  function draw() {
    frame = 0;
    if (!current || !box.isConnected || signal.aborted) return;
    const { source, pairs, collapsed, palette, math } = current;
    // Reuse the editor's plain-text fallback for very large drafts. Avoid
    // measuring thousands of DOM ranges on each caret move.
    const plain = overlay.getAttribute("data-typst-highlight") === "plain";
    surface.classList.toggle("typst-ide-surface", !plain);
    if (plain) {
      highlight.hidden = true;
      gutter.replaceChildren();
      return;
    }
    const shortcut = panel.querySelector<HTMLElement>("[data-typst-native-numbering]");
    const caret = box.selectionDirection === "backward" ? box.selectionStart : box.selectionEnd;
    const { lines, active } = gutterLines(
      source,
      pairs,
      !!shortcut && math,
      caret,
      collapsed,
      element.getAttribute("custom-typst-equation-label"),
    );
    const digits = Math.max(16 + String(lines.length).length * 8, phone?.matches ? 26 : 0) + "px";
    if (surface.style.getPropertyValue("--digits") !== digits)
      surface.style.setProperty("--digits", digits);
    const rect = surface.getBoundingClientRect();
    const computed = win.getComputedStyle(box);
    const height = parseFloat(computed.lineHeight) || parseFloat(computed.fontSize) * 1.5;
    const centers = positions(folded.hidden ? overlay : folded, !folded.hidden, lines);
    const fragment = doc.createDocumentFragment();
    highlight.hidden = true;
    if (!source) centers.set(lines[0], rect.top + parseFloat(computed.paddingTop) + height / 2);
    lines.forEach((line, i) => {
      const center = centers.get(line);
      if (center === undefined || center + height < rect.top || center - height > rect.bottom)
        return;
      const row = doc.createElement("div");
      row.style.top = center - rect.top - height / 2 + "px";
      row.style.height = height + "px";
      if (line === active && folded.hidden && doc.activeElement === box) {
        row.dataset.active = "";
        highlight.style.top = row.style.top;
        highlight.style.height = row.style.height;
        highlight.hidden = false;
      }
      const start = line.fold;
      if (start !== undefined) {
        const closed = collapsed.has(start);
        const name = zh
          ? (closed ? "展开" : "折叠") + "第 " + (i + 1) + " 行"
          : (closed ? "Expand" : "Fold") + " line " + (i + 1);
        const fold = button(name, () => toggle(start));
        fold.dataset.typstFoldStart = String(start);
        fold.setAttribute("aria-expanded", String(!closed));
        fold.style.gridColumn = "2";
        fold.style.color = palette[pairs.get(start)!.depth % palette.length];
        row.append(fold);
      }
      const id = line.row;
      if (id !== undefined && shortcut) {
        const existing = line.label;
        const name = zh
          ? "第 " + (id + 1) + " 式" + (existing ? "，编辑编号" : "，添加编号")
          : (existing ? "Edit number for equation " : "Number equation ") + (id + 1);
        const action = button(name, () => {
          if (box.value !== source) return;
          if (!folded.hidden) unfold();
          box.dispatchEvent(new win.CustomEvent("typst-number-row", { detail: id }));
        });
        action.dataset.typstNumberRow = String(id);
        if (existing) action.dataset.numbered = existing;
        action.textContent = String(i + 1);
        action.setAttribute("aria-haspopup", "dialog");
        row.prepend(action);
      } else {
        const num = doc.createElement("span");
        num.textContent = String(i + 1);
        row.prepend(num);
      }
      fragment.append(row);
    });
    const focus = gutter.contains(doc.activeElement)
      ? (doc.activeElement as HTMLElement).dataset
      : null;
    gutter.replaceChildren(fragment);
    if (focus) {
      const match =
        focus.typstFoldStart !== undefined
          ? '[data-typst-fold-start="' + focus.typstFoldStart + '"]'
          : '[data-typst-number-row="' + focus.typstNumberRow + '"]';
      gutter.querySelector<HTMLElement>(match)?.focus({ preventScroll: true });
    }
  }
  const schedule = () => {
    if (!frame && !signal.aborted) frame = win.requestAnimationFrame(draw);
  };
  for (const event of ["scroll", "selectionchange", "focus", "blur"])
    box.addEventListener(event, schedule, { signal });
  folded.addEventListener("scroll", schedule, { signal });
  const resize = new win.ResizeObserver(schedule);
  resize.observe(surface);
  const observer = new win.MutationObserver(schedule);
  observer.observe(element, { attributes: true, attributeFilter: ["custom-typst-equation-label"] });
  signal.addEventListener("abort", () => {
    resize.disconnect();
    observer.disconnect();
    win.cancelAnimationFrame(frame);
    gutter.remove();
    highlight.remove();
    style.remove();
    surface.classList.remove("typst-ide-surface");
    surface.style.removeProperty("--digits");
  });
  surface.classList.add("typst-ide-surface");
  return (data: NonNullable<typeof current>) => {
    current = data;
    schedule();
  };
}
