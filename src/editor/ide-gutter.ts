import { equationRowRanges, parseEquationRows } from "../features/equation-reference/row-labels.ts";
import { phoneControlsMedia, phoneTouchMedia } from "./control-density.ts";

type Pairs = ReadonlyMap<number, { end: number; depth: number }>;
type Line = { start: number; folds?: readonly number[]; row?: number; manageRow?: number; label?: string };

// A line's chevron and the toolbar perform the same operation. Include every
// sibling, but don't create a second, invisible fold inside one on that line.
export function foldGroups(source: string, pairs: Pairs) {
  const groups = new Map<number, number[]>();
  const minimum = 24;
  let line = 0, next = source.indexOf("\n"), covered = -1;
  for (const start of [...pairs.keys()].sort((a, b) => a - b)) {
    while (next >= 0 && next < start) {
      line = next + 1;
      next = source.indexOf("\n", line);
      covered = -1;
    }
    if (start < covered) continue;
    const { end } = pairs.get(start)!;
    // Count Unicode characters, looking at no more than two UTF-16 units each.
    if (next < 0 || end < next) {
      const sample = source.slice(start + 1, Math.min(end, start + 1 + 2 * minimum));
      if (Array.from(sample).length < minimum) continue;
    }
    const group = groups.get(line) ?? [];
    group.push(start);
    groups.set(line, group);
    covered = end;
  }
  return groups;
}

// Source lines and displayed equations use different delimiters. A continued
// expression gets its control beside the last token, even across blank lines.
export function gutterLines(
  source: string,
  pairs: Pairs,
  numbering: boolean,
  caret: number,
  collapsed: ReadonlySet<number> = new Set(),
  blockLabel: string | null = null,
  groups = foldGroups(source, pairs),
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
  for (const line of lines) line.folds = groups.get(line.start);
  if (numbering) {
    // An equation ending inside a folded expression keeps its button beside
    // the placeholder. Walk only outer folds in source order.
    const folds = [...collapsed].sort((a, b) => a - b);
    let index = 0;
    const labels = new Map(parseEquationRows(source).map((item) => [item.line, item.label]));
    const ranges = equationRowRanges(source);
    // A continuation line belongs to the same equation as its closing line.
    // Keep just one visible stripe while allowing context actions on either.
    let sourceLine = 0;
    ranges.forEach(({ start, end }, row) => {
      if (end <= start) return;
      while (sourceLine + 1 < lines.length && lines[sourceLine + 1].start <= start) sourceLine++;
      for (let j = sourceLine; j < lines.length && lines[j].start < end; j++) {
        if (lines[j].manageRow === undefined || caret >= start) lines[j].manageRow = row;
      }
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
.typst-ide-surface { --rail:0px; --digits:24px; margin-inline-start:calc(var(--digits) + var(--rail))!important; }
.typst-ide-surface[data-fold-rail] { --rail:17px; }
.protyle-linenumber__rows:has(+ .typst-ide-surface) {
  visibility:hidden; overflow:hidden; width:0!important; min-width:0!important; flex:0 0 0!important; padding-inline:0!important;
}
/* The host remeasures its hidden rows on mouseup. Keep their intrinsic
   height for auto-sizing, but let the textarea handle overflow immediately
   when the panel is constrained, including while lines are rewrapping. */
.protyle-linenumber__rows:has(+ .typst-ide-surface > textarea[wrap="off"]) > span { height:1lh!important; }
.protyle-util__scroll:has(> .fn__flex > .typst-ide-surface) {
  display:flex; flex-direction:column;
}
.protyle-util__scroll > .fn__flex:has(> .typst-ide-surface) {
  flex:1 1 auto; min-height:0;
}
.typst-ide-surface:focus-within [data-fold-caret] { box-shadow:1px 0 currentColor; }
/* Paint below the native selection, caret and syntax tokens. A scrollport
   background is clipped to its viewport without adding scrollable content. */
.typst-ide-gutter ~ textarea:focus:not(:has(~ .typst-assist-folded:not([hidden]))),
.typst-ide-gutter ~ textarea:focus ~ .typst-assist-folded:not([hidden]) {
  background-image:linear-gradient(transparent var(--typst-line-top,0px),
    var(--typst-editor-active-line,transparent) var(--typst-line-top,0px) var(--typst-line-bottom,0px),
    transparent var(--typst-line-bottom,0px))!important;
  background-origin:border-box!important;
  background-attachment:scroll!important;
}
.typst-ide-gutter { position:absolute; top:0; right:100%; height:100%; width:calc(var(--digits) + var(--rail));
  box-sizing:border-box; overflow:hidden; user-select:none; color:var(--typst-editor-gutter,var(--b3-theme-on-surface,#888));
  box-shadow:inset -1px 0 var(--b3-border-color,#8883); background:color-mix(in srgb,currentColor 4%,transparent); }
.typst-ide-gutter > div { position:absolute; width:100%; display:grid; grid-template-columns:var(--digits) var(--rail);
  align-items:center; text-align:center; font:12px/1 var(--b3-font-family-code,monospace); font-variant-numeric:tabular-nums; }
.typst-ide-gutter [data-active] > :first-child { color:var(--typst-editor-foreground,var(--b3-theme-on-background)); }
.typst-ide-gutter button { display:grid; place-items:center; appearance:none; padding:0; border:0; border-radius:4px; background:transparent;
  cursor:pointer; height:100%; width:100%; min-width:0; box-sizing:border-box; color:inherit; font:500 14px/1 monospace; }
/* Give every source line the same hit area, even between equation boundaries. */
.typst-ide-gutter [data-typst-source-line] {
  position:relative; font:inherit; padding-inline-start:5px; -webkit-touch-callout:none; touch-action:pan-y pinch-zoom;
}
.typst-ide-gutter [data-typst-source-line]::before {
  content:""; position:absolute; inset:12% auto 12% 2px; width:3px; transform:scale(.67,.66); transform-origin:left center; border-radius:2px;
  background:var(--b3-theme-primary,#4285cc); opacity:0;
}
.typst-ide-gutter [data-numbered]::before,
.typst-ide-gutter [data-typst-source-line]:is(:hover,:focus-visible)::before {
  transform:scale(1); opacity:1;
}
.typst-ide-gutter [data-typst-source-line]:is(:hover,:focus-visible) { background:var(--b3-list-hover,#8883); }
.typst-ide-gutter button:focus-visible { outline:2px solid var(--b3-theme-primary); outline-offset:-2px; }
.typst-ide-gutter button[data-typst-fold-start] {
  color:var(--typst-editor-gutter,var(--b3-theme-on-surface,#888)); background:none!important; box-shadow:none!important;
}
.typst-ide-gutter button[data-typst-fold-start][aria-expanded=false] { color:var(--b3-theme-primary,#3975cf); }
.typst-ide-gutter [data-typst-fold-start]::before { content:""; width:5px; height:5px; border:solid currentColor; border-width:0 1.6px 1.6px 0; transform:translateY(-1px) rotate(45deg); }
.typst-ide-gutter [aria-expanded=false]::before { transform:translateX(-1px) rotate(-45deg); }
@media (prefers-reduced-motion: no-preference) {
  .typst-ide-gutter button, .typst-ide-gutter button::before {
    transition-property:color, background-color, opacity, transform;
    transition-duration:calc(140ms * var(--typst-motion-factor, 1));
    transition-timing-function:cubic-bezier(.2,0,0,1);
  }
}
@media ${phoneTouchMedia} { .typst-ide-surface[data-fold-rail] { --rail:26px; } }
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

// The next visible source line supplies the bottom even if this one has
// wrapped or includes a folded range. Only the final line needs an end probe.
function lineBand(view: HTMLElement, centers: Map<Line, number>, caret: number, height: number) {
  let first: number | undefined;
  for (const [line, center] of centers) {
    if (line.start <= caret) first = center;
    else if (first !== undefined) return [first - height / 2, center - height / 2];
  }
  if (first === undefined) return [0, 0];
  const doc = view.ownerDocument;
  const last = doc.createTreeWalker(view, 4).lastChild() as Text | null;
  if (last?.length) {
    const range = doc.createRange();
    range.setStart(last, last.length - 1);
    range.setEnd(last, last.length);
    const rect = range.getBoundingClientRect();
    if (rect.height) return [first - height / 2, Math.max(first, rect.top + rect.height / 2) + height / 2];
  }
  return [first - height / 2, first + height / 2];
}

export function installGutter(
  box: HTMLTextAreaElement,
  overlay: HTMLElement,
  folded: HTMLElement,
  panel: Element,
  element: HTMLElement,
  signal: AbortSignal,
  toggle: (starts: readonly number[]) => void,
  unfold: () => void,
  zh: boolean,
) {
  const doc = box.ownerDocument,
    win = doc.defaultView!,
    surface = box.parentElement!;
  const gutter = doc.createElement("div"),
    style = doc.createElement("style");
  style.textContent = css;
  gutter.className = "typst-ide-gutter";
  doc.head.append(style);
  surface.prepend(gutter);
  const phone = win.matchMedia?.(phoneTouchMedia);
  const touchHints = phoneControlsMedia(win.navigator.userAgent) !== "not all" || win.matchMedia?.("(pointer: coarse)").matches;
  let frame = 0;
  let hold: {id:number; x:number; y:number; timer:number} | undefined;
  let consumed = false;
  function cancelHold() {
    if (hold) win.clearTimeout(hold.timer);
    hold = undefined;
  }
  // A line can scroll out of view during a hold. Track the gesture on the gutter.
  const beginGesture = () => { cancelHold(); consumed = false; };
  gutter.addEventListener("pointerdown", beginGesture, {capture:true, signal});
  gutter.addEventListener("keydown", beginGesture, {capture:true, signal});
  win.addEventListener("pointermove", e => {
    if (hold && e.pointerId === hold.id && Math.hypot(e.clientX - hold.x, e.clientY - hold.y) > 8) {
      consumed = true;
      cancelHold();
    }
  }, {capture:true, passive:true, signal});
  const release = (e: PointerEvent) => { if (hold?.id === e.pointerId) cancelHold(); };
  win.addEventListener("pointerup", release, {capture:true, signal});
  win.addEventListener("pointercancel", e => {
    if (hold?.id === e.pointerId) { consumed = true; cancelHold(); }
  }, {capture:true, signal});
  win.addEventListener("blur", cancelHold, {signal});
  win.addEventListener("scroll", cancelHold, {capture:true, passive:true, signal});
  signal.addEventListener("abort", cancelHold, {once:true});
  let current:
    | { source: string; pairs: Pairs; collapsed: Set<number>; groups: ReturnType<typeof foldGroups>; math: boolean }
    | undefined;
  const button = (node: HTMLButtonElement, title: string, action: () => void) => {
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
    const { source, pairs, collapsed, groups, math } = current;
    // Reuse the editor's plain-text fallback for very large drafts. Avoid
    // measuring thousands of DOM ranges on each caret move.
    const plain = overlay.getAttribute("data-typst-highlight") === "plain";
    surface.classList.toggle("typst-ide-surface", !plain);
    const shortcut = panel.querySelector<HTMLElement>("[data-typst-native-numbering]");
    const caret = box.selectionDirection === "backward" ? box.selectionStart : box.selectionEnd;
    const view = folded.hidden ? overlay : folded;
    const computed = win.getComputedStyle(box);
    const height = parseFloat(computed.lineHeight) || parseFloat(computed.fontSize) * 1.5;
    const paintBand = (centers: Map<Line, number>, top: number) => {
      if (doc.activeElement !== box) return;
      const [start, end] = lineBand(view, centers, caret, height);
      surface.style.setProperty("--typst-line-top", start - top + "px");
      surface.style.setProperty("--typst-line-bottom", end - top + "px");
    };
    if (plain) {
      gutter.replaceChildren();
      const start = caret ? source.lastIndexOf("\n", caret - 1) + 1 : 0;
      const next = source.indexOf("\n", caret);
      paintBand(positions(view, false, next < 0 ? [{ start }] : [{ start }, { start: next + 1 }]),
        view.getBoundingClientRect().top);
      return;
    }
    const { lines, active } = gutterLines(
      source,
      pairs,
      !!shortcut && math,
      caret,
      collapsed,
      element.getAttribute("custom-typst-equation-label"),
      groups,
    );
    const digits = Math.max(16 + String(lines.length).length * 8, phone?.matches ? 26 : 0) + "px";
    if (surface.style.getPropertyValue("--digits") !== digits)
      surface.style.setProperty("--digits", digits);
    let rect = surface.getBoundingClientRect();
    let centers = positions(view, !folded.hidden, lines);
    const visibleFold = () => {
      const bounds = view.getBoundingClientRect();
      const top = Math.max(rect.top, bounds.top);
      const bottom = Math.min(rect.bottom, bounds.bottom);
      for (const [line, center] of centers) {
        if (line.folds && center + height / 2 > top && center - height / 2 < bottom) return true;
      }
      return false;
    };
    const setRail = (wide: boolean) => {
      surface.toggleAttribute("data-fold-rail", wide);
      rect = surface.getBoundingClientRect();
      centers = positions(view, !folded.hidden, lines);
    };
    const wide = visibleFold();
    if (wide !== surface.hasAttribute("data-fold-rail")) {
      setRail(wide);
      // Removing the rail can unwrap a line and bring a fold back at the
      // bottom edge. Resolve that conflict before paint, not on alternating frames.
      if (!wide && visibleFold()) setRail(true);
    }
    const selectHint = touchHints ? (zh ? "轻触选中" : "Tap to select") : (zh ? "左键单击选中" : "Click to select");
    const manageHint = touchHints ? (zh ? "长按管理编号与引用" : "Hold to manage numbering and references")
      : (zh ? "右键单击管理编号与引用" : "Right-click to manage numbering and references");
    // Preserve focus and running CSS transitions on unchanged line controls.
    const previous = new Map(Array.from(gutter.children, node =>
      [Number((node as HTMLElement).dataset.line), node as HTMLElement] as const));
    let last: HTMLElement | undefined;
    if (!source) centers.set(lines[0], rect.top + parseFloat(computed.paddingTop) + height / 2);
    paintBand(centers, rect.top);
    lines.forEach((line, i) => {
      const center = centers.get(line);
      if (center === undefined || center + height < rect.top || center - height > rect.bottom)
        return;
      const row = previous.get(i) ?? doc.createElement("div");
      previous.delete(i);
      row.dataset.line = String(i);
      row.style.top = center - rect.top - height / 2 + "px";
      row.style.height = height + "px";
      row.toggleAttribute("data-active", line === active && folded.hidden && doc.activeElement === box);
      const existingFold = row.querySelector<HTMLButtonElement>("[data-typst-fold-start]");
      const starts = surface.hasAttribute("data-fold-rail") && line.folds;
      if (starts) {
        const closed = starts.some(start => collapsed.has(start));
        const name = zh
          ? (closed ? "展开" : "折叠") + "第 " + (i + 1) + " 行"
          : (closed ? "Expand" : "Fold") + " line " + (i + 1);
        const fold = button(existingFold ?? doc.createElement("button"), name, () => { if (box.value === source) toggle(starts); });
        fold.dataset.typstFoldStart = String(starts[0]);
        fold.setAttribute("aria-expanded", String(!closed));
        fold.style.gridColumn = "2";
        if (!existingFold) row.append(fold);
      } else existingFold?.remove();
      const id = line.row ?? line.manageRow;
      const canManage = !!shortcut && math;
      const title = "L" + (i + 1) + " " + selectHint + (canManage ? " " + manageHint : "");
      const existingLine = row.querySelector<HTMLButtonElement>("[data-typst-source-line]");
      const action = button(existingLine ?? doc.createElement("button"), title, () => {
        if (consumed || signal.aborted || box.value !== source) return;
        if (!folded.hidden) unfold();
        box.focus({preventScroll:true});
        const end = lines[i + 1]?.start;
        box.setSelectionRange(line.start, end === undefined ? source.length : end - 1);
      });
      if (!existingLine) action.textContent = String(i + 1);
      action.dataset.typstSourceLine = String(i + 1);
      if (line.row !== undefined) action.dataset.typstNumberRow = String(line.row);
      else delete action.dataset.typstNumberRow;
      if (line.label) action.dataset.numbered = line.label;
      else delete action.dataset.numbered;
      action.oncontextmenu = null;
      action.onpointerdown = null;
      if (canManage) {
        const manage = () => {
          cancelHold();
          if (consumed || signal.aborted || !box.isConnected || box.value !== source) return;
          if (!folded.hidden) unfold();
          if (id === undefined) shortcut.click();
          else box.dispatchEvent(new win.CustomEvent("typst-number-row", {detail:id}));
        };
        action.oncontextmenu = e => {
          e.preventDefault();
          e.stopPropagation();
          const touch = !!hold || e.pointerType === "touch";
          manage();
          if (touch) consumed = true;
        };
        action.onpointerdown = e => {
          cancelHold();
          if (e.pointerType !== "touch" || !e.isPrimary) return;
          hold = {id:e.pointerId, x:e.clientX, y:e.clientY, timer:win.setTimeout(() => {
            manage();
            consumed = true;
          }, 500)};
        };
      }
      if (!existingLine) row.prepend(action);
      if (!row.parentNode) gutter.insertBefore(row, last ? last.nextSibling : gutter.firstChild);
      last = row;
    });
    for (const stale of previous.values()) stale.remove();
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
    style.remove();
    surface.classList.remove("typst-ide-surface");
    surface.removeAttribute("data-fold-rail");
    surface.style.removeProperty("--digits");
    surface.style.removeProperty("--typst-line-top");
    surface.style.removeProperty("--typst-line-bottom");
  });
  surface.classList.add("typst-ide-surface");
  return (data: NonNullable<typeof current>) => {
    current = data;
    schedule();
  };
}
