import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { compareReleaseVersions } from './publication/release-evidence.mjs';

const file = new URL('../siyuan-target.json', import.meta.url);
const api = path => JSON.parse(execFileSync('gh', ['api', path], {encoding:'utf8'}));

export function resolveTarget(previous, get = api) {
  const patch = get('repos/LeonhardtHUST/siyuan-patch/releases/latest');
  const version = /^v(\d+\.\d+\.\d+)(?:-p\d+)?$/.exec(patch.tag_name)?.[1];
  const order = compareReleaseVersions(version, previous?.version ?? '0.0.0');
  if (patch.draft !== false || patch.prerelease !== false || order === null || order < 0)
    throw Error('Invalid or regressing siyuan-patch release');
  const stock = get('repos/siyuan-note/siyuan/releases/tags/v' + version);
  if (stock.draft !== false || stock.prerelease !== false || stock.tag_name !== 'v' + version)
    throw Error('Missing matching stable upstream release');
  const name = 'siyuan-' + version + '-linux.tar.gz';
  const asset = stock.assets.find(a => a.name === name && a.state === 'uploaded');
  const linuxSha256 = /^sha256:([a-f0-9]{64})$/.exec(asset?.digest)?.[1];
  if (!linuxSha256) throw Error('Missing official Linux archive digest');
  if (order === 0 && previous?.linuxSha256 !== linuxSha256)
    throw Error('Upstream archive changed under the same tag. Review manually.');
  return { version, linuxSha256 };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const previous = existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : null;
  const target = resolveTarget(previous);
  if (previous?.version !== target.version) writeFileSync(file, JSON.stringify(target, null, 2) + '\n');
  console.log('Stock SiYuan target v' + target.version);
}
