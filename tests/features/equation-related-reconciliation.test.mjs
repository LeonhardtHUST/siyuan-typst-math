import test from 'node:test';
import assert from 'node:assert/strict';
import { buildEquationOutline } from '../../src/features/equation-reference/outline.ts';
import { resolveRelatedEquations } from '../../src/features/equation-reference/related.ts';

const id = n => `20261202200000-${String(n).padStart(7, '0')}`;
const heading = n => ({ blockId: id(n), kind: 'heading', level: 1 });
const equation = (n, label) => ({ blockId: id(n), kind: 'equation', label });
const reference = (n, label) => ({ blockId: id(n), kind: 'reference', label });

test('rebuilding a reordered explicit remote target preserves identity through conflict, deletion, and restoration', async () => {
  const originId = id(80), remoteId = id(81);
  const label = 'eq:shared';
  const origin = buildEquationOutline([
    equation(1, label), reference(2, label), reference(3, `${remoteId}#${label}`),
  ], originId);
  assert.equal(origin.ok, true);
  const target = equation(11, label);
  const firstChapter = [heading(10), target, reference(12, `${originId}#${label}`)];
  const secondChapter = [heading(20), equation(21, 'eq:other')];
  const reordered = [...secondChapter, ...firstChapter];
  const snapshots = [
    { phase: 'initial', rows: [...firstChapter, ...secondChapter], state: 'resolved', number: '1.1' },
    { phase: 'reordered', rows: reordered, state: 'resolved', number: '2.1' },
    { phase: 'conflicted', rows: [...reordered, equation(13, label)], state: 'conflict' },
    { phase: 'deleted', rows: reordered.filter(row => row !== target), state: 'missing' },
    { phase: 'restored', rows: reordered, state: 'resolved', number: '2.1' },
  ];

  for (const { phase, rows, state, number } of snapshots) {
    const saved = buildEquationOutline(rows, remoteId);
    assert.equal(saved.ok, true, phase);
    const reads = [];
    const result = await resolveRelatedEquations(originId, origin, async documentId => {
      reads.push(documentId);
      assert.equal(documentId, remoteId, phase);
      return saved;
    }, new AbortController().signal);

    assert.deepEqual(reads, [remoteId], phase);
    assert.equal(result.ok, true, phase);
    assert.deepEqual([...result.outgoing], [[id(3), state === 'resolved'
      ? { state, target: { blockId: target.blockId, label, number, state: 'unique' } }
      : { state }]], phase);
    if (state === 'resolved') {
      assert.equal(result.outgoing.get(id(3)).target.number,
        saved.targets.find(row => row.blockId === target.blockId).number, phase);
    }
    assert.deepEqual([...result.incoming], [[id(1), [{
      documentId: remoteId,
      source: { blockId: id(12), label, targetDocumentId: originId, resolution: 'external' },
    }]]], phase);
    assert.deepEqual(origin.references[0].target,
      { blockId: id(1), label, number: '1', state: 'unique' }, phase);
  }
});

for (const [description, selectId] of [
  ['malformed', () => 'not-a-document-id'],
  ['unexpected self', originId => originId],
]) {
  test(`a late ${description} target rejects before any related read`, async () => {
    const originId = id(80), firstId = id(81);
    const label = 'eq:target';
    const origin = buildEquationOutline([
      reference(1, `${firstId}#${label}`), reference(2, `${id(82)}#${label}`),
    ], originId);
    assert.equal(origin.ok, true);
    const [first, last] = origin.references;
    // Forge only the already-built row's scope metadata; no authored reference produces this row.
    const forged = { ...origin, references: [first, { ...last, targetDocumentId: selectId(originId) }] };
    const remote = buildEquationOutline([equation(11, label)], firstId);
    const reads = [];
    await assert.rejects(resolveRelatedEquations(originId, forged, async doc => {
      reads.push(doc);
      return remote;
    }, new AbortController().signal), { message: 'Unexpected related document identity' });
    assert.deepEqual(reads, []);
  });
}

test('eight distinct direct targets admit duplicate references in first-seen read order', async () => {
  const originId = id(80);
  const documents = Array.from({ length: 8 }, (_, i) => id(88 - i));
  const label = 'eq:target';
  const origin = buildEquationOutline([
    ...documents.map((doc, i) => reference(i + 1, `${doc}#${label}`)),
    reference(9, `${documents[0]}#${label}`),
  ], originId);
  assert.equal(origin.ok, true);
  const reads = [];
  const result = await resolveRelatedEquations(originId, origin, async doc => {
    reads.push(doc);
    return buildEquationOutline([equation(11, label)], doc);
  }, new AbortController().signal);
  assert.equal(result.ok, true);
  assert.equal(result.documents, 8);
  assert.equal(result.unavailable, 0);
  assert.deepEqual(reads, documents);
  assert.deepEqual([...result.outgoing].map(([blockId, row]) => [blockId, row.state]),
    [1, 9, 2, 3, 4, 5, 6, 7, 8].map(n => [id(n), 'resolved']));
});

test('over-budget takes precedence over invalid scope and cancellation', async () => {
  const originId = id(80);
  const label = 'eq:target';
  const origin = buildEquationOutline(Array.from({ length: 9 }, (_, i) =>
    reference(i + 1, `${id(81 + i)}#${label}`)), originId);
  assert.equal(origin.ok, true);
  const [first, ...rest] = origin.references;
  const forged = { ...origin, references: [{ ...first, targetDocumentId: 'not-a-document-id' }, ...rest] };
  const controller = new AbortController();
  const reads = [];
  const read = async doc => { reads.push(doc); return null; };
  assert.deepEqual(await resolveRelatedEquations(originId, forged, read, controller.signal),
    { ok: false, reason: 'document-budget' });
  controller.abort();
  assert.deepEqual(await resolveRelatedEquations(originId, forged, read, controller.signal),
    { ok: false, reason: 'document-budget' });
  assert.deepEqual(reads, []);
});

test('aborting during a deferred remote read rejects instead of returning partial results or reading the next document', async () => {
  const originId = id(80), firstId = id(81), deferredId = id(82), nextId = id(83);
  const label = 'eq:target';
  const origin = buildEquationOutline([firstId, deferredId, nextId].map((doc, i) =>
    reference(i + 1, `${doc}#${label}`)), originId);
  assert.equal(origin.ok, true);
  const first = buildEquationOutline([equation(11, label)], firstId);
  const deferred = buildEquationOutline([equation(12, label)], deferredId);
  const started = Promise.withResolvers();
  const pending = Promise.withResolvers();
  const controller = new AbortController();
  const reads = [];
  const resolving = resolveRelatedEquations(originId, origin, async (doc, signal) => {
    reads.push(doc);
    assert.equal(signal, controller.signal);
    if (doc === firstId) return first;
    if (doc === deferredId) {
      started.resolve();
      return pending.promise; // This reader can still complete after cancellation.
    }
    assert.fail(`unexpected read of ${doc}`);
  }, controller.signal);
  await Promise.race([
    started.promise,
    resolving.then(() => assert.fail('resolver returned before the deferred read started')),
  ]);
  assert.deepEqual(reads, [firstId, deferredId]);
  const rejected = assert.rejects(resolving, { name: 'AbortError' });
  controller.abort();
  pending.resolve(deferred);
  await rejected;
  assert.deepEqual(reads, [firstId, deferredId]);
});
