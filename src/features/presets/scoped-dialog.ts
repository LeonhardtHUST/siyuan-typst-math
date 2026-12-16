import type { contextualDialogMotion } from "../../editor/tool-popup.ts";
import type { PresetTarget } from "./targets.ts";
import type { ScopedPresetDraft } from "./scoped-editor.ts";
import { t } from "../../i18n/index.ts";

export type ScopedPresetView = Readonly<{target:PresetTarget;revision:string;draft:ScopedPresetDraft}>;
export type ScopedPresetSaveResult = {ok:true;view:ScopedPresetView} | {ok:false;message:string;refresh?:boolean};

export function showScopedPresetDialog(doc:Document,views:readonly ScopedPresetView[], deps:{
  origin?: HTMLElement;
  motion?: ReturnType<typeof contextualDialogMotion>;
  save:(view:ScopedPresetView,draft:ScopedPresetDraft)=>Promise<ScopedPresetSaveResult>;
  closed:()=>void;
}):()=>void {
  if (views.length===0) throw Error("No verified targets");
  const modal=doc.createElement("dialog");
  modal.className="typst-formula-png-options";
  modal.setAttribute("aria-label",t("presets.scoped.label"));
  modal.setAttribute("data-scoped-preset-dialog","1");
  const select=doc.createElement("select");
  select.setAttribute("data-scoped-preset-scope","1");
  const names={notebook:t("presets.scoped.scope.notebook"),document:t("presets.scoped.scope.document"),formula:t("presets.scoped.scope.formula")};
  for(const {target} of views){const option=doc.createElement("option");option.value=target.kind;option.textContent=names[target.kind];select.append(option);}
  const preamble=doc.createElement("textarea"),macros=doc.createElement("textarea");
  const processor=doc.createElement("input");
  processor.type="text";processor.maxLength=64;processor.setAttribute("data-scoped-preset-processor","1");
  preamble.rows=4; macros.rows=4;
  preamble.setAttribute("data-scoped-preset-preamble","1"); macros.setAttribute("data-scoped-preset-macros","1");
  const targetId=doc.createElement("code"); targetId.setAttribute("data-scoped-preset-target","1"); modal.append(targetId);
  for(const [label,field] of [[t("presets.scoped.field.scope"),select],["Preamble",preamble],[t("presets.scoped.field.macros"),macros],[t("presets.scoped.field.processor"),processor]] as const){
    const row=doc.createElement("label"), title=doc.createElement("span");
    title.textContent=label;
    field.setAttribute("aria-label",label); row.append(title,field); modal.append(row);
  }
  const status=doc.createElement("p"); status.setAttribute("role","status");
  const actions=doc.createElement("div");
  const button=(key:string,label:string)=>{const b=doc.createElement("button");b.type="button";b.textContent=label;
    b.className="b3-button b3-button--outline";b.setAttribute("data-scoped-preset-action",key);actions.append(b);return b;};
  const save=button("save",t("presets.scoped.save")),reset=button("clear",t("presets.scoped.clear")),dismiss=button("close",t("common.close"));
  modal.append(actions,status);
  const states=views.map(view=>({view,draft:view.draft,refresh:false}));
  let index=0,alive=true,pending=false;
  let confirmationTimer:ReturnType<typeof setTimeout>|undefined;
  const clearConfirmationTimer=()=>{
    if(confirmationTimer===undefined)return;
    clearTimeout(confirmationTimer);
    confirmationTimer=undefined;
  };
  const focused=doc.activeElement;
  let release: (() => void) | undefined;
  const close=()=>{
    if(!alive)return;
    alive=false;
    clearConfirmationTimer();
    if (release) release(); else modal.remove();
    deps.closed();
    const prior=focused as HTMLElement | null;
    if(prior?.isConnected && typeof prior.focus==="function") prior.focus();
  };
  const currentDraft=()=>({preamble:preamble.value,macros:macros.value,processor:processor.value});
  const draw=()=>{
    const {view,draft,refresh}=states[index]; select.value=view.target.kind; targetId.textContent=view.target.id;
    preamble.value=draft.preamble;macros.value=draft.macros;processor.value=draft.processor ?? "";
    save.disabled=refresh; reset.disabled=refresh;
    status.textContent=refresh?t("presets.scoped.reopen"):t("presets.scoped.editedHint");
  };
  select.addEventListener("change",()=>{
    if(!alive||pending)return;
    const next=states.findIndex(s=>s.view.target.kind===select.value);
    if(next<0)return;
    states[index].draft=currentDraft();index=next;draw();
  });
  reset.addEventListener("click",()=>{if(alive&&!pending){preamble.value="";macros.value="";processor.value="";preamble.focus();status.textContent=t("presets.scoped.draftCleared");}});
  dismiss.addEventListener("click",close);
  modal.addEventListener("cancel",event=>{event.preventDefault();close();});
  modal.addEventListener("close",close);
  save.addEventListener("click",()=>{
    if(!alive||pending)return;
    const row=states[index];
    if(row.refresh)return;
    row.draft=currentDraft();
    if(row.draft.preamble===row.view.draft.preamble&&row.draft.macros===row.view.draft.macros&&row.draft.processor===(row.view.draft.processor??"")){status.textContent=t("presets.scoped.unchanged");return;}
    pending=true;select.disabled=preamble.disabled=macros.disabled=processor.disabled=save.disabled=reset.disabled=true;
    status.textContent=t("common.savingAndChecking");
    confirmationTimer=setTimeout(()=>{
      confirmationTimer=undefined;
      if(alive&&pending)status.textContent=t("presets.scoped.unconfirmed");
    },8000);
    void deps.save(row.view,row.draft).then(result=>{
      if(!alive)return;
      if(result.ok===true){row.view=result.view;row.draft=result.view.draft;draw();status.textContent=t("common.savedAndVerified");}
      else{row.refresh=result.refresh===true;status.textContent=result.message;}
    }).catch(()=>{if(!alive)return;row.refresh=true;status.textContent=t("presets.scoped.saveUnconfirmed");}).finally(()=>{
      clearConfirmationTimer();pending=false;
      if(alive){select.disabled=preamble.disabled=macros.disabled=processor.disabled=false;save.disabled=reset.disabled=row.refresh;}
    });
  });
  draw();doc.body.append(modal);
  try {
    modal.showModal();
    if (deps.origin) release = deps.motion?.mount(modal, deps.origin);
    select.focus();
  } catch(error){close();throw error;}
  return close;
}
