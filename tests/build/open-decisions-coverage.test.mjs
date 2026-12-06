import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

// OPEN-DECISIONS is where work that needs the publisher's judgement is parked. If an
// item is closed without a decision sentence, or an open item silently disappears,
// the reader cannot tell whether a choice was made or forgotten.

const repositoryRoot = fileURLToPath(new URL('../../', import.meta.url));
const text = readFileSync(join(repositoryRoot, 'docs', 'engineering', 'OPEN-DECISIONS.md'), 'utf8');

test('every decision item states its status', () => {
  const items = [...text.matchAll(/^## (D\d+) · .+$/gm)].map((match) => match[1]);
  assert.ok(items.length >= 5, `expected the decision list to include D1..D5, saw ${items.join(', ')}`);
  for (const id of items) {
    const section = text.slice(text.indexOf(`## ${id} ·`));
    const nextItem = section.slice(1).search(/^## /m);
    const body = nextItem === -1 ? section : section.slice(0, nextItem + 1);
    assert.match(body, /^\*\*状态\*\*/m, `${id} must state its status`);
  }
});

test('D5 records that the decision was taken and implemented', () => {
  assert.match(text, /## D5 · 暂存树摘要要不要在发布作业里强制比对/);
  assert.match(text, /已裁决（2026-12-06）＝选项 B，且已实现/);
  assert.match(text, /refusing to publish an unbound stage/);
});

test('closed items point at the evidence that closed them', () => {
  for (const id of ['D1', 'D2', 'D3', 'D4']) {
    const section = text.slice(text.indexOf(`## ${id} ·`));
    assert.match(section, /已裁决/, `${id} should record that a decision was made`);
  }
});
