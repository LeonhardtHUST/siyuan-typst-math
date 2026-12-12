import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { dirname, join, resolve, sep } from 'node:path';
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
// Two kinds of reference cannot resolve inside a clone and are declared external:
// dependency sources under node_modules/ (installed, not committed) and sibling
// checkouts one level above the repository (a local WIP patch tree). Everything else
// must resolve, because a reader of the clone has no way to follow it.
const skippedTarget = (target) =>
  target.startsWith('http://') ||
  target.startsWith('https://') ||
  target.startsWith('mailto:') ||
  target.startsWith('file:///') ||
  target.startsWith('#') ||
  target.startsWith('<') ||
  target.startsWith('node_modules/') ||
  target.includes('node_modules/');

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

test('maintained documents link to files that exist, including nested engineering reports', () => {
  const directory = join(repositoryRoot, 'docs');
  const broken = [];
  for (const name of readdirSync(directory, { recursive: true })) {
    if (!name.endsWith('.md') || name.startsWith(join('engineering', 'evidence') + sep)) continue;
    const file = join(directory, name);
    for (const target of links(readFileSync(file, 'utf8'))) {
      if (skippedTarget(target)) continue;
      const path = decode(target);
      if (path.length === 0 || isScratch(path)) continue;
      const resolved = resolve(dirname(file), path);
      if (!resolved.startsWith(repositoryRoot)) continue; // external sibling checkout
      if (!existsSync(resolved)) broken.push(`${name} -> ${target}`);
    }
  }
  assert.deepEqual(broken, []);
});

test('documents that ship resolve against the package layout', () => {
  const shipped = ['README.md', 'README.en.md', 'MARKETPLACE.md', 'RELEASE_NOTES.md', 'CREDITS.md'];
  // Assets under public/ are fetched at build time and pinned in the lock, so a clone
  // must not be required to carry them; a lock entry is enough for a shipped doc link.
  const pinned = new Set(
    (JSON.parse(readFileSync(join(repositoryRoot, 'scripts', 'assets-lock.json'), 'utf8')).assets ?? []).map(
      (asset) => asset.path,
    ),
  );
  const broken = [];
  for (const name of shipped) {
    const text = readFileSync(join(repositoryRoot, name), 'utf8');
    for (const target of links(text)) {
      if (skippedTarget(target)) continue;
      const path = decode(target).replace(/^\.\//, '');
      if (path.length === 0 || isScratch(path)) continue;
      // README links must work from an installed ZIP. CREDITS also cites source records.
      const readme = name.startsWith('README');
      const rootEntry = shipped.includes(path) || ['LICENSE', 'icon.png', 'preview.png', 'plugin.json'].includes(path) || path.startsWith('asset/');
      const fromRoot = (!readme || rootEntry) && existsSync(join(repositoryRoot, path));
      const fromPublic = existsSync(join(repositoryRoot, 'public', path));
      const fromLock = !readme && path.startsWith('public/') && pinned.has(path.slice('public/'.length));
      if (!fromRoot && !fromPublic && !fromLock) broken.push(`${name} -> ${target}`);
    }
  }
  assert.deepEqual(broken, []);
});
