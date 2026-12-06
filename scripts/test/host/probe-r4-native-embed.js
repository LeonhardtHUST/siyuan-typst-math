// Frozen Web R4 observation. The Windows launcher provides a new owned workspace and its sole CDP page.
(async () => {
  const fs=await import('node:fs'), path=await import('node:path');
  const {createHash}=await import('node:crypto');
  const [origin,debug,ws,bundle,variant='baseline',manifestBundle]=process.argv.slice(2);
  const r174=variant==='r174-reverse';
  const reverse=variant==='combined-reverse'||r174, combined=variant==='combined'||reverse;
  const run=path.dirname(ws), sha=bytes=>createHash('sha256').update(bytes).digest('hex');
  const require=(ok,msg)=>{if(!ok) throw Error(msg);};
  require([origin,debug].every(x=>/^http:\/\/127\.0\.0\.1:\d+$/.test(x)) &&
    path.resolve(ws)===path.join(process.cwd(),'ws') && /^r4-native-embed-[a-zA-Z0-9_-]+$/.test(path.basename(run)), 'Not an owned fixture process');
  const text=fs.readFileSync(bundle,'utf8');
  require(['baseline','combined','combined-reverse','r174-reverse'].includes(variant) && sha(fs.readFileSync(bundle))===(r174?manifestBundle:combined?'2b8f89a694937d614a49d195cc29c6e6f8644344c158e284db04e5f3300ea445':'0b4762cf3f54d1f298a497bdb9f659552efa968308094b9835efdd2adaf4c69f'),'Local debugger anchor bundle mismatch');
  const idOK=s=>typeof s==='string' && /^\d{14}-[a-z0-9]{7}$/.test(s);
  const report={origin,debug,variant,hostBundle:{file:path.basename(bundle),sha256:sha(fs.readFileSync(bundle))},fixtures:{},direct:[],wire:[],traces:[],output:{}};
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
  const content=n=>n.Children?.find(x=>x.Type==='NodeMathBlockContent')?.Data;
  async function fixture(label,markdown,mode) {
    const created=await until(()=>api('/api/filetree/createDocWithMd',{notebook,path:'/R4-'+label,markdown,withMath:true},true),'fixture creation');
    const id=typeof created==='string'?created:created.id;
    require(idOK(id),'Bad fixture root');
    const sy=path.join(ws,'data',notebook,id+'.sy');
    const attrs={'custom-r4-fixture':label,...(mode?{['custom-'+mode+'math']:'1'}:{})};
    await api('/api/attr/setBlockAttrs',{id,attrs});
    const tree=await until(()=>{try {const t=JSON.parse(fs.readFileSync(sy,'utf8'));return t.ID===id && t.Children?.length && Object.entries(attrs).every(([k,v])=>t.Properties?.[k]===v) && t;}catch{return null;}},'fixture bytes and attrs');
    const formulas=tree.Children.filter(x=>x.Type==='NodeMathBlock').map(x=>({id:x.ID,source:content(x)}));
    const f={label,id,notebook,attrs,markdown,sy,tree,shaBefore:sha(fs.readFileSync(sy)),formulas};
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
    const rendererVar=r174?anchor[0][1]:combined?'x':'D', contextVar=r174?anchor[0][2]:'T';
    const marker=r174?anchor[0][0]:`for(const ${rendererVar} of E)try{if(${rendererVar}.renderer.canRender(T))`;
    const begin=text.indexOf(marker), position=begin+marker.indexOf('if(');
    require(begin!==-1 && begin===text.lastIndexOf(marker),'Ambiguous minified host registry anchor');
    const lineNumber=text.slice(0,position).split('\n').length-1, columnNumber=position-text.lastIndexOf('\n',position)-1;
    // False condition is a CDP logpoint: observe the host's existing argument without replacing renderer or context.
    const condition=`(()=>{try{const ctx=${contextVar};const e=ctx.element,id=e.closest('[data-node-id]')?.dataset.nodeId;if(!${JSON.stringify(owned)}.includes(id))return false;const w=e.closest('.protyle-wysiwyg__embed');console.debug('__r4_context__',JSON.stringify({id,source:ctx.source,isBlock:ctx.isBlock,surface:ctx.surface,rootID:ctx.rootID,docMode:ctx.docMode,docAttributes:ctx.docAttributes,isConnected:ctx.isConnected,matchedEmbedID:w?.dataset.id??null,matchedEmbedRootID:w?.dataset.rootId??null,outerRootID:e.closest('.protyle')?.dataset.nodeId??null,rendererID:${rendererVar}.id}));}catch(e){}return false;})()`;
    const result=await send('Debugger.setBreakpointByUrl',{lineNumber,columnNumber,url,condition});
    breakpoint=report.logpoint={id:result.breakpointId,resolved:result.locations,url,lineNumber,columnNumber,anchor:marker,condition};
  }
  // Invoked read-only in the owned renderer; no product global or registry is replaced.
  function readPaint(rootID, expected, embedID, inspectGlyphs=false) {
    const visible=e=>e?.checkVisibility({checkOpacity:true,checkVisibilityCSS:true}) && e.getBoundingClientRect().width>0 && e.getBoundingClientRect().height>0;
    const root=[...document.querySelectorAll(`.protyle[data-node-id="${rootID}"]`)].find(visible);
    const body=root?.querySelector(':scope > .protyle-content > .protyle-wysiwyg');if(!body)return null;
    const embed=embedID?body.querySelector(`[data-node-id="${embedID}"][data-type="NodeBlockQueryEmbed"]`):null;
    const wrappers=embed?[...embed.querySelectorAll(':scope > .protyle-wysiwyg__embed')]:[];
    if(embedID && (!embed || wrappers.length!==expected.length))return null;
    const rows=[];
    for(const target of expected) {
      const w=embedID?wrappers.find(e=>e.dataset.id===target.id):null;
      const e=(embedID?w:body)?.querySelector(`[data-node-id="${target.id}"][data-subtype="math"]`);
      if(!e||e.dataset.content!==target.source)return null;
      const preview=e.querySelector('[data-typst-preview]'), svg=preview?.shadowRoot?.querySelector('svg'), katex=e.querySelector('.katex-html');
      const hasSVG=visible(svg), hasKatex=visible(katex);
      if(!hasSVG&&!hasKatex)return null;
      const b=hasSVG?svg.getBBox():katex.getBoundingClientRect();
      if(!b.width||!b.height)return null;
      const key=e.getAttribute('data-render-typst'), prefix='typst-compile-context/v1:';
      let compiled=null;
      if(key?.startsWith(prefix)){const t=JSON.parse(key.slice(prefix.length));compiled={decision:t.engineDecision,source:t.source,mode:t.mode,display:t.display};}
      const glyphs=inspectGlyphs && katex?[...katex.querySelectorAll('span')].filter(g=>!g.children.length && g.textContent.trim()).map(g=>{
        const style=getComputedStyle(g), rect=g.getBoundingClientRect(), ancestry=[];
        let combinedOpacity=1, visibleByAncestors=true;
        for(let n=g;n&&n!==root.parentElement;n=n.parentElement) {
          const css=getComputedStyle(n);
          combinedOpacity*=Number(css.opacity);
          visibleByAncestors&&=css.display!=='none'&&css.contentVisibility!=='hidden';
          if(n===g||n===e||n===body) ancestry.push({tag:n.tagName,color:css.color,opacity:css.opacity,visibility:css.visibility,dataTypstMath:n.getAttribute('data-typst-math')});
        }
        const alpha=color=>{
          if(color==='transparent') return 0;
          const m=color.match(/^rgba\([^,]+,[^,]+,[^,]+,\s*([\d.]+)\)$/);
          return m?Number(m[1]):/^rgb\(/.test(color)?1:null;
        };
        const colorAlpha=alpha(style.color), fill=style.webkitTextFillColor||style.color, fillAlpha=alpha(fill);
        return {text:g.textContent,color:style.color,colorAlpha,textFill:fill,fillAlpha,visibility:style.visibility,combinedOpacity,
          rect:[rect.x,rect.y,rect.width,rect.height],ancestry,
          inkVisible:colorAlpha>0 && fillAlpha>0 && combinedOpacity>0 && rect.width>0 && rect.height>0 && visibleByAncestors && style.visibility==='visible'};
      }):[];
      rows.push({id:target.id,source:target.source,outerRootID:root.dataset.nodeId,matchedEmbedID:w?.dataset.id??null,
        matchedEmbedRootID:w?.dataset.rootId??null,engine:hasSVG&&!hasKatex?'typst':hasKatex&&!hasSVG?'katex':'ambiguous',
        ink:[b.x,b.y,b.width,b.height],svgViewBox:svg?.getAttribute('viewBox')??null,compiled,
        katexText:katex?.textContent??null,formulaOuterHTML:e.outerHTML,shadowHTML:preview?.shadowRoot?.innerHTML??null,
        ...(inspectGlyphs?{glyphs,katexInkVisible:glyphs.some(g=>g.inkVisible)}:{})});
    }
    return {rootID,embedID,...(inspectGlyphs?{outerTypstFlag:body.getAttribute('data-typst-math')}:{}),embedMatchedIDs:wrappers.map(w=>({id:w.dataset.id,rootID:w.dataset.rootId})),
      docAttributes:Object.fromEntries([...root.attributes].filter(a=>a.name.startsWith('custom-')).map(a=>[a.name,a.value])),rows};
  }
  async function open(f,expected,embedID=null) {
    require(await evalPage(`window.openFileByURL('siyuan://blocks/${f.id}')`),'Host rejected native open '+f.label);
    const expr=`(${readPaint})(${JSON.stringify(f.id)},${JSON.stringify(expected)},${JSON.stringify(embedID)},${reverse})`;
    await until(()=>evalPage(expr),'actual SVG or KaTeX paint for '+f.label,24000);
    await evalPage('new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve(true))))');
    const result=await evalPage(expr);require(result?.rootID===f.id,'Paint did not survive frames');return result;
  }
  try {
    const host=await api('/api/system/getWorkspaceInfo',{});
    require(path.resolve(host.workspaceDir).toLowerCase()===path.resolve(ws).toLowerCase() && await api('/api/system/version',{})==='3.8.10','Wrong host/workspace');
    require((await api('/api/notebook/lsNotebooks',{})).notebooks.length===0,'Nonempty workspace');
    notebook=(await api('/api/notebook/createNotebook',{name:'R4 disposable query embed'})).notebook.id;
    require(idOK(notebook),'Bad fresh notebook');
    const math=src=>'$$\n'+src+'\n$$', explicit=String.raw`\traw{#rect(width: 43pt, height: 17pt, fill: red, stroke: none)}`;
    const a=await fixture('A',math('a+13'),'typst');
    const b=await fixture('B',[math('b+19'),math(explicit)].join('\n\n'),'katex');
    require(a.formulas.length===1 && b.formulas.length===2 && b.formulas[1].source===explicit,'Fixture math parse mismatch');
    const owned=[...a.formulas,...b.formulas];
    require(new Set(owned.map(x=>x.id)).size===3 && owned.every(x=>idOK(x.id)),'Invalid owned query target IDs');
    const ids=owned.map(x=>x.id), query=`select * from blocks where id in (${ids.map(x=>`'${x}'`).join(', ')}) order by id`;
    const c=await fixture('C','Outer query fixture.\n\n{{'+query+'}}\n\nEnd outer fixture.','katex');
    const embeds=c.tree.Children.filter(n=>n.Type==='NodeBlockQueryEmbed');
    require(embeds.length===1 && idOK(embeds[0].ID),'Native query block parse failed');
    const embedID=embeds[0].ID;
    const d=reverse?await fixture('D','Reverse Typst outer fixture.\n\n{{'+query+'}}\n\nEnd outer fixture.','typst'):null;
    const dEmbeds=d?.tree.Children.filter(n=>n.Type==='NodeBlockQueryEmbed');
    if(reverse) require(dEmbeds.length===1 && idOK(dEmbeds[0].ID) && dEmbeds[0].ID!==embedID,'Bad D native query block');
    const reverseEmbedID=dEmbeds?.[0].ID, seedCalls=report.direct.length;
    report.expected={embedID,query,ids,...(reverse?{reverseEmbedID}:{})};sealed=true;
    const targets=await (await fetch(debug+'/json/list',{redirect:'error',signal:AbortSignal.timeout(8000)})).json();
    const page=targets.filter(t=>t.type==='page');require(page.length===1 && page[0].url==='about:blank','Not sole owned page');
    const url=new URL(page[0].webSocketDebuggerUrl);require(url.protocol==='ws:'&&url.host===new URL(debug).host&&url.pathname==='/devtools/page/'+page[0].id,'Bad CDP endpoint');
    socket=new WebSocket(url.href);await new Promise((r,j)=>{socket.addEventListener('open',r,{once:true});socket.addEventListener('error',j,{once:true});});
    socket.addEventListener('message',onMessage);
    await send('Runtime.enable');await send('Page.enable');await send('Network.enable',{maxPostDataSize:1048576,maxTotalBufferSize:16777216,maxResourceBufferSize:4194304});await send('Debugger.enable');
    await configureBreakpoint(origin+'/stage/build/desktop/'+path.basename(bundle),ids);
    phase='boot';await send('Page.navigate',{url:origin+'/stage/build/desktop/'});
    await until(()=>evalPage(`location.origin===${JSON.stringify(origin)} && typeof window.openFileByURL==='function' && !!window.siyuan?.layout?.centerLayout?.children && typeof window.__typstNextRenderMode?.get==='function'`),'native layout/plugin ready',20000);
    const docs=reverse?[a,b,c,d]:[a,b,c], outers=reverse?[c,d]:[c];
    for(const f of docs) {
      phase=f.label+'-open'; const key=f===c?embedID:f===d?reverseEmbedID:null;
      report.output[f.label]=await open(f,key?owned:f.formulas,key);
    }
    phase='verify';
    const roots=new Map([...a.formulas.map(x=>[x.id,a.id]),...b.formulas.map(x=>[x.id,b.id])]);
    const queryEvidence=Object.fromEntries(outers.map(f=>[f.label,report.wire.filter(w=>w.route==='/api/search/searchEmbedBlock' && w.response && JSON.parse(w.payload).embedBlockID===(f===c?embedID:reverseEmbedID))]));
    report.embedResponses=queryEvidence.C;
    if(reverse) report.reverseEmbedResponses=queryEvidence.D;
    for(const [label,queryRows] of Object.entries(queryEvidence)) {
      require(queryRows.length>=1 && queryRows.every(w=>w.http===200 && JSON.parse(w.payload).stmt===query),'Actual native exact-ID query request missing for '+label);
      const native=JSON.parse(queryRows[0].response);
      require(native.code===0 && native.data?.blocks?.length===3,'Native query response did not contain exactly three results');
      for(const {block} of native.data.blocks) require(roots.get(block.id)===block.rootID,'Bad kernel query result provenance');
    }
    const output=report.output;
    require(output.A.rows[0].engine==='typst' && output.B.rows[0].engine==='katex' && output.B.rows[1].engine==='typst' && output.B.rows[1].ink.slice(2).join(',')==='43,17','Direct renderer controls failed');
    require(outers.every(f=>output[f.label].rows.every(row=>row.matchedEmbedID===row.id && row.matchedEmbedRootID===roots.get(row.id) && row.outerRootID===f.id)),'Native result wrapper lost source root');
    const plainA=output.C.rows.find(x=>x.id===a.formulas[0].id), plainB=output.C.rows.find(x=>x.id===b.formulas[0].id), rawB=output.C.rows.find(x=>x.id===b.formulas[1].id);
    require(rawB.engine==='typst' && rawB.ink.slice(2).join(',')==='43,17','Explicit Typst control failed in query embed');
    const usable=(p,r)=>report.traces.filter(x=>x.phase===p+'-open'&&x.observed.id===r.id&&x.observed.source===r.source&&x.observed.matchedEmbedID===r.matchedEmbedID&&x.observed.rendererID?.includes('typst'));
    const checks=[];
    for(const f of docs)for(const row of output[f.label].rows) {
      const source=roots.get(row.id)===a.id?a:b;
      const traces=usable(f.label,row), equivalent=traces.length>0 && traces.every(x=>{
        const t=x.observed;
        return t.rootID===source.id && Object.entries(source.attrs).every(([k,v])=>t.docAttributes?.[k]===v) &&
          t.docAttributes?.[source===a?'custom-katexmath':'custom-typstmath']===undefined && t.isConnected===true &&
          (!combined || (outers.includes(f) ? t.surface==='preview' && t.docMode==='preview' && t.matchedEmbedRootID===source.id : t.surface==='editor' && t.docMode==='editable'));
      });
      checks.push({phase:f.label,id:row.id,desiredRootID:roots.get(row.id),traceCount:traces.length,equivalent,observed:traces.map(x=>x.observed)});
    }
    report.context={status:checks.every(x=>x.traceCount>0)?'observed-at-registry-canRender':'partial-or-unavailable',checks};
    report.contract={sourceProvenance:report.context.status==='observed-at-registry-canRender'?checks.filter(x=>outers.some(f=>f.label===x.phase)).every(x=>x.equivalent):null,
      sourceEnginePreserved:plainA.engine===output.A.rows[0].engine,
      explicitControlPreserved:true};
    report.counterexample=(!report.contract.sourceEnginePreserved && report.contract.sourceProvenance===false);
    await Promise.allSettled([...collecting]);
    if(combined) {
      const reads=report.wire.filter(w=>w.phase==='C-open' && w.route==='/api/attr/getBlockAttrs');
      const countFor=id=>reads.filter(w=>JSON.parse(w.payload||'{}').id===id).length;
      report.attrReads={reads,sourceA:countFor(a.id),sourceB:countFor(b.id),outerC:countFor(c.id)};
      report.attrReads.correct=reads.length===2 && report.attrReads.sourceA===1 && report.attrReads.sourceB===1 && report.attrReads.outerC===0 &&
        reads.every(w=>{
          if(w.http!==200 || !w.response) return false;
          const response=JSON.parse(w.response), f=JSON.parse(w.payload).id===a.id?a:b;
          return response.code===0 && Object.entries(f.attrs).every(([k,v])=>response.data?.[k]===v);
        });
      report.contract.batchedSourceAttrReads=report.attrReads.correct;
      if(reverse) {
        const sourceRows=report.wire.filter(w=>w.phase==='D-open' && w.route==='/api/attr/getBlockAttrs');
        const tally=id=>sourceRows.filter(w=>JSON.parse(w.payload||'{}').id===id).length;
        report.reverseAttrReads={reads:sourceRows,sourceA:tally(a.id),sourceB:tally(b.id),outerD:tally(d.id)};
        report.reverseAttrReads.correct=sourceRows.length===2 && tally(a.id)===1 && tally(b.id)===1 && tally(d.id)===0 && sourceRows.every(w=>{
          if(w.http!==200 || !w.response) return false;
          const response=JSON.parse(w.response), f=JSON.parse(w.payload).id===a.id?a:b;
          return response.code===0 && Object.entries(f.attrs).every(([k,v])=>response.data?.[k]===v);
        });
        report.contract.batchedReverseSourceAttrReads=report.reverseAttrReads.correct;
        const dA=output.D.rows.find(x=>x.id===a.formulas[0].id), dB=output.D.rows.find(x=>x.id===b.formulas[0].id), dRaw=output.D.rows.find(x=>x.id===b.formulas[1].id);
        const goodInk=r=>r.engine==='katex' && r.ink[2]>0 && r.ink[3]>0 && r.katexInkVisible;
        report.reverseContrast={directB:output.B.rows[0].glyphs,outerC:plainB.glyphs,outerD:dB.glyphs};
        report.contract.reverseOuterTypstMarked=output.D.outerTypstFlag==='1' && output.C.outerTypstFlag!=='1';
        report.contract.directAndForwardKatexInk=goodInk(output.B.rows[0]) && goodInk(plainB);
        report.contract.reverseKaTeXInk=goodInk(dB);
        report.contract.reverseTypstInkGeometry=dA.engine==='typst' && JSON.stringify(dA.ink)===JSON.stringify(output.A.rows[0].ink) &&
          dRaw.engine==='typst' && dRaw.ink.slice(2).join(',')==='43,17' && JSON.stringify(dRaw.ink)===JSON.stringify(output.B.rows[1].ink);
      }
      report.contract.plainBEnginePreserved=plainB.engine===output.B.rows[0].engine;
      report.contract.aTypstGeometryPreserved=JSON.stringify(plainA.ink)===JSON.stringify(output.A.rows[0].ink);
      report.contract.rawGeometryPreserved=JSON.stringify(rawB.ink)===JSON.stringify(output.B.rows[1].ink);
    }
    report.seal={seedCalls,postSeedCalls:report.direct.slice(seedCalls),noops:[],browserNoteWrites:[]};
    for(const w of report.wire) {
      if(w.route==='/api/block/migrateLegacyMindmaps') {
        const r=JSON.parse(w.response||'null');
        if(r?.code===0&&r.data?.converted===0&&r.data?.blocks?.length===0)report.seal.noops.push(w);else report.seal.browserNoteWrites.push(w);
      } else if(/^\/api\/(?:file|filetree|block|attr|notebook)\/(?:put|remove|update|insert|append|prepend|move|create|set|rename|delete)|^\/api\/transactions(?:$|\/(?:undo|redo)$)/.test(w.route)) report.seal.browserNoteWrites.push(w);
    }
    for(const f of docs) {f.shaAfter=sha(fs.readFileSync(f.sy));f.bytesUnchanged=f.shaAfter===f.shaBefore;}
    require(docs.every(f=>f.bytesUnchanged) && !report.seal.postSeedCalls.length&&!report.seal.browserNoteWrites.length,'Fixture changed after seed');
    if (combined) {
      report.failedContracts=Object.keys(report.contract).filter(k=>report.contract[k]!==true);
      require(!report.failedContracts.length && checks.every(x=>x.equivalent), 'Combined contract failed: '+report.failedContracts.join(', '));
    }
    report.pass=true;
  } catch(e) {report.pass=false;report.failure=e.stack;console.error(e.stack);}
  finally {
    await Promise.allSettled([...collecting]);if(socket)socket.close();
    fs.writeFileSync(path.join(run,'result.json'),JSON.stringify(report,null,2)+'\n');
    if(!report.pass)process.exitCode=1;
  }
})().catch(e=>{console.error(e);process.exitCode=1;});
