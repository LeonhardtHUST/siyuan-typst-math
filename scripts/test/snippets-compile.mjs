#!/usr/bin/env node
// Compile the user-facing snippet output against the locked local Typst WASM.
import assert from 'node:assert/strict';
import {readFile,realpath} from 'node:fs/promises';
import {join} from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {loadManifest,verifyAssets} from '../verify-assets.mjs';
import {prepareMathSource} from '../../src/renderer/math-source-template.ts';
import {expandSnippet} from '../../src/features/snippets/snippets.ts';

const root=fileURLToPath(new URL('../../',import.meta.url));
const manifest=await loadManifest(join(root,'scripts/assets-lock.json'));
const assets=await verifyAssets({root:join(root,'public'),manifest});
const inventory=new Map(manifest.assets.map(item=>[join(assets.root,...item.path.split('/')),item]));
const localFetch=async target=>{
  const url=new URL(typeof target==='string'?target:target instanceof URL?target.href:target.url);
  if(url.protocol!=='file:') throw Error('non-local asset refused');
  const file=await realpath(fileURLToPath(url)), entry=inventory.get(file);
  if(entry===undefined) throw Error('unlocked asset refused');
  return new Response(await readFile(file),{headers:{'content-type':entry.path.endsWith('.wasm')?'application/wasm':'application/octet-stream'}});
};
globalThis.fetch=localFetch;
const [{createTypstCompiler},{preloadFontAssets}]=await Promise.all([
  import('@myriaddreamin/typst.ts/dist/esm/compiler.mjs'),
  import('@myriaddreamin/typst.ts/dist/esm/options.init.mjs'),
]);
const compiler=createTypstCompiler();
await compiler.init({
  getModule:()=>pathToFileURL(join(assets.root,'wasm/typst_ts_web_compiler_bg.wasm')).href,
  beforeBuild:[preloadFontAssets({assets:['text','cjk'],assetUrlPrefix:pathToFileURL(join(assets.root,'fonts')+'/').href,fetcher:localFetch})],
});
const corpus=[['mat', {rows:3,cols:3}],['mat',{rows:1,cols:4}],['casesn',{count:3}],['aligned',{}],['vector',{}]];
const rows=[];
for(const [id,params] of corpus){
  const snippet=expandSnippet(id,'typst',params);
  const mainFilePath=`/probe/snippet-${rows.length}.typ`;
  const {source}=prepareMathSource({content:snippet.text,raw:false,display:'block'});
  compiler.addSource(mainFilePath,source);
  const result=await compiler.compile({mainFilePath,inputs:{},format:'vector',diagnostics:'full'});
  const errors=Array.from(result?.diagnostics??[]).filter(x=>(typeof x.severity==='string'?x.severity:x.severity?.severity)==='error').map(x=>x.message);
  rows.push({id,params,text:snippet.text,placeholders:snippet.placeholders.length,vectorBytes:result?.result?.length??0,errors});
}
console.log(JSON.stringify(rows,null,2));
assert.ok(rows.every(row=>row.vectorBytes>0&&row.errors.length===0),'every built-in Typst snippet must compile');
