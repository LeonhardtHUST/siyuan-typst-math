import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import {
  GITHUB_API_ORIGIN,
  NPM_REGISTRY_ORIGIN,
  queryRemoteState,
} from '../../scripts/publication/remote-state.mjs';

const REPOSITORY = 'LeonhardtHUST/siyuan-typst-math';
const PACKAGE = 'siyuan-typst-math';
const VERSION = '0.2.0';
const TAG = 'v0.2.0';
const SCRIPT = fileURLToPath(new URL('../../scripts/publication/remote-state.mjs', import.meta.url));

// Returns canned responses and records every request. Errors reject the fetch.
function makeFetch(responses) {
  const calls = [];
  const impl = async (url, init) => {
    calls.push({ url, init });
    const response = responses[calls.length - 1];
    if (response instanceof Error) throw response;
    if (typeof response === 'number') return { status: response, ok: response === 200 };
    return response;
  };
  return { impl, calls };
}

function query(fetchImpl, overrides = {}) {
  return queryRemoteState({
    fetch: fetchImpl,
    repository: REPOSITORY,
    packageName: PACKAGE,
    version: VERSION,
    tag: TAG,
    ...overrides,
  });
}

test('absent 404 responses map to absent and the endpoints are exact', async () => {
  const { impl, calls } = makeFetch([404, 404, 404]);
  const state = await query(impl);
  assert.deepEqual(state, { githubRelease: 'absent', githubTag: 'absent', npmVersion: 'absent' });
  assert.equal(calls.length, 3);
  assert.deepEqual(calls.map((call) => call.url), [
    `${GITHUB_API_ORIGIN}/repos/${REPOSITORY}/releases/tags/${TAG}`,
    `${GITHUB_API_ORIGIN}/repos/${REPOSITORY}/git/ref/tags/${TAG}`,
    `${NPM_REGISTRY_ORIGIN}/${PACKAGE}/${VERSION}`,
  ]);
  for (const call of calls) {
    assert.equal(call.init.method, 'GET');
    assert.equal(call.init.redirect, 'error');
  }
});

test('present 200 responses map to present for each remote', async () => {
  const { impl } = makeFetch([200, 200, 200]);
  assert.deepEqual(await query(impl), {
    githubRelease: 'present',
    githubTag: 'present',
    npmVersion: 'present',
  });
});

test('mixed remote states are reported unchanged', async () => {
  const { impl } = makeFetch([404, 200, 404]);
  assert.deepEqual(await query(impl), {
    githubRelease: 'absent',
    githubTag: 'present',
    npmVersion: 'absent',
  });
});

test('auth and server errors throw instead of reading as absent', async () => {
  const cases = [
    [[401, 404, 404], /remote status 401 is not a definitive release state/, 1],
    [[404, 403, 404], /remote status 403 is not a definitive release state/, 2],
    [[404, 404, 500], /remote status 500 is not a definitive release state/, 3],
    [[404, 404, 429], /remote status 429 is not a definitive release state/, 3],
  ];
  for (const [responses, pattern, expectedCalls] of cases) {
    const { impl, calls } = makeFetch(responses);
    await assert.rejects(() => query(impl), pattern, JSON.stringify(responses));
    // The first non-definitive status aborts the remaining probes.
    assert.equal(calls.length, expectedCalls, JSON.stringify(responses));
  }
});

test('network failures throw instead of reading as absent', async () => {
  const { impl, calls } = makeFetch([new Error('socket hang up')]);
  await assert.rejects(() => query(impl), /cannot query GitHub release v0\.2\.0: socket hang up/);
  assert.equal(calls.length, 1);

  const failingNpm = makeFetch([404, 404, new TypeError('fetch failed')]);
  await assert.rejects(() => query(failingNpm.impl), /cannot query npm version .*: fetch failed/);
});

test('a fetch implementation without an HTTP status is rejected', async () => {
  const { impl } = makeFetch([{}, {}, {}]);
  await assert.rejects(() => query(impl), /returned no HTTP status/);
});

test('invalid inputs are rejected before any network call', async () => {
  const { impl, calls } = makeFetch([404, 404, 404]);
  const cases = [
    ['fetch missing', { fetch: undefined }],
    ['fetch not a function', { fetch: 'nope' }],
    ['repository without owner', { repository: 'siyuan-typst-math' }],
    ['repository with spaces', { repository: 'owner/repo name' }],
    ['package name uppercase', { packageName: 'Typst-Plugin' }],
    ['package name traversal', { packageName: '../typst' }],
    ['version with v prefix', { version: 'v0.2.0' }],
    ['version incomplete', { version: '0.2' }],
    ['tag with slash', { tag: 'v0.2.0/evil' }],
    ['empty tag', { tag: '' }],
  ];
  for (const [label, overrides] of cases) {
    await assert.rejects(() => query(impl, overrides), TypeError, label);
  }
  assert.equal(calls.length, 0);
});

test('scoped package names use the npm registry encoding', async () => {
  const { impl, calls } = makeFetch([404, 404, 404]);
  await query(impl, { packageName: '@scope/pkg' });
  assert.equal(calls[2].url, `${NPM_REGISTRY_ORIGIN}/@scope%2fpkg/${VERSION}`);
});

test('the CLI help exits 0 and incomplete arguments exit 2 without network', () => {
  const help = spawnSync(process.execPath, [SCRIPT, '--help'], { encoding: 'utf8' });
  assert.equal(help.status, 0);
  assert.match(help.stdout, /--repository <owner\/repo>/);
  assert.match(help.stdout, /never overwritten/);

  for (const args of [
    [],
    ['--repository', REPOSITORY],
    ['--repository', REPOSITORY, '--package', PACKAGE, '--version', VERSION],
    ['--repository', REPOSITORY, '--package', PACKAGE, '--version', VERSION, '--tag', TAG, '--unknown'],
  ]) {
    const result = spawnSync(process.execPath, [SCRIPT, ...args], { encoding: 'utf8' });
    assert.equal(result.status, 2, args.join(' '));
    assert.match(result.stderr, /error:/);
  }
});

test('the CLI fails closed on invalid identity before fetching', () => {
  const result = spawnSync(
    process.execPath,
    [SCRIPT, '--repository', 'not-a-repository', '--package', PACKAGE, '--version', VERSION, '--tag', TAG],
    { encoding: 'utf8' },
  );
  assert.equal(result.status, 1);
  assert.match(result.stderr, /invalid format/);
  assert.equal(result.stdout, '');
});

test('the script imports only the reviewed planner and node builtins', () => {
  const source = readFileSync(SCRIPT, 'utf8');
  const modules = [...source.matchAll(/from '([^']+)';/g)].map((match) => match[1]);
  assert.ok(modules.length >= 3);
  for (const moduleName of modules) {
    assert.ok(
      moduleName.startsWith('node:') || moduleName === './release-plan.mjs',
      `${moduleName} is not an allowed import`,
    );
  }
  for (const forbidden of ['child_process', 'writeFile', 'createWriteStream', 'node:http', 'node:https', 'npm publish']) {
    assert.equal(source.includes(forbidden), false, forbidden);
  }
});
