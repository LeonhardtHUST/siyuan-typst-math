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
.typst-ide-surface { --rail:13px; --digits:24px; margin-inline-start:calc(var(--digits) + var(--rail))!important; }
.protyle-linenumber__rows:has(+ .typst-ide-surface) {
  visibility:hidden; width:0!important; min-width:0!important; flex:0 0 0!important; padding-inline:0!important;
}
/* The host always measures wrapped lines. With soft wrapping disabled,
   let the textarea own both scrollbars and keep its horizontal track visible. */
.protyle-linenumber__rows:has(+ .typst-ide-surface > textarea[wrap="off"]) { overflow:hidden; }
.protyle-linenumber__rows:has(+ .typst-ide-surface > textarea[wrap="off"]) > span { height:1lh!important; }
.protyle-util__scroll:has(> .fn__flex > .typst-ide-surface > textarea[wrap="off"]) {
  display:flex; flex-direction:column;
}
.protyle-util__scroll > .fn__flex:has(> .typst-ide-surface > textarea[wrap="off"]) {
  flex:1 1 auto; min-height:0;
}
.typst-ide-surface:focus-within [data-fold-caret] { box-shadow:1px 0 currentColor; }
.typst-ide-gutter { position:absolute; top:0; right:100%; height:100%; width:calc(var(--digits) + var(--rail));
  box-sizing:border-box; overflow:hidden; user-select:none; color:var(--b3-theme-on-surface,#888);
  box-shadow:inset -1px 0 var(--b3-border-color,#8883); background:color-mix(in srgb,currentColor 4%,transparent); }
.typst-ide-gutter > div { position:absolute; width:100%; display:grid; grid-template-columns:var(--digits) var(--rail);
  align-items:center; text-align:center; font:12px/1 var(--b3-font-family-code,monospace); font-variant-numeric:tabular-nums; }
.typst-ide-gutter [data-active] > :first-child { color:var(--b3-theme-on-background); background:color-mix(in srgb,var(--b3-theme-primary) 10%,transparent); }
.typst-ide-gutter button { display:grid; place-items:center; appearance:none; padding:0; border:0; border-radius:4px; background:transparent;
  cursor:pointer; height:100%; width:100%; min-width:0; box-sizing:border-box; color:inherit; font:500 14px/1 monospace; }
.typst-ide-gutter [data-typst-source-line] { font:inherit; -webkit-touch-callout:none; touch-action:pan-y pinch-zoom; }
/* Use the line number as the hit target. The marker takes no layout space. */
.typst-ide-gutter [data-typst-number-row] { position:relative; font:inherit; padding-inline-start:5px; }
.typst-ide-gutter [data-typst-number-row]::before {
  content:""; position:absolute; inset:25% auto 25% 2px; width:2px; border-radius:2px;
  background:var(--b3-theme-on-surface,#888); opacity:.38;
}
.typst-ide-gutter [data-numbered]::before,
.typst-ide-gutter [data-typst-number-row]:is(:hover,:focus-visible)::before {
  inset-block:12%; width:3px; background:var(--b3-theme-primary,#4285cc); opacity:1;
}
.typst-ide-gutter [data-typst-number-row]:hover { background:var(--b3-list-hover,#8883); }
.typst-ide-gutter button:focus-visible { outline:2px solid var(--b3-theme-primary); outline-offset:-2px; }
.typst-ide-gutter button[data-typst-fold-start] {
  color:var(--b3-theme-on-surface,#888); background:none!important; box-shadow:none!important;
}
.typst-ide-gutter button[data-typst-fold-start][aria-expanded=false] { color:var(--b3-theme-primary,#3975cf); }
.typst-ide-gutter [data-typst-fold-start]::before { content:""; width:5px; height:5px; border:solid currentColor; border-width:0 1.6px 1.6px 0; transform:translateY(-1px) rotate(45deg); }
.typst-ide-gutter [aria-expanded=false]::before { transform:translateX(-1px) rotate(-45deg); }
@media ${phoneTouchMedia} { .typst-ide-surface { --rail:26px; } }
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
  // The gutter is redrawn on selection changes, so own the gesture here,
  // independently of the short-lived line button.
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
    const { source, pairs, collapsed, groups, math } = current;
    // Reuse the editor's plain-text fallback for very large drafts. Avoid
    // measuring thousands of DOM ranges on each caret move.
    const plain = overlay.getAttribute("data-typst-highlight") === "plain";
    surface.classList.toggle("typst-ide-surface", !plain);
    if (plain) {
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
      groups,
    );
    const digits = Math.max(16 + String(lines.length).length * 8, phone?.matches ? 26 : 0) + "px";
    if (surface.style.getPropertyValue("--digits") !== digits)
      surface.style.setProperty("--digits", digits);
    const rect = surface.getBoundingClientRect();
    const computed = win.getComputedStyle(box);
    const height = parseFloat(computed.lineHeight) || parseFloat(computed.fontSize) * 1.5;
    const centers = positions(folded.hidden ? overlay : folded, !folded.hidden, lines);
    const selectHint = touchHints ? (zh ? "轻触选中" : "Tap to select") : (zh ? "左键单击选中" : "Click to select");
    const manageHint = touchHints ? (zh ? "长按管理编号与引用" : "Hold to manage numbering and references")
      : (zh ? "右键单击管理编号与引用" : "Right-click to manage numbering and references");
    const fragment = doc.createDocumentFragment();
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
      }
      const starts = line.folds;
      if (starts) {
        const closed = starts.some(start => collapsed.has(start));
        const name = zh
          ? (closed ? "展开" : "折叠") + "第 " + (i + 1) + " 行"
          : (closed ? "Expand" : "Fold") + " line " + (i + 1);
        const fold = button(name, () => { if (box.value === source) toggle(starts); });
        fold.dataset.typstFoldStart = String(starts[0]);
        fold.setAttribute("aria-expanded", String(!closed));
        fold.style.gridColumn = "2";
        row.append(fold);
      }
      const id = line.row ?? line.manageRow;
      const canManage = !!shortcut && math;
      const title = "L" + (i + 1) + " " + selectHint + (canManage ? " " + manageHint : "");
      const action = button(title, () => {
        if (consumed || signal.aborted || box.value !== source) return;
        if (!folded.hidden) unfold();
        box.focus({preventScroll:true});
        const end = lines[i + 1]?.start;
        box.setSelectionRange(line.start, end === undefined ? source.length : end - 1);
      });
      action.textContent = String(i + 1);
      action.dataset.typstSourceLine = String(i + 1);
      if (line.row !== undefined) action.dataset.typstNumberRow = String(line.row);
      if (line.label) action.dataset.numbered = line.label;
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
      row.prepend(action);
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
          : '[data-typst-source-line="' + focus.typstSourceLine + '"]';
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
