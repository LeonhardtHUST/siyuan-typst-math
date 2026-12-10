import { throwIfAborted } from "../../libs/abort-compat.ts";
import type { EquationLink, EquationOutline, EquationTarget } from './outline.ts';

type Available = Extract<EquationOutline,{ok:true}>;
type Unresolved = Readonly<{ state:'missing'|'conflict'|'unavailable' }>;
export type RelatedEquation = Unresolved | Readonly<{state:'resolved';target:EquationTarget}>;
export type RelatedBacklink = Readonly<{documentId:string;source:EquationLink}>;
export type RelatedEquations =
  | Readonly<{ok:false;reason:'document-budget'}>
  | Readonly<{ok:true;outgoing:ReadonlyMap<string,RelatedEquation>; incoming:ReadonlyMap<string,readonly RelatedBacklink[]>;
      documents:number; unavailable:number}>;

const maxRelatedDocuments = 8;

/** Read only the directly named documents; do not follow their outgoing references. */
export async function resolveRelatedEquations(originId:string, origin:Available, read:(id:string,signal:AbortSignal)=>Promise<EquationOutline | null>,
  signal:AbortSignal):Promise<RelatedEquations> {
  const documents = [...new Set(origin.references.flatMap(r=>r.targetDocumentId ? [r.targetDocumentId] : []))];
  if (documents.length>maxRelatedDocuments) return {ok:false,reason:'document-budget'};
  if (documents.length>0) throwIfAborted(signal);
  // Reject fabricated identities in the admitted scope before invoking the reader.
  for (const documentId of documents) {
    if (!/^\d{14}-[a-z0-9]{7}$/.test(documentId) || documentId === originId) throw new Error('Unexpected related document identity');
  }
  const outgoing = new Map<string,RelatedEquation>();
  const incoming = new Map<string,RelatedBacklink[]>();
  const originTargets = new Map(origin.targets.filter(r=>r.state==='unique').map(r=>[r.label,r]));
  const byDocument = new Map<string,EquationLink[]>();
  for (const ref of origin.references) if (ref.targetDocumentId) {
    const own = byDocument.get(ref.targetDocumentId);
    if (own) own.push(ref); else byDocument.set(ref.targetDocumentId,[ref]);
  }
  let unavailable = 0;
  for (const documentId of documents) {
    throwIfAborted(signal);
    let related: EquationOutline | null;
    try { related = await read(documentId,signal); }
    catch { throwIfAborted(signal); related = null; }
    throwIfAborted(signal);
    const verified = related?.ok === true ? related : null;
    if (verified === null) unavailable++;
    const targets = new Map<string,EquationTarget>(verified?.targets.map(item=>[item.label,item]) ?? []);
    for (const source of byDocument.get(documentId) ?? []) {
      const target = targets.get(source.label);
      outgoing.set(source.blockId,verified === null ? {state:'unavailable'} : target===undefined ? {state:'missing'} :
        target.state==='unique' ? {state:'resolved',target} : {state:'conflict'});
    }
    if (related?.ok !== true) continue;
    for (const ref of related.references) {
      if (ref.targetDocumentId !== originId) continue;
      const target = originTargets.get(ref.label);
      if (!target) continue;
      const backlinks = incoming.get(target.blockId);
      const row = {documentId,source:ref};
      if (backlinks) backlinks.push(row); else incoming.set(target.blockId,[row]);
    }
  }
  return {ok:true,documents:documents.length,unavailable,outgoing,incoming};
}
