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
  assert.match(first.svg, /aria-label="2\.3"/);
  assert.doesNotMatch(first.svg, /<text|font-family/);
  assert.equal(first.svg.match(/<path transform=/g).length, 3);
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
  assert.match(result.svg, /translate\(146 35\) scale\(0\.013 -0\.013\)/);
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

test('all numbering styles retain vector glyphs, including older prefixed labels', () => {
  for (const number of ['(1)', '(1.2.3.4.5.6.7)', '(0-1)', '(1-2)', '(AA)', '(iv)', '(mmmdccclxxxviii)', '(T-1.2.3.4.5.6.7)', '(T-C0.1)', '(T-N22)', '(T-AA)', '(T-R.MMMDCCCLXXXVIII)']) {
    const rendered = withEquationNumber(svg, number);
    assert.ok(rendered.ok && rendered.svg.includes('aria-label="' + number + '"'));
    assert.equal(rendered.svg.match(/<path transform=/g).length, number.length);
    assert.doesNotMatch(rendered.svg, /undefined|NaN/);
    assert.ok(rendered.viewBox.width >= 180);
  }
  for (const bad of ['(12-)', '(1-2-3)', '(12345)', '(xyz)', '(T-<a>)','(T-10000)','(T-1" onload=)','(T-R.XXXXXZ)']) {
    assert.equal(withEquationNumber(svg, bad).ok, false);
  }
});

test('a long number expands its column but never scales with a tall formula', () => {
  const result = withEquationNumber(svg.replace('120 40', '120 240'), '(1234.5678.9012)');
  assert.ok(result.ok);
  assert.ok(result.viewBox.width > 230);
  assert.match(result.svg, /scale\(0\.013 -0\.013\)/);
});

test('Unicode Roman numerals retain their labels and render as NewCM component outlines', () => {
  for (const number of [...'ⅠⅡⅢⅣⅤⅥⅦⅧⅨⅩⅪⅫⅬⅭⅮⅯⅰⅱⅲⅳⅴⅵⅶⅷⅸⅹⅺⅻⅼⅽⅾⅿ', 'ⅩⅣ', 'ⅹⅳ', '(ⅯⅩⅣ)', '(ⅿⅹⅳ)']) {
    const out = withEquationNumber(svg, number);
    assert.ok(out.ok && out.svg.includes('aria-label="' + number + '"'));
    assert.equal(out.svg.match(/<path transform=/g).length, number.normalize('NFKC').length);
    assert.doesNotMatch(out.svg, /undefined|NaN/);
  }
});

test('all fifty circled labels use one ring and one or two digits, with brackets starting at 51', () => {
  const labels = '①②③④⑤⑥⑦⑧⑨⑩⑪⑫⑬⑭⑮⑯⑰⑱⑲⑳㉑㉒㉓㉔㉕㉖㉗㉘㉙㉚㉛㉜㉝㉞㉟㊱㊲㊳㊴㊵㊶㊷㊸㊹㊺㊻㊼㊽㊾㊿';
  for (const [index, number] of [...labels].entries()) {
    const out = withEquationNumber(svg, number);
    assert.ok(out.ok && out.svg.includes('aria-label="' + number + '"'));
    assert.equal(out.svg.match(/<path /g).length, 2 + String(index + 1).length);
    assert.doesNotMatch(out.svg, /undefined|NaN/);
  }
  for (const label of ['〔51〕', '〔99〕', '〔100〕', '〔4096〕']) {
    const out = withEquationNumber(svg, label);
    assert.ok(out.ok && out.svg.includes('aria-label="' + label + '"'));
    assert.equal(out.svg.match(/<path transform=/g).length, label.length);
  }
  for (const bad of ['〔50〕', '〔051〕', '〔10000〕', '①②', '(①)', '⓵', 'Ⅻ'.repeat(17), '(Ⅰ', 'Ⅻ)']) {
    assert.equal(withEquationNumber(svg, bad).ok, false);
  }
});
