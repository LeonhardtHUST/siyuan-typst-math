import { buildMathBlockMarkdown } from "../conversion/host-writeback.ts";
import { equationMarkerSource } from "../equation-reference/outline.ts";
import { parseEquationRows } from "../equation-reference/row-labels.ts";
import { check, digest, id } from "./arguments.ts";
import type { FormulaHost } from "./service.ts";
import { parseSnapshot } from "./snapshot.ts";
import type { SyntaxReport } from "./syntax.ts";

export const createSchema = {
  properties: {
    documentId: { type: "string", description: "在该文档末尾追加一个块公式" },
    source: { type: "string", maxLength: 8192, description: "完整公式源码，不含外层美元符号" },
    engine: { type: "string", enum: ["typst", "katex"] },
    revision: { type: "string", description: "使用相同参数预览得到的一次性 revision" },
    apply: { type: "boolean", description: "默认仅预览，明确授权后传 true 才保存" },
  },
  required: ["documentId", "source", "engine"],
};

// An append is not idempotent. Consume a preview before sending, even when
// the kernel reply is lost or the saved snapshot has not caught up yet.
const previews = new WeakMap<FormulaHost, Map<string, string>>();

export async function createFormula(args: Record<string, unknown>, host: FormulaHost, mode: "typst-first" | "katex-first",
  sending: () => void, syntax: (source: string, engine: "typst" | "katex") => Promise<SyntaxReport>) {
  const documentId = id(args.documentId);
  const { source, engine } = args;
  check(engine === "typst" || engine === "katex");
  check(typeof source === "string" && source.length <= 8192 && source.trim(), "missing-or-oversize");
  const report = await syntax(source, engine);
  const result = { documentId, source, engine, syntax: report };
  const refuse = (error: string) => ({ ...result, ok: false, applied: false, error });
  if (/\x00|\r|\$\$|^[ \t]*\{:|<span\b|&(?:#(?:[0-9]+|[xX][a-fA-F0-9]+)|[a-zA-Z][a-zA-Z0-9]*);/im.test(source)) {
    return refuse("invalid-replacement");
  }
  const tree = await host.tree(documentId);
  const state = parseSnapshot(tree, documentId, mode);
  const binding = (snapshot: unknown) => digest(["formula_create", documentId, mode, engine, source, snapshot]);
  const observed = await binding(tree);
  let pending = previews.get(host);
  if (!pending) {
    pending = new Map<string, string>();
    previews.set(host, pending);
  }
  if (args.apply && (typeof args.revision !== "string" || pending.get(args.revision) !== observed)) return refuse("stale");

  const wrapped = /^\\t(?:raw)?\{/.test(source);
  if ((wrapped ? "typst" : state.documentEngine) !== engine) return refuse("language-mismatch");
  const labels = new Set(state.outline.targets.map(target => target.label));
  for (const { label } of parseEquationRows(equationMarkerSource(source))) {
    if (labels.has(label)) return refuse("duplicate-label");
    labels.add(label);
  }

  const markdown = buildMathBlockMarkdown(source);
  if (!args.apply) {
    const revision = await digest([observed, crypto.randomUUID()]);
    if (pending.size >= 64) pending.delete(pending.keys().next().value!);
    pending.set(revision, observed);
    return { ...result, ok: true, applied: false, markdown, revision };
  }
  if (report.status === "error" || (wrapped && !source.trimEnd().endsWith("}"))) return refuse("syntax-error");
  if ((await host.settings()).globalMode !== mode || await binding(await host.tree(documentId)) !== observed ||
      !pending.delete(args.revision as string)) return refuse("stale");

  const before = ((tree as { Children?: { ID?: string }[] }).Children ?? []).map(item => item.ID);
  sending();
  try {
    const receipt = await host.post("/api/block/appendBlock", { parentID: documentId, dataType: "markdown", data: markdown });
    const ops = Array.isArray(receipt) && receipt.length === 1 && receipt[0]?.doOperations;
    check(Array.isArray(ops) && ops.length > 0);
    const blockId = id(ops[0]?.id);
    const saved = await host.tree(documentId);
    const rows = parseSnapshot(saved, documentId, (await host.settings()).globalMode).rows;
    const after = (saved as { Children: { ID?: string }[] }).Children;
    check(after.length === before.length + 1 && after[before.length].ID === blockId &&
      before.every((item, i) => item === after[i].ID));
    check(rows.length === state.rows.length + 1 && rows.some(row => row.kind === "block" &&
      row.blockId === blockId && row.source === source && row.engine === engine));
    return { ...result, ok: true, applied: true, blockId, slot: 0 };
  } catch {
    return { ...result, ok: false, error: "unconfirmed" };
  }
}
