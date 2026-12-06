import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

// OBL-14 support: the shipped CSL attribution list must stay self-consistent and
// must actually ship. This pins the machine record against the human document
// and against the release gate's legal-text list. It does NOT satisfy OBL-14 on
// its own: the obligation requires that the list be shipped *and reviewed*, and
// a regression test is not a review.

const repositoryRoot = fileURLToPath(new URL('../../', import.meta.url));
const sourceRecordPath = join(repositoryRoot, 'public', 'licenses', 'wasm-third-party', 'csl-attribution', 'SOURCE.json');
const attributionPath = join(repositoryRoot, 'public', 'licenses', 'wasm-third-party', 'csl-attribution', 'ATTRIBUTION.md');
const checkReleasePath = join(repositoryRoot, 'scripts', 'check-release.mjs');

const record = JSON.parse(readFileSync(sourceRecordPath, 'utf8'));
const sha256 = (text) => createHash('sha256').update(text).digest('hex');

test('the entry manifest digest reproduces from the recorded entries', () => {
  const rows = [...record.entries, ...record.locales].map((entry) => `${entry.file} ${entry.sha256}`).sort();
  const manifest = `${rows.join('\n')}\n`;
  assert.equal(sha256(manifest), record.digests.entriesManifestSha256);
  assert.equal(record.digests.entriesManifestSha256, '497db551379452080368bc13337504c9af40c9e06c257ef0564b9e557924c1ed');
  assert.equal(rows.length, record.counts.total);
});

test('the recorded counts match the entries and the documented totals', () => {
  assert.equal(record.entries.length, 81);
  assert.equal(record.locales.length, 56);
  assert.equal(record.counts.styles, 81);
  assert.equal(record.counts.locales, 56);
  assert.equal(record.counts.total, 137);
  assert.equal(record.digests.stylesBytesTotal + record.digests.localesBytesTotal, record.digests.archivedBytesTotal);
  // Rights tally must cover every style exactly once.
  const tallied = Object.values(record.counts.styleRightsTally).reduce((total, value) => total + value, 0);
  assert.equal(tallied, record.counts.styles);
});

test('the human attribution document agrees with the machine record', () => {
  const text = readFileSync(attributionPath, 'utf8');
  assert.ok(text.includes('81'), 'ATTRIBUTION.md must state the style count');
  assert.ok(text.includes('56'), 'ATTRIBUTION.md must state the locale count');
  for (const entry of record.entries.slice(0, 5)) {
    assert.ok(text.includes(entry.file.split('/').at(-1)), `ATTRIBUTION.md must list ${entry.file}`);
  }
  // A digest recorded here and a document edited by hand must not drift apart.
  assert.equal(record.companionDocument, 'ATTRIBUTION.md');
});

test('both attribution files are part of the shipped legal texts', () => {
  const source = readFileSync(checkReleasePath, 'utf8');
  const match = /const LEGAL_TEXT_PATHS = \[([\s\S]*?)\];/.exec(source);
  assert.ok(match, 'check-release.mjs declares LEGAL_TEXT_PATHS');
  const paths = [...match[1].matchAll(/"([^"]+)"/g)].map((row) => row[1]);
  assert.ok(paths.includes('licenses/wasm-third-party/csl-attribution/ATTRIBUTION.md'));
  assert.ok(paths.includes('licenses/wasm-third-party/THIRD-PARTY-LICENSES.txt'));
});

test('person URIs supplied by the source are listed, not denied', () => {
  const text = readFileSync(attributionPath, 'utf8');
  const uris = record.personUris;
  assert.ok(uris, 'SOURCE.json must record the supplied person URIs');
  assert.equal(uris.count, 49);
  assert.equal(uris.stylePersons, 45);
  assert.equal(uris.localePersons, 4);
  assert.equal(uris.entries.length, uris.count);
  // The earlier document claimed no person carries a uri; that claim is gone.
  assert.equal(/没有 uri/.test(text), false, 'the false "no uri" statement must not come back');
  assert.match(text, /49 位署名者带 uri/);
  // Every recorded URI appears verbatim in the human list.
  for (const entry of uris.entries) {
    assert.ok(text.includes(entry.uri), `ATTRIBUTION.md must list ${entry.uri}`);
  }
});

test('the locale info description mentions the updated field', () => {
  const text = readFileSync(attributionPath, 'utf8');
  assert.match(text, /含 translator、rights 与 updated/);
  assert.equal(record.extraction.localeFields.includes('updated'), true);
});

test('every locale record actually carries the updated field it advertises', () => {
  // The re-review caught this: the field list advertised `updated` while none of
  // the 56 records had it, so the machine record could not support the document.
  assert.equal(record.extraction.localeFields.includes('updated'), true);
  const missing = record.locales.filter((entry) => typeof entry.updated !== 'string' || entry.updated.length < 20);
  assert.deepEqual(missing.map((entry) => entry.file), []);
  assert.equal(record.locales.length, 56);
  // Same normalisation as the style side: a plain ISO-8601 string.
  for (const entry of record.locales) assert.match(entry.updated, /^\d{4}-\d{2}-\d{2}T/);
  for (const entry of record.entries) assert.ok(entry.updated === null || /^\d{4}-\d{2}-\d{2}T/.test(entry.updated));
});

test('the appendix states its counting unit so 49 is not read as 49 people', () => {
  const text = readFileSync(attributionPath, 'utf8');
  assert.match(text, /49 条署名者条目/);
  // A reviewer caught the earlier wording: "20 people" conflated name strings with
  // people, because two name variants share one URI. Both counts are now stated.
  assert.match(text, /20 个不同姓名串/);
  assert.match(text, /19 个不同 URI/);
  const names = new Set(record.personUris.entries.map((entry) => entry.name));
  const uris = new Set(record.personUris.entries.map((entry) => entry.uri));
  assert.equal(names.size, 20);
  assert.equal(uris.size, 19);
  assert.equal(text.includes('去重后为 20 人'), false, 'the imprecise count must not come back');
});

test('every declared extraction field appears in every record of its kind', () => {
  // The third defect the reviewers found was exactly this asymmetry: a field list
  // that advertised something the records did not contain. Check it generically so
  // the next added field cannot repeat the mistake.
  const gaps = [];
  const check = (label, records, fields) => {
    for (const field of fields) {
      const head = field.split('.')[0];
      const missing = records.filter((row) => !(head in row)).length;
      if (missing > 0) gaps.push(`${label}.${field}: missing in ${missing}/${records.length}`);
    }
  };
  check('locales', record.locales, record.extraction.localeFields);
  check('styles', record.entries, record.extraction.fields);
  assert.deepEqual(gaps, []);
});
