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
test('registry verification retries propagation but stops immediately on integrity failure or success', async () => {
  const absent = 'temporarily-unavailable';
  for (const [options, history] of [
    [{absent:2}, [absent, absent, 'verified']],
    [{absent:9}, Array(3).fill(absent)],
    [{fault:true}, Array(3).fill('query-failed')],
    [{latest:'0.1.9'}, Array(3).fill('tag-mismatch')],
    [{badBytes:true}, ['integrity-mismatch']],
    [{badProvenance:true}, ['integrity-mismatch']],
    [{}, ['verified']],
  ]) {
    const result = await run(options);
    const label = JSON.stringify(options);
    assert.deepEqual(result.history.map(x => x.status), history, label);
    assert.equal(result.status, history.at(-1), label);
    assert.equal(exitCodes[result.status] === 0, result.status === 'verified', label);
  }
});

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

function simulatedClock() {
  let elapsed = 0;
  const delays = [];
  return { now: () => elapsed, delays, sleep: async ms => { delays.push(ms); elapsed += ms; } };
}

test('version and tarball can propagate separately beyond the old ten-minute window', async () => {
  const clock = simulatedClock();
  const ok = registry();
  const events = [];
  const result = await verifyPublication(expected, {
    ...clock, onAttempt: entry => events.push(entry),
    fetchImpl(url, init) {
      if (clock.now() < 310_000 || (url.endsWith('.tgz') && clock.now() < 920_000)) return { status: 404 };
      return ok(url, init);
    },
  });
  assert.equal(result.status, 'verified');
  assert.deepEqual(clock.delays.slice(0, 5), [5000, 10000, 20000, 30000, 30000]);
  assert.ok(events.some(entry => entry.detail === 'tarball is not visible'));
  assert.deepEqual(events, result.history);
  assert.ok(events.at(-1).elapsedMs >= 920_000);
});

test('persistent 404s stop at the time budget and never count as success', async () => {
  const clock = simulatedClock();
  const result = await verifyPublication(expected, { ...clock, fetchImpl: registry({ absent: 1000 }) });
  assert.equal(result.status, 'temporarily-unavailable');
  assert.ok(clock.now() >= 1_770_000 && clock.now() <= 1_800_000);
  assert.equal(clock.delays.length, result.history.length - 1);
});

test('slow requests count towards the propagation deadline', async () => {
  const clock = simulatedClock();
  const result = await verifyPublication(expected, { ...clock, fetchImpl: async () => {
    await clock.sleep(15_000);
    throw new Error('timeout');
  } });
  assert.equal(result.status, 'query-failed');
  assert.ok(clock.now() <= 1_800_000);
  assert.ok(result.history.length < 45);
});

test('delayed latest and SLSA statements reuse only verified bytes', async () => {
  const ok = registry();
  let downloads = 0, versions = 0, statements = 0;
  const result = await verifyPublication(expected, { ...simulatedClock(), fetchImpl(url, init) {
    if (url.endsWith('/0.1.10')) versions++;
    if (url.endsWith('.tgz')) downloads++;
    if (url.endsWith('/siyuan-typst-math') && versions === 1) return registry({ latest: '0.1.9' })(url, init);
    if (url.includes('/attestations/') && ++statements === 1) return { status: 200, json: () => ({ attestations: [] }) };
    return ok(url, init);
  } });
  assert.deepEqual(result.history.map(x => x.status), ['tag-mismatch', 'temporarily-unavailable', 'verified']);
  assert.equal(downloads, 1);
  assert.equal(versions, 3);
});

test('a changed tarball URL requires a fresh digest check even during tag propagation', async () => {
  const ok = registry({ latest: '0.1.9' });
  let changed = false;
  const result = await verifyPublication(expected, { ...simulatedClock(), async fetchImpl(url, init) {
    if (url.endsWith('/new.tgz')) return registry({ badBytes: true })(url, init);
    const res = await ok(url, init);
    if (url.endsWith('/0.1.10') && changed) {
      const body = await res.json();
      body.dist.tarball = 'https://registry.npmjs.org/new.tgz';
      return { status: 200, json: () => body };
    }
    if (url.endsWith('.tgz')) changed = true;
    return res;
  } });
  assert.deepEqual(result.history.map(x => x.status), ['tag-mismatch', 'integrity-mismatch']);
});
