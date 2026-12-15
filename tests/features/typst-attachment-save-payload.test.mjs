import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import test from 'node:test';
import { openAttachmentSaveBytes, proposedAttachmentSaveByteLimit as limit } from '../../src/features/typst-document/attachment-save-bytes.ts';
import { prepareAttachmentSavePayload } from '../../src/features/typst-document/attachment-save-payload.ts';
import { createAttachmentSaveState, stepAttachmentSave } from '../../src/features/typst-document/attachment-save-state.ts';

const scope = Object.freeze({
  sessionIncarnation: 'session', hostIncarnation: 'host', workspaceIncarnation: 'workspace',
  principal: 'principal', attachmentIncarnation: 'attachment',
});
const original = '\uFEFFold\r\n';
const proposal = 'e\u0301😀\n';
const draft = (text, generation = 1) => ({ generation, text, candidate: { kind: 'invalid' } });
const encode = text => new TextEncoder().encode(text);
const op = 'operation-1';

function fixture({ input = encode(original), text = proposal, target = scope, revision = 'rev-1', ledger = true } = {}) {
  const byteBase = openAttachmentSaveBytes(input, limit);
  assert.equal(byteBase.kind, 'base');
  return Object.freeze({ byteBase, state: createAttachmentSaveState({
    selection: { kind: 'verified-host-attachment', policy: 'verified-writable', scope: target, revision },
    ledger: ledger ? { kind: 'complete-clear', scope: target } : undefined,
    editorBaseText: byteBase.editorBaseline,
    draft: draft(text),
  }) });
}

function actor(initial = fixture()) {
  let snapshot = initial;
  return {
    read: () => snapshot,
    prepare: (operation = op) => prepareAttachmentSavePayload(() => snapshot, operation),
    rebind(next) { snapshot = next; },
    install(state) { snapshot = Object.freeze({ byteBase: snapshot.byteBase, state }); },
    step(event) {
      const result = stepAttachmentSave(snapshot.state, event);
      if (result.state !== snapshot.state) this.install(result.state);
      return result.command;
    },
    edit(text) {
      const { state } = snapshot;
      this.step({ kind: 'edit', scope: state.base.scope, draft: draft(text, state.draft.generation + 1) });
    },
  };
}

async function begin(mock) {
  let prepared = await mock.prepare();
  if (prepared.kind === 'needs-acknowledgment') prepared = await prepared.acknowledge();
  assert.equal(prepared.kind, 'prepared');
  const handoff = prepared.beginSave();
  assert.equal(handoff.state.phase.kind, 'awaiting-proof');
  assert.equal(prepared.beginSave(), undefined, 'a single prepared handoff cannot be reused');
  mock.install(handoff.state);
  return handoff;
}

function confirm(mock, handoff, metadata = handoff.state.phase.metadata, kind = 'durable-pending') {
  const result = handoff.confirmMockAdmission({ kind, metadata });
  if (!result) return undefined;
  assert.equal(handoff.copyPayloadForIntent(result.command), undefined, 'must install dispatched state first');
  mock.install(result.state);
  return result.command;
}

function editBack(mock) {
  mock.edit('intervening proposal\n');
  mock.edit(proposal);
  assert.equal(mock.read().state.draft.text, proposal);
  assert.equal(mock.read().state.draft.generation, 3);
}

const changes = [
  ['draft A → B → A', editBack],
  ['reopened byte snapshot with same editor baseline', mock => mock.rebind(fixture({ input: encode('old\n') }))],
  ['new revision', mock => mock.rebind(fixture({ revision: 'rev-2' }))],
  ['different target', mock => mock.rebind(fixture({ target: { ...scope, attachmentIncarnation: 'other' } }))],
  ['rebinding with identical visible values', mock => mock.rebind(fixture())],
  ['access loss', mock => mock.step({ kind: 'access-lost' })],
  ['ledger loss', mock => mock.step({ kind: 'ledger-lost' })],
];

test('mock disclosure → attestation → intent gives exact UTF-8 and fresh private copies without I/O', async t => {
  const unexpectedFetch = t.mock.method(globalThis, 'fetch', () => assert.fail('must not fetch'));
  const input = Buffer.concat([Buffer.of(0xff), encode(original), Buffer.of(0xff)]);
  const mock = actor(fixture({ input: input.subarray(1, -1) }));
  input.fill(0);
  const opening = mock.read().state;
  const ask = await mock.prepare();
  assert.equal(ask.kind, 'needs-acknowledgment');
  assert.deepEqual(ask.disclosure, { removesBom: true, convertsLineEndings: 'crlf' });
  assert.equal(mock.read().state, opening, 'offering disclosure does not alter the model');
  assert.equal('bytes' in ask, false);

  const prepared = await ask.acknowledge();
  assert.equal(prepared.kind, 'prepared');
  assert.equal('bytes' in prepared, false);
  const handoff = prepared.beginSave();
  assert.equal(opening.phase.kind, 'ready');
  assert.equal(opening.draft.candidate.kind, 'invalid');
  mock.install(handoff.state);
  assert.equal(handoff.state.phase.kind, 'awaiting-proof');
  const expected = Uint8Array.of(0x65, 0xcc, 0x81, 0xf0, 0x9f, 0x98, 0x80, 0x0a);
  const hash = createHash('sha256').update(expected).digest('hex');
  const { metadata } = handoff.state.phase;
  assert.deepEqual(metadata, { kind: 'replace', operationId: op, scope, generation: 1,
    expectedRevision: 'rev-1', payloadFingerprint: hash });
  assert.deepEqual(handoff.state.draft, { generation: 1, text: proposal,
    candidate: { kind: 'validated-change', fingerprint: hash } });

  const invented = { kind: 'replace-intent', metadata };
  assert.equal(handoff.copyPayloadForIntent(invented), undefined, 'awaiting proof is not dispatched');
  assert.equal(confirm(mock, handoff, metadata, 'not-durable'), undefined);
  assert.equal(confirm(mock, handoff, { ...metadata, operationId: 'other' }), undefined);
  const intent = confirm(mock, handoff, structuredClone(metadata)); // inert, synthetic model evidence only
  assert.equal(mock.read().state.phase.kind, 'dispatched');
  assert.equal(intent.metadata, metadata);
  const first = handoff.copyPayloadForIntent(intent);
  assert.deepEqual(first, expected);
  const second = handoff.copyPayloadForIntent(intent);
  assert.notEqual(second.buffer, first.buffer);
  first.fill(0);
  second.fill(255);
  assert.deepEqual(handoff.copyPayloadForIntent(intent), expected);
  assert.deepEqual(mock.read().byteBase.copyBaseBytes(), encode(original));
  assert.equal(unexpectedFetch.mock.callCount(), 0);
});

test('only the exact reducer handoff unlocks bytes, not mismatched or other-attempt intents', async () => {
  const mock = actor();
  const handoff = await begin(mock);
  const { metadata } = handoff.state.phase;
  const intent = confirm(mock, handoff);
  const wrapper = { kind: 'replace-intent', metadata: intent.metadata };
  assert.deepEqual(wrapper, intent);
  assert.equal(handoff.copyPayloadForIntent(wrapper), undefined, 'same metadata object does not bind a new wrapper');
  assert.equal(handoff.copyPayloadForIntent(structuredClone(intent)), undefined);
  assert.equal(confirm(mock, handoff), undefined, 'replayed admission cannot issue another command');
  for (const wrong of [undefined, null, {}, { kind: 'other', metadata }, { kind: 'replace-intent' },
    ...[
      ...Object.keys(scope).map(key => ({ scope: { ...scope, [key]: 'other' } })),
      { kind: 'other' }, { operationId: 'other' }, { expectedRevision: 'other' },
      { generation: metadata.generation + 1 }, { payloadFingerprint: '0'.repeat(64) },
    ].map(change => ({ ...intent, metadata: { ...metadata, ...change } })),
  ]) assert.equal(handoff.copyPayloadForIntent(wrong), undefined);

  const twin = actor();
  const twinHandoff = await begin(twin);
  const twinIntent = confirm(twin, twinHandoff);
  assert.deepEqual(twinIntent, intent);
  assert.equal(handoff.copyPayloadForIntent(twinIntent), undefined);
  assert.deepEqual(handoff.copyPayloadForIntent(intent), encode(proposal));
});

test('an out-of-band reducer dispatch cannot bind an intent to the handoff', async () => {
  const mock = actor();
  const handoff = await begin(mock);
  const { metadata } = handoff.state.phase;
  const outside = mock.step({ kind: 'admission-confirmed', evidence: { kind: 'durable-pending', metadata } });
  assert.equal(outside.metadata, metadata);
  assert.equal(mock.read().state.phase.kind, 'dispatched');
  assert.equal(confirm(mock, handoff), undefined);
  assert.equal(handoff.copyPayloadForIntent(outside), undefined);
});

test('predispatch cancellation and loss of authority reject late proof', async () => {
  for (const kind of ['cancel', 'access-lost', 'ledger-lost']) {
    const mock = actor();
    const handoff = await begin(mock);
    const { metadata } = handoff.state.phase;
    mock.step({ kind, metadata });
    const stopped = mock.read().state;
    assert.equal(stopped.phase.kind, kind === 'cancel' ? 'cancelled' : 'unresolved');
    assert.equal(confirm(mock, handoff), undefined);
    assert.equal(mock.read().state, stopped);
    assert.equal(handoff.copyPayloadForIntent({ kind: 'replace-intent', metadata }), undefined);
  }
});

test('the emitted intent cannot read back from a replacement state with identical values', async () => {
  const mock = actor();
  const handoff = await begin(mock);
  const intent = confirm(mock, handoff);
  assert.deepEqual(handoff.copyPayloadForIntent(intent), encode(proposal));
  mock.install({ ...mock.read().state });
  assert.equal(handoff.copyPayloadForIntent(intent), undefined);
});

test('binding changes invalidate the old save at every handoff boundary', async () => {
  for (const [name, change] of changes) {
    for (const stage of ['consent', 'digest', 'prepared', 'confirmed']) {
      const mock = actor();
      const ask = await mock.prepare();
      const context = name + ' during ' + stage;
      assert.equal(ask.kind, 'needs-acknowledgment', context);
      if (stage === 'consent') change(mock);
      const pending = ask.acknowledge();
      if (stage === 'digest') change(mock);
      const prepared = await pending;
      if (stage === 'consent' || stage === 'digest') {
        assert.deepEqual(prepared, {kind:'stale'}, context);
        continue;
      }
      assert.equal(prepared.kind, 'prepared', context);
      if (stage === 'prepared') {
        change(mock);
        assert.equal(prepared.beginSave(), undefined, context);
        continue;
      }
      const handoff = prepared.beginSave();
      mock.install(handoff.state);
      const intent = confirm(mock, handoff);
      assert.deepEqual(handoff.copyPayloadForIntent(intent), encode(proposal), context);
      change(mock);
      assert.equal(handoff.copyPayloadForIntent(intent), undefined, context);
    }
  }
});

test('a same-text new generation can prepare only with fresh disclosure', async () => {
  const mock = actor();
  const old = await mock.prepare();
  editBack(mock);
  assert.deepEqual(await old.acknowledge(), { kind: 'stale' });
  const fresh = await mock.prepare();
  assert.equal(fresh.kind, 'needs-acknowledgment');
  const prepared = await fresh.acknowledge();
  const handoff = prepared.beginSave();
  mock.install(handoff.state);
  assert.equal(handoff.state.phase.metadata.generation, 3);
  assert.deepEqual(handoff.copyPayloadForIntent(confirm(mock, handoff)), encode(proposal));
});

test('clean, rejected, and unbound plans cannot create a handoff', async () => {
  assert.deepEqual(await actor(fixture({ text: 'old\n' })).prepare(), { kind: 'no-write' });
  assert.deepEqual(await actor(fixture({ text: 'new\r\n' })).prepare(), { kind: 'invalid-draft' });
  assert.deepEqual(await actor(fixture({ text: '😀'.repeat(limit / 4 + 1) })).prepare(), { kind: 'too-large' });
  assert.deepEqual(await actor(fixture({ ledger: false })).prepare(), { kind: 'stale' });
  assert.deepEqual(await actor().prepare(' '), { kind: 'stale' });
  const snapshot = fixture();
  assert.deepEqual(await actor({ ...snapshot, byteBase: fixture({ input: encode('different\n') }).byteBase }).prepare(),
    { kind: 'stale' });
  assert.deepEqual(await prepareAttachmentSavePayload(() => undefined, op), { kind: 'stale' });
});

test('planner-owned ready bytes cannot change the prepared hash or payload', async () => {
  const snapshot = fixture({ input: encode('old\n') });
  let plannerBytes;
  const byteBase = Object.freeze({
    ...snapshot.byteBase,
    plan(text) {
      const plan = snapshot.byteBase.plan(text);
      assert.equal(plan.kind, 'ready');
      plannerBytes = plan.bytes;
      return plan;
    },
  });
  const mock = actor(Object.freeze({ ...snapshot, byteBase }));
  const pending = mock.prepare();
  assert.deepEqual(plannerBytes, encode(proposal));
  plannerBytes.fill(0);
  const prepared = await pending;
  assert.equal(prepared.kind, 'prepared');
  const handoff = prepared.beginSave();
  mock.install(handoff.state);
  const { metadata } = handoff.state.phase;
  assert.equal(metadata.payloadFingerprint, createHash('sha256').update(encode(proposal)).digest('hex'));
  assert.deepEqual(handoff.copyPayloadForIntent(confirm(mock, handoff)), encode(proposal));
});

test('a plain LF change requires no acknowledgment; an empty payload is still a change', async () => {
  const mock = actor(fixture({ input: encode('old\n'), text: '' }));
  const prepared = await mock.prepare();
  assert.equal(prepared.kind, 'prepared');
  const handoff = prepared.beginSave();
  mock.install(handoff.state);
  const { metadata } = handoff.state.phase;
  assert.equal(metadata.payloadFingerprint, 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855');
  assert.deepEqual(handoff.copyPayloadForIntent(confirm(mock, handoff)), new Uint8Array());
});
