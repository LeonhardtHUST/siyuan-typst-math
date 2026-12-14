import { load } from 'js-yaml';
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

// Publishing must move the `latest` dist-tag. A release that leaves users on the previous
// version is a silent failure, so the workflow pins the tag and then proves it moved.

const repositoryRoot = fileURLToPath(new URL('../../', import.meta.url));

test('publishing moves the latest dist-tag and proves it moved', () => {
  const workflow = readFileSync(join(repositoryRoot, '.github', 'workflows', 'release.yml'), 'utf8');
  assert.match(workflow, /npm publish --provenance --access public --tag latest/);
  const publishAt = workflow.indexOf('npm publish --provenance');
  const verifyAt = workflow.indexOf('Verify published npm bytes and latest');
  assert.ok(publishAt !== -1 && verifyAt > publishAt, 'the dist-tag check must follow the publish');
  const { jobs } = load(workflow);
  const verify = jobs['verify-publication'];
  assert.equal(verify.needs, 'publish');
  assert.equal(verify.if, undefined);
  assert.deepEqual(verify.permissions, { contents: 'read', actions: 'read' });
  assert.equal(verify.uses, './.github/workflows/verify-publication.yml');
  assert.equal(verify.with.run_id, '${{ github.run_id }}');
  const receipt = jobs.publish.steps.find(step => step.with?.name === 'publication-readback');
  assert.equal(receipt.with.path, 'npm-expected.json');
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
  assert.match(workflow, /npm', \['view', 'siyuan-typst-math', 'version', '--silent'\]/);
});

test('every release carries the corresponding source offer', () => {
  const workflow = readFileSync(join(repositoryRoot, '.github', 'workflows', 'release.yml'), 'utf8');
  // The offer is fetched by URL and checked against the manifest digest before upload,
  // so a release cannot ship without a retrievable source offer.
  assert.match(workflow, /Fetch the corresponding source offer/);
  assert.match(workflow, /sourceSupplement\.sha256/);
  assert.match(workflow, /gh release create "\$\{RELEASE_TAG\}" package\.zip SHA256SUMS source-supplement\.tar\.gz/);
});

test('automatic and manual acceptance share the same receipt, timeout and read-only verifier', () => {
  const workflow = load(readFileSync(join(repositoryRoot, '.github/workflows/verify-publication.yml'), 'utf8'));
  for (const trigger of ['workflow_call', 'workflow_dispatch']) {
    assert.equal(workflow.on[trigger].inputs.run_id.type, 'string');
    assert.equal(workflow.on[trigger].inputs.run_id.required, true);
  }
  const verify = workflow.jobs.verify;
  assert.ok(verify['timeout-minutes'] > 30);
  const download = verify.steps.find(step => step.uses?.startsWith('actions/download-artifact'));
  assert.equal(download.with.name, 'publication-readback');
  assert.equal(download.with['run-id'], '${{ inputs.run_id }}');
  assert.ok(verify.steps.some(step => step.run?.includes('verify-publication.mjs --expected npm-expected.json')));
  assert.ok(verify.steps.some(step => step.with?.name?.includes('${{ github.run_attempt }}')));
});
