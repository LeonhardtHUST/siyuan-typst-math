import { test } from 'node:test';
import assert from 'node:assert/strict';

import { fetchWithGitHubToken, queryRemoteState } from '../../scripts/publication/remote-state.mjs';

const recordingFetch = () => {
  const calls = [];
  const fetch = async (url, init = {}) => {
    calls.push({ url: String(url), authorization: init.headers?.authorization ?? null });
    return { status: 404 };
  };
  return { calls, fetch };
};

test('the GitHub token is sent only to the GitHub API origin', async () => {
  const { calls, fetch } = recordingFetch();
  const state = await queryRemoteState({
    fetch: fetchWithGitHubToken('ghs_example', fetch),
    repository: 'LeonhardtHUST/siyuan-typst-math',
    packageName: 'siyuan-typst-math',
    version: '0.2.0',
    tag: 'v0.2.0',
  });
  assert.deepEqual(state, { githubRelease: 'absent', githubTag: 'absent', npmVersion: 'absent' });
  assert.equal(calls.length, 3);
  for (const call of calls) {
    const origin = new URL(call.url).origin;
    if (origin === 'https://api.github.com') {
      assert.equal(call.authorization, 'Bearer ghs_example');
    } else {
      assert.equal(call.authorization, null, `${origin} must not receive a credential`);
    }
  }
  assert.ok(calls.some((call) => call.url.startsWith('https://registry.npmjs.org/')));
});

test('look-alike hosts never receive the GitHub token', async () => {
  const { calls, fetch } = recordingFetch();
  const wrapped = fetchWithGitHubToken('ghs_example', fetch);
  for (const url of [
    'https://api.github.com.evil.example/x',
    'http://api.github.com/x',
    'https://registry.npmjs.org/x',
    'not a url',
  ]) {
    await wrapped(url, {});
  }
  assert.deepEqual(calls.map((call) => call.authorization), [null, null, null, null]);
});

test('without a token the base fetch is used unchanged', () => {
  const base = async () => ({ status: 404 });
  assert.equal(fetchWithGitHubToken('', base), base);
  assert.equal(fetchWithGitHubToken(undefined, base), base);
});
