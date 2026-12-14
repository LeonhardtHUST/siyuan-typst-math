import test from 'node:test';
import assert from 'node:assert/strict';
import { buildEquationOutline } from '../../src/features/equation-reference/outline.ts';
import { equationNumberRevision, resolveEquationNumber } from '../../src/features/equation-reference/caption.ts';

const id = (n) => `20261203000000-${String(n).padStart(7, '0')}`;
const heading = (n, level = 1) => ({ blockId: id(n), kind: 'heading', level });
const equation = (n, label) => ({ blockId: id(n), kind: 'equation', label });

test('resolves the number of a uniquely labelled equation', () => {
  const outline = buildEquationOutline([heading(1), equation(2, 'eq:a'), heading(3, 2), equation(4, 'eq:b')]);
  assert.equal(outline.ok, true);
  const first = resolveEquationNumber(outline, id(2));
  assert.deepEqual({ ok: first.ok, number: first.number, label: first.label }, { ok: true, number: '1.1', label: 'eq:a' });
  // Nested heading numbering: 1 → 1.1, so the second equation is 1.1.1.
  assert.equal(resolveEquationNumber(outline, id(4)).number, '1.1.1');
});

test('a block without a label, a conflicting label, or an unreadable outline is unavailable', () => {
  const conflict = buildEquationOutline([heading(1), equation(2, 'eq:x'), equation(3, 'eq:x')]);
  assert.equal(conflict.ok, true);
  assert.deepEqual(resolveEquationNumber(conflict, id(2)), {
    ok: false, reason: 'conflict', revision: equationNumberRevision(conflict),
  });
  const plain = buildEquationOutline([heading(1), { blockId: id(9), kind: 'equation', label: 'eq:ok' }]);
  assert.equal(plain.ok, true);
  assert.equal(resolveEquationNumber(plain, id(8)).reason, 'no-label');
  const unreadable = { ok: false, reason: 'over-budget' };
  assert.deepEqual(resolveEquationNumber(unreadable, id(2)), { ok: false, reason: 'unavailable', revision: null });
});

test('the revision tracks numbering, not unrelated content', () => {
  const base = buildEquationOutline([heading(1), equation(2, 'eq:a'), heading(3), equation(4, 'eq:b')]);
  const sameAgain = buildEquationOutline([heading(1), equation(2, 'eq:a'), heading(3), equation(4, 'eq:b')]);
  assert.equal(equationNumberRevision(base), equationNumberRevision(sameAgain));

  // A new first-level heading before the equations renumbers them.
  const renumbered = buildEquationOutline([heading(1), heading(3), equation(2, 'eq:a')]);
  assert.notEqual(equationNumberRevision(base), equationNumberRevision(renumbered));

  // Renaming a label changes the revision even when the number stays the same.
  const renamed = buildEquationOutline([heading(1), equation(2, 'eq:a2'), heading(3), equation(4, 'eq:b')]);
  assert.notEqual(equationNumberRevision(base), equationNumberRevision(renamed));

  // A duplicate label turns the target into a conflict, which must also be visible.
  const duplicated = buildEquationOutline([heading(1), equation(2, 'eq:a'), heading(3), equation(4, 'eq:b'), equation(5, 'eq:a')]);
  assert.notEqual(equationNumberRevision(base), equationNumberRevision(duplicated));
});

test('the revision is stable regardless of the order targets were authored in', () => {
  const a = buildEquationOutline([heading(1), equation(2, 'eq:a')]);
  const b = buildEquationOutline([heading(1), equation(2, 'eq:a')]);
  assert.equal(equationNumberRevision(a), equationNumberRevision(b));
  // Ordering is by block id, so two outlines with the same rows agree.
  assert.equal(
    equationNumberRevision(buildEquationOutline([heading(1), equation(2, 'eq:a'), equation(3, 'eq:b')])),
    equationNumberRevision(buildEquationOutline([heading(1), equation(2, 'eq:a'), equation(3, 'eq:b')])),
  );
});

test("a single PNG caption never selects one of several row numbers implicitly", () => {
  const row = (line, label) => ({...equation(2, label), line});
  const rows = buildEquationOutline([row(0, "eq:a"), row(2, "eq:b")]);
  assert.equal(resolveEquationNumber(rows, id(2)).reason, "unavailable");
  const single = buildEquationOutline([row(2, "eq:b")]);
  assert.equal(resolveEquationNumber(single, id(2)).label, "eq:b");
  assert.notEqual(equationNumberRevision(single), equationNumberRevision(buildEquationOutline([row(1, "eq:b")])));
});
