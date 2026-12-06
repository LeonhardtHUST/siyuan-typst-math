export const maxTypstSourceBytes = 256 * 1024;
const encoder = new TextEncoder();
const decoder = new TextDecoder('utf-8',{fatal:true});
const unsafeName = /[<>:"/\\|?*\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/;
const deviceName = /^(?:con|prn|aux|nul|com[1-9¹²³]|lpt[1-9¹²³])(?:[ .]|$)/i;
export type SourceFailure = 'name'|'size'|'encoding'|'read';
type Failure = Readonly<{ok:false;reason:SourceFailure}>;
export type TypstSelection = Readonly<{name:string;size:number;arrayBuffer:()=>Promise<ArrayBuffer>}>;

export function typstFileName(name:string):boolean {
  if(name.length>100||!name.toLowerCase().endsWith('.typ')||name.trim()!==name||unsafeName.test(name))return false;
  const stem=name.slice(0,-4);
  return stem.length>0&&!stem.startsWith('.')&&!/[ .]$/.test(stem)&&!deviceName.test(stem);
}

function normalize(text:string):string {return text.replace(/\r\n?/g,'\n');}
function validSource(text:string):boolean {
  // Reject unpaired surrogates rather than letting UTF-8 encoding silently change the draft.
  return !/\u0000|[\ud800-\udfff]/u.test(text);
}
export function serializeTypstDraft(text:string):Failure|Readonly<{ok:true;bytes:Uint8Array<ArrayBuffer>}> {
  if(text.length>maxTypstSourceBytes)return {ok:false,reason:'size'};
  if(!validSource(text))return {ok:false,reason:'encoding'};
  const bytes=encoder.encode(normalize(text));
  return bytes.length<=maxTypstSourceBytes?{ok:true,bytes}:{ok:false,reason:'size'};
}

export type TypstOriginal = Readonly<{name:string;text:string;compare:(selection:TypstSelection)=>Promise<Comparison>}>;
type Comparison = 'same'|'different'|'other-name'|SourceFailure;
async function readSelection(file:TypstSelection):Promise<Failure|Readonly<{ok:true;name:string;bytes:Uint8Array<ArrayBuffer>}>> {
  const {name,size}=file;
  if(!typstFileName(name))return {ok:false,reason:'name'};
  if(!Number.isSafeInteger(size)||size<0||size>maxTypstSourceBytes)return {ok:false,reason:'size'};
  let raw:ArrayBuffer;
  try {raw=await file.arrayBuffer();} catch {return {ok:false,reason:'read'};}
  if(raw.byteLength>maxTypstSourceBytes)return {ok:false,reason:'size'};
  if(raw.byteLength!==size)return {ok:false,reason:'read'};
  return {ok:true,name,bytes:new Uint8Array(raw).slice()};
}

export async function openTypstOriginal(file:TypstSelection):Promise<Failure|Readonly<{ok:true;original:TypstOriginal}>> {
  const read=await readSelection(file);
  if(read.ok===false)return read;
  let text:string;
  try {text=normalize(decoder.decode(read.bytes));} catch {return {ok:false,reason:'encoding'};}
  if(!validSource(text))return {ok:false,reason:'encoding'};
  const original:TypstOriginal=Object.freeze({name:read.name,text,async compare(selection){
    if(selection.name!==read.name)return 'other-name';
    const fresh=await readSelection(selection);
    if(fresh.ok===false)return fresh.reason;
    return fresh.bytes.length===read.bytes.length&&read.bytes.every((byte,i)=>byte===fresh.bytes[i])?'same':'different';
  }});
  return {ok:true,original};
}

// Fixed short suffix; even if the source name already contains it, the new name is distinct.
export function workingCopyName(original:string|null):string {
  const stem=original&&typstFileName(original)?Array.from(original.slice(0,-4)).slice(0,40).join('').replace(/[ .]+$/,''):'untitled';
  const candidate=`${stem || 'untitled'}-working-copy.typ`;
  return candidate.toLowerCase()===original?.toLowerCase() ? `copy-${candidate}` : candidate;
}
