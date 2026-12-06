// @ts-check
// E6-02: compare submitted evidence only, not its origin, package graph,
// license status, deployment, or eligibility for publication.

import { createHash } from 'node:crypto';
import { types } from 'node:util';
import { validateManifest } from '../verify-assets.mjs';

/** @typedef {{ path: string, size: number, sha256: string }} Member */
/** @typedef {'main-chunk' | 'worker-chunk' | 'main-worker-asset'} Stage */
/** @typedef {Member & { stage: Stage }} Output */
/** @typedef {'invalid' | 'unpassed' | 'duplicate' | 'missing' | 'drift'} FailureCode */
/** @typedef {{ ok: true, archiveSha256: string } | { ok: false, code: FailureCode }} Result */
/** @typedef {Record<string, unknown>} RecordData */

const MAIN_PATH = 'index.js';
const WORKER_PATH = 'typst-worker.mjs';
// The file count cannot exceed the ZIP parser's entry limit; the asset count
// uses the lock parser's limit. Sizes here are safe integers, not ZIP budgets.
const MAX_FILE_MEMBERS = 256;
const MAX_ASSETS = 512;
const MAX_NAME_BYTES = 0xffff; // ZIP filename length field, in UTF-8 bytes.
const utf8 = new TextEncoder();
const MAX_ASSET_LOCK_BYTES = 1024 * 1024;
// Preserve the BOM, if present, so JSON.parse rejects it just as loadManifest does.
const lockDecoder = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true });
const typedArrayPrototype = Object.getPrototypeOf(Uint8Array.prototype);

/** @param {unknown} value @returns {value is RecordData} */
function isRecord(value) {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return false;
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

/** @param {unknown} value @param {string} key @returns {unknown} */
function gateFlag(value, key) {
  if (!isRecord(value)) return undefined;
  const field = Object.getOwnPropertyDescriptor(value, key);
  return field?.enumerable && Object.hasOwn(field, 'value') ? field.value : undefined;
}

/** @param {unknown} root */
function isJsonData(root) {
  // Descriptor-only walk: no getters, toJSON, coercion, or inherited fields.
  // Use DFS enter/exit frames so cycles are rejected but shared subtrees work.
  /** @type {Array<{value: unknown, exit?: boolean}>} */
  const pending = [{ value: root }];
  const active = new WeakSet();
  const done = new WeakSet();
  for (let frame = pending.pop(); frame; frame = pending.pop()) {
    const { value, exit } = frame;
    if (value === null || typeof value === 'string' || typeof value === 'boolean') continue;
    if (typeof value === 'number' && Number.isFinite(value)) continue;
    if (typeof value !== 'object') return false;
    if (exit) {
      active.delete(value);
      done.add(value);
      continue;
    }
    if (active.has(value)) return false;
    if (done.has(value)) continue;
    active.add(value);
    pending.push({ value, exit: true });

    const array = Array.isArray(value);
    if (array ? Object.getPrototypeOf(value) !== Array.prototype : !isRecord(value)) return false;
    const keys = Reflect.ownKeys(value);
    if (array && keys.length !== value.length + 1) return false;
    for (const key of keys) {
      if (typeof key !== 'string') return false;
      if (array) {
        if (key === 'length') continue;
        const index = Number(key);
        if (!Number.isInteger(index) || index < 0 || index >= value.length || String(index) !== key) return false;
      }
      const field = Object.getOwnPropertyDescriptor(value, key);
      if (!field?.enumerable || !Object.hasOwn(field, 'value')) return false;
      pending.push({ value: field.value });
    }
  }
  return true;
}

/** @param {unknown} value @param {string[]} keys @returns {value is RecordData} */
function hasFields(value, keys) {
  return isRecord(value) && keys.every((key) => Object.hasOwn(value, key));
}

/** @param {unknown} value @returns {value is string} */
function isDigest(value) {
  return typeof value === 'string' && value.length === 64 && /^[0-9a-f]{64}$/.test(value);
}

/** @param {unknown} path @returns {path is string} */
function isRelativeFileName(path) {
  // Literal package-relative file names, not host paths or URLs. Require
  // well-formed Unicode; reject controls, backslashes, URI/Windows punctuation,
  // and empty or dot/space-terminated segments (including . and ..). Check NFC
  // after collision detection so a decomposed alias is classified as duplicate.
  return typeof path === 'string' && path.length <= MAX_NAME_BYTES && path.isWellFormed() &&
    !/[\u0000-\u001f\u007f-\u009f\\:"<>|?*#]/.test(path) &&
    path.split('/').every((part) => part !== '' && part !== '.' && part !== '..' && !/[. ]$/.test(part)) &&
    utf8.encode(path).length <= MAX_NAME_BYTES;
}

/** @param {RecordData} value */
function validMemberFields(value) {
  return isRelativeFileName(value.path) && typeof value.size === 'number' &&
    Number.isSafeInteger(value.size) && value.size >= 0 && isDigest(value.sha256);
}

/** @param {unknown} value @returns {value is Member} */
function isMember(value) {
  return hasFields(value, ['path', 'size', 'sha256']) && Object.keys(value).length === 3 && validMemberFields(value);
}

/** @param {unknown} value @returns {value is Output} */
function isOutput(value) {
  if (!hasFields(value, ['stage', 'path', 'size', 'sha256']) || Object.keys(value).length !== 4 ||
      !validMemberFields(value)) return false;
  switch (value.stage) {
    case 'main-chunk': return value.path === MAIN_PATH;
    case 'worker-chunk':
    case 'main-worker-asset': return value.path === WORKER_PATH;
    default: return false;
  }
}

/** @param {Member[]} rows */
function indexMembers(rows) {
  /** @type {Map<string, Member>} */
  const byPath = new Map();
  const folded = new Set();
  let duplicate = false;
  let nonCanonical = false;
  for (const row of rows) {
    const nfc = row.path.normalize('NFC');
    const key = nfc.toLowerCase().normalize('NFC');
    if (folded.has(key)) duplicate = true;
    if (row.path !== nfc) nonCanonical = true;
    folded.add(key);
    byPath.set(row.path, row);
  }
  return { byPath, duplicate, nonCanonical };
}

/** @param {FailureCode} code @returns {Result} */
function reject(code) {
  return { ok: false, code };
}

/**
 * Inputs must be parsed JSON or equivalent ordinary same-realm values; this
 * is not a sandbox for live JavaScript objects such as proxies. Capture and
 * member rows have exactly the specified fields. CI/release records may carry
 * JSON diagnostics; none are used as path evidence or returned.
 * Names are matched literally, without stripping any root or decoding escapes.
 * Only within-table duplicates use NFC and locale-independent lowercasing;
 * this checks file names, not directory topology or a release allowlist.
 *
 * Precedence: invalid gate flags, unpassed, invalid payload/row shape (including
 * a stage at the wrong path), duplicate, lone non-NFC spelling (invalid),
 * missing rows, drift. An unsuccessful gate need not contain candidate data.
 * The sizes and hashes join submitted rows; they are not re-measured here.
 * @param {unknown} capture
 * @param {unknown} ci
 * @param {unknown} release
 * @returns {Result}
 */
export function reconcile(capture, ci, release) {
  const pass = gateFlag(ci, 'pass');
  const ok = gateFlag(release, 'ok');
  if (typeof pass !== 'boolean' || typeof ok !== 'boolean') return reject('invalid');
  if (!pass || !ok) return reject('unpassed');

  if (!isJsonData(capture) || !isJsonData(ci) || !isJsonData(release) ||
      !hasFields(capture, ['schema', 'bunLock', 'assetLock', 'outputs', 'assetsBefore']) ||
      Object.keys(capture).length !== 5 || capture.schema !== 1 ||
      !isDigest(capture.bunLock) || !isDigest(capture.assetLock) ||
      !Array.isArray(capture.outputs) || !capture.outputs.every(isOutput) ||
      !Array.isArray(capture.assetsBefore) || capture.assetsBefore.length > MAX_ASSETS ||
      !capture.assetsBefore.every(isMember) ||
      !hasFields(ci, ['artifact', 'inputs']) ||
      !hasFields(ci.artifact, ['archive', 'entry', 'worker']) ||
      !hasFields(ci.inputs, ['bunLock', 'assetLock']) ||
      !isDigest(ci.artifact.archive) || !isDigest(ci.artifact.entry) || !isDigest(ci.artifact.worker) ||
      !isDigest(ci.inputs.bunLock) || !isDigest(ci.inputs.assetLock) ||
      !hasFields(release, ['archive']) || !hasFields(release.archive, ['sha256', 'fileMembers']) ||
      !isDigest(release.archive.sha256) || !Array.isArray(release.archive.fileMembers) ||
      release.archive.fileMembers.length > MAX_FILE_MEMBERS || !release.archive.fileMembers.every(isMember)) {
    return reject('invalid');
  }

  const outputs = new Set(capture.outputs.map((row) => row.stage));
  const archived = indexMembers(release.archive.fileMembers);
  const assets = indexMembers(capture.assetsBefore);
  if (outputs.size !== capture.outputs.length || archived.duplicate || assets.duplicate) return reject('duplicate');
  if (archived.nonCanonical || assets.nonCanonical) return reject('invalid');
  const observed = [...capture.outputs, ...capture.assetsBefore];
  if (outputs.size !== 3 || assets.byPath.size === 0 || observed.some((row) => !archived.byPath.has(row.path))) {
    return reject('missing');
  }

  if (capture.bunLock !== ci.inputs.bunLock || capture.assetLock !== ci.inputs.assetLock ||
      release.archive.sha256 !== ci.artifact.archive ||
      archived.byPath.get(MAIN_PATH)?.sha256 !== ci.artifact.entry ||
      archived.byPath.get(WORKER_PATH)?.sha256 !== ci.artifact.worker) return reject('drift');
  for (const row of observed) {
    // Both Worker stages must agree with this same literal archive entry.
    const entry = archived.byPath.get(row.path);
    if (entry?.size !== row.size || entry.sha256 !== row.sha256) return reject('drift');
  }
  return { ok: true, archiveSha256: release.archive.sha256 };
}

/** @param {unknown} input */
function snapshotAssetLock(input) {
  if (!types.isUint8Array(input)) return null;
  // Use the view's actual bounds, not shadowable instance properties. Reject
  // shared memory so concurrent writes cannot change the bytes during the copy.
  const length = Reflect.get(typedArrayPrototype, 'byteLength', input);
  if (length < 1 || length > MAX_ASSET_LOCK_BYTES ||
      types.isSharedArrayBuffer(Reflect.get(typedArrayPrototype, 'buffer', input))) return null;
  return new Uint8Array(input);
}

/**
 * No I/O: extends reconcile with a full declaration match against the SHA-256
 * of the exact supplied lock bytes. This does not establish trusted provenance,
 * acquire files, attest to complete ZIP contents, or grant legal clearance.
 *
 * A base rejection is returned unchanged, without inspecting the lock. Then
 * malformed lock bytes/schema and validator-rejected paths are invalid, only
 * aliases that collide after NFC normalization are duplicate, and a raw
 * byte-digest mismatch is drift. A lone non-NFC declared spelling is reported
 * missing, not invalid: matching is by literal path, and the base function
 * already proved every capture path is NFC and duplicate-free. For a bound
 * lock, missing declared paths take precedence over orphan capture paths or
 * same-path size/hash drift.
 * @param {unknown} capture
 * @param {unknown} ci
 * @param {unknown} release
 * @param {unknown} assetLockBytes Buffer or Uint8Array, 1 byte–1 MiB, strict UTF-8 JSON, not shared memory.
 * @returns {Result}
 */
export function reconcileWithAssetLock(capture, ci, release, assetLockBytes) {
  const base = reconcile(capture, ci, release);
  if (!base.ok) return base;

  // A base pass already checked these fields and matched both lock digests.
  const { assetLock, assetsBefore } = /** @type {{assetLock: string, assetsBefore: Member[]}} */ (capture);
  let bytes, declared;
  try {
    bytes = snapshotAssetLock(assetLockBytes);
    if (bytes === null) return reject('invalid');
    const { assets } = validateManifest(JSON.parse(lockDecoder.decode(bytes)));
    declared = indexMembers(assets);
  } catch {
    // Neither the parser nor the validator's diagnostics are safe to return.
    return reject('invalid');
  }
  if (declared.duplicate) return reject('duplicate');
  if (createHash('sha256').update(bytes).digest('hex') !== assetLock) return reject('drift');

  const captured = new Map(assetsBefore.map((row) => [row.path, row]));
  let drift = captured.size !== declared.byPath.size;
  for (const [path, expected] of declared.byPath) {
    const row = captured.get(path);
    if (row === undefined) return reject('missing');
    drift ||= row.size !== expected.size || row.sha256 !== expected.sha256;
  }
  return drift ? reject('drift') : base;
}
