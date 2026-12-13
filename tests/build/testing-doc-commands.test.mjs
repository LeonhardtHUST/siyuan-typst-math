import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

// `docs/TESTING.md` is the entry point people follow when they want to run
// something. A command that no longer exists costs the reader a failed run and a
// misleading conclusion ("the suite is broken") that has nothing to do with the
// code. This pins every command the document names to the tree it describes.

const repositoryRoot = fileURLToPath(new URL('../../', import.meta.url));
const pkg = JSON.parse(readFileSync(join(repositoryRoot, 'package.json'), 'utf8'));

// Documents that tell a reader how to run something. TESTING.md is the developer
// entry point; the shipped pages are what every marketplace visitor copies from.
const COMMAND_DOCUMENTS = ['docs/TESTING.md', 'MARKETPLACE.md', 'README.md', 'README.en.md'];
const documents = COMMAND_DOCUMENTS.map((relative) => ({
  relative,
  text: readFileSync(join(repositoryRoot, ...relative.split('/')), 'utf8'),
}));
const allText = documents.map((document) => document.text).join('\n');

const unique = (values) => [...new Set(values)].sort();

test('every script named in the command documents exists', () => {
  const missing = [];
  for (const { relative, text } of documents) {
    const scripts = unique([...text.matchAll(/\bnode\s+([A-Za-z0-9_./-]+\.mjs)\b/g)].map((match) => match[1]));
    for (const script of scripts) {
      if (!existsSync(join(repositoryRoot, ...script.split('/')))) missing.push(`${relative}: ${script}`);
    }
  }
  assert.deepEqual(missing, []);
});

test('every package script named in the command documents is declared', () => {
  const missing = [];
  for (const { relative, text } of documents) {
    const names = unique([...text.matchAll(/\bnode\s+--run\s+([A-Za-z0-9:_.-]+)/g)].map((match) => match[1]));
    for (const name of names) if (!(name in pkg.scripts)) missing.push(`${relative}: ${name}`);
  }
  assert.deepEqual(missing, []);
});

test('every test target named in the command documents resolves', () => {
  const missing = [];
  const targets = unique([...allText.matchAll(/\bnode\s+--test\s+"?([A-Za-z0-9_./*-]+)"?/g)].map((match) => match[1]));
  assert.ok(targets.length > 0);
  for (const target of targets) {
    if (target.includes('*')) {
      // A glob is checked at its fixed prefix: the directory it searches must exist.
      const prefix = target.slice(0, target.indexOf('*'));
      const directory = prefix.includes('/') ? prefix.slice(0, prefix.lastIndexOf('/')) : '.';
      if (!existsSync(join(repositoryRoot, ...directory.split('/')))) missing.push(target);
      continue;
    }
    if (!existsSync(join(repositoryRoot, ...target.split('/')))) missing.push(target);
  }
  assert.deepEqual(missing, []);
});

test('TESTING.md points readers at the one-command local verification', () => {
  const testing = documents.find((document) => document.relative === 'docs/TESTING.md').text;
  assert.equal(testing.includes('scripts/test/local-verify.mjs'), true);
  assert.equal(testing.includes('local-verify.json'), true);
  // And it must keep saying the two P0-only gates are not replaced by it.
  assert.equal(testing.includes('ci-p0.mjs'), true);
  assert.equal(testing.includes('engine-capability-gate.mjs'), true);
});

test('the full test instructions prepare locked inputs before discovery and cover real preset compilation', () => {
  const testing = documents.find((document) => document.relative === 'docs/TESTING.md').text;
  const setup = testing.split('node --test')[0];
  assert.match(setup, /bun install --frozen-lockfile\s+node scripts\/fetch-assets\.mjs/);
  const p0 = readFileSync(join(repositoryRoot, 'scripts/test/ci-p0.mjs'), 'utf8');
  assert.ok(p0.includes('scripts/test/presets-compile.mjs'));
  assert.ok(testing.includes('scripts/test/presets-compile.mjs'));
  const budget = /skipped\s*<=\s*(\d+)/.exec(p0)?.[1];
  assert.ok(budget && testing.includes(`最多允许跳过 ${budget} 项`));
});
