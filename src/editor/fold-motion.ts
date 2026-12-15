import { motionDuration } from "./motion.ts";

type Pairs = ReadonlyMap<number, {end: number}>;

// Measure the actual glyphs, including soft wraps, on either side of a fold.
// The native overlay has contiguous text; projected tokens keep source offsets.
function measure(view: HTMLElement, projected: boolean, starts: readonly number[], pairs: Pairs) {
  const doc = view.ownerDocument;
  const walker = doc.createTreeWalker(view, 4);
  const result = new Map<number, DOMRect>();
  const range = doc.createRange();
  let offset = 0, index = 0, measuring = false;
  for (let node = walker.nextNode(); node && index < starts.length; node = walker.nextNode()) {
    const part = node.parentElement!;
    if (projected) {
      if (!part.hasAttribute("data-source-start")) continue;
      offset = Number(part.dataset.sourceStart);
    }
    const start = starts[index];
    const end = pairs.get(start)!.end;
    const length = (node as Text).length;
    if (!measuring && offset === start) {
      if (projected && part.tagName === "BUTTON") {
        result.set(start, part.getBoundingClientRect());
        index++;
        continue;
      }
      range.setStart(node, 0);
      measuring = true;
    }
    if (measuring && offset <= end && offset + length > end) {
      range.setEnd(node, end + 1 - offset);
      result.set(start, range.getBoundingClientRect());
      index++;
      measuring = false;
    }
    offset += length;
  }
  return result;
}

export function installFoldMotion(overlay: HTMLElement, folded: HTMLElement, signal: AbortSignal) {
  const doc = overlay.ownerDocument, win = doc.defaultView!;
  const surface = overlay.parentElement!;
  let layer: HTMLElement | undefined;
  let timer = 0;
  function clear() {
    win.clearTimeout(timer);
    layer?.remove();
    layer = undefined;
  }
  signal.addEventListener("abort", clear, {once:true});
  const bounds = (starts: readonly number[], pairs: Pairs) =>
    measure(folded.hidden ? overlay : folded, !folded.hidden, starts, pairs);

  function transition(starts: readonly number[], pairs: Pairs, update: () => void) {
    clear();
    const duration = motionDuration(190, win);
    if (!duration || !surface.animate || signal.aborted) return update();
    const before = bounds(starts, pairs);
    update();
    const after = bounds(starts, pairs);
    const frame = surface.getBoundingClientRect();
    const paint = doc.createElement("div");
    paint.setAttribute("aria-hidden", "true");
    paint.dataset.typstFoldMotion = "";
    paint.style.cssText = "position:absolute;inset:0;overflow:hidden;pointer-events:none;z-index:3";
    for (const [start, from] of before) {
      const to = after.get(start);
      if (!to?.width || !to.height || !from.width || !from.height) continue;
      const tint = doc.createElement("div");
      tint.style.cssText = "position:absolute;transform-origin:0 0;border-radius:4px;background:var(--b3-theme-primary,#3975cf)";
      Object.assign(tint.style, {
        left: from.left - frame.left + "px", top: from.top - frame.top + "px",
        width: from.width + "px", height: from.height + "px",
      });
      paint.append(tint);
      const transform = `translate(${to.left - from.left}px,${to.top - from.top}px) scale(${to.width / from.width},${to.height / from.height})`;
      tint.animate([{opacity:.14, transform:"none"}, {opacity:.2, offset:.4}, {opacity:0, transform}],
        { duration, easing:"cubic-bezier(.2,.7,.25,1)", fill:"both" });
    }
    if (!paint.childElementCount) return;
    layer = paint;
    surface.append(paint);
    timer = win.setTimeout(clear, duration + 32);
  }
  return { clear, transition };
}
