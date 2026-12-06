// Native SiYuan only, under the frozen Linux Bubblewrap runner. No fake widgets or plugin calls.
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {setTimeout as delay} from 'node:timers/promises';

export const stockResources = {
  'app/electron-dist/main.js': '2006f174fe1f221841461af451e4f409a1427929bf89391c8dca596ee2a464d9',
  'stage/build/app/common.c2856ba4833674661c09.js': '598e94c8e5ead5f6498b30956ba2d2b1e5d30792183d3e6e7e76116ff8aae017',
  'stage/build/app/window.fcb48e3c300228550a8d.js': 'aa3fb7bda9d36283591a4974309c9ba07c4672f92d9282c4b746a38419703860',
  'stage/build/app/window.html': 'da200dbe52d0b0117885308fd72048100f94eb26cad7f397898275f36b3c3ddc',
};
const formulasA={plain:'a+b', sibling:'c+d', explicit:'\\t{a+b}', raw:'\\traw{#rect(width: 47pt, height: 9pt, fill: red, stroke: none)}'};
const formulasB={plain:'a+b'};
export const seed=[['A',formulasA],['B',formulasB]].map(([label,formulas])=>{
  const title=`E2-01 synthetic ${label}`;
  return {label,title,formulas,markdown:`Synthetic owned document ${label}.\n\n${Object.values(formulas).map(source=>`$$\n${source}\n$$\n`).join('\n')}`};
});
const names={
  document:{follow:'数学渲染：跟随全局档位 · Follow global · Math engine: 跟随全局档位 · Follow global',
    typst:'数学渲染：本文件强制 Typst · Force Typst · Math engine: 本文件强制 Typst · Force Typst',
    katex:'数学渲染：本文件强制 KaTeX · Force KaTeX · Math engine: 本文件强制 KaTeX · Force KaTeX'},
  block:{follow:'本公式跟随文档档位 · Follow document · Formula override',
    typst:'本公式强制 Typst · Force Typst · Formula override',katex:'本公式强制 KaTeX · Force KaTeX · Formula override'},
};
const keys=['custom-typstmath','custom-katexmath'];
const targetAttrs={follow:[null,null],typst:['1',null],katex:[null,'1']};
const getPath='/api/attr/getBlockAttrs', setPath='/api/attr/setBlockAttrs';

function install(origin) {
  if (location.origin!==origin || window.__e201Mode) throw Error('Owned stock fixture only');
  const events=[], spec='div.render-node[data-type="NodeMathBlock"][data-node-id]';
  const keyList=['custom-typstmath','custom-katexmath'];
  const visible=e=>Boolean(e && !e.closest('.fn__none,[hidden]') && e.getClientRects().length && getComputedStyle(e).visibility==='visible');
  const editor=id=>[...document.querySelectorAll('.protyle[data-node-id]')].find(e=>e.dataset.nodeId===id&&visible(e));
  const body=id=>[...editor(id)?.querySelectorAll('.protyle-wysiwyg')??[]].find(e=>visible(e)&&!e.closest('.protyle-title'));
  const math=(docId,id)=>[...body(docId)?.querySelectorAll(spec)??[]].find(e=>e.dataset.nodeId===id);
  const attrs=e=>keyList.map(key=>e?.getAttribute(key)??null);
  const pos=e=>{
    if (!visible(e)) return null;
    const box=e.getBoundingClientRect(), x=Math.floor(box.x+box.width/2), y=Math.floor(box.y+box.height/2);
    return {x,y,hit:e.contains(document.elementFromPoint(x,y))};
  };
  const describe=node=>{
    const wrapper=node.querySelector('[data-typst-preview]');
    const svg=wrapper?.shadowRoot?.querySelector('svg')??wrapper?.querySelector('svg');
    const katex=node.querySelector('.katex:not(.katex-error)');
    return { id:node.dataset.nodeId, source:node.dataset.content, attrs:attrs(node), sentinel:node.getAttribute('custom-e201-keep'),
      typst:visible(svg)&&node.hasAttribute('data-render-typst')&&svg.getBoundingClientRect().width>0,
      katex:visible(katex)&&katex.getBoundingClientRect().width>0&&!node.hasAttribute('data-render-typst'),
      claim:node.hasAttribute('data-render-typst'), viewBox:svg?.getAttribute('viewBox')??null };
  };
  const rect=e=>{const r=e?.getBoundingClientRect();return r?{x:r.x,y:r.y,width:r.width,height:r.height}:null;};
  document.addEventListener('click',event=>{
    if (!(event.target instanceof Element)) return;
    const hit=event.target.closest('.protyle-title__icon,.protyle-gutters button,#commonMenu button,#closeWindow');
    if (hit) events.push({kind:'click',trusted:event.isTrusted,id:hit.id||hit.dataset.id||null,nodeId:hit.dataset.nodeId??null,
      type:hit.dataset.type??null,label:hit.getAttribute('aria-label'),value:hit.querySelector('use')?.getAttribute('xlink:href')??null,
      text:hit.querySelector('.b3-menu__label')?.textContent.trim()??hit.textContent.trim()});
  },true);
  window.addEventListener('storage',e=>{
    if (e.key?.includes('siyuan-typst-plugin-next:')) events.push({kind:'storage',trusted:e.isTrusted,key:e.key,value:e.newValue,url:e.url});
  });
  window.__e201Mode={
    state(id){const w=body(id);return {href:location.href,mode:window.__typstNextRenderMode?.get()??null,frontend:document.documentElement.dataset.frontend,
      title:editor(id)?.querySelector('.protyle-title__input')?.textContent??null,hasBody:Boolean(w),attrs:attrs(w),
      titleIcon:pos(editor(id)?.querySelector('.protyle-title__icon')),formulas:[...w?.querySelectorAll(spec)??[]].map(describe),
      notices:[...document.querySelectorAll('.b3-snackbar__content')].map(n=>n.textContent.trim()).slice(-3)};},
    aim(docId,id){
      const n=math(docId,id); if(!n) return null;
      n.scrollIntoView({block:'nearest'});
      const b=n.getBoundingClientRect();
      const list=[{x:b.left+12,y:b.top+5},{x:b.left+b.width/2,y:b.top+b.height/2},{x:b.left+25,y:b.top+b.height/2}];
      return list.map(({x,y})=>({x:Math.floor(x),y:Math.floor(y),hit:n.contains(document.elementFromPoint(x,y))}));
    },
    gutters(docId){return [...editor(docId)?.querySelectorAll('.protyle-gutters button[data-node-id]')??[]].map(e=>({id:e.dataset.nodeId,type:e.dataset.type,label:e.getAttribute('aria-label'),
      symbol:e.querySelector('use')?.getAttribute('xlink:href'),rect:rect(e),pos:pos(e)}));},
    menu(){return [...document.querySelectorAll('#commonMenu button')].map(e=>({id:e.dataset.id,text:e.querySelector('.b3-menu__label')?.textContent.trim()??e.textContent.trim(),pos:pos(e)}));},
    katexInk(docId,id){
      const w=body(docId), n=math(docId,id);
      const k=n?.querySelector('.katex:not(.katex-error)'), glyphs=[...k?.querySelectorAll('.katex-html .mord,.katex-html .mbin')??[]].filter(visible);
      const ink=glyphs.slice(0,16).map(g=>({text:g.textContent,rect:rect(g),color:getComputedStyle(g).color,
        visibility:getComputedStyle(g).visibility,opacity:getComputedStyle(g).opacity}));
      const parents=[];
      for(let p=k;p&&p!==w?.parentElement;p=p.parentElement) parents.push({opacity:getComputedStyle(p).opacity,
        visibility:getComputedStyle(p).visibility,display:getComputedStyle(p).display});
      return {docMask:w?.getAttribute('data-typst-math')??null, fallback:n?.getAttribute('data-typst-katex-fallback')??null,
        claim:n?.hasAttribute('data-render-typst')??false, preview:Boolean(n?.querySelector('[data-typst-preview]')),
        rect:rect(k), color:k?getComputedStyle(k).color:null, blockColor:n?getComputedStyle(n).color:null,
        visible:visible(k), viewport:{width:innerWidth,height:innerHeight}, ink, parents};
    },
    closeButton:()=>pos(document.querySelector('#closeWindow')),
    events:()=>events.slice(),
  };
  return true;
}

export async function run({page,browser,origin,fixtures,entry,evalPage,waitUntil,connectCdp,list,mainId,verifyLoadedPlugin,hash,candidate}) {
  assert.match(origin,/^https?:\/\/127\.0\.0\.1:\d+$/);
  const [A,B]=fixtures;
  const ids=new Set(fixtures.flatMap(f=>[f.docId,...Object.values(f.formulas).map(x=>x.id)]));
  const steps=entry.steps=[];
  const attempts=entry.blockCrossWindow=[];
  const net=entry.network={};
  const events=entry.domEvents={};
  const latest=entry.latest={};
  const explicitBoxes=new Map();
  const rails=entry.realms={};
  const wantedWorker=`${origin}/plugins/siyuan-typst-plugin-next/typst-worker.mjs`;
  const stop=[];
  const responseJobs=new Set();
  let detached;
  const who=p=>p===page?'main':'detached';
  const runJS=(p,x)=>evalPage(p,x,10000);
  const obs=(p,x,...args)=> runJS(p,`window.__e201Mode.${x}(${args.map(a=>JSON.stringify(a)).join(',')})`);
  const wait=(value,label,ms=15000)=> waitUntil(value,ms,label);
  const untilState=(p,doc,wanted,label,policy=null)=>wait(async()=>{
    const current=latest[who(p)]=await obs(p,'state',doc.docId);
    if(!current.hasBody || current.frontend!==(p===page?'desktop':'desktop-window') || current.mode!=='katex-first') return false;
    for(const [role, expected] of Object.entries(doc.formulas)) {
      const found=current.formulas.find(x=>x.id===expected.id);
      if(!found) return false;
      assert.equal(found.source,expected.source,`${doc.label}/${role} live exact source changed`);
      assert.equal(found.sentinel,`keep-${expected.id}`);
      if(wanted[role] && !found[wanted[role]]) return false;
      if((role==='explicit'||role==='raw') && found.typst) {
        const key=`${who(p)}/${expected.id}`;
        if(!explicitBoxes.has(key)) explicitBoxes.set(key,found.viewBox);
        assert.equal(found.viewBox,explicitBoxes.get(key),`${role} SVG geometry changed with policy`);
      }
    }
    if(policy) {
      const [role,expected]=policy;
      const got=role?current.formulas.find(x=>x.id===doc.formulas[role].id)?.attrs:current.attrs;
      if(!got?.every((v,i)=>v===expected[i]))return false;
    }
    return current;
  },label);
  const points=(p,pos,type,button)=>p.call('Input.dispatchMouseEvent',{type,x:pos.x,y:pos.y,...(button?{button:'left',clickCount:1}:{})});
  const move=(p,pos)=>points(p,pos,'mouseMoved');
  const click=async(p,pos)=>{assert.ok(pos?.hit,`genuine target not hit: ${JSON.stringify(pos)}`);await move(p,pos);
    await points(p,pos,'mousePressed',true);await points(p,pos,'mouseReleased',true);};
  const watch=async(p,id,url)=>{
    const label=who(p), requests=new Map(); net[label]??=[];
    const result={id,url,workers:[]};
    if(rails[label]) entry.persistedReopen.realm=result;
    else rails[label]=result;
    stop.push(p.onEvent(({method,params:x})=>{
      if(method==='Target.attachedToTarget'&&x.targetInfo.type==='worker'&&x.targetInfo.url===wantedWorker) result.workers.push(x.targetInfo);
      if(method==='Network.requestWillBeSent') {
        const u=new URL(x.request.url);
        if(u.origin!==origin||![getPath,setPath].includes(u.pathname)) return;
        const row={id:x.requestId,path:u.pathname,method:x.request.method,clock:x.timestamp,probeOwned:Object.keys(x.request.headers).some(k=>k.toLowerCase()==='x-e201-probe')};
        if(x.request.postData) {try {row.body=JSON.parse(x.request.postData);}catch{row.unparsed=true;}}
        net[label].push(row);requests.set(row.id,row);
      } else if(method==='Network.responseReceived'&&requests.has(x.requestId)) {
        requests.get(x.requestId).status=x.response.status;
      } else if(method==='Network.loadingFinished'&&requests.has(x.requestId)) {
        const row=requests.get(x.requestId); row.finished=true;
        let task;
        task=p.call('Network.getResponseBody',{requestId:x.requestId}).then(body=>{
          const response=JSON.parse(body.base64Encoded?Buffer.from(body.body,'base64').toString('utf8'):body.body);
          row.code=response.code;
          row.replyAttrs=Object.fromEntries([...keys,'custom-e201-keep','id'].filter(k=>Object.hasOwn(response.data??{},k)).map(k=>[k,response.data[k]]));
          if(response.code!==0) row.msg=response.msg;
        }).catch(error=>row.responseError=String(error)).finally(()=>responseJobs.delete(task));
        responseJobs.add(task);
      }
    }));
    await p.call('Network.enable',{maxPostDataSize:65536});
    await p.call('Target.setAutoAttach',{autoAttach:true,waitForDebuggerOnStart:false,flatten:true,filter:[{type:'worker'},{exclude:true}]});
    assert.equal(await runJS(p,`(${install})(${JSON.stringify(origin)})`),true);
    return result;
  };
  const menuSelect=async(p,doc,predicate,label,block=null)=>{
    await p.call('Page.bringToFront');
    let trigger;
    if(block) {
      const positions=await obs(p,'aim',doc.docId,block.id);
      assert.ok(positions?.some(x=>x.hit),`visible formula hover ${block.id}: ${JSON.stringify(positions)}`);
      const points=positions.filter(x=>x.hit);
      let index=0;
      trigger=await wait(async()=>{
        const g=latest.gutters=await obs(p,'gutters',doc.docId);
        const button=g.find(x=>x.id===block.id&&x.pos?.hit);
        if(button) return button;
        await move(p,points[index++%points.length]);
        return false;
      },`native math gutter ${block.id}`,6500);
      assert.ok(trigger.type==='NodeMathBlock'||trigger.symbol==='#iconMath'||/math/i.test(trigger.label??''),JSON.stringify(trigger));
      await click(p,trigger.pos);
    } else {
      trigger=await wait(async()=>{const x=await obs(p,'state',doc.docId);return x.titleIcon?.hit&&x.titleIcon;},'native document title icon');
      await click(p,trigger);
    }
    let hovered=false;
    const item=await wait(async()=>{
      const menu=latest.menu=await obs(p,'menu');
      const found=menu.find(x=>x.pos?.hit&&predicate(x));
      if(found)return found;
      const plugin=menu.find(x=>x.pos?.hit&&x.text==='Plugin');
      if(plugin&&!hovered){await move(p,plugin.pos);hovered=true;}
      return false;
    },`native menu ${label}`,7000);
    const record={label,realm:who(p),id:doc.docId,trigger,item,hovered}; steps.push(record);
    await click(p,item.pos);
    const clicks=await obs(p,'events');
    const last=clicks.filter(e=>e.kind==='click').slice(-2);
    assert.equal(last.length,2);
    assert.ok(last.every(x=>x.trusted),JSON.stringify(last));
    if(block){assert.equal(last[0].nodeId,block.id);assert.equal(last[1].text,item.text);assert.equal(hovered,true);}
    record.clicks=last;
    return record;
  };
  const actualAttrs=(p,id)=>runJS(p,`(async()=>{const r=await fetch('/api/attr/getBlockAttrs',{method:'POST',headers:{'Content-Type':'application/json','X-E201-Probe':'verification'},body:JSON.stringify({id:${JSON.stringify(id)}})});const j=await r.json();if(r.status!==200||j.code!==0) throw Error(JSON.stringify(j));return j.data;})()`);
  const modeOf=attrs=>keys.map(k=>attrs[k]??null);
  const trace=(p,start,id)=>net[who(p)].slice(start).filter(x=>x.body?.id===id&&!x.probeOwned);
  const arm=()=>Object.fromEntries(Object.entries(net).map(([k,v])=>[k,v.length]));
  const action=async(p,doc,role,mode)=>{
    const block=role?doc.formulas[role]:null;
    const id=block?.id??doc.docId;
    assert.ok(ids.has(id));
    const start=arm();
    const label=`${doc.label}/${role??'document'} ${mode}`;
    const result=await menuSelect(p,doc,row=>row.text===names[block?'block':'document'][mode],label,block);
    const evidence=await wait(()=>{
      const rows=trace(p,start[who(p)],id);
      const first=rows.findIndex(x=>x.path===getPath&&x.code===0);
      const write=rows.findIndex((x,i)=>i>first&&x.path===setPath&&x.code===0);
      const last=rows.findIndex((x,i)=>i>write&&x.path===getPath&&x.code===0);
      return first>=0&&write>first&&last>write?[rows[first],rows[write],rows[last]]:false;
    },`kernel GET/W/GET ${label}`,12000);
    assert.ok(evidence.every(x=>x.status===200&&x.method==='POST'&&x.finished));
    assert.deepEqual(Object.keys(evidence[1].body.attrs).sort(),[...keys].sort());
    assert.deepEqual(modeOf(evidence[1].body.attrs),targetAttrs[mode]);
    assert.deepEqual(modeOf(evidence[2].replyAttrs),targetAttrs[mode]);
    assert.equal(evidence[2].replyAttrs['custom-e201-keep'],`keep-${id}`);
    const actual=await actualAttrs(p,id);
    assert.deepEqual(modeOf(actual),targetAttrs[mode]);
    assert.equal(actual['custom-e201-keep'],`keep-${id}`);
    result.kernel={targetId:id,sequence:evidence,verifierAttrs:actual};
    return {start,result};
  };
  const attrsFrom=(x,doc,role)=>role?x.formulas.find(f=>f.id===doc.formulas[role].id)?.attrs:x.attrs;
  const both=async(doc,wanted,label,role=null,mode=null)=>{
    const states=await Promise.all([untilState(page,doc,wanted,`${label} main`),untilState(detached,doc,wanted,`${label} detached`)]);
    if(mode) for(const state of states) assert.deepEqual(attrsFrom(state,doc,role),targetAttrs[mode]);
    return states;
  };
  const explicit={explicit:'typst',raw:'typst'};
  const baseA={plain:'katex',sibling:'katex',...explicit};
  const forcedA={plain:'typst',sibling:'typst',...explicit};
  const mixA={plain:'katex',sibling:'typst',...explicit};
  const mainOpen=doc=>runJS(page,`window.openFileByURL('siyuan://blocks/${doc.docId}')`);
  const x11=()=>execFileSync('/usr/bin/xwininfo',['-root','-tree'],{encoding:'utf8',timeout:5000});
  const windowIds=tree=>[...tree.matchAll(/^\s+(0x[\da-f]+).*\("org\.b3log\.siyuan" "org\.b3log\.siyuan"\)/gim)].map(x=>x[1]).sort();
  const verifyRemote=async({start,result},leader,role,mode,wanted)=>{
    const peer=leader===page?detached:page;
    const block=A.formulas[role], expected=targetAttrs[mode];
    const local=await untilState(leader,A,wanted,`local ${role} ${mode}`,[role,expected]);
    assert.deepEqual(attrsFrom(local,A,role),expected);
    let peerState, remoteRows;
    const condition=async()=>{
      peerState=await obs(peer,'state',A.docId);
      remoteRows=trace(peer,start[who(peer)],block.id);
      const row=peerState.formulas.find(f=>f.id===block.id);
      return Array.isArray(row?.attrs)&&row.attrs.every((x,i)=>x===expected[i])&&row[wanted[role]]&&remoteRows.some(r=>r.path===getPath&&r.code===0);
    };
    let synced=false;
    try {await wait(condition,`peer block ${role} ${mode} re-read + live render`,candidate==='candidate-a'?1600:12000);synced=true;} catch(error) {if(!String(error).includes('timeout: peer block')) throw error;}
    attempts.push({role,mode,localRealm:who(leader),local,peer:peerState,remoteRows,synced,targetId:result.kernel.targetId});
    if(synced) assert.ok(remoteRows.every(x=>x.path!==setPath),'peer unexpectedly writes policy');
    return synced;
  };
  try {
    await watch(page,mainId,await runJS(page,'location.href'));
    await mainOpen(A);
    steps.push({label:'native A baseline main',state:await untilState(page,A,baseA,'main baseline A')});
    const beforeTree=entry.x11={before:x11()};
    assert.equal(windowIds(beforeTree.before).length,1);
    const initial=(await list()).filter(x=>x.type==='page').map(x=>x.id);
    await menuSelect(page,A,x=>x.id==='openByNewWindow','native Open with New Window');
    let opened=await wait(async()=> (await list()).find(x=>x.type==='page'&&!initial.includes(x.id)&&
      new URL(x.url).origin===origin&&new URL(x.url).pathname==='/stage/build/app/window.html'),'stock detached target');
    assert.ok(new URL(opened.url).searchParams.get('json')?.includes(A.docId));
    detached=await connectCdp(opened.webSocketDebuggerUrl);
    await watch(detached,opened.id,opened.url);
    await wait(()=>runJS(detached,'window.siyuan?.isReady === true && !window.opener'),'detached readiness');
    const detachedLoaded=await verifyLoadedPlugin(detached);
    rails.detached.loaded={url:detachedLoaded.url,sha256:hash(detachedLoaded.scriptSource)};
    await detached.call('Debugger.disable');
    steps.push({label:'native A baseline detached',state:await untilState(detached,A,baseA,'detached baseline A')});
    beforeTree.both=x11(); assert.equal(windowIds(beforeTree.both).length,2);
    const workers=await wait(async()=>{
      const live=(await browser.call('Target.getTargets')).targetInfos.filter(x=>x.type==='worker'&&x.url===wantedWorker);
      return live.some(x=>x.parentId===mainId)&&live.some(x=>x.parentId===opened.id)?live:false;
    },'both genuine Typst Worker targets');
    entry.actualWorkerTargets=workers;
    const docUp=await action(page,A,null,'typst');
    docUp.result.views=await both(A,forcedA,'A document force Typst',null,'typst');
    const docPeer=trace(detached,docUp.start.detached,A.docId);
    assert.ok(docPeer.some(r=>r.path===getPath&&r.code===0));
    docUp.result.remote=docPeer;

    await verifyRemote(await action(page,A,'plain','katex'),page,'plain','katex',mixA);
    if(['candidate-c','candidate-d-final','candidate-e-final'].includes(candidate)) {
      const plain=A.formulas.plain;
      const reopen=entry.persistedReopen={docId:A.docId,blockId:plain.id,oldTarget:opened.id};
      const persisted=async p=>({doc:await actualAttrs(p,A.docId),block:await actualAttrs(p,plain.id),
        sibling:await actualAttrs(p,A.formulas.sibling.id),explicit:await actualAttrs(p,A.formulas.explicit.id),raw:await actualAttrs(p,A.formulas.raw.id)});
      reopen.before=await persisted(page);
      assert.deepEqual(modeOf(reopen.before.doc),targetAttrs.typst);
      assert.deepEqual(modeOf(reopen.before.block),targetAttrs.katex);
      for(const [role,attrs] of Object.entries(reopen.before)) {
        const id=role==='doc'?A.docId:role==='block'?plain.id:A.formulas[role].id;
        assert.equal(attrs['custom-e201-keep'],`keep-${id}`);
        if(role!=='doc'&&role!=='block') assert.deepEqual(modeOf(attrs),targetAttrs.follow);
      }
      const countWrites=()=>Object.values(net).flat().filter(r=>r.path===setPath&&!r.probeOwned).length;
      const beforeWrites=countWrites();
      events.detachedBeforeReopen=await obs(detached,'events');
      await detached.call('Page.bringToFront');
      await click(detached,await obs(detached,'closeButton'));
      await wait(async()=>!(await list()).some(t=>t.id===reopen.oldTarget),'old detached page genuinely destroyed');
      reopen.closedTree=x11();assert.deepEqual(windowIds(reopen.closedTree),windowIds(beforeTree.before));
      detached.close();
      const initialTargets=(await list()).map(t=>t.id);
      await menuSelect(page,A,x=>x.id==='openByNewWindow','native A reopen with persisted policy');
      opened=await wait(async()=> (await list()).find(x=>x.type==='page'&&!initialTargets.includes(x.id)&&x.id!==reopen.oldTarget&&
        new URL(x.url).origin===origin&&new URL(x.url).pathname==='/stage/build/app/window.html'),'fresh native detached reopen');
      assert.ok(new URL(opened.url).searchParams.get('json')?.includes(A.docId));
      reopen.newTarget=opened.id;
      detached=await connectCdp(opened.webSocketDebuggerUrl);
      const reopenedRealm=await watch(detached,opened.id,opened.url);
      await wait(()=>runJS(detached,'window.siyuan?.isReady === true && !window.opener'),'reopened detached readiness');
      const reopenedLoaded=await verifyLoadedPlugin(detached);
      reopenedRealm.loaded={url:reopenedLoaded.url,sha256:hash(reopenedLoaded.scriptSource)};
      await detached.call('Debugger.disable');
      reopen.newTree=x11();assert.equal(windowIds(reopen.newTree).length,2);
      reopen.state=await untilState(detached,A,mixA,'reopened A from persisted block KaTeX under document Typst',['plain',targetAttrs.katex]);
      assert.deepEqual(reopen.state.attrs,targetAttrs.typst);
      const hasInk=color=>Boolean(color&&color!=='transparent'&&!/^rgba\(.*,[ ]*0(?:\.0+)?\)$/.test(color)&&!(/\/[ ]*0(?:\.0+)?[ ]*\)$/.test(color)));
      const nonzero=box=>box?.width>0&&box?.height>0;
      reopen.paint=await wait(async()=>{
        const k=reopen.lastPaint=await obs(detached,'katexInk',A.docId,plain.id);
        return k.visible&&nonzero(k.rect)&&k.rect.x+k.rect.width>0&&k.rect.y+k.rect.height>0&&k.rect.x<k.viewport.width&&k.rect.y<k.viewport.height&&
          k.docMask==='1'&&k.fallback==='1'&&!k.claim&&!k.preview&&hasInk(k.color)&&
          k.ink.some(g=>g.text&&nonzero(g.rect)&&hasInk(g.color)&&Number(g.opacity)>0&&g.visibility==='visible')&&
          k.parents.every(g=>Number(g.opacity)>0&&g.visibility==='visible'&&g.display!=='none')?k:false;
      },'nontransparent visible KaTeX with persisted fallback exemption under active Typst mask');
      reopen.after=await persisted(detached);
      assert.deepEqual(reopen.after,reopen.before,'native reopen altered saved policy or sentinels');
      reopen.policyWrites=countWrites()-beforeWrites;
      assert.equal(reopen.policyWrites,0,'native reopen wrote policy');
      reopen.passed=true;
    }
    await verifyRemote(await action(detached,A,'plain','typst'),detached,'plain','typst',forcedA);
    // A block-level Typst override is stronger than the document KaTeX rule, but cannot affect a sibling.
    const docDown=await action(detached,A,null,'katex');
    const overridden={plain:'typst',sibling:'katex',...explicit};
    // Candidate A's stale block policy must not obscure the independently correct document-policy signal.
    docDown.result.views=await Promise.all([
      untilState(page,A,candidate==='candidate-a'?{sibling:'katex',...explicit}:overridden,'A document Force KaTeX main',[null,targetAttrs.katex]),
      untilState(detached,A,overridden,'A document Force KaTeX detached',[null,targetAttrs.katex])]);
    for(const s of docDown.result.views)assert.deepEqual(s.attrs,targetAttrs.katex);
    assert.ok(trace(page,docDown.start.main,A.docId).some(x=>x.path===getPath&&x.code===0));
    await verifyRemote(await action(detached,A,'explicit','katex'),detached,'explicit','katex',overridden);
    await verifyRemote(await action(detached,A,'raw','katex'),detached,'raw','katex',overridden);
    await verifyRemote(await action(detached,A,'explicit','follow'),detached,'explicit','follow',overridden);
    await verifyRemote(await action(detached,A,'raw','follow'),detached,'raw','follow',overridden);
    await verifyRemote(await action(detached,A,'plain','follow'),detached,'plain','follow',baseA);
    await both(A,baseA,'A control sources after block restore');

    await mainOpen(B);
    await untilState(page,B,{plain:'katex'},'B native baseline');
    const aBefore=await obs(detached,'state',A.docId);
    const bUp=await action(page,B,null,'typst');
    bUp.result.views=[await untilState(page,B,{plain:'typst'},'B document Force Typst')];
    await delay(300);
    const aAfter=await obs(detached,'state',A.docId);
    assert.deepEqual(aAfter.formulas,aBefore.formulas);
    assert.deepEqual(aAfter.attrs,aBefore.attrs);
    assert.deepEqual(trace(detached,bUp.start.detached,B.docId),[]);
    bUp.result.unrelatedDetached={before:aBefore,after:aAfter,attrRequests:[]};
    const bBlock=await action(page,B,'plain','katex');
    bBlock.result.views=[await untilState(page,B,{plain:'katex'},'unrelated B block override',[ 'plain',targetAttrs.katex ])];
    await delay(300);
    const stillA=await obs(detached,'state',A.docId);
    assert.deepEqual(stillA.formulas,aBefore.formulas);
    assert.deepEqual(stillA.attrs,aBefore.attrs);
    assert.deepEqual(trace(detached,bBlock.start.detached,B.formulas.plain.id),[]);
    bBlock.result.unrelatedDetached={before:aBefore,after:stillA,attrRequests:[]};
    await action(page,B,'plain','follow');
    await untilState(page,B,{plain:'typst'},'B block Follow exposes document preference',[ 'plain',targetAttrs.follow ]);
    await action(page,B,null,'follow');
    await untilState(page,B,{plain:'katex'},'B native Follow restored');
    await action(detached,A,null,'follow');
    await untilState(detached,A,baseA,'A native Follow restored');
    for(const f of fixtures) for(const id of [f.docId,...Object.values(f.formulas).map(x=>x.id)]) {
      const attrs=await actualAttrs(page,id);
      assert.deepEqual(modeOf(attrs),[null,null]);
      assert.equal(attrs['custom-e201-keep'],`keep-${id}`);
    }
    events.main=await obs(page,'events');events.detached=await obs(detached,'events');
    assert.ok(Object.values(events).flat().every(x=>x.trusted),'native event was not trusted');
    for(const realm of ['main','detached']) {
      const expected=steps.filter(s=>s.realm===realm&&s.kernel).map(s=>s.kernel.targetId);
      const writes=net[realm].filter(r=>r.path===setPath&&!r.probeOwned);
      assert.deepEqual(writes.map(r=>r.body?.id),expected,`${realm}: extra native policy write`);
    }
    await detached.call('Page.bringToFront');
    await click(detached,await obs(detached,'closeButton'));
    await wait(async()=>!(await list()).some(t=>t.id===opened.id),'detached target destroyed');
    beforeTree.after=x11();assert.deepEqual(windowIds(beforeTree.after),windowIds(beforeTree.before));
    entry.completed=true;
    entry.passed=attempts.every(x=>x.synced);
    if(!entry.passed)entry.error=`same-doc block live sync not observed (${attempts.filter(x=>!x.synced).length}/${attempts.length}); document sync, local block writes, and unrelated-doc isolation are separate gates`;
  } finally {
    if (!events.main) try{events.main=await obs(page,'events');}catch{}
    if (detached&&!events.detached) try{events.detached=await obs(detached,'events');}catch{}
    await Promise.allSettled([...responseJobs]);
    for(const off of stop)off();
    detached?.close();
  }
}
