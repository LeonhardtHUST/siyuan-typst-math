export const equationLabelAttribute = 'custom-typst-equation-label';
export const equationRefAttribute = 'custom-typst-equation-ref';
const id = /^\d{14}-[a-z0-9]{7}$/;
const labelPattern = /^eq:[a-z][a-z0-9_-]{0,63}$/;
const maxOutline = 4096;

export type EquationOutlineEvent = Readonly<{blockId:string}> & (
  | Readonly<{kind:'heading';level:number}>
  | Readonly<{kind:'equation'|'reference';label:string}>
);
export type EquationTarget = Readonly<{blockId:string;label:string;number:string;state:'unique'|'conflict'}>;
export type EquationLink = Readonly<{blockId:string;label:string;resolution:'resolved'|'missing'|'conflict'|'external';target?:EquationTarget;targetDocumentId?:string}>;

/** Cross-document references must opt in with an exact document ID. No global label fallback. */
export function parseEquationReference(value:string): {label:string;documentId?:string} | null {
  if (labelPattern.test(value)) return {label:value};
  const split = value.indexOf('#');
  const documentId = value.slice(0,split), label = value.slice(split+1);
  return split>0 && id.test(documentId) && labelPattern.test(label) ? {label,documentId} : null;
}
export type EquationOutline =
  | Readonly<{ok:false;reason:'over-budget'|'ambiguous-block'|'invalid-heading'}>
  | Readonly<{ok:true; targets:readonly EquationTarget[]; references:readonly EquationLink[];
      backlinks:ReadonlyMap<string, readonly EquationLink[]>; invalid:readonly Extract<EquationOutlineEvent,{label:string}>[]}>;

/** Number authored equation labels in native heading order. All relations are derived; there is no ID allocation or writeback. */
export function buildEquationOutline(events: readonly EquationOutlineEvent[], documentId?:string): EquationOutline {
  if (events.length > maxOutline) return {ok:false,reason:'over-budget'};
  const ids = new Map<string,Set<string>>();
  const sections:Array<{level:number;number:number;equations:number}> = [{level:0,number:0,equations:0}];
  const nextByParent = new Map<string,number>();
  const drafts: Array<Omit<EquationTarget,'state'>> = [];
  const refs: Array<Readonly<{blockId:string;label:string;targetDocumentId?:string}>> = [];
  const invalid: Extract<EquationOutlineEvent,{label:string}>[] = [];
  for (const event of events) {
    const kinds = ids.get(event.blockId) ?? new Set<string>();
    if (!id.test(event.blockId) || kinds.has(event.kind) || (event.kind === 'equation' && kinds.has('heading')) ||
      (event.kind === 'heading' && kinds.has('equation'))) return {ok:false,reason:'ambiguous-block'};
    kinds.add(event.kind);
    ids.set(event.blockId,kinds);
    if (event.kind === 'heading') {
      if (!Number.isInteger(event.level) || event.level < 1 || event.level > 6) return {ok:false,reason:'invalid-heading'};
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
    const number = [...sections.slice(1).map(s=>s.number),++active.equations].join('.');
    drafts.push({blockId:event.blockId,label:event.label,number});
  }
  const byLabel = new Map<string,EquationTarget[]>();
  const counts = new Map<string,number>();
  for (const item of drafts) counts.set(item.label,(counts.get(item.label) ?? 0)+1);
  const targets = drafts.map<EquationTarget>(item=>{
    const row = {...item,state:(counts.get(item.label) ?? 0)>1 ? 'conflict' : 'unique'} as const;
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
  return {ok:true, targets,references,backlinks,invalid};
}

export const equationOutlineSelector = `[data-type="NodeHeading"], [${equationLabelAttribute}], [${equationRefAttribute}]`;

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
    if (type==='NodeMathBlock' && label!==null) events.push({kind:'equation',blockId,label});
    const ref = node.getAttribute(equationRefAttribute);
    if (ref!==null) events.push({kind:'reference',blockId,label:ref});
    if (events.length>maxOutline) return {ok:false,reason:'over-budget'};
  }
  return buildEquationOutline(events,documentId);
}
