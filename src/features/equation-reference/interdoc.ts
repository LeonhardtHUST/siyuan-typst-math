import type { KernelPostLike } from "../document-mode/host.ts";
import { throwIfAborted } from "../../libs/abort-compat.ts";
import type { EquationOutline, EquationTarget } from "./outline.ts";
import type { ReferenceContext } from "./template.ts";

export type DocumentInfo = { id:string; box:string; hpath:string; notebook:string };
export type Match = {state:"resolved";target:EquationTarget} | {state:"missing"|"conflict"|"unnumbered"};

export function matchEquation(targets:readonly EquationTarget[], blockId:string|undefined, label?:string): Match {
  const own = blockId ? targets.filter(row => row.blockId === blockId) : targets;
  if (blockId && !own.length) return {state:"unnumbered"};
  const matches = label ? own.filter(row => row.label === label) : own;
  if (!matches.length) return {state:"missing"};
  if (matches.length !== 1 || matches[0].state !== "unique") return {state:"conflict"};
  return {state:"resolved", target:matches[0]};
}

const components = (doc:DocumentInfo) => doc.hpath.split("/").filter(Boolean);

// Compare suffixes within a notebook. IDs are only a last resort when even
// the full human-readable paths collide (SiYuan permits identical titles).
export function sourceParts(originBox:string, target:DocumentInfo, peers:readonly DocumentInfo[]): string[] {
  const path = components(target);
  const other = peers.filter(doc => doc.id !== target.id && doc.box === target.box).map(components);
  let count = 1;
  const ambiguous = () => other.some(parts => parts.slice(-count).join("/") === path.slice(-count).join("/"));
  while (count < path.length && ambiguous()) count++;
  const result = path.slice(-count);
  if (ambiguous()) result.push(target.id.slice(-7));
  if (originBox !== target.box) {
    const repeated = peers.some(doc => doc.box !== target.box && doc.notebook === target.notebook);
    result.unshift(repeated ? target.notebook + " (" + target.box.slice(-7) + ")" : target.notebook);
  }
  return result;
}

export function referenceContext(origin:DocumentInfo, target:DocumentInfo, peers:readonly DocumentInfo[], heading?:string):ReferenceContext {
  const scope = origin.id === target.id ? "local" : origin.box === target.box ? "document" : "notebook";
  const path = components(target);
  return {scope, source:scope === "local" ? [] : sourceParts(origin.box,target,peers),
    document:path[path.length-1] ?? "", notebook:target.notebook, path:"/" + [target.notebook,...path].join("/"), heading};
}

const valid = /^\d{14}-[a-z0-9]{7}$/;
export type Request = { originId?:string; blockId?:string; documentId?:string; label?:string };
export type Resolution = (Match | {state:"unavailable";previous?:EquationTarget}|{state:"unrelated"}) & {documentId?:string; notebookId?:string; context?:ReferenceContext};
export type ReferenceMap = Map<string,Resolution>;
export const keyOf = (ref:Request) => (ref.originId ? ref.originId + ":" : "") + (ref.blockId ?? "doc:" + ref.documentId) + "#" + (ref.label ?? "");
type Row = Record<string,string>;

export function workspaceResolver(post: KernelPostLike, outline:(id:string,signal:AbortSignal)=>Promise<EquationOutline|null>, recentNames?:ReadonlyMap<string,string>) {
  async function rows(stmt:string, signal:AbortSignal):Promise<Row[]> {
    throwIfAborted(signal);
    const response = await post("/api/query/sql",{stmt, mode:"readonly"});
    throwIfAborted(signal);
    if (response.code !== 0 || !Array.isArray(response.data) || ("truncated" in response && response.truncated)) throw Error("Incomplete reference metadata");
    return response.data;
  }
  async function byId(ids:Set<string>, fields:string, signal:AbortSignal) {
    const keys = [...ids].filter(id=>valid.test(id));
    const result:Row[] = [];
    for (let i=0; i<keys.length; i+=48) {
      result.push(...await rows("SELECT id,"+fields+" FROM blocks WHERE id IN ('"+keys.slice(i,i+48).join("','")+"') LIMIT 48",signal));
    }
    return result;
  }

  async function resolve(originId:string, requests:Request[], signal:AbortSignal, local?:EquationOutline, previous?:ReferenceMap):Promise<ReferenceMap> {
    const result:ReferenceMap = new Map();
    const ids = new Set([originId]);
    for (const ref of requests) {
      ids.add(ref.blockId ?? ref.documentId ?? "");
      if (ref.originId) ids.add(ref.originId);
    }
    const records = await byId(ids,"root_id,box,hpath,type",signal);
    const notebookResult = await post("/api/notebook/lsNotebooks",{});
    throwIfAborted(signal);
    const boxes = (notebookResult.data as {notebooks?:unknown})?.notebooks;
    if (!Array.isArray(boxes) || notebookResult.code !== 0) throw Error("Notebook list unavailable");
    const names = new Map<string,string>(boxes.filter(box=>!box.closed).map(box=>[box.id,box.name]));
    const info = (row:Row):DocumentInfo => ({id:row.root_id,box:row.box,hpath:row.hpath,notebook:names.get(row.box) ?? ""});
    const index = new Map(records.map(row=>[row.id,row]));
    const origin = index.get(originId);
    if (!origin || !names.has(origin.box)) throw Error("Source document unavailable");
    const documents = new Map(records.map(row=>[row.root_id,info(row)]));
    // File-tree events precede the SQL index. Prefer a verified rename until
    // the next sync, without forcing a separate request for every equation.
    for (const doc of documents.values()) {
      const name = recentNames?.get(doc.id);
      if (name) doc.hpath = doc.hpath.slice(0,doc.hpath.lastIndexOf("/")+1) + name;
    }
    const peers = [...documents.values()];
    // Only request homonyms of the named documents. Titles are notebook data,
    // never interpreted as a SQL expression.
    const multipleOrigins = requests.some(ref=>ref.originId && ref.originId!==originId);
    const titles = [...new Set(peers.filter(d=>d.id!==originId || multipleOrigins).map(d=>d.hpath.split("/").pop()!))];
    for (let i=0; i<titles.length; i+=32) {
      const quoted = titles.slice(i,i+32).map(title=>"'"+title.replace(/'/g, "''")+"'").join(",");
      for (const row of await rows("SELECT id,root_id,box,hpath FROM blocks WHERE type='d' AND content IN ("+quoted+") LIMIT 256",signal)) peers.push(info(row));
    }
    const groups = new Map<string,Request[]>();
    for (const ref of requests) {
      const row = index.get(ref.blockId ?? ref.documentId!);
      if (!row) {
        // Closed notebooks disappear from the SQL index. Keep the last verified
        // number until the notebook is available to confirm a deletion.
        const notebookId = previous?.get(keyOf(ref))?.notebookId;
        result.set(keyOf(ref),notebookId && !names.has(notebookId) ? {state:"unavailable",notebookId} : {state:"missing"});
        continue;
      }
      if (!names.has(row.box) || !valid.test(row.root_id)) { result.set(keyOf(ref),{state:"unavailable"}); continue; }
      if (ref.blockId ? row.type !== "m" : row.type !== "d") { result.set(keyOf(ref),{state:"unrelated"}); continue; }
      const group = groups.get(row.root_id) ?? [];
      group.push(ref);
      groups.set(row.root_id,group);
    }
    const headings = new Map<string,string>();
    const jobs = groups.entries();
    async function worker() {
      for (const [id,group] of jobs) {
        throwIfAborted(signal);
        const saved = originId === id && local ? local : await outline(id, signal);
        const target = documents.get(id)!;
        let heading = "";
        const sections = new Map<string,string>();
        if (saved?.ok) for (const e of saved.events) {
          if (e.kind === "heading") heading = e.blockId;
          else if (e.kind === "equation" && heading) sections.set(e.blockId,heading);
        }
        for (const ref of group) {
          const match = saved?.ok ? matchEquation(saved.targets,ref.blockId,ref.label) : {state:"unavailable" as const};
          const key = keyOf(ref);
          const from = ref.originId ? index.get(ref.originId) : origin;
          if (!from) { result.set(key,{state:"unavailable"}); continue; }
          const context = referenceContext(info(from),target,peers);
          result.set(key,{...match,documentId:id,notebookId:target.box,context});
          const section = match.state === "resolved" && sections.get(match.target.blockId);
          if (section) headings.set(key,section);
        }
      }
    }
    await Promise.all([worker(),worker()]);
    if (headings.size) {
      const labels = await byId(new Set(headings.values()),"content",signal);
      const titles = new Map(labels.map(row=>[row.id,row.content]));
      for (const [key,id] of headings) result.get(key)!.context = {...result.get(key)!.context!,heading:titles.get(id)};
    }
    return result;
  }
  return resolve;
}
