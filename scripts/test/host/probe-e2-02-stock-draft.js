// Exact E2-02 draft-only candidate, isolated stock SiYuan. No save or native history action.
import assert from 'node:assert/strict';
import {existsSync,mkdirSync,readdirSync,readFileSync,writeFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {setTimeout as delay} from 'node:timers/promises';

export const stockResources={
  'app/electron-dist/main.js':'2006f174fe1f221841461af451e4f409a1427929bf89391c8dca596ee2a464d9',
  'stage/build/app/common.c2856ba4833674661c09.js':'598e94c8e5ead5f6498b30956ba2d2b1e5d30792183d3e6e7e76116ff8aae017',
};
const math=source=>`$$\n${source}\n$$`;
const block=String.raw`\t{a+3}`, blockSibling=String.raw`\t{z+4}`;
const inline=String.raw`\t{b+5}`, inlineSibling=String.raw`\t{w+6}`;
export const seed=[
  {label:'block',title:'E2-02 disposable stock Block',source:block,sibling:blockSibling,rowCount:5,
    markdown:['Host keyboard sentinel.',math(block),math(blockSibling),'Preserve **strong** and the trailing paragraph.'].join('\n\n')},
  {label:'inline',title:'E2-02 disposable stock Inline',source:inline,sibling:inlineSibling,rowCount:4,
    markdown:['Host keyboard sentinel.',`Prefix **bold** $${inline}$ middle $${inlineSibling}$ suffix.`,'Preserve the trailing paragraph.'].join('\n\n')},
];
export const completionSeed=[...seed,{label:'block-katex',title:'E2-04 disposable KaTeX block',source:'a+b',sibling:'g+h',rowCount:5,
  markdown:['Host keyboard sentinel.',math('a+b'),math('g+h'),'Preserve the trailing paragraph.'].join('\n\n')}];
const pngSource=String.raw`\traw{#box(width: 47pt, height: 19pt)[#rect(width: 9pt, height: 7pt, fill: red, stroke: none)]}`;
export const pngSeed=[{label:'block',title:'E2-06 disposable stock PNG',source:pngSource,sibling:blockSibling,rowCount:5,
  markdown:['Host keyboard sentinel.',math(pngSource),math(blockSibling),'Preserve the trailing paragraph.'].join('\n\n')}];
const dialogSelector='[data-typst-formula-editor]';
const menuCaption='编辑公式草稿（预览、复制） · Edit formula draft (preview & copy)';
const raw=(w,h)=>String.raw`\traw{#rect(width: ${w}pt, height: ${h}pt, fill: red, stroke: none)}`;

function install(origin,pngMode=false) {
  if (location.origin!==origin || window.__e202Stock) throw Error('Owned stock page only');
  const dialogSelector='[data-typst-formula-editor]';
  const inputs=[], clipboard=[], workerEvents=[], svgIds=new WeakMap();
  let sequence=0;
  const visible=e=>Boolean(e?.getClientRects().length && !e.closest('.fn__none,[hidden]') && getComputedStyle(e).visibility==='visible');
  const box=e=>{const r=e?.getBoundingClientRect();return r?{x:r.x,y:r.y,width:r.width,height:r.height}:null;};
  const point=e=>{
    if(!visible(e)) return null;
    const b=box(e), x=Math.floor(b.x+b.width/2), y=Math.floor(b.y+b.height/2);
    const top=document.elementFromPoint(x,y);
    return {x,y,hit:e.contains(top),tag:e.tagName,classes:e.classList.value,box:b,top:top?.classList?.value??null};
  };
  const menuCaption=e=>e.querySelector('.b3-menu__label')?.textContent.trim()??e.textContent.trim();
  const editor=id=>[...document.querySelectorAll('.protyle[data-node-id]')].find(e=>e.dataset.nodeId===id&&visible(e));
  const body=id=>[...editor(id)?.querySelectorAll('.protyle-wysiwyg')??[]].find(e=>!e.closest('.protyle-title')&&visible(e));
  const nodes=(id,source)=>[...body(id)?.querySelectorAll('div.render-node[data-type="NodeMathBlock"],span[data-type~="inline-math"]')??[]].filter(e=>e.dataset.content===source&&visible(e));
  const noteNode=id=>[...body(id)?.querySelectorAll('[data-type="NodeParagraph"] [contenteditable="true"]')??[]].find(e=>e.textContent.includes('Host keyboard sentinel.'));
  const viewportSVG=e=>e?.querySelector('[data-typst-preview]')?.shadowRoot?.querySelector('svg');
  const notices=()=>[...document.querySelectorAll('.b3-snackbar__content,#message')].map(e=>e.innerText?.trim()??'').filter(Boolean).slice(-10);
  for(const kind of ['click','dblclick','keydown','input','compositionstart','compositionupdate','compositionend']) document.addEventListener(kind,e=>{
    if(!(e.target instanceof Element))return;
    const target=e.target, button=target.closest('button'), math=target.closest('[data-content]');
    const inDraft=Boolean(target.closest(dialogSelector)), inPng=Boolean(target.closest('[data-formula-png-options]')), inEditor=Boolean(target.closest('.protyle-wysiwyg'));
    const gutter=Boolean(button?.closest('.protyle-gutters'));
    const menu=Boolean(target.closest('#commonMenu'));
    if(!inDraft&&!inPng&&!inEditor&&!gutter&&!menu)return;
    inputs.push({kind,trusted:e.isTrusted,inDraft,inPng,inEditor,gutter,menu,key:e.key,ctrl:e.ctrlKey,alt:e.altKey,shift:e.shiftKey,
      isComposing:e.isComposing,inputType:e.inputType,data:e.data,keyCode:e.keyCode,
      block:target.closest('[data-node-id]')?.getAttribute('data-node-id')??null,caption:button?menuCaption(button):null,
      source:math?.getAttribute('data-content')??null,tag:target.tagName,value:target.tagName==='TEXTAREA'?target.value:undefined});
  },true);
  window.addEventListener('unhandledrejection',e=>clipboard.push({kind:'unhandled',message:String(e.reason)}));
  const nativeWrite=navigator.clipboard?.writeText;
  if(typeof nativeWrite==='function') navigator.clipboard.writeText=function(value){
    const row={kind:'write',value,result:'pending'};clipboard.push(row);
    return Reflect.apply(nativeWrite,this,[value]).then(v=>{row.result='fulfilled';return v;},e=>{row.result='rejected';row.error=String(e);throw e;});
  };
  if(pngMode) {
    const write=navigator.clipboard?.write;
    if(typeof write==='function')navigator.clipboard.write=function(items){
      const row={kind:'image-write',types:items.map(x=>[...x.types]),result:'pending'};clipboard.push(row);
      return Reflect.apply(write,this,[items]).then(v=>{row.result='fulfilled';return v;},e=>{row.result='rejected';row.error=String(e);throw e;});
    };
  }
  const NativeWorker=Worker;
  function observedWorker(url,opts){
    const w=new NativeWorker(url,opts), resource=new URL(url,location.href);
    if(resource.origin!==origin || resource.pathname!=='/plugins/siyuan-typst-plugin-next/typst-worker.mjs')return w;
    const send=w.postMessage, id=(m,job)=>`${m.workerInstanceId}/${m.generation}/${job}`;
    const jobs=new Map();
    w.postMessage=function(...a){
      const m=a[0];
      if(m?.protocolVersion===1&&m.kind==='compile'){
        const tuple=id(m,m.job.jobId), source=m.job.context.source;
        jobs.set(tuple,source); workerEvents.push({kind:'compile',tuple,source});
      }
      return Reflect.apply(send,this,a);
    };
    w.addEventListener('message',e=>{
      const m=e.data;
      if(e.isTrusted&&m?.protocolVersion===1&&m.kind==='result'){
        const tuple=id(m,m.jobId), source=jobs.get(tuple); jobs.delete(tuple);
        workerEvents.push({kind:'result',tuple,source,trusted:true,outcome:m.outcome?.type,diagnostics:m.outcome?.diagnostics});
      }
    });
    return w;
  }
  Object.setPrototypeOf(observedWorker,NativeWorker);observedWorker.prototype=NativeWorker.prototype;
  window.Worker=observedWorker;
  const dialog=()=>{
    const el=document.querySelector(dialogSelector);if(!el)return null;
    const t=el.querySelector('textarea'), v=el.querySelector('[data-preview]'), svg=v?.querySelector('svg');
    if(svg&&!svgIds.has(svg))svgIds.set(svg,++sequence);
    let preview=null;
    if(svg){const ink=svg.getBBox();const shapes=[...svg.querySelectorAll('path,use,rect,text')];
      preview={serial:svgIds.get(svg),viewBox:svg.getAttribute('viewBox'),rect:box(svg),ink:[ink.x,ink.y,ink.width,ink.height],
        signature:shapes.map(x=>[x.tagName,x.getAttribute('d'),x.getAttribute('transform'),x.getAttribute('x'),x.getAttribute('y'),x.textContent])};}
    return {type:el.querySelector('.typst-formula-editor__title')?.textContent, text:el.innerText, value:t?.value,focused:document.activeElement===t,
      selection:[t?.selectionStart,t?.selectionEnd],selected:t?.value.slice(t.selectionStart,t.selectionEnd),
      activeClass:document.activeElement?.classList.value,diagnostics:[...el.querySelectorAll('.typst-formula-editor__diagnostic')].map(n=>({text:n.textContent,tag:n.tagName,focused:n===document.activeElement})),previewState:v?.getAttribute('data-preview-state'),previewText:v?.textContent,preview,
      buttons:[...el.querySelectorAll('button')].map(b=>({label:b.textContent.trim(),disabled:b.disabled,title:b.title})),notices:notices()};
  };
  window.__e202Stock={
    registry(){
      // Stock renderer's own app/plugin instance; only inspect shape, never call or alter the API.
      const plugins=window.siyuan?.ws?.app?.plugins;
      const matches=Array.isArray(plugins)?plugins.filter(p=>p.name==='siyuan-typst-plugin-next'):[];
      const instance=matches.length===1?matches[0]:null;
      return {appPluginsArray:Array.isArray(plugins),count:matches.length,
        register:instance?typeof instance.registerMathRenderer:null,unregister:instance?typeof instance.unregisterMathRenderer:null};
    },
    installedClipboard:typeof nativeWrite==='function',inputs:()=>inputs.slice(),clipboard:()=>clipboard.slice(),workerEvents:()=>workerEvents.slice(),dialog,
    native(id,source,sibling){const matches=nodes(id,source), n=matches[0], s=nodes(id,sibling)[0];return {frontend:document.documentElement.dataset.frontend,
      title:editor(id)?.querySelector('.protyle-title__input')?.textContent,sourceCount:matches.length,source:n?.dataset.content,sibling:s?.dataset.content,
      sourceBox:box(viewportSVG(n)),siblingBox:box(viewportSVG(s)),katexBox:box(n?.querySelector('.katex:not(.katex-error)')),body:!!body(id),carrier:n?.closest('[data-node-id]')?.getAttribute('data-node-id')??null};},
    aim(id,source){const n=nodes(id,source)[0];if(!n)return[];n.scrollIntoView({block:'nearest'});
      const b=box(n);return [[b.x+12,b.y+5],[b.x+b.width/2,b.y+b.height/2],[b.x+25,b.y+b.height/2]].map(([x,y])=>({x:Math.floor(x),y:Math.floor(y),hit:n.contains(document.elementFromPoint(x,y))}));},
    highlight(){
      const t=document.querySelector(`${dialogSelector} textarea`), wrapper=t?.closest('.typst-formula-source');
      const mirror=wrapper?.querySelector('.typst-formula-source__mirror'), ink=mirror?.querySelector('.typst-formula-source__ink');
      if(!t||!mirror||!ink)return null;
      const metrics=n=>({rect:box(n),clientLeft:n.clientLeft,clientTop:n.clientTop,width:n.clientWidth,height:n.clientHeight,
        scrollLeft:n.scrollLeft,scrollTop:n.scrollTop,scrollWidth:n.scrollWidth,scrollHeight:n.scrollHeight});
      const style=n=>{const c=getComputedStyle(n);return {color:c.color,background:c.backgroundColor,display:c.display,whiteSpace:c.whiteSpace,
        font:c.font,fontFamily:c.fontFamily,lineHeight:c.lineHeight,letterSpacing:c.letterSpacing,tabSize:c.tabSize,padding:c.padding,
        paddingLeft:c.paddingLeft,paddingTop:c.paddingTop,paddingBottom:c.paddingBottom,pointer:c.pointerEvents};};
      let offset=0;
      const tokens=[...ink.querySelectorAll('[data-token]')].map(n=>{
        const text=n.textContent, info={kind:n.dataset.token,text,offset,paired:n.dataset.pair??null,tag:n.tagName,childElementCount:n.childElementCount,
          rect:box(n),color:getComputedStyle(n).color,background:getComputedStyle(n).backgroundColor};
        if(info.kind==='comment'&&n.firstChild?.nodeType===3&&/\d{2}$/.test(text)) {
          const range=document.createRange(); range.setStart(n.firstChild,text.length-2);range.setEnd(n.firstChild,text.length);
          info.suffix={text:text.slice(-2),rect:box(range)};
        }
        offset+=text.length; return info;
      });
      const last=ink.lastChild;
      const tail=last?.nodeType===3 ? (()=>{const range=document.createRange();range.selectNodeContents(last);return {text:last.nodeValue,rect:box(range)};})():null;
      return {active:wrapper.dataset.highlight??null,hidden:mirror.hidden,ariaHidden:mirror.getAttribute('aria-hidden'),focused:document.activeElement===t,
        value:t.value,wrap:t.getAttribute('wrap'),textarea:metrics(t),mirror:metrics(mirror),editorStyle:style(t),mirrorStyle:style(mirror),inkStyle:style(ink),
        inkText:ink.textContent,tokens,tail,childTags:[...ink.querySelectorAll('*')].map(x=>x.tagName),point:point(t)};
    },
    completion(){
      const o=document.querySelector(dialogSelector),t=o?.querySelector('textarea'),l=o?.querySelector('[role="listbox"]');
      if(!t||!l)return null;
      const a=document.activeElement,live=t.getAttribute('aria-activedescendant');
      const options=[...l.querySelectorAll('[role="option"]')].map(n=>({id:n.id,text:n.textContent.trim(),selected:n.getAttribute('aria-selected'),pos:point(n)}));
      return {value:t.value,selection:[t.selectionStart,t.selectionEnd],focused:a===t,focusTag:a?.tagName,controls:t.getAttribute('aria-controls'),
        autocomplete:t.getAttribute('aria-autocomplete'),live,id:l.id,role:l.getAttribute('role'),hidden:l.hidden,visible:visible(l),label:l.getAttribute('aria-label'),options,liveInList:options.some(x=>x.id===live)};
    },
    snippet(){
      const d=document.querySelector(dialogSelector), t=d?.querySelector('textarea'), a=document.activeElement;
      const status=d?.querySelector('.typst-formula-editor__snippet-status');
      const counts=[...d?.querySelectorAll('select[data-snippet-count]')??[]].map(x=>({name:x.dataset.snippetCount,value:x.value,active:a===x,tag:x.tagName,label:x.getAttribute('aria-label'),point:point(x)}));
      if(!t||!status)return null;
      return {value:t.value,selection:[t.selectionStart,t.selectionEnd],selected:t.value.slice(t.selectionStart,t.selectionEnd),focus:a===t,
        focusTag:a?.tagName,focusControl:a?.dataset.snippetCount??a?.dataset.snippet??null,
        status:status.textContent,hidden:status.hidden,counts,buttons:[...d.querySelectorAll('button[data-snippet]')].map(x=>({name:x.dataset.snippet,point:point(x),text:x.textContent}))};
    },
    preferences(){
      const d=document.querySelector(dialogSelector),a=document.activeElement;
      if(!d)return null;
      const find=s=>d.querySelector(s), rows=[...d.querySelectorAll('[data-snippet-preference-row]')].map(r=>{
        const group=r.querySelector('input'), key=r.querySelector('select');
        return {id:r.dataset.snippetPreferenceRow,category:group?.value,shortcut:key?.value,shortcutDisabled:key?.disabled,
          categoryPos:point(group),shortcutPos:point(key),categoryFocus:a===group,shortcutFocus:a===key,index:key?.selectedIndex};
      });
      const button=id=>find(`button[data-snippet="${id}"]`);
      const group=button('mat')?.closest('[role="group"]'), label=group?.querySelector('[data-snippet-category]');
      return {formHidden:find('.typst-formula-editor__snippet-preferences')?.hidden,status:find('[data-snippet-preferences-status]')?.textContent,
        toggle:point(find('[data-snippet-preferences-toggle]')),save:point(find('[data-snippet-preferences-save]')),
        saveDisabled:find('[data-snippet-preferences-save]')?.disabled,close:point([...d.querySelectorAll('button')].find(n=>n.textContent.includes('Close preferences'))),
        rows,matTitle:button('mat')?.getAttribute('title'),matShortcut:button('mat')?.getAttribute('aria-keyshortcuts'),
        vectorTitle:button('vector')?.getAttribute('title'),vectorShortcut:button('vector')?.getAttribute('aria-keyshortcuts'),
        category:label?{text:label.textContent,visible:visible(label),children:label.children.length,html:label.innerHTML,aria:group.getAttribute('aria-label')}:null};
    },
    preferencePoint(selector){const n=document.querySelector(`${dialogSelector} ${selector}`);n?.scrollIntoView({block:'nearest'});return point(n);},
    pngTarget(id,source){const n=nodes(id,source)[0], svg=viewportSVG(n);if(!n||!svg)return null;
      const canvas=new OffscreenCanvas(1,1), ctx=canvas.getContext('2d');
      const color=getComputedStyle(n).getPropertyValue('--b3-theme-background').trim();ctx.fillStyle=color;ctx.fillRect(0,0,1,1);
      return {viewBox:svg.getAttribute('viewBox'),ink:[svg.getBBox().x,svg.getBBox().y,svg.getBBox().width,svg.getBBox().height],
        themeColor:color,themeRgba:[...ctx.getImageData(0,0,1,1).data],box:box(svg)};},
    pngModal(){const d=document.querySelector('[data-formula-png-options]');if(!d)return null;
      const active=document.activeElement;
      return {open:d.open,modal:d.matches(':modal'),label:d.getAttribute('aria-label'),status:d.querySelector('[role="status"]')?.textContent,
        opts:[...d.querySelectorAll('select[data-export-option]')].map(s=>({key:s.dataset.exportOption,value:s.value,index:s.selectedIndex,tag:s.tagName,focus:s===active})),
        buttons:[...d.querySelectorAll('button[data-formula-png-action]')].map(b=>({key:b.dataset.formulaPngAction,point:point(b),focus:b===active,label:b.textContent}))};},
    inlinePoint:(id,source)=>point(nodes(id,source)[0]),
    gutter(id,carrier){const b=[...editor(id)?.querySelectorAll('.protyle-gutters button[data-node-id]')??[]].find(b=>b.dataset.nodeId===carrier);
      return b?{...point(b),id:b.dataset.nodeId,type:b.dataset.type,label:b.getAttribute('aria-label'),symbol:b.querySelector('use')?.getAttribute('xlink:href')}:null;},
    menu:()=>[...document.querySelectorAll('#commonMenu button')].map(e=>({...point(e),id:e.dataset.id,caption:menuCaption(e)})),
    dialogButton(text){const b=[...document.querySelectorAll(`${dialogSelector} button`)].find(x=>x.textContent.includes(text));return point(b);},
    textarea:()=>point(document.querySelector(`${dialogSelector} textarea`)),
    notePoint:id=>point(noteNode(id)),
    focus(){const a=document.activeElement,n=getSelection()?.anchorNode,e=n?.nodeType===1?n:n?.parentElement;
      return {editable:!!a?.isContentEditable,fromHost:!!a?.closest('.protyle-wysiwyg'),inDraft:!!a?.closest(dialogSelector),
        selectionText:e?.closest('[data-type="NodeParagraph"]')?.textContent?.slice(0,100)??null};},
  };
  return true;
}

export async function run({page,origin,fixtures,entry,evalPage,waitUntil,api,ime=false,highlight=false,completion=false,snippets=false,preferences=false,pngMode=false,browser=null}) {
  if (pngMode) throw Error('Stock PNG acceptance driver is incomplete; no PNG lane was executed.');
  assert.match(origin,/^https?:\/\/127\.0\.0\.1:\d+$/);
  const read=expression=>evalPage(page,expression,10000);
  const obs=(name,...args)=>read(`window.__e202Stock.${name}(${args.map(a=>JSON.stringify(a)).join(',')})`);
  const wait=(fn,label,ms=12000)=>waitUntil(fn,ms,label);
  const net=entry.network=[], requests=new Map(), tasks=new Set();
  const preferencePath='/data/storage/petal/siyuan-typst-plugin-next/snippet-preferences.json';
  const preferenceDisk=`/fixture/workspace${preferencePath}`;
  const putFile='/api/file/putFile',getFile='/api/file/getFile';
  const isPreferenceRead=row=>{try{return preferences&&row.path===getFile&&JSON.parse(row.payload??'null')?.path===preferencePath;}catch{return false;}};
  const preferenceWrites=()=>net.filter(x=>x.path===putFile);
  const hash=value=>createHash('sha256').update(value).digest('hex');
  let approvedPreferenceWrite=null;
  entry.nativeWorkers=[];
  const lanes=entry.fixtures={};
  entry.notAssessed=['save','save shortcuts','host undo/redo','bridge','outside-fixture writes','clipboard before fixture write','OS or TSF IME'];
  let phase='boot';
  const allow=new Set(['/api/transactions/undoState','/api/notebook/touchEncryptedNotebooks','/api/notebook/lsNotebooks']);
  const mutation=path=> !allow.has(path) && (/^\/api\/transactions?$/.test(path)||
    /^\/api\/(?:block|attr|filetree|transactions?|notebook|file)\/(?!get|read|list|search|check|is|preview|export|glob)/i.test(path));
  const off=page.onEvent(({method,params:x})=>{
    if(method==='Target.attachedToTarget'&&x.targetInfo.type==='worker'&&x.targetInfo.url===`${origin}/plugins/siyuan-typst-plugin-next/typst-worker.mjs`) entry.nativeWorkers.push(x.targetInfo);
    if(method==='Network.requestWillBeSent') {
      const u=new URL(x.request.url);if(u.origin!==origin||!u.pathname.startsWith('/api/'))return;
      const row={phase,path:u.pathname,id:x.requestId,method:x.request.method,payload:x.request.postData??null,mutation:mutation(u.pathname)};
      net.push(row);requests.set(row.id,row);
      if(preferences&&row.path===putFile){
        let pending;pending=page.call('Network.getRequestPostData',{requestId:row.id}).then(r=>{row.postData=r.postData;})
          .catch(e=>row.postDataError=String(e)).finally(()=>tasks.delete(pending));tasks.add(pending);
      }
    } else if(method==='Network.responseReceived'&&requests.has(x.requestId)) requests.get(x.requestId).status=x.response.status;
    else if(method==='Network.loadingFailed'&&requests.has(x.requestId)) requests.get(x.requestId).error=x.errorText;
    else if(method==='Network.loadingFinished'&&requests.has(x.requestId)) {
      const row=requests.get(x.requestId);row.finished=true;
      if(row.mutation || isPreferenceRead(row) || /getBlock(?:Attrs|Kramdown)/.test(row.path)) {
        let task;task=page.call('Network.getResponseBody',{requestId:x.requestId}).then(body=>{const bytes=body.base64Encoded?Buffer.from(body.body,'base64').toString('utf8'):body.body;
          if(isPreferenceRead(row)) row.responseText=bytes; row.response=JSON.parse(bytes);})
          .catch(e=>row.bodyError=String(e)).finally(()=>tasks.delete(task));tasks.add(task);
      }
    }
  });
  const trueWrites=()=>net.filter(row=>row.mutation&&row!==approvedPreferenceWrite&&!(row.path==='/api/block/migrateLegacyMindmaps'&&row.status===200&&row.response?.code===0&&row.response.data?.converted===0&&row.response.data?.blocks?.length===0));
  const mouse=(pos,type,clickCount)=>page.call('Input.dispatchMouseEvent',{type,x:pos.x,y:pos.y,...(clickCount?{button:'left',buttons:type==='mousePressed'?1:0,clickCount}:{})});
  const click=async (pos,count=1)=>{assert.ok(pos?.hit,`native hit failed: ${JSON.stringify(pos)}`);await mouse(pos,'mouseMoved');
    for(let i=1;i<=count;i++){await mouse(pos,'mousePressed',i);await mouse(pos,'mouseReleased',i);}};
  const dispatch=(type,key,code,vk,modifiers)=>page.call('Input.dispatchKeyEvent',{type,key,code,windowsVirtualKeyCode:vk,nativeVirtualKeyCode:vk,modifiers});
  const key=async (key,code,vk,modifiers=0)=>{
    assert.ok(['a','Escape','Tab'].includes(key) || (ime||highlight||completion||snippets)&&['b','z','y','j','1','Enter','Home','ArrowRight'].includes(key) || (completion||snippets||preferences)&&['ArrowDown','ArrowLeft','Backspace'].includes(key) || preferences&&['Home','1','4','7'].includes(key) || pngMode&&['ArrowDown','ArrowUp'].includes(key),`${key} is not an allowed draft-only stock key`);
    assert.ok(key!=='Enter'||modifiers===0,'only plain Enter on the focused diagnostic is permitted');
    if(modifiers&2)await dispatch('rawKeyDown','Control','ControlLeft',17,2);
    if(modifiers&1)await dispatch('rawKeyDown','Alt','AltLeft',18,modifiers&3);
    if(modifiers&8)await dispatch('rawKeyDown','Shift','ShiftLeft',16,modifiers);
    // Chromium's real button activation needs Enter's keypress as well as keydown/up.
    if(key==='Enter') await page.call('Input.dispatchKeyEvent',{type:'keyDown',key,code,windowsVirtualKeyCode:vk,nativeVirtualKeyCode:vk,modifiers,text:'\r',unmodifiedText:'\r'});
    else await dispatch('rawKeyDown',key,code,vk,modifiers);
    await dispatch('keyUp',key,code,vk,modifiers);
    if(modifiers&8)await dispatch('keyUp','Shift','ShiftLeft',16,modifiers&~8);
    if(modifiers&1)await dispatch('keyUp','Alt','AltLeft',18,modifiers&~1);
    if(modifiers&2)await dispatch('keyUp','Control','ControlLeft',17,0);
  };
  const draft=()=>obs('dialog');
  const positive=box=>box?.width>0&&box?.height>0;
  const assertDraft=(d,text)=>{
    assert.equal(d?.value,text);
    const save=d.buttons.find(x=>/\bSave\b|保存/i.test(x.label));
    assert.equal(save?.disabled,true,'draft must expose no actionable save');
    assert.match(d.text,/Draft only/i);
    assert.match(d.text,/safe host save unavailable/i);
  };
  const screenshotFreeSVG=({preview})=>({viewBox:preview.viewBox,ink:preview.ink,signature:preview.signature});
  const nonempty=d=>d?.previewState==='idle'&&positive(d.preview?.rect)&&d.preview.signature.length>0&&d.preview.ink[2]>0&&d.preview.ink[3]>0;
  const readStorage=async(f,stage,out)=>{
    const attrs=await api('/api/attr/getBlockAttrs',{id:f.targetId});
    const result=await api('/api/block/getBlockKramdown',{id:f.targetId});
    const original=f.before.find(r=>r.id===f.targetId);
    assert.deepEqual(attrs,original.attrs,`${f.label} ${stage} target attrs changed`);
    assert.equal(result.kramdown,original.kramdown,`${f.label} ${stage} exact target Kramdown changed`);
    out[stage]={attrs,kramdown:result.kramdown};
  };
  const native=async f=>wait(async()=>{
    const s=entry.lastNative=await obs('native',f.docId,f.source,f.sibling);
    return s.frontend==='desktop'&&s.body&&s.sourceCount===1&&s.source===f.source&&s.sibling===f.sibling&&s.carrier===f.targetId&&positive(s.sourceBox)&&positive(s.siblingBox)?s:false;
  },`owned visible native ${f.label} formula and sibling`,20000);
  const open=async(f,out)=>{
    const start=(await obs('inputs')).length;
    if(f.label.startsWith('block')){
      const points=(await obs('aim',f.docId,f.source)).filter(x=>x.hit);
      assert.ok(points.length,'stock math block could not receive trusted hover');
      let i=0;
      out.gutter=await wait(async()=>{const b=entry.lastGutter=await obs('gutter',f.docId,f.targetId);if(b?.hit)return b;
        await mouse(points[i++%points.length],'mouseMoved');return false;},'genuine native formula gutter',6500);
      assert.ok(out.gutter.symbol==='#iconMath'||out.gutter.type==='NodeMathBlock'||/formula block/i.test(out.gutter.label??''));
      assert.equal(out.gutter.id,f.targetId);
      await click(out.gutter);
      let hovered=false;
      const item=out.nativeMenu=await wait(async()=>{
        const menu=entry.lastMenu=await obs('menu');
        const want=menu.find(x=>x.hit&&x.caption===menuCaption);
        if(want)return want;
        const plugin=menu.find(x=>x.hit&&x.caption==='Plugin');
        if(plugin&&!hovered){hovered=true;await mouse(plugin,'mouseMoved');}
        return false;
      },'stock Plugin → Edit formula draft',8000);
      assert.equal(hovered,true);await click(item);
    } else {
      const points=(await obs('aim',f.docId,f.source)).filter(x=>x.hit);
      await click((await obs('inlinePoint',f.docId,f.source))?.hit?await obs('inlinePoint',f.docId,f.source):points[0],2);
    }
    out.open=await wait(draft,`actual ${f.label} draft dialog`);
    assertDraft(out.open,f.source);
    assert.equal(out.open.focused,true);
    assert.match(out.open.type,f.label.startsWith('block')?/Edit block formula/:/Edit inline formula/);
    const seen=(await obs('inputs')).slice(start);
    assert.ok(seen.every(x=>x.trusted),JSON.stringify(seen));
    if(f.label.startsWith('block')){
      assert.ok(seen.some(x=>x.kind==='click'&&x.gutter&&x.block===f.targetId));
      assert.ok(seen.some(x=>x.kind==='click'&&x.menu&&x.caption===menuCaption));
    } else assert.ok(seen.some(x=>x.kind==='dblclick'&&x.inEditor&&x.block===f.targetId&&x.source===f.source));
    out.entryEvents=seen;
  };
  const runIme=async f=>{
    const evidence=entry.ime={kind:'Chromium CDP browser IME simulation; not OS/TSF',passed:false};
    const out={};
    phase='r178-ime-true-native-open'; await open(f,out); evidence.nativeOpen=out;
    const type=async text=>{
      assert.equal((await draft())?.focused,true);
      await key('a','KeyA',65,2); await page.call('Input.insertText',{text});
      assert.equal((await draft())?.value,text);
    };
    const exact=(text,label)=>wait(async()=>{const d=await draft();return d?.value===text&&d.focused&&d;},label,7000);
    const saveLocked=d=>assert.equal(d?.buttons.find(b=>/\bSave\b|保存/i.test(b.label))?.disabled,true);
    const inputStart=(await obs('inputs')).length;
    const baseline='x+(17)', provisional1='x+"h"', provisional2='x+"han"', committed='x+"漢"';
    phase='r178-ime-composition';
    await type(baseline);
    evidence.baseline=await wait(async()=>{const d=await draft();return d?.value===baseline&&nonempty(d)&&d;},'ready baseline before composition');
    await key('a','KeyA',65,2);
    const imeSet=text=>page.call('Input.imeSetComposition',{text,selectionStart:text.length,selectionEnd:text.length});
    const workerStart=(await obs('workerEvents')).length;
    await imeSet(provisional1);
    const composing=async(text,label)=>{
      const d=await exact(text,label); saveLocked(d); assert.match(d.previewText,/Composing/i); assert.equal(d.preview,null); return d;
    };
    evidence.first=await composing(provisional1,'first browser composition value');
    await imeSet(provisional2);
    evidence.second=await composing(provisional2,'updated browser composition value');
    evidence.keys=[];
    for (const [k,c,v,m] of [['b','KeyB',66,2],['j','KeyJ',74,1],['1','Digit1',49,1],['Escape','Escape',27,0]]) {
      const start=(await obs('inputs')).length;
      await key(k,c,v,m);
      const snapshot=await composing(provisional2,`browser composition preserved after ${k}`);
      const observed=(await obs('inputs')).slice(start).find(e=>e.kind==='keydown'&&e.key===k&&e.inDraft&&e.trusted);
      assert.ok(observed,`browser key ${k} not delivered`);
      assert.deepEqual(snapshot.selection,evidence.second.selection,`composition selection moved for ${k}`);
      evidence.keys.push({key:observed,snapshot});
    }
    await delay(450);
    evidence.composingWorkerEvents=(await obs('workerEvents')).slice(workerStart);
    assert.ok(evidence.composingWorkerEvents.every(e=>!e.source?.includes(provisional1)&&!e.source?.includes(provisional2)));
    await page.call('Input.insertText',{text:committed});
    evidence.committed=await wait(async()=>{const d=await draft();return d?.value===committed&&d.focused&&nonempty(d)&&d;},'native IME commit renders exact source');
    assertDraft(evidence.committed,committed);
    evidence.events=(await obs('inputs')).slice(inputStart);
    assert.equal(evidence.events.filter(e=>e.kind==='compositionstart'&&e.trusted&&e.inDraft).length,1);
    // Chromium reports the CDP insertText-generated compositionend as untrusted; the actual input is trusted.
    evidence.commitEnds=evidence.events.filter(e=>e.kind==='compositionend'&&e.inDraft);
    assert.equal(evidence.commitEnds.length,1);
    assert.equal(evidence.commitEnds[0].data,committed);
    for(const expected of [provisional2,committed]) assert.ok(evidence.events.some(e=>e.kind==='input'&&e.trusted&&e.inDraft&&e.isComposing&&e.value===expected));
    evidence.commitDispatches=(await obs('workerEvents')).slice(workerStart).filter(e=>e.kind==='compile'&&e.source.includes(committed));
    assert.equal(evidence.commitDispatches.length,1,'composition commit compiled more or less than once');
    await key('z','KeyZ',90,2);
    evidence.undo=await exact(baseline,'one draft undo restores baseline, not a provisional value');
    await key('y','KeyY',89,2);
    evidence.redo=await exact(committed,'one draft redo restores committed input');
    evidence.historyKeyEvents=(await obs('inputs')).slice(inputStart).filter(e=>e.kind==='keydown'&&['z','y'].includes(e.key));
    assert.deepEqual(evidence.historyKeyEvents.map(e=>[e.key,e.inDraft,e.ctrl,e.trusted]),[['z',true,true,true],['y',true,true,true]]);

    phase='r178-paired-brackets';
    await type(baseline);
    await key('Home','Home',36);
    for(let i=0;i<3;i++) await key('ArrowRight','ArrowRight',39);
    assert.deepEqual((await exact(baseline,'paired bracket initial caret')).selection,[3,3]);
    await key('j','KeyJ',74,1);
    const there=await exact(baseline,'Alt+J forward selection');
    assert.deepEqual(there.selection,[5,6]); assert.equal(there.selected,')');
    await key('j','KeyJ',74,1);
    const back=await exact(baseline,'Alt+J return selection');
    assert.deepEqual(back.selection,[2,3]); assert.equal(back.selected,'(');
    evidence.altJ={there,back};

    phase='r178-worker-diagnostic';
    const invalid=String.raw`\traw{#definitely-unknown-variable}`;
    const diagStart=(await obs('workerEvents')).length;
    await type(invalid);
    const diagnostic=evidence.diagnostic=await wait(async()=>{const d=await draft();
      return d?.value===invalid&&d.previewState==='diagnostics'&&d.diagnostics.some(x=>x.tag==='BUTTON'&&x.text.includes('definitely-unknown-variable'))&&d;
    },'native worker error with navigable Typst diagnostic');
    assertDraft(diagnostic,invalid);
    evidence.workerDiagnostic=(await obs('workerEvents')).slice(diagStart).filter(e=>e.source?.includes('definitely-unknown-variable'));
    assert.ok(evidence.workerDiagnostic.some(e=>e.kind==='compile'));
    assert.ok(evidence.workerDiagnostic.some(e=>e.kind==='result'&&e.trusted&&e.outcome!=='success'));
    const start=(await obs('inputs')).length;
    for(let i=0;i<14&&!((await draft())?.diagnostics.some(x=>x.tag==='BUTTON'&&x.focused));i++) await key('Tab','Tab',9);
    const armed=evidence.diagnosticFocus=await draft();
    assert.ok(armed?.diagnostics.some(x=>x.tag==='BUTTON'&&x.focused),'native Tab navigation did not reach diagnostic');
    await key('Enter','Enter',13);
    const jumped=evidence.diagnosticJump=await exact(invalid,'diagnostic Enter returns focus to draft');
    assertDraft(jumped,invalid); assert.equal(jumped.selected,'definitely-unknown-variable');
    evidence.diagnosticKeyboard=(await obs('inputs')).slice(start);
    assert.ok(evidence.diagnosticKeyboard.some(e=>e.kind==='keydown'&&e.key==='Enter'&&e.inDraft&&e.tag==='BUTTON'&&e.trusted));
    assert.ok(evidence.diagnosticKeyboard.some(e=>e.kind==='click'&&e.tag==='BUTTON'&&e.trusted));
    await type(baseline);
    const cleared=evidence.cleared=await exact(baseline,'editing retires old diagnostic');
    assertDraft(cleared,baseline); assert.deepEqual(cleared.diagnostics,[]);
    evidence.recovered=await wait(async()=>{const d=await draft();return d?.value===baseline&&d.focused&&nonempty(d)&&d;},'valid edited draft replaces diagnostics');
    const verify={}; await readStorage(f,'afterImeAndDiagnostic',verify); evidence.storage=verify;
    await key('Escape','Escape',27); await wait(async()=>!(await draft()),'normal Escape cancels after composition ended');
    await native(f); evidence.passed=true;
  };
  const runHighlight=async f=>{
    const h=entry.highlight={passed:false,kind:'stock native draft and Chromium CDP composition only'};
    h.open={}; phase='r179-highlight-open'; await open(f,h.open);
    const snap=()=>obs('highlight');
    const type=async text=>{
      assert.equal((await draft())?.focused,true);
      await key('a','KeyA',65,2); await page.call('Input.insertText',{text});
      assert.equal((await draft())?.value,text);
    };
    const mirrorOn=s=>s?.active==='on'&&!s.hidden&&s.focused;
    const geometry=s=>{
      assert.equal(s.ariaHidden,'true');assert.equal(s.mirrorStyle.pointer,'none');
      assert.equal(s.editorStyle.whiteSpace,'pre'); assert.equal(s.inkStyle.whiteSpace,'pre');
      assert.equal(s.wrap,'off');
      for(const k of ['width','height']) assert.equal(s.textarea[k],s.mirror[k],`mirror client ${k} differs`);
      for(const [axis,border] of [['x','clientLeft'],['y','clientTop']]) assert.ok(Math.abs(s.textarea.rect[axis]+s.textarea[border]-s.mirror.rect[axis])<0.5);
      // Chromium's textarea does not include trailing padding in long unwrapped content extent.
      // Compare text origins here and enforce the real extent/right-edge alignment below.
      for(const style of ['fontFamily','lineHeight','letterSpacing','tabSize','paddingLeft','paddingTop','paddingBottom']) assert.equal(s.editorStyle[style],s.inkStyle[style],`primary and mirror ${style} differ`);
    };
    const source='x+(17) + "漢<img src=x>"';
    phase='r179-highlight-tokens'; await type(source);
    h.initial=await wait(async()=>{const val=await snap();return mirrorOn(val)&&val.value===source&&val.inkText===source&&val;},'default colored mirror preserves exact native draft');
    geometry(h.initial);
    const string=h.initial.tokens.find(t=>t.kind==='string'&&t.text.includes('漢<img src=x>'));
    const number=h.initial.tokens.find(t=>t.kind==='number'&&t.text==='17');
    assert.ok(string&&number&&string.color!==number.color&&positive(string.rect)&&positive(number.rect));
    assert.equal(string.childElementCount,0);assert.ok(h.initial.childTags.every(t=>t==='SPAN'));
    assert.equal(h.initial.point.hit,true); assert.equal(h.initial.point.tag,'TEXTAREA');
    await click(h.initial.point); h.pointer=await snap(); assert.ok(h.pointer.focused&&h.pointer.value===source);
    const rgb=s=>s.match(/^rgb\((\d+), (\d+), (\d+)\)$/)?.slice(1).map(Number);
    const clip={x:Math.floor(h.initial.mirror.rect.x),y:Math.floor(h.initial.mirror.rect.y),
      width:Math.ceil(Math.max(string.rect.x+string.rect.width,number.rect.x+number.rect.width)-h.initial.mirror.rect.x+3),
      height:Math.ceil(Math.max(string.rect.y+string.rect.height,number.rect.y+number.rect.height)-h.initial.mirror.rect.y+3),scale:1};
    try {
      const png=await page.call('Page.captureScreenshot',{format:'png',fromSurface:true,clip});
      writeFileSync('/fixture/highlight-tokens.png',Buffer.from(png.data,'base64'),{flag:'wx'});
      h.screenshot={file:'highlight-tokens.png',clip};
      const samples=[string,number].map(t=>({kind:t.kind,text:t.text,rgb:rgb(t.color),rect:t.rect}));
      h.screenshot.samples=await read(`(async()=>{
        const clip=${JSON.stringify(clip)}, samples=${JSON.stringify(samples)};
        const image=new Image(); image.src=${JSON.stringify('data:image/png;base64,'+png.data)}; await image.decode();
        const canvas=new OffscreenCanvas(image.naturalWidth,image.naturalHeight), ctx=canvas.getContext('2d');ctx.drawImage(image,0,0);
        const sx=canvas.width/clip.width,sy=canvas.height/clip.height;
        return samples.map(row=>{
          const r=row.rect,d=ctx.getImageData(Math.max(0,Math.floor((r.x-clip.x)*sx)),Math.max(0,Math.floor((r.y-clip.y)*sy)),Math.max(1,Math.floor(r.width*sx)),Math.max(1,Math.floor(r.height*sy))).data;
          let exact=0,colored=0;for(let i=0;i<d.length;i+=4){
            const [a,b,c]=d.slice(i,i+3);if(row.rgb&&a===row.rgb[0]&&b===row.rgb[1]&&c===row.rgb[2])exact++;
            if(Math.max(a,b,c)-Math.min(a,b,c)>16)colored++;
          }return {...row,exact,colored};
        });
      })()`);
    } catch(error) {h.screenshot={...h.screenshot,error:String(error)};}
    if(h.screenshot?.samples)assert.ok(h.screenshot.samples.every(t=>t.exact>0&&t.colored>0),JSON.stringify(h.screenshot.samples));

    phase='r179-highlight-brackets';
    await key('Home','Home',36); for(let i=0;i<3;i++) await key('ArrowRight','ArrowRight',39);
    h.pair=await wait(async()=>{const s=await snap();const marked=s?.tokens.filter(t=>t.paired==='1');return marked?.length===2&&marked;},'both native bracket tokens are marked');
    assert.deepEqual(h.pair.map(x=>[x.text,x.offset]),[['(',2],[')',5]]);
    assert.ok(h.pair.every(x=>x.background!=='rgba(0, 0, 0, 0)'&&positive(x.rect)));

    phase='r179-highlight-scroll';
    const lone='// '+ 'a'.repeat(280);
    const multiline=['\\traw{', ...Array.from({length:16},(_,i)=>`${lone} ${i}`),'#rect(width: 12pt, height: 5pt, fill: red, stroke: none)','}',''].join('\n');
    assert.ok(multiline.length<16384); await type(multiline);
    await key('Home','Home',36);
    const field=(await snap()).point;
    assert.equal(field.hit,true);
    await page.call('Input.dispatchMouseEvent',{type:'mouseWheel',x:field.x,y:field.y,deltaX:430,deltaY:220});
    h.scrolled=await wait(async()=>{
      const s=await snap();return mirrorOn(s)&&s.textarea.scrollLeft>0&&s.textarea.scrollTop>0&&
        s.textarea.scrollLeft===s.mirror.scrollLeft&&s.textarea.scrollTop===s.mirror.scrollTop&&s;
    },'native multiline wheel scroll mirror axes both match');
    geometry(h.scrolled);
    assert.equal(h.scrolled.inkText,multiline+'\u200b');
    assert.equal(h.scrolled.tail?.text,'\u200b');
    assert.ok(h.scrolled.tail.rect.y>=h.scrolled.tokens.at(-1).rect.y);
    assert.equal(h.scrolled.mirror.scrollHeight,h.scrolled.textarea.scrollHeight,'last newline height mismatch');
    h.horizontalExtentDelta=h.scrolled.mirror.scrollWidth-h.scrolled.textarea.scrollWidth;
    await page.call('Input.dispatchMouseEvent',{type:'mouseWheel',x:field.x,y:field.y,deltaX:10000,deltaY:0});
    h.rightEdge=await wait(async()=>{
      const s=await snap();return mirrorOn(s)&&s.textarea.scrollLeft>=s.textarea.scrollWidth-s.textarea.width-1&&
        s.textarea.scrollLeft===s.mirror.scrollLeft&&s.textarea.scrollTop===s.mirror.scrollTop&&s;
    },'mirror remains aligned at the real native textarea horizontal end');
    h.rightEdgeUnreachableMirrorPx=h.rightEdge.mirror.scrollWidth-h.rightEdge.mirror.width-h.rightEdge.mirror.scrollLeft;
    const rightClip=h.rightEdge.mirror.rect;
    h.rightEdgeSuffixes=h.rightEdge.tokens.filter(t=>t.suffix?.rect.y>=rightClip.y &&
      t.suffix.rect.y+t.suffix.rect.height<=rightClip.y+rightClip.height).map(({suffix})=>({
        ...suffix, clipRight:rightClip.x+rightClip.width,
        outsideAdvancePx:Math.max(0,suffix.rect.x+suffix.rect.width-rightClip.x-rightClip.width),
        visibleWidth:Math.max(0,Math.min(suffix.rect.x+suffix.rect.width,rightClip.x+rightClip.width)-Math.max(suffix.rect.x,rightClip.x))}));
    assert.ok(h.rightEdgeSuffixes.length&&h.rightEdgeSuffixes.every(x=>x.visibleWidth>=x.rect.width-0.5),'right-edge suffix advance extends beyond ordinary subpixel rounding');
    h.rightEdgeVerticalExtentDelta=h.rightEdge.mirror.scrollHeight-h.rightEdge.textarea.scrollHeight;

    phase='r179-highlight-fallback';
    const tooLong=`\\traw{// ${'q'.repeat(16410)}\n#rect(width: 12pt, height: 5pt, fill: red, stroke: none)}`;
    await type(tooLong);
    const disabled=await wait(async()=>{const s=await snap();return s?.value===tooLong&&s.active===null&&s.hidden&&s;},'over-bound native textarea visible');
    assert.ok(disabled.focused&&disabled.editorStyle.color!=='rgba(0, 0, 0, 0)'&&disabled.tokens.length===0&&disabled.point.hit);
    h.oversize={length:disabled.value.length,color:disabled.editorStyle.color,hidden:disabled.hidden,active:disabled.active};
    await type(source);
    h.recovered=await wait(async()=>{const s=await snap();return mirrorOn(s)&&s.value===source&&s.inkText===source&&s;},'bounded syntax mirror recovers');
    geometry(h.recovered);

    phase='r179-highlight-ime';
    const start=(await obs('inputs')).length;
    await key('a','KeyA',65,2);
    const composing='x+"han"', committed='x+"漢"';
    await page.call('Input.imeSetComposition',{text:composing,selectionStart:composing.length,selectionEnd:composing.length});
    h.composing=await wait(async()=>{const s=await snap(), d=await draft();return s?.value===composing&&s.active===null&&s.hidden&&d?.previewText.includes('Composing')&&s;},'composition hides highlighting with visible native provisional input');
    assert.ok(h.composing.focused&&h.composing.editorStyle.color!=='rgba(0, 0, 0, 0)');
    await page.call('Input.insertText',{text:committed});
    h.committed=await wait(async()=>{const s=await snap();return mirrorOn(s)&&s.value===committed&&s.inkText===committed&&s;},'committed CJK reappears in syntax mirror');
    h.imeEvents=(await obs('inputs')).slice(start);
    assert.ok(h.imeEvents.some(e=>e.kind==='input'&&e.trusted&&e.isComposing&&e.value===committed));
    assert.equal(h.imeEvents.filter(e=>e.kind==='compositionend').length,1);
    assertDraft(await draft(),committed);
    const store={}; await readStorage(f,'afterHighlight',store); h.storage=store;
    await key('Escape','Escape',27); await wait(async()=>!(await draft()),'stock draft closes without write');
    await native(f); h.completed=true;
    assert.equal(h.horizontalExtentDelta,0,'long unwrapped width mismatch');
    assert.equal(h.rightEdgeUnreachableMirrorPx,0,'right-edge mirror extent mismatch');
    assert.equal(h.rightEdgeVerticalExtentDelta,0,'right-edge vertical extent mismatch');
    h.passed=true;
  };
  const runCompletion=async(f,katex)=>{
    const c=entry.completion={passed:false,lookup:{},suppressed:{}};
    const k=(name,modifier=0)=>{const [code,vk]={ArrowRight:['ArrowRight',39],ArrowLeft:['ArrowLeft',37],ArrowDown:['ArrowDown',40],Home:['Home',36],Enter:['Enter',13],Escape:['Escape',27],Tab:['Tab',9],a:['KeyA',65],z:['KeyZ',90],y:['KeyY',89]}[name];return key(name,code,vk,modifier);};
    const snap=async()=>{const s=await obs('completion');c.last=s;return s;};
    const dismiss=s=>s?.hidden&&!s.visible&&s.options.length===0&&s.live===null;
    const add=text=>page.call('Input.insertText',{text});
    const type=async text=>{if(!(await draft()).focused)await click(await obs('textarea')); await k('a',2);await add(text);assert.equal((await draft()).value,text);};
    const at=async index=>{await k('Home');for(let i=0;i<index;i++) await k('ArrowRight');assert.deepEqual((await snap()).selection,[index,index]);};
    const suggest=async(first,label)=>{
      const s=await wait(async()=>{const x=await snap();return x?.focused&&!x.hidden&&x.visible&&x.liveInList&&(!first||first.test(x.options[0]?.text??''))&&x;},label,6000);
      assert.ok(s.id&&s.controls===s.id&&s.autocomplete==='list'&&s.role==='listbox'&&s.liveInList);
      assert.deepEqual(s.options.filter(x=>x.selected==='true').map(x=>x.id),[s.live]); return s;
    };
    const gone=(value,label)=>wait(async()=>{const s=await snap();return s?.value===value&&dismiss(s)&&s;},label,6500);
    const keys=async start=>(await obs('inputs')).slice(start).filter(x=>x.kind==='keydown'&&x.trusted&&x.inDraft);
    c.open={};phase='r180-completion-open';await open(f,c.open);
    phase='r180-completion-lookup';
    for(const [text,expected] of [['alp',/^alpha(?:\s|$)/],['nab',/^nabla(?:\s|$)/],['mat',/^mat(?:\s|$)/],['cas',/^cases(?:\s|$)/],['su',/^sum(?:\s|$)/],['inte',/^integral(?:\s|$)/]]) {
      await type(text);c.lookup[text]=await suggest(expected,`first suggestion ${text}`);
    }
    await type('p');c.arrowBefore=await suggest(null,'multiple real options');assert.ok(c.arrowBefore.options.length>1);
    let start=(await obs('inputs')).length;
    await k('ArrowDown');c.arrowAfter=await suggest(null,'ArrowDown active descendant');
    assert.equal(c.arrowAfter.value,'p');assert.equal(c.arrowAfter.options.findIndex(x=>x.id===c.arrowAfter.live),1);
    assert.ok((await keys(start)).some(x=>x.key==='ArrowDown'&&x.tag==='TEXTAREA'));
    await type('alp');const row=(await suggest(/^alpha(?:\s|$)/,'real alpha row is clickable')).options[0];
    start=(await obs('inputs')).length;await click(row.pos);
    c.pointer={row,accepted:await gone('alpha','real pointer option accepts text'),events:(await obs('inputs')).slice(start)};
    assert.ok(c.pointer.accepted.focused&&c.pointer.events.some(x=>x.kind==='click'&&x.trusted&&x.inDraft));

    phase='r180-completion-unicode';
    const prefix='x + ',suffix=' + y',alias='梯度',empty=prefix+suffix,original=prefix+alias+suffix,replacement=prefix+'nabla'+suffix;
    const place=async text=>{await type(empty);await at(prefix.length);await add(text);};
    await place(alias);c.alias=await suggest(/^nabla(?:\s|$)/,'CJK alias targets nabla');
    assert.equal(c.alias.value,original);assert.deepEqual(c.alias.selection,[6,6]);
    start=(await obs('inputs')).length;await k('Enter');c.accepted=await gone(replacement,'Enter applies alias and preserves neighbours');
    assert.ok(c.accepted.focused);assert.deepEqual(c.accepted.selection,[9,9]);assert.ok((await keys(start)).some(x=>x.key==='Enter'&&x.tag==='TEXTAREA'));
    await k('z',2);c.undo=await gone(original,'one draft undo restores alias');
    await k('y',2);c.redo=await gone(replacement,'one draft redo restores symbol');

    phase='r180-completion-stale';
    await place('alp');c.leased=await suggest(/^alpha(?:\s|$)/,'candidate before caret move');
    await k('ArrowLeft');c.moved=await gone(prefix+'alp'+suffix,'new caret dismisses old option');
    assert.deepEqual(c.moved.selection,[6,6]);
    start=(await obs('inputs')).length;await k('Enter');
    c.unconsumedEnter=await gone(prefix+'al\np'+suffix,'native Enter inserts only newline without stale replacement');
    assert.ok((await keys(start)).some(x=>x.key==='Enter'&&x.tag==='TEXTAREA'));
    await place('alp');await suggest(/^alpha(?:\s|$)/,'candidate before selection change');
    await k('ArrowLeft',8);c.staleSelection=await gone(prefix+'alp'+suffix,'new selection dismisses old option');
    assert.deepEqual(c.staleSelection.selection,[6,7]);
    const tab=async(value,label)=>{await k('Tab');return wait(async()=>{const x=await snap();return x?.value===value&&!x.focused&&dismiss(x)&&x;},label);};
    c.unconsumedTab=await tab(prefix+'alp'+suffix,'native Tab leaves stale selected text unharmed');
    assert.equal(c.unconsumedTab.focusTag,'BUTTON');

    phase='r180-completion-suppressed';
    await type('alpha');c.suppressed.canonical=await gone('alpha','full canonical alpha does not offer other suggestions');c.canonicalTab=await tab('alpha','native Tab leaves canonical token unharmed');
    for(const [name,left,middle,right] of [['string','"','alp','"'],['comment','// ','alp',''],['midword','','alp','haish']]){
      await type(left+right);await at(left.length);await add(middle);
      c.suppressed[name]=await gone(left+middle+right,`${name} not eligible at the exact insertion caret`);
      assert.deepEqual(c.suppressed[name].selection,[left.length+middle.length,left.length+middle.length]);
    }

    phase='r180-completion-ime';
    await type(empty);await at(prefix.length);start=(await obs('inputs')).length;
    await page.call('Input.imeSetComposition',{text:alias,selectionStart:alias.length,selectionEnd:alias.length});
    c.imeInterim=await gone(original,'Chromium provisional CJK alias shows no list');assert.match((await draft()).previewText,/Composing/i);
    await add(alias);c.imeCommit=await suggest(/^nabla(?:\s|$)/,'Chromium committed CJK alias shows list');assert.equal(c.imeCommit.value,original);
    c.imeEvents=(await obs('inputs')).slice(start);
    assert.equal(c.imeEvents.filter(x=>x.kind==='compositionend').length,1);
    assert.ok(c.imeEvents.some(x=>x.kind==='input'&&x.trusted&&x.isComposing&&x.value===original));
    assertDraft(await draft(),original);
    await click(await obs('dialogButton','Cancel'));await wait(async()=>!(await draft()),'close completion draft without writes');await native(f);

    phase='r180-completion-katex';
    await read(`window.openFileByURL('siyuan://blocks/${katex.docId}')`);
    c.katex={native:await wait(async()=>{const s=await obs('native',katex.docId,katex.source,katex.sibling);
      return s?.carrier===katex.targetId&&s?.source===katex.source&&positive(s.katexBox)&&!s.sourceBox&&s;},'ordinary stock KaTeX before opening draft')};
    await open(katex,c.katex);
    await type('nab');await suggest(/^nabla(?:\s|$)/,'KaTeX nabla suggestion');await k('Enter');
    c.katex.defaultDialect=await gone(String.raw`\nabla`,'plain KaTeX completes with command slash');
    await type(String.raw`\t{}`);await at(3);await add('nab');await suggest(/^nabla(?:\s|$)/,'wrapped Typst on KaTeX target');await k('Enter');
    c.katex.typstWrapper=await gone(String.raw`\t{nabla}`,'explicit wrapper retains Typst dialect');assertDraft(await draft(),String.raw`\t{nabla}`);
    await k('Escape');await wait(async()=>!(await draft()),'close KaTeX draft without saving');
    c.storage={};await readStorage(f,'inlineAfterCompletion',c.storage);await readStorage(katex,'katexAfterCompletion',c.storage);c.passed=true;
  };
  const runSnippets=async f=>{
    const q=entry.snippets={passed:false};
    const k=(name,mod=0)=>{const [code,vk]={Tab:['Tab',9],ArrowDown:['ArrowDown',40],Backspace:['Backspace',8],a:['KeyA',65],z:['KeyZ',90],y:['KeyY',89],Escape:['Escape',27]}[name];return key(name,code,vk,mod);};
    const state=async()=>{const s=await obs('snippet');q.last=s;return s;};
    const add=text=>page.call('Input.insertText',{text});
    const field=(source,text,index,total,label)=>wait(async()=>{
      const s=await state();return s?.value===source&&s.focus&&s.selected===text&&!s.hidden&&s.status.includes(`Field ${index}/${total}`)&&s;
    },label,6500);
    const clear=async()=>{
      if(!(await draft())?.focused)await click(await obs('textarea'));
      await k('a',2);await k('Backspace');
      assert.equal((await draft()).value,'');
    };
    const button=async name=>{
      const match=await wait(async()=>{const s=await state();return s?.buttons.find(x=>x.name===name&&x.point?.hit);},`native snippet button ${name}`);
      await click(match.point); return match;
    };
    const render=async(source,search,label)=>{
      const d=await wait(async()=>{const x=await draft();return x?.value===source&&nonempty(x)&&x;},`native Worker rendered ${label}`,15000);
      const requests=(await obs('workerEvents')).filter(x=>x.source?.includes(search));
      assert.ok(requests.some(x=>x.kind==='result'&&x.trusted&&x.outcome==='success'),`${label}: absent actual successful native Worker message`);
      assertDraft(d,source);return {geometry:screenshotFreeSVG(d),worker:requests};
    };
    q.open={}; phase='r181-snippets-open'; await open(f,q.open);
    await clear();
    phase='r181-snippets-counts';
    q.counts={};
    for(const name of ['rows','columns','cases']){
      for(let i=0;i<12&&!(await state())?.counts.some(x=>x.name===name&&x.active);i++)await k('Tab');
      const before=(await state()).counts.find(x=>x.name===name);
      assert.ok(before.active&&before.tag==='SELECT'&&before.value==='2'&&before.label);
      await k('ArrowDown');
      const after=await wait(async()=>{const x=(await state())?.counts.find(x=>x.name===name);return x?.active&&x.value==='3'&&x;},`native ${name} control changed to 3`);
      q.counts[name]={before,after};
    }
    q.countKeys=(await obs('inputs')).filter(x=>x.kind==='keydown'&&x.key==='ArrowDown'&&x.tag==='SELECT');
    assert.equal(q.countKeys.length,3);assert.ok(q.countKeys.every(e=>e.trusted&&e.inDraft));

    phase='r181-snippets-matrix';
    const matrix='mat(11, 12, 13; 21, 22, 23; 31, 32, 33)';
    const labels=['11','12','13','21','22','23','31','32','33'];
    q.insertMatrix=await button('mat');
    q.fields=[await field(matrix,'11',1,9,'matrix consists of all 3×3 cells')];
    q.matrixInitial=await render(matrix,matrix,'initial 3×3 matrix');
    await add('1111');
    let edited=matrix.replace('11','1111');
    for(let i=1;i<labels.length;i++){
      await k('Tab');q.fields.push(await field(edited,labels[i],i+1,9,`matrix field ${labels[i]} rebased and focused`));
      if(i===4){
        await add('222222');edited=edited.replace('22','222222');
        await k('Tab');q.forwardAfterEdit=await field(edited,'23',6,9,'later fields rebase after longer replacement');
        await k('Tab',8);q.reverseAfterEdit=await field(edited,'222222',5,9,'Shift+Tab returns to edited field');
      }
    }
    q.matrixEdited=await render(edited,edited,'edited 3×3 matrix');
    await k('Tab');
    q.exitField=await wait(async()=>{const s=await state();return s?.value===edited&&s.hidden&&s.focus&&s.selection[0]===edited.length&&s.selection[1]===edited.length&&s;},'final placeholder Tab releases session and places caret');
    await k('Tab');
    q.exitFocus=await wait(async()=>{const s=await state();return s?.value===edited&&s.hidden&&!s.focus&&s.focusTag==='SELECT'&&s;},'next native Tab moves focus to a count control');

    phase='r181-snippets-nested';
    await clear(); await button('mat');
    q.outer=await field(matrix,'11',1,9,'outer field before nested vector');
    await button('vector');
    const nested=matrix.replace('11','vec(x, y, z)');
    q.inner=await field(nested,'x',1,3,'vector inserted within current matrix field');
    q.nestedRender=await render(nested,nested,'nested matrix/vector');
    await k('z',2);q.undo=await field(matrix,'11',1,9,'draft undo restores outer field');
    await k('y',2);q.redo=await field(nested,'x',1,3,'draft redo restores nested field');
    await k('Tab');q.innerSecond=await field(nested,'y',2,3,'restored inner field 2');
    await k('Tab');q.innerThird=await field(nested,'z',3,3,'restored inner field 3');
    await k('Tab');q.returnOuter=await field(nested,'12',2,9,'Tab past inner vector resumes parent matrix');

    phase='r181-snippets-cases';
    await clear();q.insertCases=await button('casesn');
    const cases='cases(v_(1) & c_(1), v_(2) & c_(2), v_(3) & c_(3))';
    const fields=['v_(1)','c_(1)','v_(2)','c_(2)','v_(3)','c_(3)'];
    q.casesFields=[];
    for(let i=0;i<fields.length;i++){
      if(i)await k('Tab');q.casesFields.push(await field(cases,fields[i],i+1,6,`cases placeholder ${i+1}`));
    }
    q.casesRender=await render(cases,cases,'three cases seeded with valid Typst subscripts');
    await clear(); q.insertVector=await button('vector');
    const vec='vec(x, y, z)';
    q.vector=await field(vec,'x',1,3,'standalone vector selects first field');
    q.vectorRender=await render(vec,vec,'standalone vector');

    phase='r181-snippets-ime-observation';
    const start=(await obs('inputs')).length;
    await page.call('Input.imeSetComposition',{text:'han',selectionStart:3,selectionEnd:3});
    q.ime={interim:await wait(async()=>{const s=await state();return s?.value==='vec(han, y, z)'&&s;},'browser simulated composition changes first vector field'),preview:(await draft()).previewText};
    await k('Tab');
    q.ime.afterTab=await state();q.ime.events=(await obs('inputs')).slice(start);
    q.ime.placeholderDidNotAdvance=!q.ime.afterTab?.status?.includes('Field 2/3');
    assert.ok(q.ime.placeholderDidNotAdvance,'composing Tab advanced snippet placeholder');
    // Browser default focus movement is logged separately; no OS input method/TSF behavior is claimed.
    if(q.ime.afterTab?.focus&&q.ime.afterTab.value==='vec(han, y, z)'&&(await draft()).previewText.includes('Composing')){
      await add('漢');q.ime.committed=await wait(async()=>{const s=await state();return s?.value==='vec(漢, y, z)'&&s;},'browser IME committed input');
    }
    await click(await obs('dialogButton','Cancel'));
    if(await draft())await click(await obs('dialogButton','Cancel'));
    await wait(async()=>!(await draft()),'cancel snippet draft without saving');
    q.storage={};await readStorage(f,'afterSnippets',q.storage);await native(f);q.passed=true;
  };
  const runPreferences=async f=>{
    const w=entry.preferences={passed:false};
    const state=async()=>{const s=await obs('preferences');w.last=s;return s;};
    const disk=()=>existsSync(preferenceDisk)?readFileSync(preferenceDisk):null;
    const parent=preferenceDisk.slice(0,preferenceDisk.lastIndexOf('/'));
    const directory=()=>Object.fromEntries(readdirSync(parent,{withFileTypes:true}).sort((a,b)=>a.name.localeCompare(b.name)).map(e=>[e.name,e.isFile()?hash(readFileSync(`${parent}/${e.name}`)):'directory']));
    const k=(name,modifier=0)=>{const [code,vk]={a:['KeyA',65],Tab:['Tab',9],Home:['Home',36],ArrowDown:['ArrowDown',40],Escape:['Escape',27],'1':['Digit1',49],'4':['Digit4',52],'7':['Digit7',55]}[name];return key(name,code,vk,modifier);};
    const point=async selector=>wait(async()=>{const p=await obs('preferencePoint',selector);return p?.hit&&p;},`genuine preference control ${selector}`,6500);
    const pick=async selector=>click(await point(selector));
    const row=(s,id)=>s.rows.find(r=>r.id===id);
    const focusSelect=async id=>{
      for(let i=0;i<20&&!row(await state(),id).shortcutFocus;i++)await k('Tab');
      const x=row(await state(),id);
      assert.ok(x.shortcutFocus&&!x.shortcutDisabled,`native select ${id} not focused`);return x;
    };
    const select=async(id,index)=>{
      const before=await focusSelect(id), start=(await obs('inputs')).length;
      await k('Home'); for(let i=0;i<index;i++) await k('ArrowDown');
      const after=await wait(async()=>{const r=row(await state(),id);return r.shortcutFocus&&r.index===index&&r.shortcut===(index?String(index):'')&&r;},`closed native SELECT ${id} chose ${index||'Off'}`);
      const native=(await obs('inputs')).slice(start).filter(x=>x.tag==='SELECT'&&x.kind==='keydown'&&x.trusted);
      assert.ok(native.some(x=>x.key==='Home'));assert.equal(native.filter(x=>x.key==='ArrowDown').length,index);
      return {before,after,native};
    };
    const ready=()=>wait(async()=>{const x=await state();return x&&!x.formHidden&&!x.saveDisabled&&x.status.includes('Shortcuts apply only')&&x;},'preference form finished fresh storage read');
    const confirmedRead=phaseStart=>net.slice(phaseStart).filter(x=>isPreferenceRead(x)&&x.status===200&&x.responseText!==undefined);
    const literal='线代 <b>literal</b>';
    const expected={version:1,items:[{id:'mat',category:literal,shortcut:'7'},{id:'casesn',category:'',shortcut:'2'},
      {id:'aligned',category:'',shortcut:'3'},{id:'vector',category:'',shortcut:null}]};
    const saves=s=>/Saved and verified/.test(s?.status??'');
    const fileIsExact=(r,bytes)=>r.responseText!==undefined&&Buffer.from(r.responseText).equals(bytes);
    const multipartHasPath=row=>[row.payload,row.postData].some(t=>typeof t==='string'&&t.includes('name="path"')&&t.includes(`\r\n${preferencePath}\r\n`));
    w.diskAtStart=directory();assert.equal(disk(),null,'preference file was not freshly absent');
    w.open={};phase='r182-preferences-open';await open(f,w.open);
    await pick('[data-snippet-preferences-toggle]'); w.defaults=await ready();
    w.originalMissing=await wait(()=>net.find(x=>isPreferenceRead(x)&&x.finished&&[200,202,404].includes(x.status)&&x.response?.code===404&&typeof x.response.msg==='string'),
      'original stock getFile proves an explicit missing-file response');
    assert.equal(row(w.defaults,'mat').shortcut,'1');assert.equal(row(w.defaults,'vector').shortcut,'4');
    assert.equal(row(w.defaults,'mat').category,'');assert.equal(preferenceWrites().length,0);assert.equal(disk(),null);
    await pick('input[data-snippet-category-for="mat"]');assert.ok(row(await state(),'mat').categoryFocus);
    await k('a',2);await page.call('Input.insertText',{text:literal});
    assert.equal(row(await state(),'mat').category,literal);
    phase='r182-preferences-conflict';
    w.conflictChoice=await select('mat',4);await pick('[data-snippet-preferences-save]');
    w.conflict=await wait(async()=>{const s=await state();return s?.status.includes('Duplicate shortcut')&&s;},'duplicate Alt+4 rejected before private write');
    assert.equal(preferenceWrites().length,0);assert.equal(disk(),null);assert.deepEqual(directory(),w.diskAtStart);
    w.conflictPutCount=0;

    phase='r182-preferences-private-save';
    await pick('input[data-snippet-category-for="mat"]');
    w.matrixChoice=await select('mat',7);w.vectorChoice=await select('vector',0);
    const beforeWrite=net.length;await pick('[data-snippet-preferences-save]');
    w.privateSave=await wait(async()=>{
      const s=await state(); if(s?.status.includes('Save not confirmed')||s?.status.includes('Preference read unavailable'))throw Error(`actual stock status: ${s.status}`);
      const put=preferenceWrites()[0];return saves(s)&&put?.response?.code===0&&put.status===200&&put.finished&&confirmedRead(beforeWrite).some(x=>x.response?.version===1)&&{status:s,put};
    },'actual native preference save and verified readback',15000);
    const put=w.privateSave.put;assert.equal(preferenceWrites().length,1);assert.equal(put.method,'POST');
    assert.ok(multipartHasPath(put),'cannot prove actual multipart upload path');
    const bytes=disk();assert.ok(bytes);w.diskAfterSave={sha256:hash(bytes),text:bytes.toString('utf8')};
    assert.deepEqual(JSON.parse(w.diskAfterSave.text),expected);
    w.confirmingRead=confirmedRead(beforeWrite).find(r=>net.indexOf(r)>net.indexOf(put)&&fileIsExact(r,bytes));
    assert.ok(w.confirmingRead,'actual stock confirming getFile did not return byte-identical content');
    approvedPreferenceWrite=put;
    const verifyCategory=x=>{
      assert.ok(x?.category?.visible); assert.deepEqual(x.category,{text:literal,visible:true,children:0,html:'线代 &lt;b&gt;literal&lt;/b&gt;',aria:literal});
      assert.equal(x.matShortcut,'Alt+7');assert.equal(x.matTitle,'Alt+7');assert.equal(x.vectorShortcut,null);assert.equal(x.vectorTitle,null);
    };
    verifyCategory(w.privateSave.status);

    phase='r182-preferences-shortcuts';
    await click((await state()).close);
    await click(await obs('textarea'));
    const before=(await draft()).value;
    w.negativeKeys=[];
    for(const [digit,mods] of [['7',3],['1',1],['4',1]]){
      if(!(await draft())?.focused)await click(await obs('textarea'));
      assert.equal((await draft())?.focused,true);
      const start=(await obs('inputs')).length;await k(digit,mods);
      const d=await draft(), sh=await obs('snippet');assert.equal(d?.value,before);assert.ok(sh.hidden);
      const event=(await obs('inputs')).slice(start).find(x=>x.kind==='keydown'&&x.key===digit&&x.alt&&x.ctrl===Boolean(mods&2)&&x.inDraft&&x.tag==='TEXTAREA'&&x.trusted);
      assert.ok(event,`${mods}/${digit} missing trusted key`);w.negativeKeys.push({event,unchanged:d.value,focusedAfter:d.focused,activeAfter:d.activeClass});
    }
    if(!(await draft())?.focused)await click(await obs('textarea'));
    assert.equal((await draft())?.focused,true);
    await k('a',2); const begin=(await obs('inputs')).length;await k('7',1);
    w.positive=await wait(async()=>{const s=await obs('snippet');return s?.value==='mat(11, 12; 21, 22)'&&s.selected==='11'&&s.focus&&s.status.includes('Field 1/4')&&s;},'trusted custom Alt+7 inserts actual matrix snippet');
    w.positiveKey=(await obs('inputs')).slice(begin).find(x=>x.kind==='keydown'&&x.key==='7'&&x.alt&&!x.ctrl&&x.inDraft&&x.trusted);
    assert.ok(w.positiveKey);assertDraft(await draft(),w.positive.value);

    phase='r182-preferences-reopen';
    await click(await obs('dialogButton','Cancel'));await wait(async()=>!(await draft()),'close native draft');
    const reopenStart=net.length;w.reopen={};await open(f,w.reopen);
    w.reopen.group=await wait(async()=>{const s=await state();return s?.matShortcut==='Alt+7'&&s.category?.text===literal&&s;},'fresh draft loads persisted group and bindings');
    verifyCategory(w.reopen.group);
    w.reopen.read=await wait(()=>confirmedRead(reopenStart).find(r=>fileIsExact(r,bytes)), 'actual fresh getFile response on reopened editor');
    await pick('[data-snippet-preferences-toggle]');w.reopen.form=await ready();
    assert.equal(row(w.reopen.form,'mat').category,literal);assert.equal(row(w.reopen.form,'mat').shortcut,'7');assert.equal(row(w.reopen.form,'vector').shortcut,'');
    await click((await state()).close);await click(await obs('dialogButton','Cancel'));
    await wait(async()=>!(await draft()),'close reopened draft without notes writes');
    w.diskAfterReopen=directory();assert.deepEqual(w.diskAfterReopen,{...w.diskAtStart,'snippet-preferences.json':hash(bytes)});
    assert.equal(preferenceWrites().length,1);assert.ok(disk().equals(bytes));
    w.storage={};await readStorage(f,'afterPrivatePreferences',w.storage);await native(f);w.passed=true;
  };
  try {
    await page.call('Network.enable',{maxPostDataSize:65536});
    await page.call('Target.setAutoAttach',{autoAttach:true,waitForDebuggerOnStart:false,flatten:true,filter:[{type:'worker'},{exclude:true}]});
    assert.equal(await read(`(${install})(${JSON.stringify(origin)},${pngMode})`),true);
    entry.stockRegistry=await obs('registry');
    if(entry.stockRegistry.count===1) {
      assert.equal(entry.stockRegistry.register,'undefined');
      assert.equal(entry.stockRegistry.unregister,'undefined');
    }
    for(const f of fixtures.filter(f=>!pngMode&&f.label!=='block-katex')){
      assert.match(f.docId,/^\d{14}-[a-z0-9]{7}$/);assert.match(f.targetId,/^\d{14}-[a-z0-9]{7}$/);
      const out=lanes[f.label]={storage:{},previews:{},passed:false};
      phase=`${f.label}-native-open`;
      await read(`window.openFileByURL('siyuan://blocks/${f.docId}')`);
      out.nativeBefore=await native(f);
      phase=`${f.label}-draft-entry`;await open(f,out);
      const dimensions=f.label==='block'?[47,19]:[29,13], rawText=raw(...dimensions);
      for(const [kind,text] of [['plain','x+17'],['wrapped',String.raw`\t{x+17}`],['raw',rawText]]){
        phase=`${f.label}-draft-${kind}`;
        const previous=await draft();
        assert.equal(previous.focused,true);
        const start=(await obs('inputs')).length;
        await key('a','KeyA',65,2);
        await page.call('Input.insertText',{text});
        assert.equal((await draft())?.value,text,'trusted keyboard failed to preserve literal input');
        const rendered=out.previews[kind]=await wait(async()=>{
          const d=entry.lastDraft=await draft();
          return d?.value===text&&nonempty(d)&&d.preview.serial!==previous.preview?.serial?d:false;
        },`fresh ${f.label}/${kind} actual Typst SVG`,14000);
        assertDraft(rendered,text);
        const seen=(await obs('inputs')).slice(start);
        assert.ok(seen.some(x=>x.kind==='input'&&x.inDraft&&x.trusted&&x.value===text));
        assert.ok(seen.some(x=>x.kind==='keydown'&&x.inDraft&&x.trusted&&x.key==='a'&&x.ctrl));
      }
      assert.deepEqual(screenshotFreeSVG(out.previews.plain),screenshotFreeSVG(out.previews.wrapped),'naked and wrapped math differ');
      assert.deepEqual(out.previews.raw.preview.ink.slice(2),dimensions,'raw real ink size differs');
      assert.equal(out.previews.raw.value,rawText);
      await readStorage(f,'afterPreview',out.storage);

      phase=`${f.label}-draft-copy`;
      const clipboardBefore=(await obs('clipboard')).length;
      await click(await obs('dialogButton','Copy source'));
      out.copy=await wait(async()=>{
        const observations=(await obs('clipboard')).slice(clipboardBefore), dialog=await draft();
        const row=observations.find(x=>x.kind==='write'&&x.result!=='pending');
        if(row?.result==='fulfilled')return {observations,row,readback:await read('navigator.clipboard.readText()'),dialog};
        const fallback=dialog?.notices.find(x=>/剪贴板不可用.*选中草稿.*Ctrl\/Cmd\+C/i.test(x));
        return fallback&&dialog.focused&&dialog.selection[0]===0&&dialog.selection[1]===rawText.length?{observations,row:row??null,dialog,fallback}:false;
      },'native clipboard copy or honest selected-text fallback',6500);
      if(out.copy.row)assert.equal(out.copy.row.value,rawText);
      if(out.copy.row?.result==='fulfilled')assert.equal(out.copy.readback,rawText);
      else assert.ok(out.copy.fallback);
      assertDraft(out.copy.dialog,rawText);
      await readStorage(f,'afterCopy',out.storage);

      const afterCopy=(await obs('inputs')).length;
      phase=`${f.label}-draft-cancel`;
      if(f.label.startsWith('block')){
        if(!(await draft()).focused)await click(await obs('textarea'));
        await key('Escape','Escape',27);
      } else await click(await obs('dialogButton','Cancel'));
      await wait(async()=>!(await draft()),`${f.label} draft closed by ${f.label==='block'?'Escape':'Cancel button'}`);
      out.cancelEvents=(await obs('inputs')).slice(afterCopy);
      assert.ok(out.cancelEvents.some(x=>x.trusted&&x.inDraft&&(f.label==='block'?x.kind==='keydown'&&x.key==='Escape':x.kind==='click'&&/Cancel/.test(x.caption??''))));
      await readStorage(f,'afterCancel',out.storage);
      out.nativeAfter=await native(f);
      phase=`${f.label}-host-focus`;
      await click(await obs('notePoint',f.docId));
      out.hostFocus=await wait(async()=>{
        const focus=await obs('focus');return focus.fromHost&&focus.editable&&!focus.inDraft&&focus.selectionText?.includes('Host keyboard sentinel.')?focus:false;
      },'native editable host focus returns without writes');
      out.passed=true;
    }
    if(ime) await runIme(fixtures.find(f=>f.label==='inline'));
    if(highlight) await runHighlight(fixtures.find(f=>f.label==='inline'));
    if(completion) await runCompletion(fixtures.find(f=>f.label==='inline'),fixtures.find(f=>f.label==='block-katex'));
    if(snippets) await runSnippets(fixtures.find(f=>f.label==='inline'));
    if(preferences) await runPreferences(fixtures.find(f=>f.label==='inline'));
    await delay(500);
    await Promise.allSettled([...tasks]);
    entry.noteWrites=trueWrites();
    assert.deepEqual(entry.noteWrites,[]);
    assert.ok(entry.nativeWorkers.length>=1,'no genuine dedicated Worker target');
    entry.passed=true;
  } finally {
    try {entry.inputs=await obs('inputs');entry.clipboard=await obs('clipboard');entry.workerEvents=await obs('workerEvents');entry.finalDraft=await draft();} catch {}
    await Promise.allSettled([...tasks]);
    entry.noteWrites=trueWrites();
    if(preferences){entry.configWrites=preferenceWrites();
      if(existsSync(preferenceDisk)) {const disk=readFileSync(preferenceDisk);entry.finalPreferenceDisk={sha256:hash(disk),text:disk.toString('utf8')};}
    }
    off();
  }
}
