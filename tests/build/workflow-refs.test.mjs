import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { load } from 'js-yaml';
import { hasCode } from './source-assertions.mjs';

// A workflow only fails after a push, and a broken reference there can block a
// release at the worst moment. Every `node <script>` and `npm run <script>` the
// workflows invoke must exist in this tree. This is a structure check, not an
// execution check: the workflows themselves are never run here.

const repositoryRoot = fileURLToPath(new URL('../../', import.meta.url));
const workflowDirectory = join(repositoryRoot, '.github', 'workflows');
const pkg = JSON.parse(readFileSync(join(repositoryRoot, 'package.json'), 'utf8'));

const workflows = readdirSync(workflowDirectory)
  .filter((name) => name.endsWith('.yml') || name.endsWith('.yaml'))
  .map((name) => ({ name, text: readFileSync(join(workflowDirectory, name), 'utf8') }));

const nodeInvocations = (text) => [...text.matchAll(/\bnode\s+([A-Za-z0-9_./-]+\.mjs)\b/g)].map((match) => match[1]);
const npmInvocations = (text) => [...text.matchAll(/\b(?:(?:npm|bun)\s+run|node\s+--run)\s+([A-Za-z0-9:_-]+)/g)].map((match) => match[1]);
const nodeTestGlobs = (text) => [...text.matchAll(/node\s+--test\s+["']?([^"'\s]+)["']?/g)].map((match) => match[1]);

test('every script the workflows run exists in the tree', () => {
  const missing = [];
  for (const { name, text } of workflows) {
    for (const script of nodeInvocations(text)) {
      if (!existsSync(join(repositoryRoot, ...script.split('/')))) missing.push(`${name}: ${script}`);
    }
  }
  assert.deepEqual(missing, []);
});

test('every package script the workflows invoke is declared', () => {
  const missing = [];
  for (const { name, text } of workflows) {
    for (const script of npmInvocations(text)) {
      if (!(script in pkg.scripts)) missing.push(`${name}: ${script}`);
    }
  }
  assert.deepEqual(missing, []);
});

test('the test globs the workflows use are the ones the repository actually runs', () => {
  const globs = new Set(workflows.flatMap(({ text }) => nodeTestGlobs(text)));
  assert.ok(globs.size > 0, 'at least one workflow must run the test suite');
  for (const glob of globs) {
    assert.ok(glob.startsWith('tests/') || glob.startsWith('scripts/'), `unexpected test target: ${glob}`);
  }
});

test('plugin CI compiles presets in both locales and runs the DOM checks offline', () => {
  const { jobs } = load(workflows.find(({ name }) => name === 'test.yml').text);
  const english = jobs.unit.steps.find(step => step.run?.includes('presets-compile.mjs'));
  assert.ok(english && !english.if && !english['continue-on-error']);
  assert.match(english.run, /setLocaleForTesting\('en_US'\);\s+await import\('\.\/scripts\/test\/presets-compile\.mjs'\)/);
  const isolated = jobs.p0.steps.find(step => step.run?.includes('unshare --net'));
  assert.ok(isolated && !isolated.if && !isolated['continue-on-error']);
  assert.match(isolated.run, /set -euo pipefail/);
  assert.match(isolated.run, /\n\s*runuser --user .* scripts\/test\/ci-p0\.mjs .*\n\s*exec runuser --user .* tests\/renderer\/fastpath\/mathml-sanitizer\.browser-verify\.mjs\n/);
});

test('documentation previews keep real compilation and browser interaction gates in CI', () => {
  const { jobs } = load(workflows.find(({ name }) => name === 'test.yml').text);
  const examples = jobs.unit.steps.find(step => step.run === 'node scripts/test/math-help-compile.mjs');
  assert.ok(examples && !examples.if && !examples['continue-on-error']);
  const offline = jobs.p0.steps.find(step => step.run?.includes('unshare --net'));
  assert.ok(offline && !offline.if && !offline['continue-on-error']);
  assert.match(offline.run, /runuser --user .* tests\/editor\/assistance\.browser-verify\.mjs/);
});

test('the release workflow still gates on the checks this repository strengthened', () => {
  const release = workflows.find(({ name }) => name === 'release.yml');
  assert.ok(release, 'release.yml must exist');
  for (const required of [
    'scripts/check-abi.mjs',
    'scripts/check-release.mjs',
    'scripts/publication/npm-stage.mjs',
    'scripts/publication/release-plan.mjs',
    'node --test',
  ]) {
    assert.equal(hasCode(release.text, required, 'yaml'), true, `release workflow must still run ${required}`);
  }
});

test('the publish job consumes validated artifacts instead of rebuilding', () => {
  const release = workflows.find(({ name }) => name === 'release.yml').text;
  const publishStart = release.indexOf('\n  publish:');
  assert.ok(publishStart > -1, 'release.yml must declare a publish job');
  const publish = release.slice(publishStart);
  // Publishing a fresh build would ship bytes that the validate job never saw.
  for (const rebuild of ['run: bun run build', 'run: npm run build', 'vite build']) {
    assert.equal(hasCode(publish, rebuild, 'yaml'), false, `publish job must not rebuild: ${rebuild}`);
  }
  assert.equal(hasCode(publish, 'actions/download-artifact', 'yaml'), true);
  assert.equal(hasCode(publish, 'release-artifacts', 'yaml'), true);
  assert.equal(hasCode(publish, 'sha256sum --check SHA256SUMS', 'yaml'), true);
  // The published commit must be the validated one.
  assert.equal(hasCode(publish, 'needs.plan.outputs.commit', 'yaml'), true);
  // And the validate job must be the producer of that artifact.
  const validateStart = release.indexOf('\n  validate:');
  const validate = release.slice(validateStart, publishStart);
  assert.equal(hasCode(validate, 'actions/upload-artifact', 'yaml'), true);
  assert.equal(hasCode(validate, 'name: release-artifacts', 'yaml'), true);
});

test('the publish job binds the downloaded stage to the digest the validate job produced', () => {
  const workflow = readFileSync(join(repositoryRoot, '.github', 'workflows', 'release.yml'), 'utf8');
  // validate computes and exports it
  assert.match(workflow, /outputs:\n\s+stageDigest: \$\{\{ steps\.stage-digest\.outputs\.digest \}\}/);
  assert.match(workflow, /id: stage-digest/);
  // publish refuses to proceed without it and compares
  assert.match(workflow, /EXPECTED_STAGE_DIGEST: \$\{\{ needs\.validate\.outputs\.stageDigest \}\}/);
  assert.match(workflow, /refusing to publish an unbound stage/);
  assert.match(workflow, /does not match the validated/);
});

test('version-bump PRs compare both independently rebuilt artifacts before merge', () => {
  const workflow = readFileSync(join(repositoryRoot, '.github', 'workflows', 'test.yml'), 'utf8');
  assert.match(workflow, /Reproduce the release archive and npm stage on version-bump PRs\n\s+if: github.event_name == 'pull_request'/);
  assert.match(workflow, /BASE_SHA: \$\{\{ github.event.pull_request.base.sha \}\}/);
  assert.match(workflow, /pkg.version === base.version/);
  assert.match(workflow, /assert.equal\(record.archive.sha256, archiveDigest/);
  assert.match(workflow, /assert.equal\(record.npmStageDigest, stageDigest/);
});

test('the publish job also binds package.zip to the digest validate produced', () => {
  const workflow = readFileSync(join(repositoryRoot, '.github', 'workflows', 'release.yml'), 'utf8');
  assert.match(workflow, /artifactDigest: \$\{\{ steps\.artifact-digest\.outputs\.digest \}\}/);
  assert.match(workflow, /EXPECTED_ARTIFACT_DIGEST/);
  assert.match(workflow, /refusing to publish an unbound package\.zip/);
  assert.match(workflow, /does not match the validated/);
});
