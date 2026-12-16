import type { KernelPostLike } from "../document-mode/host.ts";
import { throwIfAborted } from "../../libs/abort-compat.ts";
import { loadDocumentEquationOutline } from "./document-index.ts";
import { workspaceResolver, keyOf, type Request, type ReferenceMap } from "./interdoc.ts";
import { parseInlineEquationAnchor, parseEquationReference, equationRefAttribute } from "./outline.ts";
import { inlineEquationSelector } from "./links.ts";
import { withAbortScope } from "../../libs/abort-compat.ts";
import type {EquationOutline} from "./outline.ts";
const valid = /^\d{14}-[a-z0-9]{7}$/;

export function createWorkspaceReferences(doc:Document, post:KernelPostLike, load = loadDocumentEquationOutline) {
  // Only completed outlines occupy LRU slots. Coalesce in-flight reads across
  // split panes, and limit expensive detached document parsing to two jobs.
  const saved = new Map<string,EquationOutline>();
  const recentNames = new Map<string,string>();
  const pending = new Map<string,Promise<EquationOutline|null>>();
  const queue: Array<()=>void> = [];
  let active = 0;
  const controllers = new Map<string,AbortController>();
  async function fetchOutline(id:string, signal:AbortSignal) {
    if (active >= 2) await new Promise<void>(resume => queue.push(resume));
    active++;
    try {
      throwIfAborted(signal);
      const result = await withAbortScope({parents:[signal],timeoutMs:15000}, scoped=>load(doc,id,scoped));
      throwIfAborted(signal);
      if (result.ok) {
        if (saved.size >= 16) saved.delete(saved.keys().next().value!);
        saved.set(id,result);
      }
      return result;
    } finally {
      active--;
      queue.shift()?.();
    }
  }
  async function outline(id:string, signal:AbortSignal) {
    if (!valid.test(id)) return null;
    throwIfAborted(signal);
    const hit = saved.get(id);
    if (hit) { saved.delete(id); saved.set(id,hit); return hit; }
    let task = pending.get(id);
    if (!task) {
      const controller = new AbortController();
      controllers.set(id,controller);
      task = fetchOutline(id,controller.signal).catch(()=>null).finally(()=>{
        if (controllers.get(id) === controller) controllers.delete(id);
        if (pending.get(id) === task) pending.delete(id);
      });
      pending.set(id, task);
    }
    const value = await task;
    throwIfAborted(signal);
    return value;
  }
  function reset(changed?:Set<string>) {
    for (const id of changed?.size ? changed : new Set([...saved.keys(),...pending.keys()])) {
      controllers.get(id)?.abort();
      controllers.delete(id);
      saved.delete(id);
      pending.delete(id);
    }
  }
  return {
    resolve:workspaceResolver(post,outline,recentNames), outline, reset,
    rename(data:unknown) {
      const {id,title} = (data ?? {}) as {id?:string;title?:string};
      if (id && valid.test(id) && typeof title === "string" && title) {
        recentNames.delete(id);
        recentNames.set(id,title);
        if (recentNames.size > 64) recentNames.delete(recentNames.keys().next().value!);
      }
    },
    clearNames:()=>recentNames.clear(),
    freshOutline(id:string,signal:AbortSignal) {
      if (!valid.test(id)) return Promise.resolve(null);
      return withAbortScope({parents:[signal],timeoutMs:15000}, scoped=>load(doc,id,scoped));
    },
  };
}

type Valid = Extract<EquationOutline,{ok:true}>;

export function createReferenceViews(workspace:ReturnType<typeof createWorkspaceReferences>, admit:(el:HTMLElement)=>boolean,
  refresh:(root:HTMLElement)=>void) {
  type State = {signature:string; controller:AbortController; remote:ReferenceMap};
  const views = new Map<HTMLElement,State>();
  let timer: ReturnType<typeof setTimeout> | undefined;

  function track(root:HTMLElement,id:string,local:Valid) {
    const requests = new Map<string,Request>();
    function add(ref:Request) { requests.set(keyOf(ref),ref); }
    for (const node of root.querySelectorAll<HTMLElement>(inlineEquationSelector)) {
      if (node.closest(".protyle-wysiwyg") !== root || !admit(node)) continue;
      const blockId = node.getAttribute("data-id");
      const anchor = parseInlineEquationAnchor(node.textContent);
      if (blockId && valid.test(blockId) && anchor) add({blockId,label:anchor.label});
    }
    for (const node of root.querySelectorAll<HTMLElement>(`[${equationRefAttribute}]`)) {
      if (node.closest(".protyle-wysiwyg") !== root || !admit(node)) continue;
      const ref = parseEquationReference(node.getAttribute(equationRefAttribute) ?? "");
      if (ref) add({documentId:ref.documentId ?? id, label:ref.label});
    }
    const prior = views.get(root);
    if (!requests.size) { forget(root); return; }
    const signature = [id,...requests.keys()].join("|");
    if (signature === prior?.signature) return;
    prior?.controller.abort();
    const state:State = {signature,controller:new AbortController(),remote:new Map()};
    for (const [key,item] of prior?.remote ?? []) if (requests.has(key)) state.remote.set(key,item);
    views.set(root,state);
    let retry:ReturnType<typeof setTimeout>;
    state.controller.signal.addEventListener("abort",()=>clearTimeout(retry),{once:true});
    const finish = (remote:ReferenceMap, attempt:number) => {
      if (views.get(root)!==state || state.controller.signal.aborted) return;
      // SiYuan may signal a transaction before its SQL index catches up.
      if (attempt < 2 && [...remote.values()].some(item=>(item.state==="missing" && !item.documentId) || item.state==="unavailable")) {
        retry = setTimeout(()=>read(attempt+1),attempt ? 1600 : 450);
        if (state.remote.size) return;
      }
      for (const [key,item] of remote) {
        const previous = state.remote.get(key);
        if (item.state === "unavailable" && (previous?.state === "resolved" || previous?.state === "unavailable")) {
          remote.set(key,{state:"unavailable",context:previous.context,documentId:previous.documentId,notebookId:previous.notebookId,
            previous:previous.state === "resolved" ? previous.target : previous.previous});
        }
      }
      state.remote = remote;
      refresh(root);
    };
    const read = (attempt:number) => {
      void workspace.resolve(id,[...requests.values()],state.controller.signal,local,state.remote).then(
        result=>finish(result,attempt),
        ()=>finish(new Map([...requests.keys()].map(key=>[key,{state:"unavailable"}])),attempt));
    };
    read(0);
  }

  function merge(root:HTMLElement, outline:Valid):Valid {
    const remote = views.get(root)?.remote;
    if (!remote?.size || !outline.references.some(r=>r.targetDocumentId)) return outline;
    return {...outline,references:outline.references.map(ref=>{
      if (!ref.targetDocumentId) return ref;
      const info = remote.get(keyOf({documentId:ref.targetDocumentId,label:ref.label}));
      return info?.state === "resolved" ? {...ref,resolution:"resolved",target:info.target} : ref;
    })};
  }

  function forget(root:HTMLElement) {
    views.get(root)?.controller.abort();
    views.delete(root);
  }
  function invalidate(changed?:Set<string>, metadataOnly = false) {
    const affected = [...views].filter(([,state])=>!changed?.size || [...state.remote.values()].some(item=>
      !item.documentId || changed.has(item.documentId)) || !state.remote.size);
    if (!metadataOnly) workspace.reset(changed);
    for (const [,state] of affected) {
      state.controller.abort();
      state.signature = "";
    }
    if (!affected.length) return;
    clearTimeout(timer);
    timer = setTimeout(()=>{
      for (const [root,state] of views) if (!state.signature) refresh(root);
    },350);
  }
  return {track, merge, forget, invalidate, get:(root:HTMLElement)=>views.get(root)?.remote,
    dispose(){clearTimeout(timer); for (const root of views.keys()) forget(root);workspace.reset();}};
}
