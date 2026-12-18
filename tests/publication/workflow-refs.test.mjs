import { load } from 'js-yaml';
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const repositoryRoot = fileURLToPath(new URL('../../', import.meta.url));

test('release ends at npm publish without waiting for replication', () => {
  const {jobs} = load(readFileSync(join(repositoryRoot, '.github/workflows/release.yml'), 'utf8'));
  const publish = jobs.publish.steps.at(-1);
  assert.match(publish.run, /npm publish --provenance --access public --tag latest/);
  assert.ok(!publish['continue-on-error']);
  assert.ok(!Object.values(jobs).some(job => job.uses?.includes('verify-publication') ||
    [job.needs].flat().includes('publish')));
  const receipt = jobs.publish.steps.find(step => step.with?.name === 'publication-readback');
  assert.equal(receipt.with.path, 'npm-expected.json');
  assert.ok(jobs.publish.steps.indexOf(receipt) < jobs.publish.steps.findIndex(step => step.name === 'Create and push the release tag'));
});

test('the publish job quotes the stage verification command exactly once', () => {
  const workflow = readFileSync(join(repositoryRoot, '.github', 'workflows', 'release.yml'), 'utf8');
  // A stray quote here breaks the shell step with "unexpected EOF" only at runtime,
  // which is how the 0.1.3 publish failed after everything else passed.
  assert.equal(workflow.includes('--verify npm-stage)""'), false);
  assert.match(workflow, /output="\$\(node scripts\/publication\/npm-stage\.mjs --verify npm-stage\)"$/m);
});

test('the comparison base for a manual publish is the published version', () => {
  const workflow = readFileSync(join(repositoryRoot, '.github', 'workflows', 'release.yml'), 'utf8');
  // Otherwise a failed publish followed by a workflow fix can never be retried, because
  // the parent commit already carries the new version.
  assert.match(workflow, /readPublishedVersion/);
  assert.ok(workflow.includes("execFileSync('gh', ['release', 'view'"));
  assert.doesNotMatch(workflow, /npm view|npm', \['view'|registry\.npmjs\.org/);
});

test('every release carries the corresponding source offer', () => {
  const workflow = readFileSync(join(repositoryRoot, '.github', 'workflows', 'release.yml'), 'utf8');
  // The offer is fetched by URL and checked against the manifest digest before upload,
  // so a release cannot ship without a retrievable source offer.
  assert.match(workflow, /Fetch the corresponding source offer/);
  assert.match(workflow, /sourceSupplement\.sha256/);
  assert.match(workflow, /gh release create "\$\{RELEASE_TAG\}" package\.zip SHA256SUMS source-supplement\.tar\.gz/);
});

test('publication verification is manual and read-only', () => {
  const workflow = load(readFileSync(join(repositoryRoot, '.github/workflows/verify-publication.yml'), 'utf8'));
  assert.deepEqual(Object.keys(workflow.on), ['workflow_dispatch']);
  assert.equal(workflow.on.workflow_dispatch.inputs.run_id.required, true);
  const verify = workflow.jobs.verify;
  assert.ok(verify['timeout-minutes'] > 30);
  const download = verify.steps.find(step => step.uses?.startsWith('actions/download-artifact'));
  assert.equal(download.with.name, 'publication-readback');
  assert.equal(download.with['run-id'], '${{ inputs.run_id }}');
  assert.ok(verify.steps.some(step => step.run?.includes('verify-publication.mjs --expected npm-expected.json')));
  assert.ok(verify.steps.some(step => step.with?.name?.includes('${{ github.run_attempt }}')));
});
