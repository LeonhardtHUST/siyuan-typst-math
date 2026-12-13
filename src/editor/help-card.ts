import type { MathDialect, lookupMathHelp } from "./math-language.ts";
import type { DocsTrigger, EditorSettings } from "../features/settings/editor-settings.ts";

type Help = NonNullable<ReturnType<typeof lookupMathHelp>>;
export type HelpRenderer = (element: HTMLElement, source: string, dialect: MathDialect,
  signal: AbortSignal) => Promise<Element | null>;

export function matchesDocsTrigger(event: Pick<MouseEvent, "ctrlKey" | "metaKey" | "altKey" | "shiftKey">,
    trigger: DocsTrigger): boolean {
  const { ctrlKey, metaKey, altKey, shiftKey } = event;
  if (trigger === "ctrlClick") return (ctrlKey || metaKey) && !altKey && !shiftKey;
  if (trigger === "altClick") return altKey && !ctrlKey && !metaKey && !shiftKey;
  if (trigger === "shiftClick") return shiftKey && !ctrlKey && !metaKey && !altKey;
  if (trigger === "metaClick") return metaKey && !ctrlKey && !altKey && !shiftKey;
  return !ctrlKey && !metaKey && !altKey && !shiftKey;
}

export function docsActionHint(settings: Pick<EditorSettings, "ctrlDocs" | "docsTrigger">, zh: boolean): string {
  if (!settings.ctrlDocs) return zh ? "点击下方链接以查看文档" : "Follow the link to view documentation";
  const modifier = { ctrlClick: "Ctrl", altClick: "Alt", shiftClick: "Shift", metaClick: "⌘" };
  if (settings.docsTrigger === "click") return zh ? "单击以查看文档" : "Click to view documentation";
  const key = modifier[settings.docsTrigger];
  return zh ? `按住 ${key} 单击以查看文档` : `Hold ${key} and click to view documentation`;
}

// Examples are fixed reference data. The caller supplies the corresponding
// engine and its sanitized SVG/MathML, never HTML from the edited formula.
export function fillHelpCard(host: HTMLElement, help: Help, hint: string, zh: boolean,
    element: HTMLElement, render: HelpRenderer | undefined, signal: AbortSignal,
    reposition: () => void) {
  const doc = host.ownerDocument;
  const row = (tag: string, className: string, text?: string) => {
    const node = doc.createElement(tag);
    node.className = "typst-help-" + className;
    if (text) node.textContent = text;
    return node;
  };
  const card = row("section", "card");
  card.style.cssText = "display:grid;gap:10px;min-width:0;padding:6px";
  const heading = row("div", "heading");
  heading.style.cssText = "display:flex;align-items:baseline;gap:12px;justify-content:space-between";
  const title = row("code", "title", help.title);
  title.style.cssText = "font-family:var(--typst-math-mono,monospace);font-weight:600;font-size:14px";
  const engine = row("span", "engine", help.dialect === "typst" ? "Typst" : "KaTeX");
  engine.style.cssText = "font-size:11px;color:var(--b3-theme-on-surface,#777)";
  heading.append(title, engine);
  card.append(heading, row("div", "detail", help.detail));
  const examples = row("div", "examples");
  examples.style.cssText = "display:grid;gap:8px";
  card.append(examples);
  for (const example of help.examples) {
    const sample = row("div", "example");
    sample.style.cssText = "display:grid;gap:6px;padding:8px;border:1px solid var(--b3-border-color,#ddd);border-radius:6px;min-width:0";
    const code = row("code", "source", example.source);
    code.style.cssText = "font-family:var(--typst-math-mono,monospace);font-size:12px;white-space:pre-wrap;overflow-wrap:anywhere";
    sample.append(code);
    examples.append(sample);
    if (!example.math) continue;
    const preview = row("div", "preview", zh ? "正在渲染…" : "Rendering…");
    preview.style.cssText = "overflow:auto;max-width:100%;padding:4px 0;font-size:16px;min-height:24px";
    preview.setAttribute("aria-label", zh ? "公式预览" : "Formula preview");
    sample.append(preview);
    void (async () => {
      let result: Element | null = null;
      try { result = await render?.(element, example.source, help.dialect, signal) ?? null; } catch { /* Keep the readable source. */ }
      if (signal.aborted || !card.isConnected) return;
      if (result) {
        if (result instanceof doc.defaultView!.SVGElement) {
          result.style.maxWidth = "100%";
          result.style.height = "auto";
        }
        preview.replaceChildren(result);
      } else {
        preview.textContent = zh ? "预览暂不可用" : "Preview unavailable";
        preview.style.fontSize = "12px";
        preview.style.color = "var(--b3-theme-on-surface,#777)";
      }
      reposition();
    })();
  }
  if (help.notes.length) {
    const notes = row("div", "notes");
    notes.style.cssText = "display:grid;gap:4px;color:var(--b3-theme-on-surface,#777);font-size:12px";
    for (const note of help.notes) notes.append(row("div", "note", note));
    card.append(notes);
  }
  const footer = row("div", "footer");
  footer.style.cssText = "display:grid;gap:4px;border-top:1px solid var(--b3-border-color,#ddd);padding-top:8px";
  const link = row("a", "link", zh ? "查看文档" : "View documentation") as HTMLAnchorElement;
  link.href = help.url;
  link.target = "_blank";
  link.rel = "noopener noreferrer";
  link.style.cssText = "color:var(--b3-theme-primary,#4285cc);cursor:pointer";
  link.style.setProperty("text-decoration", "none", "important");
  const action = row("div", "action", hint);
  action.style.cssText = "font-size:12px;color:var(--b3-theme-on-surface,#777)";
  footer.append(link, action);
  card.append(footer);
  host.append(card);
}
