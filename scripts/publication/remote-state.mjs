// Query whether a release already exists on GitHub and npm.
//
// Every HTTP result goes through classifyRemoteStatus from release-plan.mjs,
// so only a definitive 200 (present) or 404 (absent) is accepted. Auth errors,
// rate limits, redirects and server errors throw instead of being read as
// "absent": a network failure must never turn into a publish decision.
//
// queryRemoteState takes the fetch implementation as an argument, so unit
// tests run entirely offline. The CLI uses the platform fetch and never writes
// files.
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { classifyRemoteStatus } from './release-plan.mjs';

export const GITHUB_API_ORIGIN = 'https://api.github.com';
export const NPM_REGISTRY_ORIGIN = 'https://registry.npmjs.org';

const REPOSITORY_PATTERN = /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/;
const PACKAGE_NAME_PATTERN = /^(?:@[a-z0-9][a-z0-9._-]*\/)?[a-z0-9][a-z0-9._-]*$/;
const VERSION_PATTERN =
  /^(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)(?:-[0-9A-Za-z](?:[0-9A-Za-z.-]*[0-9A-Za-z])?)?(?:\+[0-9A-Za-z](?:[0-9A-Za-z.-]*[0-9A-Za-z])?)?$/;
const TAG_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/;

class RemoteStateError extends Error {
  constructor(message) {
    super(message);
    this.name = 'RemoteStateError';
  }
}

function assertNonEmptyString(value, label) {
  if (typeof value !== 'string' || value.length === 0) {
    throw new TypeError(`${label} must be a non-empty string`);
  }
  return value;
}

function assertPattern(value, pattern, label) {
  assertNonEmptyString(value, label);
  if (!pattern.test(value)) {
    throw new TypeError(`${label} has an invalid format: ${JSON.stringify(value)}`);
  }
  return value;
}

// Scoped names are encoded as @scope%2fname, the form the npm registry uses.
function encodePackageName(packageName) {
  return packageName.startsWith('@') ? packageName.replace('/', '%2f') : encodeURIComponent(packageName);
}

async function queryStatus(fetchImpl, url, label) {
  let response;
  try {
    response = await fetchImpl(url, {
      method: 'GET',
      redirect: 'error',
      headers: {
        accept: 'application/vnd.github+json, application/json',
        'user-agent': 'siyuan-typst-plugin-release-check',
        'x-github-api-version': '2022-11-28',
      },
    });
  } catch (error) {
    throw new RemoteStateError(
      `cannot query ${label}: ${error instanceof Error ? error.message : String(error)}`,
    );
  }
  if (typeof response !== 'object' || response === null || typeof response.status !== 'number') {
    throw new RemoteStateError(`cannot query ${label}: the fetch implementation returned no HTTP status`);
  }
  return classifyRemoteStatus(response.status);
}

export async function queryRemoteState({ fetch: fetchImpl, repository, packageName, version, tag } = {}) {
  if (typeof fetchImpl !== 'function') {
    throw new TypeError('fetch must be a function');
  }
  assertPattern(repository, REPOSITORY_PATTERN, 'repository');
  assertPattern(packageName, PACKAGE_NAME_PATTERN, 'packageName');
  assertPattern(version, VERSION_PATTERN, 'version');
  assertPattern(tag, TAG_PATTERN, 'tag');

  // The three probes are sequential on purpose: the first failure aborts the
  // whole check instead of reporting a partially known remote state.
  const githubRelease = await queryStatus(
    fetchImpl,
    `${GITHUB_API_ORIGIN}/repos/${repository}/releases/tags/${encodeURIComponent(tag)}`,
    `GitHub release ${tag}`,
  );
  const githubTag = await queryStatus(
    fetchImpl,
    `${GITHUB_API_ORIGIN}/repos/${repository}/git/ref/tags/${encodeURIComponent(tag)}`,
    `GitHub tag ${tag}`,
  );
  const npmVersion = await queryStatus(
    fetchImpl,
    `${NPM_REGISTRY_ORIGIN}/${encodePackageName(packageName)}/${encodeURIComponent(version)}`,
    `npm version ${packageName}@${version}`,
  );
  return { githubRelease, githubTag, npmVersion };
}

const USAGE = [
  'usage: node scripts/publication/remote-state.mjs --repository <owner/repo>',
  '       --package <name> --version <semver> --tag <tag>',
  '',
  'Prints the remote release state as JSON. Exits 1 when any GitHub release,',
  'GitHub tag or npm version already exists, or when a query fails; a present',
  'release is never overwritten. GITHUB_TOKEN, when set, authenticates the',
  'GitHub API reads.',
].join('\n');

function parseArguments(argv) {
  const options = { repository: null, packageName: null, version: null, tag: null, help: false };
  for (let index = 0; index < argv.length; index += 1) {
    const argument = argv[index];
    if (argument === '--help' || argument === '-h') {
      options.help = true;
      continue;
    }
    if (
      argument === '--repository' ||
      argument === '--package' ||
      argument === '--version' ||
      argument === '--tag'
    ) {
      const value = argv[index + 1];
      if (value === undefined || value.length === 0 || value.startsWith('--')) {
        throw new RemoteStateError(`${argument} requires a value`);
      }
      if (argument === '--repository') options.repository = value;
      else if (argument === '--package') options.packageName = value;
      else if (argument === '--version') options.version = value;
      else options.tag = value;
      index += 1;
      continue;
    }
    throw new RemoteStateError(`unknown argument: ${argument}`);
  }
  if (options.help) return options;
  if (options.repository === null || options.packageName === null || options.version === null || options.tag === null) {
    throw new RemoteStateError('expected --repository, --package, --version and --tag');
  }
  return options;
}

// The GitHub token is only ever attached to requests whose origin is exactly
// the GitHub API; npm registry and any other host receive no credential.
export function fetchWithGitHubToken(token, baseFetch = globalThis.fetch) {
  if (typeof token !== 'string' || token.length === 0) return baseFetch;
  return (url, init = {}) => {
    let origin = null;
    try {
      origin = new URL(String(url)).origin;
    } catch {
      origin = null;
    }
    if (origin !== GITHUB_API_ORIGIN) return baseFetch(url, init);
    return baseFetch(url, {
      ...init,
      headers: { ...(init.headers ?? {}), authorization: `Bearer ${token}` },
    });
  };
}

async function runCli(argv) {
  let options;
  try {
    options = parseArguments(argv);
  } catch (error) {
    process.stderr.write(`error: ${error.message}\n${USAGE}\n`);
    return 2;
  }
  if (options.help) {
    process.stdout.write(`${USAGE}\n`);
    return 0;
  }
  try {
    const state = await queryRemoteState({
      fetch: fetchWithGitHubToken(process.env.GITHUB_TOKEN),
      repository: options.repository,
      packageName: options.packageName,
      version: options.version,
      tag: options.tag,
    });
    process.stdout.write(`${JSON.stringify(state, null, 2)}\n`);
    const present = Object.entries(state).filter(([, status]) => status === 'present');
    if (present.length > 0) {
      process.stderr.write(
        `error: ${present.map(([key]) => key).join(', ')} already exists; refusing to overwrite it\n`,
      );
      return 1;
    }
    return 0;
  } catch (error) {
    process.stderr.write(`error: ${error instanceof Error ? error.message : String(error)}\n`);
    return 1;
  }
}

const invokedPath = process.argv[1] === undefined ? '' : resolve(process.argv[1]);
if (invokedPath.length > 0 && invokedPath === resolve(fileURLToPath(import.meta.url))) {
  runCli(process.argv.slice(2)).then(
    (exitCode) => {
      process.exitCode = exitCode;
    },
    (error) => {
      process.stderr.write(`error: ${error instanceof Error ? error.message : String(error)}\n`);
      process.exitCode = 1;
    },
  );
}

export { RemoteStateError, parseArguments, USAGE };
