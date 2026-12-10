import type { DocumentExportFormat, PackagedDocument } from "./document-export-files.ts";
import { FormulaExportFailure } from "./document-export-job.ts";
import type { ExportPipelineProgress } from "./document-export-pipeline.ts";
import { triggerDownload } from "./export-actions.ts";
import { prepareBrowserPrintFrame, type BrowserPrintFrame } from "./browser-print-frame.ts";
import type { ExportedNotePdf } from "./note-pdf-export.ts";
import { t } from "../../i18n/index.ts";

type Deps = Readonly<{
  document:Document; title:string; format:DocumentExportFormat;
  run: (progress:(value:ExportPipelineProgress)=>void)=>Promise<PackagedDocument>;
  cancel: ()=>void; closed: ()=>void;
}> & (Readonly<{ format: "portable"; browserPrint: true; downloadPdf?: never }> |
  Readonly<{ browserPrint?: false; downloadPdf?: never }> |
  Readonly<{ format: "portable"; browserPrint?: false; downloadPdf: (artifact:PackagedDocument, signal:AbortSignal)=>Promise<ExportedNotePdf> }>);

export function openDocumentExportDialog({document,title,format,run,cancel,closed,browserPrint=false,downloadPdf}:Deps) {
  const el=document.createElement("dialog");
  const preparation = browserPrint || downloadPdf!==undefined ? new AbortController() : null;
  const label=browserPrint ? t("export.document.printHeading") : downloadPdf ? t("export.document.pdfHeading") : t("export.document.label");
  el.setAttribute("aria-label",label);
  if (browserPrint) el.setAttribute("data-typst-browser-print", "1");
  if (downloadPdf) el.setAttribute("data-typst-note-pdf-download", "1");
  el.setAttribute("data-typst-document-export","1");
  const heading=document.createElement("h2");
  heading.textContent=browserPrint || downloadPdf ? label :
    format==="portable" ? t("export.document.heading.portable") : t("export.document.heading.compact");
  const note=document.createElement("p");
  note.textContent=title;
  const pdfHint=document.createElement("p");
  pdfHint.hidden=!downloadPdf;
  if (downloadPdf) pdfHint.textContent=t("export.document.pdfHint");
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
  download.type="button";download.disabled=true;
  download.textContent=browserPrint ? t("export.document.printButton") : t("export.document.download");
  download.setAttribute(browserPrint ? "data-export-print" : "data-export-download", "");
  const close=document.createElement("button");
  close.type="button";close.textContent=t("common.cancel");
  close.setAttribute("data-export-cancel","");
  const footer=document.createElement("div");footer.append(download,close);
  el.append(heading,note,pdfHint,state,details,footer);
  let alive=true;
  let ready:ExportedNotePdf|null=null;
  let printFrame:BrowserPrintFrame|null=null;
  const dismiss=()=>{
    if (!alive)return;
    alive=false;
    ready=null;
    preparation?.abort();
    printFrame?.dispose();
    printFrame=null;
    cancel();
    el.remove();
    closed();
  };
  close.addEventListener("click",dismiss);
  el.addEventListener("cancel",event=>{event.preventDefault();dismiss();});
  el.addEventListener("close",dismiss);
  download.addEventListener("click",event=>{
    if (!alive || download.disabled) return;
    if (browserPrint) {
      if (event.isTrusted !== true || printFrame===null) return;
      download.disabled=true;
      state.textContent=t("export.document.printRequested");
      if (!printFrame.requestPrint()) {
        download.disabled=false;
        state.textContent=t("export.document.printFailed");
      }
      return;
    }
    if (ready===null || (downloadPdf && event.isTrusted!==true)) return;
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
  }).then(async artifact=>{
    if(!alive)return;
    let output:ExportedNotePdf=artifact;
    if (browserPrint && preparation!==null) {
      state.dataset.stage="layout";
      state.textContent=t("export.document.printPreparing");
      try {
        const frame=await prepareBrowserPrintFrame({document,artifact,signal:preparation.signal,onAfterPrint:()=>{
          if (alive) download.disabled=false;
        }});
        if (!alive) { frame.dispose(); return; }
        printFrame=frame;
      } catch {
        if(alive) {
          state.dataset.stage="error";
          state.textContent=t("export.document.printFailed");
          close.textContent=t("common.close");
        }
        return;
      }
    } else {
      if (downloadPdf && preparation!==null) {
        state.dataset.stage="layout";
        state.textContent=t("export.document.pdfPreparing");
        output=await downloadPdf(artifact,preparation.signal);
        if (!alive) return;
      }
      ready=output;
    }
    const report=output.report;
    state.dataset.stage="ready";
    state.textContent=[browserPrint ? t("export.document.printReady") : downloadPdf ? t("export.document.pdfReady") : t("export.document.ready"),
      t("export.document.progress.succeededOf",{succeeded:report.exportedFormulas,total:report.formulas}),
      t("export.document.progress.failed",{count:report.failedFormulas}),
      t("export.document.progress.issues",{count:report.failures.length})].join(" · ");
    details.hidden=report.failures.length===0;
    for(const f of report.failures.slice(0,100)) {
      const item=document.createElement("li");item.textContent=`${f.id}: ${f.code}`;issues.append(item);
    }
    if(report.failures.length>100) {
      const more=document.createElement("li");more.textContent=downloadPdf ? t("export.document.pdfMoreIssues") : t("export.document.fullIssuesInFile");issues.append(more);
    }
    download.disabled=false;
    close.textContent=t("common.close");
  }).catch(error=>{
    if(!alive)return;
    state.dataset.stage="error";
    state.textContent=error instanceof FormulaExportFailure && error.code==="stale"?t("export.document.failedStale"):
      error instanceof Error && error.name==="AbortError"?t("export.document.cancelled"):
      downloadPdf ? t("export.document.pdfFailed") : t("export.document.failed");
    close.textContent=t("common.close");
  });
  return dismiss;
}
