import { createFormulaReadSession, type AgentFormula } from './session.ts';
import type { FormulaIndex, FormulaLocator } from '../formula-index/index.ts';
import type { ObservedFormulaDiagnostic } from './diagnostics.ts';
import type { EquationOutline } from '../equation-reference/outline.ts';

type Saved = Readonly<{formulas:FormulaIndex<null>;outline:EquationOutline}>;
import { t } from "../../i18n/index.ts";

export function createFormulaReadPanel(document:Document,documentId:string,saved:()=>Saved|null,current:()=>boolean,
    diagnostics:(index:Extract<FormulaIndex<null>,{ok:true}>)=>ReadonlyMap<FormulaLocator,ObservedFormulaDiagnostic>) {
  const element=document.createElement('details');
  element.setAttribute('data-index-agent-query','1');element.hidden=true;
  const title=document.createElement('summary');title.textContent=t("agentPanel.title");
  const text=document.createElement('input');text.type='search';text.maxLength=256;
  text.setAttribute('aria-label','查询公式源码或块 ID');text.setAttribute('data-agent-query-text','1');
  const button=(label:string,key:string)=>{const b=document.createElement('button');b.type='button';b.className='b3-button b3-button--outline';b.textContent=label;b.setAttribute(`data-agent-query-${key}`,'1');return b;};
  const run=button('查询已保存公式','run');
  const next=button('下一页','next');next.disabled=true;
  const inspect=button('核对本页首条公式','inspect');inspect.disabled=true;
  const toTypst=button('建议 LaTeX → Typst','suggest-typst');
  const toLatex=button('建议 Typst → LaTeX','suggest-latex');
  toTypst.disabled=toLatex.disabled=true;
  const advice=document.createElement('p');
  advice.textContent='建议只针对本页首条公式的已保存版本，不写回，也不证明数学等价。';
  const status=document.createElement('p');status.setAttribute('role','status');
  const output=document.createElement('pre');output.setAttribute('data-agent-query-result','1');
  output.setAttribute('style','max-height:40vh;overflow:auto');
  element.append(title,text,run,next,inspect,toTypst,toLatex,advice,status,output);
  let session:Awaited<ReturnType<typeof createFormulaReadSession>>|null=null;
  let generation=0;
  let cursor:string|null=null;
  let first:AgentFormula|null=null;
  let query='';
  const envelope={version:1 as const,documentId};
  const revoke=()=>{
    generation++;session?.close();session=null;cursor=null;first=null;
    next.disabled=inspect.disabled=toTypst.disabled=toLatex.disabled=true;run.disabled=false;output.textContent='';status.textContent='';
  };
  function page() {
    if(!session)return;
    const reply=session.request({...envelope,op:'search',query,...(cursor===null?{}:{cursor})});
    output.textContent=JSON.stringify(reply,null,2);
    cursor=reply.ok&&reply.op==='search'?reply.nextCursor:null;
    first=reply.ok&&reply.op==='search'?reply.rows[0]??null:null;
    next.disabled=cursor===null;
    inspect.disabled=toTypst.disabled=toLatex.disabled=first===null||first.ambiguous;
  }
  run.addEventListener('click',()=>{
    const captured=saved();
    if(!current()||!element.open||!captured)return;
    const formulas=captured.formulas;
    if(formulas.ok!==true)return;
    revoke();
    const mine=generation;run.disabled=true;query=text.value;
    const allowed=()=>mine===generation&&current()&&element.open&&saved()===captured;
    // Keep diagnostics in the click, but route synchronous adapter failures through the same rejection handler.
    const prepare=async()=>createFormulaReadSession(formulas,captured.outline,allowed,diagnostics(formulas));
    void prepare().then(ready=>{
      if(!allowed()){ready.close();return;}
      session=ready;
      const caps=ready.request({...envelope,op:'capabilities'});
      status.textContent=caps.ok&&caps.op==='capabilities' ? t("agentPanel.capabilities", { version: caps.version }) : t("agentPanel.unavailable");
      page();
    }).catch(()=>{if(allowed())status.textContent='无法准备只读查询。';}).finally(()=>{if(allowed())run.disabled=false;});
  });
  next.addEventListener('click',()=>{if(cursor!==null)page();});
  inspect.addEventListener('click',()=>{
    if(!session||!first||first.ambiguous)return;
    const reply=session.request({...envelope,op:'inspect',blockId:first.blockId,slot:first.inlineLocator?.slot??0,revision:first.revision});
    output.textContent=JSON.stringify(reply,null,2);
  });
  for(const [control,direction] of [[toTypst,'latex-to-typst'],[toLatex,'typst-to-latex']] as const){
    control.addEventListener('click',()=>{
      if(!session||!first||first.ambiguous)return;
      const reply=session.request({...envelope,op:'suggest-conversion',direction,blockId:first.blockId,slot:first.inlineLocator?.slot??0,revision:first.revision});
      output.textContent=JSON.stringify(reply,null,2);
    });
  }
  text.addEventListener('input',revoke);
  element.addEventListener('toggle',()=>{if(!element.open)revoke();});
  return {element,refresh(){revoke();element.hidden=saved()?.formulas.ok!==true;},close:revoke};
}
