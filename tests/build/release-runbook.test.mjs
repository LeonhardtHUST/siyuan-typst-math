import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

// The runbook is what someone follows under time pressure, so its commands must
// resolve and it must not blur the line between a dry run and a finished pairing.

const repositoryRoot = fileURLToPath(new URL('../../', import.meta.url));
const runbook = readFileSync(join(repositoryRoot, 'docs', 'engineering', 'RELEASE-RUNBOOK.md'), 'utf8');

test('every script the runbook tells you to run exists', () => {
  const referenced = [...runbook.matchAll(/node (scripts\/[A-Za-z0-9._/-]+\.mjs)|python3 (scripts\/[A-Za-z0-9._/-]+\.py)/g)]
    .map((match) => match[1] ?? match[2]);
  assert.ok(referenced.length >= 4, 'the runbook should name the real gates');
  const missing = [...new Set(referenced)].filter((relative) => !existsSync(join(repositoryRoot, ...relative.split('/'))));
  assert.deepEqual(missing, []);
});

test('the runbook keeps readiness and pairing honest', () => {
  assert.match(runbook, /release-readiness\.mjs/);
  assert.match(runbook, /verify-source-offer\.py/);
  // A dry run must never be presented as the final pairing.
  assert.match(runbook, /不能\*\*当作最终配对|不能当作最终配对/);
  assert.match(runbook, /source-offer-pair\.json/);
  assert.match(runbook, /source-offer-pair-dryrun-20261206\.json/);
});

test('the runbook does not promise a reproducible build', () => {
  assert.match(runbook, /不可复现/);
  assert.match(runbook, /compiler-reproducibility-20261206\.json/);
  assert.equal(/重建即通过.*可以/.test(runbook), false);
});

test('the runbook leaves publication authority with the publisher', () => {
  assert.match(runbook, /这不是我可以代做的决定/);
  assert.match(runbook, /PUBLICATION_POLICY\.json/);
  assert.match(runbook, /publish=true/);
});

test('the runbook only names flags the tools actually accept', () => {
  // Both mistakes were made while writing the runbook: a --require-legal flag that
  // check-release.mjs does not have, and a module-ledger CLI that does not exist.
  assert.equal(runbook.includes('--require-legal'), false);
  assert.equal(/module-ledger\.mjs --capture/.test(runbook), false);
  // The gate now takes an explicit source root, and the runbook shows that form.
  assert.match(runbook, /check-release\.mjs --root <candidate>\/dist --source-root \./);
  assert.match(runbook, /local-verify\.mjs --out/);
  assert.match(runbook, /sbom\.mjs/);
});

test('the candidate example records the public supplement and verifies staging before publication', () => {
  const source = JSON.parse(readFileSync(join(repositoryRoot, 'public/licenses/typst-sdk/COMPILER-REBUILD.json'), 'utf8')).sourceSupplement;
  const example = runbook.split('node scripts/publication/prepare-candidate.mjs')[1].split('```')[0];
  assert.ok(example.includes(`--supplement-url ${source.retrievableAt}`));
  assert.ok(runbook.includes(source.sha256));
  assert.ok(runbook.includes(source.filename), "local pairing requires the exact manifest filename");
  assert.match(runbook, /--require-ready --allow-download --verify-pairing --artifact \S+ --stage-digest/);
  assert.doesNotMatch(runbook.split('## A 段')[0], /只有全部 ok/);
});
