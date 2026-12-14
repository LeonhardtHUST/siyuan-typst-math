// Only a visible modifier-hover card owns the zoom gesture. Consume even
// boundary events so reaching the last row never starts a browser zoom.
export function scrollHover(event: WheelEvent, card: HTMLElement) {
  if (!(event.ctrlKey || event.metaKey) || event.defaultPrevented) return;
  event.preventDefault();
  event.stopPropagation();
  const scale = event.deltaMode === 1 ? 18 : event.deltaMode === 2 ? card.clientHeight : 1;
  const win = card.ownerDocument.defaultView!;
  const nested = event.composedPath().find(node => node instanceof win.HTMLElement &&
    card.contains(node) && node.scrollHeight > node.clientHeight && /auto|scroll/.test(win.getComputedStyle(node).overflowY));
  const target = nested instanceof win.HTMLElement ? nested : card;
  const before = target.scrollTop;
  target.scrollTop += event.deltaY * scale;
  target.scrollLeft += event.deltaX * scale;
  if (target !== card && target.scrollTop === before) card.scrollTop += event.deltaY * scale;
}
