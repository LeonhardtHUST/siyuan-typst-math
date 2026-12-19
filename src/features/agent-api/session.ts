import { createSyntaxChecker, unchecked, type SyntaxReport } from '../copilot/syntax.ts';
import type { FormulaIndex, FormulaLocator } from '../formula-index/index.ts';
import type { EquationOutline } from '../equation-reference/outline.ts';
import type { ConversionDirection, PlanItem } from '../conversion/plan.ts';
import { previewFormulaConversion } from '../conversion/preview.ts';
import type { FormulaDiagnostic, ObservedFormulaDiagnostic } from './diagnostics.ts';

export const formulaAgentApiVersion = 1 as const;
const id = /^\d{14}-[a-z0-9]{7}$/;
const revision = /^[a-f0-9]{64}$/;
const maxPage = 40;
const maxPageBytes = 128 * 1024;
const maxCursors = 128;
const encoder = new TextEncoder();
type AgentError = 'invalid-request'|'scope-denied'|'revoked'|'cursor-expired'|'not-found'|'ambiguous'|'revision-mismatch'|'response-budget';
type Address = Readonly<{blockId:string;slot:number;revision:string}>;
type Request = Readonly<{version:1;documentId:string}> & (
  | Readonly<{op:'capabilities'}>
  | Readonly<{op:'search';query:string;limit?:number;cursor?:string}>
  | (Address & Readonly<{op:'inspect'}>)
  | (Address & Readonly<{op:'suggest-conversion';direction:ConversionDirection}>)
);
type Reference = Readonly<{documentId:string;blockId:string;kind:'equation-reference'}>;
export type AgentFormula = Readonly<{
  documentId:string;blockId:string;source:string;display:'block'|'inline';
  inlineLocator:Readonly<{slot:number;ambiguous:boolean}>|null;
  revision:string;ambiguous:boolean;
  engine:'typst-explicit'|'unverified';
  diagnostics:FormulaDiagnostic;
  syntax:SyntaxReport;
  referencedBlocks:readonly Reference[];
}>;

type Proposal = Readonly<Pick<AgentFormula,'documentId'|'blockId'|'display'|'inlineLocator'|'revision'>> &
  Readonly<Omit<PlanItem,'id'> & {direction:ConversionDirection;writeAuthority:'none';semanticEquivalence:'unverified'}>;
type Reply = Readonly<{version:1;ok:false;error:AgentError}> |
  Readonly<{version:1;ok:true;op:'capabilities';documentId:string;operations:readonly ['capabilities','search','inspect','suggest-conversion'];readOnly:true;source:'saved-snapshot';maxPage:number}> |
  Readonly<{version:1;ok:true;op:'search';documentId:string;rows:readonly AgentFormula[];nextCursor:string|null}> |
  Readonly<{version:1;ok:true;op:'inspect';row:AgentFormula}> |
  Readonly<{version:1;ok:true;op:'suggest-conversion';proposal:Proposal}>;
const fail = (error:AgentError):Reply => ({version:1,ok:false,error});

function parse(value:unknown):Request|null {
  if (value===null||typeof value!=='object'||Array.isArray(value)) return null;
  const fields = Object.getOwnPropertyDescriptors(value);
  if (Object.getOwnPropertySymbols(value).length!==0 || Object.values(fields).some(f=>!Object.prototype.hasOwnProperty.call(f,'value'))) return null;
  const {version,documentId,op,query,limit,cursor,blockId,slot,revision:rev,direction} = Object.fromEntries(Object.entries(fields).map(([key,field])=>[key,field.value]));
  const names = Object.keys(fields);
  if (version!==1||typeof documentId!=='string'||!id.test(documentId)) return null;
  const base=['version','documentId','op'];
  const only=(...keys:string[])=>names.every(key=>base.includes(key)||keys.includes(key));
  if (op==='capabilities' && only()) return {version,documentId,op};
  if (op==='search' && only('query','limit','cursor') && typeof query==='string' && query.length<=256 &&
      (limit===undefined || (Number.isSafeInteger(limit)&&limit>=1&&limit<=maxPage)) &&
      (cursor===undefined || (typeof cursor==='string'&&cursor.length===36&&/^[0-9a-f-]{36}$/.test(cursor)))) {
    return {version,documentId,op,query,...(limit===undefined?{}:{limit}),...(cursor===undefined?{}:{cursor})};
  }
  if (typeof blockId==='string' && id.test(blockId) && Number.isSafeInteger(slot) && slot>=0 && typeof rev==='string' && revision.test(rev)) {
    const address={version,documentId,blockId,slot,revision:rev} as const;
    if (op==='inspect' && only('blockId','slot','revision')) return {...address,op};
    if (op==='suggest-conversion' && only('blockId','slot','revision','direction') &&
        (direction==='latex-to-typst'||direction==='typst-to-latex')) return {...address,op,direction};
  }
  return null;
}

/** The caller owns consent and scope. No network, DOM references, credentials, or mutation hooks. */
export async function createFormulaReadSession(index:Extract<FormulaIndex<null>,{ok:true}>,outline:EquationOutline,current:()=>boolean,
    diagnostics?:ReadonlyMap<FormulaLocator,ObservedFormulaDiagnostic>) {
  const {documentId}=index;
  const inScope = new Map<string,Reference>();
  const admitted = new Set(index.rows.filter(row=>!row.ambiguous && row.locator.kind==='block').map(row=>row.locator.blockId));
  if (outline.ok) for(const ref of outline.references) if(ref.resolution==='resolved' && ref.target && admitted.has(ref.target.blockId)) {
    inScope.set(ref.blockId,Object.freeze({documentId,blockId:ref.target.blockId,kind:'equation-reference'}));
  }
  const revisions = new Map<string,Promise<string>>();
  const checkSyntax = createSyntaxChecker();
  const sourceRows = await Promise.all(index.rows.map(async ({locator,ambiguous})=>{
    const key = locator.blockId;
    let encoded = revisions.get(key);
    if(!encoded){
      encoded=crypto.subtle.digest('SHA-256',encoder.encode(JSON.stringify([1,documentId,key,locator.revision])))
        .then(hash=>Array.from(new Uint8Array(hash),x=>x.toString(16).padStart(2,'0')).join(''));
      revisions.set(key,encoded);
    }
    const ref=inScope.get(key);
    // This immutable snapshot has no document language settings. Only
    // explicit wrappers identify an engine without guessing.
    const explicit = /^\s*\\t(?:raw)?\{/.test(locator.source);
    const syntax = explicit && locator.source.startsWith('\\')
      ? await checkSyntax(locator.source, 'typst') : unchecked('unverified-engine');
    syntax.issues.forEach(issue => Object.freeze(issue));
    Object.freeze(syntax.issues);
    Object.freeze(syntax);
    return Object.freeze({documentId,blockId:key,source:locator.source,display:locator.kind,
      inlineLocator:locator.kind==='inline' ? Object.freeze({slot:locator.slot,ambiguous}) : null,
      revision:await encoded,ambiguous,syntax,engine:explicit?'typst-explicit':'unverified',
      diagnostics:(!ambiguous ? diagnostics?.get(locator) : undefined) ?? Object.freeze({status:'not-captured'}),
      referencedBlocks:Object.freeze(ref?[ref]:[])} satisfies AgentFormula);
  }));
  const byBlock=new Map<string,AgentFormula[]>();
  for(const row of sourceRows){const rows=byBlock.get(row.blockId);if(rows)rows.push(row);else byBlock.set(row.blockId,[row]);}
  let revoked=false;
  const cursors=new Map<string,{query:string;offset:number}>();
  const close=()=>{revoked=true;cursors.clear();};
  const stillCurrent=()=>{
    if(!revoked && current() && !revoked)return true; // The owner callback may close the session itself.
    close();
    return false;
  };
  return Object.freeze({close,request(value:unknown):Reply {
    if(!stillCurrent())return fail('revoked');
    let q:Request|null;
    try {q=parse(value);} catch {q=null;}
    // A close during reflection wins even if parsing failed. Only complete requests recheck the owner.
    if(revoked)return fail('revoked');
    if(!q)return fail('invalid-request');
    if(!stillCurrent())return fail('revoked');
    if(q.documentId!==documentId)return fail('scope-denied');
    if(q.op==='capabilities')return {version:1,ok:true,op:q.op,documentId,operations:['capabilities','search','inspect','suggest-conversion'],readOnly:true,source:'saved-snapshot',maxPage};
    if(q.op==='inspect'||q.op==='suggest-conversion'){
      const row=byBlock.get(q.blockId)?.[q.slot];
      if(!row)return fail('not-found');
      if(row.ambiguous)return fail('ambiguous');
      if(row.revision!==q.revision)return fail('revision-mismatch');
      if(q.op==='inspect'){
        if(encoder.encode(JSON.stringify(row)).length>maxPageBytes)return fail('response-budget');
        return {version:1,ok:true,op:q.op,row};
      }
      const {status,source,target,changes,notes,reason,subsetIds}=previewFormulaConversion(row.blockId,row.source,q.direction);
      const proposal:Proposal={documentId,blockId:row.blockId,display:row.display,inlineLocator:row.inlineLocator,revision:row.revision,
        direction:q.direction,status,source,target,changes,notes,reason,subsetIds,writeAuthority:'none',semanticEquivalence:'unverified'};
      if(encoder.encode(JSON.stringify(proposal)).length>maxPageBytes)return fail('response-budget');
      return {version:1,ok:true,op:q.op,proposal};
    }
    const text=q.query.trim().toLowerCase(),limit=q.limit??20;
    const seen=q.cursor===undefined?null:cursors.get(q.cursor);
    if(q.cursor!==undefined && (!seen || seen.query!==text))return fail('cursor-expired');
    const start=seen?.offset??0;
    const matched=sourceRows.filter(row=>!text||row.source.toLowerCase().includes(text)||row.blockId.includes(text));
    const rows:AgentFormula[]=[];
    let units=0;
    for(const row of matched.slice(start,start+limit)){
      const bytes=encoder.encode(JSON.stringify(row)).length;
      if(bytes+units>maxPageBytes){if(rows.length===0)return fail('response-budget');break;}
      rows.push(row);units+=bytes;
    }
    let nextCursor:string|null=null;
    if(start+rows.length<matched.length){
      nextCursor=crypto.randomUUID();
      if(cursors.size>=maxCursors){const oldest=cursors.keys().next();if(!oldest.done)cursors.delete(oldest.value);}
      cursors.set(nextCursor,{query:text,offset:start+rows.length});
    }
    return {version:1,ok:true,op:q.op,documentId,rows:Object.freeze(rows),nextCursor};
  }});
}
