// Measure what the production Worker runtime can do with the built, pinned assets.
// No engine/asset verifier doubles and no version ordering. Run inside the P0 network namespace.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { networkInterfaces } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { setImmediate as nextTurn } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { brotliDecompressSync, gunzipSync } from 'node:zlib';
import { describeComponentMatrix, selectEngine } from '../../src/features/engine/matrix.ts';
import { prepareMathSource } from '../../src/renderer/math-source-template.ts';
import { createTypstWorkerRuntime } from '../../src/typst/worker-runtime.ts';
import { getRuntimeEngineIdentity, runtimeAssets, runtimeAssetVirtualPath, runtimePluginName } from '../../src/typst/runtime-assets.ts';
import { protocolLimits, validateWorkerMessage } from '../../src/typst/worker-protocol.ts';
import { validateAssetStorage } from '../../src/typst/asset-storage.ts';
import { readAssetStorage } from '../verify-assets.mjs';

const root = realpathSync(fileURLToPath(new URL('../../', import.meta.url)));
assert.equal(process.argv.length, 3, 'usage: node scripts/test/engine-capability-gate.mjs tmp/e108-ci-*/dist');
const dist = realpathSync(resolve(process.argv[2]));
const parent = dirname(dist);
assert.equal(dirname(parent), join(root, 'tmp'));
assert.match(parent.slice(dirname(parent).length + 1), /^e108-ci-[a-z0-9-]+$/);
assert.equal(dist, join(parent, 'dist'));
const interfaces = Object.values(networkInterfaces()).flat();
assert.ok(interfaces.some(x => x.address === '127.0.0.1') && interfaces.every(x => x.internal));
const out = join(parent, 'engine-capability');
mkdirSync(out, { mode: 0o700 });
const digest = bytes => createHash('sha256').update(bytes).digest('hex');
const buffer = bytes => Uint8Array.from(bytes).buffer;
const origin = 'http://127.0.0.1:34189';
const assetBaseUrl = `${origin}/plugins/${runtimePluginName}/`;
const budgets = {
  maxSourceBytes:protocolLimits.maxSourceBytes, maxOutputBytes:protocolLimits.maxPdfOutputBytes,
  maxResources:protocolLimits.maxResources, maxResourceBytes:protocolLimits.maxResourceBytes,
  maxTotalResourceBytes:protocolLimits.maxTotalResourceBytes,
};
const trust = { trustedOrigin:origin, trustedPluginName:runtimePluginName, assetBaseUrl, budgets };
const engine = await getRuntimeEngineIdentity();
// Packed production builds replace the raw fonts/wasm tree with gzip transports
// plus asset-storage.json. Reconstruct the pinned bytes from the transport when
// the manifest is present, and fail closed on any declared/actual mismatch; a
// raw dist keeps the original direct read.
const storageFile = await readAssetStorage(dist);
const storage = storageFile === null ? null : validateAssetStorage(storageFile.parsed, runtimeAssets);
const packedByPath = new Map((storage?.assets ?? []).map(entry => [entry.path, entry]));
const assets = runtimeAssets.map(pin => {
  const packed = packedByPath.get(pin.path);
  let bytes;
  if (packed === undefined) {
    bytes = readFileSync(join(dist, pin.path));
  } else {
    const transport = readFileSync(join(dist, ...packed.transport.path.split('/')));
    assert.equal(transport.byteLength, packed.transport.size, `${pin.path} transport size`);
    assert.equal(digest(transport), packed.transport.sha256, `${pin.path} transport sha256`);
    bytes = packed.transport.codec === 'br' ? brotliDecompressSync(transport, { maxOutputLength: pin.size }) : gunzipSync(transport, { maxOutputLength: pin.size });
    assert.equal(bytes.byteLength, packed.rawSize, `${pin.path} decoded size`);
    assert.equal(digest(bytes), packed.rawSha256, `${pin.path} decoded sha256`);
  }
  assert.equal(bytes.byteLength, pin.size, pin.path);
  assert.equal(digest(bytes), pin.sha256, pin.path);
  return {virtualPath:runtimeAssetVirtualPath(pin), role:pin.path.startsWith('fonts/')?'font':'asset', sizeBytes:pin.size,
    sha256:pin.sha256,payload:{type:'bytes',bytes:buffer(bytes)}};
});
const shaEmpty = digest('');
const report = {pass:false, engine, assets:assets.length, networkAttempts:[], cases:[], selection:null};
const originalFetch = globalThis.fetch;
globalThis.fetch = async input => { report.networkAttempts.push(String(input)); throw Error('offline capability gate rejects external fetch'); };
const sessions = [];
let instance = 0;
async function session(extra = {}, bootstrap = assets){
  const header = {protocolVersion:1,workerInstanceId:`e308-${++instance}`,generation:1};
  const messages=[];
  const runtime=createTypstWorkerRuntime({trustedOrigin:origin,pluginName:runtimePluginName,assetBaseUrl,postMessage(message,transfer){
    messages.push(structuredClone(message,{transfer:transfer??[]}));
  }});
  sessions.push(runtime);
  await runtime.receive({...header,kind:'initialize',engine,assetBaseUrl,budgets,assets:bootstrap,...extra});
  const validate=message=>{
    const result=validateWorkerMessage(message,trust);
    assert.equal(result.ok,true,JSON.stringify(result));return result.message;
  };
  let next=0;
  return {runtime, messages, async compile(source,{format='svg',display='block',baselinePolicy='none'}={}){
    assert.equal(runtime.state,'ready',JSON.stringify(messages));
    const jobId=++next;
    await runtime.receive({...header,kind:'compile',job:{jobId,context:{source,inputs:{},mode:'document',display,format,
      templateVersion:'prepared-v1',preambleDigest:shaEmpty,presetDigest:shaEmpty,fontDigest:engine.fontDigest,dependencyDigest:shaEmpty,
      hostPostProcessVersion:'gate-v1',textSize:13,displayScale:1,colorMode:'original',baselinePolicy,maxWidth:null,resources:[]}}});
    const deadline=performance.now()+15000;
    while(performance.now()<deadline){
      const result=messages.find(x=>x.kind==='result'&&x.jobId===jobId);
      if(result)return validate(result).outcome;
      await nextTurn();
    }
    assert.fail(`job ${jobId} did not settle`);
  },validate};
}
function svg(result){
  assert.equal(result.type,'success',JSON.stringify(result));assert.equal(result.artifact.format,'svg');
  assert.equal(result.artifact.pages.length,1);
  const page=result.artifact.pages[0];assert.equal(page.pageIndex,0);assert.match(page.svg,/<svg\b/);
  assert.ok(page.viewBox.width>0&&page.viewBox.height>0);return page;
}
function record(id, result, details){report.cases.push({id,type:result.type,...details});}
const pageAuto = '#set page(width: auto, height: auto, margin: 0pt)\n';
const prepared=(content,display='block',preamble)=>prepareMathSource({content,raw:false,display,preamble}).source;
const multipage = '#set page(width: 144pt, height: 96pt, margin: 8pt)\nFirst page\n#pagebreak()\nSecond page\n';
try {
  const main=await session();
  assert.equal(main.validate(main.messages[0]).kind,'ready');
  const syntax=await main.compile(prepared('integral_0^1 x^2 dif x + frac(1, 2)'));
  const p=svg(syntax);assert.equal(syntax.diagnostics.length,0);record('fixed-math-syntax',syntax,{viewBox:p.viewBox});

  const expansion=await main.compile(prepared('half(4)','inline','#let half(n) = math.frac(n, [2])\n'),{display:'inline',baselinePolicy:'inline-metadata'});
  const baseline=svg(expansion).inlineBaselineEm;
  assert.ok(Number.isFinite(baseline)&&baseline>0);assert.equal(expansion.diagnostics.length,0);record('macro-and-real-inline-query',expansion,{baseline});

  const mixed=await main.compile(prepared('"Aé酉阈" + x + 1'));
  const mixedSvg=svg(mixed).svg;const glyphs=[...mixedSvg.matchAll(/<path\b[^>]*\bd="([^"]+)"/g)].map(x=>x[1]);
  assert.ok(glyphs.length>=7);assert.equal(mixed.diagnostics.length,0);record('mixed-cjk-latin-math',mixed,{glyphOutlines:glyphs.length,outlineSha256:digest(JSON.stringify(glyphs))});

  const importSource=pageAuto+'#import "@preview/compat-fixture:1.0.0": box-width\n#rect(width: box-width, height: 9pt, fill: red, stroke: none)';
  const missing=await main.compile(importSource);assert.equal(missing.type,'compile-error');assert.match(missing.diagnostics[0].message,/package not found.*compat-fixture:1\.0\.0/);
  record('offline-unregistered-package',missing,{diagnostic:missing.diagnostics[0].message});
  const pkg=await session({extraPackages:[{namespace:'preview',name:'compat-fixture',version:'1.0.0',files:[
    {path:'typst.toml',bytes:buffer(Buffer.from('[package]\nname="compat-fixture"\nversion="1.0.0"\nentrypoint="lib.typ"\n'))},
    {path:'lib.typ',bytes:buffer(Buffer.from('#let box-width = 51pt\n'))},
  ]}]});
  const registered=await pkg.compile(importSource);const box=svg(registered).viewBox;assert.deepEqual(box,{x:0,y:0,width:51,height:9});
  record('offline-exact-registered-package',registered,{viewBox:box});pkg.runtime.dispose();

  const multiSvg=await main.compile(multipage);assert.equal(multiSvg.type,'infrastructure-error');assert.equal(multiSvg.code,'unsupported-multipage');assert.match(multiSvg.detail,/2 pages/);
  record('multipage-svg-fails-closed',multiSvg,{code:multiSvg.code,detail:multiSvg.detail});
  const multiPdf=await main.compile(multipage,{format:'pdf'});assert.equal(multiPdf.type,'success',JSON.stringify(multiPdf));assert.equal(multiPdf.artifact.format,'pdf');assert.equal(multiPdf.artifact.pageCount,null,'Worker does not claim PDF page metadata');
  const bytes=Buffer.from(multiPdf.artifact.bytes);assert.match(bytes.subarray(0,10).toString(),/^%PDF-/);assert.match(bytes.subarray(-64).toString(),/%%EOF\s*$/);
  const pdf=join(out,'two-pages.pdf');writeFileSync(pdf,bytes,{flag:'wx'});record('pdf-byte-export',multiPdf,{file:pdf,sha256:digest(bytes),bytes:bytes.length});main.runtime.dispose();

  const tampered=assets.map(item=>{
    if(!item.virtualPath.endsWith('typst_ts_web_compiler_bg.wasm'))return item;
    const bytes=new Uint8Array(item.payload.bytes.slice(0));bytes[0]^=1;
    return {...item,payload:{type:'bytes',bytes:bytes.buffer}};
  });
  const bad=await session({},tampered);assert.equal(bad.runtime.state,'failed');
  const failure=bad.validate(bad.messages.find(x=>x.kind==='error'));assert.equal(failure.code,'assets-mismatch');assert.match(failure.detail,/digest/i);record('mixed-tuple-digest-rejected',failure,{code:failure.code});

  // This gate selects a distribution for measured requirements, not by comparing component versions.
  // Here "multipage" means multi-page SVG preview; PDF byte export is a separate measured case.
  const measured = {id:'pinned-typst-worker',features:['syntax','macro','package','font','export'],
    components:{sdk:engine.sdkVersion,compiler:`sha256:${engine.compilerSha256}`,fonts:`sha256:${engine.fontDigest}`}};
  const selected=selectEngine(['syntax','macro','package','font','export'],[measured]);assert.equal(selected.ok,true);assert.equal(selected.engine.id,measured.id);
  const denied=selectEngine(['syntax','multipage'],[measured]);assert.deepEqual(denied,{ok:false,reason:'missing-features',missing:['multipage']});
  report.selection={default:selected.engine.id,multipageSvg:denied,components:describeComponentMatrix([measured]),decision:'retain-pinned-bundle'};
  assert.deepEqual(report.networkAttempts,[]);report.pass=true;
} catch (error) {
  report.error=String(error?.stack??error);throw error;
} finally {
  for(const runtime of sessions)runtime.dispose();
  globalThis.fetch=originalFetch;
  writeFileSync(join(out,'report.json'),JSON.stringify(report,null,2)+'\n',{flag:'wx'});
  console.log(JSON.stringify({pass:report.pass,cases:report.cases.map(({id})=>id),error:report.error}));
}
