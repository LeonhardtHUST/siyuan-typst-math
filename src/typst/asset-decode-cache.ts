/**
 * Content-addressed cache for decoded runtime assets, plus the concurrency
 * limiter that fills it.
 *
 * The plugin ships 25 runtime assets (56,614,470 raw bytes, ~35 MB gzipped).
 * Every Worker client decodes the same bytes during initialisation, so decoded
 * `ArrayBuffer`s can be shared across clients as long as they are keyed by the
 * locked raw digest (`rawSha256` in `scripts/assets-lock.json`). The cache is a
 * bounded retention policy over those buffers: it holds them by reference
 * (never copies) and evicts least-recently-used entries until the byte budget
 * is respected.
 *
 * `mapWithConcurrency` is the matching admission helper for decode fan-out:
 * at most `limit` jobs in flight, results in input order, fail-closed on the
 * first error.
 *
 * The module is deliberately platform-free (no DOM, no `fetch`, no timers): the
 * browser bundle, the Worker side and the Node test runner all import it.
 */

const sha256Pattern = /^[0-9a-f]{64}$/;

export type DecodedAssetCacheStats = Readonly<{
  entries: number;
  bytes: number;
  hits: number;
  misses: number;
  evictions: number;
}>;

export type DecodedAssetCache = Readonly<{
  /** Returns the retained buffer, or `undefined` on a miss. Refreshes recency. */
  get(sha256: string): ArrayBuffer | undefined;
  /** Retains `bytes` under `sha256`, replacing a previous entry for that key. */
  set(sha256: string, bytes: ArrayBuffer): void;
  /** Presence check; does not refresh recency and does not count a hit. */
  has(sha256: string): boolean;
  /** Drops every entry and the byte accounting; cumulative counters survive. */
  clear(): void;
  /** Fresh read-only snapshot; never a live view of the cache. */
  stats(): DecodedAssetCacheStats;
}>;

function assertSha256Key(sha256: unknown): asserts sha256 is string {
  if (typeof sha256 !== "string" || !sha256Pattern.test(sha256)) {
    throw new TypeError("decoded asset cache keys must be 64 lowercase hexadecimal SHA-256 characters");
  }
}

function readMaxBytes(options: unknown): number {
  if (options === null || typeof options !== "object") {
    throw new TypeError("decoded asset cache options must be an object carrying a positive maxBytes");
  }
  const maxBytes = (options as { maxBytes?: unknown }).maxBytes;
  if (typeof maxBytes !== "number" || !Number.isSafeInteger(maxBytes) || maxBytes <= 0) {
    throw new TypeError(`decoded asset cache maxBytes must be a positive integer, received ${String(maxBytes)}`);
  }
  return maxBytes;
}

type CacheEntry = Readonly<{ buffer: ArrayBuffer; size: number }>;

/**
 * Creates a bounded LRU cache keyed by content digest.
 *
 * `byteLength === 0` on a lookup is treated as a detached buffer: the entry is
 * removed and the lookup counts as a miss. A decoded asset larger than
 * `maxBytes` can never fit the budget, so it is refused instead of evicting
 * everything else.
 */
export function createDecodedAssetCache(options: { maxBytes: number }): DecodedAssetCache {
  const maxBytes = readMaxBytes(options);
  const entries = new Map<string, CacheEntry>();
  let totalBytes = 0;
  let hits = 0;
  let misses = 0;
  let evictions = 0;

  function evictUntilWithinBudget(): void {
    while (totalBytes > maxBytes) {
      const oldest = entries.keys().next();
      if (oldest.done === true) return;
      const victim = entries.get(oldest.value);
      if (victim === undefined) {
        entries.delete(oldest.value);
        continue;
      }
      entries.delete(oldest.value);
      totalBytes -= victim.size;
      evictions += 1;
    }
  }

  return Object.freeze({
    get(sha256: string): ArrayBuffer | undefined {
      assertSha256Key(sha256);
      const entry = entries.get(sha256);
      if (entry === undefined) {
        misses += 1;
        return undefined;
      }
      // a detached buffer reports 0 bytes; it can never be handed out again
      if (entry.buffer.byteLength === 0) {
        entries.delete(sha256);
        totalBytes -= entry.size;
        misses += 1;
        return undefined;
      }
      entries.delete(sha256);
      entries.set(sha256, entry);
      hits += 1;
      return entry.buffer;
    },

    set(sha256: string, bytes: ArrayBuffer): void {
      assertSha256Key(sha256);
      if (!(bytes instanceof ArrayBuffer)) {
        throw new TypeError("decoded asset cache values must be an ArrayBuffer");
      }
      const size = bytes.byteLength;
      const previous = entries.get(sha256);
      if (previous !== undefined) {
        entries.delete(sha256);
        totalBytes -= previous.size;
      }
      // Refuse what cannot fit: keeping stale bytes for the same digest would
      // silently serve content the caller just superseded.
      if (size > maxBytes) return;
      entries.set(sha256, { buffer: bytes, size });
      totalBytes += size;
      evictUntilWithinBudget();
    },

    has(sha256: string): boolean {
      assertSha256Key(sha256);
      return entries.has(sha256);
    },

    clear(): void {
      entries.clear();
      totalBytes = 0;
    },

    stats(): DecodedAssetCacheStats {
      return Object.freeze({ entries: entries.size, bytes: totalBytes, hits, misses, evictions });
    },
  });
}

/**
 * Maps `items` with at most `limit` worker calls in flight.
 *
 * Results keep input order. When a worker rejects (sync throw or rejected
 * promise) no further item is started, the already-running calls are allowed to
 * settle, and the map rejects with that first error. `limit` is capped at
 * `items.length`; the input array is never modified.
 */
export async function mapWithConcurrency<T, R>(
  items: readonly T[],
  limit: number,
  worker: (item: T, index: number) => Promise<R>,
): Promise<R[]> {
  if (!Array.isArray(items)) {
    throw new TypeError("mapWithConcurrency items must be an array");
  }
  if (typeof limit !== "number" || !Number.isSafeInteger(limit) || limit <= 0) {
    throw new TypeError(`mapWithConcurrency limit must be a positive integer, received ${String(limit)}`);
  }
  if (typeof worker !== "function") {
    throw new TypeError("mapWithConcurrency worker must be a function");
  }
  const total = items.length;
  if (total === 0) return [];

  const width = Math.min(limit, total);
  const results = new Array<R>(total);
  let cursor = 0;
  const failure: { failed: boolean; error: unknown } = { failed: false, error: undefined };

  const drain = async (): Promise<void> => {
    for (;;) {
      if (failure.failed) return;
      const index = cursor;
      if (index >= total) return;
      cursor = index + 1;
      let value: R;
      try {
        value = await worker(items[index], index);
      } catch (error) {
        if (!failure.failed) {
          failure.failed = true;
          failure.error = error;
        }
        return;
      }
      results[index] = value;
    }
  };

  await Promise.all(Array.from({ length: width }, () => drain()));

  if (failure.failed) throw failure.error;
  return results;
}
