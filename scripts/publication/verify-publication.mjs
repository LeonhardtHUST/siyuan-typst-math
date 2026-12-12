// Read-only registry acceptance. Never invokes npm publish or changes dist-tags.
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

export const exitCodes = { verified: 0, 'temporarily-unavailable': 3, 'query-failed': 4, 'tag-mismatch': 5, 'integrity-mismatch': 6 };
const digest = (bytes, algorithm = 'sha512') => createHash(algorithm).update(bytes).digest('base64');
export async function verifyPublication(expected, {
  fetchImpl = globalThis.fetch, attempts = 60, interval = 10000,
  sleep = (ms) => new Promise((done) => setTimeout(done, ms)), timeout = 15000,
} = {}) {
  if (!Number.isInteger(attempts) || attempts < 1 || attempts > 120 || !Number.isFinite(interval) || interval < 0 || interval > 60000) throw new Error('invalid retry budget');
  if (!/^(?:@[a-z0-9._-]+\/)?[a-z0-9._-]+$/.test(expected.name) || !/^\d+\.\d+\.\d+(?:-[\w.-]+)?$/.test(expected.version)
    || !/^[0-9a-f]{40}$/.test(expected.commit) || !/^sha512-[A-Za-z0-9+/]{86}==$/.test(expected.integrity)) throw new Error('invalid expected package identity or sha512 integrity');
  const history = [];
  const request = async (url, binary = false) => {
    const parsed = new URL(url);
    if (parsed.origin !== 'https://registry.npmjs.org') throw new Error('unexpected registry origin');
    const response = await fetchImpl(url, { method: 'GET', redirect: 'error', signal: AbortSignal.timeout(timeout), headers: { accept: 'application/json', 'cache-control': 'no-cache' } });
    if (response.status === 404) return null;
    if (response.status !== 200) throw new Error(`HTTP ${response.status} at ${parsed.pathname}`);
    return binary ? Buffer.from(await response.arrayBuffer()) : response.json();
  };
  const name = encodeURIComponent(expected.name);
  for (let attempt = 1; attempt <= attempts; attempt++) {
    let status, detail;
    try {
      const version = await request(`https://registry.npmjs.org/${name}/${expected.version}`);
      if (!version) { status = 'temporarily-unavailable'; detail = 'version is not visible'; }
      else {
        if (version.name !== expected.name || version.version !== expected.version || version.dist?.integrity !== expected.integrity) {
          status = 'integrity-mismatch'; detail = 'registry identity/integrity differs from validated tarball';
        } else {
          const bytes = await request(version.dist.tarball, true);
          if (!bytes) { status = 'temporarily-unavailable'; detail = 'tarball is not visible'; }
          else if (`sha512-${digest(bytes)}` !== expected.integrity) { status = 'integrity-mismatch'; detail = 'downloaded tarball digest differs'; }
          else {
            const metadata = await request(`https://registry.npmjs.org/${name}`);
            if (!metadata) { status = 'temporarily-unavailable'; detail = 'package metadata is not visible'; }
            else if (metadata['dist-tags']?.latest !== expected.version) { status = 'tag-mismatch'; detail = `latest=${JSON.stringify(metadata['dist-tags']?.latest)}`; }
            else {
              const attestations = await request(`https://registry.npmjs.org/-/npm/v1/attestations/${name}@${expected.version}`);
              if (!attestations) { status = 'temporarily-unavailable'; detail = 'provenance is not visible'; }
              else {
                const provenance = attestations.attestations?.filter((item) => item.predicateType === 'https://slsa.dev/provenance/v1') ?? [];
                const statements = provenance.map((item) => JSON.parse(Buffer.from(item.bundle.dsseEnvelope.payload, 'base64').toString('utf8')));
                const tarHash = createHash('sha512').update(bytes).digest('hex');
                const matched = statements.some((statement) => statement.subject?.some((subject) => subject.digest?.sha512 === tarHash)
                  && statement.predicate?.buildDefinition?.resolvedDependencies?.some((dependency) => dependency.digest?.gitCommit === expected.commit));
                status = matched ? 'verified' : 'integrity-mismatch';
                detail = matched ? 'version, tarball bytes, latest and provenance subject/commit match (signature chain not independently verified)' : 'provenance subject/commit mismatch';
              }
            }
          }
        }
      }
    } catch (error) { status = 'query-failed'; detail = error.message; }
    history.push({ attempt, status, detail });
    if (status === 'verified' || status === 'integrity-mismatch' || attempt === attempts) return { schemaVersion: 1, name: expected.name, version: expected.version, status, history };
    await sleep(interval);
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  try {
    const args = process.argv.slice(2);
    const options = {};
    for (let i = 0; i < args.length; i += 2) {
      if (!['--expected', '--report', '--attempts', '--interval'].includes(args[i]) || !args[i + 1]) throw new Error('usage: --expected receipt.json [--report report.json] [--attempts 60] [--interval 10000]');
      options[args[i]] = args[i + 1];
    }
    const result = await verifyPublication(JSON.parse(readFileSync(options['--expected'], 'utf8')), {
      attempts: Number(options['--attempts'] ?? 60), interval: Number(options['--interval'] ?? 10000),
    });
    const json = `${JSON.stringify(result, null, 2)}\n`;
    if (options['--report']) writeFileSync(options['--report'], json);
    process.stdout.write(json);
    process.exitCode = exitCodes[result.status];
  } catch (error) { console.error(error.message); process.exitCode = 2; }
}
