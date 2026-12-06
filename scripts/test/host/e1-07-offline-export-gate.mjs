// Run with a fresh absolute output path under repo tmp and a loopback-only network namespace.
import assert from 'node:assert/strict';
import { spawn, execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync, realpathSync } from 'node:fs';
import { createServer } from 'node:http';
import { networkInterfaces } from 'node:os';
import { dirname, resolve, join, basename, isAbsolute } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { pathToFileURL } from 'node:url';
import { build } from 'esbuild';

const repo = realpathSync(new URL('../../..', import.meta.url));
const tmp = realpathSync(join(repo,'tmp'));
const out = resolve(process.argv[2] ?? '');
assert.ok(isAbsolute(process.argv[2] ?? '') && dirname(out)===tmp && /^e107-offline-export-[a-z0-9-]+$/.test(basename(out)) && !existsSync(out));
assert.ok(networkInterfaces().lo?.some(a=>a.address==='127.0.0.1') && Object.values(networkInterfaces()).flat().every(a=>a.internal), 'Use private loopback-only network namespace');
const chrome = realpathSync(process.argv[3] ?? '/usr/bin/google-chrome');
assert.ok(chrome.startsWith('/opt/google/chrome/') || chrome.startsWith('/usr/lib/chromium/'));
mkdirSync(out, {mode:0o700});
const profile = join(out,'profile');
const home = join(out,'home');
mkdirSync(home,{mode:0o700});
const sha = bytes=>createHash('sha256').update(bytes).digest('hex');
const fixture = await build({entryPoints:[join(repo,'scripts/test/host/probe-e1-07-export-offline.ts')],write:false,bundle:true,platform:'browser',target:'chrome120',format:'iife'});
assert.equal(fixture.outputFiles.length,1);
const report={pass:false, fixtureScriptSha256:sha(fixture.outputFiles[0].contents), pages:[], errors:[]};
const http = createServer((req,res)=>{
  if (req.url==='/') {res.writeHead(200,{'content-type':'text/html'});res.end('<!doctype html><meta charset="utf-8"><script src="/probe.js"></script>');}
  else if(req.url==='/probe.js'){res.writeHead(200,{'content-type':'application/javascript'});res.end(fixture.outputFiles[0].contents);}
  else {res.writeHead(404);res.end();}
});
await new Promise(r=>http.listen(0,'127.0.0.1',r));
const origin=`http://127.0.0.1:${http.address().port}`;
const proc = spawn(chrome,[...(process.getuid()===0?['--no-sandbox']:[]),'--headless=new','--disable-gpu','--remote-debugging-port=0','--remote-debugging-address=127.0.0.1',`--user-data-dir=${profile}`,'--no-first-run','--no-default-browser-check','--disable-background-networking','--disable-component-update','--disable-sync','--disable-breakpad','--window-size=1200,850','about:blank'],{stdio:['ignore','ignore','pipe'],env:{PATH:'/usr/bin:/bin',HOME:home,XDG_CONFIG_HOME:join(home,'config'),XDG_CACHE_HOME:join(home,'cache')}});
let log=''; proc.stderr.on('data',d=>{log=(log+d).slice(-6000);});
const closed=new Promise(r=>proc.once('close',(code,signal)=>r({code,signal})));
const until=async(fn,label,t=15000)=>{
  const start=performance.now(); do {try {const v=await fn();if(v)return v;}catch(e){if(e instanceof assert.AssertionError)throw e;}await delay(60);}while(performance.now()-start<t);
  throw new Error(`Timeout: ${label}`);
};
let ws, stopHttp;
try {
  const port=await until(()=>{
    const p=join(profile,'DevToolsActivePort');
    if(!existsSync(p))return false;
    return Number(readFileSync(p,'utf8').split('\n')[0]);
  },'owned browser devtools port');
  const target=await until(async()=>{
    const json=await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
    return json.find(t=>t.type==='page');
  },'owned page');
  const uri=new URL(target.webSocketDebuggerUrl);
  assert.equal(uri.hostname,'127.0.0.1');assert.equal(port,Number(uri.port));
  ws=new WebSocket(uri);await new Promise((r,reject)=>{ws.addEventListener('open',r,{once:true});ws.addEventListener('error',reject,{once:true});});
  let seq=0;const pending=new Map(), net=[];let recordRequests=false;
  ws.addEventListener('message', e=>{
    const x=JSON.parse(e.data);
    if(x.method==='Network.requestWillBeSent' && recordRequests) {
      const url=new URL(x.params.request.url);
      net.push({scheme:url.protocol,path:url.protocol==='data:'?'redacted data':url.href});
    }
    const callback=pending.get(x.id); if(!callback)return;
    pending.delete(x.id);clearTimeout(callback.timer);
    if(x.error || x.result?.exceptionDetails) callback.reject(Error(JSON.stringify(x.error??x.result.exceptionDetails)));
    else callback.resolve(x.result);
  });
  const cdp=(method,params={})=>new Promise((resolve,reject)=>{
    const id=++seq;
    pending.set(id,{resolve,reject,timer:setTimeout(()=>{pending.delete(id);reject(Error(`CDP ${method} timed out`));},25_000)});
    ws.send(JSON.stringify({id,method,params}));
  });
  const evaluate=async expression=>(await cdp('Runtime.evaluate',{expression,awaitPromise:true,returnByValue:true})).result.value;
  await cdp('Page.enable');await cdp('Network.enable');
  recordRequests=true;
  assert.ok(!(await cdp('Page.navigate',{url:origin})).errorText);
  await until(()=>evaluate('typeof globalThis.__runE107OfflineFixture === "function"'),'production fixture module loaded');
  const packed=await evaluate('globalThis.__runE107OfflineFixture()');
  assert.deepEqual(packed.portalFence.stages,['read','compile','assemble','verify']);
  assert.equal(packed.portalFence.read,4);
  assert.equal(packed.portalFence.stale,'stale');
  assert.equal(packed.portalFence.report.formulas,1);
  assert.equal(packed.portalFence.report.failedFormulas,1);
  assert.deepEqual(packed.portalFence.report.failures.map(x=>x.code),['missing-math-source']);
  report.publicationFence=packed.portalFence;
  assert.deepEqual(packed.rasterDecodes,{failures:[],encoded:['jpeg','webp']});
  report.rasterDecodes=packed.rasterDecodes;
  assert.deepEqual(packed.captured,{formulas:131,assets:1,issues:[]});
  assert.deepEqual(packed.portableReport,packed.compactReport);
  assert.equal(packed.portableReport.uniqueSvgFiles,2);
  assert.equal(packed.portableReport.exportedFormulas,129);
  assert.equal(packed.portableReport.failedFormulas,2);
  assert.ok(net.every(x=>x.scheme==='data:' || x.path.startsWith(origin+'/')),'inert capture/serialization emitted a remote request');
  report.assemblyNetwork=net.slice();
  assert.equal(packed.portableReport.cachedOrRepeated,126);
  assert.equal(packed.portableReport.rendered,4);
  assert.deepEqual(packed.portableReport.failures.map(x=>x.code),['compile','presentation']);
  const html=Buffer.from(packed.portable,'base64'), zip=Buffer.from(packed.compact,'base64');
  const htmlPath=join(out,'portable.html'), zipPath=join(out,'compact.zip'), unpack=join(out,'unpacked');
  writeFileSync(htmlPath,html,{flag:'wx'});writeFileSync(zipPath,zip,{flag:'wx'});
  const smaller=1-zip.length/html.length;assert.ok(smaller>=0.70);
  report.artifacts={html:{sha256:sha(html),bytes:html.length},zip:{sha256:sha(zip),bytes:zip.length},reduction:smaller,formulas:packed.portableReport};
  mkdirSync(unpack,{mode:0o700});
  execFileSync('/usr/bin/unzip',['-tqq',zipPath]);
  execFileSync('/usr/bin/unzip',['-qq',zipPath,'-d',unpack]);
  assert.deepEqual(readdirSync(join(unpack,'formula')).sort(),['f1.svg','f2.svg']);
  assert.deepEqual(readdirSync(join(unpack,'media')),['a1.png']);
  const ids=[];
  for (const f of readdirSync(join(unpack,'formula')).sort()) {
    const svg=readFileSync(join(unpack,'formula',f),'utf8');
    const id=/id="([^"]+)"/.exec(svg)?.[1]; assert.ok(id); assert.ok(svg.includes(`href="#${id}"`)); ids.push(id);
    assert.match(svg,/\.outline_glyph\{fill:#000;stroke:none\}/);
    assert.doesNotMatch(svg,/fill:red|var\(--glyph/);
  }
  assert.equal(new Set(ids).size,2);
  assert.deepEqual(JSON.parse(readFileSync(join(unpack,'report.json'),'utf8')),packed.compactReport);
  stopHttp=new Promise(r=>http.close(r));http.closeAllConnections();await stopHttp;
  assert.equal(http.listening,false);
  recordRequests=true;
  for (const file of [htmlPath,join(unpack,'index.html')]) {
    const url=pathToFileURL(file).href;
    const start=net.length;
    assert.ok(!(await cdp('Page.navigate',{url})).errorText);
    await until(()=>evaluate(`location.href===${JSON.stringify(url)} && document.readyState==='complete' && document.querySelectorAll('img').length===129`),'opening output with fixture server stopped');
    const state=await evaluate(`(async()=>{const imgs=[...document.images];await Promise.all(imgs.map(e=>e.decode()));return {locations:imgs.map(e=>[e.naturalWidth,e.naturalHeight,e.width,e.height]),mathml:[...document.querySelectorAll('math mfrac')].map(e=>e.textContent),bad:[...document.querySelectorAll('[data-formula-id].export-failure')].map(x=>x.textContent),tables:document.querySelectorAll('table').length,requests:[...performance.getEntriesByType('resource')].map(e=>new URL(e.name).protocol)};})()`);
    assert.equal(state.locations.length,129); assert.ok(state.locations.every(dim=>dim.every(v=>v>0)));
    assert.equal(state.tables,1); assert.deepEqual(state.bad,['[Formula unavailable: failed <&>]','[Formula unavailable: katex-unsafe]']);
    assert.deepEqual(state.mathml,['αβ']);
    assert.ok(state.requests.every(x=> x==='file:'|| x==='data:'));
    assert.ok(net.slice(start).every(x=>x.scheme==='file:'||x.scheme==='data:'));
    const screenshot=Buffer.from((await cdp('Page.captureScreenshot',{format:'png'})).data,'base64');
    report.pages.push({file,geometry:state.locations,requests:state.requests,mathml:state.mathml,screenshotSha256:sha(screenshot),failures:state.bad,networkTrace:net.slice(start)});
  }
  assert.deepEqual(report.pages[0].geometry,report.pages[1].geometry);
  assert.equal(report.pages[0].screenshotSha256,report.pages[1].screenshotSha256,'render pixels differ after opening offline');
  report.browser=(await cdp('Browser.getVersion')).product;
  report.pass=true;
} catch(error) {report.errors.push(String(error?.stack??error));throw error;}
finally {
  if(http.listening){const done=new Promise(r=>http.close(r));http.closeAllConnections();await done;}
  try {ws?.close();}catch{/* best effort close */}
  if(proc.exitCode===null&&proc.signalCode===null)proc.kill('SIGTERM');
  let status=await Promise.race([closed,delay(5000,null,{ref:false})]);
  if(!status){proc.kill('SIGKILL');status=await closed;}
  report.cleanup={browser:status,serverListening:http.listening};report.browserLog=log;
  writeFileSync(join(out,'report.json'),JSON.stringify(report,null,2)+'\n',{flag:'wx'});
}
