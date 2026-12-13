import type { NativeMathEditorSourceInput } from "./native-math-editor.ts";

type Host = {
  toolbar?: { subElementCloseCB?: () => unknown };
  wysiwyg?: { element?: HTMLElement; flushPendingInput?: () => unknown };
};

export class DetachedFormulaError extends Error {}

// SiYuan's focusBlock calls genRenderFrame when it cannot find its caret.
// That replaces the entire block preview before the editor regains focus.
// Supply the same zero-width caret for the synchronous commit only.
function provideBlockCaret(element: HTMLElement): HTMLElement | null {
  const frame = element?.firstElementChild;
  const preview = frame?.firstElementChild;
  if (!frame || !preview?.shadowRoot || preview.getAttribute("data-typst-preview") !== "block" ||
      element.getAttribute("data-type") !== "NodeMathBlock" || element.querySelector(".protyle-cursor")) return null;
  const caret = element.ownerDocument.createElement("span");
  caret.className = "protyle-cursor";
  caret.textContent = "\u200B";
  frame.append(caret);
  return caret;
}

/** Flushing the block alone does not commit the formula panel's textarea. */
async function commitFormula({ protyle, textarea, renderElement }: NativeMathEditorSourceInput): Promise<void> {
  const host = protyle as Host | null;
  const toolbar = host?.toolbar;
  if (renderElement?.isConnected === false || host?.wysiwyg?.element?.contains(renderElement) === false) {
    throw new DetachedFormulaError("Formula is no longer in its editor");
  }
  if (typeof toolbar?.subElementCloseCB !== "function") throw new Error("Missing formula commit callback");
  const focused = textarea.ownerDocument.activeElement === textarea;
  const { selectionStart, selectionEnd, selectionDirection } = textarea;
  const pane = focused ? renderElement?.closest<HTMLElement>(".protyle-content") : null;
  const scrollTop = pane?.scrollTop;
  const caret = focused ? provideBlockCaret(renderElement) : null;
  let result: unknown;
  try {
    result = toolbar.subElementCloseCB();
  } finally {
    // The host can synchronously focus the block. Restore before yielding to another edit.
    if (focused && textarea.isConnected) {
      try {
        textarea.focus({ preventScroll: true });
        textarea.setSelectionRange(selectionStart, selectionEnd, selectionDirection);
      } catch { /* Focus restoration is independent of the write. */ }

      // Older hosts can still scroll on focus. Preserve any subsequent user scroll.
      if (pane && scrollTop !== undefined && pane.scrollTop !== scrollTop) {
        const clamped = pane.scrollTop;
        queueMicrotask(() => {
          if (textarea.ownerDocument.activeElement !== textarea || !pane.contains(renderElement) ||
              pane.scrollTop !== clamped) return;
          pane.scrollTo({ top: scrollTop, behavior: "instant" });
        });
      }
    }
    caret?.remove();
  }
  if (await result === false || await host?.wysiwyg?.flushPendingInput?.() === false) {
    throw new Error("Host rejected formula save");
  }
}

export function createNativeMathSave(autoEnabled: () => boolean, onFailure: (error: unknown) => void) {
  const pending = new WeakMap<HTMLTextAreaElement, ReturnType<typeof setTimeout>>();
  function cancel(textarea: HTMLTextAreaElement) {
    const timer = pending.get(textarea);
    if (timer !== undefined) clearTimeout(timer);
    pending.delete(textarea);
  }
  function save(input: NativeMathEditorSourceInput) {
    cancel(input.textarea);
    return commitFormula(input).catch(onFailure);
  }
  function schedule(input: NativeMathEditorSourceInput) {
    const { textarea, source } = input;
    cancel(textarea);
    if (input.composing || !source.trim() || !autoEnabled()) return;
    pending.set(textarea, setTimeout(() => {
      pending.delete(textarea);
      if (textarea.isConnected && textarea.value === source && autoEnabled()) void save(input);
    }, 450));
  }
  return { save, schedule, cancel };
}
