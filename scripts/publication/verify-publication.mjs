// Read-only registry acceptance. Never invokes npm publish or changes dist-tags.
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

export const exitCodes = { verified: 0, 'temporarily-unavailable': 3, 'query-failed': 4, 'tag-mismatch': 5, 'integrity-mismatch': 6 };
export async function verifyPublication(expected, {
  fetchImpl = globalThis.fetch, attempts = 120, interval,
  now = () => performance.now(), onAttempt = () => {},
  sleep = (ms) => new Promise((done) => setTimeout(done, ms)), timeout = 15000,
} = {}) {
  if (!Number.isInteger(attempts) || attempts < 1 || attempts > 120 || (interval !== undefined && (!Number.isFinite(interval) || interval < 0 || interval > 60000))) throw new Error('invalid retry budget');
  if (!/^(?:@[a-z0-9._-]+\/)?[a-z0-9._-]+$/.test(expected.name) || !/^\d+\.\d+\.\d+(?:-[\w.-]+)?$/.test(expected.version)
    || !/^[0-9a-f]{40}$/.test(expected.commit) || !/^sha512-[A-Za-z0-9+/]{86}==$/.test(expected.integrity)) throw new Error('invalid expected package identity or sha512 integrity');
  const history = [];
  const started = now();
  const remaining = () => Math.max(0, 30 * 60_000 - (now() - started));
  let verifiedTarball;
  const request = async (url, binary = false) => {
    const parsed = new URL(url);
    if (parsed.origin !== 'https://registry.npmjs.org') throw new Error('unexpected registry origin');
    const requestBudget = Math.ceil(Math.min(timeout, remaining()));
    if (requestBudget <= 0) throw new Error('registry verification deadline reached');
    const response = await fetchImpl(url, { method: 'GET', redirect: 'error', signal: AbortSignal.timeout(requestBudget), headers: { accept: 'application/json', 'cache-control': 'no-cache' } });
    if (response.status === 404) return null;
    if (response.status !== 200) throw new Error(`HTTP ${response.status} at ${parsed.pathname}`);
    return binary ? Buffer.from(await response.arrayBuffer()) : response.json();
  };
  const name = encodeURIComponent(expected.name);
  const registry = 'https://registry.npmjs.org';
  const pending = detail => ({ status: 'temporarily-unavailable', detail });
  const mismatch = detail => ({ status: 'integrity-mismatch', detail });
  async function probe() {
    const version = await request(`${registry}/${name}/${expected.version}`);
    if (!version) return pending('version is not visible');
    if (version.name !== expected.name || version.version !== expected.version || version.dist?.integrity !== expected.integrity) {
      return mismatch('registry identity/integrity differs from validated tarball');
    }

    // The receipt pins the bytes. Recheck metadata on every poll, but avoid
    // downloading the same large tarball while latest or provenance catches up.
    if (!verifiedTarball || verifiedTarball.url !== version.dist.tarball) {
      const bytes = await request(version.dist.tarball, true);
      if (!bytes) return pending('tarball is not visible');
      const hash = createHash('sha512').update(bytes).digest();
      if (`sha512-${hash.toString('base64')}` !== expected.integrity) return mismatch('downloaded tarball digest differs');
      verifiedTarball = { url: version.dist.tarball, sha512: hash.toString('hex') };
    }

    const metadata = await request(`${registry}/${name}`);
    if (!metadata) return pending('package metadata is not visible');
    const latest = metadata['dist-tags']?.latest;
    if (latest !== expected.version) return { status: 'tag-mismatch', detail: `latest=${JSON.stringify(latest)}` };

    const response = await request(`${registry}/-/npm/v1/attestations/${name}@${expected.version}`);
    if (!response) return pending('provenance is not visible');
    const provenance = response.attestations.filter(item => item.predicateType === 'https://slsa.dev/provenance/v1');
    if (!provenance.length) return pending('provenance is not visible');
    const matched = provenance.some(item => {
      const statement = JSON.parse(Buffer.from(item.bundle.dsseEnvelope.payload, 'base64').toString('utf8'));
      return statement.subject?.some(subject => subject.digest?.sha512 === verifiedTarball.sha512)
        && statement.predicate?.buildDefinition?.resolvedDependencies?.some(dep => dep.digest?.gitCommit === expected.commit);
    });
    if (!matched) return mismatch('provenance subject/commit mismatch');
    return { status: 'verified', detail: 'version, tarball bytes, latest and provenance subject/commit match (signature chain not independently verified)' };
  }

  for (let attempt = 1; attempt <= attempts; attempt++) {
    let observation;
    try { observation = await probe(); }
    catch (error) { observation = { status: 'query-failed', detail: error.message }; }
    const { status, detail } = observation;
    const entry = { attempt, status, detail, elapsedMs: Math.round(now() - started) };
    history.push(entry);
    onAttempt(entry);
    if (status === 'verified' || status === 'integrity-mismatch' || attempt === attempts) break;
    const delay = interval ?? Math.min(30_000, 5_000 * 2 ** Math.min(attempt - 1, 3));
    // Leave enough time for a complete request after sleeping.
    if (remaining() < delay + timeout) break;
    await sleep(delay);
    if (!remaining()) break;
  }
  return { schemaVersion: 1, name: expected.name, version: expected.version, status: history.at(-1).status, history };
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  try {
    const args = process.argv.slice(2);
    const options = {};
    for (let i = 0; i < args.length; i += 2) {
      if (!['--expected', '--report', '--attempts', '--interval'].includes(args[i]) || !args[i + 1]) throw new Error('usage: --expected receipt.json [--report report.json] [--attempts 120] [--interval milliseconds]');
      options[args[i]] = args[i + 1];
    }
    const result = await verifyPublication(JSON.parse(readFileSync(options['--expected'], 'utf8')), {
      attempts: options['--attempts'] && Number(options['--attempts']),
      interval: options['--interval'] && Number(options['--interval']),
      onAttempt: ({ attempt, elapsedMs, status, detail }) =>
        console.error(`[npm +${Math.floor(elapsedMs / 1000)}s] #${attempt} ${status}: ${detail}`),
    });
    const json = `${JSON.stringify(result, null, 2)}\n`;
    if (options['--report']) writeFileSync(options['--report'], json);
    process.stdout.write(json);
    process.exitCode = exitCodes[result.status];
  } catch (error) { console.error(error.message); process.exitCode = 2; }
}
