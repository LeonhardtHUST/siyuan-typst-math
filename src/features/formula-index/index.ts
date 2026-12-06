export const formulaIndexSelector = 'div.render-node[data-type="NodeMathBlock"], span[data-type~="inline-math"]';
const idPattern = /^\d{14}-[a-z0-9]{7}$/;
const maxEntries = 2048;
const maxSourceUnits = 512 * 1024;

export type FormulaCandidate<T> = Readonly<{
  node: T;
  blockId: string;
  kind: "block" | "inline";
  source: string;
  owner?: unknown;
}>;
export type FormulaLocator = Readonly<{
  documentId: string;
  blockId: string;
  kind: FormulaCandidate<unknown>["kind"];
  /** Slot is relative to the complete observed inline sequence in the owning block. It is not an ID. */
  slot: number;
  source: string;
  revision: string;
}>;
export type FormulaIndexRow<T> = Readonly<{
  node: T;
  locator: FormulaLocator;
  ambiguous: boolean;
}>;
export type FormulaIndex<T> =
  | Readonly<{ ok: false; reason: "unknown-document" | "over-budget" | "unlocatable" }>
  | Readonly<{ ok: true; documentId: string; rows: readonly FormulaIndexRow<T>[];
      byOwner: ReadonlyMap<string, readonly FormulaIndexRow<T>[]> }>;

/** Derive locators from the exact snapshot, without generating IDs or persisting user source. */
export function indexFormulaSnapshot<T>(documentId: string, candidates: readonly FormulaCandidate<T>[]): FormulaIndex<T> {
  if (!idPattern.test(documentId)) return { ok: false, reason: "unknown-document" };
  if (candidates.length > maxEntries) return { ok: false, reason: "over-budget" };
  const grouped = new Map<string, FormulaCandidate<T>[]>();
  let total = 0;
  for (const candidate of candidates) {
    if (!idPattern.test(candidate.blockId)) return { ok: false, reason: "unlocatable" };
    total += candidate.source.length;
    if (total > maxSourceUnits) return { ok: false, reason: "over-budget" };
    const group = grouped.get(candidate.blockId);
    if (group) group.push(candidate);
    else grouped.set(candidate.blockId, [candidate]);
  }
  const byOwner = new Map<string, readonly FormulaIndexRow<T>[]>();
  const byCandidate = new Map<FormulaCandidate<T>, FormulaIndexRow<T>>();
  for (const [blockId, group] of grouped) {
    // Serializing the exact observed source sequence avoids hash collisions. The
    // shared string is a local precondition, not a persistent ID or an API token.
    const revision = JSON.stringify(group.map(c => [c.kind, c.source]));
    const counts = new Map<string, number>();
    for (const c of group) counts.set(c.source, (counts.get(c.source) ?? 0) + 1);
    const incompatible = group.length > 1 && (group.some(c => c.kind === "block") || new Set(group.map(c => c.owner)).size > 1);
    const rows = group.map((c, slot) => {
      const row: FormulaIndexRow<T> = { node: c.node, ambiguous: incompatible || (counts.get(c.source) ?? 0) !== 1,
        locator: { documentId, blockId, kind: c.kind, slot, source: c.source, revision } };
      byCandidate.set(c, row);
      return row;
    });
    byOwner.set(blockId, rows);
  }
  return { ok: true, documentId, rows: candidates.map(c => byCandidate.get(c)!), byOwner };
}

export function locateIndexedFormula<T>(index: FormulaIndex<T>, locator: FormulaLocator):
  { ok: true; node: T } | { ok: false; reason: "stale" | "ambiguous" } {
  if (!index.ok || index.documentId !== locator.documentId) return { ok: false, reason: "stale" };
  const row = index.byOwner.get(locator.blockId)?.[locator.slot];
  if (row?.ambiguous) return { ok: false, reason: "ambiguous" };
  if (!row || row.locator.revision !== locator.revision || row.locator.source !== locator.source || row.locator.kind !== locator.kind) {
    return { ok: false, reason: "stale" };
  }
  return { ok: true, node: row.node };
}

export function collectFormulaCandidates(root: HTMLElement, admit: (node: HTMLElement) => boolean): readonly FormulaCandidate<HTMLElement>[] {
  const result: FormulaCandidate<HTMLElement>[] = [];
  for (const node of root.querySelectorAll<HTMLElement>(formulaIndexSelector)) {
    if (node.closest('.protyle-wysiwyg') !== root || !admit(node)) continue;
    const kind = node.getAttribute('data-type') === 'NodeMathBlock' ? 'block' : 'inline';
    // A math block owns itself. The nearest real block owns an inline formula;
    // never use a DOM ordinal across a whole document as its identity.
    const owner = kind === 'block' ? node : node.parentElement?.closest('[data-node-id][data-type]');
    const source = node.getAttribute('data-content');
    result.push({ node, owner, kind, source: source ?? '', blockId: source === null ? '' : owner?.getAttribute('data-node-id') ?? '' });
    if (result.length > maxEntries) break;
  }
  return result;
}
