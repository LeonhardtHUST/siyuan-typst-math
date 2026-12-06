import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

// Evidence is only usable if the reader can reach it. Historical reports under
// `docs/engineering/evidence/**` are frozen records and are deliberately not
// scanned: several of them point at scratch directories that were intentionally
// wiped, and rewriting past receipts is not allowed. This covers the documents
// that are actively maintained plus the files that ship.
//
// Shipped root documents are linked for the *package* layout, where `dist` merges
// the repository root with `public/`; a link such as `./licenses/x.txt` resolves
// there but not in the repository. Those documents are therefore checked against
// the merged view.

const repositoryRoot = fileURLToPath(new URL('../../', import.meta.url));
const skippedTarget = (target) =>
  target.startsWith('http://') ||
  target.startsWith('https://') ||
  target.startsWith('mailto:') ||
  target.startsWith('#') ||
  target.startsWith('<');

const links = (text) => [...text.matchAll(/\[[^\]]*\]\(([^)\s]+)\)/g)].map((match) => match[1]);
const decode = (target) => {
  const withoutAnchor = target.split('#')[0];
  try {
    return decodeURIComponent(withoutAnchor);
  } catch {
    return withoutAnchor;
  }
};
const isScratch = (path) => path === 'tmp' || path.startsWith('tmp/') || path.includes('/tmp/');

test('actively maintained engineering and license documents link to files that exist', () => {
  const directories = [join(repositoryRoot, 'docs', 'engineering'), join(repositoryRoot, 'docs', 'licenses')];
  const broken = [];
  for (const directory of directories) {
    for (const name of readdirSync(directory)) {
      if (!name.endsWith('.md')) continue;
      const file = join(directory, name);
      for (const target of links(readFileSync(file, 'utf8'))) {
        if (skippedTarget(target)) continue;
        const path = decode(target);
        if (path.length === 0 || isScratch(path)) continue;
        if (!existsSync(resolve(dirname(file), path))) broken.push(`${name} -> ${target}`);
      }
    }
  }
  assert.deepEqual(broken, []);
});

test('documents that ship resolve against the package layout', () => {
  const shipped = ['README.md', 'README_zh_CN.md', 'MARKETPLACE.md', 'RELEASE_NOTES.md', 'CREDITS.md'];
  const broken = [];
  for (const name of shipped) {
    const text = readFileSync(join(repositoryRoot, name), 'utf8');
    for (const target of links(text)) {
      if (skippedTarget(target)) continue;
      const path = decode(target).replace(/^\.\//, '');
      if (path.length === 0 || isScratch(path)) continue;
      // `dist` is the repository root with `public/` merged in.
      const fromRoot = existsSync(join(repositoryRoot, path));
      const fromPublic = existsSync(join(repositoryRoot, 'public', path));
      if (!fromRoot && !fromPublic) broken.push(`${name} -> ${target}`);
    }
  }
  assert.deepEqual(broken, []);
});
