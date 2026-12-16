import { throwIfAborted } from "../../libs/abort-compat.ts";
import { keyOf, type Request, type workspaceResolver } from "../equation-reference/interdoc.ts";
import { formatEquationNumber, parseEquationReference, parseInlineEquationAnchor } from "../equation-reference/outline.ts";
import { formatReference, isReferenceTemplate, referenceTemplateFor, type ReferenceTemplates } from "../equation-reference/template.ts";
import { FormulaExportFailure } from "./document-export-job.ts";

export type ExportReferences = {
  resolve: ReturnType<typeof workspaceResolver>;
  templates: () => ReferenceTemplates;
};

// The lookup key includes the saved anchor or paragraph attribute so two
// citations of the same block can select different rows and templates.
export type ReferenceInput = { key: string; request: Request; override: string };
export type ExportLink = { blockId: string; text: string; local: boolean; line?: number; footnotes?: {count:number; positions:number[]} };
export type ReferenceTable = Readonly<Record<string, ExportLink>>;

const idPattern = /^\d{14}-[a-z0-9]{7}$/;

export function inlineReference(id: string | null, anchor: string): ReferenceInput | null {
  if (!id || !idPattern.test(id)) return null;
  const ref = parseInlineEquationAnchor(anchor);
  return ref && {key: JSON.stringify(["inline", id, anchor]), request:{blockId:id, label:ref.label}, override:ref.template};
}

export function paragraphReference(docId: string, id: string, raw: string, template: string | null): ReferenceInput | null {
  if (!idPattern.test(id)) return null;
  const ref = parseEquationReference(raw);
  return ref && {key: JSON.stringify(["paragraph", id, raw, template]), request:{documentId:ref.documentId ?? docId, label:ref.label},
    override:isReferenceTemplate(template) ? template : ""};
}

// Keep the original occurrence order, including ordinary and dynamic aliases.
// Only resolved positions, never arbitrary note text, travel to the print window.
export type FootnoteAliases = ReadonlyMap<string, readonly (string | null)[]>;
export function footnoteAliases(source: string): FootnoteAliases {
  const aliases = new Map<string, (string | null)[]>();
  for (const match of source.matchAll(/\(\((\d{14}-[a-z0-9]{7})(?:\s+(?:"((?:\\.|[^"\\\n])*)"|'(?:\\.|[^'\\\n])*'))?\)\)/g)) {
    const values = aliases.get(match[1]) ?? [];
    values.push(match[2] ?? null);
    aliases.set(match[1], values);
  }
  return aliases;
}

export async function resolveExportReferences(docId: string, inputs: ReferenceInput[], options: ExportReferences, signal: AbortSignal,
  footnotes?: FootnoteAliases) {
  const table: Record<string, ExportLink> = Object.create(null);
  const requests = new Map(inputs.map(({request})=>[keyOf(request),request]));
  if (!requests.size) return table;
  if (requests.size > 4096) throw new FormulaExportFailure("budget");
  const templates = options.templates();
  const result = await options.resolve(docId, [...requests.values()], signal);
  throwIfAborted(signal);
  let units = 0;
  for (const {key, request, override} of inputs) {
    const match = result.get(keyOf(request));
    if (table[key] || match?.state !== "resolved" || !match.context || !match.documentId) continue;
    const {target, context} = match;
    if (!idPattern.test(target.blockId) || target.state !== "unique" ||
        (request.blockId && request.blockId !== target.blockId) ||
        (request.documentId && request.documentId !== match.documentId) ||
        (request.label && request.label !== target.label)) continue;
    const number = formatEquationNumber(target.number);
    const text = formatReference(override || referenceTemplateFor(templates, context), number, target.label, context);
    if (!text) continue;
    units += key.length + text.length;
    if (units > 2 * 1024 * 1024) throw new FormulaExportFailure("budget");
    table[key] = {blockId:target.blockId, text, local:docId === match.documentId, line:target.line};
  }
  footnotes?.forEach((values,id) => values.forEach((anchor,index) => {
    if (!anchor) return;
    const link = table[JSON.stringify(["inline",id,anchor])];
    if (link) (link.footnotes ??= {count:values.length, positions:[]}).positions.push(index);
  }));
  return table;
}

// Also emitted in the Electron PDF preview via Function.toString(). Never
// interpolate note content into a script or copy authored URLs into an export.
export function addExportReferenceLinks(root: DocumentFragment | Element, table: ReferenceTable): boolean {
  let changed = false;
  const selector = '[data-type~="block-ref"][data-subtype="s"],a[href^="siyuan://blocks/"],[data-href^="siyuan://blocks/"],[custom-typst-equation-ref]';
  for (const node of root.querySelectorAll(selector)) {
    if (node.closest('pre,code,[data-type~="code"],[data-type="NodeBlockQueryEmbed"],.protyle-wysiwyg__embed,.footnotes-defs-div,[data-typst-export-link]')) continue;
    const raw = node.getAttribute("custom-typst-equation-ref");
    let key: string;
    if (raw !== null) {
      const id = node.getAttribute("data-node-id") || node.id;
      key = JSON.stringify(["paragraph", id, raw, node.getAttribute("custom-typst-reference-template")]);
    } else {
      const id = node.getAttribute("data-id") ||
        (node.getAttribute("href") ?? node.getAttribute("data-href"))?.match(/^(?:siyuan:\/\/blocks\/|#)(\d{14}-[a-z0-9]{7})$/)?.[1];
      key = JSON.stringify(["inline", id, node.textContent]);
    }
    const ref = table[key];
    if (!ref || !/^\d{14}-[a-z0-9]{7}$/.test(ref.blockId)) continue;
    const link = node.ownerDocument.createElement("a");
    link.setAttribute("href", "siyuan://blocks/" + ref.blockId);
    link.setAttribute("data-typst-export-link", "");
    link.textContent = ref.text;
    if (raw !== null) {
      node.removeAttribute("custom-typst-equation-ref");
      node.append(" ", link);
    } else node.replaceWith(link);
    changed = true;
  }
  return changed;
}

// SiYuan turns remote links into “anchor<sup>n</sup>” plus a projected
// formula in the nth footnote. Reconstruct only exact saved static anchors,
// keeping the host's superscript and definition for readers without SiYuan.
// Also serialized in the isolated print window, so this has no dependencies.
export function expandExportFootnotes(root: DocumentFragment | Element, aliases?: FootnoteAliases, table?: ReferenceTable) {
  const definitions = root.querySelectorAll(".footnotes-defs-div > ol.footnotes-defs-ol > li");
  if (!definitions.length || root.querySelectorAll(".footnotes-defs-div").length !== 1) return;
  const exported = new Map<string, (string | null)[]>();
  if (!aliases && table) {
    for (const [key,link] of Object.entries(table)) {
      if (!link.footnotes) continue;
      const [,id,text] = JSON.parse(key);
      const values = exported.get(id) ?? Array(link.footnotes.count).fill(null);
      for (const position of link.footnotes.positions) values[position] = text;
      exported.set(id,values);
    }
  }
  const order = aliases ?? exported;
  const markers = root.querySelectorAll("sup.footnotes-ref");
  const groups = new Map<string, {marker:Element; target:Element; ordinal:string}[]>();
  for (const marker of markers) {
    const ordinal = /^#footnotes-def-(\d+)$/.exec(marker.firstElementChild?.getAttribute("href") ?? "")?.[1];
    if (!ordinal) continue;
    const target = definitions[Number(ordinal) - 1]?.firstElementChild;
    if (!target || target.getAttribute("data-subtype") !== "math") continue;
    const id = target.getAttribute("data-node-id") || target.id;
    if (!order.has(id)) continue;
    const group = groups.get(id) ?? [];
    group.push({marker,target,ordinal});
    groups.set(id,group);
  }
  let projected = 0;
  const labels = new Map<Element, string>();
  const shared = new Set<Element>();
  for (const [id,group] of groups) {
    const values = order.get(id)!;
    // Validate the entire sequence before changing any node. A text suffix
    // only verifies a known occurrence; it must never select the alias.
    if (values.length !== group.length || group.some(({marker},index) => {
      const prior = marker.previousSibling;
      const alias = values[index];
      return marker.closest("pre,code,.footnotes-defs-div") ||
        (alias && (prior?.nodeType !== 3 || prior.nodeValue?.slice(-alias.length) !== alias));
    })) continue;
    group.forEach(({marker,target,ordinal},index) => {
      const anchor = values[index];
      const link = anchor && table?.[JSON.stringify(["inline",id,anchor])];
      if (!anchor || (table && !link)) { shared.add(target); return; }
      const prior = marker.previousSibling!;
      const el = marker.ownerDocument.createElement("span");
      el.setAttribute("data-type", "block-ref");
      el.setAttribute("data-subtype", "s");
      el.setAttribute("data-id", id);
      el.textContent = anchor;
      prior.nodeValue = prior.nodeValue!.slice(0, -anchor.length);
      marker.before(el);
      if (!link || target.getAttribute("data-content") !== "" || target.parentElement?.childElementCount !== 1 ||
          target.parentElement.textContent?.trim()) return;
      const entry = target.parentElement!;
      if (!entry.id) entry.id = "footnotes-def-" + ordinal;
      ++projected;
      labels.set(target, link.text);
    });
  }
  // Empty projected copies are useless when every footnote has been replaced.
  // Preserve mixed footnotes and their numbering, including unrelated prose.
  if (projected === markers.length && labels.size === definitions.length) {
    for (const marker of markers) marker.remove();
    root.querySelector(".footnotes-defs-div")?.remove();
  } else {
    for (const [target,text] of labels) {
      if (shared.has(target)) continue;
      target.textContent = text;
      target.removeAttribute("data-content");
      target.removeAttribute("data-subtype");
    }
  }
}
