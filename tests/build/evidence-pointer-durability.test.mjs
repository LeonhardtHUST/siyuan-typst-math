import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

// Durable evidence sometimes summarises a raw run that lives under `tmp/`, which
// is scratch and gets wiped. A summary that points only at a deleted file cannot
// be re-checked. This allows exactly that situation only when the summary says so
// in its own record, so a future receipt cannot quietly inherit the same gap.

const repositoryRoot = fileURLToPath(new URL('../../', import.meta.url));
const evidenceRoot = join(repositoryRoot, 'docs', 'engineering', 'evidence');
const POINTER_KEYS = ['rawRun', 'raw', 'runLog', 'report', 'receipt'];
// A dedicated flag, not a text match: loose matching let one receipt pass because
// an unrelated observation happened to contain "missing".
const isDisclosed = (record, key) => record[`${key}Missing`] === true;

const files = (directory) => readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
  const absolute = join(directory, entry.name);
  return entry.isDirectory() ? files(absolute) : entry.name.endsWith('.json') ? [absolute] : [];
});

test('a durable receipt that points at scratch output discloses when it is gone', () => {
  const offenders = [];
  for (const file of files(evidenceRoot)) {
    let parsed;
    try {
      parsed = JSON.parse(readFileSync(file, 'utf8'));
    } catch {
      continue;
    }
    if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) continue;
    // Pointers appear both as plain strings and as `{ file, sha256 }` records.
    const pointers = [
      ...POINTER_KEYS.map((key) => [key, parsed[key]]),
      ...POINTER_KEYS.map((key) => [key, parsed[key]?.file]),
    ];
    for (const [key, value] of pointers) {
      if (typeof value !== 'string' || !value.includes('tmp/')) continue;
      const relative = value.slice(value.indexOf('tmp/'));
      if (existsSync(join(repositoryRoot, ...relative.split('/')))) continue;
      if (isDisclosed(parsed, key)) continue;
      offenders.push(`${file.slice(repositoryRoot.length)}: ${key} -> ${relative}`);
    }
  }
  assert.deepEqual(offenders, []);
});
