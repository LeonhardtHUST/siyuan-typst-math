import { analyzeDocumentSymbols, keywords, type Occurrence } from "../../editor/keyword-analysis.ts";
import { checkMath, isMathText } from "../../editor/correction.ts";
import { getMathCompletions, mathScanBudget } from "../../editor/math-language.ts";
import { resolveEditorTypstDraft } from "../formula-editor/preview-source.ts";
import { preferred, rewrite, type Choices, type Counts } from "../usage/aliases.ts";
import type { SnapshotRow } from "./snapshot.ts";

export function inspectSource(tool: "formula_complete" | "formula_check", source: string, engine: "typst" | "katex",
  position: number | undefined, lang: string, limit: number, choices: Choices) {
  const draft = resolveEditorTypstDraft(source, engine);
  if (tool === "formula_check") {
    if (engine !== "typst" || !draft || draft.raw) return { ok: false, error: "unsupported-engine" };
    const issues = checkMath(draft.content).map(({ start, end, ...issue }) =>
      ({ ...issue, start: start + draft.offset, end: end + draft.offset }));
    return { ok: true, engine, issues, capped: issues.length >= 100 };
  }
  const cursor = position ?? (draft ? draft.offset + draft.content.length : source.length);
  const muted = engine === "typst" && (source.startsWith("\\traw{") || isMathText(source, cursor));
  const matches = muted ? [] : getMathCompletions({ source, position: cursor, dialect: engine, explicit: true,
    lang, maxResults: limit, preferred: word => preferred(word, choices) });
  return { ok: true, engine, position: cursor, matches };
}

export function symbolOutline(rows: SnapshotRow[], query: string, kind?: string) {
  const analysis = analyzeDocumentSymbols(rows);
  let truncated = analysis.truncated;
  const groups = new Map<string, {
    name: string; kind: string; definitions: number; calls: number; references: number;
    firstDefinition?: Occurrence["definition"];
  }>();
  for (const hit of analysis.occurrences) {
    if ((kind && kind !== hit.kind) || !hit.name.includes(query)) continue;
    if (hit.name.length > 128) { truncated = true; continue; }
    const key = hit.kind + ":" + hit.name;
    let group = groups.get(key);
    if (!group) {
      group = { name: hit.name, kind: hit.kind, definitions: 0, calls: 0, references: 0 };
      groups.set(key, group);
    }
    if (hit.role === "definition") {
      group.definitions++;
      group.firstDefinition ??= hit.definition;
    } else if (hit.role === "call") group.calls++;
    else group.references++;
  }
  return { symbols: Array.from(groups.values()), truncated };
}

export function symbolTrace(rows: SnapshotRow[], name: string | undefined, row: SnapshotRow | undefined,
  position: number | undefined, role: string | undefined) {
  // Resolve the name first so unrelated symbols do not consume the occurrence budget.
  if (row && position !== undefined) {
    if (row.source.length > mathScanBudget) throw new Error("over-budget");
    const word = keywords(row.source).find(o => o.from <= position && position < o.to);
    if (!word || (name && name !== word.name)) return;
    if (word.name.length > 128) throw new Error("over-budget");
    name = word.name;
  }
  const { occurrences, truncated } = analyzeDocumentSymbols(rows, name);
  const focus = !row || position === undefined ? undefined : occurrences.find(o =>
    o.blockId === row.blockId && o.slot === row.slot && o.from <= position && position < o.to);
  if (row && !focus) {
    if (truncated) throw new Error("over-budget");
    return;
  }
  // Definitions share the same position object only within a single analysis.
  const hits = occurrences.filter(o => (!role || o.role === role) && (!focus ||
    (o.name === focus.name && o.definition === focus.definition)));
  return { name: focus?.name ?? name, definition: focus?.definition, hits, truncated };
}

export function previewUsage(rows: SnapshotRow[], choices: Choices, offset: number, limit: number) {
  const counts: Counts = {};
  const changed = [];
  let skipped = 0;
  for (const { blockId, slot, source, engine } of rows) {
    const target = engine === "typst" ? rewrite(source, true, choices, counts) : null;
    if (target === null) { skipped++; continue; }
    if (target !== source) changed.push({ blockId, slot, source, target });
  }
  const changes = [];
  let remaining = 16384;
  for (const item of changed.slice(offset, offset + limit)) {
    const { blockId, slot, source, target } = item;
    if (source.length > 8192 || target.length > 8192) {
      changes.push({ blockId, slot, truncated: true });
      continue;
    }
    if (source.length + target.length > remaining) break;
    changes.push(item);
    remaining -= source.length + target.length;
  }
  return { counts, choices, skipped, total: changed.length, changes };
}
