// Frozen Web R4 readonly observation. The Windows launcher provides a new owned workspace and its sole CDP page.
(async () => {
  const fs=await import('node:fs'), path=await import('node:path');
  const {createHash}=await import('node:crypto');
  const [origin,debug,ws,bundle,variant='baseline',manifestBundle]=process.argv.slice(2);
  if (!['baseline','late-guard-candidate','r174-readonly'].includes(variant)) throw Error('Unsupported readonly replay variant');
  const r174=variant==='r174-readonly', candidate=variant==='late-guard-candidate'||r174;
  const run=path.dirname(ws), sha=bytes=>createHash('sha256').update(bytes).digest('hex');
  const require=(ok,msg)=>{if(!ok) throw Error(msg);};
  require([origin,debug].every(x=>/^http:\/\/127\.0\.0\.1:\d+$/.test(x)) &&
    path.resolve(ws)===path.join(process.cwd(),'ws') && /^r4-native-readonly-[a-zA-Z0-9_-]+$/.test(path.basename(run)), 'Not an owned fixture process');
  const text=fs.readFileSync(bundle,'utf8');
  require(sha(fs.readFileSync(bundle))===(r174?manifestBundle:'0b4762cf3f54d1f298a497bdb9f659552efa968308094b9835efdd2adaf4c69f'),'Local debugger anchor bundle mismatch');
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
  async function fixture(label,markdown,readonly) {
    const created=await until(()=>api('/api/filetree/createDocWithMd',{notebook,path:'/R4-'+label,markdown,withMath:true},true),'fixture creation');
    const id=typeof created==='string'?created:created.id;
    require(idOK(id),'Bad fixture root');
    const sy=path.join(ws,'data',notebook,id+'.sy');
    const attrs={'custom-r4-fixture':label,...(readonly?{'custom-sy-readonly':'true'}:{})};
    await api('/api/attr/setBlockAttrs',{id,attrs});
    const tree=await until(()=>{try {const t=JSON.parse(fs.readFileSync(sy,'utf8'));return t.ID===id && t.Children?.length && Object.entries(attrs).every(([k,v])=>t.Properties?.[k]===v) && t;}catch{return null;}},'fixture bytes and attrs');
    const targets=tree.Children.flatMap(n=>{const sources=n.Children?.filter(x=>x.Type==='NodeTextMark' && x.TextMarkType==='inline-math').map(x=>x.TextMarkInlineMathContent)||[];return sources.length?[{id:n.ID,kind:n.Type,sources}]:[];});
    const f={label,id,notebook,attrs,markdown,sy,tree,shaBefore:sha(fs.readFileSync(sy)),targets};
    report.fixtures[label]=f;return f;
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
    const anchor=r174?[...text.matchAll(/for\(const ([\w$]+) of [\w$]+\)try\{if\(\1\.renderer\.canRender\(([\w$]+)\)\)/g)]:[];
    if(r174) require(anchor.length===1,'Expected unique R174 registry canRender anchor');
    const rendererVar=r174?anchor[0][1]:'D', contextVar=r174?anchor[0][2]:'T';
    const marker=r174?anchor[0][0]:`for(const ${rendererVar} of E)try{if(${rendererVar}.renderer.canRender(T))`;
    const begin=text.indexOf(marker), position=begin+marker.indexOf('if(');
    require(begin!==-1 && begin===text.lastIndexOf(marker),'Ambiguous minified host registry anchor');
    const lineNumber=text.slice(0,position).split('\n').length-1, columnNumber=position-text.lastIndexOf('\n',position)-1;
    // False condition is a CDP logpoint: observe the host's existing argument without replacing renderer or context.
    const condition=`(()=>{try{const ctx=${contextVar};const e=ctx.element,id=e.closest('[data-node-id]')?.dataset.nodeId;if(!${JSON.stringify(owned)}.includes(id))return false;const root=e.closest('.protyle'),body=e.closest('.protyle-wysiwyg');console.debug('__r4_context__',JSON.stringify({id,source:ctx.source,isBlock:ctx.isBlock,surface:ctx.surface,rootID:ctx.rootID,docMode:ctx.docMode,docAttributes:ctx.docAttributes,isConnected:ctx.isConnected,rootReadonly:root?.getAttribute('data-readonly')??null,wysiwygReadonly:body?.getAttribute('data-readonly')??null,wysiwygIAL:body?.getAttribute('custom-sy-readonly')??null,rootIAL:root?.getAttribute('custom-sy-readonly')??null,editingAncestor:e.parentElement?.isContentEditable,formulaHTML:e.outerHTML,carrierHTML:e.parentElement?.outerHTML,rendererID:${rendererVar}.id}));}catch(e){}return false;})()`;
    const result=await send('Debugger.setBreakpointByUrl',{lineNumber,columnNumber,url,condition});
    breakpoint=report.logpoint={id:result.breakpointId,resolved:result.locations,url,lineNumber,columnNumber,anchor:marker,condition};
  }

  // Read actual visible DOM and direct text children, not zero-width content inside SVG/KaTeX subtrees.
  function readPaint(rootID, carrierID) {
    const visible=e=>e?.checkVisibility({checkOpacity:true,checkVisibilityCSS:true}) && e.getBoundingClientRect().width>0 && e.getBoundingClientRect().height>0;
    const root=[...document.querySelectorAll(`.protyle[data-node-id="${rootID}"]`)].find(visible);
    const body=root?.querySelector(':scope > .protyle-content > .protyle-wysiwyg');
    const block=body?.querySelector(`[data-node-id="${carrierID}"]`);
    const content=block?.querySelector(':scope > div:first-child');
    if(!content) return null;
    const points=s=>Array.from(s,c=>c.codePointAt(0));
    const describe=n=>n.nodeType===3?{kind:'text',text:n.nodeValue,points:points(n.nodeValue)}:{kind:n.nodeName,source:n.getAttribute('data-content'),type:n.getAttribute('data-type')};
    const formulas=[...content.querySelectorAll('span[data-type~="inline-math"]')];
    if(formulas.length!==2) return null;
    const rows=[];
    for(const e of formulas) {
      const host=e.querySelector('[data-typst-preview]'), svg=host?.shadowRoot?.querySelector('svg'), katex=e.querySelector('.katex-html');
      if(!visible(svg)&&!visible(katex))return null;
      const engine=visible(svg)?'typst':'katex';
      const ink=engine==='typst'?svg.getBBox():katex.getBoundingClientRect();
      if(ink.width<=0||ink.height<=0)return null;
      const direct=[...e.childNodes].filter(n=>n.nodeType===3).map(describe);
      rows.push({source:e.dataset.content,engine,ink:[ink.width,ink.height],svgViewBox:svg?.getAttribute('viewBox')??null,
        direct,internalFEFF:direct.flatMap(n=>n.points).filter(x=>x===65279).length,internalZWSP:direct.flatMap(n=>n.points).filter(x=>x===8203).length,
        previous:e.previousSibling?describe(e.previousSibling):null,next:e.nextSibling?describe(e.nextSibling):null,formulaHTML:e.outerHTML});
    }
    return {rootID,carrierID,rootReadonly:root.getAttribute('data-readonly'),wysiwygReadonly:body.getAttribute('data-readonly'),
      wysiwygIAL:body.getAttribute('custom-sy-readonly'),rootIAL:root.getAttribute('custom-sy-readonly'),editable:content.isContentEditable,
      contentEditableAttribute:content.getAttribute('contenteditable'),prose:[...content.childNodes].map(describe),paragraphHTML:block.outerHTML,rows};
  }
  async function open(f) {
    require(await evalPage(`window.openFileByURL('siyuan://blocks/${f.id}')`),'Host rejected native open '+f.label);
    const expr=`(${readPaint})(${JSON.stringify(f.id)},${JSON.stringify(f.targets[0].id)})`;
    await until(async()=>{const r=await evalPage(expr);return r && r.editable===(f.label==='Editable') && r;},'visible paint and final editability of '+f.label,22000);
    await evalPage('new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve(true))))');
    const result=await evalPage(expr);require(result?.rootID===f.id,'Paint did not survive frames');return result;
  }
  try {
    const host=await api('/api/system/getWorkspaceInfo',{});
    require(path.resolve(host.workspaceDir).toLowerCase()===path.resolve(ws).toLowerCase() && await api('/api/system/version',{})==='3.8.10','Wrong host/workspace');
    require((await api('/api/notebook/lsNotebooks',{})).notebooks.length===0,'Nonempty workspace');
    notebook=(await api('/api/notebook/createNotebook',{name:'R4 disposable readonly first-open'})).notebook.id;
    require(idOK(notebook),'Bad fresh notebook');
    const typst=String.raw`\t{x+17}`, katex='y+31';
    const markdown=`Prose before $${typst}$ prose between $${katex}$ prose after.`;
    const ro=await fixture('Readonly',markdown,true), editable=await fixture('Editable',markdown,false);
    for(const f of [ro,editable])require(f.targets.length===1 && idOK(f.targets[0].id)&&f.targets[0].kind==='NodeParagraph'&&JSON.stringify(f.targets[0].sources)===JSON.stringify([typst,katex]),'Unexpected fixture inline sources');
    const seedCalls=report.direct.length;sealed=true;
    const targets=await (await fetch(debug+'/json/list',{redirect:'error',signal:AbortSignal.timeout(8000)})).json();
    const page=targets.filter(t=>t.type==='page');require(page.length===1 && page[0].url==='about:blank','Not sole owned page');
    const url=new URL(page[0].webSocketDebuggerUrl);require(url.protocol==='ws:'&&url.host===new URL(debug).host&&url.pathname==='/devtools/page/'+page[0].id,'Bad CDP endpoint');
    socket=new WebSocket(url.href);await new Promise((r,j)=>{socket.addEventListener('open',r,{once:true});socket.addEventListener('error',j,{once:true});});
    socket.addEventListener('message',onMessage);
    await send('Runtime.enable');await send('Page.enable');await send('Network.enable',{maxPostDataSize:1048576,maxTotalBufferSize:16777216,maxResourceBufferSize:4194304});await send('Debugger.enable');
    await configureBreakpoint(origin+'/stage/build/desktop/'+path.basename(bundle),[ro.targets[0].id,editable.targets[0].id]);
    phase='boot';await send('Page.navigate',{url:origin+'/stage/build/desktop/'});
    await until(()=>evalPage(`location.origin===${JSON.stringify(origin)} && typeof window.openFileByURL==='function' && !!window.siyuan?.layout?.centerLayout?.children && typeof window.__typstNextRenderMode?.get==='function'`),'native layout/plugin ready',20000);
    report.globalReadonly=await evalPage('window.siyuan.config.editor.readOnly ?? null');
    // Cold readonly first. Neither document was opened during API seeding.
    for(const f of [ro,editable]) {
      phase=f.label+'-first-open';report.output[f.label]=await open(f);
    }
    phase='verify';await Promise.allSettled([...collecting]);
    report.firstContexts={};report.firstOpenWire={};report.observed={};
    for(const f of [ro,editable]) {
      const state=report.output[f.label], carrier=f.targets[0].id, casePhase=f.label+'-first-open';
      const rows=report.wire.filter(w=>w.route==='/api/filetree/getDoc' && w.http===200 && w.response && JSON.parse(w.payload||'{}').id===f.id);
      require(rows.length===1,'Expected one native first-open getDoc: '+f.label);
      const docData=JSON.parse(rows[0].response).data;
      require(docData.rootID===f.id && docData.content.includes(`data-node-id="${carrier}"`),'Bad first-open BlockDOM');
      const rawMath=[...docData.content.matchAll(/<span\b[^>]*data-type="inline-math"[^>]*>[\s\S]*?<\/span>/g)].map(m=>m[0]);
      require(rawMath.length===2 && rawMath.every(s=>!s.includes('\uFEFF')&&!s.includes('\u200B')&&!/&(?:#xfeff|#65279|#x200b|#8203);/i.test(s)),'Kernel inline formulas already have boundary chars');
      report.firstOpenWire[f.label]={request:rows[0],rawMath};
      const traces=report.traces.filter(x=>x.phase===casePhase && x.observed.id===carrier && x.observed.rootID===f.id && x.observed.rendererID?.includes('typst'));
      report.firstContexts[f.label]=[typst,katex].map(source=>traces.find(x=>x.observed.source===source)?.observed??null);
      require(report.firstContexts[f.label].every(Boolean),'No passive first canRender for one or more inline targets');
      const allProse=state.prose.map(n=>n.kind==='text'?n.text:n.source?'[formula]':'').join('');
      require(allProse==='Prose before [formula] prose between [formula] prose after.' && state.rows.length===2 &&
        state.rows[0].engine==='typst' && state.rows[1].engine==='katex','Mismatch in prose or actual engine output');
      report.observed[f.label]=state.rows.map((r,i)=>({source:r.source,engine:r.engine,firstMode:report.firstContexts[f.label][i].docMode,
        firstSurface:report.firstContexts[f.label][i].surface,firstReadonlyFlag:report.firstContexts[f.label][i].wysiwygReadonly,
        firstIAL:report.firstContexts[f.label][i].rootIAL??report.firstContexts[f.label][i].wysiwygIAL,
        finalReadonlyFlag:state.wysiwygReadonly,finalEditable:state.editable,internalFEFF:r.internalFEFF,internalZWSP:r.internalZWSP}));
      f.shaAfter=sha(fs.readFileSync(f.sy));f.bytesUnchanged=f.shaAfter===f.shaBefore;
    }
    require(report.output.Readonly.wysiwygReadonly==='true' && !report.output.Readonly.editable && report.output.Editable.editable && report.output.Editable.wysiwygReadonly!=='true','Control and final readonly states were not established');
    require(report.observed.Editable.every(x=>x.firstMode==='editable' && x.firstSurface==='editor' && x.internalFEFF>0),'Editable caret boundary positive control failed');
    report.defects={readonlyFirstContextEditable:report.observed.Readonly.some(x=>x.firstMode==='editable'&&x.finalEditable===false),
      readonlyTypstBoundaryLeak:report.observed.Readonly.some(x=>x.engine==='typst' && (x.internalFEFF>0||x.internalZWSP>0)),
      readonlyKatexBoundaryLeak:report.observed.Readonly.some(x=>x.engine==='katex' && (x.internalFEFF>0||x.internalZWSP>0))};
    report.seal={seedCalls,postSeedCalls:report.direct.slice(seedCalls),noops:[],browserNoteWrites:[]};
    for(const w of report.wire) {
      if(w.route==='/api/block/migrateLegacyMindmaps') {
        const r=JSON.parse(w.response||'null');
        if(r?.code===0&&r.data?.converted===0&&r.data?.blocks?.length===0)report.seal.noops.push(w);else report.seal.browserNoteWrites.push(w);
      } else if(/^\/api\/(?:file|filetree|block|attr|notebook)\/(?:put|remove|update|insert|append|prepend|move|create|set|rename|delete)|^\/api\/transactions(?:$|\/(?:undo|redo)$)/.test(w.route)) report.seal.browserNoteWrites.push(w);
    }
    require(ro.bytesUnchanged&&editable.bytesUnchanged&&!report.seal.postSeedCalls.length&&!report.seal.browserNoteWrites.length,'Fixture changed after seed');
    if(candidate) {
      const r=report.output.Readonly, e=report.output.Editable;
      const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
      report.candidateChecks={
        [r174?'hostFirstOpenReadonlyCorrect':'knownHostFirstOpenStillEditable']:report.firstContexts.Readonly.every(t=>
          t.surface===(r174?'editor-readonly':'editor')&&t.docMode===(r174?'readonly':'editable')&&
          t.rootID===ro.id&&t.isConnected&&(r174||t.wysiwygReadonly===null)&&t.rootIAL==='true'&&t.docAttributes?.['custom-sy-readonly']==='true'),
        finalReadonlyAndEditableConfirmed:r.wysiwygReadonly==='true'&&!r.editable&&e.editable&&e.wysiwygReadonly!=='true',
        readonlyBoundarySuppressed:r.rows.every(x=>x.internalFEFF===0&&x.internalZWSP===0),
        editableBoundaryPreserved:e.rows.every(x=>x.internalFEFF===1&&x.internalZWSP===0),
        sourcesRenderedWithSameGeometry:r.rows.every((x,i)=>x.source===e.rows[i].source&&x.engine===e.rows[i].engine&&
          same(x.ink,e.rows[i].ink)&&x.svgViewBox===e.rows[i].svgViewBox),
        noBrowserOrDirectNoteWrites:!report.seal.browserNoteWrites.length&&!report.seal.postSeedCalls.length,
        unchangedFixtureBytes:ro.bytesUnchanged&&editable.bytesUnchanged,
      };
      report.failedCandidateChecks=Object.keys(report.candidateChecks).filter(k=>!report.candidateChecks[k]);
      require(!report.failedCandidateChecks.length,'Late guard contract failed: '+report.failedCandidateChecks.join(', '));
    }
    report.pass=true;
  } catch(e) {report.pass=false;report.failure=e.stack;console.error(e.stack);}
  finally {
    await Promise.allSettled([...collecting]);if(socket)socket.close();
    fs.writeFileSync(path.join(run,'result.json'),JSON.stringify(report,null,2)+'\n');
    if(!report.pass)process.exitCode=1;
  }
})().catch(e=>{console.error(e);process.exitCode=1;});
