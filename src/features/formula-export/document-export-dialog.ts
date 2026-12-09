import type { DocumentExportFormat, PackagedDocument } from "./document-export-files.ts";
import { FormulaExportFailure } from "./document-export-job.ts";
import type { ExportPipelineProgress } from "./document-export-pipeline.ts";
import { triggerDownload } from "./export-actions.ts";
import { t } from "../../i18n/index.ts";

type Deps = Readonly<{
  document:Document; title:string; format:DocumentExportFormat;
  run: (progress:(value:ExportPipelineProgress)=>void)=>Promise<PackagedDocument>;
  cancel: ()=>void; closed: ()=>void;
}>;

export function openDocumentExportDialog({document,title,format,run,cancel,closed}:Deps) {
  const el=document.createElement("dialog");
  el.setAttribute("aria-label",t("export.document.label"));
  el.setAttribute("data-typst-document-export","1");
  const heading=document.createElement("h2");
  heading.textContent=format==="portable"?t("export.document.heading.portable"):t("export.document.heading.compact");
  const note=document.createElement("p");
  note.textContent=title;
  const state=document.createElement("p");
  state.setAttribute("role","status");
  state.setAttribute("data-export-status","");
  state.textContent=t("export.document.reading");
  const details=document.createElement("details");
  details.hidden=true;
  const summary=document.createElement("summary");
  summary.textContent=t("export.document.viewIssues");
  const issues=document.createElement("ul");
  details.append(summary,issues);
  const download=document.createElement("button");
  download.type="button";download.disabled=true;download.textContent=t("export.document.download");
  download.setAttribute("data-export-download","");
  const close=document.createElement("button");
  close.type="button";close.textContent=t("common.cancel");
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
    if(result.ok)dismiss();else state.textContent=t("export.document.downloadFailed");
  });
  try {document.body.append(el);el.showModal();}
  catch (error) {dismiss();throw error;}
  void run(progress=>{
    if (!alive)return;
    state.dataset.stage=progress.stage;
    if(progress.stage==="compile") {
      const completed=progress.completed ?? 0, failed=progress.failed ?? 0;
      state.textContent=[t("export.document.progress.formulas",{completed,total:progress.total ?? 0}),
        t("export.document.progress.succeeded",{count:completed-failed}),
        t("export.document.progress.failed",{count:failed}),
        t("export.document.progress.reused",{count:progress.reused ?? 0})].join(" · ");
    }
    else state.textContent=progress.stage==="read"?t("export.document.reading"):progress.stage==="assemble"?t("export.document.assembling"):t("export.document.verifying");
  }).then(artifact=>{
    if(!alive)return;
    ready=artifact;
    state.dataset.stage="ready";
    state.textContent=[t("export.document.ready"),
      t("export.document.progress.succeededOf",{succeeded:artifact.report.exportedFormulas,total:artifact.report.formulas}),
      t("export.document.progress.failed",{count:artifact.report.failedFormulas}),
      t("export.document.progress.issues",{count:artifact.report.failures.length})].join(" · ");
    details.hidden=artifact.report.failures.length===0;
    for(const f of artifact.report.failures.slice(0,100)) {
      const item=document.createElement("li");item.textContent=`${f.id}: ${f.code}`;issues.append(item);
    }
    if(artifact.report.failures.length>100) {
      const more=document.createElement("li");more.textContent=t("export.document.fullIssuesInFile");issues.append(more);
    }
    download.disabled=false;
    close.textContent=t("common.close");
  }).catch(error=>{
    if(!alive)return;
    state.dataset.stage="error";
    state.textContent=error instanceof FormulaExportFailure && error.code==="stale"?t("export.document.failedStale"):
      error instanceof Error && error.name==="AbortError"?t("export.document.cancelled"):t("export.document.failed");
    close.textContent=t("common.close");
  });
  return dismiss;
}
