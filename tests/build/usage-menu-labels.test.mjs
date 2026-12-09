import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { hasCode } from './source-assertions.mjs';
import { setLocaleForTesting, t } from '../../src/i18n/index.ts';

// `docs/USAGE.md` documents menu entries by their exact bilingual label, and a
// reader uses those labels to find the item. When a label is renamed the table
// silently rots — a documentation problem that already bit this repository once
// ("menu has five items" while the menu had six). Every documented label must
// still appear verbatim in the entry point.

const repositoryRoot = fileURLToPath(new URL('../../', import.meta.url));
const usage = readFileSync(join(repositoryRoot, 'docs', 'USAGE.md'), 'utf8');
const source = readFileSync(join(repositoryRoot, 'src', 'index.ts'), 'utf8');

test('every documented menu label still exists in the entry point', () => {
  setLocaleForTesting('zh_CN');
  // Labels are single-language now; resolve each t("key") to the zh dictionary value
  // before matching, so this test follows the shipped menu instead of one locale literal.
  const resolved = source.replace(/(?<![A-Za-z0-9_])t\("([^"]+)"\)/g, (_match, key) => `t(${JSON.stringify(t(key))})`);
  const section = usage.slice(usage.indexOf("## 3b."), usage.indexOf("导出时做三件事"));
  const labels = [...section.matchAll(/^\| ([^|]+?) \|/gm)]
    .map((match) => match[1].trim())
    .filter((label) => label !== "菜单项");
  assert.ok(labels.length >= 5, 'the manual should document the menu entries');
  // A commented-out label would still be a removed menu entry, so match live code only.
  const missing = labels.filter((label) => !hasCode(resolved, label));
  assert.deepEqual(missing, []);
  setLocaleForTesting(null);
});

test('the manual does not hard-code a stale item count', () => {
  // Counts belong to the code. The manual may say "these are the export entries",
  // but a bare number goes stale the moment an item is added.
  const claims = [...usage.matchAll(/菜单[^\n]{0,12}?(\d+|[一二三四五六七八九十]+)\s*项/g)].map((match) => match[0]);
  for (const claim of claims) {
    assert.equal(/\d/.test(claim), false, `avoid a numeric item count: ${claim}`);
  }
});
