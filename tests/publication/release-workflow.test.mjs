import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const WORKFLOW = fileURLToPath(new URL('../../.github/workflows/release.yml', import.meta.url));
const source = readFileSync(WORKFLOW, 'utf8');
const lines = source.split('\n');

function blockBetween(startPattern, endPattern) {
  const start = source.search(startPattern);
  assert.notEqual(start, -1, `missing ${startPattern}`);
  const rest = source.slice(start);
  const end = rest.search(endPattern);
  return end === -1 ? rest : rest.slice(0, end);
}

// Jobs live at two-space indentation; nested keys are deeper.
function jobBlock(name) {
  const startIndex = lines.findIndex((line) => line === `  ${name}:`);
  assert.notEqual(startIndex, -1, `missing job ${name}`);
  let endIndex = lines.length;
  for (let index = startIndex + 1; index < lines.length; index += 1) {
    if (/^  [A-Za-z0-9_-]+:$/.test(lines[index])) {
      endIndex = index;
      break;
    }
  }
  return lines.slice(startIndex, endIndex).join('\n');
}

const globalBlock = source.slice(0, source.indexOf('\njobs:'));
const plan = jobBlock('plan');
const validate = jobBlock('validate');
const publish = jobBlock('publish');

test('push to master on manifest changes and manual dispatch are the only triggers', () => {
  const trigger = blockBetween(/^on:/m, /^permissions:/m);
  assert.match(trigger, /push:/);
  assert.match(trigger, /branches:\s*\n\s+- master/);
  assert.match(trigger, /paths:\s*\n\s+- package\.json\s*\n\s+- plugin\.json/);
  assert.match(trigger, /workflow_dispatch:/);
  assert.match(trigger, /publish:[\s\S]*?type: boolean[\s\S]*?default: false/);
  assert.match(trigger, /tag:[\s\S]*?required: false[\s\S]*?type: string/);
  assert.equal(trigger.includes('pull_request'), false);
  assert.equal(trigger.includes('schedule'), false);
});

test('the global workflow is read-only and never cancels a running release', () => {
  assert.match(globalBlock, /permissions:\n  contents: read\n/);
  assert.match(globalBlock, /concurrency:\n  group: release\n(?:\s*#.*\n)*  cancel-in-progress: false/);
  assert.equal(globalBlock.includes('id-token'), false);
  assert.equal(globalBlock.includes('contents: write'), false);
  assert.equal(source.includes('cancel-in-progress: true'), false);
});

test('the plan job reads both manifests and the parent version through release-plan', () => {
  assert.match(plan, /fetch-depth: 2/);
  assert.match(plan, /node scripts\/publication\/release-plan\.mjs/);
  assert.match(plan, /--input/);
  assert.ok(plan.includes("if (eventName !== 'push') return readPublishedVersion();"));
  assert.match(plan, /return readVersionAt\(before\)/);
  assert.match(plan, /\$\{revision\}:package\.json/);
  assert.match(plan, /'fetch', '--no-tags', '--depth=1', 'origin', before/);
  assert.match(plan, /EVENT_BEFORE: \$\{\{ github\.event\.before \}\}/);
  assert.match(plan, /initialPush/);
  assert.match(plan, /0\+/);
  assert.match(plan, /docs\/engineering\/PUBLICATION_POLICY\.json/);
  assert.match(plan, /packageManifest: readJson\('package\.json'\)/);
  assert.match(plan, /pluginManifest: readJson\('plugin\.json'\)/);
  assert.match(plan, /shouldValidate:/);
  assert.match(plan, /canPublish:/);
  assert.match(plan, /reasonCodes/);
  assert.match(plan, /versionChanged/);
});

test('the publish job re-verifies the downloaded npm staging before publishing', () => {
  const download = publish.indexOf('download-artifact');
  const verify = publish.indexOf('npm-stage.mjs --verify npm-stage');
  const npmPublish = publish.indexOf('npm publish');
  assert.ok(download >= 0 && verify > download && npmPublish > verify);
});

test('the validate job runs every release gate before uploading artifacts', () => {
  assert.match(validate, /needs: plan/);
  assert.match(validate, /if: needs\.plan\.outputs\.shouldValidate == 'true'/);
  for (const command of [
    'bun install --frozen-lockfile',
    'node --test "tests/**/*.test.mjs"',
    'bunx tsc --noEmit',
    'node --run typecheck:strict',
    'bun run build',
    'node scripts/check-abi.mjs',
    'node scripts/check-release.mjs',
    'node scripts/publication/npm-stage.mjs --dist dist --out npm-stage',
    'node scripts/publication/npm-stage.mjs --verify npm-stage',
    'actions/upload-artifact@v6',
    'sha256sum package.zip > SHA256SUMS',
  ]) {
    assert.equal(validate.includes(command), true, command);
  }
  const stageIndex = validate.indexOf('npm-stage.mjs --dist');
  const verifyIndex = validate.indexOf('npm-stage.mjs --verify');
  const uploadIndex = validate.indexOf('upload-artifact');
  assert.ok(stageIndex < verifyIndex && verifyIndex < uploadIndex);
  assert.equal(validate.includes('id-token'), false);
});

test('the publish job is gated on canPublish and validates the remote state first', () => {
  assert.match(publish, /needs:\s*\n\s+- plan\s*\n\s+- validate/);
  assert.match(publish, /if: needs\.plan\.outputs\.canPublish == 'true'/);
  assert.match(publish, /permissions:\s*\n\s+contents: write\s*\n\s+id-token: write/);

  const remoteQuery = publish.indexOf('remote-state.mjs');
  const tagCreation = publish.indexOf('git tag');
  const releaseCreation = publish.indexOf('gh release create');
  const npmPublish = publish.indexOf('npm publish --provenance --access public');
  assert.ok(remoteQuery !== -1 && remoteQuery < tagCreation);
  assert.ok(tagCreation < releaseCreation && releaseCreation < npmPublish);

  assert.match(publish, /actions\/download-artifact@v7/);
  assert.match(publish, /sha256sum --check SHA256SUMS/);
  assert.match(publish, /TAG_COMMIT/);
  assert.match(publish, /BUILT_COMMIT/);
  assert.match(publish, /git rev-parse --verify "refs\/tags\/\$\{RELEASE_TAG\}\^\{commit\}"/);
  assert.match(publish, /git push origin/);
  assert.match(publish, /gh release create/);
  assert.match(publish, /GITHUB_TOKEN: \$\{\{ github\.token \}\}/);
  assert.equal(publish.includes('git push --force'), false);
  assert.equal(publish.includes('git tag -f'), false);
});

test('id-token write appears only in the publish job', () => {
  const occurrences = source.match(/id-token:/g) ?? [];
  assert.equal(occurrences.length, 1);
  assert.match(publish, /id-token: write/);
  assert.equal(plan.includes('id-token'), false);
  assert.equal(validate.includes('id-token'), false);
});

test('no long-lived npm token or secret is referenced', () => {
  assert.equal(source.includes('NPM_TOKEN'), false);
  assert.equal(source.includes('NODE_AUTH_TOKEN'), false);
  assert.equal(source.includes('npm_token'), false);
  assert.doesNotMatch(source, /secrets\./);
  assert.match(publish, /npm publish --provenance --access public/);
});

test('a missing or failing remote query cannot fall through to publishing', () => {
  // release-plan classifies only 200/404 as definitive; remote-state throws on
  // everything else and the CLI exits non-zero when any release already exists.
  const remoteStateSource = readFileSync(
    fileURLToPath(new URL('../../scripts/publication/remote-state.mjs', import.meta.url)),
    'utf8',
  );
  assert.match(remoteStateSource, /classifyRemoteStatus\(response\.status\)/);
  assert.match(remoteStateSource, /already exists; refusing to overwrite/);
  assert.match(publish, /remote-state\.mjs/);
  // The CLI step is a normal step: a non-zero exit fails the job.
  assert.equal(publish.includes('continue-on-error'), false);
  assert.equal(publish.includes('|| true'), false);
});
