import { keywords } from "../../editor/keyword-analysis.ts";
import type { KernelPostLike } from "../document-mode/host.ts";
import { equationLabelAttribute, formatEquationNumber, type EquationOutline, type EquationTarget } from "./outline.ts";
import { equationRowRanges } from "./row-labels.ts";

export type EquationSearch = {
  post: KernelPostLike;
  outline: (documentId: string, signal: AbortSignal) => Promise<EquationOutline | null>;
};
export type SearchScope = "document" | "notebook" | "workspace";
export type SearchRequest = {
  documentId?: string;
  scope: SearchScope;
  query: string;
  offset?: number;
  recent?: readonly string[];
};
export type EquationMatch = { target: EquationTarget; source: string; documentId: string; path: string; box: string };
const nativeId = /^\d{14}-[a-z0-9]{7}$/;
const pageSize = 12;
const literal = (value: string) => "'" + value.replace(/'/g, "''") + "'";

function check(signal?: AbortSignal) {
  if (signal?.aborted) throw new Error("Search cancelled");
}

// A page is a bounded set of candidate blocks, not a number of returned rows.
// Only saved document outlines determine their actual numbers and uniqueness.
// Plain data only: the same query also runs in SiYuan's kernel.
export async function searchEquations(deps: EquationSearch, request: SearchRequest, signal?: AbortSignal) {
  const { documentId, scope, offset = 0 } = request;
  if (!["workspace", "notebook", "document"].includes(scope) ||
      ((scope !== "workspace" || documentId !== undefined) && !nativeId.test(documentId ?? "")) ||
      !Number.isSafeInteger(offset) || offset < 0 || offset > Number.MAX_SAFE_INTEGER - pageSize ||
      typeof request.query !== "string" || request.query.length > 160 || /[\u0000-\u001f]/.test(request.query)) {
    throw new Error("Invalid equation search");
  }
  check(signal);
  const query = request.query.trim();
  const symbol = query.startsWith("@") && query.length > 1 ? query.slice(1) : "";
  const numeric = /^(?:#[^\s]+|\([^()]+\)|〔[^〕]+〕|[①-⑳㉑-㉟㊱-㊿Ⅰ-ⅿ]+|\d+(?:[.-]\d+)*)$/.test(query);
  const number = query.replace(/^#/, "").replace(/^\((.+)\)$/, "$1");
  const notebooks = new Map<string, string>();
  try {
    const response = await deps.post("/api/notebook/lsNotebooks", {});
    const list = (response.data as {notebooks?:unknown})?.notebooks;
    if (response.code === 0 && Array.isArray(list)) {
      for (const item of list) if (nativeId.test(item?.id) && typeof item.name === "string") notebooks.set(item.id, item.name);
    }
  } catch { /* A missing notebook name must not hide matches by label or source. */ }
  check(signal);

  const filters = ["b.type='m'", "(a.block_id IS NOT NULL OR instr(b.content,'<eq:')>0 OR instr(b.markdown,'<eq:')>0)"];
  if (scope === "document") filters.push(`b.root_id='${documentId}'`);
  if (scope === "notebook") filters.push(`b.box=(SELECT box FROM blocks WHERE id='${documentId}')`);
  if (query && !numeric) {
    const term = (symbol || query).toLowerCase();
    const includes = (column: string, text = term) => `instr(lower(${column}),${literal(text)})>0`;
    const alternatives = [includes("b.content"), includes("b.markdown")];
    if (!symbol) {
      alternatives.push(includes("a.value"), includes("b.hpath"));
      for (const [id, name] of notebooks) {
        const prefix = name.toLowerCase() + "/";
        const relative = term.replace(/^\//, "");
        if (prefix.includes(relative)) alternatives.push(`b.box='${id}'`);
        else if (relative.startsWith(prefix)) alternatives.push(`(b.box='${id}' AND ${includes("b.hpath", relative.slice(prefix.length))})`);
      }
    }
    filters.push("(" + alternatives.join(" OR ") + ")");
  }
  const recent = query ? [] : (request.recent ?? []).slice(0, 8).filter(id => nativeId.test(id));
  const priority = recent.length ? "CASE b.id " + recent.map((id, i) => `WHEN '${id}' THEN ${i}`).join(" ") + " ELSE 8 END," : "";
  const stmt = `SELECT b.id,b.root_id,b.box,b.hpath,substr(b.content,1,16384) AS source
    FROM blocks b LEFT JOIN attributes a ON a.block_id=b.id AND a.name='${equationLabelAttribute}'
    WHERE ${filters.join(" AND ")}
    ORDER BY ${priority}b.updated DESC,b.id LIMIT ${pageSize + 1} OFFSET ${offset}`;
  const response = await deps.post("/api/query/sql", {stmt, mode:"readonly"});
  check(signal);
  if (response.code !== 0 || !Array.isArray(response.data)) throw new Error("Equation search failed");
  const blocks = response.data.slice(0, pageSize);
  const docs = new Set<string>();
  for (const row of blocks) {
    if (!nativeId.test(row?.id) || !nativeId.test(row.root_id) || !nativeId.test(row.box) ||
        (scope === "document" && row.root_id !== documentId)) throw new Error("Invalid equation block");
    docs.add(row.root_id);
  }

  const outlines = new Map<string, readonly EquationTarget[]>();
  const queue = [...docs];
  async function load() {
    while (queue.length) {
      check(signal);
      const id = queue.shift()!;
      try {
        const outline = await deps.outline(id, signal!);
        if (outline?.ok) outlines.set(id, outline.targets);
      } catch { /* Omit unavailable documents, never synthesize numbers. */ }
    }
  }
  await Promise.all([load(), load()]);
  check(signal);
  const matches: EquationMatch[] = [];
  for (const row of blocks) {
    const name = notebooks.get(row.box);
    const path = (name ? "/" + name + "/" : "") + String(row.hpath ?? "").replace(/^\/+/, "");
    const source = String(row.source ?? "");
    const targets = outlines.get(row.root_id)?.filter(target => target.blockId === row.id && target.state === "unique") ?? [];
    const ranges = targets.some(t => t.line !== undefined) ? equationRowRanges(source) : [];
    for (const target of targets) {
      const formatted = formatEquationNumber(target.number);
      const range = target.line === undefined ? undefined : ranges[target.line];
      const part = range ? source.slice(range.start, range.end) : source;
      if (numeric && formatted !== number && formatted !== "(" + number + ")") continue;
      if (symbol && !keywords(part).some(word => word.name === symbol)) continue;
      if (query && !numeric && !symbol && range &&
          ![part, target.label, path].some(value => value.toLowerCase().includes(query.toLowerCase()))) continue;
      matches.push({target, documentId:row.root_id, source:part, path, box:row.box});
    }
  }
  const more = response.data.length > pageSize || (blocks.length > 0 && "truncated" in response && response.truncated === true);
  return {matches, more, offset:offset + blocks.length, unavailable:docs.size - outlines.size};
}
