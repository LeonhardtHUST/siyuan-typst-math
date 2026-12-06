import test from 'node:test';
import assert from 'node:assert/strict';
import { classifyModuleId, parseLockPackages, summarizeModules } from '../../scripts/publication/module-ledger.mjs';

test('module ids are classified without leaking paths', () => {
  assert.deepEqual(classifyModuleId('/repo/node_modules/@scope/pkg/dist/a.mjs'), { kind: 'package', name: '@scope/pkg' });
  assert.deepEqual(classifyModuleId('/repo/node_modules/plain/index.js'), { kind: 'package', name: 'plain' });
  assert.deepEqual(classifyModuleId('/repo/node_modules/@scope/pkg/node_modules/inner/x.js'), { kind: 'package', name: 'inner' });
  assert.deepEqual(classifyModuleId('/repo/src/index.ts'), { kind: 'workspace' });
  assert.deepEqual(classifyModuleId('\0vite/preload-helper'), { kind: 'generated' });
  assert.deepEqual(classifyModuleId(''), { kind: 'generated' });
  assert.deepEqual(classifyModuleId(null), { kind: 'generated' });
  // A path that merely mentions node_modules inside a package name is not a package root.
  assert.deepEqual(classifyModuleId('/repo/src/node_modules.md'), { kind: 'workspace' });
});

test('the ledger aggregates bytes per package and bucket, sorted and versioned', () => {
  const modules = {
    '/repo/src/a.ts': { renderedLength: 10 },
    '/repo/src/b.ts': { renderedLength: 5 },
    '/repo/node_modules/zeta/index.js': { renderedLength: 7 },
    '/repo/node_modules/@scope/alpha/index.js': { renderedLength: 3 },
    '/repo/node_modules/@scope/alpha/extra.js': { renderedLength: 2 },
    '\0virtual:thing': { renderedLength: 1 },
    '/repo/node_modules/nolen/x.js': {},
  };
  const summary = summarizeModules(modules, { versions: new Map([['zeta', '1.2.3']]) });
  assert.deepEqual(summary.workspace, { modules: 2, renderedBytes: 15 });
  assert.deepEqual(summary.generated, { modules: 1, renderedBytes: 1 });
  assert.deepEqual(summary.packages, [
    { name: '@scope/alpha', version: null, modules: 2, renderedBytes: 5 },
    { name: 'nolen', version: null, modules: 1, renderedBytes: 0 },
    { name: 'zeta', version: '1.2.3', modules: 1, renderedBytes: 7 },
  ]);
  // The summary must never carry an absolute path or a raw module id.
  const text = JSON.stringify(summary);
  assert.equal(text.includes('/repo'), false);
  assert.equal(text.includes('\0'), false);
});

test('the lock reader handles bun\'s own format, not strict JSON', () => {
  const lock = [
    '{',
    '  "lockfileVersion": 1,',
    '  "packages": {',
    '    "plain": ["plain@2.0.0", "", {}, "sha512-abc=="],',
    '    "@scope/pkg": ["@scope/pkg@0.6.1-rc3", "", { "dependencies": { "idb": "^7.1.1" }, "optionalPeers": ["x", "y"] }, "sha512-def=="],',
    '    "alias-dep": ["alias-dep@1.0.0", "", {}, "sha512-ghi=="],',
    '  }',
    '}',
  ].join('\n');
  const rows = parseLockPackages(lock);
  assert.equal(rows.size, 3);
  assert.deepEqual(rows.get('plain@2.0.0'), { name: 'plain', version: '2.0.0', integrity: 'sha512-abc==', resolved: 'plain' });
  // A nested `]` inside the dependency object must not stop the entry scan.
  assert.equal(rows.get('@scope/pkg@0.6.1-rc3')?.integrity, 'sha512-def==');
  assert.equal(rows.get('alias-dep@1.0.0')?.integrity, 'sha512-ghi==');
  assert.equal(parseLockPackages('not a lock').size, 0);
  assert.equal(parseLockPackages('{"packages": 1}').size, 0);
});
