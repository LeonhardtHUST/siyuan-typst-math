export function editorCaretRange(textarea: HTMLTextAreaElement, overlay: HTMLElement) {
  const document = textarea.ownerDocument;
  if (!document.createTreeWalker || !textarea.clientWidth) return;
  let offset = textarea.selectionDirection === "backward" ? textarea.selectionStart : textarea.selectionEnd;
  const walker = document.createTreeWalker(overlay, 4 /* SHOW_TEXT */);
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    const length = (node as Text).length;
    if (offset > length || (offset === length && (node as Text).data.endsWith("\n"))) {
      offset -= length;
      continue;
    }
    const range = document.createRange();
    range.setStart(node, offset);
    range.collapse(true);
    return range;
  }
}

// Reflow and expansion can move the caret several screens away. Reveal the
// active end without editing the field or resetting its selection.
export function revealEditorCaret(textarea: HTMLTextAreaElement, overlay: HTMLElement) {
  const range = editorCaretRange(textarea, overlay);
  if (range) {
    const caret = range.getBoundingClientRect();
    const view = overlay.getBoundingClientRect();
    if (!caret.height) return;
    if (textarea.wrap === "off" && (caret.left < view.left || caret.right > view.right)) {
      textarea.scrollLeft += caret.left - view.left - view.width / 2;
    }
    if (caret.top < view.top || caret.bottom > view.bottom) {
      textarea.scrollTop += caret.top - view.top - view.height / 2;
    }
    overlay.scrollTop = textarea.scrollTop;
    overlay.scrollLeft = textarea.scrollLeft;
    // In wrapped mode the host scrolls the whole source row vertically.
    const pane = textarea.closest<HTMLElement>(".protyle-util__scroll");
    if (pane && pane.scrollHeight > pane.clientHeight) {
      const bounds = pane.getBoundingClientRect();
      const point = range.getBoundingClientRect();
      if (point.top < bounds.top || point.bottom > bounds.bottom) {
        pane.scrollTop += point.top - bounds.top - bounds.height / 2;
      }
    }
  }
}
