import { equationLabelPattern as labelPattern, equationStyles, parseEquationRows, type EquationStyle } from "./row-labels.ts";
import { isReferenceTemplate } from "./template.ts";

export const equationLabelAttribute = 'custom-typst-equation-label';
export const equationRefAttribute = 'custom-typst-equation-ref';
export const equationStyleAttribute = 'custom-typst-equation-style';
export { equationStyles, type EquationStyle } from "./row-labels.ts";
// Persist the default on new labels. Older labels with no style were section-based.
export const defaultEquationStyle: EquationStyle = 'decimal';
export function equationStyle(value: string | null | undefined): EquationStyle {
  return equationStyles.find(style => style === value) ?? 'section';
}

/** Keep series keys internal. Links resolve by ID or label, never by display text. */
export function formatEquationNumber(number: string): string {
  if (/^[①-⑳㉑-㉟㊱-㊿〔]/.test(number)) return number;
  const value = /^C\d/.test(number) ? number.slice(1).replace(".", "-")
    : /^N\d/.test(number) ? number.slice(1) : number;
  return `(${value})`;
}

export function parseInlineEquationAnchor(value: unknown): {label?: string; template: string} | null {
  if (typeof value !== "string") return null;
  if (value === "式" || value === "Typst" || value === "公式" || value === "Eq.") return {template: ""};
  if (labelPattern.test(value)) return {label: value, template: ""};
  const split = value.indexOf(" | ");
  if (split > 0 && labelPattern.test(value.slice(0, split))) {
    const template = value.slice(split + 3);
    return isReferenceTemplate(template) ? {label: value.slice(0, split), template} : null;
  }
  return isReferenceTemplate(value) ? {template: value} : null;
}

export const isEquationAnchor = (text: unknown) => parseInlineEquationAnchor(text) !== null;

function alphabetic(n: number): string {
  let result = '';
  while (n > 0) {
    n--;
    result = String.fromCharCode(65 + n % 26) + result;
    n = Math.floor(n / 26);
  }
  return result;
}

// The saved outline runs in both the SiYuan kernel and the editor, including
// when no compiler is running. Emit the same Unicode numerals on either side.
function roman(n: number, upper: boolean): string {
  if (n <= 12) return String.fromCharCode((upper ? 0x2160 : 0x2170) + n - 1);
  let result = '';
  for (const [value, token] of [[1000,'Ⅿ'],[900,'ⅭⅯ'],[500,'Ⅾ'],[400,'ⅭⅮ'],[100,'Ⅽ'],[90,'ⅩⅭ'],
    [50,'Ⅼ'],[40,'ⅩⅬ'],[10,'Ⅹ'],[9,'Ⅸ'],[5,'Ⅴ'],[4,'Ⅳ'],[1,'Ⅰ']] as const) {
    while (n >= value) { result += token; n -= value; }
  }
  return upper ? result : result.toLowerCase();
}

function circled(n: number): string {
  if (n <= 20) return String.fromCharCode(0x2460 + n - 1);
  if (n <= 35) return String.fromCharCode(0x3251 + n - 21);
  if (n <= 50) return String.fromCharCode(0x32b1 + n - 36);
  return `〔${n}〕`;
}

/** Shared glyphs, independent counters for equations and structure tags. */
export function sequenceGlyph(style: EquationStyle, n: number): string {
  switch (style) {
    case "roman": return roman(n,false);
    case "roman-upper": return roman(n,true);
    case "circled": return circled(n);
    case "alphabetic": return alphabetic(n);
    default: return String(n);
  }
}

const id = /^\d{14}-[a-z0-9]{7}$/;
const maxOutline = 4096;

export type EquationOutlineEvent = Readonly<{blockId:string}> & (
  | Readonly<{kind:'heading';level:number}>
  | Readonly<{kind:'equation';label:string;style?:EquationStyle;line?:number}>
  | Readonly<{kind:'reference';label:string}>
);
export type EquationTarget = Readonly<{blockId:string;label:string;number:string;line?:number;state:'unique'|'conflict'}>;
export type EquationLink = Readonly<{blockId:string;label:string;resolution:'resolved'|'missing'|'conflict'|'external';target?:EquationTarget;targetDocumentId?:string}>;

/** A row-labelled formula is one atomic block with several ordered targets. */
export function equationBlockEvents(blockId: string, source: string, label: string | null | undefined,
  style: string | null | undefined): EquationOutlineEvent[] {
  // Keep one overflow event so all consumers reject oversized outlines.
  const rows = parseEquationRows(source, maxOutline + 1);
  if (rows.length) {
    const series = style ? equationStyle(style) : defaultEquationStyle;
    return rows.map(row => ({kind: "equation", blockId, ...row, style: row.style ?? series}));
  }
  return label == null ? [] : [{kind: "equation", blockId, label, style: equationStyle(style)}];
}

// The editor and preview may retain one layer of SiYuan entity encoding.
export function equationSource(element: Element): string {
  return equationMarkerSource(element.getAttribute("data-content") ?? "");
}

export function equationMarkerSource(source:string):string {
  if (!source.includes("eq:") || !source.includes("/*")) return "";
  return source.replace(/&quot;/g, '"').replace(/&lt;/g, "<").replace(/&gt;/g, ">");
}

/** Cross-document references must opt in with an exact document ID. No global label fallback. */
export function parseEquationReference(value:string): {label:string;documentId?:string} | null {
  if (labelPattern.test(value)) return {label:value};
  const split = value.indexOf('#');
  const documentId = value.slice(0,split), label = value.slice(split+1);
  return split>0 && id.test(documentId) && labelPattern.test(label) ? {label,documentId} : null;
}
export type EquationOutline =
  | Readonly<{ok:false;reason:'over-budget'|'ambiguous-block'|'invalid-heading'}>
  | Readonly<{ok:true; events:readonly EquationOutlineEvent[]; targets:readonly EquationTarget[]; references:readonly EquationLink[];
      backlinks:ReadonlyMap<string, readonly EquationLink[]>; invalid:readonly Extract<EquationOutlineEvent,{label:string}>[]}>;

/** Number authored equation labels in native heading order. All relations are derived; there is no ID allocation or writeback. */
export function buildEquationOutline(events: readonly EquationOutlineEvent[], documentId?:string): EquationOutline {
  if (events.length > maxOutline) return {ok:false,reason:'over-budget'};
  const ids = new Map<string,Set<string>>();
  const sections:Array<{level:number;number:number;equations:number}> = [{level:0,number:0,equations:0}];
  // Each series has a disjoint spelling, even before the first heading.
  let chapter = 0, inChapter = 0, decimal = 0, letters = 0, romans = 0, upperRomans = 0, circles = 0;
  const nextByParent = new Map<string,number>();
  const drafts: Array<Omit<EquationTarget,'state'>> = [];
  const refs: Array<Readonly<{blockId:string;label:string;targetDocumentId?:string}>> = [];
  const invalid: Extract<EquationOutlineEvent,{label:string}>[] = [];
  let previous: EquationOutlineEvent | undefined;
  for (const event of events) {
    const kinds = ids.get(event.blockId) ?? new Set<string>();
    const row = event.kind === 'equation' ? event.line : undefined;
    const continued = row !== undefined && previous?.kind === 'equation' && previous.blockId === event.blockId &&
      previous.line !== undefined && previous.line < row;
    previous = event;
    if (!id.test(event.blockId) || (row !== undefined && (!Number.isSafeInteger(row) || row < 0)) ||
      (kinds.has(event.kind) && !continued) || (event.kind === 'equation' && kinds.has('heading')) ||
      (event.kind === 'heading' && kinds.has('equation'))) return {ok:false,reason:'ambiguous-block'};
    kinds.add(event.kind);
    ids.set(event.blockId,kinds);
    if (event.kind === 'heading') {
      if (!Number.isInteger(event.level) || event.level < 1 || event.level > 6) return {ok:false,reason:'invalid-heading'};
      if (event.level === 1) { chapter++; inChapter = 0; }
      while (sections[sections.length-1].level >= event.level) sections.pop();
      const parent = sections.slice(1).map(s=>s.number).join('.');
      const number = (nextByParent.get(parent) ?? 0)+1;
      nextByParent.set(parent,number);
      sections.push({level:event.level,number,equations:0});
      continue;
    }
    if (event.kind === 'reference') {
      const ref = parseEquationReference(event.label);
      if (ref === null) { invalid.push(event); continue; }
      refs.push({blockId:event.blockId,label:ref.label,...(ref.documentId && ref.documentId!==documentId ? {targetDocumentId:ref.documentId} : {})});
      continue;
    }
    if (!labelPattern.test(event.label)) { invalid.push(event); continue; }
    const active = sections[sections.length-1];
    let number: string;
    switch (event.style ?? (event.line === undefined ? "section" : defaultEquationStyle)) {
      case 'decimal': number = `N${++decimal}`; break;
      case 'chapter': number = `C${chapter}.${++inChapter}`; break;
      case 'alphabetic': number = sequenceGlyph("alphabetic",++letters); break;
      case 'roman': number = sequenceGlyph("roman",++romans); break;
      case 'roman-upper': number = sequenceGlyph("roman-upper",++upperRomans); break;
      case 'circled': number = sequenceGlyph("circled",++circles); break;
      default: number = [...sections.slice(1).map(s=>s.number),++active.equations].join('.');
    }
    drafts.push({blockId:event.blockId,label:event.label,number,...(event.line === undefined ? {} : {line:event.line})});
  }
  const byLabel = new Map<string,EquationTarget[]>();
  const counts = new Map<string,number>();
  for (const item of drafts) counts.set(item.label,(counts.get(item.label) ?? 0)+1);
  const targets = drafts.map<EquationTarget>(item=>{
    // Reserve bare integers for continuous numbering in a mixed document.
    // Uppercase Roman Ⅰ and alphabetic I have the same glyph in math fonts.
    const number = decimal && /^\d+$/.test(item.number) ? "0." + item.number
      : upperRomans && /^[A-Z]+$/.test(item.number) ? `〔${item.number}〕` : item.number;
    const row = {...item,number,state:(counts.get(item.label) ?? 0)>1 ? 'conflict' : 'unique'} as const;
    const list = byLabel.get(row.label);
    if (list) list.push(row); else byLabel.set(row.label,[row]);
    return row;
  });
  const backlinks = new Map<string,EquationLink[]>();
  const references = refs.map<EquationLink>(ref=>{
    if (ref.targetDocumentId) return {...ref,resolution:'external'};
    const rows = byLabel.get(ref.label);
    if (!rows) return {...ref,resolution:'missing'};
    if (rows.length!==1) return {...ref,resolution:'conflict'};
    const target = rows[0];
    const row = {...ref,resolution:'resolved',target} as const;
    const links = backlinks.get(target.blockId);
    if (links) links.push(row); else backlinks.set(target.blockId,[row]);
    return row;
  });
  return {ok:true, events,targets,references,backlinks,invalid};
}

export const equationRowSelector = '[data-type="NodeMathBlock"][data-content*="eq:"][data-content*="/*"]';
export const equationOutlineSelector = `[data-type="NodeHeading"], ${equationRowSelector}, [${equationLabelAttribute}], [${equationRefAttribute}]`;

export function readLoadedEquationOutline(root:HTMLElement, admit:(node:HTMLElement)=>boolean, documentId?:string): EquationOutline {
  const events: EquationOutlineEvent[] = [];
  const owned = new Map<string,HTMLElement>();
  for (const node of root.querySelectorAll<HTMLElement>(equationOutlineSelector)) {
    if (node.closest('.protyle-wysiwyg')!==root || !admit(node)) continue;
    const blockId = node.getAttribute('data-node-id') ?? '';
    const type = node.getAttribute('data-type');
    if (!id.test(blockId) || (owned.has(blockId) && owned.get(blockId)!==node)) return {ok:false,reason:'ambiguous-block'};
    owned.set(blockId,node);
    if (type==='NodeHeading') {
      const level = /^h([1-6])$/i.exec(node.getAttribute('data-subtype') ?? '');
      events.push({kind:'heading',blockId,level:level===null ? 0 : Number(level[1])});
    }
    const label = node.getAttribute(equationLabelAttribute);
    // Only native block math can declare a label. The attribute on a non-formula is not a target.
    if (type==='NodeMathBlock') {
      const rows = equationBlockEvents(blockId, equationSource(node), label, node.getAttribute(equationStyleAttribute));
      if (rows.length + events.length > maxOutline) return {ok:false,reason:'over-budget'};
      events.push(...rows);
    }
    const ref = node.getAttribute(equationRefAttribute);
    if (ref!==null) events.push({kind:'reference',blockId,label:ref});
    if (events.length>maxOutline) return {ok:false,reason:'over-budget'};
  }
  return buildEquationOutline(events,documentId);
}
