import type { DocumentExportFormat, PackagedDocument } from "./document-export-files.ts";
import { FormulaExportFailure } from "./document-export-job.ts";
import type { ExportPipelineProgress } from "./document-export-pipeline.ts";
import { triggerDownload } from "./export-actions.ts";

type Deps = Readonly<{
  document:Document; title:string; format:DocumentExportFormat;
  run: (progress:(value:ExportPipelineProgress)=>void)=>Promise<PackagedDocument>;
  cancel: ()=>void; closed: ()=>void;
}>;

export function openDocumentExportDialog({document,title,format,run,cancel,closed}:Deps) {
  const el=document.createElement("dialog");
  el.setAttribute("aria-label","文档公式导出 · Document math export");
  el.setAttribute("data-typst-document-export","1");
  const heading=document.createElement("h2");
  heading.textContent=format==="portable"?"便携 HTML · Portable HTML":"紧凑 ZIP · Compact ZIP";
  const note=document.createElement("p");
  note.textContent=title;
  const state=document.createElement("p");
  state.setAttribute("role","status");
  state.setAttribute("data-export-status","");
  state.textContent="正在读取原生文档…";
  const details=document.createElement("details");
  details.hidden=true;
  const summary=document.createElement("summary");
  summary.textContent="查看问题 · View issues";
  const issues=document.createElement("ul");
  details.append(summary,issues);
  const download=document.createElement("button");
  download.type="button";download.disabled=true;download.textContent="下载 · Download";
  download.setAttribute("data-export-download","");
  const close=document.createElement("button");
  close.type="button";close.textContent="取消 · Cancel";
  close.setAttribute("data-export-cancel","");
  const footer=document.createElement("div");footer.append(download,close);
  el.append(heading,note,state,details,footer);
  let alive=true;
  let ready:PackagedDocument|null=null;
  const dismiss=()=>{
    if (!alive)return;
    alive=false;
    ready=null;
    cancel();
    el.remove();
    closed();
  };
  close.addEventListener("click",dismiss);
  el.addEventListener("cancel",event=>{event.preventDefault();dismiss();});
  el.addEventListener("close",dismiss);
  download.addEventListener("click",()=>{
    if (!alive || ready===null) return;
    const win=document.defaultView;
    if (win===null) return;
    const output = ready;
    // Chromium/Electron can consume object URLs asynchronously after click.
    const result=triggerDownload(output.blob,output.filename,{
      createObjectUrl:blob=>URL.createObjectURL(blob),
      revokeObjectUrl:url=>{win.setTimeout(()=>URL.revokeObjectURL(url),1000);},
      createAnchor:()=>document.createElement("a"),
      appendToBody:anchor=>document.body.append(anchor as HTMLAnchorElement),
    });
    if(result.ok)dismiss();else state.textContent="无法开始下载，可重试。";
  });
  try {document.body.append(el);el.showModal();}
  catch (error) {dismiss();throw error;}
  void run(progress=>{
    if (!alive)return;
    state.dataset.stage=progress.stage;
    if(progress.stage==="compile") {
      const completed=progress.completed ?? 0, failed=progress.failed ?? 0;
      state.textContent=`公式 ${completed}/${progress.total ?? 0} · 成功 ${completed-failed} · 失败 ${failed} · 复用 ${progress.reused ?? 0}`;
    }
    else state.textContent=progress.stage==="read"?"正在读取原生文档…":progress.stage==="assemble"?"正在组装离线文件…":"正在复核源与附件…";
  }).then(artifact=>{
    if(!alive)return;
    ready=artifact;
    state.dataset.stage="ready";
    state.textContent=`快照已就绪 · 成功 ${artifact.report.exportedFormulas}/${artifact.report.formulas} · 失败 ${artifact.report.failedFormulas} · 问题 ${artifact.report.failures.length}`;
    details.hidden=artifact.report.failures.length===0;
    for(const f of artifact.report.failures.slice(0,100)) {
      const item=document.createElement("li");item.textContent=`${f.id}: ${f.code}`;issues.append(item);
    }
    if(artifact.report.failures.length>100) {
      const more=document.createElement("li");more.textContent="完整问题清单在导出文件中。";issues.append(more);
    }
    download.disabled=false;
    close.textContent="关闭 · Close";
  }).catch(error=>{
    if(!alive)return;
    state.dataset.stage="error";
    state.textContent=error instanceof FormulaExportFailure && error.code==="stale"?"导出期间文档或资源已变化，请重试。":
      error instanceof Error && error.name==="AbortError"?"导出已取消。":"无法导出此文档。请重试或检查文档大小和资源。";
    close.textContent="关闭 · Close";
  });
  return dismiss;
}
