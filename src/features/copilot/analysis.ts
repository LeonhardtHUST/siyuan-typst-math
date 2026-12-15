import { analyzeDocumentSymbols, keywords, type Occurrence } from "../../editor/keyword-analysis.ts";
import { operators } from "../../editor/typst-terms.ts";
import { checkMath, isMathText, protectedSpan, type MathIssue } from "../../editor/correction.ts";
import { classifyTypstIdentifier, getMathCompletions, mathScanBudget } from "../../editor/math-language.ts";
import { resolveEditorTypstDraft } from "../formula-editor/preview-source.ts";
import { preferred, rewrite, type Choices, type Counts } from "../usage/aliases.ts";
import type { SnapshotRow } from "./snapshot.ts";

// In math mode a bare letter can take an adjacent argument into its script.
// Numbers and grouped scripts behave differently. Leave named calls alone.
export function scriptWarnings(source: string): MathIssue[] {
  const draft = resolveEditorTypstDraft(source, "typst");
  if (!draft || draft.raw) return [];
  const { content, offset } = draft;
  const issues: MathIssue[] = [];
  const name = /[\p{L}]+/uy;
  for (let i = 0; i < content.length && issues.length < 20;) {
    const span = protectedSpan(content, i);
    if (span) { i = span.end; continue; }
    const op = content[i++];
    if (op !== "^" && op !== "_") continue;
    let end: number;
    if (content[i] === '"') {
      const quoted = protectedSpan(content, i);
      if (!quoted || quoted.open) continue;
      end = quoted.end;
    } else {
      name.lastIndex = i;
      const token = name.exec(content)?.[0];
      if (!token) continue;
      const namedSymbol = classifyTypstIdentifier(token) === "symbol" &&
        !Object.prototype.hasOwnProperty.call(operators, token);
      if (!namedSymbol && Array.from(token).length !== 1) continue;
      end = name.lastIndex;
    }
    if (!"([{".includes(content[end])) continue;
    const start = end + offset;
    const script = op === "_" ? "下标" : "上标";
    issues.push({ start, end: start, severity: "warning", fix: " ",
      message: `括号可能被排进${script}。若括号属于主式，在它前面插入空格。若整个调用属于${script}，保留原样。` });
  }
  return issues;
}

export function inspectSource(tool: "formula_complete" | "formula_check", source: string, engine: "typst" | "katex",
  position: number | undefined, lang: string, limit: number, choices: Choices) {
  const draft = resolveEditorTypstDraft(source, engine);
  if (tool === "formula_check") {
    if (engine !== "typst" || !draft || draft.raw) return { ok: false, error: "unsupported-engine" };
    const issues = checkMath(draft.content).map(({ start, end, ...issue }) =>
      ({ ...issue, start: start + draft.offset, end: end + draft.offset }));
    const warnings = scriptWarnings(source);
    issues.push(...warnings);
    issues.sort((a, b) => a.start - b.start);
    return { ok: true, engine, issues: issues.slice(0, 100), capped: issues.length >= 100 || warnings.length === 20 };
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
