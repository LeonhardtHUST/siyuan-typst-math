import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { verifyPublication, exitCodes } from '../../scripts/publication/verify-publication.mjs';
const bytes = Buffer.from('validated tarball');
const expected = { name: 'siyuan-typst-math', version: '0.1.10', commit: 'a'.repeat(40), integrity: `sha512-${createHash('sha512').update(bytes).digest('base64')}` };
const statement = { subject: [{ digest: { sha512: createHash('sha512').update(bytes).digest('hex') } }], predicate: { buildDefinition: { resolvedDependencies: [{ digest: { gitCommit: expected.commit } }] } } };
function registry({ absent = 0, fault = false, latest = expected.version, badBytes = false, badProvenance = false } = {}) {
  let probes = 0;
  return async (url, options) => {
    assert.equal(options.method, 'GET');
    let body;
    if (url.endsWith('/0.1.10')) {
      probes++;
      if (fault) throw new Error('simulated timeout');
      if (probes <= absent) return { status: 404 };
      body = { ...expected, dist: { integrity: expected.integrity, tarball: 'https://registry.npmjs.org/pkg.tgz' } };
    } else if (url.endsWith('.tgz')) return { status: 200, arrayBuffer: async () => badBytes ? Buffer.from('corrupt') : bytes };
    else if (url.includes('/attestations/')) body = { attestations: [{ predicateType: 'https://slsa.dev/provenance/v1', bundle: { dsseEnvelope: { payload: Buffer.from(JSON.stringify(badProvenance ? {} : statement)).toString('base64') } } }] };
    else body = { 'dist-tags': { latest } };
    return { status: 200, json: async () => body };
  };
}
const run = (options, attempts = 3) => verifyPublication(expected, { fetchImpl: registry(options), attempts, interval: 0, sleep: async () => {} });
test('registry propagation eventually verifies without publishing', async () => {
  const result = await run({ absent: 2 });
  assert.deepEqual(result.history.map((x) => x.status), ['temporarily-unavailable', 'temporarily-unavailable', 'verified']);
});
for (const [options, status] of [[{ absent: 9 }, 'temporarily-unavailable'], [{ fault: true }, 'query-failed'], [{ latest: '0.1.9' }, 'tag-mismatch'], [{ badBytes: true }, 'integrity-mismatch'], [{ badProvenance: true }, 'integrity-mismatch'], [{}, 'verified']]) {
  test(`classifies ${JSON.stringify(options)} as ${status}`, async () => {
    const result = await run(options);
    assert.equal(result.status, status);
    assert.equal(exitCodes[status] === 0, status === 'verified');
    if (status === 'integrity-mismatch') assert.equal(result.history.length, 1);
  });
}
test('rejects invalid receipt and retry budget', async () => {
  await assert.rejects(verifyPublication({}, { attempts: 0 }));
  await assert.rejects(verifyPublication({ ...expected, integrity: '' }));
});
test('recovers from HTTP 503 and retains query failure history', async () => {
  let first = true;
  const ok = registry();
  const result = await verifyPublication(expected, { attempts: 2, interval: 0, sleep: async () => {}, fetchImpl: (url, init) => {
    if (first) { first = false; return { status: 503 }; }
    return ok(url, init);
  } });
  assert.deepEqual(result.history.map((x) => x.status), ['query-failed', 'verified']);
});
test('receipt workflow stays read-only and uses independent acceptance', () => {
  const workflow = readFileSync(new URL('../../.github/workflows/verify-publication.yml', import.meta.url), 'utf8');
  assert.match(workflow, /contents: read/);
  assert.match(workflow, /actions: read/);
  assert.match(workflow, /verify-publication\.mjs/);
  assert.doesNotMatch(workflow, /npm publish|id-token|contents: write|continue-on-error/);
});
