/** Pure, single-attempt Replace model. Feed each returned state into the next
 * transition; the model cannot coordinate branched reducers or fresh instances.
 * Positive evidence is injected by a test actor. These in-process values do not
 * authenticate a host, allocate fresh IDs, or prove protected storage. */
type Scope = Readonly<{
  sessionIncarnation: string;
  hostIncarnation: string;
  workspaceIncarnation: string;
  principal: string;
  attachmentIncarnation: string;
}>;

type Draft = Readonly<{
  generation: number;
  text: string;
  // An attestation about this generation's exact proposed bytes: valid, different
  // from the base bytes, and any required serialization confirmation obtained.
  candidate: Readonly<{ kind: 'clean' | 'invalid' } | { kind: 'validated-change'; fingerprint: string }>;
}>;

type Metadata = Readonly<{
  scope: Scope;
  kind: 'replace';
  operationId: string;
  generation: number;
  expectedRevision: string;
  payloadFingerprint: string;
}>;

type Phase = Readonly<
  | { kind: 'blocked' | 'ready' | 'cancelled' }
  | { kind: 'awaiting-proof' | 'dispatched'; metadata: Metadata }
  | { kind: 'unresolved'; metadata: Metadata | null }
  | { kind: 'superseded' | 'notApplied'; submittedGeneration: number }
  | { kind: 'committed'; submittedGeneration: number;
      observationBasis: Readonly<{ metadata: Metadata; resultingRevision: string }> | null }
>;

// Internal model state, not a UI projection. Base/scope bind local edits but
// must not be displayed or used to infer current host access or lookup authority.
type State = Readonly<{
  base: Readonly<{ scope: Scope; revision: string }> | null;
  editorBaseText: string;
  draft: Draft;
  phase: Phase;
  readLookupAuthority: 'available' | 'unavailable';
}>;

type Event =
  | { kind: 'edit'; scope: unknown; draft: Draft }
  | { kind: 'save'; scope: unknown; generation: number; operationId: string }
  | { kind: 'admission-confirmed'; evidence: unknown }
  | { kind: 'cancel'; metadata: unknown }
  | { kind: 'restart'; recovered: unknown }
  | { kind: 'ledger-lost' | 'access-lost' }
  | { kind: 'timeout'; metadata: unknown }
  | { kind: 'receipt'; evidence: unknown }
  | { kind: 'observation'; evidence: unknown };

type Result = Readonly<{
  state: State;
  command?: Readonly<{ kind: 'replace-intent'; metadata: Metadata }>;
}>;

const scopeKeys = ['sessionIncarnation', 'hostIncarnation', 'workspaceIncarnation', 'principal', 'attachmentIncarnation'] as const;
const token = (value: unknown): value is string => typeof value === 'string' && value.trim().length > 0;
const generation = (value: number): boolean => Number.isSafeInteger(value) && value >= 0;
function record(value: unknown): Record<string, unknown> | undefined {
  if (value === null || typeof value !== 'object') return undefined;
  const proto = Object.getPrototypeOf(value);
  return proto === null || proto === Object.prototype ? value as Record<string, unknown> : undefined;
}
function validScope(value: unknown): value is Scope {
  const scope = record(value);
  return !!scope && scopeKeys.every(key => Object.prototype.hasOwnProperty.call(scope, key) && token(scope[key]));
}
function snapshotScope(scope: Scope): Scope {
  const { sessionIncarnation, hostIncarnation, workspaceIncarnation, principal, attachmentIncarnation } = scope;
  return Object.freeze({ sessionIncarnation, hostIncarnation, workspaceIncarnation, principal, attachmentIncarnation });
}
function sameScope(expected: Scope, candidate: unknown): boolean {
  return validScope(candidate) && scopeKeys.every(key => expected[key] === candidate[key]);
}
function sameMetadata(expected: Metadata, candidate: unknown): boolean {
  const data = record(candidate);
  return !!data && sameScope(expected.scope, data.scope)
    && data.kind === expected.kind && data.operationId === expected.operationId
    && data.generation === expected.generation && data.expectedRevision === expected.expectedRevision
    && data.payloadFingerprint === expected.payloadFingerprint;
}
function matchesDurablePending(metadata: Metadata, evidence: unknown): boolean {
  const proof = record(evidence);
  return proof?.kind === 'durable-pending' && sameMetadata(metadata, proof.metadata);
}
function snapshotDraft(draft: Draft): Draft {
  return Object.freeze({ generation: draft.generation, text: draft.text, candidate: Object.freeze({ ...draft.candidate }) });
}

export function createAttachmentSaveState(input: {
  selection: unknown; ledger: unknown; editorBaseText: string; draft: Draft;
}): State {
  const selection = record(input.selection);
  // 'verified-writable' is an affirmative scoped result: known policy, access,
  // reviewed base and eligibility. No other discovery result enables this gate.
  const base = selection?.kind === 'verified-host-attachment' && selection.policy === 'verified-writable'
    && validScope(selection.scope) && token(selection.revision)
    ? Object.freeze({ scope: snapshotScope(selection.scope), revision: selection.revision })
    : null;
  const ledger = record(input.ledger);
  const phase: Phase = !base ? { kind: 'blocked' }
    : ledger?.kind === 'complete-clear' && sameScope(base.scope, ledger.scope) ? { kind: 'ready' }
    : { kind: 'unresolved', metadata: null };
  return { base, editorBaseText: input.editorBaseText, draft: snapshotDraft(input.draft), phase,
    readLookupAuthority: phase.kind === 'ready' ? 'available' : 'unavailable' };
}

export function isAttachmentDraftDirty(state: State): boolean {
  const { phase, draft } = state;
  if (phase.kind === 'committed' || phase.kind === 'superseded') {
    // Even a newer edit back to the old base is not the acknowledged submission.
    return draft.generation !== phase.submittedGeneration;
  }
  return draft.text !== state.editorBaseText;
}

export function stepAttachmentSave(state: State, event: Event): Result {
  const { base, phase, draft, readLookupAuthority } = state;
  const withoutCommand = { state };
  const move = (next: Phase): Result => ({ state: { ...state, phase: next } });
  const loseAuthority = (): Result => {
    // Keep verified history for this instance, not the basis for another host
    // observation. Retaining the submitted generation is local draft bookkeeping.
    const next: Phase = phase.kind === 'committed' ? { ...phase, observationBasis: null }
      : phase.kind === 'superseded' || phase.kind === 'notApplied' ? phase
      : { kind: 'unresolved', metadata: null };
    return { state: { ...state, phase: next, readLookupAuthority: 'unavailable' } };
  };
  switch (event.kind) {
    case 'edit':
      if (!base || !sameScope(base.scope, event.scope) || !generation(event.draft.generation)
        || event.draft.generation <= draft.generation) return withoutCommand;
      // Don't let a delayed persist confirmation submit a generation edited
      // before dispatch. The consumed attempt cannot be reopened by replay.
      return { state: { ...state, draft: snapshotDraft(event.draft),
        phase: phase.kind === 'awaiting-proof' ? { kind: 'cancelled' } : phase } };
    case 'save': {
      if (phase.kind !== 'ready' || !base || !sameScope(base.scope, event.scope)
        || !token(event.operationId) || !generation(draft.generation) || event.generation !== draft.generation
        || typeof draft.text !== 'string' || draft.text === state.editorBaseText
        || draft.candidate.kind !== 'validated-change' || !token(draft.candidate.fingerprint)) return withoutCommand;
      const metadata: Metadata = Object.freeze({
        scope: base.scope, kind: 'replace', operationId: event.operationId, generation: draft.generation,
        expectedRevision: base.revision, payloadFingerprint: draft.candidate.fingerprint,
      });
      // State for the mock actor to persist, not permission to dispatch.
      return move({ kind: 'awaiting-proof', metadata });
    }
    case 'admission-confirmed':
      if (phase.kind !== 'awaiting-proof' || !matchesDurablePending(phase.metadata, event.evidence)) return withoutCommand;
      return {
        state: { ...state, phase: { kind: 'dispatched', metadata: phase.metadata } },
        command: { kind: 'replace-intent', metadata: phase.metadata },
      };
    case 'cancel':
    case 'timeout':
      if ((phase.kind !== 'awaiting-proof' && phase.kind !== 'dispatched')
        || !sameMetadata(phase.metadata, event.metadata)) return withoutCommand;
      if (phase.kind === 'awaiting-proof') {
        // A persist timeout is not evidence that the pending record is absent.
        return event.kind === 'cancel' ? move({ kind: 'cancelled' }) : loseAuthority();
      }
      return move({ kind: 'unresolved', metadata: phase.metadata });
    case 'restart':
      // Recovery never re-issues intent. Only an exact recovered durable record
      // may retain reconciliation authority in this original editor context.
      if (readLookupAuthority === 'available' && (phase.kind === 'dispatched' || phase.kind === 'unresolved')
        && phase.metadata && matchesDurablePending(phase.metadata, event.recovered)) {
        return move({ kind: 'unresolved', metadata: phase.metadata });
      }
      return loseAuthority();
    case 'ledger-lost':
    case 'access-lost':
      return loseAuthority();
    case 'receipt': {
      if (readLookupAuthority !== 'available' || (phase.kind !== 'dispatched' && phase.kind !== 'unresolved')
        || !phase.metadata) return withoutCommand;
      const { metadata } = phase;
      const receipt = record(event.evidence);
      if (receipt?.durable === true && sameMetadata(metadata, receipt.metadata)) {
        if (receipt.kind === 'committed' && token(receipt.resultingRevision)
          && receipt.resultingRevision !== metadata.expectedRevision && token(receipt.restoreReference)) {
          return move({ kind: 'committed', submittedGeneration: metadata.generation,
            observationBasis: { metadata, resultingRevision: receipt.resultingRevision } });
        }
        if (receipt.kind === 'notApplied' && receipt.fenced === true
          && !('resultingRevision' in receipt) && !('restoreReference' in receipt)) {
          return move({ kind: 'notApplied', submittedGeneration: metadata.generation });
        }
      }
      return move({ kind: 'unresolved', metadata });
    }
    case 'observation': {
      if (readLookupAuthority !== 'available' || phase.kind !== 'committed' || !phase.observationBasis) return withoutCommand;
      const { metadata, resultingRevision } = phase.observationBasis;
      const observed = record(event.evidence);
      // The actor must attest that the read/binding observation is independently
      // verified and ordered after this exact commit, not a readback guess at ACK.
      if (observed?.kind !== 'verified-post-commit' || !sameMetadata(metadata, observed.metadata)
        || observed.committedRevision !== resultingRevision) return withoutCommand;
      const current = record(observed.current);
      return current?.kind === 'binding-changed' || (current?.kind === 'same-binding'
        && token(current.revision) && current.revision !== resultingRevision)
        ? move({ kind: 'superseded', submittedGeneration: phase.submittedGeneration }) : withoutCommand;
    }
  }
}
