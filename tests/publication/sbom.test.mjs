import test from 'node:test';
import assert from 'node:assert/strict';
import { assembleSbom } from '../../scripts/publication/sbom.mjs';

const ledger = {
  bunLock: 'a'.repeat(64),
  packages: [
    { name: 'zeta', version: '1.2.3', integrity: 'sha512-zzz', inLock: true },
    { name: '@scope/alpha', version: '0.1.0', integrity: 'sha512-aaa', inLock: true },
  ],
  stages: {
    'main-chunk': { packages: [] },
    'worker-chunk': { packages: [{ name: '@scope/alpha', version: '0.1.0', modules: 2, renderedBytes: 30 }, { name: 'zeta', version: '1.2.3', modules: 1, renderedBytes: 7 }] },
  },
};

test('packages are sorted, deduplicated and carry their rendered stages', () => {
  const sbom = assembleSbom({ ledger, manifests: { zeta: { license: 'MIT' }, '@scope/alpha': { license: 'Apache-2.0' } } });
  assert.equal(sbom.spdxVersion, 'SPDX-2.3');
  assert.deepEqual(sbom.packages.map((row) => row.name), ['@scope/alpha', 'zeta']);
  assert.deepEqual(sbom.packages.map((row) => row.licenseDeclared), ['Apache-2.0', 'MIT']);
  assert.deepEqual(sbom.packages[0].externalRefs[0].referenceLocator, 'pkg:npm/@scope/alpha@0.1.0?checksum=sha512-aaa');
  assert.match(sbom.packages[1].comment, /worker-chunk/);
  assert.equal(sbom.lockDigest, ledger.bunLock);
  assert.deepEqual(sbom.unresolved, []);
});

test('a package that does not resolve to the lock is reported, never silently accepted', () => {
  const drifted = {
    ...ledger,
    packages: [...ledger.packages, { name: 'ghost', version: null, integrity: null, inLock: false }],
  };
  const sbom = assembleSbom({ ledger: drifted });
  const ghost = sbom.packages.find((row) => row.name === 'ghost');
  assert.equal(ghost.versionInfo, null);
  assert.equal(ghost.licenseDeclared, 'NOASSERTION');
  assert.deepEqual(ghost.externalRefs, []);
  assert.equal(ghost.comment.includes('none'), true);
  assert.deepEqual(sbom.unresolved.map((row) => row.name), ['ghost']);
});

test('the document carries no local paths and rejects malformed ledgers', () => {
  const text = JSON.stringify(assembleSbom({ ledger }));
  assert.equal(text.includes('/root'), false);
  assert.equal(text.includes('node_modules'), false);
  assert.throws(() => assembleSbom({ ledger: null }), TypeError);
  assert.throws(() => assembleSbom({ ledger: { packages: null } }), TypeError);
});

test('the same capture always yields the same document', () => {
  const options = { ledger, manifests: { zeta: { license: 'MIT' } } };
  assert.deepEqual(assembleSbom(options), assembleSbom(options));
});
