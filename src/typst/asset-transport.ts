/**
 * Browser/Worker side of the packed asset transport.
 *
 * A production build may replace the raw `fonts/**` and `wasm/**` files with
 * gzip copies plus `asset-storage.json`. The logical Worker protocol is
 * unchanged: this module reconstructs the exact locked bytes (and verifies both
 * the transport digest and the reconstructed digest) before the client hands
 * them to the Worker.
 *
 * The compile-time constant is substituted by Vite (`define`). Source tests and
 * the development build never see a packed tree, so they resolve to `raw`.
 */
import {
  ASSET_STORAGE_FILE, AssetStorageError, findAssetStorageEntry, parseAssetStorage,
  type AssetStorage, type AssetStorageEntry, type AssetStorageLockEntry,
} from "./asset-storage.ts";
import { decodeBrotliTransport } from "./brotli-decoder.ts";

export type { AssetStorage, AssetStorageEntry, AssetStorageLockEntry } from "./asset-storage.ts";

declare const __TYPST_ASSET_STORAGE__: unknown;

export type AssetStorageMode = "packed" | "raw";

export type AssetFetchInit = Readonly<{
  signal?: AbortSignal;
  credentials?: RequestCredentials;
  cache?: RequestCache;
  redirect?: RequestRedirect;
  mode?: RequestMode;
  referrerPolicy?: ReferrerPolicy;
}>;

export type AssetFetchResponse = Readonly<{
  ok: boolean;
  status?: number;
  arrayBuffer(): Promise<ArrayBuffer>;
}>;

export type AssetFetcher = (url: string, init: AssetFetchInit) => Promise<AssetFetchResponse>;

export type DigestBytes = (bytes: ArrayBuffer) => Promise<string>;

/** Lazily fetches the Brotli decoder WASM for one decode call. */
export type BrotliWasmLoader = () => Promise<ArrayBuffer>;

/** `undefined` means "not built by Vite": treat the tree as raw. */
export function compiledAssetStorageMode(): AssetStorageMode | null {
  return typeof __TYPST_ASSET_STORAGE__ === "undefined"
    ? null
    : __TYPST_ASSET_STORAGE__ === "packed" || __TYPST_ASSET_STORAGE__ === "raw"
      ? __TYPST_ASSET_STORAGE__
      : null;
}

export function resolveAssetStorageMode(override?: unknown): AssetStorageMode {
  if (override === "packed" || override === "raw") return override;
  return compiledAssetStorageMode() ?? "raw";
}

/** Manifest URL for one asset base; the plugin version keeps stale caches out. */
export function assetStorageUrl(baseUrl: string, version: string): string {
  return `${new URL(ASSET_STORAGE_FILE, baseUrl).href}?v=${encodeURIComponent(version)}`;
}

export async function fetchAssetStorage(input: Readonly<{
  baseUrl: string;
  version: string;
  lock: readonly AssetStorageLockEntry[];
  fetcher: AssetFetcher;
  signal?: AbortSignal;
  cache?: RequestCache;
  referrerPolicy?: ReferrerPolicy;
  crossOrigin?: boolean;
}>): Promise<AssetStorage> {
  const url = assetStorageUrl(input.baseUrl, input.version);
  let response: AssetFetchResponse;
  try {
    response = await input.fetcher(url, {
      signal: input.signal,
      credentials: "same-origin",
      cache: input.cache ?? "force-cache",
      redirect: "error",
      ...(input.crossOrigin === true
        ? { mode: "cors" as const, referrerPolicy: input.referrerPolicy ?? "no-referrer" }
        : {}),
    });
  } catch (error) {
    throw new AssetStorageError(
      "storage-fetch-failed",
      `asset storage request failed: ${error instanceof Error ? error.message : String(error)}`,
    );
  }
  if (response.ok !== true) {
    const error = new AssetStorageError(
      "storage-http-status",
      `asset storage returned status ${typeof response.status === "number" ? response.status : "unknown"}`,
    );
    (error as { status?: number }).status = typeof response.status === "number" ? response.status : 0;
    throw error;
  }
  let text: string;
  try {
    text = new TextDecoder("utf-8", { fatal: true }).decode(await response.arrayBuffer());
  } catch (error) {
    throw new AssetStorageError("invalid-storage", `asset storage is not valid UTF-8: ${(error as Error).message}`);
  }
  return parseAssetStorage(text, input.lock);
}

export function assetStorageEntryFor(storage: AssetStorage, asset: AssetStorageLockEntry): AssetStorageEntry | undefined {
  return findAssetStorageEntry(storage, asset.path);
}

/**
 * Reconstruct one logical asset from its verified transport bytes.
 *
 * Order matters: the transport digest is checked before decompression, the
 * declared decode budget is enforced while streaming, and the reconstructed
 * digest is checked before the bytes can reach the Worker protocol.
 */
export async function decodeAssetTransport(
  transport: ArrayBuffer,
  entry: AssetStorageEntry,
  digest: DigestBytes,
  options: Readonly<{ brotliWasm?: BrotliWasmLoader }> = {},
): Promise<ArrayBuffer> {
  if (transport.byteLength !== entry.transport.size) {
    throw new AssetStorageError(
      "transport-size-mismatch",
      `packed transport for ${entry.path} has ${transport.byteLength} bytes, expected ${entry.transport.size}`,
    );
  }
  if (await digest(transport) !== entry.transport.sha256) {
    throw new AssetStorageError("transport-hash-mismatch", `packed transport for ${entry.path} does not match its digest`);
  }
  if (entry.transport.codec === "br") {
    if (options.brotliWasm === undefined) {
      throw new AssetStorageError("decode-unsupported", `packed asset ${entry.path} needs the Brotli decoder`);
    }
    let decoded: ArrayBuffer;
    try {
      decoded = await decodeBrotliTransport(transport, entry.rawSize, options.brotliWasm);
    } catch (error) {
      throw new AssetStorageError(
        error instanceof Error && "code" in error ? String((error as { code: unknown }).code) : "decode-failed",
        `cannot decode packed asset ${entry.path}: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
    if (await digest(decoded) !== entry.rawSha256) {
      throw new AssetStorageError("decode-hash-mismatch", `decoded asset ${entry.path} does not match the locked digest`);
    }
    return decoded;
  }
  if (typeof DecompressionStream !== "function") {
    throw new AssetStorageError("decode-unsupported", "packed assets require the DecompressionStream API");
  }
  const output = new ArrayBuffer(entry.rawSize);
  const view = new Uint8Array(output);
  let reader: ReadableStreamDefaultReader<Uint8Array>;
  try {
    reader = new Blob([transport]).stream().pipeThrough(new DecompressionStream("gzip")).getReader();
  } catch (error) {
    throw new AssetStorageError("decode-failed", `cannot open packed asset ${entry.path}: ${(error as Error).message}`);
  }
  let offset = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      if (value.byteLength > output.byteLength - offset) {
        throw new AssetStorageError("decode-overflow", `packed asset ${entry.path} exceeds its declared size`);
      }
      view.set(value, offset);
      offset += value.byteLength;
    }
  } catch (error) {
    await reader.cancel().catch(() => undefined);
    if (error instanceof AssetStorageError) throw error;
    throw new AssetStorageError("decode-failed", `cannot decode packed asset ${entry.path}: ${(error as Error).message}`);
  } finally {
    reader.releaseLock();
  }
  if (offset !== entry.rawSize) {
    throw new AssetStorageError(
      "decode-size-mismatch",
      `packed asset ${entry.path} decoded to ${offset} bytes, expected ${entry.rawSize}`,
    );
  }
  if (await digest(output) !== entry.rawSha256) {
    throw new AssetStorageError("decode-hash-mismatch", `decoded asset ${entry.path} does not match the locked digest`);
  }
  return output;
}
