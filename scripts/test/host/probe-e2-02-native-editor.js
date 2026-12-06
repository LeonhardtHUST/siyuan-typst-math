// Node 22+. Launched by the owned Windows fixture gate; never target a user workspace.
(async () => {
  const fs = await import('node:fs');
  const path = await import('node:path');
  const { isDeepStrictEqual: same } = await import('node:util');
  const { createHash } = await import('node:crypto');
  const [origin, debug, ws, mode='root-baseline'] = process.argv.slice(2);
  if (!['root-baseline','draft-only','structure-read-only'].includes(mode)) throw Error('Unsupported replay mode');
  const draftOnly=mode==='draft-only', structureMode=mode==='structure-read-only';
  const menuLabel=draftOnly?'Edit formula':'Edit formula (preview & save)';
  for (const url of [origin, debug]) if (!/^http:\/\/127\.0\.0\.1:\d+$/.test(url)) throw Error('Loopback only');
  const run = path.dirname(ws);
  const ownRun=structureMode ? path.basename(path.dirname(run))==='e202-native-dom-r169' && /^attempt-\d\d$/.test(path.basename(run)) : /^e202-native-[a-zA-Z0-9_-]+$/.test(path.basename(run));
  if (path.resolve(ws) !== path.join(process.cwd(), 'ws') || !ownRun) throw Error('Not an owned run path');
  const report = { mode, origin, debug, phases: {}, wire: [], direct: [], inputs: [], fixtures: [] };
  const wirePath = path.join(run, 'wire.jsonl');
  const log = (kind, row) => fs.appendFileSync(wirePath, JSON.stringify({ kind, ...row }) + '\n');
  const idOK = id => typeof id === 'string' && /^\d{14}-[a-z0-9]{7}$/.test(id);
  const check = (ok, why) => { if (!ok) throw Error(why); };
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  async function poll(fn, what, timeout = 9000) {
    const end = Date.now() + timeout;
    do { const value = await fn(); if (value) return value; await sleep(130); } while (Date.now() < end);
    throw Error('Timed out: ' + what);
  }
  let phase = 'boot', notebook, cdp, page = {}, seq = 0, structureSeedDone=false, structure;
  const allowed = new Set();
  const docApi = new Set(['/api/block/getBlockKramdown','/api/block/updateBlock','/api/attr/setBlockAttrs']);
  async function api(route, payload, allowIndex = false) {
    check(!structureSeedDone,'Direct kernel calls are forbidden after the structure fixture seed');
    if (docApi.has(route)) check(allowed.has(payload.id), 'Non-fixture block ID');
    if (route === '/api/filetree/createDocWithMd') check(idOK(notebook) && payload.notebook === notebook, 'Non-fixture notebook');
    const response = await fetch(origin + route, { method:'POST', headers:{'Content-Type':'application/json'}, body:JSON.stringify(payload), redirect:'error', signal:AbortSignal.timeout(8000) });
    const result = await response.json();
    const item={phase,route,payload,http:response.status,response:result};
    report.direct.push(item); log('direct', item);
    if (allowIndex && result.data?.reason === 'indexUnavailable') return null;
    check(response.ok && result.code === 0, `API ${route}: ${JSON.stringify(result)}`);
    return result.data;
  }
  const requests = new Map(), pending = new Map(), bodies = new Set();
  // Startup may refresh layout and encrypted-notebook lease bookkeeping; neither is a note write.
  const auxiliary = new Set(['/api/transactions/undoState','/api/notebook/touchEncryptedNotebooks','/api/notebook/lsNotebooks']);
  const mutating = route => !auxiliary.has(route) &&
    (/\/api\/(?:block|attr|filetree|transactions?|notebook|file)\/(?!get|read|list|search|check|is|preview|export|glob)/i.test(route) || /^\/api\/transactions?$/.test(route));
  const send = (method, params = {}) => new Promise((resolve, reject) => {
    const id = ++seq;
    const timer = setTimeout(() => { pending.delete(id); reject(Error('CDP timed out: ' + method)); }, 12000);
    pending.set(id, { resolve, reject, timer }); cdp.send(JSON.stringify({ id, method, params }));
  });
  const evaluate = async expression => {
    const r = await send('Runtime.evaluate', {expression, awaitPromise:true, returnByValue:true});
    check(!r.exceptionDetails, `Runtime exception: ${r.exceptionDetails?.exception?.description || r.exceptionDetails?.text}`);
    return r.result.value;
  };
  async function connect(url) {
    cdp = new WebSocket(url);
    await new Promise((resolve,reject) => { cdp.addEventListener('open',resolve,{once:true}); cdp.addEventListener('error',reject,{once:true}); });
    cdp.addEventListener('message', ({ data }) => {
      const m = JSON.parse(data);
      if (m.id) { const p=pending.get(m.id); if(p) { pending.delete(m.id); clearTimeout(p.timer); if (m.error) p.reject(Error(m.error.message)); else p.resolve(m.result); } return; }
      const p = m.params;
      if (m.method === 'Network.requestWillBeSent' && p.request.url.startsWith(origin+'/api/')) {
        const route = new URL(p.request.url).pathname;
        const row={phase,id:p.requestId,route,method:p.request.method,payload:p.request.postData ?? null,mutation:mutating(route),timestamp:p.timestamp};
        requests.set(p.requestId,row); report.wire.push(row); log('request',row);
      } else if (m.method === 'Network.responseReceived' && requests.has(p.requestId)) {
        const row=requests.get(p.requestId); row.http=p.response.status; log('http',{phase:row.phase,id:row.id,http:row.http});
      } else if (m.method === 'Network.loadingFailed' && requests.has(p.requestId)) {
        const row=requests.get(p.requestId); row.error=p.errorText; log('failed',{phase:row.phase,id:row.id,error:row.error});
      } else if (m.method === 'Network.loadingFinished' && requests.has(p.requestId)) {
        const row=requests.get(p.requestId); row.finished=true;
        if (row.mutation || auxiliary.has(row.route) || /getBlock(Kramdown|Attrs|DOM)|getDoc/.test(row.route)) {
          const task=send('Network.getResponseBody',{requestId:p.requestId}).then(r => {row.response=r.body;}).catch(e => {row.bodyError=e.message;})
            .finally(() => { log('response',{phase:row.phase,id:row.id,response:row.response,bodyError:row.bodyError}); bodies.delete(task); });
          bodies.add(task);
        }
      }
    });
  }
  // Observer only: no product actions are invoked through this page instrumentation.
  function instrument() {
    const events = [], clipboard = [];
    const dialogSelector = '[data-typst-formula-editor]';
    for (const kind of ['click','dblclick','keydown','input','paste']) document.addEventListener(kind,e => {
      if (!e.isTrusted || !(e.target instanceof Element)) return;
      const t=e.target, dialog=Boolean(t.closest(dialogSelector));
      events.push({kind,key:e.key,ctrl:e.ctrlKey,shift:e.shiftKey,trusted:e.isTrusted,dialog,
        tag:t.tagName,caption:t.closest('button')?.textContent?.trim().slice(0,140),
        block:t.closest('[data-node-id]')?.getAttribute('data-node-id'),inEditor:!!t.closest('.protyle-wysiwyg'),
        source:t.closest('[data-content]')?.getAttribute('data-content')});
    },true);
    window.addEventListener('unhandledrejection', e => clipboard.push({kind:'unhandled',name:e.reason?.name,message:String(e.reason)}));
    if (navigator.clipboard) {
      const original = navigator.clipboard.writeText;
      navigator.clipboard.writeText = function (value) {
        const row={kind:'write',value,result:'pending'}; clipboard.push(row);
        return original.call(this,value).then(r => {row.result='fulfilled'; return r;}, e => {row.result='rejected'; row.error=String(e); throw e;});
      };
    }
    const visible=e => !!e.getClientRects().length && getComputedStyle(e).visibility!=='hidden';
    const all=(css,text) => [...document.querySelectorAll(css)].filter(e=>visible(e) && (!text || e.textContent.includes(text)));
    function hit(css,text) {
      const a=all(css,text);
      if (a.length!==1) return {count:a.length};
      const e=a[0], r=e.getBoundingClientRect();
      const x=(Math.max(r.left,0)+Math.min(r.right,innerWidth))/2, y=(Math.max(r.top,0)+Math.min(r.bottom,innerHeight))/2;
      const top=document.elementFromPoint(x,y);
      return {count:1,x,y,hit:!!top && e.contains(top),html:e.outerHTML.slice(0,400),top:top?.outerHTML.slice(0,160)};
    }
    function dialog() {
      const overlay=document.querySelector(dialogSelector), t=overlay?.querySelector('textarea'), preview=overlay?.querySelector('[data-preview]'), svg=preview?.querySelector('svg');
      const r=svg?.getBoundingClientRect();
      const ink=svg?.getBBox(), shapes=Array.from(svg?.querySelectorAll('path,use,rect,text') || []);
      return overlay ? {value:t?.value,focused:document.activeElement===t,status:overlay.querySelector('[data-status]')?.getAttribute('data-status'),statusText:overlay.querySelector('[data-status]')?.textContent,
        preview:preview?.textContent,previewState:preview?.getAttribute('data-preview-state'),svg:svg?{viewBox:svg.getAttribute('viewBox'),w:r.width,h:r.height,shapes:shapes.length,
          ink:[ink.x,ink.y,ink.width,ink.height],signature:shapes.map(x=>[x.tagName,x.getAttribute('d'),x.getAttribute('transform'),x.getAttribute('x'),x.getAttribute('y'),x.textContent])}:null,
        uiText:overlay.innerText,
        buttons:[...overlay.querySelectorAll('button')].map(b=>[b.textContent,b.disabled,b.title,b.getAttribute('aria-label')])} : null;
    }
    const focus=()=>{const t=document.activeElement,s=getSelection()?.anchorNode,e=s?.nodeType===1?s:s?.parentElement; return {tag:t?.tagName,editable:t?.isContentEditable,dialog:!!t?.closest(dialogSelector),block:e?.closest('[data-node-id]')?.getAttribute('data-node-id'),inEditor:!!t?.closest('.protyle-wysiwyg')};};
    window.__e202Observer={events,clipboard,hit,dialog,focus};
  }
  const obs = expression => evaluate('window.__e202Observer.' + expression);
  const dialog = () => obs('dialog()');
  const dialogSel='[data-typst-formula-editor]';
  const row = id => `.protyle-wysiwyg [data-node-id="${id}"]`;
  async function mouse(css,{text='',count=1,hover=false}={}) {
    const hit=await poll(async()=>{const h=await obs(`hit(${JSON.stringify(css)},${JSON.stringify(text)})`); return h.hit && h;},`unobstructed ${css} ${text}`,5000);
    report.inputs.push({phase,css,text,count,hover,hit}); log('input',{phase,css,text,count,hover,hit});
    const xy={x:hit.x,y:hit.y};
    await send('Input.dispatchMouseEvent',{type:'mouseMoved',...xy});
    if (!hover) for(let i=1;i<=count;i++) {
      await send('Input.dispatchMouseEvent',{type:'mousePressed',...xy,button:'left',buttons:1,clickCount:i});
      await send('Input.dispatchMouseEvent',{type:'mouseReleased',...xy,button:'left',buttons:0,clickCount:i});
    }
  }
  async function key(key, code, vk, modifiers=0) {
    report.inputs.push({phase,key,code,vk,modifiers}); log('input',{phase,key,code,vk,modifiers});
    async function dispatch(type,key,code,vk,modifiers) {await send('Input.dispatchKeyEvent',{type,key,code,windowsVirtualKeyCode:vk,nativeVirtualKeyCode:vk,modifiers});}
    if(modifiers&2) await dispatch('rawKeyDown','Control','ControlLeft',17,2);
    if(modifiers&8) await dispatch('rawKeyDown','Shift','ShiftLeft',16,modifiers);
    await dispatch('rawKeyDown',key,code,vk,modifiers); await dispatch('keyUp',key,code,vk,modifiers);
    if(modifiers&8) await dispatch('keyUp','Shift','ShiftLeft',16,modifiers&~8);
    if(modifiers&2) await dispatch('keyUp','Control','ControlLeft',17,0);
  }
  async function draft(text) {
    check((await dialog())?.focused,'Textarea not focused before trusted typing');
    await key('a','KeyA',65,2);
    await send('Input.insertText',{text});
    check((await dialog())?.value === text, 'Trusted input failed to set draft');
  }
  async function openEditor(f, route, original) {
    if (route==='menu') {
      await mouse(row(f.target),{hover:true});
      await mouse(`.protyle-gutters button[data-node-id="${f.target}"]`);
      await mouse('.b3-menu button[data-id="plugin"]',{hover:true});
      await mouse('.b3-menu button[data-id="plugin"] .b3-menu__submenu .b3-menu__item',{text:menuLabel});
    } else {
      const cssSource=await evaluate(`CSS.escape(${JSON.stringify(original)})`);
      await mouse(row(f.target)+` span[data-type~="inline-math"][data-render-typst][data-content=${cssSource}]`,{count:2});
    }
    const d=await poll(dialog,'formula dialog'); check(d.focused && d.value === original,'Dialog did not capture expected formula or focus');
    return d;
  }
  async function cancel() {
    if (!(await dialog())) return;
    if (!(await dialog()).focused) await mouse(dialogSel+' textarea');
    await key('Escape','Escape',27); await poll(async()=>!(await dialog()),'Escape closed dialog');
  }
  const wrap = source => '$$\n'+source+'\n$$';
  const T = String.raw`\t{x+17}`;
  const rawSample=(width,height)=>String.raw`\traw{#rect(width: ${width}pt, height: ${height}pt, fill: red, stroke: none)}`;
  const mkBlock=(target,sibling) => ['Host focus sentinel before.',wrap(target),wrap(sibling),'Preserve **strong** [link](https://example.invalid/) after.'].join('\n\n');
  const mkInline=(target,sibling) => ['Host focus sentinel before.',`Prefix **bold** $${target}$ middle [safe link](https://example.invalid/) $${sibling}$ suffix.`, 'Trailing paragraph.'].join('\n\n');
  const syPath=fid=>path.join(ws,'data',notebook,fid+'.sy');
  const readBytesHash=file=>createHash('sha256').update(fs.readFileSync(file)).digest('hex');
  function ast(fid) { return JSON.parse(fs.readFileSync(syPath(fid),'utf8')); }
  const isMath = n => n?.Type==='NodeMathBlockContent' || (n?.Type==='NodeTextMark' && n.TextMarkType==='inline-math');
  const content = n => n.Type==='NodeMathBlockContent' ? n.Data : n.TextMarkInlineMathContent;
  function sourceNodes(n) { return (n.Children || []).flatMap(c=>isMath(c)?[c]:sourceNodes(c)); }
  async function fixture(name,kind,source,sibling,seedOverride) {
    const markdown=seedOverride??(kind==='block'?mkBlock:mkInline)(source,sibling);
    const data=await poll(()=>api('/api/filetree/createDocWithMd',{notebook,path:'/'+name,markdown,withMath:true},true),'clean path index');
    const id=typeof data==='string'?data:data.id; check(idOK(id),'Invalid document ID');
    const doc=await poll(()=>{try {const a=ast(id); return a.ID===id && a.Children?.length && a;} catch {return false;}},'owned .sy tree');
    const hits=doc.Children.filter(c=>sourceNodes(c).some(x=>content(x)===source));
    check(hits.length===1,'Expected one formula carrier');
    const target=hits[0].ID, focus=doc.Children[0].ID;
    const ids=[id,...doc.Children.filter(c=>c.ID).map(c=>c.ID)];
    for(const bid of ids) {check(idOK(bid),'Invalid fixture block ID'); allowed.add(bid); await api('/api/attr/setBlockAttrs',{id:bid,attrs:{'custom-e202-sentinel':bid}});}
    const f={id,target,focus,ids,name,kind,markdown,source,sibling}; report.fixtures.push(f);
    f.before=await poll(()=>{const a=ast(id); return [a,...a.Children.filter(c=>c.ID)].every(c=>c.Properties?.['custom-e202-sentinel']===c.ID) && a;},'persisted sentinels');
    f.beforeMarkdown=(await api('/api/block/getBlockKramdown',{id:target})).kramdown;
    return f;
  }
  function normalize(tree, f, acceptSource) {
    const a=structuredClone(tree), t=a.Children.find(c=>c.ID===f.target);
    if (!t) return null;
    for (const c of [a,t]) if(c.Properties) delete c.Properties.updated;
    if (acceptSource) {
      const x=sourceNodes(t)[0]; if (!x) return null;
      if (x.Type==='NodeMathBlockContent') x.Data='[target]'; else x.TextMarkInlineMathContent='[target]';
    }
    return a;
  }
  const getSource=(f,a)=>{const x=sourceNodes(a.Children.find(c=>c.ID===f.target)||{})[0];return x&&content(x);};
  const hash=a=>createHash('sha256').update(JSON.stringify(a)).digest('hex');
  async function snapshot(f) {
    const tree=ast(f.id), kramdown=(await api('/api/block/getBlockKramdown',{id:f.target})).kramdown;
    const body={source:getSource(f,tree),hash:hash(tree),tree,kramdown};
    return body;
  }
  async function expectSource(f, wanted, ms=6000) {
    const s=await poll(async()=>{const a=ast(f.id); return getSource(f,a)===wanted && await snapshot(f);},'stored target '+wanted,ms);
    check(s.kramdown.includes(wanted),'Kernel readback did not contain stored source'); return s;
  }
  async function nativeOpen(f) {
    check(await evaluate(`window.openFileByURL('siyuan://blocks/${f.id}')`),'Host openFileByURL rejected fixture');
    const selector=row(f.target)+(f.kind==='block'?'[data-render-typst]':' span[data-type~="inline-math"][data-render-typst]');
    await poll(async()=>Boolean(await evaluate(`document.querySelector(${JSON.stringify(selector)})?.querySelector('[data-typst-preview]')?.shadowRoot?.querySelector('svg')`)),'rendered owned formula',17000);
  }
  // Read-only DOM serialization in the owned browser. Kernel HTML is never passed here.
  function readStructureDOM(rootID, specifications) {
    const rect=e=>{const r=e.getBoundingClientRect();return {x:r.x,y:r.y,width:r.width,height:r.height};};
    const visible=e=>e?.checkVisibility({checkOpacity:true,checkVisibilityCSS:true}) && rect(e).width>0 && rect(e).height>0;
    const roots=[...document.querySelectorAll(`.protyle[data-node-id="${rootID}"]`) ].filter(visible);
    if(roots.length!==1) return null;
    const root=roots[0], body=root.querySelector(':scope > .protyle-content > .protyle-wysiwyg');
    if(!body) return null;
    const blocks=[];
    for(const spec of specifications) {
      const rows=[...body.querySelectorAll(`[data-node-id="${spec.id}"]`) ].filter(visible);
      if(rows.length!==1) return null;
      const block=rows[0];
      const elements=spec.kind==='inline' ? [...block.querySelectorAll('span[data-type~="inline-math"]')] : [block];
      if(elements.length!==spec.expectedSources.length) return null;
      const formulas=[];
      for(const [ordinal,el] of elements.entries()) {
        const source=el.getAttribute('data-content');
        const host=el.querySelector('[data-typst-preview]'), shadow=host?.shadowRoot, svg=shadow?.querySelector('svg');
        if(source!==spec.expectedSources[ordinal] || !el.hasAttribute('data-render-typst') || !visible(svg)) return null;
        const ink=svg.getBBox();
        if(!(ink.width>0 && ink.height>0) || !svg.querySelector('path,use,rect,text')) return null;
        formulas.push({ordinal,source,type:el.getAttribute('data-type'),elementOuterHTML:el.outerHTML,
          previewHostOuterHTML:host.outerHTML,previewShadowHTML:shadow.innerHTML,viewBox:svg.getAttribute('viewBox'),
          svgInk:{x:ink.x,y:ink.y,width:ink.width,height:ink.height},rect:rect(svg)});
      }
      const textOrder=(spec.kind==='inline'?[...block.querySelector('[contenteditable="true"]').childNodes]:[]).map(n=>
        n.nodeType===Node.TEXT_NODE?{kind:'text',text:n.nodeValue}:{kind:n.tagName,type:n.getAttribute('data-type'),source:n.getAttribute('data-content'),href:n.getAttribute('data-href')||n.getAttribute('href'),text:n.textContent,outerHTML:n.outerHTML});
      const links=[...block.querySelectorAll('a,[data-type~="a"]')].map(e=>({text:e.textContent,href:e.getAttribute('data-href')||e.getAttribute('href'),type:e.getAttribute('data-type'),outerHTML:e.outerHTML}));
      blocks.push({id:spec.id,kind:spec.kind,rootID:root.dataset.nodeId,type:block.getAttribute('data-type'),
        outerHTML:block.outerHTML,formulas,textOrder,links});
    }
    return {rootID,blocks};
  }
  const muts = name => report.wire.filter(w=>w.phase===name && w.mutation);
  async function test(name, action) {
    phase=name; const p=report.phases[name]={pass:false};
    const start=await obs('events.length');
    try {await action(p); p.pass=true;}
    catch(e) {p.failure=e.message; console.error(name+': '+e.message);}
    p.lastDialog=await dialog(); p.events=await obs(`events.slice(${start})`); p.mutations=muts(name);
    return p;
  }
  const previewOK = d => d?.previewState==='idle' && d.svg?.w>0 && d.svg?.h>0 && d.svg.shapes>0;
  async function copyWorkingSource(p, text) {
    const n=await obs('clipboard.length'); await mouse(dialogSel+' button',{text:'Copy source'});
    p.clipboard=await poll(async()=>{const traces=await obs(`clipboard.slice(${n})`);return traces.some(x=>x.kind==='write'&&x.result!=='pending')&&traces;},'native clipboard result',4000);
    const write=p.clipboard.find(x=>x.kind==='write');
    check(write.value===text,'Copy did not use working source');
    if(write.result==='fulfilled') {
      // Read only after the fixture's own write fulfilled. Test never reads a preexisting clipboard.
      p.readBack=await evaluate('navigator.clipboard.readText()'); check(p.readBack===text,'Clipboard readback mismatch');
    } else {
      p.fallback=await dialog();
      check(!draftOnly && p.fallback?.value===text && p.fallback?.statusText?.match(/denied|fallback|无法复制|复制失败/i),'No successful clipboard copy or supported fallback');
    }
  }
  function assertDraftUI(d, text) {
    const save=d?.buttons.find(([caption, ,title,aria])=>[caption,title,aria].some(x=>x && /\bsav(?:e|ing)\b|保存/i.test(x)));
    const labels=[d?.uiText,...(save||[])].filter(x=>typeof x==='string').join(' ');
    check(d?.value===text && save?.[1]===true,'Save control is missing or enabled, or draft changed');
    check(/draft[- ]only|仅草稿|仅供预览|草稿模式/i.test(labels) && /sav(?:e|ing)[^\n.]{0,70}(?:unavailable|disabled|not supported)|(?:cannot|can.t|no safe) save|(?:无法|不可|不能|不支持)保存/i.test(labels),'Missing explicit draft-only and saving-unavailable UI');
  }
  const saveShortcuts=[['ctrl-s',['s','KeyS',83,2]],['ctrl-enter',['Enter','Enter',13,2]]];
  async function attemptDisabledSave(p,text,shortcut) {
    if (!(await dialog())?.focused) await mouse(dialogSel+' textarea');
    p.before=await dialog(); assertDraftUI(p.before,text);
    check(p.before.focused,'Shortcut did not start in working textarea');
    const start=await obs('events.length'); await key(...shortcut); await sleep(550);
    p.shortcut= (await obs(`events.slice(${start})`)).find(e=>e.kind==='keydown' && e.key===shortcut[0] && e.ctrl && e.trusted && e.dialog);
    check(p.shortcut,'No trusted Ctrl shortcut reached the dialog');
    p.after=await dialog(); assertDraftUI(p.after,text);
  }
  try {
    const host=await api('/api/system/getWorkspaceInfo',{});
    check(path.resolve(host.workspaceDir).toLowerCase()===path.resolve(ws).toLowerCase() && await api('/api/system/version',{})==='3.8.10','Owned workspace/host check failed');
    const ls=await api('/api/notebook/lsNotebooks',{});
    check(Array.isArray(ls.notebooks) && ls.notebooks.length===0,'Workspace is not empty');
    notebook=(await api('/api/notebook/createNotebook',{name:'E2-02 disposable native editor'})).notebook.id;
    check(idOK(notebook),'Invalid created notebook');
    const duplicate=String.raw`\t{q+29}`;
    const structureRaw=rawSample(47,19), structurePlain='e+12';
    const block=structureMode?await fixture('E202-Structure-Blocks','block',structureRaw,structurePlain):await fixture('E202-Block','block',String.raw`\t{a+3}`,String.raw`\t{z+4}`);
    const mixedSeed=`Structure fixture before.\n\nPrefix **bold sentinel** $${duplicate}$ between **[styled link](https://example.invalid/structure)** marker $${duplicate}$ suffix.\n\nStructure fixture after.`;
    const inline=structureMode?await fixture('E202-Structure-Twins','inline',duplicate,duplicate,mixedSeed):await fixture('E202-Inline','inline',String.raw`\t{b+5}`,String.raw`\t{w+6}`);
    const rival=structureMode?null:await fixture('E202-Stale','block',String.raw`\t{c+7}`,String.raw`\t{r+8}`);
    const control=draftOnly||structureMode?null:await fixture('E202-Host-History-Control','block',String.raw`\t{m+9}`,String.raw`\t{n+10}`);
    structure=structureMode?{schemaVersion:1,mode,origin,notebook,htmlIsDataOnly:true,documents:{},seedDirectCount:report.direct.length}:null;
    if(structureMode) {
      structureSeedDone=true;
      const plainID=block.before.Children.find(c=>sourceNodes(c).some(x=>content(x)===structurePlain))?.ID;
      check(idOK(plainID) && plainID!==block.target,'Plain math fixture must have its own ID');
      for(const [f,specifications] of [[block,[{id:block.target,kind:'block-raw',expectedSources:[structureRaw]},{id:plainID,kind:'block-plain',expectedSources:[structurePlain]}]],
          [inline,[{id:inline.target,kind:'inline',expectedSources:[duplicate,duplicate]}]]]) {
        const entry={expected:{rootID:f.id,blockIDs:specifications.map(x=>x.id),notebook,syPath:syPath(f.id)},
          seedMarkdown:f.markdown, beforeSha256:readBytesHash(syPath(f.id)), ast:f.before, blocks:[]};
        for(const spec of specifications) {
          const index=f.before.Children.findIndex(n=>n.ID===spec.id), node=f.before.Children[index];
          check(index>=0,'Missing fixture AST block');
          const astPath=['Children',index], sources=[];
          function walk(n,p) {
            if(isMath(n)) sources.push({astPath:p,type:n.Type,source:content(n)});
            (n.Children||[]).forEach((c,i)=>walk(c,[...p,'Children',i]));
          }
          walk(node,astPath);
          check(same(sources.map(s=>s.source),spec.expectedSources),'Unexpected persisted formula ordering');
          entry.blocks.push({...spec,astPath,ast:node,sources});
        }
        structure.documents[f.name]=entry;
      }
    }
    const targets=await (await fetch(debug+'/json/list',{signal:AbortSignal.timeout(8000),redirect:'error'})).json();
    const pages=targets.filter(t=>t.type==='page'); check(pages.length===1 && pages[0].url==='about:blank','Not a sole fresh browser target');
    page=pages[0]; const socket=new URL(page.webSocketDebuggerUrl), durl=new URL(debug);
    check(socket.protocol==='ws:' && socket.host===durl.host && socket.pathname==='/devtools/page/'+page.id,'Unexpected CDP endpoint');
    await connect(socket.href); await send('Page.enable'); await send('Network.enable',{maxPostDataSize:1048576,maxTotalBufferSize:16777216,maxResourceBufferSize:2097152});
    await send('Page.addScriptToEvaluateOnNewDocument',{source:`(${instrument})()`});
    await send('Page.navigate',{url:origin+'/stage/build/desktop/'});
    await poll(()=>evaluate(`location.origin===${JSON.stringify(origin)} && typeof window.openFileByURL==='function' && !!window.__e202Observer && !!window.siyuan?.layout?.centerLayout?.children && typeof window.__typstNextRenderMode?.get==='function'`),'ready frozen desktop layout and plugin',20000);
    if(structureMode) {
      // Existing native navigation and CDP response observation only. No HTML is inserted into the page.
      for(const f of [block,inline]) await test('structure-'+f.name,async p=>{
        const d=structure.documents[f.name];
        await nativeOpen(f);
        const specs=d.blocks.map(({id,kind,expectedSources})=>({id,kind,expectedSources}));
        const expr=`(${readStructureDOM})(${JSON.stringify(f.id)},${JSON.stringify(specs)})`;
        await poll(()=>evaluate(expr),'all owned Typst shadow SVG paint',20000);
        await evaluate('new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve(true))))');
        const live=await evaluate(expr); check(live?.rootID===f.id,'Live Typst paint did not survive frames');
        for(const entry of d.blocks) entry.live=live.blocks.find(b=>b.id===entry.id);
        const request=await poll(()=>report.wire.find(w=>w.route==='/api/filetree/getDoc' && w.http===200 && w.response &&
          JSON.parse(w.payload||'{}').id===f.id && JSON.parse(w.response).data?.rootID===f.id &&
          d.expected.blockIDs.every(id=>JSON.parse(w.response).data?.content?.includes(`data-node-id="${id}"`))),'actual native getDoc BlockDOM');
        const kernel=JSON.parse(request.response);
        d.kernelGetDoc={requestId:request.id,route:request.route,payload:JSON.parse(request.payload),http:request.http,responseText:request.response,decodedData:kernel.data};
        check(kernel.code===0 && kernel.data.id===f.id && kernel.data.rootID===f.id,'Native getDoc identity mismatch');
        for(const entry of d.blocks) {
          check(entry.ast.ID===entry.id && entry.live?.rootID===f.id,'Persisted / live expected block identity mismatch');
          for(const source of new Set(entry.expectedSources)) check(kernel.data.content.split(`data-content="${source}"`).length-1===entry.expectedSources.filter(x=>x===source).length,'Kernel BlockDOM source count mismatch');
          if(entry.kind==='block-raw') check(entry.live.formulas[0].svgInk.width===47 && entry.live.formulas[0].svgInk.height===19,'Incorrect rendered raw rectangle');
          if(entry.kind==='inline') {
            const mixed=entry.live.textOrder.map(n=>n.source?'[formula]':n.text).join('');
            check(mixed==='Prefix bold sentinel [formula] between styled link marker [formula] suffix.','Live mixed paragraph content or duplicate order changed');
            check(entry.live.links.some(l=>l.text==='styled link' && l.href==='https://example.invalid/structure' && l.outerHTML.includes('strong')),'Live styled link witness missing');
          }
        }
        p.rootID=f.id; p.blockIDs=d.expected.blockIDs; p.requestId=request.id;
      });
      await test('structure-no-writes',async p=>{
        await Promise.allSettled([...bodies]);
        for(const d of Object.values(structure.documents)) {
          d.afterSha256=readBytesHash(d.expected.syPath); d.bytesUnchanged=d.beforeSha256===d.afterSha256;
        }
        structure.postSeedDirectCalls=report.direct.slice(structure.seedDirectCount);
        structure.noopMigrations=[];
        structure.browserNoteWrites=report.wire.filter(w=>{
          if(!w.mutation) return false;
          if(w.route==='/api/block/migrateLegacyMindmaps' && w.http===200 && w.response) {
            const result=JSON.parse(w.response);
            if(result.code===0 && result.data?.converted===0 && result.data?.blocks?.length===0) {structure.noopMigrations.push(w);return false;}
          }
          return true;
        });
        p.hashesUnchanged=Object.values(structure.documents).every(d=>d.bytesUnchanged);
        check(p.hashesUnchanged && !structure.browserNoteWrites.length && !structure.postSeedDirectCalls.length,'Structure capture was not entirely read-only after seed');
      });
      return;
    }
    let redoKey;
    if (!draftOnly) {
      const keymap=await poll(()=>evaluate('window.siyuan?.config?.keymap?.editor?.general'), 'host keymap', 15000);
      report.hostKeymap={undo:keymap?.undo,redo:keymap?.redo};
      check(keymap?.undo?.custom==='⌘Z' && ['⌘Y','⇧⌘Z'].includes(keymap?.redo?.custom),'Unexpected native undo/redo keymap');
      redoKey=keymap.redo.custom==='⌘Y'?['y','KeyY',89,2]:['Z','KeyZ',90,10];
    }
    try { await send('Browser.grantPermissions',{origin,permissions:['clipboardReadWrite','clipboardSanitizedWrite']}); report.clipboardGrant=true; }
    catch(e) { report.clipboardGrant=e.message; }
    for (const [f,route] of [[block,'menu'],[inline,'dblclick']]) {
      phase=f.kind+'-open'; await nativeOpen(f);
      const entry=await test(f.kind+'-entry',async p=>{p.open=await openEditor(f,route,f.source);
        const es=await obs('events');
        p.event=es.find(e=>e.trusted && (route==='menu'?e.kind==='click' && e.caption?.includes(menuLabel):e.kind==='dblclick' && e.block===f.target && e.source===f.source));
        check(p.event,'Missing trusted native entry event');});
      if(draftOnly) await test(f.kind+'-draft-label',async p=>{
        p.dialog=await dialog(); assertDraftUI(p.dialog,f.source);
        p.menu=entry.event?.caption??null;
        if(route==='menu') check(/draft|草稿/i.test(p.menu||'') && !/preview & save|支持预览与保存/i.test(p.menu||''),'Native menu still advertises save or omits draft-only mode: '+p.menu);
      });
      const size=draftOnly?(f.kind==='block'?[47,19]:[29,13]):[37,9];
      const RAW=rawSample(...size);
      let controlSvg;
      for (const [name,text] of [['control','x+17'],['t',T],['traw',RAW]]) {
        await test(f.kind+'-preview-'+name,async p=>{
          await draft(text);
          p.preview=await poll(async()=>{const q=await dialog();return q?.value===text && (previewOK(q) || q.previewState==='diagnostics') && q;},'latest preview',9000);
          check(previewOK(p.preview),'Legal source did not produce SVG: '+p.preview.preview);
          const {viewBox,ink,signature}=p.preview.svg;
          if(name==='control') controlSvg={viewBox,ink,signature};
          if(name==='t') check(same({viewBox,ink,signature},controlSvg),'Wrapped math SVG differs from the identical naked math body');
          if(name==='traw') check(ink.slice(2).join(',')===size.join(','),'Raw ink geometry did not match '+size.join('×'));
        });
      }
      if(draftOnly) for(const [name,shortcut] of saveShortcuts) {
        await test(f.kind+'-blocked-'+name,async p=>{
          await attemptDisabledSave(p,RAW,shortcut);
          p.storage=await snapshot(f);
          check(same(p.storage.tree,f.before) && p.storage.kramdown===f.beforeMarkdown && !muts(phase).length,'Disabled save attempt issued a kernel note write');
        });
      }
      await test(f.kind+'-copy',p=>copyWorkingSource(p,RAW));
      await test(f.kind+'-cancel',async p=>{
        await cancel(); await sleep(700);
        p.storage=await snapshot(f);
        p.sessionMutations=report.wire.filter(w=>w.phase.startsWith(f.kind+'-') && w.phase!==f.kind+'-open' && w.mutation);
        check(same(p.storage.tree,f.before) && p.storage.kramdown===f.beforeMarkdown && !p.sessionMutations.length,'Canceled working copy wrote to the kernel');
      });
      if(draftOnly) continue;
      phase=f.kind+'-reopen'; await openEditor(f,route,f.source);
      const saved=f.kind==='block'?T:String.raw`\t{y+23}`;
      const save=await test(f.kind+'-save',async p=>{
        await draft(saved); await poll(async()=>{const q=await dialog();return q?.buttons.some(([text,disabled])=>text.includes('Save')&&!disabled);},'save enabled');
        await key('s','KeyS',83,2); await poll(async()=>!(await dialog()),'Ctrl+S closed after commit');
        p.storage=await expectSource(f,saved); p.preservation=same(normalize(p.storage.tree,f,true),normalize(f.before,f,true));
        await poll(()=>muts(phase).some(w=>w.finished && w.http===200 && w.response),'confirmed browser mutation wire');
        p.writes=muts(phase);
        check(p.writes.length===1 && p.writes[0].payload?.includes(f.target) && JSON.parse(p.writes[0].response).code===0,
          'Expected exactly one accepted browser write to target');
        check(p.preservation,'Non-target persisted body, ID or custom attribute changed');
      });
      if (!save.storage || await dialog()) continue;
      for (const [name,wanted,shortcut] of [['undo',f.source,['z','KeyZ',90,2]],['redo',saved,redoKey]]) {
        await test(f.kind+'-native-'+name,async p=>{
          await mouse(row(f.focus)+' [contenteditable="true"]');
          p.focus=await obs('focus()'); check(p.focus.inEditor && p.focus.editable && p.focus.block===f.focus && !p.focus.dialog && !(await dialog()),'Not in host editor; dialog undo forbidden');
          p.beforeSource=getSource(f,ast(f.id));
          await key(...shortcut);
          let readbackError;
          try { p.storage=await expectSource(f,wanted,3500); }
          catch(e) { p.storage=await snapshot(f); readbackError=e.message; }
          if(p.beforeSource===wanted) await sleep(500); // allow a no-op history-state poll to be observed
          p.historyWire=report.wire.filter(w=>w.phase===phase && w.route.startsWith('/api/transactions/'));
          p.transaction=muts(phase).filter(w=>w.route==='/api/transactions/'+name);
          p.readbackMatched=p.storage.source===wanted;
          check(p.transaction.some(w=>w.http===200 && w.response && JSON.parse(w.response).code===0),'No host '+name+' transaction; only a state query or no-op');
          check(p.beforeSource!==wanted && p.readbackMatched,readbackError||'History did not change the stored source');
          check(same(normalize(p.storage.tree,f,true),normalize(f.before,f,true)),'History mutated unrelated storage');
        });
      }
    }
    phase='stale-open'; await nativeOpen(rival); await openEditor(rival,'menu',rival.source);
    const draftRival=String.raw`\t{d+31}`, external=String.raw`\t{e+47}`;
    await draft(draftRival);
    phase='stale-external-fixture-write';
    check(rival.beforeMarkdown.split(rival.source).length===2,'Competing fixture source must be unique');
    await api('/api/block/updateBlock',{id:rival.target,dataType:'markdown',data:rival.beforeMarkdown.replace(rival.source,()=>external)});
    const externallyCommitted=await expectSource(rival,external);
    check(same(normalize(externallyCommitted.tree,rival,true),normalize(rival.before,rival,true)),'Competing fixture write changed more than its target source');
    if(draftOnly) {
      await test('draft-external-edit',async p=>{
        p.external=externallyCommitted; p.attempts=[];
        for(const [name,shortcut] of saveShortcuts) {
          const item={name}; p.attempts.push(item); await attemptDisabledSave(item,draftRival,shortcut);
        }
        await copyWorkingSource(p,draftRival);
        await cancel(); await sleep(700);
        p.storage=await snapshot(rival); p.writes=muts(phase);
        check(p.storage.source===external && same(p.storage.tree,externallyCommitted.tree) && p.storage.kramdown===externallyCommitted.kramdown && !p.writes.length,'Draft-only session changed the concurrent kernel commit');
      });
      await test('draft-no-browser-note-writes',async p=>{
        await Promise.allSettled([...bodies]);
        p.noteWrites=report.wire.filter(w=>{
          if(!w.mutation) return false;
          // The native document-open path asks for a legacy migration. Only a proven no-op is exempt.
          if(w.route==='/api/block/migrateLegacyMindmaps' && w.http===200 && w.response) {
            const result=JSON.parse(w.response);
            if(result.code===0 && result.data?.converted===0 && result.data?.blocks?.length===0) return false;
          }
          return true;
        });
        check(p.noteWrites.length===0,'Unexpected note writes appeared in candidate wire');
      });
      return;
    }
    await test('stale-save',async p=>{
      p.external=externallyCommitted;
      await key('s','KeyS',83,2);
      p.dialog=await poll(async()=>{const d=await dialog();return d?.status==='stale'&&d;},'stale dialog state',6500);
      p.storage=await snapshot(rival); p.writes=muts(phase);
      check(p.dialog.value===draftRival && p.storage.source===external && same(p.storage.tree,externallyCommitted.tree) && !p.writes.length,'Conflict overwrote external source or lost draft');
      await cancel();
    });
    // Positive control: regular host paragraph edit / undo / redo on its own note.
    // This does not restore any formula or repair a missing formula history entry.
    phase='host-positive-control-open'; await nativeOpen(control);
    const readControl=async()=> (await api('/api/block/getBlockKramdown',{id:control.focus})).kramdown;
    const base=await readControl(), suffix=' E202 native history marker';
    for (const [name,includes,action] of [
      ['edit',true,async()=>{await key('End','End',35);await send('Input.insertText',{text:suffix});}],
      ['undo',false,()=>key('z','KeyZ',90,2)],['redo',true,()=>key(...redoKey)]] ) {
      await test('host-positive-control-'+name,async p=>{
        if(name==='edit') await mouse(row(control.focus)+' [contenteditable="true"]');
        p.focus=await obs('focus()'); check(p.focus.inEditor && p.focus.block===control.focus && !p.focus.dialog,'Control not in host editor');
        await action();
        const route='/api/transactions'+(name==='edit'?'':'/'+name);
        await poll(()=>muts(phase).some(w=>w.route===route && w.response && JSON.parse(w.response).code===0),'native control transaction',5500);
        p.kramdown=await readControl(); p.original=base;
        check(p.kramdown.includes(suffix)===includes,'Native control source mismatch');
      });
    }
  } catch(e) { report.fatal=e.stack; console.error(e.stack); }
  finally {
    await Promise.allSettled([...bodies]);
    if(cdp) cdp.close();
    const common=['entry','preview-control','preview-t','preview-traw','copy','cancel'];
    report.required=structureMode ? ['structure-E202-Structure-Blocks','structure-E202-Structure-Twins','structure-no-writes'] : draftOnly
      ? [...common,'draft-label','blocked-ctrl-s','blocked-ctrl-enter'].flatMap(k=>['block-'+k,'inline-'+k]).concat('draft-external-edit','draft-no-browser-note-writes')
      : [...common,'save','native-undo','native-redo'].flatMap(k=>['block-'+k,'inline-'+k]).concat('stale-save',...['edit','undo','redo'].map(k=>'host-positive-control-'+k));
    if(draftOnly||structureMode) report.notAssessed=['host save','host undo','host redo'];
    report.pass=!report.fatal && report.required.every(k=>report.phases[k]?.pass);
    if(structure) {
      structure.pass=report.pass;
      structure.failures=report.required.filter(k=>!report.phases[k]?.pass).map(k=>({phase:k,failure:report.phases[k]?.failure||report.fatal}));
      fs.writeFileSync(path.join(run,'structure.json'),JSON.stringify(structure,null,2)+'\n');
    }
    fs.writeFileSync(path.join(run,'result.json'),JSON.stringify(report,null,2)+'\n');
    if(!report.pass) process.exitCode=1;
  }
})().catch(e=>{console.error(e);process.exitCode=1;});
