// A read-only projection of the highlighted source. Keep the textarea and
// overlay untouched so typing, undo and compiler diagnostics use real offsets.
export function drawFoldView(
  folded: HTMLElement, overlay: HTMLElement, source: string,
  pairs: ReadonlyMap<number, {end: number}>, collapsed: ReadonlySet<number>, zh: boolean,
  toggle: (start: number) => void, edit: (position: number, scrollDelta: number, horizontalDelta: number) => void,
) {
  const doc = folded.ownerDocument;
  const fragment = doc.createDocumentFragment();
  const walker = doc.createTreeWalker(overlay, doc.defaultView!.NodeFilter.SHOW_TEXT);
  let offset = 0, skip = 0;
  while (walker.nextNode() && offset < source.length) {
    const text = walker.currentNode as Text;
    const from = offset;
    offset += text.length;
    // Hidden annotations and folded contents still consume source offsets.
    if (from < skip || text.parentElement?.closest("[data-typst-marker]")) continue;
    const token = text.parentElement?.closest<HTMLElement>("[data-typst-token]");
    const pair = collapsed.has(from) ? pairs.get(from) : undefined;
    // The tokenizer emits each opening and closing delimiter as its own token.
    if (pair) {
      skip = pair.end + 1;
      const button = doc.createElement("button");
      button.type = "button";
      button.dataset.sourceStart = String(from);
      button.setAttribute("aria-expanded", "false");
      const lines = source.slice(from, skip).split("\n").length;
      const count = zh ? lines + " 行" : lines + " lines";
      button.title = zh ? "展开" : "Expand";
      button.setAttribute("aria-label", button.title);
      button.style.cssText = "display:inline-block;vertical-align:baseline;padding:0 .3em;margin:0 .08em;" +
        "background:var(--b3-theme-primary-lightest,#3975cf1a);border:0;border-radius:5px;" +
        "color:var(--b3-theme-primary,#3975cf);font:inherit;line-height:1.2;white-space:nowrap;cursor:pointer";
      if (token?.style.color) button.style.color = token.style.color;
      button.textContent = source[from] + "…" + source[pair.end];
      button.onmousedown = event => event.preventDefault();
      button.onclick = event => { event.preventDefault(); event.stopPropagation(); toggle(from); };
      fragment.append(button);
      if (lines > 1) {
        const hint = doc.createElement("small");
        hint.setAttribute("aria-hidden", "true");
        hint.textContent = count;
        hint.style.cssText = "margin-inline:.25em;color:var(--b3-theme-on-surface,#888);opacity:.75;" +
          "font:italic .82em var(--b3-font-family,system-ui);white-space:nowrap;user-select:none;cursor:pointer";
        hint.onmousedown = button.onmousedown;
        hint.onclick = button.onclick;
        fragment.append(hint);
      }
      continue;
    }

    const part = doc.createElement("span");
    part.dataset.sourceStart = String(from);
    part.textContent = text.data;
    if (token) {
      part.style.color = token.style.color;
      part.style.textDecoration = token.style.textDecoration;
      part.style.textUnderlineOffset = token.style.textUnderlineOffset;
    }
    part.onclick = event => {
      event.stopPropagation();
      const selection = doc.getSelection();
      // The textarea can still own the selection when a folded token is
      // clicked. Ask the browser for a text offset, including soft wraps.
      const hit = doc.caretPositionFromPoint?.(event.clientX, event.clientY);
      const range = !hit && doc.caretRangeFromPoint?.(event.clientX, event.clientY);
      const node = hit?.offsetNode ?? (range && range.startContainer);
      const pos = node === part.firstChild ? hit?.offset ?? (range ? range.startOffset : 0)
        : selection?.anchorNode === part.firstChild ? selection.anchorOffset : 0;
      const point = doc.createRange();
      point.setStart(text, pos);
      point.collapse(true);
      const original = point.getBoundingClientRect();
      point.setStart(part.firstChild!, pos);
      point.collapse(true);
      const visible = point.getBoundingClientRect();
      const measured = original.height && visible.height;
      edit(from + pos, measured ? original.top - visible.top : 0, measured ? original.left - visible.left : 0);
    };
    fragment.append(part);
  }
  folded.replaceChildren(fragment);
}
