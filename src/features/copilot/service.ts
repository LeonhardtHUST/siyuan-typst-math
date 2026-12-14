import { saveEquationLabel } from "../equation-reference/attributes.ts";
import { equationStyleAttribute, equationStyles, parseEquationReference, type EquationStyle } from "../equation-reference/outline.ts";
import { editMarkdown, verifyMarkdown } from "./edit.ts";
import { parseSnapshot, type SnapshotRow } from "./snapshot.ts";

type Settings = { globalMode: "typst-first" | "katex-first"; typstPreferences: Record<string, string> };
type Args = Record<string, unknown>;
export interface FormulaHost {
  settings(): Promise<Settings>;
  root(id: string): Promise<string>;
  tree(documentId: string): Promise<unknown>;
  post(path: string, body: Args): Promise<unknown>;
}

const validId = /^\d{14}-[a-z0-9]{7}$/;
const target = {
  documentId: { type: "string", description: "思源文档 ID" },
  blockId: { type: "string", description: "块公式 ID 或行内公式所在块 ID" },
};
const change = {
  ...target,
  revision: { type: "string", description: "从 formula_context 复制目标行的 revision" },
  apply: { type: "boolean", description: "默认 false 仅预览，明确指定 true 才保存" },
};
export const schemas = {
  formula_context: {
    properties: { ...target, offset: { type: "integer", minimum: 0 }, limit: { type: "integer", minimum: 1, maximum: 20 },
      query: { type: "string", description: "按源码、标签或编号筛选" } },
    required: [],
  },
  formula_edit: {
    properties: { ...change, slot: { type: "integer", minimum: 0 }, engine: { type: "string", enum: ["typst", "katex"] },
      source: { type: "string", description: "完整新源码，保留已有包装，省略外层美元符号" } },
    required: ["documentId", "blockId", "slot", "revision", "engine", "source"],
  },
  formula_number: {
    properties: { ...change, label: { type: "string", description: "例如 eq:energy，清空可取消编号" },
      style: { type: "string", enum: equationStyles } },
    required: ["documentId", "blockId", "revision"],
  },
};
type Tool = keyof typeof schemas;
type Snapshot = ReturnType<typeof parseSnapshot>;

class Refusal extends Error {}
function check(ok: unknown, reason = "invalid-arguments"): asserts ok {
  if (!ok) throw new Refusal(reason);
}
function id(value: unknown) {
  check(typeof value === "string" && validId.test(value));
  return value;
}

// Bind the whole owner (including surrounding prose), effective policy and displayed number.
// Goja exposes Web Crypto but not necessarily TextEncoder.
async function revision(doc: string, settings: Settings, snapshot: Snapshot, row: SnapshotRow) {
  const text = JSON.stringify([doc, settings, row, snapshot.owners.get(row.blockId)]);
  check(text.length <= 512 * 1024, "owner-too-large");
  const units = new Uint16Array(text.length);
  for (let i = 0; i < text.length; ++i) units[i] = text.charCodeAt(i);
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", units.buffer));
  return Array.from(digest, byte => byte.toString(16).padStart(2, "0")).join("");
}

function wrapper(source: string) {
  const text = source.trimEnd();
  return !text.endsWith("}") ? "" : text.startsWith("\\traw{") ? "raw" : text.startsWith("\\t{") ? "math" : "";
}

export function createFormulaService(host: FormulaHost) {
  const writing = new Set<string>();
  async function markdown(blockId: string) {
    const result = await host.post("/api/block/getBlockKramdown", { id: blockId }) as Args;
    check(typeof result?.kramdown === "string" && result.kramdown.length <= 512 * 1024, "unsupported-markdown");
    return result.kramdown;
  }
  return async (tool: Tool, args: Args) => {
    let locked: string | undefined;
    let sent = false;
    try {
      const schema = schemas[tool];
      check(schema && args && typeof args === "object" && !Array.isArray(args));
      check(Object.keys(args).every(key => Object.prototype.hasOwnProperty.call(schema.properties, key)));
      check(schema.required.every(key => Object.prototype.hasOwnProperty.call(args, key)));
      const blockId = args.blockId === undefined ? undefined : id(args.blockId);
      const doc = args.documentId !== undefined ? id(args.documentId) : blockId ? id(await host.root(blockId)) : undefined;
      check(args.apply === undefined || typeof args.apply === "boolean");
      if (doc && args.apply) {
        check(!writing.has(doc), "busy");
        writing.add(doc);
        locked = doc;
      }
      const settings = await host.settings();
      const { globalMode } = settings;
      if (!doc) {
        check(tool === "formula_context" && !Object.keys(args).length);
        return { ok: true, ...settings };
      }
      const snapshot = parseSnapshot(await host.tree(doc), doc, globalMode);
      const rows = snapshot.rows.filter(row => !blockId || row.blockId === blockId);
      if (tool === "formula_context") {
        const { offset = 0, limit = 10, query = "" } = args;
        check(typeof offset === "number" && Number.isSafeInteger(offset) && offset >= 0);
        check(typeof limit === "number" && Number.isInteger(limit) && limit > 0 && limit <= 20);
        check(typeof query === "string" && query.length <= 256);
        const hits = rows.filter(row => [row.source, row.label, row.number].some(value => value?.includes(query)));
        const page = [];
        let length = 0;
        for (const row of hits.slice(offset, offset + limit)) {
          if (length && length + row.source.length > 16384) break;
          length += row.source.length;
          const truncated = row.source.length > 8192;
          page.push({ ...row, ...(truncated ? { truncated, source: row.source.slice(0, 8192) } :
            { revision: await revision(doc, settings, snapshot, row) }) });
        }
        return { ok: true, documentId: doc, ...settings, documentEngine: snapshot.documentEngine,
          documentReason: snapshot.documentReason, rows: page, total: hits.length,
          nextOffset: offset + page.length < hits.length ? offset + page.length : null };
      }

      check(blockId);
      const row = rows.find(item => item.slot === (tool === "formula_edit" ? args.slot : 0));
      check(row && row.source.length <= 8192, "missing-or-oversize");
      check(args.revision === await revision(doc, settings, snapshot, row), "stale");
      const recheck = async () => {
        check(await host.root(blockId) === doc, "stale");
        const fresh = parseSnapshot(await host.tree(doc), doc, globalMode);
        const current = fresh.rows.find(item => item.blockId === blockId && item.slot === row.slot);
        check(current && args.revision === await revision(doc, await host.settings(), fresh, current), "stale");
        return fresh;
      };
      if (tool === "formula_edit") {
        const owner = snapshot.owners.get(blockId) as { Type: string };
        check(row.kind === "block" || ["NodeParagraph", "NodeHeading"].includes(owner.Type), "unsupported-markdown");
        const source = args.source;
        check(typeof source === "string" && source.length <= 8192);
        check(args.engine === row.engine && wrapper(source) === wrapper(row.source), "language-mismatch");
        const before = await markdown(blockId);
        const after = editMarkdown(before, rows, row.slot, source);
        if (!args.apply) return { ok: true, applied: false, before: row.source, source, engine: row.engine };
        await recheck();
        check(await markdown(blockId) === before, "stale");
        if (before !== after) {
          sent = true;
          await host.post("/api/block/updateBlock", { id: blockId, dataType: "markdown", data: after });
          check(verifyMarkdown(after, await markdown(blockId)), "unconfirmed");
          const saved = parseSnapshot(await host.tree(doc), doc, globalMode);
          const current = saved.rows.filter(item => item.blockId === blockId);
          check(current.length === rows.length && current.every((item, i) =>
            item.kind === rows[i].kind && item.engine === rows[i].engine &&
            item.source === (item.slot === row.slot ? source : rows[i].source)), "unconfirmed");
        }
      } else {
        check(row.kind === "block", "block-only");
        check(args.label !== undefined || args.style !== undefined);
        const label = args.label === undefined ? row.label ?? "eq:b" + blockId : args.label;
        const style = (args.style === undefined ? row.style ?? "section" : args.style) as EquationStyle;
        check(typeof label === "string" && (label ? parseEquationReference(label)?.label === label : args.style === undefined));
        check(equationStyles.includes(style));
        const unique = (state: Snapshot) => !label || !state.rows.some(other => other.blockId !== blockId && other.label === label);
        check(unique(snapshot), "duplicate-label");
        const reference = label ? '((' + blockId + ' "Typst"))' : null;
        const affectedReferences = row.label && row.label !== label ? snapshot.outline.backlinks.get(blockId)?.length ?? 0 : 0;
        if (!args.apply) return { ok: true, applied: false, label: label || null, style: label ? style : null, reference, affectedReferences };
        const fresh = await recheck();
        check(unique(fresh), "duplicate-label");
        const owner = fresh.owners.get(blockId) as { Properties?: Record<string, string> };
        await saveEquationLabel(async (path, body) => {
          if (path === "/api/attr/setBlockAttrs") sent = true;
          return { code: 0, data: await host.post(path, body) };
        }, blockId, row.label, label || null, () => true, owner.Properties?.[equationStyleAttribute] ?? null, style);
        const saved = parseSnapshot(await host.tree(doc), doc, globalMode);
        const result = saved.rows.find(item => item.blockId === blockId);
        check(result && result.label === (label || null) && result.style === (label ? style : null) &&
          (!label || result.number), "unconfirmed");
        return { ok: true, applied: true, label: result.label, style: result.style, number: result.number, reference, affectedReferences };
      }
      return { ok: true, applied: true, blockId, slot: row.slot, engine: row.engine };
    } catch (error) {
      // Never echo host errors (which can include paths or note contents) to the model.
      const known = error instanceof Refusal || (error instanceof Error &&
        ["invalid-replacement", "stale-or-ambiguous", "unsupported-markdown", "over-budget"].includes(error.message));
      return { ok: false, error: sent ? "unconfirmed" : known ? (error as Error).message : "read-failed" };
    } finally {
      if (locked) writing.delete(locked);
    }
  };
}
