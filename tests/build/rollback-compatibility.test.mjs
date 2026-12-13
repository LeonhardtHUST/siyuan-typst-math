import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

// ROLLBACK-COMPATIBILITY.md answers "what happens to user data if the plugin is
// downgraded". Its conclusions rest on specific code facts; if those change and the
// document is not revisited, the document becomes a confident lie.

const repositoryRoot = fileURLToPath(new URL('../../', import.meta.url));
const storage = readFileSync(join(repositoryRoot, 'src', 'features', 'presets', 'storage.ts'), 'utf8');
const privateJson = readFileSync(join(repositoryRoot, 'src', 'features', 'resources', 'plugin-private-json.ts'), 'utf8');
const doc = readFileSync(join(repositoryRoot, 'docs', 'engineering', 'ROLLBACK-COMPATIBILITY.md'), 'utf8');

test('the preset schema version the document names is the one in code', () => {
  const version = /export const presetSchemaVersion = (\d+);/.exec(storage)?.[1];
  assert.ok(version, 'presetSchemaVersion must be declared');
  assert.equal(doc.includes(`presetSchemaVersion = ${version}`), true, 'the document names the current version');
});

test('the reader still refuses an unknown higher version', () => {
  assert.match(storage, /version > presetSchemaVersion/);
  assert.match(storage, /拒绝猜测/);
  assert.match(doc, /拒绝猜测/);
});

test('the private files the document lists are the files the code allows', () => {
  const names = [...privateJson.matchAll(/"(presets|packages|fonts|settings|snippet-preferences)\.json"/g)].map((match) => match[0]);
  const unique = [...new Set(names)].sort();
  assert.deepEqual(unique, ['"fonts.json"', '"packages.json"', '"presets.json"', '"settings.json"', '"snippet-preferences.json"']);
  for (const name of unique) assert.equal(doc.includes(name.replaceAll('"', '')), true, `the document must mention ${name}`);
});

test('only presets.json carries a schema version', () => {
  assert.match(storage, /version: presetSchemaVersion|version !== 4|presetSchemaVersion/);
  // The other stores parse shapes defensively instead of versioning them; the
  // document says so, and this pins that no version field appeared there.
  for (const file of ['src/features/fonts/imported-store.ts']) {
    const source = readFileSync(join(repositoryRoot, ...file.split('/')), 'utf8');
    assert.equal(/schemaVersion|version\s*:\s*\d/.test(source), false, `${file} must not gain a version field without updating the document`);
  }
});

test('the documented rollback pair and host scope match the recorded drill', () => {
  const drill = JSON.parse(readFileSync(join(repositoryRoot, 'docs/engineering/evidence/releases/0.1.13/host-upgrade-rollback.json'), 'utf8'));
  assert.ok(doc.includes(drill.artifact.version));
  assert.ok(doc.includes(drill.previousArtifact.version));
  assert.match(drill.environment.host, /Linux.*browser-desktop/);
  assert.match(doc, /Linux.*浏览器桌面端/);
  assert.doesNotMatch(doc, /手工删掉 `version`/);
});
