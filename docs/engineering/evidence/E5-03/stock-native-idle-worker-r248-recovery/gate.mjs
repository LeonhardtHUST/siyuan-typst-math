import {deflateSync} from 'node:zlib';
// E5-03 recovery only. Use the stock restart/cache runners' frozen host, namespace
// and safeQuit procedure; never run this node entry point outside run.sh.
import assert from 'node:assert/strict';
import { spawn, execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, readdirSync, readlinkSync, renameSync, writeFileSync } from 'node:fs';
import { networkInterfaces } from 'node:os';
import { setTimeout as delay } from 'node:timers/promises';

const root='/opt/siyuan', kernelExe=`${root}/resources/kernel/SiYuan-Kernel`, workspace='/fixture/workspace';
const plugin='siyuan-typst-plugin-next', privateFile=`/data/storage/petal/${plugin}/packages.json`, disk=`${workspace}${privateFile}`;
const zip='/gate/package.zip', archive='/gate/offline-fixture.tar.gz', dbg='http://127.0.0.1:39224', seed='http://127.0.0.1:38175';
const pins={host:'a60bbba4f90d9bfc79a350bcfa2e1ecf422d5d423465efa62b4f18dd9a31f2f4', electron:'25ab04dfd586b5061ff2250fcb5f587764e0327f263e34111e14733f5b4fd149', kernel:'444d1444d0b1d5cd653fcbd1f5266365ce48e42ac27f48b5ee30ace99d3f7e31', node:'d931c649850ffa7155b8ceffb400dc916ef325866e509cc52ae36e33e8fbb9a9', zip:'ecd62b726b46743a586e7dd9d5df5600b0a9ae7b581da68393d03e78bea3300e', 'index.js':'e835810fa59ad4cdbb65482a9e6a2139e087d3c2592d046092e5baab34a08e85', 'typst-worker.mjs':'bbb752607e573060e39becab8b539da7814082a9223c0e8f9ffa385cb7be08cc', fixture:'5eca30464102c495f434d0247471b3f349c9a172bdbdfcd53a62359946474bc9', rootZip:'930a54f0bd07e80bdab1fe076fee3a831762c07d2d966538fac5ae66fae1729c'};
const names={name:'e304witness', version:'0.3.0', namespace:'preview'};
const formulas={A:'\\traw{#rect(width: 31pt, height: 7pt, fill: blue, stroke: none)}'};
const settings='#typst-package-install', fileSelector=`${settings} [data-local-typst-archive]`;
const upload='/api/file/putFile', read='/api/file/getFile';
const report={gate:'E5-03 original Linux Worker lifecycle partial gate',passed:false,pins,boots:[],errors:[]};
for(const key of ['zip','index.js','typst-worker.mjs'])assert.match(pins[key],/^[a-f0-9]{64}$/,`missing authorized r248 pin: ${key}`);
const hash=x=>createHash('sha256').update(x).digest('hex');
const fileHash=x=>hash(readFileSync(x));
const make=x=>mkdirSync(x,{recursive:true,mode:0o700});
const owned=[];
const byId=/^\d{14}-[a-z0-9]{7}$/;
const fixtureHosts=new Set(['127.0.0.1','[::1]','localhost']);

function guard(){
  const interfaces=networkInterfaces();
  assert.notEqual(process.getuid(),0);
  assert.equal(String(process.getuid()),process.env.EXPECT_UID);
  const namespaces=Object.fromEntries(['mnt','net','pid'].map(k=>[k,readlinkSync(`/proc/self/ns/${k}`)]));
  const hostNamespaces=Object.fromEntries(['mnt','net','pid'].map(k=>[k,process.env[`HOST_${k.toUpperCase()}`]]));
  for(const k of Object.keys(namespaces)){assert.match(hostNamespaces[k],/^\w+:\[\d+\]$/);assert.notEqual(namespaces[k],hostNamespaces[k]);}
  const mounts=Object.fromEntries(readFileSync('/proc/self/mountinfo','utf8').trim().split('\n').map(l=>l.split(' ')).map(f=>[f[4],f[5].split(',')]));
  const inputs=['/opt/siyuan','/opt/node','/gate'];
  for(const path of inputs)assert.ok(mounts[path]?.includes('ro'),`input is not read-only: ${path}`);
  assert.ok(mounts['/fixture']?.includes('rw'));
  report.isolation={uid:process.getuid(),interfaces,namespaces,hostNamespaces,node:process.version,readOnlyInputs:inputs};
  assert.ok(!existsSync('/mnt')&&!existsSync('/init')&&!existsSync('/run/user'));
  assert.ok(interfaces.lo?.some(row=>row.address==='127.0.0.1'));
  assert.ok(Object.values(interfaces).flat().every(row=>row.internal));
  assert.equal(process.env.HOME,'/fixture/home');
  for(const name of ['HOME','XDG_CONFIG_HOME','XDG_CACHE_HOME','XDG_DATA_HOME','XDG_STATE_HOME','XDG_RUNTIME_DIR','TMPDIR']){
    assert.match(process.env[name],/^\/fixture\/[a-z-]+$/); make(process.env[name]);
  }
  assert.ok(!existsSync(workspace),'refusing to reuse a fixture');
}
function child(exe,args){
  const proc=spawn(exe,args,{cwd:'/fixture',stdio:['ignore','pipe','pipe']});
  const status={pid:proc.pid,exit:null,log:''};
  for(const stream of [proc.stdout,proc.stderr]) stream.on('data',b=>status.log=(status.log+b.toString()).slice(-12000));
  proc.once('error',e=>status.error=e.message);
  const done=new Promise(resolve=>proc.once('close',(code,signal)=>{status.exit={code,signal};resolve(status.exit);}));
  const handle={proc,done,status};owned.push(handle);return handle;
}
function alive(handle){assert.ok(handle.proc.pid&&!handle.status.exit&&!handle.status.error,JSON.stringify(handle.status));}
const finish=(handle,ms)=>Promise.race([handle.done,delay(ms,null,{ref:false})]);
async function until(fn,ms,label){
  const started=performance.now();
  do{const value=await fn(); if(value)return value; await delay(175);}while(performance.now()-started<ms);
  throw Error('timeout: '+label);
}
function appProcesses(){return readdirSync('/proc').filter(d=>/^\d+$/.test(d)).flatMap(d=>{
  try{const exe=readlinkSync(`/proc/${d}/exe`);return exe.startsWith(root+'/')?[{pid:Number(d),exe}]:[];}catch{return [];}
});}
async function httpJson(url,init){
  const res=await fetch(url,{signal:AbortSignal.timeout(6000),redirect:'error',...init});
  assert.equal(res.status,200,url);return res.json();
}
async function kernel(path,data,allowFail=false){
  const full=await httpJson(seed+path,data===undefined?{}:{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(data)});
  if(allowFail)return full;
  assert.equal(full.code,0,`${path}: ${full.msg}`);return full.data;
}
async function prepare(){
  for(const [label,file] of Object.entries({electron:`${root}/siyuan`,kernel:kernelExe,node:'/opt/node',zip,fixture:archive}))assert.equal(fileHash(file),pins[label]);
  const folder=`${workspace}/data/plugins/${plugin}`;
  const registry=`${workspace}/data/storage/petal/${plugin}`;
  make(folder);make(registry);make('/fixture/seed-home');
  execFileSync('/usr/bin/unzip',['-q',zip,'-d',folder],{timeout:15000});
  for(const file of ['index.js','typst-worker.mjs'])assert.equal(fileHash(`${folder}/${file}`),pins[file]);
  assert.equal(JSON.parse(readFileSync(`${folder}/plugin.json`)).name,plugin);
  writeFileSync(`${registry}/settings.json`,JSON.stringify({mode:'katex-first'}),{flag:'wx'});
  const process=child(kernelExe,['serve','--wd',`${root}/resources`,'--workspace',workspace,'--home-dir','/fixture/seed-home','--port','38175','--fixed-port=false','--mode','prod','--lang','en']);
  report.seed={process:process.status, docs:{}, formulas};
  await until(async()=>{alive(process);try{return (await kernel('/api/system/bootProgress')).progress===100;}catch{return false;}},35000,'stock fixture seed boot');
  assert.equal(await kernel('/api/system/version'),'3.8.12');
  assert.equal((await kernel('/api/system/getWorkspaceInfo',{})).workspaceDir,workspace);
  assert.equal((await kernel('/api/setting/setBazaar',{trust:true})).trust,true);
  assert.equal((await kernel('/api/petal/setPetalEnabled',{packageName:plugin,enabled:true})).enabled,true);
  const notebook=(await kernel('/api/notebook/createNotebook',{name:'E3-04 task-80 synthetic only'})).notebook.id;
  assert.match(notebook,byId);
  for(const label of Object.keys(formulas)){
    const formula=formulas[label];
    const result=await until(async()=>{
      const r=await kernel('/api/filetree/createDocWithMd',{notebook,path:`/E3-04 ${label}`,markdown:`$$\n${formula}\n$$\n\n${Array.from({length:23},(_,i)=>`$uniquetoken${i+1}$`).join(" then ")}.\n`,withMath:true},true);
      if(r.code===0)return r.data;
      assert.equal(r.data?.reason,'indexUnavailable',r.msg);return false;
    },8000,`create synthetic doc ${label}`);
    const id=typeof result==='string'?result:result.id;assert.match(id,byId);
    const row=await until(async()=>{
      const rows=await kernel('/api/query/sql',{stmt:`SELECT id, type, root_id FROM blocks WHERE root_id = '${id}'`});
      return rows.some(r=>r.id===id&&r.type==='d')&&rows.find(r=>r.type==='m');
    },8000,`index synthetic math ${label}`);
    const {kramdown}=await kernel('/api/block/getBlockKramdown',{id:row.id});
    assert.ok(kramdown.split('\n').includes(formula),kramdown);
    report.seed.docs[label]={id,block:row.id,filename:`${workspace}/data/${notebook}/${id}.sy`,kramdown};
  }
  process.proc.kill('SIGTERM');
  assert.deepEqual(await finish(process,15000),{code:0,signal:null},'fixture kernel flush');
  await until(()=>appProcesses().length===0,9000,'fixture kernel stopped');
  for(const d of Object.values(report.seed.docs))d.sha256=fileHash(d.filename);
  assert.ok(!existsSync(disk));
  make('/fixture/home/.config/siyuan');
  writeFileSync('/fixture/home/.config/siyuan/workspace.json',JSON.stringify([workspace]),{flag:'wx'});
}

async function cdp(url){
  const endpoint=new URL(url);assert.equal(endpoint.protocol,'ws:');assert.equal(endpoint.host,'127.0.0.1:39224');assert.match(endpoint.pathname,/^\/devtools\/(?:page|browser)\/[a-f\d-]+$/i);
  const ws=new WebSocket(url);
  await Promise.race([new Promise((resolve,reject)=>{ws.addEventListener('open',resolve,{once:true});ws.addEventListener('error',reject,{once:true});}),delay(8000,null,{ref:false}).then(()=>{throw Error('CDP connect timeout');})]);
  const pending=new Map(), listeners=new Set();let seq=0;
  ws.addEventListener('message',event=>{
    const m=JSON.parse(event.data);
    if(m.method) for(const f of listeners) f(m);
    if(!pending.has(m.id))return;
    const p=pending.get(m.id);pending.delete(m.id);clearTimeout(p.timer);
    if(m.error||m.result?.exceptionDetails)p.reject(Error(JSON.stringify(m.error??m.result.exceptionDetails)));
    else p.resolve(m.result);
  });
  ws.addEventListener('close',()=>{for(const p of pending.values()){clearTimeout(p.timer);p.reject(Error('CDP connection closed'));}pending.clear();});
  return {on:f=>listeners.add(f),close:()=>ws.close(),call(method,params={},sessionId){
    const id=++seq;return new Promise((resolve,reject)=>{
      const timer=setTimeout(()=>{pending.delete(id);reject(Error(`${method} CDP timeout`));},12000);
      pending.set(id,{resolve,reject,timer});ws.send(JSON.stringify({id,method,params,sessionId}));
    });
  }};
}
const evalPage=async(page,expression)=>(await page.call('Runtime.evaluate',{expression,returnByValue:true,awaitPromise:true})).result.value;
async function pageApi(page,endpoint,data){
  const options={redirect:'error'};
  if(data!==undefined)Object.assign(options,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(data)});
  const r=await evalPage(page,`fetch(${JSON.stringify(endpoint)},${JSON.stringify(options)}).then(r=>r.json())`);
  assert.equal(r.code,0,JSON.stringify(r));return r.data;
}
function observeNetwork(page,entry){
  const rows=new Map(), collected=[], childErrors=[];
  const workers=entry.workers=[];let phase='startup';
  const key=(session,id)=>`${session??'page'}:${id}`;
  page.on(({method,params:p,sessionId:s})=>{
    if(method==='Target.attachedToTarget'&&p.targetInfo.type==='worker'){
      const w={...p.targetInfo,session:p.sessionId,phase};workers.push(w);
      (async()=>{try{await page.call('Network.enable',{maxPostDataSize:65536},p.sessionId);w.networkEnabled=true;}
        finally{await page.call('Runtime.runIfWaitingForDebugger',{},p.sessionId);}})().catch(e=>childErrors.push(e.message));
      return;
    }
    const id=key(s,p?.requestId);
    if(method==='Network.requestWillBeSent'){
      const {url,method,postData,headers}=p.request;
      const row={url,method,postData,headers,phase,session:s??null,id:p.requestId,redirect:Boolean(p.redirectResponse)};
      rows.set(id,row);collected.push(row);
    }else if(method==='Network.responseReceived'&&rows.has(id)){
      const row=rows.get(id);row.status=p.response.status;row.fromDiskCache=p.response.fromDiskCache;row.fromServiceWorker=p.response.fromServiceWorker;row.mime=p.response.mimeType;row.responseHeaders=p.response.headers;
    }else if(method==='Network.requestServedFromCache'&&rows.has(id))rows.get(id).servedFromCache=true;
    else if(method==='Network.loadingFinished'&&rows.has(id))rows.get(id).finished=true;
    else if(method==='Network.loadingFailed'&&rows.has(id))rows.get(id).failed=p.errorText;
  });
  const path=row=>new URL(row.url).pathname;
  return {
    async enable(){await page.call('Network.enable',{maxPostDataSize:65536});
      await page.call('Target.setAutoAttach',{autoAttach:true,waitForDebuggerOnStart:true,flatten:true,filter:[{type:'worker'},{exclude:true}]});},
    phase(p){phase=p;}, rows:p=>collected.filter(r=>r.phase===p),
    async body(r){const got=await page.call('Network.getResponseBody',{requestId:r.id},r.session??undefined);return Buffer.from(got.body,got.base64Encoded?'base64':'utf8').toString();},
    async requestBody(r){return r.postData??(await page.call('Network.getRequestPostData',{requestId:r.id},r.session??undefined)).postData;},
    writes:p=>collected.filter(r=>r.phase===p&&path(r)===upload),
    reads:p=>collected.filter(r=>r.phase===p&&path(r)===read&&r.postData?.includes(privateFile)),
    external:p=>collected.filter(r=>r.phase===p&&/^(https?|wss?):/.test(r.url)&&!fixtureHosts.has(new URL(r.url).hostname)),
    controls:p=>collected.filter(r=>r.phase===p&&(path(r)==='/e304-task80-network-sentinel.tar.gz'||r.url.includes('packages.typst.org'))),
    summarize(){
      entry.workerInstrumentationErrors=childErrors;
      entry.network=collected.map(({url,method,phase,status,session,finished,failed,fromDiskCache,fromServiceWorker,servedFromCache,redirect})=>({url,method,phase,status,session,finished,failed,fromDiskCache,fromServiceWorker,servedFromCache,redirect}));
    },
  };
}

async function observeBeforeActions(page,net,entry,expectMissing){
  const obs=entry.registryBeforeActions={startup:[], direct:null, source:null, diskExists:existsSync(disk)};
  assert.equal(obs.diskExists,!expectMissing,'registry existence before native actions');
  const startup=net.reads('startup');
  const capture=async row=>{
    const details={requestUrl:row.url,method:row.method,headers:row.headers,status:row.status,responseHeaders:row.responseHeaders,
      redirect:row.redirect,fromDiskCache:row.fromDiskCache,fromServiceWorker:row.fromServiceWorker,servedFromCache:!!row.servedFromCache};
    try{
      await until(()=>row.finished||row.failed,4500,'startup getFile completed');
      details.status=row.status;details.responseHeaders=row.responseHeaders;details.fromDiskCache=row.fromDiskCache;
      details.fromServiceWorker=row.fromServiceWorker;details.servedFromCache=!!row.servedFromCache;
      details.requestBody=await net.requestBody(row);details.raw=await net.body(row);
    }catch(e){details.captureError=e.message;}
    return details;
  };
  for(const row of startup)obs.startup.push(await capture(row));
  const check=proof=>{
    assert.equal(proof.requestUrl,entry.origin+read);assert.equal(proof.method,'POST');
    assert.deepEqual(JSON.parse(proof.requestBody),{path:privateFile});
    assert.equal(proof.redirect,false);assert.equal(proof.fromDiskCache,false);assert.equal(proof.fromServiceWorker,false);assert.equal(proof.servedFromCache,false);
    const payload=JSON.parse(proof.raw);
    if(expectMissing){
      assert.ok([202,404].includes(proof.status),`startup expected missing; got HTTP ${proof.status}`);
      assert.equal(payload?.code,404);assert.equal(typeof payload?.msg,'string');
    }else{
      assert.equal(proof.status,200);
      assert.deepEqual(payload,JSON.parse(readFileSync(disk)),'startup registry differs from disk');
    }
  };
  const complete=obs.startup.filter(p=>p.captureError===undefined);
  if(complete.length){obs.source='native-plugin-startup';for(const p of complete)check(p);}
  else{
    // No reload, registry seed, response mock, or network intervention: this is
    // a separate authoritative, read-only, same-origin wire witness only.
    net.phase('observational-getFile-before-actions');
    const response=await evalPage(page,`(async({read,privateFile})=>{
      const response=await fetch(read,{method:'POST',headers:{'Content-Type':'application/json'},credentials:'same-origin',cache:'no-store',redirect:'error',signal:AbortSignal.timeout(6000),body:JSON.stringify({path:privateFile})});
      return {status:response.status,url:response.url,redirected:response.redirected,raw:await response.text()};
    })(${JSON.stringify({read,privateFile})})`);
    const reads=net.reads('observational-getFile-before-actions');assert.equal(reads.length,1);
    obs.source='independent-direct-read-before-actions';obs.direct={browserResponse:response,wire:await capture(reads[0])};
    assert.equal(obs.direct.wire.captureError,undefined);
    assert.deepEqual(response,{status:obs.direct.wire.status,url:obs.direct.wire.requestUrl,redirected:false,raw:obs.direct.wire.raw});
    check(obs.direct.wire);
    assert.equal(net.writes('observational-getFile-before-actions').length,0);
    assert.deepEqual(net.external('observational-getFile-before-actions'),[]);
  }
}

async function clickAt(page,point,label){
  assert.ok(point,label);
  await page.call('Input.dispatchMouseEvent',{type:'mousePressed',...point,button:'left',buttons:1,clickCount:1});
  await page.call('Input.dispatchMouseEvent',{type:'mouseReleased',...point,button:'left',buttons:0,clickCount:1});
}
function redPng(){
  const crc=bytes=>{let state=0xffffffff;for(const b of bytes){state^=b;for(let i=0;i<8;i++)state=(state>>>1)^((state&1)?0xedb88320:0);}return (state^0xffffffff)>>>0;};
  const part=(id,bytes)=>{const payload=Buffer.concat([Buffer.from(id),bytes]),n=Buffer.alloc(4),check=Buffer.alloc(4);n.writeUInt32BE(bytes.length);check.writeUInt32BE(crc(payload));return Buffer.concat([n,payload,check]);};
  const ihdr=Buffer.alloc(13);ihdr.writeUInt32BE(8,0);ihdr.writeUInt32BE(8,4);ihdr[8]=8;ihdr[9]=2;
  const row=Buffer.from([0,...Array.from({length:8},()=>[235,24,40]).flat()]);
  return Buffer.concat([Buffer.from('89504e470d0a1a0a','hex'),part('IHDR',ihdr),part('IDAT',deflateSync(Buffer.concat(Array(8).fill(row)))),part('IEND',Buffer.alloc(0))]);
}
async function exerciseIndex(page,entry,net,browser){
  net.phase('typst-document-idle');
  const downloads='/fixture/downloads';make(downloads);const events=[],chooser=[];
  const file='/fixture/red.png';writeFileSync(file,redPng(),{flag:'wx'});const originalHash=fileHash(file);
  browser.on(({method,params})=>{if(method.startsWith('Browser.download'))events.push({method,...params});});
  page.on(({method,params})=>{if(method==='Page.fileChooserOpened')chooser.push(params);});
  await page.call('Page.enable');await page.call('Page.setInterceptFileChooserDialog',{enabled:true});
  await browser.call('Browser.setDownloadBehavior',{behavior:'allowAndName',downloadPath:downloads,eventsEnabled:true});
  const workerIds=async()=>((await browser.call('Target.getTargets')).targetInfos).filter(x=>x.type==='worker'&&x.url.endsWith('/typst-worker.mjs')).map(x=>x.targetId).sort();
  const probe=async expression=>evalPage(page,`(()=>{
    const dialog=document.querySelector('[data-typst-document]');
    const el=key=>dialog?.querySelector('[data-typst-document-'+key+']');
    const point=n=>{if(!n?.getClientRects().length)return null;n.scrollIntoView({block:'nearest'});const r=n.getBoundingClientRect(),x=Math.floor(r.x+r.width/2),y=Math.floor(r.y+r.height/2);return n.contains(document.elementFromPoint(x,y))?{x,y}:null;};
    const toolbar=()=>[...document.querySelectorAll('[title],[aria-label]')].find(n=>[n.getAttribute('aria-label'),n.getAttribute('title')].some(x=>x==='Typst 文档工作副本 · Document working copy')&&point(n));
    return ${expression};
  })()`);
  const click=async key=>await clickAt(page,await until(()=>probe(`point(el(${JSON.stringify(key)}))`),7000,key),key);
  const state=()=>probe("({status:el('compile-status')?.textContent,png:!el('png')?.disabled,pdf:!el('pdf')?.disabled,release:!el('release-compiler')?.disabled,source:el('source')?.value,deps:el('dependencies')?.textContent,visibility:document.visibilityState})");
  const ready=async(key)=>await until(async()=>{const s=await state();return s[key]&&s;},90000,`real ${key} result`);
  await clickAt(page,await until(()=>probe('point(toolbar())'),13000,'native work copy toolbar'),'native work copy entry');
  const source='#set page(width:128pt,height:72pt,margin:8pt)\nRecovered 中文\n#image("red.png",width:10pt)\n';
  await click('source');await page.call('Input.insertText',{text:source});assert.equal((await state()).source,source);
  await click('dependencies-open');
  const selected=await until(()=>chooser[0],7000,'native dependency chooser');assert.equal(selected.mode,'selectMultiple');
  await page.call('DOM.setFileInputFiles',{backendNodeId:selected.backendNodeId,files:[file]});
  await until(async()=>{const s=await state();return s.deps?.includes('red.png')&&s;},9000,'dependency filename in selection');
  const base=await workerIds();entry.baseWorkers=base.length;entry.workerTargets={baseline:base};
  await click('raster');const firstReady=await ready('png');const readyAt=performance.now();
  const newWorker=async excluding=>await until(async()=>{const ids=(await workerIds()).filter(x=>!base.includes(x)&&!excluding.includes(x));return ids.length===1&&ids[0];},6000,'native Worker target');
  const first=await newWorker([]);entry.workerTargets.initial=first;entry.firstRasterReady=firstReady;
  const baseline=()=>until(async()=>JSON.stringify(await workerIds())===JSON.stringify(base),42000,'real isolated compiler target removed');
  await baseline();entry.idleObservedMs=Math.round(performance.now()-readyAt);entry.workerTargets.afterIdle=await workerIds();assert.deepEqual(entry.workerTargets.afterIdle,base);
  let current=await state();assert.equal(current.png,true);assert.equal(current.release,true);assert.equal(current.visibility,'visible');
  entry.afterIdle=current;
  await click('png');const begin=await until(()=>events.find(x=>x.method==='Browser.downloadWillBegin'),9000,'post-eviction PNG download');
  const end=await until(()=>events.find(x=>x.guid===begin.guid&&['completed','canceled'].includes(x.state)),12000,'post-eviction download completes');assert.equal(end.state,'completed');
  assert.match(begin.guid,/^[a-f\d-]{36}$/i);
  const png=readFileSync(`${downloads}/${begin.guid}`);assert.ok(png.length>33);assert.equal(png.subarray(0,8).toString('hex'),'89504e470d0a1a0a');assert.equal(png.toString('ascii',12,16),'IHDR');assert.equal(png.readUInt32BE(16),256);assert.equal(png.readUInt32BE(20),144);
  entry.png={guid:begin.guid,sha256:hash(png),bytes:png.length,size:[256,144],download:{begin,end}};
  assert.deepEqual(await workerIds(),base,'cached download should not rebuild the compiler');
  writeFileSync('/fixture/recovered.png',png,{flag:'wx',mode:0o644});
  await click('raster');await ready('png');const second=await newWorker([first]);entry.workerTargets.afterRasterRebuild=second;
  await click('release-compiler');await baseline();current=await state();assert.match(current.status,/已释放编译内存/);
  assert.equal(current.png,false);assert.equal(current.release,false);assert.equal(current.source,source);assert.match(current.deps,/red.png/);
  await click('compile');const pdf=await ready('pdf');const third=await newWorker([first,second]);entry.workerTargets.afterPdfRebuild=third;
  assert.equal(pdf.source,source);assert.match(pdf.deps,/red.png/);assert.match(pdf.status,/完整文档 PDF 已生成/);
  entry.restartedDistinctWorkers=new Set([first,second,third]).size;assert.equal(entry.restartedDistinctWorkers,3);
  await click('close');await click('discard');await until(()=>probe('dialog===null'),7000,'closed draft');await baseline();
  assert.equal(fileHash(file),originalHash);assert.equal(chooser.length,1);
  assert.deepEqual(net.external('typst-document-idle'),[]);assert.equal(net.writes('typst-document-idle').length,0);
}
async function safeQuit(page,net,entry,handle){
    net.phase('safeQuit');
    await evalPage(page,"document.querySelector('#barMainMenu').click()");
    await until(()=>evalPage(page,`Boolean(document.querySelector('#commonMenu button[data-id="safeQuit"]'))`),6000,'native Safe Quit menu');
    assert.equal(await evalPage(page,`(()=>{const button=document.querySelector('#commonMenu button[data-id="safeQuit"]');if(!button)return false;setTimeout(()=>button.click(),50);return true;})()`),true);
    entry.quit='native Safe Quit';
    assert.deepEqual(await finish(handle,20000),{code:0,signal:null},'native Electron quit');
    await until(()=>appProcesses().length===0,10000,'native Electron + kernel no longer running');
}

async function boot(number){
  const flags=['--disable-setuid-sandbox','--disable-gpu','--ozone-platform=x11','--remote-debugging-port=39224'];
  const handle=child(`${root}/siyuan`,flags);
  const entry={number,flags,process:handle.status};report.boots.push(entry);
  let page,net,browser;
  try{
    const desktop=await until(async()=>{
      alive(handle);
      try{const version=await httpJson(`${dbg}/json/version`);const rows=await httpJson(`${dbg}/json/list`);
        const targets=rows.filter(t=>t.type==='page'&&/^https?:\/\/127\.0\.0\.1:\d+\/stage\/build\/app\//.test(t.url));
        entry.lastTargets=rows.filter(t=>t.type==='page').map(t=>t.url);
        return targets.length===1&&{version,target:targets[0]};}catch{return false;}
    },35000,'stock Electron loopback target');
    entry.userAgent=desktop.version['User-Agent'];assert.match(entry.userAgent,/SiYuan\/3\.8\.12 .* Electron\/44\.11\.5/);
    entry.origin=new URL(desktop.target.url).origin;
    page=await cdp(desktop.target.webSocketDebuggerUrl);
    browser=await cdp(desktop.version.webSocketDebuggerUrl);
    // Observe immediately when the native editor target becomes discoverable,
    // before waiting on host or plugin readiness. No request/response is modified.
    net=observeNetwork(page,entry);await net.enable();
    entry.console=[];
    page.on(({method,params})=>{
      if(method==='Runtime.consoleAPICalled'&&['error','warning','warn'].includes(params.type))entry.console.push(params.args.map(x=>x.description??x.value??x.type));
      if(method==='Runtime.exceptionThrown')entry.console.push(params.exceptionDetails.exception?.description??params.exceptionDetails.text);
    });
    await page.call('Runtime.enable');
    await until(()=>evalPage(page,`location.origin===${JSON.stringify(entry.origin)}&&window.siyuan?.isReady===true&&typeof window.openFileByURL==='function'&&window.__typstNextRenderMode?.get()==='katex-first'`),23000,'stock editor and pinned plugin ready');
    await observeBeforeActions(page,net,entry,true);
    net.phase('verify-stock-and-served-assets');
    assert.equal(await pageApi(page,'/api/system/version'),'3.8.12');
    assert.equal((await pageApi(page,'/api/system/getWorkspaceInfo',{})).workspaceDir,workspace);
    const kp=appProcesses().filter(p=>p.exe===kernelExe);assert.equal(kp.length,1);entry.kernelPid=kp[0].pid;
    assert.notEqual(entry.kernelPid,report.seed.process.pid);
    entry.processUids=Object.fromEntries([handle.proc.pid,entry.kernelPid].map(pid=>[pid,readFileSync(`/proc/${pid}/status`,'utf8').match(/^Uid:\s+(\d+)\s+(\d+)\s+(\d+)\s+(\d+)$/m)?.slice(1)]));
    for(const uids of Object.values(entry.processUids))assert.deepEqual(uids,Array(4).fill(process.env.EXPECT_UID));
    entry.served={};
    for(const name of ['index.js','typst-worker.mjs']){
      const path=`/plugins/${plugin}/${name}`;
      entry.served[name]=await evalPage(page,`(async(path)=>{const r=await fetch(path,{cache:'no-store',redirect:'error'});return {status:r.status,same:r.url===location.origin+path,sha256:Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',await r.arrayBuffer())),b=>b.toString(16).padStart(2,'0')).join('')};})(${JSON.stringify(path)})`);
      assert.deepEqual(entry.served[name],{status:200,same:true,sha256:pins[name]});
    }
    await exerciseIndex(page,entry,net,browser);
    await safeQuit(page,net,entry,handle);
    entry.documentHashes={};
    for(const [label,d] of Object.entries(report.seed.docs)){
      entry.documentHashes[label]=fileHash(d.filename);assert.equal(entry.documentHashes[label],d.sha256);
    }
  }catch(e){
    if(page&&net&&!entry.quit&&!handle.status.exit)try{await safeQuit(page,net,entry,handle);}catch(q){report.errors.push(`Safe Quit on failure: ${q.message}`);}
    throw e;
  }finally{net?.summarize();page?.close();browser?.close();}
}

try{
  guard(); await prepare(); await boot(1);
  const entry=report.boots[0];
  assert.ok(entry.workers.some(x=>x.networkEnabled));
  assert.deepEqual(entry.workerInstrumentationErrors,[]);
  assert.equal(entry.network.filter(row=>new URL(row.url).pathname===upload).length,0);
  assert.deepEqual(entry.network.filter(row=>/^(https?|wss?):/.test(row.url)&&!fixtureHosts.has(new URL(row.url).hostname)),[]);
  assert.ok(!existsSync(disk));
  report.passed=true;
}catch(e){report.errors.push(e.stack??String(e));process.exitCode=1;}
finally{
  for(const h of owned)if(h.proc.pid&&!h.status.exit){
    h.status.cleanup='SIGTERM to owned child only';
    h.proc.kill('SIGTERM');
    if(!await finish(h,10000)){
      report.passed=false;report.errors.push(`owned child ${h.proc.pid} did not stop on SIGTERM`);process.exitCode=1;
    }
  }
  try{await until(()=>appProcesses().length===0,6000,'cleanup all app processes');}catch(e){report.passed=false;report.errors.push(e.message);process.exitCode=1;}
  report.remainingAppProcesses=appProcesses();
  writeFileSync('/fixture/report.json',JSON.stringify(report,null,2)+'\n',{flag:'wx'});
  if(!report.passed)console.error(report.errors);
  else console.log('E5-03 stock Linux isolated document Worker lifecycle PASS');
}
