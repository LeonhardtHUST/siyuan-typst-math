import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

// The delivery plan accumulates one entry per round, and every new entry used to
// be prepended — which buried the "current snapshot" under history twice. This
// pins the file's shape: the snapshot stays first and the log follows it.

const repositoryRoot = fileURLToPath(new URL('../../', import.meta.url));
const text = readFileSync(join(repositoryRoot, 'docs', 'engineering', 'DELIVERY-PLAN.md'), 'utf8');
const lines = text.split('\n');

test('the plan starts with the current snapshot, not with a round log', () => {
  assert.equal(lines[0].startsWith('# 交付计划'), true, `unexpected first line: ${lines[0]}`);
  const firstEntry = lines.findIndex((line) => line.startsWith('自动续轮 '));
  const snapshot = lines.findIndex((line) => line.startsWith('**当前快照'));
  assert.ok(snapshot > 0, 'the snapshot section must exist');
  assert.ok(firstEntry > snapshot, 'round logs must follow the snapshot');
});

test('the snapshot carries no build-specific digest', () => {
  const snapshotEnd = lines.findIndex((line) => line.startsWith('自动续轮 '));
  const snapshot = lines.slice(0, snapshotEnd).join('\n');
  // A pinned archive digest goes stale on the next build; the receipt path does not.
  assert.equal(/归档 `[0-9a-f]{8}/.test(snapshot), false, 'the snapshot must not pin an archive digest');
  assert.match(snapshot, /local-verify\.json/, 'it should point at the receipt instead');
  assert.match(snapshot, /13 已签/, 'the parent counts are part of the snapshot');
});

test('the snapshot states the real publication state, including a known defect', () => {
  const snapshotEnd = lines.findIndex((line) => line.startsWith('自动续轮 '));
  const snapshot = lines.slice(0, snapshotEnd).join('\n');
  // The project has published. The snapshot must say so and must keep the 0.1.0
  // content defect visible instead of quietly implying a clean first release.
  assert.match(snapshot, /已发布/);
  assert.match(snapshot, /0\.1\.0/);
  assert.match(snapshot, /源码树|内容/);
});
