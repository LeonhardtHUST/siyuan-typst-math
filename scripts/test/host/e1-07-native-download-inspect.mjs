// Inspection companion for production downloads; run inside a private loopback-only network namespace.
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { createReadStream, existsSync, mkdirSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { networkInterfaces } from 'node:os';
import { basename, dirname, resolve, join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { pathToFileURL } from 'node:url';

const [htmlArg, zipArg, outArg] = process.argv.slice(2);
const workspace=realpathSync(new URL('../../..', import.meta.url));
const tmp=realpathSync(join(workspace,'tmp'));
const out=resolve(outArg ?? '');
assert.ok(dirname(out) === tmp && /^e107-native-offline-[a-z0-9-]+$/.test(basename(out)) && !existsSync(out));
assert.ok(Object.values(networkInterfaces()).flat().every(a=>a.internal), 'no outward network permitted');
function fixture(arg, ext) {
  const file=realpathSync(arg ?? '');
  assert.ok(file.startsWith(`${tmp}/e107-`) && file.endsWith(ext));
  return file;
}
const html = fixture(htmlArg,'.html'), zip = fixture(zipArg,'.zip');
mkdirSync(out,{mode:0o700});
const unpack = join(out,'unpacked');
mkdirSync(unpack,{mode:0o700});
const members=execFileSync('/usr/bin/unzip',['-Z1',zip],{encoding:'utf8'}).trim().split('\n');
assert.ok(members.length>=3 && members.length<12003 && members.includes('index.html') && members.includes('report.json'));
assert.equal(new Set(members).size,members.length);
assert.ok(members.every(f=>/^(?:index\.html|report\.json|formula\/f[1-9]\d*\.svg|media\/a[1-9]\d*\.(?:png|jpg|gif|webp))$/.test(f)));
execFileSync('/usr/bin/unzip',['-tqq',zip]);
execFileSync('/usr/bin/unzip',['-qq',zip,'-d',unpack]);
const exported=JSON.parse(readFileSync(join(unpack,'report.json'),'utf8'));
assert.equal(exported.exportedFormulas+exported.failedFormulas,exported.formulas);
assert.equal(members.filter(f=>f.startsWith('formula/')).length,exported.uniqueSvgFiles);
const sha=async file=>{const digest=createHash('sha256');for await (const d of createReadStream(file))digest.update(d);return digest.digest('hex');};
const embedded = readFileSync(html,'utf8');
const svgMembers=members.filter(f=>f.startsWith('formula/'));
const embeddedTypes = [...new Set(Array.from(embedded.matchAll(/\bsrc="data:image\/svg\+xml;base64,([A-Za-z0-9+/=]+)"/g),m=>m[1]))];
assert.equal(embeddedTypes.length,svgMembers.length);
const embeddedDigests=new Set(embeddedTypes.map(value=>createHash('sha256').update(Buffer.from(value,'base64')).digest('hex')));
const memberDigests=await Promise.all(svgMembers.map(name=>sha(join(unpack,name))));
assert.deepEqual(new Set(memberDigests),embeddedDigests,'standalone images do not match the exact compact resources');
const report={pass:false,input:{portable:await sha(html),compact:await sha(zip)},archive:exported,memberCount:members.length,
  equivalentSvgSources:embeddedDigests.size,pages:[],error:null};
const chrome = realpathSync('/usr/bin/google-chrome');
assert.ok(chrome.startsWith('/opt/google/chrome/'));
const profile=join(out,'profile'), home=join(out,'home');mkdirSync(home,{mode:0o700});
const proc=spawn(chrome,[...(process.getuid()===0?['--no-sandbox']:[]),'--headless=new','--disable-gpu','--disable-extensions',
  '--no-first-run','--no-default-browser-check','--disable-background-networking','--disable-component-update','--disable-sync',
  '--remote-debugging-port=0','--remote-debugging-address=127.0.0.1',`--user-data-dir=${profile}`,'--window-size=1200,900','about:blank'],
{stdio:['ignore','ignore','pipe'],env:{PATH:'/usr/bin:/bin',HOME:home,XDG_CONFIG_HOME:join(home,'config'),XDG_CACHE_HOME:join(home,'cache')}});
let log='';proc.stderr.on('data',d=>{log=(log+d).slice(-6000);});
const closed=new Promise(r=>proc.once('close',(code,signal)=>r({code,signal})));
async function until(read,label,ms=12000) {
  const start=performance.now();
  do {const value=await read();if(value)return value;await delay(60);} while(performance.now()-start<ms);
  throw new Error(`Timeout: ${label}`);
}
let ws;
try {
  const active=join(profile,'DevToolsActivePort');
  const port=await until(()=>existsSync(active)&&Number(readFileSync(active,'utf8').split('\n')[0]),'owned browser');
  const cdpPage=await until(async()=>{
    try {return (await (await fetch(`http://127.0.0.1:${port}/json/list`)).json()).find(t=>t.type==='page');}catch{return false;}
  },'owned initial page');
  const endpoint=new URL(cdpPage.webSocketDebuggerUrl);
  assert.equal(endpoint.host,`127.0.0.1:${port}`);
  ws=new WebSocket(endpoint);
  await new Promise((resolve,reject)=>{ws.addEventListener('open',resolve,{once:true});ws.addEventListener('error',reject,{once:true});});
  let seq=0;const pending=new Map(), schemes=[];
  ws.addEventListener('message', e=>{
    const m=JSON.parse(e.data);
    if(m.method==='Network.requestWillBeSent') schemes.push(new URL(m.params.request.url).protocol);
    const callback=pending.get(m.id);if(!callback)return;
    pending.delete(m.id);clearTimeout(callback.timer);
    if(m.error||m.result?.exceptionDetails)callback.reject(new Error(JSON.stringify(m.error??m.result.exceptionDetails)));
    else callback.resolve(m.result);
  });
  const cdp=(method,params={})=>new Promise((resolve,reject)=>{
    const id=++seq;pending.set(id,{resolve,reject,timer:setTimeout(()=>{pending.delete(id);reject(new Error(`CDP timeout: ${method}`));},14000)});
    ws.send(JSON.stringify({id,method,params}));
  });
  const evaluate=async expression=>(await cdp('Runtime.evaluate',{expression,awaitPromise:true,returnByValue:true})).result.value;
  await cdp('Page.enable');await cdp('Network.enable');
  for(const f of [html,join(unpack,'index.html')]) {
    const url=pathToFileURL(f).href,start=schemes.length;
    assert.ok(!(await cdp('Page.navigate',{url})).errorText);
    await until(()=>evaluate(`location.href===${JSON.stringify(url)} && document.readyState==='complete'`),'offline file opened');
    const dom=await evaluate(`(async()=>{
      const b=e=>{const r=e.getBoundingClientRect();return [r.x,r.y,r.width,r.height]};
      const imgs=[...document.images];await Promise.all(imgs.map(img=>img.decode()));
      return {title:document.title, text:document.querySelector('main')?.textContent, nodes:[...document.querySelectorAll('[data-formula-id]')].map(e=>({
        id:e.dataset.formulaId, failed:e.classList.contains('export-failure'), box:b(e), img:e.querySelector('img')?.alt ?? null,
        mathML:e.querySelector('math')?.textContent ?? null })),imgCount:imgs.length, visibleGlyphs:imgs.every(e=>e.naturalWidth>0 && e.naturalHeight>0),
        fractions:document.querySelectorAll('math mfrac').length, activeContent:document.querySelectorAll('script,iframe,object,embed,link').length,
        urls:performance.getEntriesByType('resource').map(e=>new URL(e.name).protocol)};
    })()`);
    assert.ok(dom.visibleGlyphs);assert.ok(dom.nodes.length<=exported.formulas);assert.equal(dom.activeContent,0);
    assert.equal(dom.nodes.filter(n=>!n.failed).length,exported.exportedFormulas);
    assert.ok(dom.nodes.some(n=>n.img!==null)&&dom.fractions>=1);
    assert.ok(dom.urls.every(v=>v==='file:'||v==='data:')&&schemes.slice(start).every(v=>v==='file:'||v==='data:'));
    const screenshot=(await cdp('Page.captureScreenshot',{format:'png'})).data;
    report.pages.push({file:f,dom,schemes:schemes.slice(start),pixels:createHash('sha256').update(Buffer.from(screenshot,'base64')).digest('hex')});
  }
  assert.deepEqual(report.pages[0].dom.nodes,report.pages[1].dom.nodes);
  assert.equal(report.pages[0].dom.text,report.pages[1].dom.text);
  assert.equal(report.pages[0].pixels,report.pages[1].pixels);
  report.pass=true;
} catch(e) {report.error=String(e?.stack??e);throw e;}
finally {
  try{ws?.close();}catch{}
  if(proc.exitCode===null&&proc.signalCode===null)proc.kill('SIGTERM');
  let status=await Promise.race([closed,delay(4000,null,{ref:false})]);
  if(!status){proc.kill('SIGKILL');status=await closed;}
  report.cleanup={browser:status};report.browserLog=log;
  writeFileSync(join(out,'report.json'),JSON.stringify(report,null,2)+'\n',{flag:'wx'});
}
