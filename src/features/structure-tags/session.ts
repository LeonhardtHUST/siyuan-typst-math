import { withAbortScope } from "../../libs/abort-compat.ts";
import type { TagEngine, TagFormat } from "./template.ts";
import { presentationCss, tagPresentation, type TagRenderer } from "./presentation.ts";
import { type TagType } from "./catalog.ts";
import { openTagDialog } from "./dialog.ts";
import { blockIdPattern, documentStructure, planChange, tagAttribute, type Structure } from "./navigation.ts";

async function request(path:string, body:object, signal:AbortSignal) {
  const response = await fetch(path,{method:"POST",signal,redirect:"error",cache:"no-store",
    headers:{"Content-Type":"application/json"},body:JSON.stringify(body)});
  if (!response.ok || Number(response.headers.get("content-length")) > 32*1024*1024) throw Error("read");
  const result = await response.json();
  if (path === "/api/file/getFile") return result;
  if (result?.code !== 0) throw Error("kernel");
  return result.data;
}

const caption = "data-typst-structure-title";
const member = "data-typst-structure-member";
const selector = ".protyle-wysiwyg [data-node-id]["+tagAttribute+"]";
const css = `
.protyle-wysiwyg [${member}] {
  box-shadow: inset 2px 0 color-mix(in srgb,var(--b3-theme-primary) 38%,transparent);
  padding-inline-start: .8em;
}
.protyle-wysiwyg [${caption}] {padding-top:1.65em}
.protyle-wysiwyg [${caption}]::before {
  content:attr(${caption}); position:absolute; top:.18em; left:1em; right:.5em;
  font:600 .86em/1.45 var(--b3-font-family,sans-serif); color:var(--b3-theme-primary);
  text-align:start; white-space:nowrap; overflow:hidden; text-overflow:ellipsis;
  pointer-events:none; user-select:none;
}`;

export function createTagSession(opts:{
  doc:Document; catalog:()=>TagType[]; english:boolean; docId:(node:HTMLElement)=>string|null;
  engine:()=>TagEngine; format:()=>TagFormat; render:TagRenderer;
  jump:(id:string)=>void; error:(text:string)=>void;
}) {
  const {doc,english} = opts;
  const presentation = tagPresentation(opts.render);
  const lifetime = new AbortController();
  let dismiss:((immediate?:boolean)=>void)|undefined;
  let opening = 0;
  let saving = false;
  const load = (id:string,signal?:AbortSignal) => withAbortScope({
    parents:signal ? [lifetime.signal,signal] : [lifetime.signal],timeoutMs:15000,
  },async active=>{
    if (!blockIdPattern.test(id)) throw Error("document");
    const info = await request("/api/block/getBlockInfo",{id},active);
    if (info.rootID !== id || !blockIdPattern.test(info.box) || !/^(?:\/\d{14}-[a-z0-9]{7})+\.sy$/.test(info.path)
        || !info.path.endsWith("/"+id+".sy")) throw Error("document");
    const tree = await request("/api/file/getFile",{path:"/data/"+info.box+info.path},active);
    return documentStructure(tree,id,opts.catalog(),english,opts.format(),opts.engine());
  });

  // Decorate only already mounted blocks. Never mutate editable text or request additional editor pages.
  const views = new Map<string,{sources:Map<string,string[]>;titles:Map<string,string>;headings:Set<string>}>();
  const marked = new Set<HTMLElement>();
  const clear = (el:HTMLElement) => {
    el.removeAttribute(caption);
    el.removeAttribute(member);
    presentation.clear(el);
    marked.delete(el);
  };
  function project(id:string,data:Structure) {
    const sources = new Map<string,string[]>();
    const titles = new Map<string,string>();
    for (const group of data.groups.values()) {
      for (const key of group.members) if (!titles.has(key)) titles.set(key,"");
      const first = group.members[0];
      sources.set(first,[...(sources.get(first) ?? []),group.source]);
      titles.set(first,[titles.get(first),group.caption].filter(Boolean).join("  /  "));
    }
    const headings = new Set([...data.blocks.values()].filter(b=>b.heading).map(b=>b.id));
    views.set(id,{titles,headings,sources});
  }
  let revision = 0;
  let timer:ReturnType<typeof setTimeout>|undefined;
  const pending = new Set<string>();
  // A cold host can mount the editor before the saved tree is readable.
  // Back off per document so multiple panels and DOM mutations share one retry.
  const delays = [250, 1000, 3000, 10000];
  const retries = new Map<string,{attempt:number; timer?:ReturnType<typeof setTimeout>}>();
  function cancelRetry(id:string) {
    clearTimeout(retries.get(id)?.timer);
    retries.delete(id);
  }
  function retry(id:string) {
    const attempt = retries.get(id)?.attempt ?? 0;
    const state = {attempt:attempt+1, timer:undefined as ReturnType<typeof setTimeout>|undefined};
    retries.set(id,state);
    if (attempt >= delays.length) return;
    state.timer=setTimeout(()=>{
      state.timer=undefined;
      schedule(0);
    },delays[attempt]);
  }
  function refresh() {
    if (lifetime.signal.aborted) return;
    for (const el of marked) if (!el.isConnected || !el.matches(selector)) clear(el);
    const visible = new Set<string>();
    for (const el of doc.querySelectorAll<HTMLElement>(selector)) {
      const id = opts.docId(el);
      if (!id || el.closest(".protyle-wysiwyg__embed")) { clear(el); continue; }
      visible.add(id);
      const view = views.get(id);
      if (!view) {
        const failed = retries.get(id);
        if (pending.has(id) || failed?.timer !== undefined || (failed && failed.attempt > delays.length)) continue;
        pending.add(id);
        const version = revision;
        void load(id).then(data=>{
          if (lifetime.signal.aborted || version !== revision) return;
          cancelRetry(id);
          project(id,data);
        }).catch(()=>{
          if (!lifetime.signal.aborted && version === revision) retry(id);
        }).finally(()=>{
          pending.delete(id);
          schedule();
        });
        continue;
      }
      const title = view.titles.get(el.dataset.nodeId ?? "");
      if (title === undefined) { clear(el); continue; }
      marked.add(el);
      if (!el.hasAttribute(member)) el.setAttribute(member,"");
      if (title && el.getAttribute(caption)!==title) el.setAttribute(caption,title);
      if (!title && el.hasAttribute(caption)) el.removeAttribute(caption);
      presentation.paint(el,opts.engine(),view.sources.get(el.dataset.nodeId ?? "") ?? []);
    }
    for (const id of retries.keys()) if (!visible.has(id)) cancelRetry(id);
    for (const id of views.keys()) if (!visible.has(id)) views.delete(id);
  }
  function schedule(delay=50) {
    if (!observer || lifetime.signal.aborted || timer !== undefined) return;
    timer = setTimeout(()=>{ timer=undefined; refresh(); },delay);
  }
  function invalidate(ids?:Set<string>) {
    revision++;
    for (const id of retries.keys()) if (!ids?.size || ids.has(id)) cancelRetry(id);
    if (ids?.size) for (const id of ids) views.delete(id);
    else views.clear();
    if (timer !== undefined) clearTimeout(timer);
    timer=undefined;
    schedule(450);
  }
  type Op = {action?:string; id?:string; rootID?:string; data?:unknown};
  function transaction(event:{context?:{rootIDs?:string[]};data?:{doOperations?:Op[]}[]}) {
    if (!pending.size && !views.size) return;
    if (!Array.isArray(event.data)) return invalidate();
    const ids = new Set<string>(Array.isArray(event.context?.rootIDs) ? event.context.rootIDs : []);
    let changed = false;
    for (const tx of event.data) {
      if (!Array.isArray(tx?.doOperations)) return invalidate();
      for (const op of tx.doOperations) {
        if (op.rootID) ids.add(op.rootID);
        if (["fold","unfold","foldHeading","unfoldHeading"].includes(op.action ?? "")) continue;
        if ((op.action==="update" || op.action==="insert") && typeof op.data==="string" &&
            !op.data.includes("NodeHeading") && !op.data.includes(tagAttribute) &&
            ![...views.values()].some(v=>op.id && (v.headings.has(op.id) || v.titles.has(op.id)))) continue;
        changed = true;
      }
    }
    if (changed && (!ids.size || [...ids].some(id=>pending.has(id) || views.has(id)))) invalidate(ids);
  }
  const win = doc.defaultView;
  const observer = win?.MutationObserver && doc.body ? new win.MutationObserver(records=>{
    if (records.some(r=>r.attributeName===tagAttribute)) return invalidate();
    for (const r of records) {
      if (r.type==="attributes") {
        const el=r.target as Element;
        if (el.hasAttribute(tagAttribute) || el.classList.contains("protyle")) schedule();
        continue;
      }
      if ((r.target as Element).hasAttribute?.(tagAttribute)) return schedule();
      for (const node of [...r.addedNodes,...r.removedNodes]) {
        if (node.nodeType!==1) continue;
        const el = node as Element;
        if (el.hasAttribute(tagAttribute) || el.hasAttribute("data-typst-tag-render") && !el.isConnected ||
            (el.childElementCount && el.querySelector("["+tagAttribute+"]"))) return schedule();
      }
    }
  }) : null;
  const style = observer ? doc.createElement("style") : null;
  if (style && observer) {
    style.textContent = css + presentationCss;
    doc.head.append(style);
    observer.observe(doc.body,{subtree:true,childList:true,attributeFilter:[tagAttribute,"data-doc-id","data-node-id"]});
    schedule();
  }
  async function open(id:string,selected:string[],origin?:HTMLElement) {
    const token = ++opening;
    try {
      const data = await load(id);
      if (lifetime.signal.aborted || token !== opening) return;
      if (selected.some(key=>!data.blocks.has(key))) throw Error("selection");
      dismiss?.(true);
      dismiss = openTagDialog({
        document:doc,items:opts.catalog(),data,selected,origin,english,jump:opts.jump,
        async save(key,members,next) {
          if (saving || token !== opening) throw Error("busy");
          saving=true;
          try {
            const changes = planChange(data,key,members,next);
            if (!changes.length) return;
            const current = await load(id);
            if (JSON.stringify(current.groups.get(key)?.members) !== JSON.stringify(data.groups.get(key)?.members) ||
                changes.some(x=>current.blocks.get(x.id)?.value !== data.blocks.get(x.id)?.value)) throw Error("stale");
            await withAbortScope({parents:[lifetime.signal],timeoutMs:15000}, signal=>
              request("/api/attr/batchSetBlockAttrs",{blockAttrs:changes},signal));
            const confirmed = await load(id);
            if (changes.some(x=>confirmed.blocks.get(x.id)?.value !== x.attrs[tagAttribute])) throw Error("unconfirmed");
            for (const change of changes) {
              for (const node of doc.querySelectorAll<HTMLElement>('.protyle-wysiwyg [data-node-id="'+change.id+'"]')) {
                if (opts.docId(node)!==id) continue;
                const value = change.attrs[tagAttribute];
                if (value) node.setAttribute(tagAttribute,value);
                else node.removeAttribute(tagAttribute);
              }
            }
            revision++;
            cancelRetry(id);
            project(id,confirmed);
            refresh();
          } finally { saving=false; }
        },
      });
    } catch {
      if (!lifetime.signal.aborted && token===opening) opts.error(english ?
        "Could not read the saved blocks. Save the document and reopen Structure tags." :
        "未能读取所选块。请保存文档后重新打开结构标签。");
    }
  }
  return {
    open, invalidate, transaction, rescan:()=>schedule(),
    reformat() { presentation.reset(); invalidate(); },
    async navigation(id:string,signal?:AbortSignal) {
      try { return (await load(id,signal)).navigation; }
      catch (error) {
        if (signal?.aborted || lifetime.signal.aborted) throw error;
        opts.error(english ? "Could not read the document. Export will omit structure tags and equation links." :
          "未能读取文档，导出目录将缺少结构标签和公式编号。");
        return [];
      }
    },
    dispose() {
      lifetime.abort();
      for (const id of retries.keys()) cancelRetry(id);
      observer?.disconnect();
      if (timer !== undefined) clearTimeout(timer);
      dismiss?.(true);
      presentation.reset();
      style?.remove();
      for (const el of marked) clear(el);
      views.clear();
    },
  };
}
