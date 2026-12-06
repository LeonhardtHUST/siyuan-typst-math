import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

// The checklist is what someone follows on a fresh host. Two things must stay true:
// the scripts it names must exist, and the traps it lists must be the ones that were
// actually hit — removing one would let the next person repeat the mistake.

const repositoryRoot = fileURLToPath(new URL('../../', import.meta.url));
const checklist = readFileSync(join(repositoryRoot, 'docs', 'engineering', 'HOST-VERIFICATION-CHECKLIST.md'), 'utf8');

test('every script the checklist names exists', () => {
  const scripts = [...checklist.matchAll(/(scripts\/[A-Za-z0-9._/-]+\.mjs)/g)].map((match) => match[1]);
  assert.ok(scripts.length > 0, 'the checklist should name the kernel probe');
  const missing = [...new Set(scripts)].filter((relative) => !existsSync(join(repositoryRoot, ...relative.split('/'))));
  assert.deepEqual(missing, []);
});

test('the traps that were actually hit stay documented', () => {
  for (const trap of [
    'bazaar.trust',            // fresh workspace loads no petals at all
    '安全上下文',                // insecure context disables WebCrypto
    'backends',                // linux-only broke Docker loading
    'no-render',               // debug hook limitation on code blocks
    '菜单 → 对话框 → 下载',       // export needs the dialog step
  ]) {
    assert.equal(checklist.includes(trap), true, `missing trap: ${trap}`);
  }
});

test('the checklist keeps its own scope limits', () => {
  assert.match(checklist, /明确不覆盖/);
  for (const limit of ['移动端', 'Windows', 'PDF', '输入法', '点击穿透']) {
    assert.equal(checklist.includes(limit), true, `missing limit: ${limit}`);
  }
});

test('every evidence file the checklist points at exists', () => {
  const paths = [...checklist.matchAll(/`?(evidence\/[A-Za-z0-9._\/-]+\.json)`?/g)].map((match) => `docs/engineering/${match[1]}`);
  assert.ok(paths.length >= 8, `expected the evidence map to list the receipts, saw ${paths.length}`);
  const missing = [...new Set(paths)].filter((relative) => !existsSync(join(repositoryRoot, ...relative.split('/'))));
  assert.deepEqual(missing, []);
});

test('the runbook keeps the loopback-up trap for the P0 gates', () => {
  const runbook = readFileSync(join(repositoryRoot, 'docs', 'engineering', 'RELEASE-RUNBOOK.md'), 'utf8');
  assert.match(runbook, /unshare -n/);
  assert.match(runbook, /ip link set lo up/);
  assert.match(runbook, /with only loopback up/);
  assert.match(runbook, /ci-p0\.mjs/);
});
