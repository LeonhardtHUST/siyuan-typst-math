// Unwired composition proof for the pure mock Replace model. No host trust,
// authentic capabilities, durable admission, storage, multi-actor safety or undo.
import type { openAttachmentSaveBytes } from './attachment-save-bytes.ts';
import { stepAttachmentSave, type createAttachmentSaveState } from './attachment-save-state.ts';

type State = ReturnType<typeof createAttachmentSaveState>;
type ByteBase = Extract<ReturnType<typeof openAttachmentSaveBytes>, { kind: 'base' }>;
type Plan = ReturnType<ByteBase['plan']>;
type Disclosure = Extract<Plan, { kind: 'needs-acknowledgment' }>;
type Intent = NonNullable<ReturnType<typeof stepAttachmentSave>['command']>;
type Snapshot = Readonly<{ state: State; byteBase: ByteBase }>;
type MockDispatch = Readonly<{ state: State; command: Intent }>;
type Handoff = Readonly<{
  state: State;
  confirmMockAdmission: (evidence: unknown) => MockDispatch | undefined;
  copyPayloadForIntent: (intent: Intent | undefined) => Uint8Array | undefined;
}>;
type FinalPreparation = Exclude<Plan, Disclosure | { kind: 'ready' }>
  | Readonly<{ kind: 'stale' | 'digest-failed' }>
  | Readonly<{ kind: 'prepared'; beginSave: () => Handoff | undefined }>;
type Preparation = FinalPreparation | Readonly<{
  kind: 'needs-acknowledgment'; disclosure: Disclosure['disclosure'];
  acknowledge: () => Promise<FinalPreparation>;
}>;

/** The single mock actor owns the current immutable snapshot and reducer state.
 * Publish a fresh snapshot for every change (including rebinding and authority
 * loss); never republish an old snapshot. Pair the byte planner with the exact
 * reducer base it describes: matching editor text cannot verify byte provenance.
 * Install the exact state returned by beginSave and confirmMockAdmission
 * synchronously before the next transition or readback. The helper only
 * observes current state and never publishes a transition itself. */
export async function prepareAttachmentSavePayload(
  readCurrent: () => Snapshot | undefined, operationId: string,
): Promise<Preparation> {
  const snapshot = readCurrent();
  if (!snapshot) return { kind: 'stale' };
  const { state, byteBase } = snapshot;
  const { base, draft } = state;
  if (!base || state.phase.kind !== 'ready' || state.readLookupAuthority !== 'available'
      || state.editorBaseText !== byteBase.editorBaseline
      || !Number.isSafeInteger(draft.generation) || draft.generation < 0
      || typeof draft.text !== 'string' || !operationId.trim()) return { kind: 'stale' };
  const { scope } = base;

  async function finish(plan: Exclude<Plan, Disclosure>): Promise<FinalPreparation> {
    if (plan.kind !== 'ready') return plan;
    // Treat these bytes as immutable: neither the planner's buffer, the digest
    // input, nor any returned copy aliases the private payload.
    const payload = new Uint8Array(plan.bytes);
    let hash: ArrayBuffer;
    try {
      hash = await globalThis.crypto.subtle.digest('SHA-256', payload.slice());
    } catch {
      return { kind: readCurrent() === snapshot ? 'digest-failed' : 'stale' };
    }
    if (readCurrent() !== snapshot) return { kind: 'stale' };
    const fingerprint = Array.from(new Uint8Array(hash), byte => byte.toString(16).padStart(2, '0')).join('');
    let begun = false;
    return {
      kind: 'prepared',
      beginSave() {
        if (begun || readCurrent() !== snapshot) return undefined;
        // Same generation, not an edit or a new model instance: feed only the
        // missing byte attestation into the existing reducer's save gate.
        const attestedDraft = Object.freeze({
          ...draft, candidate: Object.freeze({ kind: 'validated-change' as const, fingerprint }),
        });
        const { state: awaiting } = stepAttachmentSave({ ...state, draft: attestedDraft }, {
          kind: 'save', scope, generation: draft.generation, operationId,
        });
        if (awaiting.phase.kind !== 'awaiting-proof') return undefined;
        begun = true;
        const { metadata } = awaiting.phase;
        let issued: MockDispatch | undefined;
        return {
          state: awaiting,
          confirmMockAdmission(evidence) {
            const current = readCurrent();
            if (issued || current?.byteBase !== byteBase || current.state !== awaiting
                || awaiting.readLookupAuthority !== 'available') return undefined;
            // Only this reducer call can bind its exact emitted intent. Metadata
            // is also visible before dispatch, so its identity alone is insufficient.
            const result = stepAttachmentSave(awaiting, { kind: 'admission-confirmed', evidence });
            if (!result.command || readCurrent() !== current) return undefined;
            issued = Object.freeze({ state: result.state, command: result.command });
            return issued;
          },
          copyPayloadForIntent(intent) {
            const current = readCurrent();
            if (!issued || intent !== issued.command || intent.kind !== 'replace-intent' || intent.metadata !== metadata
                || current?.byteBase !== byteBase || current.state !== issued.state || current.state.base !== base
                || current.state.draft !== attestedDraft || current.state.readLookupAuthority !== 'available'
                || current.state.phase.kind !== 'dispatched' || current.state.phase.metadata !== metadata) return undefined;
            return payload.slice();
          },
        };
      },
    };
  }

  const plan = byteBase.plan(draft.text);
  if (plan.kind !== 'needs-acknowledgment') return finish(plan);
  return {
    kind: 'needs-acknowledgment', disclosure: plan.disclosure,
    async acknowledge() {
      // Closure binds the underlying text/base request to this active snapshot
      // (hence to the exact draft generation, even across A -> B -> A).
      if (readCurrent() !== snapshot) return { kind: 'stale' };
      const confirmed = byteBase.plan(draft.text, { accepted: true, request: plan.request });
      return confirmed.kind === 'needs-acknowledgment' ? { kind: 'stale' } : finish(confirmed);
    },
  };
}
