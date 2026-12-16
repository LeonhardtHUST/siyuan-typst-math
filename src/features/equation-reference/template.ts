export const referenceTemplateAttribute = "custom-typst-reference-template";

export type ReferenceContext = Readonly<{
  scope: "local" | "document" | "notebook";
  /** Shortest unambiguous path, without a leading slash. */
  source: readonly string[];
  document: string;
  notebook: string;
  path: string;
  heading?: string;
}>;

export type ReferenceTemplates = {
  referenceTemplate: string;
  documentReferenceTemplate: string;
  notebookReferenceTemplate: string;
};

export function defaultReferenceTemplates(local: string): ReferenceTemplates {
  const external = "{source}{separator}" + local;
  return { referenceTemplate: local, documentReferenceTemplate: external, notebookReferenceTemplate: external };
}

export function referenceTemplateFor(templates: ReferenceTemplates, context?: ReferenceContext): string {
  switch (context?.scope) {
    case "document": return templates.documentReferenceTemplate;
    case "notebook": return templates.notebookReferenceTemplate;
    default: return templates.referenceTemplate;
  }
}

// This parser also runs in the headless SiYuan kernel. No markup, expressions
// or recursive expansion: literals and substitutions are always plain text.
const field = /\{(number|value|label|document|notebook|path|heading|source|separator|sourcePath|sourceTitle)\}/g;

export function isReferenceTemplate(value: unknown): value is string {
  if (typeof value !== "string" || value.length > 120 || /[\u0000-\u001f\u007f-\u009f\u2028\u2029]/.test(value)) return false;
  return value.match(/\{(?:number|value)\}/g)?.length === 1 && !/[{}]/.test(value.replace(field, ""));
}

export type ReferencePart = {kind: "source" | "separator" | "text" | "number"; text: string};

export function formatReferenceParts(template: string, number: string, label: string, context?: ReferenceContext): ReferencePart[] | null {
  if (!isReferenceTemplate(template)) return null;
  const bare = /^[①-⑳㉑-㉟㊱-㊿]$/.test(number) ? number.normalize("NFKC")
    : /^(?:\(.+\)|〔.+〕)$/.test(number) ? number.slice(1, -1) : number;
  const source = context && context.scope !== "local" ? context.source.filter(Boolean) : [];
  const parts: ReferencePart[] = [];
  const add = (kind: ReferencePart["kind"], text: string) => {
    if (text) parts.push({kind, text});
  };
  let start = 0;
  let omitted = false;
  for (const match of template.matchAll(field)) {
    add("text", template.slice(start, match.index));
    const skipSeparator = omitted && start === match.index;
    start = match.index! + match[0].length;
    const count = parts.length;
    switch (match[1]) {
      case "number": add("number", number); break;
      case "value": add("number", bare); break;
      case "label": add("text", label); break;
      case "document": add("source", context?.document ?? ""); break;
      case "notebook": add("source", context?.notebook ?? ""); break;
      case "path": add("source", context?.path ?? ""); break;
      case "heading": add("source", context?.heading ?? ""); break;
      case "source":
        source.forEach((text, index) => {
          if (index) add("separator", " › ");
          add("source", text);
        });
        break;
      case "separator":
        if (!skipSeparator && parts.length && parts[parts.length - 1].kind !== "separator") add("separator", " › ");
        break;
      // Include the delimiters so a per-link override remains valid after a move
      // into the local document, where the whole source prefix disappears.
      case "sourcePath": if (source.length) add("source", source.join("/") + "/"); break;
      case "sourceTitle": if (source.length) add("source", "《" + source.join("·") + "》"); break;
    }
    omitted = count === parts.length;
  }
  add("text", template.slice(start));
  if (parts[parts.length - 1]?.kind === "separator") parts.pop();
  return parts;
}

export function formatReference(template: string, number: string, label: string, context?: ReferenceContext): string | null {
  return formatReferenceParts(template, number, label, context)?.map(part => part.text).join("") ?? null;
}
