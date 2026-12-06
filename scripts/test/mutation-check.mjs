#!/usr/bin/env node
/**
 * Guard mutation check.
 *
 * A structural guard that never fails proves nothing. This script deliberately
 * breaks one piece of wiring at a time, runs the guard that is supposed to catch
 * it, and requires the guard to fail. Every mutation is restored in a `finally`
 * block and the restore is verified by SHA-256 before the script reports success.
 *
 * Manual command, never part of the unit suite: it edits tracked sources.
 *
 *   node scripts/test/mutation-check.mjs            # list the mutations
 *   node scripts/test/mutation-check.mjs --run      # apply each, expect failure, restore
 *   node scripts/test/mutation-check.mjs --run --only numbered-width
 */

import { createHash } from 'node:crypto';
import { copyFileSync, readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { tmpdir } from 'node:os';

const repo = fileURLToPath(new URL('../../', import.meta.url));

/** Each mutation must be caught by its guard. */
const mutations = [
  {
    id: 'numbered-width',
    file: 'src/index.ts',
    description: 'comment out the numbered viewBox width so the raster keeps the formula width',
    from: 'svg = numbered.svg; width = numbered.viewBox.width; height = numbered.viewBox.height;',
    to: 'svg = numbered.svg; // width = numbered.viewBox.width; height = numbered.viewBox.height;',
    guard: 'tests/build/numbered-export-wiring.test.mjs',
  },
  {
    id: 'restore-readback',
    file: 'src/index.ts',
    description: 'skip the restore readback comparison so an unconfirmed restore would be accepted',
    from: 'if (confirmed.missing || confirmed.ok === false || serializePresetState(confirmed.state) !== parsed.canonical) {',
    to: 'if (false) {',
    guard: 'tests/build/preset-backup-wiring.test.mjs',
  },
  {
    id: 'menu-label',
    file: 'src/index.ts',
    description: 'comment out a documented menu label so the manual points at a removed entry',
    from: 'label: "PNG 导出选项… · PNG export options…",',
    to: '// label: "PNG 导出选项… · PNG export options…",',
    guard: 'tests/build/usage-menu-labels.test.mjs',
  },
];

const argv = process.argv.slice(2);
const run = argv.includes('--run');
const onlyIndex = argv.indexOf('--only');
const only = onlyIndex === -1 ? null : argv[onlyIndex + 1];

const sha256 = (file) => createHash('sha256').update(readFileSync(file)).digest('hex');

if (!run) {
  console.log('Mutations (pass --run to apply them):');
  for (const mutation of mutations) {
    console.log(`- ${mutation.id}: ${mutation.description}\n    guard: ${mutation.guard}`);
  }
  process.exit(0);
}

const selected = mutations.filter((mutation) => only === null || mutation.id === only);
if (selected.length === 0) {
  console.error(`No mutation matches ${JSON.stringify(only)}.`);
  process.exit(2);
}

mkdirSync(join(tmpdir(), 'typst-mutation-check'), { recursive: true });
let failures = 0;

for (const mutation of selected) {
  const target = join(repo, mutation.file);
  const backup = join(tmpdir(), 'typst-mutation-check', `${mutation.id}-${process.pid}.bak`);
  const originalSha = sha256(target);
  copyFileSync(target, backup);
  const original = readFileSync(target, 'utf8');
  if (original.split(mutation.from).length !== 2) {
    console.error(`[${mutation.id}] the mutation target does not appear exactly once; the source moved. Fix this script.`);
    failures += 1;
    continue;
  }
  let guardFailed = false;
  let guardOutput = '';
  try {
    writeFileSync(target, original.replace(mutation.from, mutation.to));
    const result = spawnSync(process.execPath, ['--test', '--test-reporter=tap', mutation.guard], {
      cwd: repo, encoding: 'utf8',
    });
    guardFailed = result.status !== 0;
    guardOutput = `${result.stdout ?? ''}${result.stderr ?? ''}`
      .split('\n').filter((line) => /^# (pass|fail) /.test(line)).join(' ');
  } finally {
    copyFileSync(backup, target);
    const restoredSha = sha256(target);
    if (restoredSha !== originalSha) {
      console.error(`[${mutation.id}] RESTORE FAILED — ${mutation.file} differs from the original. Backup: ${backup}`);
      process.exit(3);
    }
  }
  if (guardFailed) {
    console.log(`ok   ${mutation.id}: guard rejected the mutation (${guardOutput.trim()})`);
  } else {
    console.error(`FAIL ${mutation.id}: guard passed a broken build (${guardOutput.trim()})`);
    failures += 1;
  }
}

if (failures !== 0) {
  console.error(`\n${failures} mutation(s) were not caught.`);
  process.exit(1);
}
console.log(`\nAll ${selected.length} mutation(s) were caught and every file was restored byte-for-byte.`);
