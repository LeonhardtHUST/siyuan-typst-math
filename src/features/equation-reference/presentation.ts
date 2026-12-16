import { t } from "../../i18n/index.ts";
import { formatReferenceParts, referenceTemplateFor, type ReferenceTemplates } from "./template.ts";
import type { Resolution } from "./interdoc.ts";

const prefix = "data-typst-ref-";
export function clearParts(node:Element) {
  for (const name of node.getAttributeNames?.() ?? []) if (name.startsWith(prefix)) node.removeAttribute(name);
}

// A native span is edited and serialized by SiYuan. Never put child elements
// inside it. CSS reads the segments as text and supplies inert SVG chevrons.
const separator = `url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='12' height='12' viewBox='0 0 12 12'%3E%3Cpath d='M4 2l4 4-4 4' fill='none' stroke='%23888' stroke-width='1.4' stroke-linecap='round'/%3E%3C/svg%3E")`;
const depth = 8;
export const presentationCss = `
.protyle-wysiwyg [data-typst-ref-count]::before {
  color:var(--b3-theme-on-surface,GrayText); font-family:var(--b3-font-family-editor,sans-serif);font-style:normal;
  font-size:calc(var(--b3-font-size-editor,16px)*.92); white-space:pre-wrap; overflow-wrap:anywhere;
}
${Array.from({length:depth},(_,i)=>{
  const pieces = Array.from({length:i+1},(_,n)=>"attr(data-typst-ref-"+n+")");
  return `.protyle-wysiwyg [data-typst-ref-count="${i+1}"]::before {content:${pieces.join(" "+separator+" ")}}
  .protyle-wysiwyg [data-typst-ref-count="${i+1}"][data-typst-ref-tail]::before {content:${pieces.join(" "+separator+" ")} ${separator}}`;
}).join("\n")}
.protyle-wysiwyg :is(a[data-typst-equation-link],span[data-typst-inline-equation-number])[data-typst-ref-count][data-typst-reference-text][data-typst-ref-body]::after {content:attr(data-typst-ref-body) !important}
.protyle-wysiwyg [data-typst-ref-state]::after {color:var(--b3-theme-error,Mark)}
`;

export function present(node:HTMLElement, number:string, label:string, override:string, templates:ReferenceTemplates,
  resolution?:Resolution):string {
  const context = resolution?.context;
  const parts = formatReferenceParts(override || referenceTemplateFor(templates,context),number,label,context) ?? [];
  const text = parts.map(p=>p.text).join("") || number;
  const attrs = new Map<string,string>();
  if (context) attrs.set("path",context.path);
  if (resolution?.documentId) attrs.set("doc",resolution.documentId);
  if (resolution && resolution.state !== "resolved") attrs.set("state",resolution.state);
  if (!resolution || resolution.state === "resolved" || (resolution.state==="unavailable" && resolution.previous)) {
    const segments:string[] = [];
    let end = 0;
    while (parts[end]?.kind === "source") {
      segments.push(parts[end++].text);
      if (parts[end]?.kind !== "separator") break;
      end++;
    }
    if (segments.length) {
      if (segments.length > depth) segments.splice(0,segments.length-depth+1,segments.slice(0,segments.length-depth+1).join(" › "));
      attrs.set("count",String(segments.length));
      segments.forEach((s,i)=>attrs.set(String(i),s));
      if (parts[end-1]?.kind === "separator") attrs.set("tail","1");
      attrs.set("body",parts.slice(end).map(p=>p.text).join(""));
    }
  }
  for (const name of node.getAttributeNames?.() ?? []) {
    if (name.startsWith(prefix) && !attrs.has(name.slice(prefix.length))) node.removeAttribute(name);
  }
  for (const [name,value] of attrs) {
    if (node.getAttribute(prefix+name)!==value) node.setAttribute(prefix+name,value);
  }
  return text;
}

export function problemText(state:Exclude<Resolution["state"],"resolved"|"unrelated">) {
  switch (state) {
    case "conflict": return t("equation.refConflict");
    case "missing": return t("equation.refMissing");
    case "unnumbered": return t("equation.refUnnumbered");
    case "unavailable": return t("equation.refUnavailable");
  }
}
