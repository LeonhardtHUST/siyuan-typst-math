import { formatEquationNumber, type EquationTarget } from "./outline.ts";
import { equationRowCount } from "./row-labels.ts";

// Typst emits a group per aligned row, each inside a translated frame. Walk
// through outer frames only. Descending into fractions or matrices would turn
// their numerators or cells into additional equation rows.
function frames(svg: Element, count: number): Element[] {
  if (svg.localName === "math") return Array.from(svg.querySelectorAll("mtable:first-of-type > mtr"));
  let parent = svg.querySelector(".typst-page");
  while (parent) {
    const groups: Element[] = Array.from(parent.children).flatMap(child => {
      if (child.classList.contains("typst-group")) return [child];
      const group = child.firstElementChild;
      return group?.classList.contains("typst-group") ? [group] : [];
    });
    if (groups.length === count) return groups;
    if (groups.length !== 1) break;
    parent = groups[0];
  }
  return [];
}

type Binding = { shadow: ShadowRoot; key: string; dispose(): void };
const bindings = new WeakMap<Element, Binding>();
const aligned = "data-typst-row-aligned";

export function clearRowNumbers(holder: Element) {
  bindings.get(holder)?.dispose();
  bindings.delete(holder);
  holder.removeAttribute(aligned);
}

export function placeRowNumbers(holder: Element, source: string, targets: EquationTarget[]) {
  const shadow = holder.querySelector?.('[data-typst-preview="block"]')?.shadowRoot;
  const win = holder.ownerDocument?.defaultView;
  const count = equationRowCount(source);
  const key = JSON.stringify([count, targets]);
  const prior = bindings.get(holder);
  if (prior && prior.shadow === shadow && prior.key === key) return;
  clearRowNumbers(holder);
  if (!shadow || !win?.MutationObserver || (count === 1 && targets[0].line === undefined)) return;

  // Keep the labels out of the notes, clipboard, and cached/exported SVG.
  const badges = targets.map(target => {
    const badge = holder.ownerDocument.createElement("span");
    badge.setAttribute("data-typst-row-label", target.label);
    badge.textContent = formatEquationNumber(target.number);
    badge.style.cssText = "position:absolute;right:min(var(--typst-equation-inset,2em),8%);transform:translateY(-50%);"+
      "white-space:nowrap;pointer-events:none;user-select:none;line-height:1;font:400 1em/1 var(--typst-number-font,math);";
    return badge;
  });
  function layout() {
    const output = shadow!.firstElementChild;
    if (!output || !["svg","math"].includes(output.localName)) {
      for (const badge of badges) badge.remove();
      holder.removeAttribute(aligned);
      return;
    }
    if (!holder.hasAttribute(aligned)) holder.setAttribute(aligned,"");
    const bounds = holder.getBoundingClientRect();
    const picture = output.getBoundingClientRect();
    const rows = frames(output, count);
    const centers = targets.map(({line = count - 1}) => {
      const row = rows.length === count ? rows[line]?.getBoundingClientRect() : null;
      const y = row?.height ? row.top + row.height / 2 : picture.top + picture.height * (line + .5) / count;
      return bounds.height ? (y - bounds.top) / bounds.height : (line + .5) / count;
    });
    badges.forEach((badge, i) => {
      badge.style.top = centers[i] * 100 + "%";
      if (badge.parentNode !== shadow) shadow!.append(badge);
    });
  }
  // Replacing the render in an existing shadow root is invisible to the
  // document's MutationObserver. Observe only direct output replacement.
  const observer = new win.MutationObserver(changes => {
    if (changes.some(change => [...change.addedNodes, ...change.removedNodes].some(node => !badges.includes(node as HTMLSpanElement)))) layout();
  });
  observer.observe(shadow, {childList:true});
  const size = win.ResizeObserver && new win.ResizeObserver(layout);
  size?.observe(holder);
  bindings.set(holder, { shadow, key, dispose() {
    observer.disconnect();
    size?.disconnect();
    for (const badge of badges) badge.remove();
  }});
  layout();
}
