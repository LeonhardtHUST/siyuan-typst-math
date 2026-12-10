import test from 'node:test';
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { readEvidenceJson, releaseEvidenceLayout } from '../../scripts/publication/release-evidence.mjs';
import {
  validBoundCandidateSbom, validBoundDrill, validBoundSourceOfferPair, validFinalCandidate,
} from '../../scripts/publication/readiness-checks.mjs';

const repositoryRoot = fileURLToPath(new URL('../../', import.meta.url));
const load = (path) => readEvidenceJson(join(repositoryRoot, path));

// Exercise actual published records without requiring the archives to be present.
// tests/publication/versioned-release-evidence.test.mjs exercises the full report in
// an isolated temporary repository, including the omitted-artifact and bad-byte cases.
test('the published 0.1.9 candidate still has its own consistently bound legacy records', () => {
  const version = { version: '0.1.9' };
  const layout = releaseEvidenceLayout(version, version);
  const candidate = load(layout.candidate)?.record;
  const pair = load(layout.pair)?.record;
  const sbom = load(layout.sbom);
  assert.equal(validFinalCandidate(candidate, layout), true);
  assert.equal(validBoundSourceOfferPair(pair, candidate, layout), true);
  assert.equal(validBoundCandidateSbom(sbom, candidate, layout), true);
  const packageDrill = layout.packageDrills.find((path) => load(path) !== null);
  assert.equal(validBoundDrill(load(packageDrill)?.record, candidate, layout, 'package'), true);
  assert.equal(layout.hostDrills.some((path) => validBoundDrill(load(path)?.record, candidate, layout, 'host')), true);
});
