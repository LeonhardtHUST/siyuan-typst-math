import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

// E6-02: the bundled Worker code comes from four `@myriaddreamin` packages plus
// `idb`. This pins the license posture those bytes actually rely on:
//   - the shipped Apache-2.0 text is byte-identical to the upstream copy;
//   - the recorded digest in SOURCE.json matches the shipped file;
//   - no bundled package carries a NOTICE we would have to redistribute without
//     shipping it. A future dependency update that adds one fails here first.
// It does not close OBL-14/15 or claim a license review of the WASM binaries.

const repositoryRoot = fileURLToPath(new URL('../../', import.meta.url));
const nodeModules = join(repositoryRoot, 'node_modules', '@myriaddreamin');
const shippedLicensePath = join(repositoryRoot, 'public', 'licenses', 'typst-sdk', 'LICENSE');
const sourceRecordPath = join(repositoryRoot, 'public', 'licenses', 'typst-sdk', 'SOURCE.json');
const shippedIdbLicensePath = join(repositoryRoot, 'public', 'licenses', 'idb', 'LICENSE');
const idbSourceRecordPath = join(repositoryRoot, 'public', 'licenses', 'idb', 'SOURCE.json');

const sha256 = (bytes) => createHash('sha256').update(bytes).digest('hex');
const BUNDLED = ['typst.ts', 'typst-all-in-one.ts', 'typst-ts-renderer', 'typst-ts-web-compiler', 'idb'];
const APACHE_SHA256 = '1e7bedecf839e7b4aa9d5aa6c70a5e83f0a82c916d19248f30c1495b92a0cae0';

test('the shipped Apache-2.0 text is the upstream copy, byte for byte', () => {
  const shipped = readFileSync(shippedLicensePath);
  assert.equal(shipped.length, 11548);
  assert.equal(sha256(shipped), APACHE_SHA256);
  const upstream = readFileSync(join(nodeModules, 'typst.ts', 'LICENSE'));
  assert.equal(Buffer.compare(shipped, upstream), 0, 'shipped Apache text must equal node_modules/@myriaddreamin/typst.ts/LICENSE');
  assert.equal(Buffer.compare(shipped, readFileSync(join(nodeModules, 'typst-all-in-one.ts', 'LICENSE'))), 0);
});

test('SOURCE.json records the digest of the file that is actually shipped', () => {
  const record = JSON.parse(readFileSync(sourceRecordPath, 'utf8'));
  const stored = record.storedFiles?.license;
  assert.ok(stored, 'SOURCE.json must record the shipped license file');
  const shipped = readFileSync(shippedLicensePath);
  assert.equal(stored.bytes, shipped.length);
  assert.equal(stored.sha256, sha256(shipped));
  assert.equal(stored.sha256, APACHE_SHA256);
  assert.equal(record.declaredSpdxLicense, 'Apache-2.0');
});

test('the shipped ISC text for idb is the upstream copy, byte for byte', () => {
  const shipped = readFileSync(shippedIdbLicensePath);
  const upstream = readFileSync(join(repositoryRoot, 'node_modules', 'idb', 'LICENSE'));
  assert.equal(Buffer.compare(shipped, upstream), 0, 'shipped idb ISC text must equal node_modules/idb/LICENSE');
  assert.equal(sha256(shipped), '873a2f333fda393ec3464f4579209b019d98e97c3bf498b10e85f630162fd708');
  const record = JSON.parse(readFileSync(idbSourceRecordPath, 'utf8'));
  assert.equal(record.declaredSpdxLicense, 'ISC');
});

test('no bundled package ships a NOTICE that would have to be redistributed', () => {
  const notices = [];
  for (const name of BUNDLED) {
    const directory = name === 'idb' ? join(repositoryRoot, 'node_modules', 'idb') : join(nodeModules, name);
    assert.ok(existsSync(directory), `${name} must be installed`);
    for (const entry of readdirSync(directory)) {
      if (/^notice(\.|$)/i.test(entry)) notices.push(`${name}/${entry}`);
    }
  }
  // Apache-2.0 section 4(d): a NOTICE present upstream must be redistributed.
  // Today none of the four packages carries one, so the shipped Apache text is
  // the whole obligation for these packages. If this assertion starts failing,
  // ship the NOTICE as a legal text and extend LEGAL_TEXT_PATHS instead of
  // relaxing this test.
  assert.deepEqual(notices, []);
});
