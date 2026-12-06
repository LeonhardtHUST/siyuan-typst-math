// Injected only into the isolated packaged-plugin fixture. Do not substitute
// Worker, messages, renderer, scheduler callbacks or fixture-side responses.
function installLargeUniqueProbe() {
  if (location.hostname !== '127.0.0.1' || typeof Worker !== 'function') throw Error('owned loopback fixture required');
  const requests=[], results=new Map(), lifecycle=[], observed=new WeakSet();
  const post=Worker.prototype.postMessage;
  const terminate=Worker.prototype.terminate;
  const stableGeometry=(root)=>{
    const ids=new Map(Array.from(root.querySelectorAll('[id]'),(node,i)=>[node.getAttribute('id'),i]));
    return Array.from(root.querySelectorAll('path,use,g'),e=>{
      const href=e.getAttribute('href')??e.getAttributeNS('http://www.w3.org/1999/xlink','href');
      return [e.localName,...['d','x','y','transform'].map(a=>(e.getAttribute(a)??'').trim()),
        href===null?null:ids.get(href.slice(1))??'unbound'];
    });
  };
  const digest=async value=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(value))),b=>b.toString(16).padStart(2,'0')).join('');
  const identity=m=>`${m.workerInstanceId}|${m.generation}|${m.job?.jobId??m.jobId}`;
  const at=(m)=>`${m.workerInstanceId}|${m.generation}`;
  Worker.prototype.postMessage=function(msg, ...rest) {
    if(!observed.has(this)) {
      observed.add(this);
      this.addEventListener('message', event=>{
        const m=event.data;
        if(m?.kind==='ready') lifecycle.push({kind:'ready',worker:at(m),engine:m.engine});
        if(m?.kind==='error') lifecycle.push({kind:'error',worker:at(m),code:m.code});
        if(m?.kind==='result') {
          const entry=results.get(identity(m));
          if(!entry || entry.output) {lifecycle.push({kind:'unexpected-result',worker:at(m)});return;}
          const o=m.outcome;
          if(o?.type==='success'&&o.artifact?.format==='svg'&&o.artifact.pages.length===1) {
            const page=o.artifact.pages[0];
            const root=new DOMParser().parseFromString(page.svg,'image/svg+xml').documentElement;
            entry.output={kind:'success', timings:o.timings, cache:o.cache?.hit, bytes:new TextEncoder().encode(page.svg).byteLength,
              fillsCount:root.querySelectorAll('path').length, geometry:JSON.stringify(stableGeometry(root)),
              baselineEm:page.inlineBaselineEm??null, viewBox:page.viewBox, arrivedAt:performance.now()};
          } else {
            entry.output={kind:o?.type??'invalid', diagnostics:(o?.diagnostics??[]).map(d=>({severity:d.severity,range:d.range,path:d.path})),
              code:o?.code??null,arrivedAt:performance.now()};
          }
        }
      },{capture:true});
    }
    if(msg?.kind==='initialize'||msg?.kind==='dispose') lifecycle.push({kind:msg.kind,worker:at(msg)});
    if(msg?.kind==='compile') {
      const ctx=msg.job.context;
      const row={id:identity(msg),display:ctx.display,source:ctx.source,mode:ctx.mode,baselinePolicy:ctx.baselinePolicy,at:performance.now()};
      requests.push(row);results.set(row.id,row);
    }
    return Reflect.apply(post,this,[msg,...rest]);
  };
  Worker.prototype.terminate=function() {if(observed.has(this))lifecycle.push({kind:'terminate'});return Reflect.apply(terminate,this,[]);};
  let running=false;
  const probe={snapshot:()=>({requestCount:requests.length,lifecycle:structuredClone(lifecycle),workersReady:lifecycle.filter(m=>m.kind==='ready').length}),
    async run(cases) {
      if(running)throw Error('probe is already running');
      running=true;
      try {
        const host=window.__pluginFixture;
        if(!host?.ready || host.unloaded || host.hostMode!=='registry')throw Error('not a loaded registry fixture');
        const renderer=host.renderers.get(host.plugin.name);
        const root=document.querySelector('.protyle-wysiwyg');
        if(!renderer||!root)throw Error('fixture plugin renderer not registered');
        const rows=[];
        for(const fixture of cases) {
          const node=document.createElement(fixture.display==='inline'?'span':'div');
          node.className=fixture.display==='block'?'render-node':'';
          node.setAttribute('data-type',fixture.display==='inline'?'inline-math':'NodeMathBlock');
          node.setAttribute('data-subtype','math');
          node.setAttribute('data-content',`\\t{${fixture.source}}`);
          node.setAttribute('data-node-id',fixture.id);
          if(fixture.display==='block') {
            const frame=document.createElement('div');frame.className='protyle-wysiwyg__embed';node.append(frame);
          }
          const paragraph=fixture.display==='inline'?document.createElement('p'):node;
          if(paragraph!==node)paragraph.append(node);
          root.append(paragraph);
          const off=requests.length, started=performance.now();
          let reported, renderError=null;
          try {
            try {
              if(!renderer.canRender({element:node,surface:'editor',docMode:'editable'}))throw Error('not claimable');
              reported=await renderer.render({element:node,surface:'editor',docMode:'editable',applyInlineMathBoundaries:()=>{}});
            }catch(e){renderError=String(e?.message??e).slice(0,200);}
            const elapsed=performance.now()-started;
            const rowsForCase=requests.slice(off);
            const item=rowsForCase[0];
            // Native message handlers can resolve a render promise at a microtask
            // boundary before later listeners see that same terminal envelope.
            if(item&&!item.output)await new Promise(resolve=>setTimeout(resolve,0));
            const outcome=item?.output;
            const shadow=node.querySelector('[data-typst-preview], [data-typst-render-host]')?.shadowRoot??node.shadowRoot;
            const svg=shadow?.querySelector('svg');
            const diagnostic=shadow?.querySelector('[data-typst-diagnostic]');
            const ownGeometry=svg?JSON.stringify(stableGeometry(svg)):null;
            const key=node.getAttribute('data-render-typst');
            const geometryEqual=ownGeometry!==null && ownGeometry===outcome?.geometry;
            let geometryDifference=null;
            if(ownGeometry!==null && outcome?.geometry && !geometryEqual) {
              let k=0;while(k<ownGeometry.length&&k<outcome.geometry.length&&ownGeometry[k]===outcome.geometry[k])k++;
              geometryDifference={offset:k,displayed:ownGeometry.slice(Math.max(0,k-30),k+120),worker:outcome.geometry.slice(Math.max(0,k-30),k+120)};
            }
            const matchedSource=item?.source===fixture.prepared;
            const result={id:fixture.id,display:fixture.display,source:fixture.source,expected:fixture.expected,renderError,
              jobs:rowsForCase.length,wireId:item?.id??null,matchedSource,requestDisplay:item?.display??null,baselinePolicy:item?.baselinePolicy??null,
              kind:outcome?.kind??null,resultBytes:outcome?.bytes??null,geometryEqual,geometryDifference,geometryHash:ownGeometry===null?null:await digest(ownGeometry),
              plotted:svg?svg.getBoundingClientRect().width>0&&svg.getBoundingClientRect().height>0:false,
              domDisplay:svg?.getAttribute('viewBox')??null, baselineEm:outcome?.baselineEm??null,
              presentationMarked:typeof key==='string'&&key.includes(`\"source\":${JSON.stringify(fixture.source)}`),
              mappedDiagnostic:diagnostic?.textContent?.includes('用户公式')??false,
              diagnosticState:diagnostic?.getAttribute('data-typst-diagnostic')??null,
              compilerErrorCount:(outcome?.diagnostics??[]).filter(d=>d.severity==='error').length,
              rawSourceLocation:(outcome?.diagnostics??[]).some(d=>d.severity==='error'&&typeof d.range==='string'&&d.range.length>0),
              reported,elapsedMs:elapsed,workerTimings:outcome?.timings??null,workerCache:outcome?.cache??null};
            rows.push(result);
            if(item) { delete item.source; if(item.output)delete item.output.geometry; }
          }finally {paragraph.remove();}
        }
        return rows;
      }finally{running=false;}
    },
  };
  window.__e108LargeProbe=probe;
}
