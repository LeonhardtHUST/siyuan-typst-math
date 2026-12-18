// SiYuan's native formula textarea stops every keydown at the target. Its
// shortcut dispatcher listens on window, after editor and plugin handlers.
function reload(event: KeyboardEvent) {
  return (event.ctrlKey || event.metaKey) && !event.altKey && !event.shiftKey &&
    (event.code === "KeyR" || event.key.toLowerCase() === "r");
}

export function isHostShortcut(event: KeyboardEvent) {
  if (event.defaultPrevented || event.isComposing || event.keyCode === 229 ||
      event.getModifierState?.("AltGraph")) return false;
  if (/^F\d{1,2}$/.test(event.key)) return true;
  if (!event.ctrlKey && !event.metaKey && !event.altKey) return false;
  // Keep text navigation, clipboard and native undo local to the field.
  if (/^(Control|Meta|Shift|Alt|Dead|Process|Arrow\w+|Home|End|PageUp|PageDown|Backspace|Delete|Tab|Enter|Escape)$/.test(event.key)) return false;
  return event.altKey || (event.shiftKey && !/^[zv]$/i.test(event.key)) || !/^[acvxyz]$/i.test(event.key);
}

export function installShortcutFallback(root: Element, box?: HTMLTextAreaElement | null) {
  const doc = root.ownerDocument;
  const win = doc.defaultView;
  if (!win?.addEventListener || !win.removeEventListener) return () => {};
  const forward = (event: KeyboardEvent) => {
    if (!event.cancelBubble || doc.activeElement !== box || !isHostShortcut(event)) return;
    // Dispatch outside the textarea so neither native editing nor its stop
    // handler runs twice. SiYuan resolves its current bindings and priorities.
    const copy = new win.KeyboardEvent("keydown", {
      key: event.key, code: event.code, keyCode: event.keyCode, location: event.location,
      ctrlKey: event.ctrlKey, metaKey: event.metaKey, altKey: event.altKey, shiftKey: event.shiftKey,
      repeat: event.repeat, bubbles: true, cancelable: true, view: win,
    });
    if (!root.dispatchEvent(copy) || reload(event)) event.preventDefault();
  };
  function guard(event: KeyboardEvent) {
    // Run after the host. A removed replace binding must not reload a draft.
    if (reload(event) && event.composedPath().includes(root)) event.preventDefault();
  }
  box?.addEventListener("keydown", forward);
  win.addEventListener("keydown", guard);
  return () => {
    box?.removeEventListener("keydown", forward);
    win.removeEventListener("keydown", guard);
  };
}
