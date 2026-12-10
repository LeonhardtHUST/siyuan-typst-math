/**
 * Packed asset storage manifest (schema v1).
 *
 * The logical runtime asset set is still `scripts/assets-lock.json`: 25 files
 * whose exact bytes the Worker verifies. This manifest is only a *transport*
 * declaration: it maps a locked logical path to a compressed copy on disk.
 * Every entry replays the lock identity (`rawSize`/`rawSha256`) and pins the
 * transport bytes (`transport.size`/`transport.sha256`), so a decoder can fail
 * closed before touching the Worker protocol.
 *
 * The module is deliberately plain data + validation: it is imported by the
 * browser/Worker bundle, by the deterministic build step and by the release
 * gates, so it must not use platform APIs.
 */

export const ASSET_STORAGE_SCHEMA = 1;
export const ASSET_STORAGE_FILE = "asset-storage.json";
export const PACKED_ASSET_DIRECTORY = "packed-assets";
export const ASSET_STORAGE_CODECS = ["gzip", "br"] as const;
export const DEFAULT_ASSET_STORAGE_CODEC: AssetStorageCodec = "gzip";
export const PACKED_TRANSPORT_PATH_PATTERN = /^packed-assets\/[A-Za-z0-9._-]+\.(?:gz|br)\.bin$/;
export const MAX_STORAGE_ASSETS = 512;
export const MAX_STORAGE_ASSET_BYTES = 64 * 1024 * 1024;
export const MAX_STORAGE_TOTAL_BYTES = 512 * 1024 * 1024;
const sha256Pattern = /^[0-9a-f]{64}$/;

export type AssetStorageCodec = (typeof ASSET_STORAGE_CODECS)[number];

export type AssetStorageLockEntry = Readonly<{ path: string; size: number; sha256: string }>;

export type AssetTransport = Readonly<{
  /** Package-relative path of the compressed bytes. */
  path: string;
  codec: AssetStorageCodec;
  size: number;
  sha256: string;
}>;

export type AssetStorageEntry = Readonly<{
  /** Logical locked path, e.g. `fonts/NotoSerifCJKsc-Regular.otf`. */
  path: string;
  rawSize: number;
  rawSha256: string;
  transport: AssetTransport;
}>;

export type AssetStorage = Readonly<{
  schema: typeof ASSET_STORAGE_SCHEMA;
  assets: readonly AssetStorageEntry[];
}>;

export type { AssetStorageEntry as AssetStorageEntryType };

export class AssetStorageError extends Error {
  readonly code: string;

  constructor(code: string, message: string) {
    super(message);
    this.name = "AssetStorageError";
    this.code = code;
  }
}

function invalid(message: string): never {
  throw new AssetStorageError("invalid-storage", message);
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (value === null || typeof value !== "object" || Array.isArray(value)) return false;
  const prototype = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
}

function assertPlainObject(value: unknown, message: string): asserts value is Record<string, unknown> {
  if (!isPlainObject(value)) invalid(message);
}

function assertString(value: unknown, message: string): asserts value is string {
  if (typeof value !== "string") invalid(message);
}

function assertSha256(value: unknown, message: string): asserts value is string {
  if (typeof value !== "string" || !sha256Pattern.test(value)) invalid(message);
}

function hasExactKeys(value: Record<string, unknown>, keys: readonly string[]): boolean {
  const own = Object.keys(value);
  return own.length === keys.length && keys.every((key) => Object.prototype.hasOwnProperty.call(value, key));
}

export function transportPathFor(
  logicalPath: string,
  transportSha256: string,
  codec: AssetStorageCodec = DEFAULT_ASSET_STORAGE_CODEC,
): string {
  const flattened = logicalPath.split("/").join("--");
  const suffix = codec === "br" ? "br" : "gz";
  return `${PACKED_ASSET_DIRECTORY}/${flattened}.${transportSha256.slice(0, 16)}.${suffix}.bin`;
}

export function lockAssetIndex(lock: readonly AssetStorageLockEntry[]): ReadonlyMap<string, AssetStorageLockEntry> {
  const byPath = new Map<string, AssetStorageLockEntry>();
  for (const asset of lock) {
    if (byPath.has(asset.path)) invalid(`locked asset path is duplicated: ${asset.path}`);
    byPath.set(asset.path, asset);
  }
  return byPath;
}

/**
 * Validate and normalize a parsed `asset-storage.json` against the asset lock.
 * Rejects unknown keys, unknown/duplicated logical paths, identity drift from
 * the lock, unsafe transport paths, non-gzip codecs and impossible sizes.
 */
export function validateAssetStorage(value: unknown, lock: readonly AssetStorageLockEntry[]): AssetStorage {
  assertPlainObject(value, "asset storage must be a JSON object");
  if (!hasExactKeys(value, ["schema", "assets"])) {
    invalid("asset storage must carry exactly the schema and assets fields");
  }
  if (value.schema !== ASSET_STORAGE_SCHEMA) {
    invalid(`asset storage schema must be ${ASSET_STORAGE_SCHEMA}`);
  }
  if (!Array.isArray(value.assets) || value.assets.length === 0) {
    invalid("asset storage assets must be a non-empty array");
  }
  const entries: unknown[] = value.assets;
  if (entries.length > MAX_STORAGE_ASSETS) {
    invalid(`asset storage must not exceed ${MAX_STORAGE_ASSETS} entries`);
  }
  const locked = lockAssetIndex(lock);
  const seenPaths = new Set<string>();
  const seenTransports = new Set<string>();
  let totalTransportBytes = 0;
  const assets: AssetStorageEntry[] = [];
  entries.forEach((candidate, index) => {
    const label = `assets[${index}]`;
    assertPlainObject(candidate, `${label} must be an object`);
    if (!hasExactKeys(candidate, ["path", "rawSize", "rawSha256", "transport"])) {
      invalid(`${label} must carry exactly path, rawSize, rawSha256 and transport`);
    }
    assertString(candidate.path, `${label} path must be a string`);
    const path = candidate.path;
    const declared = locked.get(path);
    if (declared === undefined) invalid(`${label} path is not a locked asset: ${path}`);
    if (seenPaths.has(path)) invalid(`${label} path is duplicated: ${path}`);
    seenPaths.add(path);
    if (candidate.rawSize !== declared.size || candidate.rawSha256 !== declared.sha256) {
      invalid(`${label} raw identity does not match the asset lock: ${path}`);
    }
    assertPlainObject(candidate.transport, `${label} transport must be an object`);
    const transport = candidate.transport;
    if (!hasExactKeys(transport, ["path", "codec", "size", "sha256"])) {
      invalid(`${label} transport must carry exactly path, codec, size and sha256`);
    }
    assertString(transport.path, `${label} transport path must be a string`);
    if (!PACKED_TRANSPORT_PATH_PATTERN.test(transport.path)) {
      invalid(`${label} transport path is not a canonical packed asset name`);
    }
    const transportPath = transport.path;
    if (seenTransports.has(transportPath)) invalid(`${label} transport path is duplicated: ${transportPath}`);
    seenTransports.add(transportPath);
    if (!ASSET_STORAGE_CODECS.includes(transport.codec as AssetStorageCodec)) {
      invalid(`${label} transport codec must be one of ${ASSET_STORAGE_CODECS.join(", ")}`);
    }
    const transportSize = transport.size;
    if (typeof transportSize !== "number" || !Number.isSafeInteger(transportSize) || transportSize <= 0 || transportSize >= declared.size) {
      invalid(`${label} transport size must be a positive integer smaller than the raw asset`);
    }
    if (transportSize > MAX_STORAGE_ASSET_BYTES) invalid(`${label} transport size exceeds the per-asset budget`);
    assertSha256(transport.sha256, `${label} transport sha256 must be 64 lowercase hex characters`);
    const canonicalTransport = transportPathFor(path, transport.sha256, transport.codec as AssetStorageCodec);
    if (transportPath !== canonicalTransport) {
      invalid(`${label} transport path must be content addressed as ${canonicalTransport}`);
    }
    totalTransportBytes += transportSize;
    if (totalTransportBytes > MAX_STORAGE_TOTAL_BYTES) invalid("asset storage transport bytes exceed the total budget");
    assets.push(Object.freeze({
      path,
      rawSize: declared.size,
      rawSha256: declared.sha256,
      transport: Object.freeze({
        path: transportPath,
        codec: transport.codec as AssetStorageCodec,
        size: transportSize,
        sha256: transport.sha256,
      }),
    }));
  });
  return Object.freeze({ schema: ASSET_STORAGE_SCHEMA, assets: Object.freeze(assets) });
}

export function parseAssetStorage(text: string, lock: readonly AssetStorageLockEntry[]): AssetStorage {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch (error) {
    throw new AssetStorageError("invalid-storage", `asset storage is not valid JSON: ${(error as Error).message}`);
  }
  return validateAssetStorage(parsed, lock);
}

export function findAssetStorageEntry(storage: AssetStorage, logicalPath: string): AssetStorageEntry | undefined {
  return storage.assets.find((entry) => entry.path === logicalPath);
}

/** Canonical on-disk form: stable key order, two-space indent, trailing newline. */
export function serializeAssetStorage(storage: AssetStorage): string {
  return `${JSON.stringify(storage, null, 2)}\n`;
}
