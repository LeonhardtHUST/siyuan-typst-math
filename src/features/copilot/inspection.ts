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

export function referenceLocations(snapshot: Snapshot, blockId: string, label: string) {
  const single = snapshot.outline.targets.filter(target => target.blockId === blockId).length === 1;
  const labels = (snapshot.outline.backlinks.get(blockId) ?? []).filter(link => link.label === label).map(link =>
    ({ kind: "label", blockId: link.blockId }));
  const native = snapshot.nativeReferences.filter(ref => ref.targetBlockId === blockId &&
    (ref.label ? ref.label === label : single)).map(ref =>
    ({ kind: "native", blockId: ref.blockId, slot: ref.slot }));
  return [...labels, ...native];
}

export function numberingIssues(snapshot: Snapshot) {
  const { outline } = snapshot;
  const issues: { kind: string; blockId: string; label?: string; line?: number; targetBlockId?: string; slot?: number }[] = [];
  for (const { kind, blockId, label } of outline.invalid) {
    issues.push({ kind: kind === "equation" ? "invalid-label" : "invalid-reference", blockId, label });
  }
  const targets = new Map<string, boolean>();
  for (const { state, blockId, label, line } of outline.targets) {
    targets.set(blockId, !targets.has(blockId) && state === "unique");
    targets.set(blockId + "#" + label, state === "unique");
    if (state === "conflict") issues.push({ kind: "duplicate-label", blockId, label, ...(line === undefined ? {} : { line }) });
  }
  for (const { resolution, blockId, label } of outline.references) {
    if (resolution === "missing" || resolution === "conflict") {
      issues.push({ kind: resolution === "missing" ? "missing-reference" : "ambiguous-reference", blockId, label });
    }
  }
  // A native block ID absent here could belong to a different document.
  const local = new Set(snapshot.rows.filter(row => row.kind === "block").map(row => row.blockId));
  for (const ref of snapshot.nativeReferences) {
    if (!local.has(ref.targetBlockId)) continue;
    const key = ref.label ? ref.targetBlockId + "#" + ref.label : ref.targetBlockId;
    if (!targets.has(key)) issues.push({ ...ref, kind: ref.label ? "missing-reference" : "unnumbered-target" });
    else if (!targets.get(key)) issues.push({ ...ref, kind: "ambiguous-reference" });
  }
  return issues;
}
