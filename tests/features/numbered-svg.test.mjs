import test from 'node:test';
import assert from 'node:assert/strict';
import { numberedDisplayWidth, withEquationNumber } from '../../src/features/formula-export/numbered-svg.ts';

const svg = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 40"><path d="M0 0h1"/></svg>';

test('adds one number node and widens the viewBox deterministically', () => {
  const first = withEquationNumber(svg, '2.3');
  assert.equal(first.ok, true);
  assert.deepEqual(first.viewBox, { x: 0, y: 0, width: 180, height: 40 });
  assert.equal(first.svg.includes('viewBox="0 0 180 40"'), true);
  assert.equal(first.svg.includes('data-export-equation-number="1"'), true);
  assert.equal(first.svg.includes('>2.3</text>'), true);
  assert.equal(first.svg.includes('<path d="M0 0h1"/>'), true, 'original content is preserved');
  assert.equal(first.svg.endsWith('</svg>'), true);
  // Determinism: identical inputs, identical bytes.
  assert.equal(withEquationNumber(svg, '2.3').svg, first.svg);
});

test('keeps a non-zero origin and re-centres the number', () => {
  const shifted = '<svg viewBox="10 20 100 30"><g/></svg>';
  const result = withEquationNumber(shifted, '(4.1)');
  assert.equal(result.ok, true);
  assert.deepEqual(result.viewBox, { x: 10, y: 20, width: 160, height: 30 });
  // Column centre: x + width + GAP + COLUMN/2 = 10 + 100 + 12 + 24
  assert.equal(result.svg.includes('x="146"'), true, 'text column sits right of the content');
  assert.equal(result.svg.includes('y="35"'), true, 'vertically centred on the content');
});

test('refuses numbers that could carry markup or run away in length', () => {
  for (const bad of ['', '1)', 'a', '1.2.3.4.5.6.7', '<script>', '1 " onload="x', '１２', '1e3', '(1.2']) {
    assert.deepEqual(withEquationNumber(svg, bad), { ok: false, reason: 'invalid-number' }, bad);
  }
});

test('refuses input it cannot edit safely', () => {
  assert.deepEqual(withEquationNumber('', '1'), { ok: false, reason: 'too-large' });
  assert.deepEqual(withEquationNumber('not an svg', '1'), { ok: false, reason: 'invalid-svg' });
  assert.deepEqual(withEquationNumber('<svg viewBox="0 0 10 10">', '1'), { ok: false, reason: 'invalid-svg' });
  assert.deepEqual(withEquationNumber('<svg><g/></svg>', '1'), { ok: false, reason: 'unsupported-viewbox' });
  assert.deepEqual(withEquationNumber('<svg viewBox="0 0 0 10"><g/></svg>', '1'), { ok: false, reason: 'unsupported-viewbox' });
  assert.deepEqual(withEquationNumber('<svg viewBox="a b c d"><g/></svg>', '1'), { ok: false, reason: 'unsupported-viewbox' });
  assert.deepEqual(withEquationNumber('<svg viewBox="0 0 1e9 10"><g/></svg>', '1').ok, true, 'huge finite sizes are allowed; the caller bounds output elsewhere');
});

test('refuses to number the same image twice', () => {
  const once = withEquationNumber(svg, '1');
  assert.equal(once.ok, true);
  assert.deepEqual(withEquationNumber(once.svg, '2'), { ok: false, reason: 'already-numbered' });
});

test('the insert width follows the number column instead of the formula width', () => {
  // On-screen formula is 120 wide; the numbered export is 180 wide (48 for the
  // column plus a 12 gap). The inserted width must grow by the same ratio.
  assert.equal(numberedDisplayWidth(120, 180, '0 0 120 40'), 180);
  assert.equal(numberedDisplayWidth(200, 180, '0 0 120 40'), 300);
  assert.equal(numberedDisplayWidth(200, 180, 120), 300, "MathML uses the unnumbered export width");
  // A non-zero origin is irrelevant; only the width participates.
  assert.equal(numberedDisplayWidth(120, 180, '10 20 120 40'), 180);
});

test('an unusable width hint is dropped rather than guessed', () => {
  for (const [screen, numbered, viewBox] of [
    [null, 180, '0 0 120 40'],
    [0, 180, '0 0 120 40'],
    [-5, 180, '0 0 120 40'],
    [120, 0, '0 0 120 40'],
    [120, Number.NaN, '0 0 120 40'],
    [120, 180, 0],
    [120, 180, Number.NaN],
    [120, 180, ''],
    [120, 180, '0 0 0 40'],
    [120, 180, 'a b c d'],
    [120, 180, '0 0 120'],
  ]) {
    assert.equal(numberedDisplayWidth(screen, numbered, viewBox), null, `${screen}/${numbered}/${viewBox}`);
  }
});

test('Typst prefixes survive PNG preparation with adequate space and bounded input', () => {
  for (const number of ['(T-1.2.3.4.5.6.7)', '(T-C0.1)', '(T-N22)', '(T-AA)', '(T-R.MMMDCCCLXXXVIII)']) {
    const rendered = withEquationNumber(svg, number);
    assert.ok(rendered.ok && rendered.svg.includes('>' + number + '</text>'));
    assert.ok(rendered.viewBox.width >= 132 + 18 * number.length);
  }
  for (const bad of ['(T-<a>)','(T-10000)','(T-1" onload=)','(T-R.XXXXXZ)']) {
    assert.equal(withEquationNumber(svg, bad).ok, false);
  }
});
