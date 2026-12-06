import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

// CREDITS.md ships inside the package and states the byte size and SHA-256 prefix
// of the bundled third-party license compilation. Nothing else ties that claim to
// the file it describes, so a regenerated license text would silently leave a
// published document misreporting its own contents. This pins the claim to the
// actual bytes. It is a documentation-integrity check, not a license review.

const repositoryRoot = fileURLToPath(new URL('../../', import.meta.url));
const credits = readFileSync(join(repositoryRoot, 'CREDITS.md'), 'utf8');
const licenseText = readFileSync(
  join(repositoryRoot, 'public', 'licenses', 'wasm-third-party', 'THIRD-PARTY-LICENSES.txt'),
);

test('CREDITS.md reports the real size and digest of the bundled license compilation', () => {
  const row = credits
    .split('\n')
    .find((line) => line.includes('THIRD-PARTY-LICENSES.txt') && line.includes('|'));
  assert.ok(row, 'CREDITS.md must have a row for THIRD-PARTY-LICENSES.txt');
  const claim = /([\d,]+)\s*\/\s*`([0-9a-f]{8})…`/.exec(row);
  assert.ok(claim, `CREDITS.md row must state bytes and a sha prefix: ${row}`);

  const claimedBytes = Number(claim[1].replaceAll(',', ''));
  const claimedPrefix = claim[2];
  const actualSha = createHash('sha256').update(licenseText).digest('hex');

  assert.equal(claimedBytes, licenseText.length, 'claimed byte count must equal the shipped file size');
  assert.equal(claimedPrefix, actualSha.slice(0, 8), 'claimed digest prefix must equal the shipped file digest');
});

test('the file CREDITS.md describes is one of the shipped legal texts', () => {
  const checkRelease = readFileSync(join(repositoryRoot, 'scripts', 'check-release.mjs'), 'utf8');
  const match = /const LEGAL_TEXT_PATHS = \[([\s\S]*?)\];/.exec(checkRelease);
  assert.ok(match, 'check-release.mjs declares LEGAL_TEXT_PATHS');
  const paths = [...match[1].matchAll(/"([^"]+)"/g)].map((row) => row[1]);
  assert.ok(
    paths.includes('licenses/wasm-third-party/THIRD-PARTY-LICENSES.txt'),
    'the compilation CREDITS.md describes must ship as a legal text',
  );
});
