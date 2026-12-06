import test from 'node:test';
import assert from 'node:assert/strict';
import { indexFormulaSnapshot, locateIndexedFormula } from '../../src/features/formula-index/index.ts';

const doc = '20261203000000-doc0001';
const otherDoc = '20261203000000-doc0002';
const owner = '20261203000000-own0001';
const otherOwner = '20261203000000-own0002';
const newOwner = '20261203000000-own0003';

// Each call allocates distinct node and owner objects. Keys label test nodes only.
function snapshot(documentId, entries) {
  const owners = new Map();
  const candidates = entries.map(([key, blockId, kind, source]) => {
    if (!owners.has(blockId)) owners.set(blockId, {});
    return { node: { key }, blockId, kind, source, owner: owners.get(blockId) };
  });
  return { index: indexFormulaSnapshot(documentId, candidates), candidates };
}

function normalizedRows(index) {
  assert.equal(index.ok, true);
  return index.rows.map(({ node, locator, ambiguous }) => ({ key: node.key, locator, ambiguous }));
}

const stale = { ok: false, reason: 'stale' };
const ambiguous = { ok: false, reason: 'ambiguous' };
const target = ['target', owner, 'inline', 'a'];
const sibling = ['sibling', owner, 'inline', 'b'];
const unrelated = ['unrelated', otherOwner, 'block', 'c'];
const original = [target, sibling, unrelated];
const copy = ['copy', newOwner, 'inline', 'a'];
const converted = ['converted', owner, 'block', 'a'];

// fresh lists the expected slots in candidate order (null means not selectable).
// previous maps every saved locator to an exact new node key or a rejection.
const transitions = [
  {
    name: 'move inline formula to another owner in the same document',
    after: [sibling, copy, unrelated],
    fresh: [0, 0, 0],
    previous: [stale, stale, 'unrelated'],
  },
  {
    name: 'copy inline source to a new owner while preserving the original',
    after: [target, copy, sibling, unrelated],
    fresh: [0, 0, 1, 0],
    previous: ['target', 'sibling', 'unrelated'],
  },
  {
    name: 'copy the complete observed owner sequence to another document',
    documentId: otherDoc,
    after: [target, sibling, unrelated],
    fresh: [0, 1, 0],
    previous: [stale, stale, stale],
  },
  {
    name: 'delete the target and let the surviving sibling occupy its slot',
    after: [sibling, unrelated],
    fresh: [0, 0],
    previous: [stale, stale, 'unrelated'],
  },
  {
    name: 'delete the unrelated owner without invalidating the target sequence',
    after: [target, sibling],
    fresh: [0, 1],
    previous: ['target', 'sibling', stale],
  },
  {
    name: 'mutate an unrelated owner without invalidating the target sequence',
    after: [target, sibling, ['edited', otherOwner, 'block', 'd']],
    fresh: [0, 1, 0],
    previous: ['target', 'sibling', stale],
  },
  {
    name: 'reselect an indistinguishable observed sequence using rebuilt objects',
    after: [['rebuilt target', owner, 'inline', 'a'], sibling, unrelated],
    fresh: [0, 1, 0],
    previous: ['rebuilt target', 'sibling', 'unrelated'],
  },
  {
    name: 'same source and owner with a different kind cannot reuse the locator',
    before: [target, unrelated],
    after: [converted, unrelated],
    fresh: [0, 0],
    previous: [stale, 'unrelated'],
  },
  {
    name: 'mixed inline/block owner is ambiguous even with distinct sources',
    after: [target, ['colliding block', owner, 'block', 'z'], unrelated],
    fresh: [null, null, 0],
    previous: [ambiguous, ambiguous, 'unrelated'],
  },
];

for (const { name, before = original, documentId = doc, after, fresh, previous } of transitions) {
  test(`formula snapshot: ${name}`, () => {
    const { index: initial } = snapshot(doc, before);
    const { index: current, candidates } = snapshot(documentId, after);
    const currentRows = normalizedRows(current);
    assert.deepEqual(currentRows, normalizedRows(snapshot(documentId, after).index));
    const initialRows = normalizedRows(initial);
    assert.equal(currentRows.length, fresh.length);
    assert.equal(initialRows.length, previous.length);

    currentRows.forEach(({ locator, ambiguous: flagged }, i) => {
      const { node, blockId, kind, source } = candidates[i];
      const slot = fresh[i];
      assert.deepEqual(
        { documentId: locator.documentId, blockId: locator.blockId, kind: locator.kind, source: locator.source },
        { documentId, blockId, kind, source },
        node.key,
      );
      assert.equal(flagged, slot === null, node.key);
      const lookup = locateIndexedFormula(current, locator);
      if (slot === null) {
        assert.deepEqual(lookup, ambiguous, node.key);
      } else {
        assert.equal(locator.slot, slot, node.key);
        assert.equal(lookup.ok, true, node.key);
        assert.strictEqual(lookup.node, node, node.key);
      }
    });

    initialRows.forEach(({ key, locator }, i) => {
      const lookup = locateIndexedFormula(current, locator);
      const expected = previous[i];
      if (typeof expected === 'string') {
        const j = candidates.findIndex(({ node }) => node.key === expected);
        assert.notEqual(j, -1, expected);
        assert.deepEqual(locator, currentRows[j].locator, key);
        assert.equal(lookup.ok, true, key);
        assert.strictEqual(lookup.node, candidates[j].node, key);
        assert.notStrictEqual(lookup.node, initial.rows[i].node, key);
      } else {
        assert.deepEqual(lookup, expected, key);
      }
    });
  });
}

const countFillers = count => Array.from({ length: count }, (_, i) => [
  `filler ${i}`, `20261203000000-${String(i).padStart(7, '0')}`, 'block', 'x',
]);
// The target contributes one UTF-16 code unit. Each astral character contributes two.
const astral = '𝑥'.repeat(256 * 1024 - 1);
for (const { budget, atLimit, overLimit } of [
  { budget: 'entry count', atLimit: countFillers(2047), overLimit: countFillers(2048) },
  {
    budget: 'aggregate UTF-16 source units',
    atLimit: [['filler', newOwner, 'block', `${astral}x`]],
    overLimit: [['filler', newOwner, 'block', `${astral}xx`]],
  },
]) {
  test(`formula snapshot: crossing the ${budget} budget invalidates an otherwise exact lookup`, () => {
    const { index: initial } = snapshot(doc, [target]);
    const [{ locator }] = normalizedRows(initial);
    const { index: full, candidates } = snapshot(doc, [target, ...atLimit]);
    assert.equal(full.ok, true);
    assert.equal(full.rows.length, 1 + atLimit.length);
    assert.deepEqual(full.rows[0].locator, locator);
    const lookup = locateIndexedFormula(full, locator);
    assert.equal(lookup.ok, true);
    assert.strictEqual(lookup.node, candidates[0].node);

    const { index: over } = snapshot(doc, [target, ...overLimit]);
    assert.deepEqual(over, { ok: false, reason: 'over-budget' });
    assert.deepEqual(locateIndexedFormula(over, locator), stale);
  });
}
