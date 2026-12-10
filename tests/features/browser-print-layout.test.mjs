import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { browserPrintLayout } from '../../src/features/formula-export/browser-print-layout.ts';

const license = new URL('../../public/licenses/siyuan-print-pdf/LICENSE', import.meta.url);

test('print CSS uses a paper-sized frame and does not prevent pagination of long content', () => {
  const portrait = browserPrintLayout();
  assert.deepEqual([portrait.widthMm, portrait.heightMm], [210, 297]);
  assert.match(portrait.css, /@page \{ size: a4 portrait; margin: 15mm; \}/);
  assert.match(portrait.css, /table-header-group/);
  assert.match(portrait.css, /pre \{ white-space: pre-wrap/);
  assert.match(portrait.css, /\.formula--block \{ break-inside: avoid/);
  assert.doesNotMatch(portrait.css, /url\(|@import|script|table [^{]*\{[^}]*break-inside/i);
  const landscape = browserPrintLayout({ paper: 'letter', landscape: true, marginMm: 12 });
  assert.deepEqual([landscape.widthMm, landscape.heightMm], [279.4, 215.9]);
  assert.match(landscape.css, /size: letter landscape; margin: 12mm/);
});

test('only bounded numeric margins, strict orientation and fixed paper selectors reach print CSS', () => {
  const defaults = { paper: 'a4', landscape: false, marginMm: 15 };
  for (const overrides of [{paper:'a4; } </style>'}, {paper:'letter landscape'}, {landscape:'false'},
    {marginMm: '15'}, {marginMm: 7}, {marginMm: 31}, {marginMm: 8.5}, {marginMm: NaN}]) {
    assert.throws(() => browserPrintLayout({ ...defaults, ...overrides }), RangeError);
  }
});

test('the adapted print layout retains the exact pinned upstream MIT text', () => {
  const bytes = readFileSync(license);
  assert.equal(bytes.length, 1067);
  assert.equal(createHash('sha256').update(bytes).digest('hex'), 'a6895f2bc9fbda12bdcd8e96cb43fd068f935d31b3bbb624e14977f76a27bc54');
  assert.match(bytes.toString('utf8'), /Copyright \(c\) 2026 JeffeyChou/);
});
