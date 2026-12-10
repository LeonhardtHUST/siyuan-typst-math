import { throwIfAborted } from "../../libs/abort-compat.ts";
import { workerMainSourceFilename } from '../resources/paths.ts';
import { sha256Hex } from '../../typst/runtime-assets.ts';
import { maxTypstSourceBytes, openTypstOriginal, type TypstOriginal, type TypstSelection } from './working-copy.ts';

export const documentDependencyLimits = Object.freeze({count:12,each:2*1024*1024,total:8*1024*1024});
export const documentDependencyAccept = '.typ,.csv,.json,.txt,.png,.jpg,.jpeg';
export type DocumentDependency = Readonly<{path:string;bytes:Uint8Array<ArrayBuffer>;sha256:string;role:'source'|'asset'}>;
export type DocumentDependencies = readonly DocumentDependency[];
type ErrorReason='name'|'duplicate'|'size'|'encoding'|'read';
type Entry=Readonly<{file:TypstSelection;name:string;size:number}>;
type DirectorySelection=TypstSelection & Readonly<{webkitRelativePath:string}>;
const segment=/^[A-Za-z0-9][A-Za-z0-9_.-]{0,79}$/;
const reservedDevice=/^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i;
const safeSegment=(name:string)=>segment.test(name)&&!name.endsWith('.')&&!reservedDevice.test(name);
const supportedExtension=/\.(typ|csv|json|txt|png|jpe?g)$/i;
const safeProjectPath=(name:string)=>{
  if(name.length>176)return false;
  const bits=name.split('/');
  return bits.length<=5&&bits.every(safeSegment);
};
type LoadResult = Readonly<{ok:true;dependencies:DocumentDependencies}> | Readonly<{ok:false;reason:ErrorReason}>;
const decoder = new TextDecoder('utf-8',{fatal:true});

export function documentDependencyRole(name:string):DocumentDependency['role']|null {
  // Canonical project-relative path with no platform-specific separators or escapes.
  if(!safeProjectPath(name)||!supportedExtension.test(name)||name.split('/').some(bit=>bit.toLowerCase()===workerMainSourceFilename))return null;
  return /\.typ$/i.test(name)?'source':'asset';
}

function checkTree(paths:readonly string[]):boolean {
  const seen=new Map<string,{actual:string;leaf:boolean}>();
  for(const path of paths){
    let prefix='';
    const parts=path.split('/');
    for(const [i,part] of parts.entries()){
      prefix=prefix?`${prefix}/${part}`:part;
      const lower=prefix.toLowerCase(),leaf=i===parts.length-1,prior=seen.get(lower);
      if(prior&&(prior.actual!==prefix||prior.leaf||leaf))return false;
      if(!prior)seen.set(lower,{actual:prefix,leaf});
    }
  }
  return true;
}
function validateList(records:readonly {name:string;size:number}[]):ErrorReason|null {
  if(records.length>documentDependencyLimits.count)return 'size';
  if(!checkTree(records.map(({name})=>name)))return 'duplicate';
  let total=0;
  for(const {name,size} of records){
    if(!documentDependencyRole(name))return 'name';
    if(!Number.isSafeInteger(size)||size<0||size>documentDependencyLimits.each)return 'size';
    total+=size;if(total>documentDependencyLimits.total)return 'size';
  }
  return null;
}

export function validateDocumentDependencies(deps:DocumentDependencies):boolean {
  return validateList(deps.map(({path,bytes})=>({name:path,size:bytes.byteLength})))===null &&
    deps.every(dep=>dep.role===documentDependencyRole(dep.path)&&/^[a-f0-9]{64}$/.test(dep.sha256));
}

/** Capture only File bytes explicitly picked for this dialog. Commit the entire selection or nothing. */
export async function readDocumentDependencies(files:readonly TypstSelection[],signal:AbortSignal):Promise<LoadResult> {
  if(files.length>documentDependencyLimits.count)return {ok:false,reason:'size'};
  const entries=files.map(file=>({file,name:file.name,size:file.size}));
  if(entries.some(({name})=>name.includes('/')))return {ok:false,reason:'name'};
  return await captureEntries(entries,signal);
}

async function captureEntries(entries:readonly Entry[],signal:AbortSignal):Promise<LoadResult> {
  const blocked=validateList(entries);if(blocked)return {ok:false,reason:blocked};
  const dependencies:DocumentDependency[]=[];
  for(const {file,name,size} of entries){
    throwIfAborted(signal);
    let bytes:Uint8Array<ArrayBuffer>;
    try{bytes=new Uint8Array(await file.arrayBuffer()).slice();}catch{return {ok:false,reason:'read'};}
    throwIfAborted(signal);
    if(bytes.byteLength!==size)return {ok:false,reason:'read'};
    if(/\.(?:typ|csv|json|txt)$/i.test(name)){
      try{if(decoder.decode(bytes).includes('\0'))return {ok:false,reason:'encoding'};}catch{return {ok:false,reason:'encoding'};}
    }
    const sha256=await sha256Hex(bytes.buffer);
    throwIfAborted(signal);
    dependencies.push(Object.freeze({path:name,bytes,sha256,role:documentDependencyRole(name)!}));
  }
  return {ok:true,dependencies:Object.freeze(dependencies)};
}

export const maxDocumentProjectEntries=128;
export type DocumentProject = Readonly<{root:string;original:TypstOriginal;dependencies:DocumentDependencies;skipped:number}>;
type ProjectResult = Readonly<{ok:true;project:DocumentProject}> | Readonly<{ok:false;reason:ErrorReason|'entrypoint'}>;

/** WebKit directory File metadata is an explicit finite selection, never an OS or kernel path. */
export async function readDocumentProject(files:readonly DirectorySelection[],signal:AbortSignal):Promise<ProjectResult> {
  if(!files.length)return {ok:false,reason:'entrypoint'};
  if(files.length>maxDocumentProjectEntries)return {ok:false,reason:'size'};
  let root:string|undefined,main:DirectorySelection|undefined,skipped=0;
  const paths:string[]=[],extras:Entry[]=[];
  for(const file of files){
    const parts=file.webkitRelativePath.split('/');
    const top=parts.shift()??'',path=parts.join('/');
    root??=top;
    if(!safeSegment(top)||root!==top||!safeProjectPath(path)||parts.at(-1)!==file.name)return {ok:false,reason:'name'};
    paths.push(path);
    if(path==='main.typ'){main=file;continue;}
    if(!supportedExtension.test(path)){skipped++;continue;}
    extras.push({file,name:path,size:file.size});
  }
  if(!checkTree(paths))return {ok:false,reason:'duplicate'};
  if(!root||!main)return {ok:false,reason:'entrypoint'};
  const blocked=validateList(extras);if(blocked)return {ok:false,reason:blocked};
  if(main.size>maxTypstSourceBytes)return {ok:false,reason:'size'};
  throwIfAborted(signal);
  const opened=await openTypstOriginal(main);
  throwIfAborted(signal);
  if(opened.ok===false)return opened;
  const mounted=await captureEntries(extras,signal);
  throwIfAborted(signal);
  if(mounted.ok===false)return mounted;
  return {ok:true,project:Object.freeze({root,original:opened.original,dependencies:mounted.dependencies,skipped})};
}
