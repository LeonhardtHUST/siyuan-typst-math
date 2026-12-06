import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

// The release gate cross-checks the packaged manifests, but it can only do that
// after a build. These assertions run on the authored files, so a half-finished
// rename fails here first instead of surfacing as a confusing gate error or, worse,
// as a lockfile workspace name that no longer matches the package.

const repositoryRoot = fileURLToPath(new URL('../../', import.meta.url));
const read = (relative) => readFileSync(join(repositoryRoot, ...relative.split('/')), 'utf8');

const pkg = JSON.parse(read('package.json'));
const plugin = JSON.parse(read('plugin.json'));
const lockText = read('bun.lock');

const repositoryBasename = (url) => {
  const trimmed = String(url).trim().replace(/\.git$/, '').replace(/\/+$/, '');
  return trimmed.slice(trimmed.lastIndexOf('/') + 1);
};

test('package, plugin and lockfile agree on the package name', () => {
  assert.equal(plugin.name, pkg.name);
  const workspace = /"workspaces"\s*:\s*\{\s*"":\s*\{[\s\S]*?"name"\s*:\s*"([^"]+)"/.exec(lockText);
  assert.ok(workspace, 'bun.lock must declare the workspace name');
  assert.equal(workspace[1], pkg.name, 'bun.lock workspace name must match package.json name');
});

test('the package name is the repository name', () => {
  const repository = typeof pkg.repository === 'string' ? pkg.repository : pkg.repository?.url;
  assert.equal(repositoryBasename(repository), pkg.name);
  assert.equal(repositoryBasename(plugin.url), plugin.name);
  assert.equal(repositoryBasename(plugin.url), repositoryBasename(repository));
});

test('versions and license declarations stay in sync', () => {
  assert.equal(plugin.version, pkg.version);
  assert.match(pkg.version, /^\d+\.\d+\.\d+(?:[-+][0-9A-Za-z.-]+)?$/);
  assert.match(pkg.license, /^GPL-3\.0/);
});

test('the compatibility claim stays inside what was measured', () => {
  // D1 (decided 2026-12-06): the manifest declares only the measured floor.
  // Tested hosts: stock SiYuan 3.8.12 Linux Electron and a patched 3.8.10
  // desktop-Web build. Anything wider would promise untested platforms.
  // Docker (SiYuan in a Linux container) is a distinct backend value: a real host
  // refused to load the plugin with only 'linux', so 'docker' is part of the claim.
  assert.deepEqual(plugin.backends, ['linux', 'docker']);
  assert.deepEqual(plugin.frontends, ['desktop', 'browser-desktop']);
  assert.equal(plugin.minAppVersion, '3.8.10');
  const english = read('README.md');
  const chinese = read('README_zh_CN.md');
  assert.match(english, /declares the measured floor only/i);
  assert.match(english, /not a blanket compatibility promise/i);
  assert.match(chinese, /清单只声明实测到的范围/);
  assert.match(chinese, /这不是全平台承诺/);
});

test('the narrowed claim is recorded as a decision rather than an open unknown', () => {
  const decisions = read('docs/engineering/OPEN-DECISIONS.md');
  assert.match(decisions, /D1 · 兼容下限与平台声明/);
  assert.match(decisions, /已裁决|已执行/);
  const state = read('docs/engineering/EXECUTION_STATE.md');
  assert.match(state, /3\.8\.10/);
});
