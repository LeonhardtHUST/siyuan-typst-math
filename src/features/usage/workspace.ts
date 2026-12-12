import type { ResolvedPreset } from "../presets/presets.ts";
import { journal } from "./backup.ts";
import { readBlockOverride, readDocumentMode } from "../document-mode/mode.ts";
import { pairs, preferences, rewrite, type Choices, type Counts } from "./aliases.ts";

export type Options = {
  initial: unknown;
  preset?: (context: {documentId:string;formulaId:string;notebookId:string}) => ResolvedPreset;
  save: (value: Choices) => Promise<void>;
  typstFirst: () => boolean;
  active: () => boolean;
};
export type Edit = {
  id: string;
  doc: string;
  typst: boolean;
  before: string;
  after: string;
};
export type Batch = { edits: Edit[]; choices: Choices };
export const limit = 16 * 1024 * 1024;
const valid = (id: string) => typeof id === "string" && /^\d{14}-[a-z0-9]{7}$/.test(id);
const ensureId = (id: string) => {
  if (!valid(id)) throw Error("Unexpected block ID");
  return id;
};

async function post(path: string, body: object) {
  const response = await fetch(path, { method: "POST", credentials: "same-origin", redirect: "error",
    headers: {"Content-Type":"application/json"}, body: JSON.stringify(body) });
  if (!response.ok) throw Error(path);
  const result = await response.json();
  if (result?.code !== 0) throw Error(path);
  return result.data;
}

async function sql(stmt: string) {
  const rows = await post("/api/query/sql", {stmt});
  if (!Array.isArray(rows)) throw Error("Invalid query response");
  return rows;
}

async function documentTypst(doc: string, options: Options) {
  const attrs = await post("/api/attr/getBlockAttrs", {id: ensureId(doc)});
  if (!attrs || typeof attrs !== "object") throw Error("Missing document attributes");
  const {mode} = readDocumentMode(attrs);
  if (mode !== "follow") return mode === "typst";
  if (options.typstFirst()) return true;
  const head = await post('/api/block/getChildBlocks',{id:doc});
  if (!Array.isArray(head)) throw Error('Missing document head');
  // Child blocks carry IDs in document order. Read Markdown separately on
  // kernels that omit it from the child list.
  const children = head.slice(0, 5);
  const missing = children.filter(row => typeof row.markdown !== "string").map(row => ensureId(row.id));
  const rows = missing.length ? await sql("SELECT id,markdown FROM blocks WHERE id IN (" +
    missing.map(id => "'" + id + "'").join(",") + ")") : [];
  const byId = new Map(rows.map(row => [row.id,row.markdown]));
  const first = children.map(row => (row.markdown ?? byId.get(row.id)).replace(/[\u200b-\u200d\ufeff]/g,"").trim()).find(Boolean);
  return /^<!--\s*typst-math\s*-->$/.test(first ?? "");
}

const names = new Set(pairs.flat().map(word=>word.split(/[.(]/)[0]));
export function customBindings(preset?: Pick<ResolvedPreset,"processor" | "macros" | "preamble">) {
  if (!preset) return false;
  if (preset.processor || /\b(?:import|include|eval)\b/.test(preset.preamble)) return true;
  return [...Object.keys(preset.macros), ...preset.preamble.match(/[a-zA-Z]+/g) ?? []].some(word=>names.has(word));
}

async function readBlock(id: string): Promise<string> {
  const result = await post("/api/block/getBlockDOM", {id: ensureId(id)});
  if (result?.id !== id || typeof result.dom !== "string" || !result.dom) throw Error("Block unavailable");
  return result.dom;
}

// Only a single leaf can be edited. Ignore projected content, comments, code
// and nested blocks even when they contain convincing-looking math markup.
function parse(id: string, dom: string) {
  const template = document.createElement("template");
  template.innerHTML = dom.trim();
  const root = template.content.firstElementChild;
  if (!root || root.getAttribute("data-node-id") !== id || template.content.childNodes.length !== 1 ||
      root.querySelector("[data-node-id],script,object,iframe,template") ||
      !root.matches('div:is([data-type="NodeMathBlock"],[data-type="NodeParagraph"],[data-type="NodeHeading"],[data-type="NodeTable"])')) {
    throw Error("Ambiguous block");
  }
  return root;
}

export function planBlock(id: string, dom: string, typst: boolean, choices: Choices, counts: Counts) {
  const root = parse(id,dom);
  const before = root.outerHTML;
  const math = root.matches('[data-type="NodeMathBlock"]') ? [root] :
    root.querySelectorAll('span[data-type~="inline-math"][data-content]');
  let total = 0, skipped = 0;
  for (const node of math) {
    const source = node.getAttribute("data-content");
    if (source === null || node.closest('code,pre,[data-type~="code"],.protyle-attr,.protyle-wysiwyg__embed') ||
        /<br\s*\/?>|&(?:quot|#\d+|#x[\da-f]+);/i.test(source)) { skipped++; continue; }
    const {override} = readBlockOverride({
      "custom-typstmath": node.getAttribute("custom-typstmath"),
      "custom-katexmath": node.getAttribute("custom-katexmath"),
    });
    const next = rewrite(source, override ? override === "typst" : typst, choices, counts);
    if (next === null) { skipped++; continue; }
    total++;
    if (source !== next) node.setAttribute("data-content",next);
  }
  return {before,after:root.outerHTML,total,skipped};
}

export async function scan(options: Options, choices: Choices, progress: (blocks: number) => void) {
  const counts: Counts = {}, edits: Edit[] = [];
  const modes = new Map<string,boolean>();
  let cursor = "", total = 0, skipped = 0, blocks = 0, bytes = 0;
  for (;;) {
    // Keyset pagination also works when SiYuan caps the result below LIMIT.
    const rows = await sql(`SELECT id,root_id,box FROM blocks WHERE id>'${cursor}'
      AND (type='m' OR (type IN ('p','h','t') AND instr(markdown,'$')>0))
      ORDER BY id LIMIT 128`);
    if (!rows.length) break;
    for (const row of rows) {
      if (!options.active()) throw Error("Stopped");
      const id = ensureId(row.id), doc = ensureId(row.root_id);
      if (id <= cursor) throw Error("Invalid page");
      cursor = id;
      if (customBindings(options.preset?.({documentId:doc,formulaId:id,notebookId:ensureId(row.box)}))) {
        skipped++;
        continue;
      }
      if (!modes.has(doc)) modes.set(doc,await documentTypst(doc,options));
      const typst = modes.get(doc)!;
      const dom = await readBlock(id);
      let plan;
      try { plan = planBlock(id, dom, typst, choices, counts); }
      catch { skipped++; continue; }
      total += plan.total;
      skipped += plan.skipped;
      if (plan.before !== plan.after) {
        if (!roundTrips(id,plan.before,plan.after)) { skipped++; continue; }
        const edit = {id,doc,typst,before:plan.before,after:plan.after};
        bytes += new Blob([JSON.stringify(edit)]).size + 1;
        if (bytes <= limit) edits.push(edit);
      }
      if (++blocks % 20 === 0) progress(blocks);
    }
  }
  return {counts,total,skipped,bytes,batch:{edits,choices}};
}

function normalized(id: string, dom: string) {
  const root = parse(id,dom);
  // An update changes the kernel timestamp even for an otherwise exact edit.
  root.removeAttribute("updated");
  root.removeAttribute("data-node-index");
  // SiYuan may emit custom attributes in a different order on each read.
  for (const node of [root,...root.querySelectorAll("*")]) {
    const attrs = Array.from(node.attributes).sort((a,b)=>a.name.localeCompare(b.name));
    for (const attr of attrs) node.removeAttributeNode(attr);
    for (const attr of attrs) node.setAttributeNodeNS(attr);
  }
  return root.outerHTML;
}

type Lute = {
  SetProtyleWYSIWYG(on: boolean): void;
  SetTextMark(on: boolean): void;
  SetHTMLTag2TextMark(on: boolean): void;
  SetKramdownIAL(on: boolean): void;
  SpinBlockDOM(dom: string): string;
};

// Lute can re-escape quotes or entities elsewhere in the same paragraph.
// Reject the entire block unless both snapshots survive a local round trip.
let lute: Lute | undefined;
function roundTrips(id: string, ...snapshots: string[]) {
  try {
    if (!lute) {
      const engine = (window as unknown as {Lute:{New():Lute}}).Lute.New();
      engine.SetProtyleWYSIWYG(true);
      engine.SetTextMark(true);
      engine.SetHTMLTag2TextMark(true);
      engine.SetKramdownIAL(true);
      lute = engine;
    }
    return snapshots.every(dom => normalized(id,dom) === normalized(id,lute!.SpinBlockDOM(dom)));
  } catch { return false; }
}

export type Access = {
  read: (id: string) => Promise<string>;
  write: (id: string, data: string) => Promise<void>;
  normalize: typeof normalized;
};
const kernel: Access = {
  read: readBlock,
  async write(id, data) {
    await post("/api/block/updateBlock", {id:ensureId(id), dataType:"dom", data});
  },
  normalize: normalized,
};

export async function writeChecked(edit: Edit, undo: boolean, active: () => boolean, io = kernel) {
  const {id,before,after} = edit;
  const [from,to] = undo ? [after,before] : [before,after];
  const current = io.normalize(id,await io.read(id));
  if (current === io.normalize(id,to)) return "unchanged";
  if (current !== io.normalize(id,from)) return "stale";
  if (!active()) throw Error("Stopped");
  await io.write(id,to);
  if (io.normalize(id,await io.read(id)) !== io.normalize(id,to)) throw Error("Readback mismatch");
  return "written";
}

export async function apply(options: Options, batch: Batch, undo: boolean, progress: (n: number) => void) {
  const choices = preferences(batch.choices);
  let written = 0, skipped = 0;
  for (const entry of batch.edits) {
    if (!options.active()) throw Error("Stopped");
    const {id,doc,typst,before,after} = entry;
    // Reconstruct every edit, including those read from persistent storage.
    const checked = planBlock(ensureId(id),before,typst,choices,{});
    if (checked.before !== before || checked.after !== after) throw Error("Backup mismatch");
    const rows = await sql(`SELECT root_id,box FROM blocks WHERE id='${id}'`);
    if (!roundTrips(id,before,after) || rows.length !== 1 || rows[0].root_id !== doc ||
        (!undo && (await documentTypst(doc,options) !== typst ||
          customBindings(options.preset?.({documentId:doc,formulaId:id,notebookId:ensureId(rows[0].box)})))) ||
        document.querySelector(`.protyle-wysiwyg [data-node-id="${id}"]`)) {
      skipped++;
      continue;
    }
    const status = await writeChecked(entry,undo,options.active);
    if (status === "written") {
      // No receipt on an interrupted or unverifiable write. Keep the original
      // snapshot available for manual recovery without risking other edits.
      if (!undo) await journal("verified",undefined,id);
      progress(++written);
    }
    if (status === "stale") skipped++;
  }
  return {written,skipped};
}
