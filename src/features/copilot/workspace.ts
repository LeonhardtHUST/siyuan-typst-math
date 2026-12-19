import { loadBacklinks } from "../equation-reference/backlinks.ts";
import { keyOf, matchEquation, workspaceResolver, type Request } from "../equation-reference/interdoc.ts";
import {
  equationRefAttribute, formatEquationNumber, parseInlineEquationAnchor, type EquationTarget,
} from "../equation-reference/outline.ts";
import { searchEquations } from "../equation-reference/picker-search.ts";
import { equationLabelPattern } from "../equation-reference/row-labels.ts";
import {
  defaultReferenceTemplates, formatReference, isReferenceTemplate, referenceTemplateFor,
} from "../equation-reference/template.ts";
import { check, digest, id, optionalChoice } from "./arguments.ts";
import { verifyMarkdown } from "./edit.ts";
import type { FormulaHost } from "./service.ts";
import type { createSyntaxChecker } from "./syntax.ts";
import { parseSnapshot } from "./snapshot.ts";

type Args = Record<string, unknown>;
type Snapshot = ReturnType<typeof parseSnapshot>;
type Mode = "typst-first" | "katex-first";
type Markdown = (blockId: string) => Promise<string>;
const documentId = { type: "string", description: "思源文档 ID" };
const blockId = { type: "string", description: "目标公式块 ID" };
const label = { type: "string", description: "目标公式标签，多编号公式请指定子式标签" };
const offset = { type: "integer", minimum: 0 };
const change = {
  documentId,
  blockId: { type: "string", description: "要插入或修复引用的来源段落 ID" },
  targetBlockId: blockId, label,
  revision: { type: "string", description: "本工具按相同参数预览返回的 revision" },
  apply: { type: "boolean", description: "默认仅预览。确认保存时传 true。" },
};
const required = ["documentId", "blockId", "targetBlockId"];
export const workspaceSchemas = {
  search_equations: {
    properties: { documentId, scope: { type: "string", enum: ["document", "notebook", "workspace"] },
      query: { type: "string", maxLength: 160 }, offset, matchOffset: offset },
    required: [],
  },
  resolve_equation_reference: {
    properties: { documentId, blockId, label, sourceDocumentId: { ...documentId, description: "引用所在的文档 ID，用于决定来源显示方式" },
      template: { type: "string", maxLength: 120 } },
    required: [],
  },
  get_equation_backlinks: { properties: { blockId, label, offset }, required: ["blockId"] },
  insert_equation_reference: { properties: change, required },
  inspect_equation_references: { properties: { documentId, offset, limit: { type: "integer", minimum: 1, maximum: 20 } }, required: ["documentId"] },
  repair_equation_reference: {
    properties: { ...change, kind: { type: "string", enum: ["native", "label"] },
      slot: { ...offset, description: "来源段落中从 0 开始的原生公式引用序号" } },
    required: [...required, "kind"],
  },
};
type Tool = keyof typeof workspaceSchemas;
export function isWorkspaceTool(name: string): name is Tool {
  return Object.prototype.hasOwnProperty.call(workspaceSchemas, name);
}

function pageStart(value: unknown = 0) {
  check(typeof value === "number" && Number.isSafeInteger(value) && value >= 0 && value < Number.MAX_SAFE_INTEGER - 20);
  return value;
}

function description(target: EquationTarget) {
  const { blockId, label, number, line } = target;
  const anchor = line === undefined ? "式" : label;
  return { blockId, label, number: formatEquationNumber(number), ...(line === undefined ? {} : {line}),
    reference: '((' + blockId + ' "' + anchor + '"))' };
}

function requireTarget(snapshot: Snapshot, blockId: string, label?: string) {
  check(snapshot.rows.some(row => row.blockId === blockId && row.kind === "block"), "missing-target");
  const match = matchEquation(snapshot.outline.targets, blockId, label);
  check(match.state === "resolved", match.state === "conflict" ? "ambiguous-target" :
    match.state === "unnumbered" ? "unnumbered-target" : "missing-target");
  return match.target;
}

async function templates(host: FormulaHost) {
  const saved = JSON.parse(await host.readSettings?.() ?? "{}");
  const values = defaultReferenceTemplates("式 {number}");
  for (const key of Object.keys(values) as (keyof typeof values)[]) {
    if (isReferenceTemplate(saved?.[key])) values[key] = saved[key];
  }
  return values;
}

// Resolve only directly requested targets, from the latest saved snapshots.
export async function workspaceTool(name: Tool, args: Args, host: FormulaHost, mode: Mode,
  markdown: Markdown, sending: () => void, syntax: ReturnType<typeof createSyntaxChecker>) {
  const offset = pageStart(args.offset);
  if (args.label !== undefined) check(typeof args.label === "string" && equationLabelPattern.test(args.label));
  const label = args.label as string | undefined;
  const snapshot = async (doc: string) => parseSnapshot(await host.tree(id(doc)), doc, mode);
  const post = async (path: string, body: Args) => ({ code: 0, data: await host.post(path, body) });
  const blocks = new Map<string, Snapshot["rows"][number]>();
  const outline = async (doc: string) => {
    try {
      const state = await snapshot(doc);
      if (name === "search_equations") {
        for (const row of state.rows) if (row.kind === "block") blocks.set(doc + "/" + row.blockId, row);
      }
      return state.outline;
    } catch { return null; }
  };
  const resolve = workspaceResolver(post, outline);
  // Kernel Goja does not provide AbortController. Reads are bounded by the host.
  const signal = { aborted: false } as AbortSignal;
  if (name === "search_equations") {
    const scope = optionalChoice(args.scope, "document", "notebook", "workspace") ??
      (args.documentId ? "document" : "workspace");
    const {query = ""} = args;
    check(typeof query === "string" && query.length <= 160 && !/[\u0000-\u001f]/.test(query));
    const documentId = scope !== "workspace" || args.documentId !== undefined ? id(args.documentId) : undefined;
    const start = pageStart(args.matchOffset);
    const page = await searchEquations({ post, outline }, { documentId, scope, query, offset });
    const matches = await Promise.all(page.matches.slice(start, start + 20).map(async ({ target, documentId, source, path, box }) => {
      // SQL excerpts may be truncated or a single labelled line. Check the full saved block.
      const row = blocks.get(documentId + "/" + target.blockId)!;
      return { ...description(target), documentId, notebookId: box, path, source: source.slice(0, 512),
        truncated: source.length > 512, engine: row.engine, syntax: await syntax(row.source, row.engine) };
    }));
    const end = start + matches.length;
    return { ok: true, matches, unavailable: page.unavailable,
      nextOffset: end < page.matches.length ? offset : page.more ? page.offset : null,
      nextMatchOffset: end < page.matches.length ? end : 0 };
  }
  if (name === "resolve_equation_reference") {
    const blockId = args.blockId !== undefined ? id(args.blockId) : undefined;
    check(blockId || (args.documentId && label));
    check(args.template === undefined || isReferenceTemplate(args.template));
    const doc = args.documentId !== undefined ? id(args.documentId) : id(await host.root(blockId!));
    const origin = args.sourceDocumentId !== undefined ? id(args.sourceDocumentId) : doc;
    const ref = { blockId, documentId: doc, label };
    const result = (await resolve(origin, [ref], signal)).get(keyOf(ref));
    check(result, "read-failed");
    if (result.state !== "resolved") return { ok: true, state: result.state };
    if (args.documentId !== undefined) check(result.documentId === doc, "stale");
    const target = description(result.target);
    const template = typeof args.template === "string" ? args.template : referenceTemplateFor(await templates(host), result.context);
    return { ok: true, state: result.state, documentId: result.documentId, ...target, path: result.context?.path,
      text: formatReference(template, target.number, target.label, result.context) };
  }
  if (name === "get_equation_backlinks") {
    const blockId = id(args.blockId);
    const documentId = id(await host.root(blockId));
    const target = await snapshot(documentId);
    const single = target.outline.targets.filter(t => t.blockId === blockId).length === 1;
    if (label) requireTarget(target, blockId, label);
    const page = await loadBacklinks({ post, blockId, documentId, targets: async () => target.outline.targets,
      rowsOnly: false, showFirst: true, open: () => false }, offset);
    // Retain the extracted links only, never a full tree per source document.
    const sources = new Map<string, { native: Snapshot["nativeReferences"]; labels: Snapshot["outline"]["references"] } | null>();
    const backlinks = [];
    for (const item of page.items) {
      const doc = id(item.documentId);
      if (!sources.has(doc)) {
        const state = doc === documentId ? target : await snapshot(doc).catch(() => null);
        sources.set(doc, state && { native: state.nativeReferences, labels: state.outline.references });
      }
      const source = sources.get(doc);
      if (!source) continue;
      const slots = source.native.filter(ref => ref.blockId === item.id && ref.targetBlockId === blockId &&
        (!label || (ref.label ? ref.label === label : single))).map(ref => ref.slot);
      const paragraph = source.labels.find(ref => ref.blockId === item.id &&
        (ref.targetDocumentId ?? doc) === documentId && (!label || ref.label === label) &&
        target.outline.targets.some(t => t.blockId === blockId && t.label === ref.label && t.state === "unique"));
      if (slots.length || paragraph) backlinks.push({ documentId: doc, blockId: item.id, path: item.path, slots,
        ...(paragraph ? {paragraphLabel: paragraph.label} : {}) });
    }
    return { ok: true, documentId, blockId, backlinks, unavailable: [...sources.values()].filter(value => !value).length,
      nextOffset: page.more ? offset + page.items.length : null };
  }
  const doc = id(args.documentId);
  const source = await snapshot(doc);
  if (name === "inspect_equation_references") {
    const limit = pageStart(args.limit ?? 10);
    check(limit >= 1 && limit <= 20);
    const refs: { kind: string; blockId: string; slot?: number; ref?: Request }[] = [
      ...source.nativeReferences.map(r => ({ kind: "native", blockId: r.blockId, slot: r.slot,
        ref: {blockId: r.targetBlockId, label: r.label} })),
      ...source.outline.references.map(r => ({ kind: "label", blockId: r.blockId,
        ref: {documentId: r.targetDocumentId ?? doc, label: r.label} })),
      ...source.outline.invalid.filter(r => r.kind === "reference").map(r => ({kind: "label", blockId: r.blockId})),
    ];
    const page = refs.slice(offset, offset + limit);
    const requests = page.flatMap(item => item.ref ? [item.ref] : []);
    const results = requests.length ? await resolve(doc, requests, signal, source.outline) : null;
    const references = page.map(({ref, ...location}) => {
      if (!ref) return { ...location, state: "invalid" };
      const hit = results?.get(keyOf(ref));
      return { ...location, state: hit?.state ?? "unavailable", targetBlockId: ref.blockId ??
        (hit?.state === "resolved" ? hit.target.blockId : undefined), targetDocumentId: hit?.documentId ?? ref.documentId,
        label: ref.label, number: hit?.state === "resolved" ? formatEquationNumber(hit.target.number) : undefined };
    });
    return { ok: true, documentId: doc, references, total: refs.length,
      nextOffset: offset + references.length < refs.length ? offset + references.length : null };
  }
  return changeReference(name, args, host, source, snapshot, markdown, sending);
}

// Refuse an ambiguous source instead of rewriting rendered text. Match every
// recognized anchor against the saved tree, including repeated links in a block.
function reviseParagraph(before: string, native: Snapshot["nativeReferences"], target: EquationTarget, slot?: number) {
  const ial = /\r?\n\{:[^\r\n]*\}[ \t]*(?:\r?\n)*$/.exec(before)?.[0] ?? "";
  const body = before.slice(0, before.length - ial.length);
  check(body.trim() && !/[\r\n]|<span\b|&(?:#\d+|#x[\da-f]+|[a-z][a-z0-9]*);/i.test(body), "unsupported-markdown");
  const matches = [...body.matchAll(/\(\((\d{14}-[a-z0-9]{7}) "([^"\n]*)"\)\)/g)]
    .filter(match => parseInlineEquationAnchor(match[2]));
  check(matches.length === native.length && matches.every((match, i) =>
    native[i].targetBlockId === match[1] && native[i].label === parseInlineEquationAnchor(match[2])?.label), "stale-or-ambiguous");
  if (slot === undefined) {
    const reference = description(target).reference;
    return { reference, after: body + " " + reference + ial };
  }
  const match = matches[slot];
  check(match, "missing-reference");
  const template = parseInlineEquationAnchor(match[2])!.template;
  const anchor = target.line === undefined ? template || "式" : target.label + (template ? " | " + template : "");
  const reference = '((' + target.blockId + ' "' + anchor + '"))';
  return { reference, after: body.slice(0, match.index) + reference + body.slice(match.index! + match[0].length) + ial };
}

async function changeReference(name: Tool, args: Args, host: FormulaHost, source: Snapshot,
  snapshot: (doc: string) => Promise<Snapshot>, markdown: Markdown, sending: () => void) {
  const doc = id(args.documentId);
  const block = id(args.blockId);
  const destination = id(args.targetBlockId);
  const owner = source.owners.get(block) as {Type?: string; Properties?: Record<string, string>};
  check(owner?.Type === "NodeParagraph" && await host.root(block) === doc, "missing-source");
  const targetDoc = id(await host.root(destination));
  const saved = targetDoc === doc ? source : await snapshot(targetDoc);
  const target = requireTarget(saved, destination, args.label as string | undefined);
  const repair = name === "repair_equation_reference";
  const kind = repair ? optionalChoice(args.kind, "label", "native") : "native";
  check(kind && (kind !== "label" || args.slot === undefined));
  if (repair && kind === "native") check(args.slot !== undefined);
  const slot = args.slot === undefined ? undefined : pageStart(args.slot);
  const previous = owner.Properties?.[equationRefAttribute];
  if (kind === "label") check(previous, "missing-reference");
  const before = await markdown(block);
  const native = source.nativeReferences.filter(ref => ref.blockId === block);
  const { after, reference } = kind === "native" ? reviseParagraph(before, native, target, slot)
    : { after: before, reference: (targetDoc === doc ? "" : targetDoc + "#") + target.label };
  // A static alias such as “式” can also point to an ordinary paragraph.
  // Allow a deleted target to be repaired, but never rewrite a known non-formula.
  if (repair && kind === "native" && slot !== undefined) {
    const oldId = id(native[slot].targetBlockId);
    const rows = await host.post("/api/query/sql", {
      stmt: "SELECT type FROM blocks WHERE id = '" + oldId + "' LIMIT 1", mode: "readonly",
    });
    check(Array.isArray(rows) && (!rows.length || rows[0]?.type === "m"), "unrelated");
  }
  // Kramdown may omit the IAL, so bind the saved paragraph reference separately.
  const fingerprint = (state: Snapshot, current: EquationTarget, text: string) =>
    digest([name, doc, block, text, kind, slot, previous, targetDoc, current, state.owners.get(destination), reference], 1024 * 1024);
  const revision = await fingerprint(saved, target, before);
  const plan = { ok: true, documentId: doc, blockId: block, targetDocumentId: targetDoc, targetBlockId: destination,
    label: target.label, number: formatEquationNumber(target.number), kind, reference, revision,
    ...(kind === "label" ? { previous } : { slot: slot ?? native.length, previousTarget: slot === undefined ? undefined : native[slot].targetBlockId }) };
  if (!args.apply) return { ...plan, applied: false };
  check(args.revision === revision, "stale");
  check(await host.root(destination) === targetDoc && await host.root(block) === doc, "stale");
  const fresh = await snapshot(targetDoc);
  const current = requireTarget(fresh, destination, target.label);
  check(await fingerprint(fresh, current, await markdown(block)) === revision, "stale");
  if (kind === "label") {
    const readLabel = async () => {
      const result = await host.post("/api/attr/getBlockAttrs", { id: block }) as Args;
      return ((result.attrs ?? result) as Args)[equationRefAttribute];
    };
    check(await readLabel() === previous, "stale");
    if (previous !== reference) {
      sending();
      await host.post("/api/attr/setBlockAttrs", { id: block, attrs: { [equationRefAttribute]: reference } });
      check(await readLabel() === reference, "unconfirmed");
    }
  } else if (before !== after) {
    sending();
    await host.post("/api/block/updateBlock", { id: block, dataType: "markdown", data: after });
    check(verifyMarkdown(after, await markdown(block)), "unconfirmed");
    const refs = (await snapshot(doc)).nativeReferences.filter(ref => ref.blockId === block);
    const changed = refs[slot ?? native.length];
    check(refs.length === native.length + (repair ? 0 : 1) && changed?.targetBlockId === destination &&
      changed.label === (target.line === undefined ? undefined : target.label), "unconfirmed");
  }
  return { ...plan, applied: true };
}
