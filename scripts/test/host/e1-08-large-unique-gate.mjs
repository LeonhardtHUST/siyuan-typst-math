// Exact packaged entry, real strict-mode Worker, synthetic corpus; not a native-host surrogate.
import assert from 'node:assert/strict';
import { spawn, execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { cpus, totalmem, release, networkInterfaces } from 'node:os';
import { basename, dirname, resolve, join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { createFixtureServer } from '../plugin-fixture-server.mjs';
import { createLargeUniqueDataset } from '../fixtures.mjs';
import { summarizeLatency } from '../compiler-benchmark.mjs';
import { defaultFontFamilies, prepareMathSource } from '../../../src/renderer/math-source-template.ts';

const [requested,digest,outArg,countArg='3200',runsArg='5']=process.argv.slice(2);
const root=realpathSync(new URL('../../..',import.meta.url)), tmp=realpathSync(join(root,'tmp'));
const stage=realpathSync(requested??'.'), out=resolve(outArg??'');
assert.match(digest??'',/^[a-f0-9]{64}$/);
assert.ok(stage.startsWith(`${tmp}/`) && dirname(out)===tmp && /^e108-large-unique-[a-z0-9-]+$/.test(basename(out)) && !existsSync(out));
assert.ok(networkInterfaces().lo?.some(a=>a.address==='127.0.0.1') && Object.values(networkInterfaces()).flat().every(a=>a.internal),'private loopback-only namespace required');
const count=Number(countArg), runs=Number(runsArg);
assert.ok(Number.isInteger(count)&&count>0&&count<=3200&&Number.isInteger(runs)&&runs>=1&&runs<=5);
const chrome=realpathSync('/usr/bin/google-chrome');assert.ok(chrome.startsWith('/opt/google/chrome/'));
const sha=b=>createHash('sha256').update(b).digest('hex');
const h=p=>sha(readFileSync(p));
const archived=(file)=>execFileSync('/usr/bin/unzip',['-p',join(stage,'package.zip'),file],{maxBuffer:32*1024*1024});
assert.equal(h(join(stage,'package.zip')),digest);
const dist=join(stage,'dist'), lockPath=join(root,'scripts/assets-lock.json');
const lock=JSON.parse(readFileSync(lockPath,'utf8'));
for(const f of ['index.js','typst-worker.mjs',...lock.assets.map(x=>x.path)]) assert.equal(h(join(dist,f)),sha(archived(f)),f);
const fixture=createFixtureServer({bundlePath:join(dist,'index.js'),publicDirectory:dist,lockPath,hostMode:'registry'});
assert.equal(fixture.cspMode,'strict');assert.equal(fixture.legacySdkEval,false);
mkdirSync(out,{mode:0o700});
const probe=join(root,'scripts/test/host/probe-e1-08-large-unique.js');
const install=`(()=>{${readFileSync(probe,'utf8')}\ninstallLargeUniqueProbe();})()`;
const cases=createLargeUniqueDataset({count}).cases.map(({caseId,context})=>({id:caseId,source:context.source,display:context.display,expected:'valid'}));
cases.push({id:'large-unique-invalid-control',source:'notdefined_e108',display:'block',expected:'compile-error'});
for(const test of cases)test.prepared=prepareMathSource({content:test.source,raw:false,display:test.display,preamble:'',fonts:defaultFontFamilies}).source;
const assets=new Map(lock.assets.map(a=>[`/plugins/siyuan-typst-plugin-next/${a.path}`,a]));
let record=[];
fixture.server.prependListener('request',(req,res)=>{
  const row={url:req.url,status:null,length:0,csp:null};
  for(const key of ['writeHead','write','end']) {
    const delegate=res[key];
    res[key]=function(...args) {
      if(key==='writeHead')row.csp=args.at(-1)?.['content-security-policy']??null;
      else if(typeof args[0]==='string'||args[0] instanceof Uint8Array)row.length+=Buffer.byteLength(args[0]);
      return Reflect.apply(delegate,this,args);
    };
  }
  res.on('finish',()=>{row.status=res.statusCode;record.push(row);});
});
const {url}=await fixture.listen();
const origin=new URL(url).origin;
const evidence={pass:false,package:digest,entrySha256:h(join(dist,'index.js')),workerSha256:h(join(dist,'typst-worker.mjs')),
  probeSha256:h(probe),corpusSha256:sha(JSON.stringify(cases)),node:process.version,host:{cpu:cpus()[0]?.model,cores:cpus().length,ram:totalmem(),kernel:release()},
  count,runs,mode:'real packaged entry + real Worker via strict registry test fixture, not native app; private network namespace',results:[],error:null};
async function withBrowser(run) {
  const profile=join(out,`profile-${run}`),home=join(out,`home-${run}`);mkdirSync(home,{mode:0o700});
  const proc=spawn(chrome,[...(process.getuid()===0?['--no-sandbox']:[]),'--headless=new','--disable-gpu','--disable-extensions','--disable-background-networking',
    '--disable-component-update','--disable-sync','--no-first-run','--no-default-browser-check','--remote-debugging-port=0','--remote-debugging-address=127.0.0.1',
    `--user-data-dir=${profile}`,'about:blank'],{stdio:['ignore','ignore','pipe'],env:{PATH:'/usr/bin:/bin',HOME:home,XDG_CONFIG_HOME:join(home,'config'),XDG_CACHE_HOME:join(home,'cache')}});
  let log='';proc.stderr.on('data',d=>{log=(log+d).slice(-6000);});
  const closed=new Promise(r=>proc.once('close',(code,signal)=>r({code,signal})));
  const part={run,pid:proc.pid,portableBrowser:true,rows:[],failures:[],pass:false};evidence.results.push(part);
  const until=async (fn,label)=>{const t=performance.now();do{const v=await fn();if(v)return v;await delay(60);}while(performance.now()-t<30000);throw Error(`timeout ${label}`);};
  let ws;
  try {
    const active=join(profile,'DevToolsActivePort');
    const port=await until(()=>existsSync(active)&&Number(readFileSync(active,'utf8').split('\n')[0]),'debugger');
    const page=await until(async()=>{try{return(await(await fetch(`http://127.0.0.1:${port}/json/list`)).json()).find(x=>x.type==='page');}catch{return null;}},'page');
    const endpoint=new URL(page.webSocketDebuggerUrl);assert.equal(endpoint.host,`127.0.0.1:${port}`);
    ws=new WebSocket(endpoint); await new Promise((a,b)=>{ws.addEventListener('open',a,{once:true});ws.addEventListener('error',b,{once:true});});
    let seq=0;const pending=new Map(),ext=new Set();
    ws.addEventListener('message',({data})=>{const m=JSON.parse(data);
      if(m.method==='Network.requestWillBeSent') {
        const u=new URL(m.params.request.url);if(u.origin!==origin && u.protocol!=='data:' && u.protocol!=='blob:')ext.add(u.origin);
      }
      const q=pending.get(m.id);if(!q)return;
      pending.delete(m.id);clearTimeout(q.timer);if(m.error||m.result?.exceptionDetails)q.reject(Error(JSON.stringify(m.error??m.result.exceptionDetails)));else q.resolve(m.result);
    });
    const cdp=(method,params={})=>new Promise((resolve,reject)=>{const id=++seq;
      pending.set(id,{resolve,reject,timer:setTimeout(()=>{pending.delete(id);reject(Error(`CDP ${method}`));},45000)});
      ws.send(JSON.stringify({id,method,params}));});
    const ev=async expression=>(await cdp('Runtime.evaluate',{expression,awaitPromise:true,returnByValue:true})).result.value;
    await cdp('Page.enable');await cdp('Network.enable');await cdp('Performance.enable');
    await cdp('Page.addScriptToEvaluateOnNewDocument',{source:install});
    assert.ok(!(await cdp('Page.navigate',{url:origin})).errorText);
    await until(()=>ev('window.__pluginFixture?.ready===true && !!window.__e108LargeProbe'),'production plugin and registry ready');
    part.browser=(await cdp('Browser.getVersion')).product;
    part.blank=await ev('window.__e108LargeProbe.snapshot()');
    assert.equal(part.blank.requestCount,0);assert.equal(part.blank.workersReady,0);
    assert.ok(record.every(x=>!assets.has(x.url)),'empty fixture must not request any fonts/wasm');
    const start=performance.now();
    for(let offset=0;offset<cases.length;offset+=64) {
      const batch=cases.slice(offset,offset+64);
      const rows=await ev(`window.__e108LargeProbe.run(${JSON.stringify(batch)})`);
      assert.equal(rows.length,batch.length);
      part.rows.push(...rows);
      for(const row of rows) {
        const common=row.jobs===1&&row.matchedSource&&row.requestDisplay===row.display&&row.renderError===null;
        const result=row.expected==='valid'? row.kind==='success'&&row.resultBytes>0&&row.geometryEqual&&row.plotted&&row.presentationMarked&&
            (row.display==='block'||typeof row.baselineEm==='number') && row.workerCache!==true :
          row.kind==='compile-error'&&row.compilerErrorCount>0&&row.rawSourceLocation&&row.mappedDiagnostic&&row.diagnosticState!==null;
        if(!common||!result)part.failures.push(row);
      }
      process.stderr.write(`[large-unique] ${run}/${runs} ${part.rows.length}/${cases.length} failed=${part.failures.length}\n`);
      // Keep the first failing batch exactly; do not spend thousands of compiles masking systematic failures.
      if(part.failures.length)throw Error(`corpus mismatch at ${part.failures[0].id}`);
    }
    part.totalWallMs=performance.now()-start;
    part.metrics=(await cdp('Performance.getMetrics')).metrics;
    const legal=part.rows.filter(r=>r.expected==='valid');
    assert.equal(legal.length,count);assert.equal(new Set(part.rows.map(r=>r.wireId)).size,count+1);
    assert.equal(new Set(legal.map(r=>r.geometryHash)).size,count,'different formulas share paint geometry');
    part.timings=summarizeLatency(legal.map(r=>r.elapsedMs));
    part.worker=summarizeLatency(legal.map(r=>r.workerTimings.compileMs+r.workerTimings.renderMs+r.workerTimings.queryMs));
    part.unload=await ev('window.__pluginFixture.api.unload()');
    assert.ok(part.unload.unloaded&&!part.unload.stylePresent&&!part.unload.modeApiPresent&&part.unload.rendererNames.length===0);
    part.final=await ev('window.__e108LargeProbe.snapshot()');
    part.requests=record;
    // The production client deliberately retires each Worker after 400 terminal jobs.
    const expectedGenerations=Math.ceil((count+1)/400);
    assert.equal(part.final.requestCount,count+1);assert.equal(part.final.workersReady,expectedGenerations);
    for(const kind of ['initialize','ready','terminate'])assert.equal(part.final.lifecycle.filter(x=>x.kind===kind).length,expectedGenerations,kind);
    assert.ok(part.final.lifecycle.every(x=>!['error','unexpected-result'].includes(x.kind)));
    const identities=new Map();for(const row of part.rows){const generation=row.wireId.split('|').slice(0,2).join('|');identities.set(generation,(identities.get(generation)??0)+1);}
    assert.deepEqual([...identities.values()],Array.from({length:expectedGenerations},(_,i)=>Math.min(400,count+1-i*400)));
    part.workerJobsByGeneration=Object.fromEntries(identities);
    part.lockedAssetTransfers=Object.fromEntries([...assets.keys()].map(path=>[path,record.filter(x=>x.url===path).length]));
    for(const [path,a] of assets) {
      const hits=record.filter(x=>x.url===path);assert.equal(hits.length,1,`${path}: locked bytes must survive Worker rotation without retransfers`);
      assert.ok(hits.every(hit=>hit.status===200&&hit.length===a.size),path);
    }
    const servedWorker=record.filter(x=>x.url===fixture.workerRoute);
    assert.equal(servedWorker.length,expectedGenerations);
    for(const served of servedWorker){assert.match(served.csp,/wasm-unsafe-eval/);assert.doesNotMatch(served.csp,/'unsafe-eval'/);}
    assert.deepEqual([...ext],[]);part.noExternalRequests=true;part.pass=true;
  }finally{
    try{ws?.close();}catch{}
    if(proc.exitCode===null&&proc.signalCode===null)proc.kill('SIGTERM');
    let status=await Promise.race([closed,delay(5000,null,{ref:false})]);if(!status){proc.kill('SIGKILL');status=await closed;}
    part.cleanup=status;part.browserLog=log;
  }
}
try{
  for(let k=1;k<=runs;k++){record=[];await withBrowser(k);}
  evidence.wall=summarizeLatency(evidence.results.map(r=>r.totalWallMs));
  evidence.pass=true;
}catch(e){evidence.error=String(e?.stack??e);throw e;}
finally{await fixture.close();evidence.serverListening=fixture.server.listening;
  writeFileSync(join(out,'report.json'),JSON.stringify(evidence,null,2)+'\n',{flag:'wx'});}
