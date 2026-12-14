import { beautifyMath } from "../../editor/correction.ts";
import { previewFormulaConversion } from "../conversion/preview.ts";
import { rewrite, type Choices } from "../usage/aliases.ts";
import type { parseSnapshot, SnapshotRow } from "./snapshot.ts";

type Snapshot = ReturnType<typeof parseSnapshot>;

export function conversionPreview(row: SnapshotRow, preferences: Choices) {
  const direction = row.engine === "katex" ? "latex-to-typst" : "typst-to-latex";
  const item = previewFormulaConversion(row.blockId, row.source, direction);
  const target = direction === "latex-to-typst" && item.status === "converted"
    ? rewrite(item.target, true, preferences, {}) ?? item.target
    : item.target;
  const notes = [...new Set(item.notes.map(note => note.message))];
  return { direction, status: item.status, target, reason: item.reason, notes: notes.slice(0, 10),
    moreNotes: notes.length > 10, semanticEquivalence: "unverified" };
}

export function formatPreview(row: SnapshotRow, spaces: boolean, lines: boolean) {
  if (row.engine !== "typst" || row.source.startsWith("\\traw{")) {
    return { status: "refused", target: row.source, reason: "typst-math-only" };
  }
  const target = beautifyMath(row.source, { spaces, lines });
  return { status: target === row.source ? "unchanged" : "formatted", target, spaces, lines };
}

export function referenceLocations(snapshot: Snapshot, blockId: string) {
  const labels = (snapshot.outline.backlinks.get(blockId) ?? []).map(link =>
    ({ kind: "label", blockId: link.blockId }));
  const native = snapshot.nativeReferences.filter(ref => ref.targetBlockId === blockId).map(ref =>
    ({ kind: "native", blockId: ref.blockId, slot: ref.slot }));
  return [...labels, ...native];
}

export function numberingIssues(snapshot: Snapshot) {
  const { outline } = snapshot;
  const issues: { kind: string; blockId: string; label?: string; targetBlockId?: string; slot?: number }[] = [];
  for (const { kind, blockId, label } of outline.invalid) {
    issues.push({ kind: kind === "equation" ? "invalid-label" : "invalid-reference", blockId, label });
  }
  for (const { state, blockId, label } of outline.targets) {
    if (state === "conflict") issues.push({ kind: "duplicate-label", blockId, label });
  }
  for (const { resolution, blockId, label } of outline.references) {
    if (resolution === "missing" || resolution === "conflict") {
      issues.push({ kind: resolution === "missing" ? "missing-reference" : "ambiguous-reference", blockId, label });
    }
  }
  // A native block ID absent here could belong to a different document.
  const unnumbered = new Set(snapshot.rows.filter(row => row.kind === "block" && row.label === null).map(row => row.blockId));
  for (const ref of snapshot.nativeReferences) {
    if (unnumbered.has(ref.targetBlockId)) issues.push({ ...ref, kind: "unnumbered-target" });
  }
  return issues;
}
