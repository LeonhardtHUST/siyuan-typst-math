import { throwIfAborted } from "../../libs/abort-compat.ts";
import { FormulaExportFailure, runWithExportSignal } from "./document-export-job.ts";
import { safeExportMathMl } from "./export-mathml.ts";

type Katex = { version?:string; renderToString: (tex:string, options:object)=>string };
type HostWindow = Window & { katex?: Katex; siyuan?: { config?: { editor?: { katexMacros?: unknown } } } };
let nextEpoch=0;
const engineEpochs=new WeakMap<Katex,{evaluator:Katex["renderToString"];epoch:number}>();
const fixedScripts = [
  { id:"protyleKatexScript", path:"/stage/protyle/js/katex/katex.min.js" },
  { id:"protyleKatexMhchemScript", path:"/stage/protyle/js/katex/mhchem.min.js" },
] as const;

export function readExportKatexSettings(host: HostWindow): string {
  return typeof host.siyuan?.config?.editor?.katexMacros === "string" ? host.siyuan.config.editor.katexMacros : "{}";
}

function readExportMacros(raw:string): Record<string,string> {
  const result:Record<string,string>=Object.create(null) as Record<string,string>;
  try {
    if (raw.length > 128 * 1024) throw new FormulaExportFailure("budget");
    const parsed:unknown=JSON.parse(raw.trim()||"{}");
    if (!parsed || typeof parsed!=="object" || Array.isArray(parsed)) throw new Error();
    for (const [key,value] of Object.entries(parsed)) {
      if (key.length>128 || typeof value!=="string" || value.length>8192) throw new Error();
      result[key]=value;
    }
    return result;
  } catch (e) {
    if (e instanceof FormulaExportFailure) throw e;
    throw new FormulaExportFailure("context");
  }
}

export async function prepareNativeKatexExport(document:Document, settings:string, signal:AbortSignal) {
  const host=document.defaultView as HostWindow | null;
  if (!host) throw new FormulaExportFailure("context");
  const macros=readExportMacros(settings);
  const matches=(script:HTMLScriptElement,path:string)=> {
    const url=new URL(script.src,host.location.href);
    return url.origin===host.location.origin && url.pathname===path;
  };
  for (const spec of fixedScripts) {
    throwIfAborted(signal);
    const current=document.getElementById(spec.id);
    if (current!==null && (current.tagName!=="SCRIPT" || !matches(current as HTMLScriptElement,spec.path))) {
      throw new FormulaExportFailure("resource");
    }
    const core=spec===fixedScripts[0];
    // The host gives its script an id only after onload. Attach to an existing
    // pending element instead of concurrently starting a second evaluator.
    if (core ? typeof host.katex?.renderToString==="function" : current!==null) continue;
    const pending=(current as HTMLScriptElement|null) ?? Array.from(document.scripts).find(script=>matches(script,spec.path));
    const owned=pending===undefined;
    const script=pending??document.createElement("script");
    if (owned) script.src=new URL(spec.path,host.location.origin).href;
    let timeout:ReturnType<typeof setTimeout>|undefined;
    let detach:()=>void=()=>{};
    try {
      await runWithExportSignal(signal,()=>new Promise<void>((resolve,reject)=>{
        const onload=()=>resolve();
        const onerror=()=>reject(new FormulaExportFailure("resource"));
        detach=()=>{script.removeEventListener("load",onload);script.removeEventListener("error",onerror);};
        script.addEventListener("load",onload,{once:true});
        script.addEventListener("error",onerror,{once:true});
        timeout=setTimeout(onerror,12_000);
        if(owned)document.head.append(script);
      }));
      if (owned && !document.getElementById(spec.id)) script.id=spec.id;
      else if (owned) script.remove();
    } catch(error) {if(owned)script.remove();throw error;}
    finally {detach();if(timeout!==undefined)clearTimeout(timeout);}
  }
  const renderer=host.katex;
  if (!renderer || typeof renderer.renderToString!=="function" || typeof renderer.version!=="string") throw new FormulaExportFailure("resource");
  const version=renderer.version;
  const evaluator=renderer.renderToString;
  // mhchem registers macros on the particular core instance. A concurrent
  // native core reload can leave an addon element attached to the old object.
  try {
    const probe=renderer.renderToString("\\ce{H2O}",{output:"mathml",trust:false,throwOnError:true,maxExpand:1000});
    if (!/<math[\s>]/.test(probe)) throw new Error();
  } catch { throw new FormulaExportFailure("resource"); }
  let generation=engineEpochs.get(renderer);
  if (!generation || generation.evaluator!==evaluator) {
    generation={evaluator,epoch:++nextEpoch};
    engineEpochs.set(renderer,generation);
  }
  const assertCurrent=()=>{
    if (host.katex!==renderer || renderer.version!==version || renderer.renderToString!==evaluator) throw new FormulaExportFailure("stale");
  };
  const evaluate = (source:string,display:boolean) => {
    assertCurrent();
    if (source.length>32_768) throw new FormulaExportFailure("budget");
    // KaTeX mutates macro objects on \gdef; do not leak across occurrences.
    const copied=Object.assign(Object.create(null) as Record<string,string>,macros);
    return renderer.renderToString(source,{displayMode:display,output:"mathml",
      trust:false,throwOnError:true,strict:"error",maxExpand:1000,maxSize:20,macros:copied});
  };
  return {
    version, epoch:generation.epoch, assertCurrent,
    check(source:string,display:boolean) { evaluate(source,display); },
    render(source:string,display:boolean) {
      try { return {mathml:safeExportMathMl(evaluate(source,display))}; }
      catch (e) { if (e instanceof FormulaExportFailure) throw e; throw new FormulaExportFailure("compile"); }
    },
  };
}
