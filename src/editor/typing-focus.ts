// Keep edits on the native textarea. Moving focus before the browser performs
// its default input preserves the original key, composition and undo history.
export function installTypingFocus(panel: Element, box: HTMLTextAreaElement, alive: () => boolean) {
  const doc = box.ownerDocument;
  const win = doc.defaultView;
  if (!win?.AbortController) return;
  const lifetime = new win.AbortController();
  const { signal } = lifetime;
  let touched = false;
  const initial = [box.selectionStart, box.selectionEnd];
  const mark = () => { touched = true; };
  for (const type of ["pointerdown", "click", "keydown", "input", "compositionstart"]) {
    box.addEventListener(type, mark, { signal });
  }

  function resume() {
    if (!alive() || box.readOnly || box.disabled || !box.getClientRects().length) return;
    const value = box.value;
    const { selectionStart: start, selectionEnd: end, selectionDirection } = box;
    const untouched = !touched && initial[0] === start && initial[1] === end;
    if (doc.activeElement !== box) box.focus({ preventScroll: true });
    if (doc.activeElement !== box || box.value !== value || !alive()) return;
    if (untouched && start !== value.length) box.setSelectionRange(value.length, value.length);
    else if (box.selectionStart !== start || box.selectionEnd !== end)
      box.setSelectionRange(start, end, selectionDirection);
  }

  const main = (target: Element) => target === panel ||
    (!target.closest("input,textarea,select,[contenteditable=true],[data-typst-find],[data-typst-tool-popup],.typst-assist-popup,[role=listbox]") &&
      !!target.closest(".block__icons,.typst-editor-status,.typst-ide-gutter,.typst-assist-folded,.protyle-util__scroll"));
  panel.addEventListener("keydown", raw => {
    const e = raw as KeyboardEvent;
    const target = e.target as Element;
    if (target !== doc.activeElement || !main(target) || e.defaultPrevented || e.metaKey ||
        ((e.ctrlKey || e.altKey) && !e.getModifierState("AltGraph"))) return;
    if (e.key === " " && target.closest("button,[role=button]")) return;
    if (e.key === "Dead" || e.key === "Process" || e.keyCode === 229 || Array.from(e.key).length === 1) resume();
  }, { capture: true, signal });

  let drag: AbortController | undefined;
  panel.addEventListener("mousedown", raw => {
    const e = raw as MouseEvent;
    const target = e.target as Element;
    if (e.button !== 0 || target.closest("button,[role=button],a")) return;
    const edge = target.parentElement === panel && target.matches('[class*="resize__"]');
    if (!edge && !(main(target) && (target === panel || target.closest(".block__icons,.typst-editor-status")))) return;
    // Resize handles must still reach the host and the independent axis lock.
    if (!edge) e.preventDefault();
    resume();
    if (!edge && !target.closest(".resize__move")) return;
    drag?.abort();
    const gesture = drag = new win.AbortController();
    const stop = () => gesture.abort();
    // The pointer may be outside the panel when the host finishes the drag.
    win.addEventListener("mouseup", () => {
      stop();
      queueMicrotask(() => {
        if (!signal.aborted && drag === gesture && (doc.activeElement === doc.body || doc.activeElement === panel)) resume();
      });
    }, { signal: gesture.signal, capture: true });
    win.addEventListener("blur", stop, { signal: gesture.signal });
    win.addEventListener("pointerdown", stop, { signal: gesture.signal, capture: true });
    win.addEventListener("focusin", event => {
      if (event.target !== panel && event.target !== box) stop();
    }, { signal: gesture.signal, capture: true });
  }, { signal });
  return () => { drag?.abort(); lifetime.abort(); };
}
