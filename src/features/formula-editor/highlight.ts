import { installExpressionHover, type ExpressionHover } from "../../editor/expression-hover.ts";
import { editorMetrics, type AppearanceSource } from "../../editor/appearance.ts";
import { tokenizeMathSource, type MathDialect, type MathToken } from "../../editor/math-language.ts";
import { findMatchingBracket } from "./brackets.ts";
import { installIndentGuides, normalizeIndentOptions, type IndentOptions } from "../editor-indent/index.ts";

const maxSource = 16_384;
const maxTokens = 2_048;

/** 缩进设定以闭包注入（PLAN-20261208 §3.1）；对话框用它处理换行缩进和画对齐线，不改变 Tab 语义。 */
export type DraftHighlightIndent = Readonly<{
  options: () => Partial<IndentOptions>;
  guides: () => boolean;
  appearance?: AppearanceSource;
}>;

/** A visual aid only. The native textarea remains the only editing surface. */
export function draftHighlightTokens(source: string, dialect: MathDialect): readonly MathToken[] | null {
  if (source.length > maxSource) return null;
  const prefix = source.startsWith("\\traw{") ? "\\traw" : source.startsWith("\\t{") ? "\\t" : "";
  if (prefix === "") {
    const tokens = tokenizeMathSource(source, dialect);
    return tokens.length > maxTokens ? null : tokens;
  }
  const offset = prefix.length;
  const body = tokenizeMathSource(source.slice(offset), "typst");
  if (body.length >= maxTokens) return null;
  return [{ from: 0, to: offset, text: prefix, kind: "command" }, ...body.map(token => ({
    ...token, from: token.from + offset, to: token.to + offset,
  }))];
}

export const draftHighlightStyles = `
.typst-formula-source { --typst-draft-highlight: 1; position: relative; }
.typst-formula-source > textarea.typst-formula-editor__input,
.typst-formula-source__ink {
  box-sizing: border-box; font: 14px/1.55 var(--b3-font-family-code, monospace);
  letter-spacing: normal; font-kerning: none; font-variant-ligatures: none;
  text-align: start; text-indent: 0; text-transform: none; tab-size: 4;
  white-space: pre; overflow-wrap: normal; word-break: normal;
  padding: 8px; margin: 0; direction: ltr; unicode-bidi: plaintext;
  color: var(--b3-theme-on-background, #222); text-shadow: none;
}
.typst-formula-source > textarea.typst-formula-editor__input {
  display: block; width: 100%; height: 8em; min-height: 4em;
  position: relative; z-index: 1; resize: vertical; overflow: auto;
  border: 1px solid var(--b3-border-color, #888);
  background: var(--b3-theme-background, #fff);
}
[data-typst-document-source-wrap] { width: min(68vw, 880px); max-width: 100%; }
[data-typst-document-source-wrap] > textarea.typst-formula-editor__input { height: clamp(8em, 34vh, 24em); }
.typst-formula-source__mirror {
  position: absolute; overflow: hidden; pointer-events: none; user-select: none;
  background: var(--b3-theme-background, #fff);
}
.typst-formula-source__mirror[hidden] { display: none !important; }
.typst-formula-source__ink {
  display: block; min-width: max-content; border: 0; padding-inline-end: 0;
}
.typst-formula-source[data-highlight="on"] > textarea.typst-formula-editor__input {
  color: transparent !important; background: transparent;
  caret-color: var(--b3-theme-on-background, #222);
}
.typst-formula-source[data-highlight="on"] > textarea.typst-formula-editor__input::selection {
  color: transparent; background-color: color-mix(in srgb, var(--b3-theme-primary, #265cbd) 32%, transparent);
}
.typst-formula-source__ink [data-token="comment"] { color: var(--b3-theme-on-surface, #626a73); }
.typst-formula-source__ink [data-token="string"] { color: var(--b3-card-success-color, #167347); }
.typst-formula-source__ink [data-token="command"],
.typst-formula-source__ink [data-token="keyword"] { color: var(--b3-theme-primary, #2959ac); }
.typst-formula-source__ink [data-token="function"],
.typst-formula-source__ink [data-token="symbol"] { color: var(--b3-card-info-color, #255c95); }
.typst-formula-source__ink [data-token="number"] { color: var(--b3-card-warning-color, #854600); }
.typst-formula-source__ink [data-pair] {
  background: color-mix(in srgb, var(--b3-theme-primary, #265cbd) 20%, transparent);
  text-decoration: underline;
}
@media (forced-colors: active) {
  .typst-formula-source__mirror { display: none !important; }
  .typst-formula-source[data-highlight="on"] > textarea.typst-formula-editor__input {
    color: FieldText !important; background: Field; caret-color: auto;
  }
  .typst-formula-source[data-highlight="on"] > textarea.typst-formula-editor__input::selection {
    color: HighlightText; background: Highlight;
  }
}
`;

export interface DraftHighlight {
  update(dialect: MathDialect, composing: boolean): void;
  dispose(): void;
}

/** Undefined on a stand-in DOM, on older hosts, or without a valid native textarea. */
export function installDraftHighlight(wrapper: unknown, input: unknown, options?:Readonly<{
  tokenize?:(source:string,dialect:MathDialect)=>readonly MathToken[]|null;
  matchBrackets?:boolean;
  hover?: ExpressionHover;
  indent?:DraftHighlightIndent;
}>): DraftHighlight | undefined {
  const field = input as HTMLTextAreaElement;
  const host = wrapper as HTMLElement;
  const doc = field.ownerDocument;
  const view = doc?.defaultView as (Window & typeof globalThis) | null | undefined;
  if (view === null || view === undefined || !(field instanceof view.HTMLTextAreaElement) ||
      !(host instanceof view.HTMLElement) || typeof view.ResizeObserver !== "function") return;

  const mirror = doc.createElement("div");
  mirror.className = "typst-formula-source__mirror";
  mirror.hidden = true;
  mirror.setAttribute("aria-hidden", "true");
  const ink = doc.createElement("div");
  ink.className = "typst-formula-source__ink";
  mirror.append(ink);
  host.prepend(mirror);

  // 对齐线画在 __ink 内部：wrap=off + white-space:pre，列位置直接来自字符矩形，不量字宽。
  // textarea 与 __ink 的 tab-size 必须跟随缩进宽度，否则制表符停靠点与对齐线不一致。
  const indent = options?.indent;
  let previousTabSize: [string, string] | null = null;
  const syncTabSize = () => {
    if (!indent) return;
    let width = 4;
    try { width = normalizeIndentOptions(indent.options()).width; } catch { width = 4; }
    const size = String(width);
    if (previousTabSize === null) {
      previousTabSize = [field.style.getPropertyValue("tab-size"), ink.style.getPropertyValue("tab-size")];
    }
    field.style.setProperty("tab-size", size);
    ink.style.setProperty("tab-size", size);
  };
  const guides = indent ? installIndentGuides({
    container: ink,
    getSource: () => field.value,
    getOptions: () => indent.options(),
    offset: () => indent.appearance?.read().guideOffset ?? 4,
    enabled: () => { try { return !mirror.hidden && indent.guides() === true; } catch { return false; } },
  }) : undefined;

  let dialect: MathDialect = "typst";
  let composing = false;
  let disposed = false;
  let lastSource: string | null = null;
  let lastDialect: MathDialect | null = null;
  let drawable = false;
  let brackets = new Map<number, HTMLElement>();
  let active: HTMLElement[] = [];
  let lastCaret: number | null = null;
  const sync = () => {
    if (disposed || mirror.hidden) return;
    const width = field.clientWidth, height = field.clientHeight;
    // CSS may be unavailable, e.g. host policy or an embedded test page.
    // Observe actual viewport dimensions rather than masking a native field
    // whose mirror has not been laid out yet.
    if (width === 0 || height === 0) {
      mirror.hidden = true;
      host.removeAttribute("data-highlight");
      return;
    }
    mirror.style.left = `${field.offsetLeft + field.clientLeft}px`;
    mirror.style.top = `${field.offsetTop + field.clientTop}px`;
    mirror.style.width = `${width}px`;
    mirror.style.height = `${height}px`;
    // Native textarea overflow may omit end padding on long lines. Use the
    // field's own reported width so taking the rightmost scroll step cannot
    // make the mirror clamp before the caret. The content's intrinsic minimum
    // still preserves CJK and glyph advance width across engines.
    ink.style.width = `${field.scrollWidth}px`;
    mirror.scrollTop = field.scrollTop;
    mirror.scrollLeft = field.scrollLeft;
  };

  const markPair = () => {
    if (mirror.hidden || options?.matchBrackets===false) return;
    const caret = field.selectionEnd;
    if (caret === lastCaret) return;
    lastCaret = caret;
    for (const token of active) token.removeAttribute("data-pair");
    active = [];
    const pair = findMatchingBracket(field.value, caret);
    if (!pair.matched) return;
    const from = brackets.get(pair.from), to = brackets.get(pair.to);
    if (from === undefined || to === undefined) return;
    active = [from, to];
    for (const token of active) token.setAttribute("data-pair", "1");
  };

  const refresh = () => {
    if (disposed) return;
    if (composing || view.getComputedStyle(host).getPropertyValue("--typst-draft-highlight").trim() !== "1") {
      mirror.hidden = true;
      host.removeAttribute("data-highlight");
      return;
    }
    const source = field.value;
    if (source !== lastSource || dialect !== lastDialect) {
      lastSource = source;
      lastDialect = dialect;
      lastCaret = null;
      active = [];
      brackets = new Map();
      const tokens = (options?.tokenize ?? draftHighlightTokens)(source, dialect);
      drawable = tokens !== null;
      ink.replaceChildren(...(guides ? [guides.element] : []));
      if (tokens !== null) {
        const children = doc.createDocumentFragment();
        for (const token of tokens) {
          const span = doc.createElement("span");
          span.setAttribute("data-token", token.kind);
          span.setAttribute("data-start", String(token.from));
          span.textContent = token.text;
          if (token.kind === "bracket") brackets.set(token.from, span);
          children.append(span);
        }
        // CSS collapses the final empty visual line otherwise. This sentinel
        // belongs only to the mirror and is never exposed by copy/save.
        if (source.endsWith("\n")) children.append(doc.createTextNode("\u200b"));
        ink.append(children);
      }
    }
    mirror.hidden = !drawable;
    if (!drawable) {
      host.removeAttribute("data-highlight");
      return;
    }
    sync();
    syncTabSize();
    if (!mirror.hidden) host.setAttribute("data-highlight", "on");
    markPair();
    guides?.requestRefresh();
  };

  const appearance = indent?.appearance;
  let automaticHeight = field.style.height;
  const applyAppearance = () => {
    if (!appearance || disposed) return;
    const settings = appearance.read();
    const m = editorMetrics(settings);
    for (const element of [field, ink]) {
      element.style.fontSize = m.size + "px";
      element.style.lineHeight = m.line + "px";
      element.style.fontFamily = settings.monoFont || "var(--b3-font-family-editor-code,var(--b3-font-family-code,monospace))";
      element.style.padding = m.vertical + "px " + m.horizontal + "px";
    }
    ink.style.paddingInlineEnd = "0";
    // Keep a height the user has chosen by dragging the resize handle.
    if (field.style.height === automaticHeight) {
      automaticHeight = (m.line * 5 + m.vertical * 2 + 2) + "px";
      field.style.height = automaticHeight;
    }
  };
  applyAppearance();
  const unsubscribe = appearance?.subscribe(() => { applyAppearance(); refresh(); });
  field.addEventListener("scroll", sync, { passive: true });
  for (const kind of ["select", "click", "keyup", "focus"]) field.addEventListener(kind, markPair);
  const disposeHover = options?.hover && typeof doc.elementsFromPoint === "function"
    ? installExpressionHover(field, ink, () => !mirror.hidden && (dialect === "typst" || /^\\t(raw)?\{/.test(field.value)), options.hover)
    : undefined;
  const observer = new view.ResizeObserver(refresh);
  observer.observe(field);
  return {
    update(nextDialect, nextComposition) {
      dialect = nextDialect;
      composing = nextComposition;
      refresh();
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      unsubscribe?.();
      disposeHover?.();
      observer.disconnect();
      guides?.dispose();
      if (previousTabSize !== null) {
        for (const [element, value] of [[field, previousTabSize[0]], [ink, previousTabSize[1]]] as const) {
          if (value === "") element.style.removeProperty("tab-size"); else element.style.setProperty("tab-size", value);
        }
      }
      field.removeEventListener("scroll", sync);
      for (const kind of ["select", "click", "keyup", "focus"]) field.removeEventListener(kind, markPair);
      host.removeAttribute("data-highlight");
      mirror.remove();
    },
  };
}
