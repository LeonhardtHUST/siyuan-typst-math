import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

// The decision sheet exists so the publisher can see, per gate, what is missing and
// who can change it. It must stay in sync with the readiness report and must keep
// saying that a record cannot substitute for OBL-15.

const repositoryRoot = fileURLToPath(new URL('../../', import.meta.url));
const sheet = readFileSync(join(repositoryRoot, 'docs', 'engineering', 'RELEASE-DECISIONS-PENDING.md'), 'utf8');
const readiness = readFileSync(join(repositoryRoot, 'scripts', 'publication', 'release-readiness.mjs'), 'utf8');

test('every policy gate the readiness report checks appears in the sheet', () => {
  for (const id of [
    'policy-release-approved',
    'policy-tasks-accepted',
    'policy-no-open-obligations',
    'policy-baseline-review',
    'policy-trusted-publisher',
  ]) {
    assert.equal(sheet.includes(id), true, `missing gate in the sheet: ${id}`);
    assert.equal(readiness.includes(id), true, `the readiness report should still check ${id}`);
  }
});

test('the sheet keeps the OBL-15 obligation honest', () => {
  assert.match(sheet, /OBL-15/);
  assert.match(sheet, /上传/);
  assert.match(sheet, /不能用「已记录」代替「已公开」|不能用记录绕过/);
});
