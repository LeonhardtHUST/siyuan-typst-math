import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createAttachmentSaveState, isAttachmentDraftDirty, stepAttachmentSave,
} from '../../src/features/typst-document/attachment-save-state.ts';

const scope = Object.freeze({
  sessionIncarnation: 'session-1', hostIncarnation: 'host-1', workspaceIncarnation: 'workspace-1',
  principal: 'principal-1', attachmentIncarnation: 'attachment-1',
});
const baseText = 'synthetic base\n';
const draft = (generation = 1, text = 'synthetic proposal\n', candidate = {
  kind: 'validated-change', fingerprint: 'mock-fingerprint-1',
}) => ({ generation, text, candidate });
const selection = { kind: 'verified-host-attachment', policy: 'verified-writable', scope, revision: 'revision-1' };
const clear = { kind: 'complete-clear', scope };
const open = (overrides = {}) => createAttachmentSaveState({ selection, ledger: clear, editorBaseText: baseText, draft: draft(), ...overrides });
const save = (overrides = {}) => ({ kind: 'save', scope, generation: 1, operationId: 'operation-1', ...overrides });
const pending = metadata => ({ kind: 'durable-pending', metadata });
const proof = evidence => ({ kind: 'admission-confirmed', evidence });
const receipt = evidence => ({ kind: 'receipt', evidence });
const commit = metadata => ({
  kind: 'committed', durable: true, metadata, resultingRevision: 'revision-2', restoreReference: 'mock-restore-1',
});
const fence = metadata => ({ kind: 'notApplied', durable: true, fenced: true, metadata });

function noCommand(state, event) {
  const result = stepAttachmentSave(state, event);
  assert.equal(Object.hasOwn(result, 'command'), false, event.kind);
  return result.state;
}
function begin() {
  const state = noCommand(open(), save());
  assert.equal(state.phase.kind, 'awaiting-proof');
  return state;
}
function dispatch(state = begin()) {
  const { metadata } = state.phase;
  const result = stepAttachmentSave(state, proof(pending(structuredClone(metadata))));
  assert.equal(result.state.phase.kind, 'dispatched');
  assert.deepEqual(result.command, { kind: 'replace-intent', metadata });
  return result.state;
}
function mismatches(metadata) {
  return [
    ...Object.keys(scope).map(key => ({ ...metadata, scope: { ...scope, [key]: 'different' } })),
    ...['operationId', 'kind', 'expectedRevision', 'payloadFingerprint'].map(key => ({ ...metadata, [key]: 'different' })),
    { ...metadata, generation: metadata.generation + 1 },
    { ...metadata, generation: String(metadata.generation) },
  ];
}

test('unknown, unsupported, denied and malformed policy and picker selection cannot enter admission', () => {
  for (const policy of [undefined, null, {}, 'unknown', 'unsupported', 'denied', 'writable', true]) {
    assert.equal(noCommand(open({ selection: { ...selection, policy } }), save()).phase.kind, 'blocked');
  }
  for (const unverified of [null, {}, { ...selection, kind: 'browser-picker', name: 'same.typ', size: 42 },
    { ...selection, revision: '' }, { ...selection, scope: { ...scope, hostIncarnation: undefined } }]) {
    assert.equal(noCommand(open({ selection: unverified }), save()).phase.kind, 'blocked');
  }
});

test('startup blocks pending, missing, corrupt or unscoped ledger evidence', () => {
  for (const ledger of [undefined, [], {}, { kind: 'missing' }, { kind: 'corrupt' }, { kind: 'durable-pending' },
    { kind: 'complete-clear' }, { ...clear, scope: { ...scope, attachmentIncarnation: 'reused' } }]) {
    const state = noCommand(open({ ledger }), save());
    assert.deepEqual(state.phase, { kind: 'unresolved', metadata: null });
    assert.equal(noCommand(state, proof(ledger)), state);
    assert.equal(isAttachmentDraftDirty(state), true);
  }
});

test('unchanged, reverted, byte-identical or invalid drafts never request admission', () => {
  const unchanged = open({ draft: draft(1, baseText) }); // even a mistaken positive validation cannot override text equality
  assert.equal(isAttachmentDraftDirty(unchanged), false);
  const reverted = noCommand(open(), { kind: 'edit', scope, draft: draft(2, baseText) });
  assert.equal(isAttachmentDraftDirty(reverted), false);
  assert.equal(noCommand(reverted, save({ generation: 2 })), reverted);
  for (const value of [draft(1, 'byte-identical', { kind: 'clean' }), draft(1, 'invalid', { kind: 'invalid' }),
    draft(1, 'missing fingerprint', { kind: 'validated-change' }), draft(-1), draft(1.5)]) {
    const state = open({ draft: value });
    assert.equal(noCommand(state, save({ generation: value.generation })), state);
  }
  assert.equal(noCommand(unchanged, save()), unchanged);
});

test('save requests themselves bind scope, current generation and a nonblank operation ID', () => {
  const state = open();
  for (const change of [{ scope: { ...scope, sessionIncarnation: 'other' } }, { generation: 0 }, { operationId: ' ' }]) {
    assert.equal(noCommand(state, save(change)), state);
  }
});

test('only a matching durable persist confirmation emits the one inert intent', () => {
  const state = begin();
  const { metadata } = state.phase;
  assert.deepEqual(metadata, { scope, kind: 'replace', operationId: 'operation-1', generation: 1,
    expectedRevision: 'revision-1', payloadFingerprint: 'mock-fingerprint-1' });
  assert.equal(Object.isFrozen(metadata), true);
  assert.equal(Object.isFrozen(metadata.scope), true);
  assert.notEqual(metadata.scope, scope);
  assert.equal(noCommand(state, save()), state);
  assert.equal(noCommand(state, receipt(commit(metadata))), state, 'receipt is not a persist proof');
  for (const evidence of [undefined, true, {}, metadata, { kind: 'not-durable', metadata },
    ...mismatches(metadata).map(pending)]) {
    assert.equal(noCommand(state, proof(evidence)), state);
  }
  const issued = dispatch(state);
  for (const event of [save(), proof(pending(metadata)), save({ operationId: 'operation-2' })]) {
    assert.equal(noCommand(issued, event), issued);
  }
});

test('matching pre-dispatch cancel or a newer pre-dispatch edit consumes the attempt without dispatch', () => {
  const state = begin();
  const { metadata } = state.phase;
  assert.equal(noCommand(state, { kind: 'cancel', metadata: { ...metadata, operationId: 'old' } }), state);
  const cancelled = noCommand(state, { kind: 'cancel', metadata });
  const newer = draft(2, 'newer before dispatch');
  const edited = noCommand(state, { kind: 'edit', scope, draft: newer });
  assert.deepEqual(edited.draft, newer);
  for (const stopped of [cancelled, edited]) {
    assert.equal(stopped.phase.kind, 'cancelled');
    assert.equal(noCommand(stopped, proof(pending(metadata))), stopped);
    assert.equal(noCommand(stopped, receipt(commit(metadata))), stopped);
    assert.equal(noCommand(stopped, save({ generation: stopped.draft.generation })), stopped);
  }
});

test('receipt mismatches in any identity or generation cannot ACK or make a retry available', () => {
  const issued = dispatch();
  const { metadata } = issued.phase;
  for (const wrong of mismatches(metadata)) {
    for (const evidence of [commit(wrong), fence(wrong)]) {
      const unresolved = noCommand(issued, receipt(evidence));
      assert.deepEqual(unresolved.phase, { kind: 'unresolved', metadata });
      assert.equal(isAttachmentDraftDirty(unresolved), true);
      assert.equal(noCommand(unresolved, save()), unresolved);
      assert.equal(noCommand(unresolved, proof(pending(metadata))), unresolved);
    }
  }
});

test('unknown, malformed, non-durable and unfenced receipts remain unresolved', () => {
  const issued = dispatch();
  const { metadata } = issued.phase;
  for (const evidence of [null, undefined, {}, [], Object.create(commit(metadata)),
    { kind: 'unknown', metadata }, { kind: 'denied', metadata }, { kind: 'expired', metadata },
    { kind: 'notApplied', durable: true, metadata }, { ...fence(metadata), durable: 'true' },
    { ...fence(metadata), resultingRevision: 'revision-2' }, { ...commit(metadata), durable: false },
    { ...commit(metadata), restoreReference: '' }, { ...commit(metadata), resultingRevision: metadata.expectedRevision }]) {
    assert.deepEqual(noCommand(issued, receipt(evidence)).phase, { kind: 'unresolved', metadata });
  }
});

test('matching commit acknowledges only its submitted generation; old/base-reverted newer edits survive', () => {
  const issued = dispatch();
  const { metadata } = issued.phase;
  const settled = noCommand(issued, receipt(commit(metadata)));
  assert.deepEqual(settled.phase, { kind: 'committed', submittedGeneration: 1,
    observationBasis: { metadata, resultingRevision: 'revision-2' } });
  assert.equal(isAttachmentDraftDirty(settled), false);
  for (const text of ['newer edit', baseText]) {
    const newer = draft(2, text);
    const edited = noCommand(issued, { kind: 'edit', scope, draft: newer });
    const current = noCommand(edited, receipt(commit(metadata)));
    assert.deepEqual(current.draft, newer);
    assert.equal(isAttachmentDraftDirty(current), true);
    assert.equal(noCommand(current, receipt(commit(metadata))), current);
    assert.equal(noCommand(current, receipt(fence(metadata))), current, 'terminal commit is not replaced by a later receipt');
    assert.equal(noCommand(current, { kind: 'edit', scope, draft: draft() }), current, 'stale edit cannot replace current draft');
    assert.equal(noCommand(current, save({ generation: 2, operationId: 'operation-2' })), current);
  }
});

test('only exact durable fenced notApplied leaves reconciliation without acknowledging draft', () => {
  const issued = dispatch();
  const { metadata } = issued.phase;
  const newer = draft(2, 'newer pending draft');
  const edited = noCommand(issued, { kind: 'edit', scope, draft: newer });
  const settled = noCommand(edited, receipt(fence(metadata)));
  assert.deepEqual(settled.phase, { kind: 'notApplied', submittedGeneration: 1 });
  assert.deepEqual(settled.draft, newer);
  assert.equal(isAttachmentDraftDirty(settled), true);
  assert.equal(noCommand(settled, receipt(commit(metadata))), settled);
  assert.equal(noCommand(settled, save({ generation: 2, operationId: 'operation-2' })), settled);
});

test('a separate scoped observation after commit can supersede it without replacing the draft', () => {
  const issued = dispatch();
  const { metadata } = issued.phase;
  const evidence = { kind: 'verified-post-commit', metadata, committedRevision: 'revision-2',
    current: { kind: 'same-binding', revision: 'revision-3' } };
  const observe = value => ({ kind: 'observation', evidence: value });
  assert.equal(noCommand(issued, observe(evidence)), issued, 'readback cannot imply ACK');
  const edited = noCommand(issued, { kind: 'edit', scope, draft: draft(2, 'retained') });
  const committed = noCommand(edited, receipt(commit(metadata)));
  for (const wrong of [{ ...evidence, metadata: mismatches(metadata)[0] }, { ...evidence, committedRevision: 'other' },
    { ...evidence, current: { kind: 'same-binding', revision: 'revision-2' } }, { ...evidence, kind: 'readback' }]) {
    assert.equal(noCommand(committed, observe(wrong)), committed);
  }
  for (const observed of [evidence, { ...evidence, current: { kind: 'binding-changed' } }]) {
    const superseded = noCommand(committed, observe(observed));
    assert.deepEqual(superseded.phase, { kind: 'superseded', submittedGeneration: 1 });
    assert.equal(isAttachmentDraftDirty(superseded), true);
    assert.equal(superseded.draft, committed.draft);
    assert.equal(noCommand(superseded, save({ operationId: 'operation-2', generation: 2 })), superseded);
    assert.equal(noCommand(superseded, receipt(commit(metadata))), superseded);
  }
});

test('post-dispatch cancel, timeout or exact restart recovery stays unresolved until an authoritative receipt', () => {
  const issued = dispatch();
  const { metadata } = issued.phase;
  for (const event of [{ kind: 'cancel', metadata }, { kind: 'timeout', metadata },
    { kind: 'restart', recovered: pending(structuredClone(metadata)) }]) {
    const unresolved = noCommand(issued, event);
    assert.deepEqual(unresolved.phase, { kind: 'unresolved', metadata });
    assert.equal(unresolved.draft, issued.draft);
    assert.equal(noCommand(unresolved, proof(pending(metadata))), unresolved);
    assert.equal(noCommand(unresolved, save({ operationId: 'operation-2' })), unresolved);
    assert.equal(noCommand(unresolved, receipt(commit(metadata))).phase.kind, 'committed');
  }
});

test('missing or wrong restart evidence, ledger loss, and access loss block reconciliation and dispatch', () => {
  const awaiting = begin();
  const issued = dispatch(awaiting);
  const { metadata } = issued.phase;
  for (const state of [awaiting, issued]) {
    for (const event of [{ kind: 'restart' }, { kind: 'restart', recovered: clear },
      { kind: 'restart', recovered: pending(mismatches(metadata)[0]) }, { kind: 'ledger-lost' }, { kind: 'access-lost' }]) {
      const blocked = noCommand(state, event);
      assert.deepEqual(blocked.phase, { kind: 'unresolved', metadata: null });
      assert.equal(blocked.draft, state.draft);
      assert.equal(noCommand(blocked, proof(pending(metadata))), blocked);
      assert.equal(noCommand(blocked, receipt(commit(metadata))), blocked);
      assert.equal(noCommand(blocked, receipt(fence(metadata))), blocked);
      assert.equal(noCommand(blocked, save()), blocked);
      assert.deepEqual(noCommand(blocked, { kind: 'restart', recovered: pending(metadata) }).phase, blocked.phase);
    }
  }
  assert.deepEqual(noCommand(awaiting, { kind: 'restart', recovered: pending(metadata) }).phase,
    { kind: 'unresolved', metadata: null }, 'persisted alone does not prove that an intent was dispatched');
  const timedOut = noCommand(awaiting, { kind: 'timeout', metadata });
  assert.deepEqual(timedOut.phase, { kind: 'unresolved', metadata: null });
  assert.equal(noCommand(timedOut, proof(pending(metadata))), timedOut, 'late proof cannot issue a first dispatch');
});

for (const outcome of ['committed', 'superseded', 'notApplied']) {
  for (const interruption of [{ kind: 'ledger-lost' }, { kind: 'access-lost' }, { kind: 'restart' }]) {
    test(`${outcome} survives ${interruption.kind} without read/lookup authority`, () => {
      const issued = dispatch();
      const { metadata } = issued.phase;
      const observed = { kind: 'observation', evidence: { kind: 'verified-post-commit', metadata,
        committedRevision: 'revision-2', current: { kind: 'same-binding', revision: 'revision-3' } } };
      const verified = outcome === 'notApplied' ? fence(metadata) : commit(metadata);
      const settle = state => {
        const settled = noCommand(state, receipt(verified));
        return outcome === 'superseded' ? noCommand(settled, observed) : settled;
      };
      const recoveredRestart = { kind: 'restart', recovered: pending(structuredClone(metadata)) };
      const revert = { kind: 'edit', scope, draft: draft(2, baseText, { kind: 'clean' }) };
      const settled = settle(issued);
      const settledWithNewerDraft = settle(noCommand(issued, revert));
      const expectedPhase = { kind: outcome, submittedGeneration: 1,
        ...(outcome === 'committed' ? { observationBasis: null } : {}) };
      for (const original of [settled, settledWithNewerDraft]) {
        // Even otherwise valid old recovery evidence cannot reopen a settled attempt.
        for (const event of interruption.kind === 'restart' ? [interruption, recoveredRestart] : [interruption]) {
          assert.equal(original.phase.kind, outcome);
          assert.equal(original.readLookupAuthority, 'available');
          const stopped = noCommand(original, event);
          assert.deepEqual(stopped.phase, expectedPhase);
          assert.equal(stopped.readLookupAuthority, 'unavailable');
          assert.equal(stopped.draft, original.draft);
          assert.equal(isAttachmentDraftDirty(stopped), outcome === 'notApplied'
            ? original.draft.generation === 1 : original.draft.generation === 2);
          for (const replay of [proof(pending(metadata)), receipt(commit(metadata)), receipt(fence(metadata)),
            receipt({ ...verified, durable: false }), observed, save(),
            save({ generation: stopped.draft.generation, operationId: 'new-operation' })]) {
            assert.equal(noCommand(stopped, replay), stopped);
          }
          const replayedRestart = noCommand(stopped, recoveredRestart);
          assert.equal(replayedRestart.readLookupAuthority, 'unavailable');
          assert.deepEqual(replayedRestart.phase, expectedPhase);
        }
      }
      const editedAfterInterruption = noCommand(noCommand(settled, interruption), revert);
      assert.deepEqual(editedAfterInterruption.draft, revert.draft);
      assert.deepEqual(editedAfterInterruption.phase, expectedPhase);
      assert.equal(isAttachmentDraftDirty(editedAfterInterruption), outcome !== 'notApplied');
    });
  }
}

test('cold start cannot reconstruct a terminal outcome or ACK a prior generation from replay', () => {
  const { metadata } = dispatch().phase;
  for (const currentScope of [scope, { ...scope, sessionIncarnation: 'new-session' }]) {
    for (const ledger of [undefined, { kind: 'corrupt' }, pending(metadata), commit(metadata), fence(metadata)]) {
      const fresh = open({ selection: { ...selection, scope: currentScope }, ledger });
      const restarted = noCommand(fresh, { kind: 'restart', recovered: pending(metadata) });
      assert.deepEqual(restarted.phase, { kind: 'unresolved', metadata: null });
      assert.equal(restarted.readLookupAuthority, 'unavailable');
      assert.equal(isAttachmentDraftDirty(restarted), true);
      for (const replay of [proof(pending(metadata)), receipt(commit(metadata)), receipt(fence(metadata)),
        receipt({ ...commit(metadata), durable: false }), save({ scope: currentScope })]) {
        assert.equal(noCommand(restarted, replay), restarted);
      }
    }
  }
});
