import { renderPreviewOutputOf } from "../renderer/render-preview.ts";

type Bounds = Pick<DOMRect, "top" | "bottom" | "left" | "right">;

/** Only move when a reachable position reveals more of the preview. */
export function formulaScrollDelta(
  formula: Bounds, viewport: Bounds, panel: Bounds, minDelta: number, maxDelta: number,
): number {
  const { top, bottom, left, right } = viewport;
  if (bottom <= top || right <= left || formula.bottom <= formula.top ||
      formula.right <= left || formula.left >= right || formula.right <= formula.left) return 0;

  const covered = panel.left < Math.min(right, formula.right) && panel.right > Math.max(left, formula.left)
    && panel.bottom > top && panel.top < bottom;
  const gaps = covered
    ? [[top, Math.min(bottom, panel.top)], [Math.max(top, panel.bottom), bottom]]
    : [[top, bottom]];
  // Visible height is piecewise linear. Its maximum occurs at an edge
  // alignment or a scroll limit. Prefer the nearest position on a tie.
  const visible = (delta: number) => gaps.reduce((sum, [start, end]) =>
    sum + Math.max(0, Math.min(end, formula.bottom - delta) - Math.max(start, formula.top - delta)), 0);
  let best = 0;
  let height = visible(0);
  // A long derivation cannot fit. Keep the portion the user scrolled to.
  if (height > 0 && gaps.every(([start, end]) => end - start < formula.bottom - formula.top)) return 0;
  for (const [start, end] of gaps) {
    if (end <= start) continue;
    for (const offset of [formula.top - start, formula.bottom - end]) {
      const delta = Math.max(minDelta, Math.min(maxDelta, offset));
      const next = visible(delta);
      if (next > height || (next === height && Math.abs(delta) < Math.abs(best))) {
        best = delta;
        height = next;
      }
    }
  }
  return best;
}

export function revealFormula(element: HTMLElement, panel: Element): void {
  const pane = element.closest<HTMLElement>(".protyle-content");
  const win = element.ownerDocument.defaultView;
  if (!pane || !win || !element.isConnected || !panel.getClientRects().length) return;
  const bounds = pane.getBoundingClientRect();
  const top = bounds.top + pane.clientTop;
  const left = bounds.left + pane.clientLeft;
  const display = element.getAttribute("data-type")?.includes("inline-math") ? "inline" : "block";
  const preview = renderPreviewOutputOf(element, display);
  if (!preview && element.hasAttribute("data-render-typst")) return;
  const output = preview ?? element;
  const delta = formulaScrollDelta(output.getBoundingClientRect(), {
    top: Math.max(0, top), bottom: Math.min(win.innerHeight, top + pane.clientHeight),
    left: Math.max(0, left), right: Math.min(win.innerWidth, left + pane.clientWidth),
  }, panel.getBoundingClientRect(), -pane.scrollTop, pane.scrollHeight - pane.clientHeight - pane.scrollTop);
  if (Math.abs(delta) >= 0.5) pane.scrollBy({ top: delta, behavior: "instant" });
}
