import { createAbortScope } from "../../libs/abort-compat.ts";
import type { TypstDocumentCompileService } from '../../typst/worker-service.ts';
import {rasterLimits,type RasterRequest} from '../../typst/worker-protocol.ts';
import { locateCompileDiagnostic } from '../../renderer/diagnostic-source-map.ts';
import { serializeDocumentSvg } from './document-svg.ts';
import {createIdleDocumentWorker} from './idle-worker.ts';
import { parseUserRange,resolveDiagnosticTargets } from '../formula-editor/diagnostics.ts';
import { sanitizeDiagnosticMessage } from '../presets/diagnostic-hint.ts';
import { serializeTypstDraft,workingCopyName } from './working-copy.ts';
import { triggerDownload,type DownloadDeps } from '../formula-export/export-actions.ts';
import type { DocumentDependencies } from './dependencies.ts';
import {buildDocumentPngRange,documentPngBatchLimits,parseDocumentPngRange,type PngRange} from './png-range.ts';

const errorCode=(error:unknown)=>(error as {code?:string}|null)?.code;

import { t } from "../../i18n/index.ts";

export function createDocumentCompilePanel(document:Document,edit:HTMLTextAreaElement,fileName:()=>string|null,
    available:()=>boolean, create:()=>TypstDocumentCompileService, dependencies:()=>DocumentDependencies) {
  const element=document.createElement('section');
  const button=(name:string,label:string)=>{const b=document.createElement('button');b.type='button';b.className='b3-button b3-button--outline';
    b.setAttribute(`data-typst-document-${name}`,'1');b.textContent=label;return b;};
  const run=button('compile','检查完整文档并生成 PDF');
  const stop=button('cancel-compile','取消编译');stop.hidden=true;
  const exportPdf=button('pdf','下载 PDF');exportPdf.disabled=true;
  const status=document.createElement('p');status.setAttribute('role','status');status.setAttribute('data-typst-document-compile-status','1');
  const diagnostics=document.createElement('ul');diagnostics.setAttribute('data-typst-document-diagnostics','1');
  const page=document.createElement('input');page.type='number';page.min='1';page.max=String(rasterLimits.pages);page.step='1';page.value='1';
  page.setAttribute('aria-label','预览页码');page.setAttribute('data-typst-document-page','1');
  const scale=document.createElement('select');scale.setAttribute('aria-label','PNG 分辨率');scale.setAttribute('data-typst-document-scale','1');
  for(const n of [1,2,3]){const option=document.createElement('option');option.value=String(n);option.textContent=`${72*n} DPI`;scale.append(option);}
  scale.value='2';
  const raster=button('raster','预览所选页');
  const exportPng=button('png','下载本页 PNG');exportPng.disabled=true;
  const preview=document.createElement('img');preview.hidden=true;preview.setAttribute('data-typst-document-page-preview','1');
  preview.setAttribute('style','max-width:100%;max-height:34vh;object-fit:contain');
  const rangeField=document.createElement('input');rangeField.type='text';rangeField.maxLength=16;rangeField.placeholder='1-3';rangeField.value='1-2';
  rangeField.setAttribute('aria-label','连续页码范围');rangeField.setAttribute('data-typst-document-range','1');
  const buildRange=button('build-range','生成页段 PNG ZIP');
  const exportRange=button('range-zip','下载 PNG ZIP');exportRange.disabled=true;
  const buildSvg=button('build-svg','生成完整文档 SVG');
  const exportSvg=button('svg','下载 SVG');exportSvg.disabled=true;
  const release=button('release-compiler','释放编译内存');release.disabled=true;
  element.append(run,stop,exportPdf,page,scale,raster,exportPng,rangeField,buildRange,exportRange,buildSvg,exportSvg,release,status,diagnostics,preview);
  const worker=createIdleDocumentWorker(create,()=>draw());
  let pending:AbortController|null=null;
  let result:{source:string;bytes:ArrayBuffer;deps:DocumentDependencies}|null=null;
  let png:{source:string;deps:DocumentDependencies;file:Blob;url:string;page:number;scale:number}|null=null;
  let rangeZip:{source:string;deps:DocumentDependencies;file:Blob;range:PngRange}|null=null;
  let svg:{source:string;deps:DocumentDependencies;file:Blob}|null=null;
  let closed=false;
  const draw=()=>{run.disabled=raster.disabled=buildRange.disabled=buildSvg.disabled=!available()||pending!==null;stop.hidden=pending===null;
    exportPdf.disabled=!available()||result===null;exportPng.disabled=!available()||png===null;exportRange.disabled=!available()||rangeZip===null;
    exportSvg.disabled=!available()||svg===null;
    release.disabled=closed||!(worker.active||pending||result||png||rangeZip||svg);};
  const clear=()=>{
    if(pending){pending.abort();pending=null;worker.release();}
    result=null;rangeZip=null;svg=null;
    if(png){URL.revokeObjectURL(png.url);png=null;}
    preview.hidden=true;preview.removeAttribute('src');preview.removeAttribute('alt');
    diagnostics.replaceChildren();status.textContent='';draw();
  };
  const resetWorld=()=>{worker.release();clear();};
  const sleep=()=>{
    if(release.disabled)return;
    resetWorld();status.textContent='已释放编译内存；草稿和依赖仍在，可重新编译。';
  };
  const visibility=()=>{if(document.visibilityState==='hidden')sleep();};
  const host=document.defaultView;
  document.addEventListener('visibilitychange',visibility);
  host?.addEventListener('pagehide',sleep);
  const close=()=>{
    closed=true;document.removeEventListener('visibilitychange',visibility);host?.removeEventListener('pagehide',sleep);resetWorld();
  };
  const selectedScale=()=>{const s=Number(scale.value);return s===1||s===2||s===3?s:null;};
  const selection=():RasterRequest|null=>{
    const n=Number(page.value),s=selectedScale();
    return /^\d+$/.test(page.value)&&Number.isSafeInteger(n)&&n>=1&&n<=rasterLimits.pages&&s!==null?{page:n,scale:s}:null;
  };
  const selectedRange=()=>{const s=selectedScale();return s===null?null:parseDocumentPngRange(rangeField.value,s);};
  const compile=(mode:'pdf'|'png'|'svg')=>{
    if(closed||!available()||pending)return;
    clear();
    const options=mode==='png'?selection():null;
    if(mode==='png'&&!options){status.textContent=`页码必须是 1–${rasterLimits.pages} 的整数。`;return;}
    const source=edit.value, deps=dependencies();
    const check=serializeTypstDraft(source);
    if(check.ok===false){status.textContent='源码无效或超过 256 KiB；未编译。';return;}
    const attempt=new AbortController();pending=attempt;draw();status.textContent='正在编译完整文档…';
    const current=()=>!closed&&pending===attempt&&edit.value===source&&dependencies()===deps&&!attempt.signal.aborted;
    void (async()=>{
      const service=worker.begin();
      const reply=options?await service.compilePng(source,options,attempt.signal,deps):mode==='svg'?
        await service.compileDocumentSvg(source,attempt.signal,deps):await service.compilePdf(source,attempt.signal,deps);
      if(!current())return;
      if(reply.kind==='cancelled'){status.textContent='编译已取消或超时，未生成可下载文件。';return;}
      const items=reply.kind==='success'?reply.diagnostics??[]:reply.outcome.diagnostics;
      for(const item of items.slice(0,8)){
        const located=locateCompileDiagnostic(item,{composedSource:source,userOffset:0,userLength:source.length});
        const message=sanitizeDiagnosticMessage(item.message).slice(0,420);
        const line=document.createElement('li');
        const range=located.origin==='user'?located.userRange:null;
        line.textContent=`[${item.severity}] ${range??'无主文档位置'}：${message}`;
        if(parseUserRange(range)){
          const jump=button('diagnostic-jump','定位源码');
          jump.addEventListener('click',()=>{
            if(closed||edit.value!==source||dependencies()!==deps||!available()||!diagnostics.contains(jump))return;
            const target=resolveDiagnosticTargets(source,[{range:range??null,message}])[0];
            edit.focus();edit.setSelectionRange(target.from,target.to);
          });
          line.append(jump);
        }
        diagnostics.append(line);
      }
      if(reply.kind==='compile-error'){status.textContent=mode==='pdf'?'文档编译失败，未生成 PDF。':'文档编译失败，未生成页面。';return;}
      if('page' in reply){
        const p=reply.page,file=new Blob([p.bytes],{type:'image/png'}),url=URL.createObjectURL(file);
        png={source,deps,file,url,page:p.page,scale:p.scale};
        preview.alt=`第 ${p.page} 页，共 ${p.pageCount} 页`;preview.src=url;preview.hidden=false;
        status.textContent=t("dialog.typstDocument.pageStatus", { page: p.page, pages: p.pageCount, width: p.width, height: p.height, dpi: p.scale * 72 });
      }else if('vector' in reply){
        const safe=serializeDocumentSvg(reply.vector);
        if(safe===null){status.textContent='无法验证所有页面并生成安全 SVG；请使用 PDF 或 PNG。';return;}
        svg={source,deps,file:new Blob([safe],{type:'image/svg+xml;charset=utf-8'})};
        status.textContent=`完整文档 SVG 已生成（${reply.vector.pages.length} 页）；未下载。`;
      }else{result={source,bytes:reply.bytes,deps};status.textContent='完整文档 PDF 已生成；未下载。';}
    })().catch((error:unknown)=>{
      if(!current())return;
      const code=errorCode(error);
      status.textContent=code==='raster-page-range'?'页码超出实际文档范围；未显示其他页。':
        code==='raster-pixel-budget'?'所选页超出像素预算，请降低分辨率。':
        code==='raster-page-budget'?`预览仅支持最多 ${rasterLimits.pages} 页；可改用完整 PDF。`:
        code==='svg-page-budget'?`SVG 最多支持 ${rasterLimits.pages} 页；可改用完整 PDF。`:
        code==='raster-unavailable'?'当前客户端不支持离屏 PNG 渲染；可改用 PDF 或 SVG。':
        '文档编译服务不可用或超限，草稿未改动。';
    }).finally(()=>{
      if(pending===attempt){pending=null;worker.settle();draw();}
    });
  };
  run.addEventListener('click',()=>compile('pdf'));
  raster.addEventListener('click',()=>compile('png'));
  buildSvg.addEventListener('click',()=>compile('svg'));
  page.addEventListener('input',clear);
  scale.addEventListener('change',clear);
  rangeField.addEventListener('input',clear);
  buildRange.addEventListener('click',()=>{
    if(closed||!available()||pending)return;
    clear();const range=selectedRange(),source=edit.value,deps=dependencies();
    if(!range){status.textContent=`请输入 1–${rasterLimits.pages} 内的连续页码，每次数量最多 ${documentPngBatchLimits.pages} 页。`;return;}
    if(serializeTypstDraft(source).ok===false){status.textContent='源码无效或超过 256 KiB；未编译。';return;}
    const attempt=new AbortController();
    const scope=createAbortScope({ parents:[attempt.signal], timeoutMs:120_000 });
    const { signal } = scope;
    pending=attempt;draw();status.textContent=`正在渲染页段 ${range.first}–${range.last}…`;
    const current=()=>!closed&&pending===attempt&&!attempt.signal.aborted&&edit.value===source&&dependencies()===deps;
    void (async()=>{
      const service=worker.begin();
      const output=await buildDocumentPngRange(range,(options,check)=>service.compilePng(source,options,check,deps),signal,(done,total)=>{
        if(current())status.textContent=`正在渲染页段… ${done}/${total}`;
      });
      if(!current())return;
      if(scope.timedOut||output.kind==='cancelled'){status.textContent='页段渲染已取消或超时；没有生成 ZIP。';return;}
      if(output.kind!=='success'){
        status.textContent=output.kind==='invalid-range'?'页段超出实际文档范围；未生成部分 ZIP。':
          output.kind==='batch-budget'?'页段超出 24 MiB 总预算；请缩短页段或降低分辨率。':
          output.kind==='compile-error'?'文档编译失败；可用单页预览查看诊断。':'页段校验失败；未生成 ZIP。';
        return;
      }
      rangeZip={source,deps,range,file:new Blob([output.bytes],{type:'application/zip'})};
      status.textContent=`已生成第 ${range.first}–${range.last} 页 PNG ZIP；未下载。`;
    })().catch((error:unknown)=>{
      if(!current())return;
      const code=errorCode(error);
      status.textContent=scope.timedOut?'页段渲染超时；没有生成 ZIP。':code==='raster-page-range'?'页段超出实际文档范围；未生成部分 ZIP。':
        code==='raster-pixel-budget'?'页段中有页超出像素预算；请降低分辨率。':'页段不可用或超限；未生成 ZIP。';
    }).finally(()=>{scope.dispose();if(pending===attempt){pending=null;worker.settle();draw();}});
  });
  stop.addEventListener('click',()=>{clear();status.textContent='已取消编译。';});
  release.addEventListener('click',sleep);
  const download=(file:Blob,suffix:string)=>triggerDownload(file,workingCopyName(fileName()).replace(/\.typ$/i,suffix),{
      createObjectUrl:blob=>URL.createObjectURL(blob),revokeObjectUrl:url=>URL.revokeObjectURL(url),
      createAnchor:()=>document.createElement('a'),appendToBody:anchor=>document.body.append(anchor as ReturnType<DownloadDeps['createAnchor']>&Node),
    });
  exportPdf.addEventListener('click',()=>{
    if(closed||!available()||!result||result.source!==edit.value||result.deps!==dependencies())return;
    const outcome=download(new Blob([result.bytes],{type:'application/pdf'}),'.pdf');
    status.textContent=outcome.ok?'已请求下载 PDF；请在浏览器下载中确认。':'无法发起 PDF 下载。';
  });
  exportPng.addEventListener('click',()=>{
    const requested=selection();
    if(closed||!available()||!png||png.source!==edit.value||png.deps!==dependencies()||requested?.page!==png.page||requested.scale!==png.scale)return;
    const outcome=download(png.file,`-p${png.page}-${png.scale*72}dpi.png`);
    if(!outcome.ok)status.textContent='无法发起本页 PNG 下载。';
  });
  exportSvg.addEventListener('click',()=>{
    if(closed||!available()||!svg||svg.source!==edit.value||svg.deps!==dependencies())return;
    const outcome=download(svg.file,'.svg');
    status.textContent=outcome.ok?'已请求下载 SVG；请在浏览器下载中确认。':'无法发起 SVG 下载。';
  });
  exportRange.addEventListener('click',()=>{
    const range=selectedRange();
    if(closed||!available()||!rangeZip||!range||rangeZip.source!==edit.value||rangeZip.deps!==dependencies()||
      range.first!==rangeZip.range.first||range.last!==rangeZip.range.last||range.scale!==rangeZip.range.scale)return;
    const outcome=download(rangeZip.file,`-p${range.first}-${range.last}-${range.scale*72}dpi.zip`);
    status.textContent=outcome.ok?'已请求下载页段 PNG ZIP；请在浏览器下载中确认。':'无法发起页段 ZIP 下载。';
  });
  preview.addEventListener('error',()=>{if(png&&preview.src===png.url){preview.hidden=true;status.textContent='当前宿主无法显示预览，仍可下载本页 PNG。';}});
  return {element,draw,clear,resetWorld,close};
}
