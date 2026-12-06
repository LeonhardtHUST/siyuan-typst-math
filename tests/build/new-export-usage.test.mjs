import test from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { hasCode } from './source-assertions.mjs';

// A freshly added export that nothing imports is a trap: it looks like an
// integrated entry point, so a later reader wires behaviour to it believing it is
// already in use. This pins the two modules added for the numbered-image and
// preset-backup features: each export must be referenced outside its own file.

const repositoryRoot = fileURLToPath(new URL('../../', import.meta.url));
const watched = ['src/features/formula-export/numbered-svg.ts', 'src/features/presets/backup.ts'];

const files = (directory) => readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
  const absolute = join(directory, entry.name);
  if (entry.isDirectory()) return entry.name === 'node_modules' ? [] : files(absolute);
  return entry.name.endsWith('.ts') ? [absolute] : [];
});

// Consumers may be other sources *or* the tests that pin a boundary constant, so
// both trees count; what must not happen is an export nobody consumes at all.
const sources = [...files(join(repositoryRoot, 'src')), ...files(join(repositoryRoot, 'tests'))];
const texts = new Map(sources.map((file) => [file, readFileSync(file, 'utf8')]));

test('every export of the new modules is used somewhere else', () => {
  const unused = [];
  for (const relative of watched) {
    const absolute = join(repositoryRoot, ...relative.split('/'));
    assert.ok(statSync(absolute).isFile(), `${relative} must exist`);
    const own = texts.get(absolute) ?? '';
    for (const match of own.matchAll(/^export (?:async )?(?:function|const) ([A-Za-z0-9_]+)/gm)) {
      const name = match[1];
      const declaration = new RegExp(`^export (?:async )?(?:function|const) ${name}\\b`, 'm');
      const usedElsewhere = [...texts.entries()].some(([file, text]) =>
        file !== absolute ? hasCode(text, name) : declaration.test(text) && text.split(name).length > 2);
      if (!usedElsewhere) unused.push(`${relative}: ${name}`);
    }
  }
  assert.deepEqual(unused, []);
});
