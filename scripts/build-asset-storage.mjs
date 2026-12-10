// Deterministic packed-asset layout for the production release tree.
//
// Input:  a built dist directory that still contains the 25 locked raw assets.
// Output: dist/packed-assets/*.gz.bin plus dist/asset-storage.json, with the
//         raw copies removed (packed mode) or the packed leftovers removed
//         (raw mode). Every transport is replayed from disk and compared with
//         the locked bytes before the raw copy is deleted.
//
// This module is imported by vite.config.ts so the release ZIP is produced from
// the same tree the gate inspects. It never downloads anything.
import { createHash } from "node:crypto";
import { lstat, mkdir, readFile, readdir, rm, rmdir, unlink, writeFile } from "node:fs/promises";
import { isAbsolute, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import {
  brotliCompressSync, brotliDecompressSync, constants, gzipSync, gunzipSync,
} from "node:zlib";

import {
  ASSET_STORAGE_FILE, PACKED_ASSET_DIRECTORY, serializeAssetStorage, transportPathFor,
  validateAssetStorage,
} from "../src/typst/asset-storage.ts";
import { DEFAULT_MANIFEST, loadManifest, readAssetStorage, verifyAssetStorage, verifyAssets } from "./verify-assets.mjs";

export const STORAGE_MODES = ["packed", "raw"];
export const CODEC_MODES = ["auto", "gzip", "br"];
export const GZIP_LEVEL = 9;
/** Quality 11 is the smallest Brotli preset; results are cached per raw digest. */
export const BROTLI_QUALITY = 11;
const decoderWasmRelative = "vendor/brotli-dec.wasm";
const decoderWasmSource = "node_modules/brotli-dec-wasm/pkg/brotli_dec_wasm_bg.wasm";

export class AssetStorageBuildError extends Error {
  constructor(message) {
    super(message);
    this.name = "AssetStorageBuildError";
  }
}

const sha256 = (bytes) => createHash("sha256").update(bytes).digest("hex");

export function normalizeStorageMode(value) {
  if (value === undefined || value === null || value === "") return "packed";
  if (value === "packed" || value === "raw") return value;
  throw new AssetStorageBuildError(`unknown asset storage mode ${JSON.stringify(value)}; use packed or raw`);
}

export function normalizeCodecMode(value) {
  if (value === undefined || value === null || value === "") return "auto";
  if (value === "auto" || value === "gzip" || value === "br") return value;
  throw new AssetStorageBuildError(`unknown asset codec mode ${JSON.stringify(value)}; use auto, gzip or br`);
}

function brotliParams(rawSize) {
  return { params: {
    [constants.BROTLI_PARAM_QUALITY]: BROTLI_QUALITY,
    [constants.BROTLI_PARAM_SIZE_HINT]: rawSize,
  } };
}

async function compressBrotli(raw, rawSha256, cacheDir) {
  const cached = join(cacheDir, `${rawSha256}.br-q${BROTLI_QUALITY}.bin`);
  try {
    const bytes = await readFile(cached);
    if (brotliDecompressSync(bytes, { maxOutputLength: raw.length }).equals(raw)) return bytes;
  } catch (error) {
    if (error.code !== "ENOENT") {
      // A corrupt cache entry is simply replaced; the raw digest is authoritative.
      await rm(cached, { force: true });
    }
  }
  const bytes = brotliCompressSync(raw, brotliParams(raw.length));
  await mkdir(cacheDir, { recursive: true });
  await writeFile(cached, bytes, { mode: 0o644 });
  return bytes;
}

const isInside = (root, candidate) => {
  const rel = relative(root, candidate);
  return rel.length > 0 && !rel.startsWith("..") && !isAbsolute(rel);
};

async function removeIfPresent(path) {
  try {
    await rm(path, { recursive: true, force: true });
  } catch (error) {
    throw new AssetStorageBuildError(`cannot remove ${path}: ${error.code ?? error.message}`);
  }
}

/**
 * Apply the storage layout to a built dist tree.
 * @param {{ distDir: string, mode?: string, lockManifestPath?: string, log?: (line: string) => void }} options
 * @returns {Promise<{mode: string, packedAssets: number, rawAssets: number, rawBytes: number, transportBytes: number, savedBytes: number, manifestPath: string|null, elapsedMs: number}>}
 */
export async function applyAssetStorageLayout(options) {
  const started = Date.now();
  const mode = normalizeStorageMode(options.mode);
  const codecMode = normalizeCodecMode(options.codec);
  const distDir = resolve(options.distDir);
  const repoRoot = fileURLToPath(new URL("../", import.meta.url));
  const cacheDir = resolve(options.cacheDir ?? join(repoRoot, "node_modules", ".cache", "typst-asset-codec"));
  const log = options.log ?? (() => undefined);
  const distInfo = await lstat(distDir).catch((error) => {
    if (error.code === "ENOENT") throw new AssetStorageBuildError(`dist directory does not exist: ${distDir}`);
    throw error;
  });
  if (!distInfo.isDirectory() || distInfo.isSymbolicLink()) {
    throw new AssetStorageBuildError(`dist directory must be a real directory: ${distDir}`);
  }
  const lock = await loadManifest(options.lockManifestPath ?? DEFAULT_MANIFEST);
  const verification = await verifyAssets({ root: distDir, manifest: lock });
  if (!verification.ok) {
    throw new AssetStorageBuildError(
      `dist does not contain the exact locked raw assets: ${JSON.stringify(verification.failures.slice(0, 6))}`,
    );
  }

  const storagePath = join(distDir, ASSET_STORAGE_FILE);
  const packedDir = join(distDir, PACKED_ASSET_DIRECTORY);
  const decoderWasmPath = join(distDir, ...decoderWasmRelative.split("/"));
  await removeIfPresent(packedDir);
  await removeIfPresent(storagePath);
  await removeIfPresent(decoderWasmPath);

  if (mode === "raw") {
    const result = {
      mode,
      codec: null,
      packedAssets: 0,
      rawAssets: lock.assets.length,
      rawBytes: lock.assets.reduce((sum, asset) => sum + asset.size, 0),
      transportBytes: 0,
      savedBytes: 0,
      codecs: { gzip: 0, br: 0 },
      manifestPath: null,
      elapsedMs: Date.now() - started,
    };
    log(`[asset-storage] raw layout: ${result.rawAssets} assets, ${result.rawBytes} bytes`);
    return result;
  }

  await mkdir(packedDir, { recursive: true });
  const entries = [];
  let rawBytes = 0;
  let transportBytes = 0;
  let packedAssets = 0;
  const codecs = { gzip: 0, br: 0 };
  for (const asset of lock.assets) {
    rawBytes += asset.size;
    const rawPath = join(distDir, ...asset.path.split("/"));
    const raw = await readFile(rawPath);
    if (raw.byteLength !== asset.size || sha256(raw) !== asset.sha256) {
      throw new AssetStorageBuildError(`raw asset changed while packing: ${asset.path}`);
    }
    const gzip = gzipSync(raw, { level: GZIP_LEVEL });
    let codec = "gzip";
    let transport = gzip;
    if (codecMode !== "gzip") {
      const brotli = await compressBrotli(raw, asset.sha256, cacheDir);
      if (codecMode === "br" || brotli.byteLength < gzip.byteLength) {
        codec = "br";
        transport = brotli;
      }
    }
    if (transport.byteLength === 0 || transport.byteLength >= asset.size) {
      // Keep a non-compressible asset raw; the manifest covers a subset.
      log(`[asset-storage] keep raw (incompressible): ${asset.path}`);
      continue;
    }
    const transportSha256 = sha256(transport);
    const transportPath = transportPathFor(asset.path, transportSha256, codec);
    const absolute = join(distDir, ...transportPath.split("/"));
    if (!isInside(distDir, absolute)) throw new AssetStorageBuildError(`transport path escaped dist: ${transportPath}`);
    const decoded = codec === "br"
      ? brotliDecompressSync(transport, { maxOutputLength: asset.size })
      : gunzipSync(transport, { maxOutputLength: asset.size });
    if (decoded.byteLength !== asset.size || sha256(decoded) !== asset.sha256) {
      throw new AssetStorageBuildError(`packed transport does not replay the locked bytes: ${asset.path}`);
    }
    await writeFile(absolute, transport, { flag: "wx", mode: 0o644 });
    entries.push({
      path: asset.path,
      rawSize: asset.size,
      rawSha256: asset.sha256,
      transport: { path: transportPath, codec, size: transport.byteLength, sha256: transportSha256 },
    });
    transportBytes += transport.byteLength;
    packedAssets += 1;
    codecs[codec] += 1;
  }
  if (entries.length === 0) throw new AssetStorageBuildError("no locked asset could be packed");
  const storage = validateAssetStorage({ schema: 1, assets: entries }, lock.assets);
  await writeFile(storagePath, serializeAssetStorage(storage), { mode: 0o644 });

  let decoderWasm = null;
  if (codecs.br > 0) {
    const source = join(repoRoot, decoderWasmSource);
    const bytes = await readFile(source).catch((error) => {
      throw new AssetStorageBuildError(`cannot read the Brotli decoder WASM at ${source}: ${error.code ?? error.message}`);
    });
    await mkdir(join(distDir, "vendor"), { recursive: true });
    await writeFile(decoderWasmPath, bytes, { mode: 0o644 });
    decoderWasm = { path: decoderWasmRelative, size: bytes.byteLength, sha256: sha256(bytes) };
  }

  for (const entry of storage.assets) {
    await unlink(join(distDir, ...entry.path.split("/")));
  }
  for (const directory of ["fonts", "wasm"]) {
    const absolute = join(distDir, directory);
    const remaining = await readdir(absolute).catch((error) => {
      if (error.code === "ENOENT") return null;
      throw error;
    });
    // A non-compressible asset legitimately stays raw, so only drop the now
    // empty directory. Anything unexpected is caught by the replay below.
    if (remaining !== null && remaining.length === 0) await rmdir(absolute);
  }

  // Independent replay from the final tree: transports must decode to the
  // locked bytes and no raw duplicate may remain.
  const replayed = await verifyAssetStorage({ root: distDir, manifest: lock, storage });
  if (!replayed.ok) {
    throw new AssetStorageBuildError(`packed layout does not replay the lock: ${JSON.stringify(replayed.failures.slice(0, 6))}`);
  }
  const stored = await readAssetStorage(distDir);
  if (stored === null) throw new AssetStorageBuildError("asset-storage.json was not written");

  const result = {
    mode,
    codec: codecMode,
    packedAssets,
    rawAssets: lock.assets.length - packedAssets,
    rawBytes,
    transportBytes,
    savedBytes: rawBytes - transportBytes,
    codecs,
    decoderWasm,
    manifestPath: storagePath,
    elapsedMs: Date.now() - started,
  };
  log(`[asset-storage] packed layout (${codecMode}): ${result.packedAssets}/${lock.assets.length} assets, ${rawBytes} -> ${transportBytes} bytes (${result.savedBytes} saved; gzip ${codecs.gzip}, br ${codecs.br}) in ${result.elapsedMs}ms`);
  return result;
}

const invokedPath = process.argv[1] === undefined ? "" : resolve(process.argv[1]);
if (invokedPath === fileURLToPath(new URL(import.meta.url))) {
  const args = process.argv.slice(2);
  const value = (name) => {
    const index = args.indexOf(`--${name}`);
    return index >= 0 ? args[index + 1] : undefined;
  };
  try {
    const distDir = value("dist");
    if (distDir === undefined) throw new AssetStorageBuildError("usage: node scripts/build-asset-storage.mjs --dist <dir> [--mode packed|raw] [--codec auto|gzip|br] [--lock <file>]");
    const result = await applyAssetStorageLayout({
      distDir,
      mode: value("mode"),
      codec: value("codec"),
      lockManifestPath: value("lock"),
      log: (line) => console.log(line),
    });
    console.log(JSON.stringify(result));
  } catch (error) {
    console.error(`[asset-storage] ${error instanceof Error ? error.message : String(error)}`);
    process.exitCode = 1;
  }
}
