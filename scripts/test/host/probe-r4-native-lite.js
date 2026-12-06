// Frozen Web R4 Lite observation. The Windows launcher provides a new owned workspace and its sole CDP page.
(async () => {
  const fs=await import('node:fs'), path=await import('node:path');
  const {createHash,randomBytes}=await import('node:crypto');
  const [origin,debug,ws,bundle,variant,manifestBundle]=process.argv.slice(2);
  if(!['r174-control','r175-fixed'].includes(variant)) throw Error('Unsupported Lite variant');
  const run=path.dirname(ws), sha=bytes=>createHash('sha256').update(bytes).digest('hex');
  const require=(ok,msg)=>{if(!ok) throw Error(msg);};
  require([origin,debug].every(x=>/^http:\/\/127\.0\.0\.1:\d+$/.test(x)) &&
    path.resolve(ws)===path.join(process.cwd(),'ws') && /^r4-native-lite-[a-zA-Z0-9_-]+$/.test(path.basename(run)), 'Not an owned fixture process');
  const text=fs.readFileSync(bundle,'utf8');
  require(sha(fs.readFileSync(bundle))===manifestBundle,'Local debugger anchor bundle mismatch');
  const idOK=s=>typeof s==='string' && /^\d{14}-[a-z0-9]{7}$/.test(s);
  const report={variant,origin,debug,hostBundle:{file:path.basename(bundle),sha256:sha(fs.readFileSync(bundle))},fixtures:{},direct:[],wire:[],traces:[],output:{}};
  const emit=(kind,item)=>fs.appendFileSync(path.join(run,'wire.jsonl'),JSON.stringify({kind,...item})+'\n');
  const sleep=t=>new Promise(r=>setTimeout(r,t));
  async function until(fn,msg,timeout=14000) {
    const end=Date.now()+timeout;
    do {const value=await fn();if(value)return value;await sleep(120);} while(Date.now()<end);
    throw Error('Timed out: '+msg);
  }
  let phase='seed', notebook, sealed=false, socket, next=0, breakpoint;
  async function api(route,payload,retryIndex=false) {
    require(!sealed,'No direct kernel calls after seed');
    if(route==='/api/filetree/createDocWithMd') require(payload.notebook===notebook && idOK(notebook),'Bad notebook');
    const response=await fetch(origin+route,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(payload),redirect:'error',signal:AbortSignal.timeout(8000)});
    const data=await response.json(), row={phase,route,payload,status:response.status,response:data};
    report.direct.push(row);emit('direct',row);
    if(retryIndex && data.data?.reason==='indexUnavailable') return null;
    require(response.ok && data.code===0,route+' failed');return data.data;
  }
  const pending=new Map(), requests=new Map(), collecting=new Set();
  function send(method,params={}) {
    return new Promise((resolve,reject)=>{
      const id=++next, timer=setTimeout(()=>{pending.delete(id);reject(Error('CDP '+method+' timed out'));},12000);
      pending.set(id,{timer,resolve,reject});socket.send(JSON.stringify({id,method,params}));
    });
  }
  async function evalPage(expression) {
    const out=await send('Runtime.evaluate',{expression,returnByValue:true,awaitPromise:true});
    require(!out.exceptionDetails,out.exceptionDetails?.exception?.description||out.exceptionDetails?.text);return out.result.value;
  }
  function onMessage(event) {
    const m=JSON.parse(event.data), p=m.params;
    if(m.id) {const call=pending.get(m.id);if(call){pending.delete(m.id);clearTimeout(call.timer);if(m.error)call.reject(Error(m.error.message));else call.resolve(m.result);}return;}
    if(m.method==='Runtime.consoleAPICalled' && p.args[0]?.value==='__r4_context__') {
      const r={phase,observed:JSON.parse(p.args[1].value),stack:p.stackTrace?.callFrames?.slice(0,5)};
      report.traces.push(r);emit('registry-context',r);
    } else if(m.method==='Debugger.breakpointResolved' && p.breakpointId===breakpoint?.id) {
      breakpoint.resolved.push(p.location);
    } else if(m.method==='Debugger.paused') {
      emit('unexpected-debugger-pause',{phase,reason:p.reason});send('Debugger.resume').catch(()=>{});
    } else if(m.method==='Network.requestWillBeSent' && p.request.url.startsWith(origin+'/api/')) {
      const row={phase,id:p.requestId,route:new URL(p.request.url).pathname,payload:p.request.postData,method:p.request.method};
      requests.set(row.id,row);report.wire.push(row);emit('request',row);
    } else if(m.method==='Network.responseReceived' && requests.has(p.requestId)) {
      const row=requests.get(p.requestId);row.http=p.response.status;emit('http',{phase:row.phase,id:row.id,http:row.http});
    } else if(m.method==='Network.loadingFinished' && requests.has(p.requestId)) {
      const row=requests.get(p.requestId);row.finished=true;
      if(/getDoc|searchEmbedBlock|migrateLegacyMindmaps|getBlockAttrs/.test(row.route)) {
        const job=send('Network.getResponseBody',{requestId:row.id}).then(r=>{row.response=r.body;}).catch(e=>{row.bodyError=e.message;}).finally(()=>{emit('response',{phase:row.phase,id:row.id,response:row.response,bodyError:row.bodyError});collecting.delete(job);});
        collecting.add(job);
      }
    }
  }
  async function configureBreakpoint(url,owned) {
    const anchor=[...text.matchAll(/for\(const ([\w$]+) of [\w$]+\)try\{if\(\1\.renderer\.canRender\(([\w$]+)\)\)/g)];
    require(anchor.length===1,'Expected unique R174 registry canRender anchor');
    const rendererVar=anchor[0][1], contextVar=anchor[0][2], marker=anchor[0][0];
    const begin=text.indexOf(marker), position=begin+marker.indexOf('if(');
    require(begin!==-1 && begin===text.lastIndexOf(marker),'Ambiguous minified host registry anchor');
    const lineNumber=text.slice(0,position).split('\n').length-1, columnNumber=position-text.lastIndexOf('\n',position)-1;
    // False condition is a CDP logpoint: observe the host's existing argument without replacing renderer or context.
    const condition=`(()=>{try{const ctx=${contextVar},e=ctx.element;if(!${JSON.stringify(owned)}.includes(ctx.source))return false;const roots=[];for(let n=e.parentElement;n;n=n.parentElement){if(n.classList.contains('protyle')||n.matches('.table__cell-editor,.av__richtext-host,.protyle-title__rich'))roots.push({id:n.getAttribute('data-node-id'),cls:n.className,attrs:Object.fromEntries(Array.from(n.attributes).filter(a=>a.name.startsWith('custom-')).map(a=>[a.name,a.value]))});}console.debug('__r4_context__',JSON.stringify({source:ctx.source,isBlock:ctx.isBlock,surface:ctx.surface,rootID:ctx.rootID,docMode:ctx.docMode,docAttributes:ctx.docAttributes,isConnected:ctx.isConnected,roots,formulaHTML:e.outerHTML,rendererID:${rendererVar}.id}));}catch(e){}return false;})()`;
    const result=await send('Debugger.setBreakpointByUrl',{lineNumber,columnNumber,url,condition});
    breakpoint=report.logpoint={id:result.breakpointId,resolved:result.locations,url,lineNumber,columnNumber,anchor:marker,condition};
  }


  const specs={title:{surface:'doc-title',selector:'.protyle-title__rich', plain:'a+17',raw:String.raw`\traw{#rect(width: 43pt, height: 17pt, fill: red, stroke: none)}`,size:[43,17]},
    table:{surface:'table-cell',selector:'.table__cell-editor',plain:'b+23',raw:String.raw`\traw{#rect(width: 47pt, height: 19pt, fill: red, stroke: none)}`,size:[47,19]},
    av:{surface:'table-cell',selector:'.av__richtext-host',plain:'c+31',raw:String.raw`\traw{#rect(width: 53pt, height: 21pt, fill: red, stroke: none)}`,size:[53,21]}};
  const escapeAttr=s=>s.replaceAll('&','&amp;').replaceAll('"','&quot;').replaceAll('<','&lt;').replaceAll('>','&gt;');
  const richBlockDOM=(label,{plain,raw})=>`<div data-type="NodeParagraph"><div contenteditable="true">${label} before <span data-type="inline-math" data-subtype="math" data-content="${escapeAttr(plain)}" contenteditable="false" class="render-node"></span> between <span data-type="inline-math" data-subtype="math" data-content="${escapeAttr(raw)}" contenteditable="false" class="render-node"></span> after.</div></div>`;
  async function fixture(label,mode) {
    const {plain,raw}=specs.table;
    const markdown=`Owned ordinary Lite ${label} body.\n\n| Lite column | Control |\n| --- | --- |\n| Table before $${plain}$ between $${raw}$ after. | Table sibling. |\n\nNative fixture end.`;
    const x=await until(()=>api('/api/filetree/createDocWithMd',{notebook,path:'/R4-Lite-'+label,markdown,withMath:true},true),'fixture creation');
    const id=typeof x==='string'?x:x.id;require(idOK(id),'Invalid fixture root');
    const sy=path.join(ws,'data',notebook,id+'.sy'), attrs={'custom-r4-fixture':label,['custom-'+mode+'math']:'1'};
    await api('/api/attr/setBlockAttrs',{id,attrs});
    const before=await api('/api/block/getDocTitle',{id,notebook});
    require(before.format==='plain'&&before.revision,'Unexpected initial fixture title');
    const blockDOM=richBlockDOM('Title '+label,specs.title);
    await api('/api/transactions',{app:'r4-lite-seed',session:'r4-lite-seed',reqId:Date.now(),transactions:[{doOperations:[{action:'setDocTitle',id,data:{blockDOM,expectedRevision:before.revision}}]}]});
    const title=await api('/api/block/getDocTitle',{id,notebook});
    require(title.format==='inline-ast'&&title.revision!==before.revision&&[specs.title.plain,specs.title.raw].every(x=>title.blockDOM.includes(x.replaceAll('"','&quot;'))),'Persisted rich title readback failed');
    const tree=await until(()=>{try{const t=JSON.parse(fs.readFileSync(sy,'utf8'));return t.ID===id && t.Children?.length && Object.entries(attrs).every(([k,v])=>t.Properties?.[k]===v) && JSON.stringify(t).includes(specs.title.plain) && t;}catch{return null;}},'rich title/table persisted tree and fixture attrs');
    const table=tree.Children.filter(x=>x.Type==='NodeTable');
    require(table.length===1 && idOK(table[0].ID) && [plain,raw].every(s=>JSON.stringify(table[0]).includes(s.replaceAll('\\','\\\\'))),'Unexpected Table AST');
    const f={label,id,notebook,mode,attrs,sy,markdown,title,tree,tableID:table[0].ID,shaBefore:sha(fs.readFileSync(sy))};report.fixtures[label]=f;return f;
  }
  const newID=()=>new Date().toISOString().slice(0,19).replace(/\D/g,'')+'-'+randomBytes(7).toString('hex').slice(0,7);
  async function seedAV(f) {
    const avID=newID(),carrierID=newID(),keyID=newID(),itemID=newID();
    require([f.id,avID,carrierID,keyID,itemID].every(idOK),'Invalid owned AV seeding IDs');
    const dom=`<div class="av" data-node-id="${carrierID}" data-av-id="${avID}" data-type="NodeAttributeView" data-av-type="table"><div spellcheck="true"></div><div class="protyle-attr" contenteditable="false"></div></div>`;
    await api('/api/block/appendBlock',{parentID:f.id,dataType:'dom',data:dom});
    const tree=await until(()=>{const t=JSON.parse(fs.readFileSync(f.sy,'utf8'));return t.Children.some(c=>c.Type==='NodeAttributeView'&&c.ID===carrierID)&&t;},'AV carrier persisted');
    await api('/api/av/renderAttributeView',{id:avID,blockID:carrierID,initialLayout:'table',createIfNotExist:true});
    const av=(await api('/api/av/getAttributeView',{id:avID,blockID:carrierID})).av;
    const primary=av?.keyValues?.find(v=>v.key?.type==='block')?.key.id;
    require(idOK(primary),'AV primary key absent');
    await api('/api/av/addAttributeViewKey',{avID,blockID:carrierID,keyID,keyName:'Rich fixture text',keyType:'text',keyIcon:'',previousKeyID:primary});
    const {plain,raw}=specs.av, source=`AV before $${plain}$ between $${raw}$ after.`;
    await api('/api/av/appendAttributeViewDetachedBlocksWithValues',{avID,blocksValues:[[
      {keyID:primary,blockID:itemID,type:'block',block:{content:'Lite fixture record'}},
      {keyID,type:'text',text:{content:'AV before '+plain+' between '+raw+' after.',rich:{spec:1,format:'kramdown',content:source}}}
    ]]});
    const readback=(await api('/api/av/getAttributeView',{id:avID,blockID:carrierID})).av;
    const stored=readback?.keyValues?.find(x=>x.key.id===keyID)?.values?.find(v=>v.text?.rich)?.text.rich;
    const canonical=richBlockDOM('AV',specs.av).replace(/^<div data-type="NodeParagraph"><div contenteditable="true">|<\/div><\/div>$/g,'');
    require(stored?.spec===1 && stored.format==='kramdown' && (stored.content===source || stored.content===canonical),'Missing canonical rich AV source readback');
    const locs=[path.join(ws,'data','storage','av',avID+'.json'),path.join(ws,'data',notebook,'storage','av',avID+'.json')];
    const file=await until(()=>locs.find(x=>fs.existsSync(x)),'owned AV persisted file');
    f.tree=tree;f.shaBefore=sha(fs.readFileSync(f.sy));
    f.av={avID,carrierID,keyID,itemID,source,file,shaBefore:sha(fs.readFileSync(file)),readback};
  }
  function readLite(rootID,spec) {
    const visible=e=>e?.checkVisibility({checkOpacity:true,checkVisibilityCSS:true}) && e.getBoundingClientRect().width>0 && e.getBoundingClientRect().height>0;
    const root=[...document.querySelectorAll(`.protyle[data-node-id="${rootID}"]`)].find(e=>visible(e)&&!e.closest('[data-protyle-lite-render="safe"]'));
    const host=(spec.selector==='.av__richtext-host'?document:root)?.querySelector(spec.selector);
    if(!root||!visible(host))return null;
    const rows=[];
    for(const source of [spec.plain,spec.raw]){
      const es=[...host.querySelectorAll('[data-subtype="math"]')].filter(e=>e.dataset.content===source);
      if(es.length!==1)return null;
      const e=es[0], svg=e.querySelector('[data-typst-preview]')?.shadowRoot?.querySelector('svg'),katex=e.querySelector('.katex-html');
      const leaves=[...(katex?.querySelectorAll('span')||[])].filter(x=>!x.children.length&&x.textContent.trim()).map(x=>{
        const style=getComputedStyle(x), r=x.getBoundingClientRect(), match=style.color.match(/^rgba\([^,]+,[^,]+,[^,]+,\s*([\d.]+)\)$/);
        return {text:x.textContent,color:style.color,alpha:match?Number(match[1]):/^rgb\(/.test(style.color)?1:0,rect:[r.width,r.height]};
      });
      const hasSvg=visible(svg),hasKatex=visible(katex)&&leaves.length>0;
      if(!hasSvg&&!hasKatex)return null;
      const katexInkVisible=hasKatex&&leaves.some(x=>x.alpha>0&&x.rect.every(v=>v>0));
      const rect=hasSvg?svg.getBBox():katex.getBoundingClientRect();
      if(rect.width<=0||rect.height<=0)return null;
      rows.push({source,engine:hasSvg?'typst':'katex',ink:[rect.width,rect.height],svgViewBox:svg?.getAttribute('viewBox')??null,
        glyphs:leaves,katexInkVisible,formulaHTML:e.outerHTML});
    }
    return {rootID,hostClass:host.className,hostSafe:host.dataset.protyleLiteRender||null,focused:host.contains(document.activeElement),
      rootAttrs:Object.fromEntries([...root.attributes].filter(a=>a.name.startsWith('custom-')).map(a=>[a.name,a.value])),rows};
  }
  function hitPoint(rootID,selector) {
    const root=[...document.querySelectorAll(`.protyle[data-node-id="${rootID}"]`)].find(e=>e.checkVisibility({checkOpacity:true,checkVisibilityCSS:true})&&!e.closest('[data-protyle-lite-render="safe"]'));
    const el=root?.querySelector(selector);
    if(!el)return null;
    const r=el.getBoundingClientRect(),y=r.top+Math.min(13,r.height/2),x=r.left+Math.min(10,r.width/2);
    const top=document.elementFromPoint(x,y);
    return r.width>0&&r.height>0&&top&&el.contains(top)?{x,y,html:el.outerHTML.slice(0,500),top:top.outerHTML.slice(0,250)}:null;
  }
  async function click(f,selector,count=1) {
    const hit=await until(()=>evalPage(`(${hitPoint})(${JSON.stringify(f.id)},${JSON.stringify(selector)})`),'native hit '+selector,5000);
    report.inputs??=[];report.inputs.push({phase,selector,count,...hit});emit('input',report.inputs.at(-1));
    const xy={x:hit.x,y:hit.y}; await send('Input.dispatchMouseEvent',{...xy,type:'mouseMoved'});
    for(let n=1;n<=count;n++) {
      await send('Input.dispatchMouseEvent',{...xy,type:'mousePressed',button:'left',buttons:1,clickCount:n});
      await send('Input.dispatchMouseEvent',{...xy,type:'mouseReleased',button:'left',buttons:0,clickCount:n});
    }
  }
  function observeClicks(){
    const e=[];for(const kind of ['click','dblclick'])document.addEventListener(kind,v=>{if(v.isTrusted&&v.target instanceof Element)e.push({kind,trusted:v.isTrusted,tag:v.target.tagName,cell:!!v.target.closest('td,th'),title:!!v.target.closest('.protyle-title__rich'),av:!!v.target.closest('.av__cell'),rootID:v.target.closest('.protyle[data-node-id]')?.dataset.nodeId||null});},true);
    window.__r4LiteClicks=e;
  }
  async function test(f,name,action) {
    phase=`${f.label}-${name}`;
    const out={phase,opened:false};report.output[phase]=out;
    try{await action(out);out.opened=true;}
    catch(error){out.failure=error.stack;console.error(phase,error.message);}
    return out;
  }
  async function capture(f,name,out) {
    const spec=specs[name],expr=`(${readLite})(${JSON.stringify(f.id)},${JSON.stringify(spec)})`;
    await until(()=>evalPage(expr),'real visible '+name+' SVG/KaTeX',13000);
    await evalPage('new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(()=>r(true))))');
    out.paint=await evalPage(expr);
    require(out.paint?.hostSafe==='safe'&&out.paint.focused,'Not in the real focused Lite editing surface');
    require(out.paint.rows[1].engine==='typst'&&JSON.stringify(out.paint.rows[1].ink)===JSON.stringify(spec.size),'Explicit raw geometry mismatch');
    const at=report.traces.filter(t=>t.phase===phase&&t.observed.surface===spec.surface&&t.observed.rendererID?.includes('typst')&&t.observed.roots.some(x=>x.cls.includes(spec.selector.slice(1))));
    out.contexts=[spec.plain,spec.raw].map(source=>at.find(t=>t.observed.source===source)?.observed??null);
    require(out.contexts[1],'No passive Lite explicit-raw canRender context');
    out.plainContextObserved=Boolean(out.contexts[0]);
    out.contextCorrect=out.contexts.every(t=>t?.rootID===f.id&&t.docMode==='editable'&&t.isConnected&&Object.entries(f.attrs).every(([k,v])=>t.docAttributes?.[k]===v));
    const desired=f.mode;
    out.engineCorrect=out.paint.rows[0].engine===desired&&(desired!=='katex'||out.paint.rows[0].katexInkVisible);
    out.first={expectedRootID:f.id,expectedDocAttributes:f.attrs,expectedPlainEngine:desired};
  }
  try {
    const host=await api('/api/system/getWorkspaceInfo',{});
    require(path.resolve(host.workspaceDir).toLowerCase()===path.resolve(ws).toLowerCase() && await api('/api/system/version',{})==='3.8.10','Wrong host/workspace');
    require((await api('/api/notebook/lsNotebooks',{})).notebooks.length===0,'Nonempty workspace');
    notebook=(await api('/api/notebook/createNotebook',{name:'R4 disposable ordinary Lite routes'})).notebook.id;
    require(idOK(notebook),'Bad fresh notebook');
    const docs=[await fixture('A','typst'),await fixture('B','katex')];
    for(const f of docs) {try{await seedAV(f);}catch(e){f.avSeedFailure=e.stack;console.error('AV seed '+f.label,e.message);f.shaBefore=sha(fs.readFileSync(f.sy));}}
    const seedCalls=report.direct.length;sealed=true;
    const targets=await (await fetch(debug+'/json/list',{redirect:'error',signal:AbortSignal.timeout(8000)})).json();
    const page=targets.filter(t=>t.type==='page');require(page.length===1 && page[0].url==='about:blank','Not sole owned page');
    const url=new URL(page[0].webSocketDebuggerUrl);require(url.protocol==='ws:'&&url.host===new URL(debug).host&&url.pathname==='/devtools/page/'+page[0].id,'Bad CDP endpoint');
    socket=new WebSocket(url.href);await new Promise((r,j)=>{socket.addEventListener('open',r,{once:true});socket.addEventListener('error',j,{once:true});});
    socket.addEventListener('message',onMessage);
    await send('Runtime.enable');await send('Page.enable');await send('Network.enable',{maxPostDataSize:1048576,maxTotalBufferSize:16777216,maxResourceBufferSize:4194304});await send('Debugger.enable');
    await configureBreakpoint(origin+'/stage/build/desktop/'+path.basename(bundle),Object.values(specs).flatMap(x=>[x.plain,x.raw]));
    await send('Page.addScriptToEvaluateOnNewDocument',{source:`(${observeClicks})()`});
    phase='boot';await send('Page.navigate',{url:origin+'/stage/build/desktop/'});
    await until(()=>evalPage(`location.origin===${JSON.stringify(origin)} && typeof window.openFileByURL==='function' && !!window.siyuan?.layout?.centerLayout?.children && typeof window.__typstNextRenderMode?.get==='function'`),'native layout/plugin ready',20000);
    for(const f of docs) {
      await test(f,'title',async out=>{
        require(await evalPage(`window.openFileByURL('siyuan://blocks/${f.id}')`),'Native open rejected owned document');
        const start=await evalPage('window.__r4LiteClicks.length');
        await click(f,'.protyle-title__rich [contenteditable="true"]');
        out.trusted=(await evalPage(`window.__r4LiteClicks.slice(${start})`)).find(x=>x.trusted&&x.title);
        require(out.trusted,'No trusted rich title click');
        await capture(f,'title',out);
      });
      await test(f,'table',async out=>{
        const start=await evalPage('window.__r4LiteClicks.length');
        await click(f,`[data-node-id="${f.tableID}"] tbody tr:first-child td:first-child`);
        out.trusted=(await evalPage(`window.__r4LiteClicks.slice(${start})`)).find(x=>x.trusted&&x.cell);
        require(out.trusted,'No trusted native table cell click');
        await capture(f,'table',out);
      });
      await test(f,'av',async out=>{
        require(f.av,'Owned AV seed unavailable');
        const start=await evalPage('window.__r4LiteClicks.length');
        await click(f,`[data-node-id="${f.av.carrierID}"] .av__row[data-id="${f.av.itemID}"] .av__cell[data-col-id="${f.av.keyID}"][data-dtype="text"]:not(.av__cell--header)`);
        out.trusted=(await evalPage(`window.__r4LiteClicks.slice(${start})`)).find(x=>x.trusted&&x.av);
        require(out.trusted,'No trusted ordinary AV data cell click');
        await capture(f,'av',out);
      });
      if(await evalPage("!!document.querySelector('.av__richtext-host')")) {
        await send('Input.dispatchKeyEvent',{type:'rawKeyDown',key:'Escape',code:'Escape',windowsVirtualKeyCode:27});
        await send('Input.dispatchKeyEvent',{type:'keyUp',key:'Escape',code:'Escape',windowsVirtualKeyCode:27});
        try{await until(()=>evalPage("!document.querySelector('.av__richtext-host')"),'AV editor cleanly closed',3000);}catch(e){report.teardownAV=e.message;}
      }
    }
    phase='verify';await Promise.allSettled([...collecting]);
    report.seal={seedCalls,postSeedCalls:report.direct.slice(seedCalls),noops:[],browserNoteWrites:[]};
    for(const w of report.wire) {
      if(w.route==='/api/block/migrateLegacyMindmaps') {
        const r=JSON.parse(w.response||'null');
        if(r?.code===0&&r.data?.converted===0&&r.data?.blocks?.length===0)report.seal.noops.push(w);else report.seal.browserNoteWrites.push(w);
      } else if(/^\/api\/(?:file|filetree|block|attr|notebook|av)\/(?:put|remove|update|insert|append|prepend|move|create|set|rename|delete)|^\/api\/transactions(?:$|\/(?:undo|redo)$)/.test(w.route)) report.seal.browserNoteWrites.push(w);
    }
    for(const f of docs){f.shaAfter=sha(fs.readFileSync(f.sy));f.bytesUnchanged=f.shaAfter===f.shaBefore;if(f.av){f.av.shaAfter=sha(fs.readFileSync(f.av.file));f.av.bytesUnchanged=f.av.shaAfter===f.av.shaBefore;}}
    require(docs.every(f=>f.bytesUnchanged&&(!f.av||f.av.bytesUnchanged))&&!report.seal.postSeedCalls.length&&!report.seal.browserNoteWrites.length,'Fixture changed after seed');
    report.coverage={title:docs.every(f=>report.output[f.label+'-title'].opened),table:docs.every(f=>report.output[f.label+'-table'].opened),av:docs.every(f=>report.output[f.label+'-av'].opened)};
    report.pass=report.coverage.title&&report.coverage.table&&(variant!=='r175-fixed'||Object.values(report.output).every(x=>x.contextCorrect&&x.engineCorrect));
  } catch(e) {report.pass=false;report.failure=e.stack;console.error(e.stack);}
  finally {
    await Promise.allSettled([...collecting]);if(socket)socket.close();
    fs.writeFileSync(path.join(run,'result.json'),JSON.stringify(report,null,2)+'\n');
    if(!report.pass)process.exitCode=1;
  }
})().catch(e=>{console.error(e);process.exitCode=1;});
