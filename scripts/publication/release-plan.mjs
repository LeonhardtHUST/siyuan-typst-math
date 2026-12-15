// Pure publication release planner.
//
// It never talks to GitHub/npm, never reads a project manifest, and never
// writes files. Callers pass manifests, the previous released version, the
// triggering event and the checked-in policy. Every invalid or unknown input
// fails closed: canPublish is false and reasonCodes names the problem.
//
// `planRelease` does not decide whether a remote tag/package already exists.
// classifyRemoteStatus and validateExistingTag are deliberately separate so a
// future workflow can combine them without this helper turning 404/401 into a
// publish decision.
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { validBaselineReview } from './readiness-checks.mjs';

export const TARGET_PACKAGE = 'siyuan-typst-math';
export const TARGET_REPOSITORY = 'LeonhardtHUST/siyuan-typst-math';
export const TARGET_REPOSITORY_URL = `https://github.com/${TARGET_REPOSITORY}`;

const MAIN_REF = 'refs/heads/master';
const EVENTS = new Set(['push', 'workflow_dispatch', 'pull_request']);
// Strict core version only: no "v" prefix, spaces, prerelease/build, leading zeros.
const SEMVER = /^(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)$/;
const SHA = /^(?:[0-9a-fA-F]{40}|[0-9a-fA-F]{64})$/;
const ZERO_SHA = /^(?:0{40}|0{64})$/;
const MAX_VERSION_LENGTH = 128;
const MAX_EVIDENCE_LENGTH = 256;

const isObject = (value) => typeof value === 'object' && value !== null && !Array.isArray(value);
const isNonEmptyString = (value) => typeof value === 'string' && value.length > 0;
const isPositiveInt = (value) => typeof value === 'number' && Number.isSafeInteger(value) && value > 0;
const isSha = (value) => typeof value === 'string' && SHA.test(value) && !ZERO_SHA.test(value);
const isAllZeroSha = (value) => typeof value === 'string' && ZERO_SHA.test(value);

function parseSemver(version) {
  if (typeof version !== 'string' || version.length > MAX_VERSION_LENGTH) return null;
  const match = SEMVER.exec(version);
  return match ? match.slice(1).map((part) => BigInt(part)) : null;
}

function compareSemver(left, right) {
  for (let index = 0; index < 3; index += 1) {
    if (left[index] < right[index]) return -1;
    if (left[index] > right[index]) return 1;
  }
  return 0;
}

function isTargetRepositoryUrl(value) {
  const url = isObject(value) ? value.url : value;
  if (typeof url !== 'string') return false;
  return (url.endsWith('.git') ? url.slice(0, -4) : url) === TARGET_REPOSITORY_URL;
}

function isBoundedRelativePath(value) {
  if (typeof value !== 'string' || value.length === 0 || value.length > MAX_EVIDENCE_LENGTH) return false;
  if (/[\u0000-\u001f\\:]/.test(value) || value.startsWith('/')) return false;
  return value.split('/').every((segment) =>
    segment.length > 0 && segment !== '.' && segment !== '..' && /^[A-Za-z0-9._-]+$/.test(segment));
}

// The policy gate is independent of the event: manual dispatch cannot bypass it.
function evaluatePolicy(policy, reviewRoot = 'docs/engineering/evidence/') {
  if (!isObject(policy)) return ['policy-missing'];
  const codes = [];
  if (policy.schemaVersion !== 1) codes.push('policy-schema-version-mismatch');
  if (policy.targetRepository !== TARGET_REPOSITORY) codes.push('policy-target-repository-mismatch');
  if (policy.packageName !== TARGET_PACKAGE) codes.push('policy-package-name-mismatch');
  if (!isPositiveInt(policy.requiredTasks)) codes.push('policy-required-tasks-invalid');
  else if (policy.requiredTasks !== 43) codes.push('policy-required-tasks-mismatch');
  if (!isPositiveInt(policy.acceptedTasks)) codes.push('policy-accepted-tasks-invalid');
  else {
    if (isPositiveInt(policy.requiredTasks) && policy.acceptedTasks > policy.requiredTasks) {
      codes.push('policy-accepted-exceeds-required');
    }
    // Signed plus explicitly exempted must cover the required set. The readiness
    // report uses the same arithmetic; two different definitions of "accepted" in
    // the same repository would let one gate pass while the other blocks forever.
    const exempted = Number.isInteger(policy.exemptedTasks) ? policy.exemptedTasks : 0;
    const recorded = policy.taskExemptions && typeof policy.taskExemptions === 'object'
      ? Object.keys(policy.taskExemptions).length
      : 0;
    if (exempted !== recorded) codes.push('policy-exemption-count-mismatch');
    if (policy.acceptedTasks + exempted !== policy.requiredTasks) codes.push('policy-tasks-incomplete');
  }
  if (policy.publicReleaseApproved !== true) codes.push('policy-release-not-approved');
  if (policy.trustedPublisherConfigured !== true) codes.push('policy-trusted-publisher-missing');
  if (!Array.isArray(policy.openObligations)) codes.push('policy-open-obligations-invalid');
  else if (policy.openObligations.length > 0) codes.push('policy-open-obligations');
  if (policy.baselineReviewEvidence === null || policy.baselineReviewEvidence === undefined) {
    codes.push('policy-baseline-evidence-missing');
  } else if (!isBoundedRelativePath(policy.baselineReviewEvidence) || !policy.baselineReviewEvidence.startsWith(reviewRoot)) {
    codes.push('policy-baseline-evidence-invalid');
  } else {
    // A pointer is not evidence: the named record must exist and must conclude pass.
    // Readiness uses the same predicate, so the two entry points agree.
    const reviewPath = new URL(`../../${policy.baselineReviewEvidence}`, import.meta.url);
    let review = null;
    try {
      review = JSON.parse(readFileSync(fileURLToPath(reviewPath), 'utf8'));
    } catch {
      review = null;
    }
    if (!validBaselineReview(review)) codes.push('policy-baseline-evidence-invalid');
  }
  return codes;
}

export function planRelease(options = {}) {
  const reviewRoot = options?.reviewRoot ?? 'docs/engineering/evidence/';
  const { packageManifest, pluginManifest, previousVersion, event, policy } =
    isObject(options) ? options : {};
  const reasonCodes = [];
  const add = (code) => {
    if (!reasonCodes.includes(code)) reasonCodes.push(code);
  };

  const pkg = isObject(packageManifest) ? packageManifest : null;
  const plugin = isObject(pluginManifest) ? pluginManifest : null;
  const ev = isObject(event) ? event : null;
  const pkgVersion = pkg ? parseSemver(pkg.version) : null;
  const pluginVersion = plugin ? parseSemver(plugin.version) : null;

  if (!pkg) add('package-manifest-missing');
  else {
    if (pkg.name !== TARGET_PACKAGE) add('package-name-mismatch');
    if (!isTargetRepositoryUrl(pkg.repository)) add('package-repository-mismatch');
    if (!pkgVersion) add('invalid-version');
  }
  if (!plugin) add('plugin-manifest-missing');
  else {
    if (plugin.name !== TARGET_PACKAGE) add('plugin-name-mismatch');
    if (!isTargetRepositoryUrl(plugin.url)) add('plugin-url-mismatch');
    if (!pluginVersion) add('invalid-version');
  }
  if (pkgVersion && pluginVersion && pkg.version !== plugin.version) add('manifest-version-mismatch');
  const current = pkgVersion && pluginVersion && pkg.version === plugin.version ? pkgVersion : null;

  let eventName = null;
  if (!ev) add('event-missing');
  else {
    if (EVENTS.has(ev.name)) eventName = ev.name;
    else add('unknown-event');
    if (ev.repository !== TARGET_REPOSITORY) add('repository-mismatch');
    if (!isSha(ev.sha)) add('invalid-sha');
    if (ev.name === 'push') {
      if (ev.ref !== MAIN_REF) add('invalid-ref');
      if (!isSha(ev.before) && !isAllZeroSha(ev.before)) add('invalid-before');
    } else if (ev.name === 'workflow_dispatch' && ev.ref !== MAIN_REF) {
      add('invalid-ref');
    }
    if (ev.name === 'workflow_dispatch') {
      if (ev.requestedPublish !== undefined && typeof ev.requestedPublish !== 'boolean') {
        add('invalid-manual-flag');
      }
      if (ev.requestedTag !== undefined && typeof ev.requestedTag !== 'string') {
        add('invalid-manual-tag');
      }
    }
  }

  let baseVersion = null;
  let previousResolved = false;
  // Manual retry is caller-owned: the caller passes the parent version of the
  // release commit. This helper never invents a previous version and never
  // forces an unchanged version to publish.
  if (previousVersion === undefined) add('missing-previous-version');
  else if (previousVersion === null) {
    const initialPush = ev && ev.name === 'push' && ev.ref === MAIN_REF && isAllZeroSha(ev.before);
    if (initialPush) previousResolved = true;
    else add('initial-requires-zero-before');
  } else {
    baseVersion = parseSemver(previousVersion);
    if (baseVersion) previousResolved = true;
    else add('invalid-previous-version');
  }

  let versionChanged = false;
  if (current && previousResolved) {
    if (baseVersion) {
      const comparison = compareSemver(current, baseVersion);
      if (comparison > 0) versionChanged = true;
      else add(comparison === 0 ? 'version-unchanged' : 'version-regression');
    } else versionChanged = true; // initial version
  }

  // The tag is the release candidate tag; PRs and invalid manifests have none.
  const tag = current && (eventName === 'push' || eventName === 'workflow_dispatch')
    ? `v${pkg.version}`
    : null;

  if (eventName === 'workflow_dispatch') {
    if (ev.requestedPublish !== true) add('manual-publish-not-requested');
    if (ev.requestedTag !== tag) add('manual-tag-mismatch');
  }
  if (eventName === 'pull_request') add('pull-request-never-publishes');

  for (const code of evaluatePolicy(policy, reviewRoot)) add(code);

  const manifestsOk = Boolean(
    pkg && plugin && pkgVersion && pluginVersion && pkg.name === TARGET_PACKAGE &&
    plugin.name === TARGET_PACKAGE && pkg.version === plugin.version &&
    isTargetRepositoryUrl(pkg.repository) && isTargetRepositoryUrl(plugin.url),
  );
  const eventOk = Boolean(
    ev && eventName && ev.repository === TARGET_REPOSITORY && isSha(ev.sha) &&
    (eventName !== 'push' || (ev.ref === MAIN_REF && (isSha(ev.before) || isAllZeroSha(ev.before)))) &&
    (eventName !== 'workflow_dispatch' || ev.ref === MAIN_REF),
  );
  const shouldValidate = manifestsOk && eventOk && previousResolved;
  const canPublish = shouldValidate && versionChanged &&
    (eventName === 'push' || eventName === 'workflow_dispatch') && reasonCodes.length === 0;

  return { shouldValidate, versionChanged, canPublish, tag, reasonCodes };
}

// HTTP status is not a publish decision: only a definitive 200/404 is mapped.
// Auth failures, rate limits, conflicts, redirects, 0 and NaN must throw.
export function classifyRemoteStatus(status) {
  if (status === 200) return 'present';
  if (status === 404) return 'absent';
  throw new Error(`remote status ${String(status)} is not a definitive release state`);
}

// Identity check only: the same version's tag may not be re-pointed. This does
// not decide whether a release is already published; the caller combines it
// with classifyRemoteStatus.
export function validateExistingTag({ tag, expectedTag, targetCommit, expectedCommit } = {}) {
  if (!isNonEmptyString(tag) || !isNonEmptyString(expectedTag)) {
    throw new TypeError('tag and expectedTag must be non-empty strings');
  }
  if (!isNonEmptyString(targetCommit) || !isNonEmptyString(expectedCommit)) {
    throw new TypeError('targetCommit and expectedCommit must be non-empty strings');
  }
  if (tag !== expectedTag) {
    throw new Error(`existing tag ${JSON.stringify(tag)} does not match expected ${JSON.stringify(expectedTag)}`);
  }
  if (targetCommit !== expectedCommit) {
    throw new Error('existing tag points at a different commit');
  }
  return true;
}

const USAGE = [
  'usage: node scripts/publication/release-plan.mjs --input <plan-input.json>',
  '',
  'Reads one JSON object {packageManifest, pluginManifest, previousVersion, event, policy}',
  'and prints the plan result. It never writes files and never calls the network.',
].join('\n');

function runCli(argv) {
  const args = Array.isArray(argv) ? argv : [];
  if (args.includes('--help') || args.includes('-h')) {
    process.stdout.write(`${USAGE}\n`);
    return;
  }
  if (args.length !== 2 || args[0] !== '--input') {
    process.stderr.write(`error: expected exactly --input <path>\n${USAGE}\n`);
    process.exitCode = 2;
    return;
  }
  let input;
  try {
    input = JSON.parse(readFileSync(args[1], 'utf8'));
  } catch (error) {
    process.stderr.write(`error: cannot read plan input: ${error.message}\n`);
    process.exitCode = 2;
    return;
  }
  process.stdout.write(`${JSON.stringify(planRelease(input), null, 2)}\n`);
}

function isDirectInvocation() {
  if (!process.argv[1]) return false;
  try {
    return pathToFileURL(resolve(process.argv[1])).href === import.meta.url;
  } catch {
    return false;
  }
}

if (isDirectInvocation()) runCli(process.argv.slice(2));
