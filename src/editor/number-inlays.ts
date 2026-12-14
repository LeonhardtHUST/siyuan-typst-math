import { equationRowRanges } from "../features/equation-reference/row-labels.ts";
import { currentLocale } from "../i18n/index.ts";

// Keep every code unit in the overlay for wrapping, find ranges and caret geometry.
// Only the first text fragment draws a hint, even across split diagnostic tokens.
const css = `
[data-typst-marker]:not([data-reveal]) {
  position:relative; color:transparent; -webkit-text-fill-color:transparent;
}
[data-typst-marker][data-hint]:not([data-reveal])::before {
  content:attr(data-hint); position:absolute; left:0; top:0;
  white-space:nowrap; font-size:.82em; line-height:1.3; padding:0 .38em; border-radius:.4em;
  color:var(--b3-theme-on-surface,#777); -webkit-text-fill-color:currentColor;
  background:color-mix(in srgb,currentColor 10%,transparent); opacity:.78; pointer-events:none;
}
:is(.protyle-util,.editor-tool-sheet):has([data-typst-find]) [data-typst-marker] {
  color:inherit; -webkit-text-fill-color:inherit;
}
:is(.protyle-util,.editor-tool-sheet):has([data-typst-find]) [data-typst-marker]::before { content:none; }
`;

type Marker = { start: number; end: number; label: string; hint: string };

export function numberMarkers(source: string): Marker[] {
  if (!source.includes("eq:") || !source.includes("/*")) return [];
  const markers: Marker[] = [];
  for (const { markerStart: start, markerEnd: end } of equationRowRanges(source)) {
    if (start === undefined || end === undefined) continue;
    const label = source.slice(source.indexOf("<", start) + 1, source.indexOf(">", start));
    const generated = /^eq:b\d{14}-[a-z0-9]{7}-r\d+(?:-\d+)?$/.test(label);
    const hint = generated ? (currentLocale() === "zh_CN" ? "已编号" : "Numbered") : label;
    markers.push({ start, end, label, hint });
  }
  return markers;
}

export function installNumberInlays(box: HTMLTextAreaElement, overlay: HTMLElement, signal: AbortSignal) {
  const doc = box.ownerDocument;
  let style: HTMLStyleElement | undefined;
  let source = "";
  let markers: Marker[] = [];
  let fragments: { marker: Marker; span: HTMLElement }[] = [];
  let composing = false;

  function sync() {
    const a = box.selectionStart, b = box.selectionEnd;
    const all = a === 0 && b === source.length;
    for (const { marker, span } of fragments) {
      span.toggleAttribute("data-reveal", composing || (!all && a < marker.end && b > marker.start));
    }
  }

  function protect(event: KeyboardEvent | InputEvent, backward: boolean) {
    if (event.defaultPrevented || event.isComposing || composing || box.readOnly || box.disabled ||
        !markers.length || source !== box.value) return;
    const at = box.selectionStart;
    if (at !== box.selectionEnd) {
      // Holding down the key is still the first press. A fresh press deletes normally.
      if ("repeat" in event && event.repeat && markers.some(m => m.start === at && m.end === box.selectionEnd)) {
        event.preventDefault();
        event.stopImmediatePropagation();
      }
      return;
    }
    const marker = markers.find(m => at === (backward ? m.end : m.start));
    if (!marker) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    box.setSelectionRange(marker.start, marker.end);
    sync();
  }
  box.addEventListener("keydown", event => {
    if (event.key === "Backspace" || event.key === "Delete") protect(event, event.key === "Backspace");
  }, { capture: true, signal });
  box.addEventListener("beforeinput", event => {
    if (event.inputType === "deleteContentBackward" || event.inputType === "deleteContentForward") {
      protect(event, event.inputType === "deleteContentBackward");
    }
  }, { capture: true, signal });
  for (const type of ["selectionchange", "select", "keyup", "click"]) box.addEventListener(type, sync, { signal });
  box.addEventListener("compositionstart", () => { composing = true; sync(); }, { signal });
  box.addEventListener("compositionend", () => { composing = false; sync(); }, { signal });

  function clear() {
    for (const { span } of fragments) {
      if (overlay.contains(span)) span.replaceWith(...span.childNodes);
    }
    fragments = [];
    markers = [];
  }
  signal.addEventListener("abort", () => { clear(); style?.remove(); }, { once: true });

  function render(enabled: boolean) {
    clear();
    if (!enabled || signal.aborted || !doc.createTreeWalker) return;
    source = box.value;
    markers = numberMarkers(source);
    if (!markers.length) return;
    const text = overlay.textContent;
    if (text !== source && text !== source + "\u200b") { markers = []; return; }
    if (!style) {
      style = doc.createElement("style");
      style.textContent = css;
      doc.head.append(style);
    }
    const walker = doc.createTreeWalker(overlay, 4 /* SHOW_TEXT */);
    const parts: { node: Text; offset: number; marker: Marker }[] = [];
    let offset = 0, index = 0;
    for (let node = walker.nextNode() as Text | null; node && index < markers.length; node = walker.nextNode() as Text | null) {
      const end = offset + node.length;
      while (index < markers.length && markers[index].start < end) {
        const marker = markers[index];
        if (node.length) parts.push({ node, offset, marker });
        if (marker.end > end) break;
        index++;
      }
      offset = end;
    }
    // Split backwards so earlier offsets in the same token stay valid.
    for (const { node, offset, marker } of parts.reverse()) {
      if (marker.end < offset + node.length) node.splitText(marker.end - offset);
      const part = marker.start > offset ? node.splitText(marker.start - offset) : node;
      const span = doc.createElement("span");
      span.dataset.typstMarker = marker.label;
      if (marker.start >= offset) span.dataset.hint = marker.hint;
      part.replaceWith(span);
      span.append(part);
      fragments.push({ marker, span });
    }
    sync();
  }
  return { render };
}
