import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { codeLines } from './source-assertions.mjs';

// Startup notices used to be looked up on `globalThis`, where the host does not
// expose them, so every one of them silently degraded to a console warning the user
// never sees. This pins the channel: notices must go through the `showMessage` the
// plugin imports from "siyuan".

const repositoryRoot = fileURLToPath(new URL('../../', import.meta.url));
const source = readFileSync(join(repositoryRoot, 'src', 'index.ts'), 'utf8');

test('startup notices use the imported showMessage, not a global lookup', () => {
  assert.match(source, /from "siyuan"/);
  assert.match(source, /\bshowMessage\b[^\n]*from "siyuan"|import \{[^}]*showMessage[^}]*\} from "siyuan"/);
  const helper = codeLines(source.slice(source.indexOf('const notify_user ='), source.indexOf('let settings_writable'))).join('\n');
  // Comments may mention the old global lookup; only live code must not do it.
  assert.equal(helper.includes('globalThis'), false, 'notify_user must not look up a global');
  assert.match(helper, /showMessage\(message, timeout\)/);
  // And the fallback stays: a failing notice must never abort plugin load.
  assert.match(helper, /catch \(error\)/);
});

test('every unreadable data store has a user-visible notice, not only a console warning', () => {
  const stores = ['presets.json', 'packages.json', 'fonts.json', 'settings.json'];
  for (const store of stores) {
    const index = source.indexOf(`"${store}"`);
    assert.ok(index > 0, `${store} must be referenced`);
  }
  // The three branches that tell the user something is unreadable.
  assert.match(source, /index\.presets-unrecognised-possibly-written-by-a-newer-version/);
  assert.match(source, /index\.packageRegistry(?:Unreadable|Unconfirmed)/);
  assert.match(source, /index\.font-registry-unreadable/);
  assert.match(source, /index\.unrecognised-render-mode-in-settings/);
  // And each of those messages must be able to reach the host.
  assert.equal((source.match(/notify_user\(/g) ?? []).length >= 4, true);
});

test('host and kernel notifications end in the current plugin identity and version', async () => {
  const { formatNotification } = await import('../../src/notifications.ts');
  const { name, version } = JSON.parse(readFileSync(join(repositoryRoot, 'plugin.json'), 'utf8'));
  const suffix = `${name} ${version}`;
  assert.equal(formatNotification('HTTP 404'), `HTTP 404 ${suffix}`);
  assert.equal(formatNotification('Saved ' + suffix), 'Saved ' + suffix);
  assert.equal(formatNotification('File <a> & b'), `File &lt;a&gt; &amp; b ${suffix}`);
  assert.match(source, /showHostMessage\(formatNotification\(message\), \.\.\.options\)/);
  assert.doesNotMatch(source, /\)\.showMessage\(/);
  const api = readFileSync(join(repositoryRoot, 'src', 'api.ts'), 'utf8');
  assert.equal(api.match(/msg: formatNotification\(msg\)/g)?.length, 2);
});
