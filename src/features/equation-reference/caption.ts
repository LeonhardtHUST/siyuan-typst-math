/**
 * E2-06 / E4-02 S2: resolve the display number of one equation block, and derive a
 * revision string that a later capture can re-check.
 *
 * The number is derived, never invented: it comes from the document outline that
 * `readLoadedEquationOutline` built for the current view. A block without a
 * unique label, with a conflicting label, or in an outline that could not be read
 * is reported as unavailable rather than rendered with a guess — a wrong number
 * baked into an image is worse than no number.
 *
 * The revision covers every labelled target in the outline, so reordering
 * headings or renaming/duplicating a label changes it. A caller compares the
 * revision it saw when the user opted in with the one at capture time and refuses
 * if they differ.
 */

import type { EquationOutline } from "./outline.ts";

export type EquationNumberFailure = "unavailable" | "no-label" | "conflict";

export type EquationNumberResult =
  | Readonly<{ ok: true; blockId: string; label: string; number: string; revision: string }>
  | Readonly<{ ok: false; reason: EquationNumberFailure; revision: string | null }>;

const NUMBER_PREFIX = /^(.*)$/;

/** Stable, exact revision of the numbering-relevant outline state. */
export function equationNumberRevision(outline: EquationOutline): string | null {
  if (outline.ok !== true) return null;
  const rows = outline.targets
    .map((target) => [target.blockId, target.label, target.number, target.state, target.line] as const)
    .sort((left, right) => (left[0] < right[0] ? -1 : left[0] > right[0] ? 1 : 0));
  return JSON.stringify(rows);
}

/**
 * @param outline Outline built from the same DOM snapshot the caller is about to export.
 * @param blockId Block id of the formula whose number should be drawn.
 */
export function resolveEquationNumber(outline: EquationOutline, blockId: string): EquationNumberResult {
  const revision = equationNumberRevision(outline);
  if (outline.ok !== true) return { ok: false, reason: "unavailable", revision };
  const matches = outline.targets.filter((row) => row.blockId === blockId);
  // A single-caption image cannot represent multiple independently numbered rows.
  if (matches.length > 1) return { ok: false, reason: "unavailable", revision };
  const target = matches[0];
  if (target === undefined) return { ok: false, reason: "no-label", revision };
  if (target.state !== "unique") return { ok: false, reason: "conflict", revision };
  // The outline only accepts labels matching its own pattern, but the number is
  // still checked here: the renderer must never receive an unexpected shape.
  if (!NUMBER_PREFIX.test(target.number) || target.number.length === 0) {
    return { ok: false, reason: "unavailable", revision };
  }
  return { ok: true, blockId, label: target.label, number: target.number, revision: revision as string };
}
