import {builtinSymbolSource,type SymbolSource} from '../completion/symbol-search.ts';
import {resolvePresets,type PresetScope} from '../presets/presets.ts';
import {selectLayersForContext,type ResolutionContext,type ScopedPresetLayer} from '../presets/targets.ts';

type Concept = Readonly<{meaning:string;blockId?:string}>;
export type LibrarySymbol = Readonly<{name:string;definition:string;scope:PresetScope;shadowed:readonly PresetScope[];concept?:Concept}>;
export type SymbolLibrary = Readonly<{rows:readonly LibrarySymbol[];invalidMetadata:number;overflow:boolean;notebookKnown:boolean}>;
const name = /^[A-Za-z_][A-Za-z0-9_]*(?:-[A-Za-z0-9_]+)*$/;
const id = /^\d{14}-[a-z0-9]{7}$/;
const maxSymbols = 256;
const owns = (object:object,key:string) => Object.prototype.hasOwnProperty.call(object,key);

function readConcepts(preamble:string, admitted:Readonly<Record<string,string>>) {
  const metadata = new Map<string,Concept>();
  const duplicates = new Set<string>();
  let invalid=0;
  let records=0;
  for (const line of preamble.split(/\r\n|\r|\n/)) {
    const text=line.trimStart();
    if (!text.startsWith('// @typst-symbol ')) continue;
    if (++records>maxSymbols) return {metadata:new Map<string,Concept>(),invalid:invalid+1,overflow:true};
    const parsed=/^\/\/ @typst-symbol (\S+) (.{1,1024})$/.exec(text);
    if (!parsed || !owns(admitted,parsed[1]) || duplicates.has(parsed[1])) {invalid++;continue;}
    if (metadata.has(parsed[1])) {metadata.delete(parsed[1]);duplicates.add(parsed[1]);invalid++;continue;}
    try {
      const value:unknown=JSON.parse(parsed[2]);
      if (typeof value!=='object'||value===null||Array.isArray(value)) throw new Error('not object');
      const {meaning,blockId}=value as Record<string,unknown>;
      if (Object.keys(value).some(key=>key!=='meaning'&&key!=='blockId') || typeof meaning!=='string' ||
        meaning.trim().length===0 || meaning.length>240 || /[\u0000-\u001f\u007f]/.test(meaning) ||
        (blockId!==undefined&&(typeof blockId!=='string'||!id.test(blockId)))) throw new Error('invalid concept');
      metadata.set(parsed[1],{meaning:meaning.trim(),...(typeof blockId==='string'?{blockId}:{})});
    } catch { invalid++; }
  }
  return {metadata,invalid,overflow:false};
}

/** Derived from the exact preset selection used by the compiler. Metadata never introduces macros. */
export function readSymbolLibrary(layers:readonly ScopedPresetLayer[],context:ResolutionContext):SymbolLibrary {
  const choices=selectLayersForContext(layers,context);
  const byScope=new Map(choices.map(layer=>[layer.scope,layer])); // resolvePresets: last layer of each scope wins.
  const merged=resolvePresets(choices).macros;
  const rows=new Map<string,LibrarySymbol>();
  const notebookKnown=context.notebookId!==undefined;
  let invalidMetadata=0;
  for (const layer of byScope.values()) {
    const definitions=resolvePresets([layer]).macros;
    const {metadata,invalid,overflow}=readConcepts(layer.preamble??'',definitions);
    invalidMetadata+=invalid;
    if(overflow)return {rows:[],invalidMetadata,overflow:true,notebookKnown};
    for (const [key,definition] of Object.entries(definitions)) {
      if (!name.test(key) || key==='_' || key.length>80) continue;
      const prior=rows.get(key);
      const concept=metadata.get(key);
      rows.set(key,{name:key,definition,scope:layer.scope,shadowed:prior?[...prior.shadowed,prior.scope]:[],...(concept?{concept}:{})});
      if (rows.size>maxSymbols) return {rows:[],invalidMetadata,overflow:true,notebookKnown};
    }
  }
  return {rows:[...rows.values()].filter(row=>owns(merged,row.name)&&merged[row.name]===row.definition).sort((a,b)=>a.name<b.name?-1:a.name>b.name?1:0),invalidMetadata,overflow:false,notebookKnown};
}

export function searchLibrarySymbols(library:SymbolLibrary,search:string,limit=60):readonly LibrarySymbol[] {
  const query=search.trim().toLowerCase();
  return library.rows.filter(row=>!query||[row.name,row.definition,row.concept?.meaning??'',row.concept?.blockId??''].some(text=>text.toLowerCase().includes(query))).slice(0,limit);
}

export function libraryCompletionSource(library:SymbolLibrary):SymbolSource {
  return {entries:[...builtinSymbolSource.entries,...library.rows.map(row=>({id:`preset:${row.scope}:${row.name}`,typst:row.name,latex:'',
    dialects:['typst'] as const,aliases:[row.name],signature:row.concept?.meaning??row.scope}))]};
}
