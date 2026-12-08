import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

// The evidence predicates now live in their own module and are tested behaviourally
// (tests/build/readiness-checks.test.mjs). What still needs pinning here is the wiring:
// readiness must actually use those predicates rather than falling back to a file
// existence check.

const repositoryRoot = fileURLToPath(new URL('../../', import.meta.url));
const source = readFileSync(join(repositoryRoot, 'scripts', 'publication', 'release-readiness.mjs'), 'utf8');

test('readiness imports the shape checks instead of reimplementing them', () => {
  assert.match(source, /from '\.\/readiness-checks\.mjs'/);
  for (const name of ['validFinalCandidate', 'validSourceOfferPair', 'validCandidateSbom', 'validHostDrill', 'isSha256']) {
    assert.equal(source.includes(name), true, `readiness must use ${name}`);
  }
});

test('each evidence-backed check calls a validator against a parsed record', () => {
  // The pairing check now goes through a wrapper that also verifies a present artifact.
  assert.match(source, /const pair = readJson\('docs\/engineering\/evidence\/E6-02\/source-offer-pair\.json'\)/);
  assert.match(source, /validSourceOfferPair\(pair\)/);
  // The pairing now decides local vs remote before verifying bytes.
  assert.match(source, /sourceOfferMode\(pair, existsSync\)/);
  assert.match(source, /\[source-offer\]/, 'a failing pairing must say why');
  assert.match(source, /verify-source-offer\.py/, 'the gate must be able to re-run the verifier');
  assert.match(source, /sha256Of\(verifierSupplement\) !== pair\.supplement\.sha256/, 'the bundle used by the verifier must be hashed');
  assert.match(source, /fetch\(pair\.supplement\.publicUrl/, 'a CI run must download the bundle before verifying it');
  // The SBOM check now receives the candidate archive so the binding is compared,
  // which is why it is asserted separately instead of through the simple call shape.
  assert.match(source, /validCandidateSbom\(/);
  assert.match(source, /final-candidate\.json'?\)\?\.archive\?\.sha256/);
  assert.match(source, /validHostDrill\(record\)/, 'the drill check must be called through the record loop');
  for (const call of ['validFinalCandidate(readJson(']) {
    assert.equal(source.includes(call), true, `missing validation call: ${call}`);
  }
  // A missing or malformed file must read as null rather than throwing.
  assert.match(source, /catch \{\s*return null;\s*\}/);
});

test('no evidence check is left as a bare existence test', () => {
  // The four evidence items must not be decided by filePresent alone.
  for (const id of ['final-candidate.json', 'source-offer-pair.json', 'sbom-final-candidate.json', 'synthetic-upgrade-rollback-run.json']) {
    const line = source.split('\n').find((entry) => entry.includes(id) && entry.includes('ok:'));
    if (line !== undefined) assert.equal(line.includes('filePresent'), false, `bare existence check for ${id}: ${line.trim()}`);
  }
});
