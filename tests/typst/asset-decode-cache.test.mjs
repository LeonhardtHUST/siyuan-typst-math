import assert from "node:assert/strict";
import test from "node:test";

import { createDecodedAssetCache, mapWithConcurrency } from "../../src/typst/asset-decode-cache.ts";

const sha = (seed) => seed.toString(16).padStart(64, "0");
const bufferOf = (size, fill) => {
  const buffer = new ArrayBuffer(size);
  new Uint8Array(buffer).fill(fill);
  return buffer;
};
const tick = () => new Promise((resolve) => setImmediate(resolve));
const deferred = () => {
  let resolve;
  let reject;
  const promise = new Promise((yes, no) => {
    resolve = yes;
    reject = no;
  });
  return { promise, resolve, reject };
};

test("hits return the retained buffer and refresh LRU order", () => {
  const cache = createDecodedAssetCache({ maxBytes: 24 });
  const a = bufferOf(8, 0xaa);
  const b = bufferOf(8, 0xbb);
  const c = bufferOf(8, 0xcc);
  cache.set(sha(1), a);
  cache.set(sha(2), b);
  cache.set(sha(3), c);
  assert.equal(cache.get(sha(1)), a, "the exact ArrayBuffer is retained, not a copy");
  assert.deepEqual(cache.stats(), { entries: 3, bytes: 24, hits: 1, misses: 0, evictions: 0 });
  // sha(2) is now the least recently used entry
  cache.set(sha(4), bufferOf(8, 0xdd));
  assert.equal(cache.has(sha(2)), false);
  assert.equal(cache.has(sha(1)), true);
  assert.equal(cache.has(sha(3)), true);
  assert.deepEqual(cache.stats(), { entries: 3, bytes: 24, hits: 1, misses: 0, evictions: 1 });
  assert.equal(cache.get(sha(2)), undefined);
  assert.deepEqual(cache.stats(), { entries: 3, bytes: 24, hits: 1, misses: 1, evictions: 1 });
  // recency order after get(sha(1)): sha(3), sha(1), sha(4); sha(3) goes next
  cache.set(sha(5), bufferOf(8, 0xee));
  assert.equal(cache.has(sha(3)), false);
  assert.equal(cache.has(sha(1)), true);
  assert.equal(cache.has(sha(4)), true);
  assert.deepEqual(cache.stats(), { entries: 3, bytes: 24, hits: 1, misses: 1, evictions: 2 });
});

test("a single entry larger than maxBytes is refused, not evicted into", () => {
  const cache = createDecodedAssetCache({ maxBytes: 16 });
  cache.set(sha(1), bufferOf(32, 1));
  assert.equal(cache.has(sha(1)), false);
  assert.equal(cache.get(sha(1)), undefined);
  assert.deepEqual(cache.stats(), { entries: 0, bytes: 0, hits: 0, misses: 1, evictions: 0 });

  // refusing a superseding value drops the superseded entry instead of keeping it
  const replacing = createDecodedAssetCache({ maxBytes: 16 });
  replacing.set(sha(9), bufferOf(8, 9));
  assert.equal(replacing.has(sha(9)), true);
  replacing.set(sha(9), bufferOf(32, 9));
  assert.equal(replacing.has(sha(9)), false);
  assert.deepEqual(replacing.stats(), { entries: 0, bytes: 0, hits: 0, misses: 0, evictions: 0 });
});

test("re-setting a key replaces its bytes and counts once", () => {
  const cache = createDecodedAssetCache({ maxBytes: 64 });
  const first = bufferOf(16, 1);
  const second = bufferOf(8, 2);
  cache.set(sha(1), first);
  cache.set(sha(1), second);
  assert.equal(cache.get(sha(1)), second);
  assert.deepEqual(cache.stats(), { entries: 1, bytes: 8, hits: 1, misses: 0, evictions: 0 });

  const third = bufferOf(8, 3);
  const fourth = bufferOf(8, 4);
  cache.set(sha(2), third);
  cache.set(sha(3), fourth);
  assert.deepEqual(cache.stats(), { entries: 3, bytes: 24, hits: 1, misses: 0, evictions: 0 });
  // replacement refreshes recency: sha(1) becomes newest, so sha(2) is evicted
  cache.set(sha(1), bufferOf(8, 5));
  cache.set(sha(4), bufferOf(40, 6));
  assert.deepEqual(cache.stats(), { entries: 4, bytes: 64, hits: 1, misses: 0, evictions: 0 });
  cache.set(sha(5), bufferOf(8, 7));
  assert.equal(cache.has(sha(2)), false);
  assert.equal(cache.has(sha(1)), true);
  assert.equal(cache.has(sha(3)), true);
  assert.equal(cache.has(sha(4)), true);
  assert.deepEqual(cache.stats(), { entries: 4, bytes: 64, hits: 1, misses: 0, evictions: 1 });
});

test("detached or empty buffers are treated as unavailable and dropped", () => {
  const cache = createDecodedAssetCache({ maxBytes: 1024 });
  const detached = bufferOf(16, 1);
  cache.set(sha(1), detached);
  assert.deepEqual(cache.stats(), { entries: 1, bytes: 16, hits: 0, misses: 0, evictions: 0 });
  structuredClone(detached, { transfer: [detached] });
  assert.equal(detached.byteLength, 0);
  assert.equal(cache.get(sha(1)), undefined);
  assert.equal(cache.has(sha(1)), false);
  assert.deepEqual(cache.stats(), { entries: 0, bytes: 0, hits: 0, misses: 1, evictions: 0 });

  cache.set(sha(1), bufferOf(16, 2));
  assert.equal(cache.get(sha(1)).byteLength, 16, "the dropped key can be repopulated");

  const empty = new ArrayBuffer(0);
  cache.set(sha(2), empty);
  assert.deepEqual(cache.stats(), { entries: 2, bytes: 16, hits: 1, misses: 1, evictions: 0 });
  assert.equal(cache.get(sha(2)), undefined);
  assert.equal(cache.has(sha(2)), false);
  assert.deepEqual(cache.stats(), { entries: 1, bytes: 16, hits: 1, misses: 2, evictions: 0 });
});

test("stats is a frozen snapshot and clear keeps cumulative counters", () => {
  const cache = createDecodedAssetCache({ maxBytes: 32 });
  cache.set(sha(1), bufferOf(8, 1));
  cache.get(sha(1));
  const snapshot = cache.stats();
  assert.deepEqual(snapshot, { entries: 1, bytes: 8, hits: 1, misses: 0, evictions: 0 });
  cache.set(sha(2), bufferOf(8, 2));
  assert.deepEqual(snapshot, { entries: 1, bytes: 8, hits: 1, misses: 0, evictions: 0 });
  assert.notEqual(cache.stats(), snapshot);
  assert.throws(() => {
    snapshot.entries = 99;
  }, TypeError);
  cache.clear();
  assert.deepEqual(cache.stats(), { entries: 0, bytes: 0, hits: 1, misses: 0, evictions: 0 });
  assert.equal(cache.has(sha(1)), false);
  assert.equal(cache.get(sha(1)), undefined);
});

test("invalid keys, values and options throw TypeError", () => {
  const cache = createDecodedAssetCache({ maxBytes: 16 });
  const badKeys = ["A".repeat(64), "a".repeat(63), "a".repeat(65), "g".repeat(64), "", 123, null, undefined, {}];
  for (const bad of badKeys) {
    assert.throws(() => cache.get(bad), TypeError);
    assert.throws(() => cache.set(bad, new ArrayBuffer(1)), TypeError);
    assert.throws(() => cache.has(bad), TypeError);
  }
  const key = "a".repeat(64);
  assert.throws(() => cache.set(key, new Uint8Array(4)), TypeError);
  assert.throws(() => cache.set(key, null), TypeError);
  assert.throws(() => cache.set(key, new SharedArrayBuffer(4)), TypeError);
  for (const bad of [0, -1, 1.5, NaN, Infinity, "16", null, undefined]) {
    assert.throws(() => createDecodedAssetCache({ maxBytes: bad }), TypeError);
  }
  assert.throws(() => createDecodedAssetCache(null), TypeError);
  assert.throws(() => createDecodedAssetCache(undefined), TypeError);
  // a legal key is accepted and never mutated by rejected calls above
  cache.set(key, new ArrayBuffer(1));
  assert.equal(cache.has(key), true);
  assert.deepEqual(cache.stats(), { entries: 1, bytes: 1, hits: 0, misses: 0, evictions: 0 });
});

test("mapWithConcurrency keeps input order regardless of completion order", async () => {
  const gates = new Map();
  const calls = [];
  const worker = (item, index) => {
    calls.push([item, index]);
    const gate = deferred();
    gates.set(item, gate);
    return gate.promise;
  };
  const run = mapWithConcurrency([1, 2, 3], 3, worker);
  await tick();
  assert.deepEqual(calls, [[1, 0], [2, 1], [3, 2]]);
  for (const item of [3, 1, 2]) gates.get(item).resolve(`value-${item}`);
  assert.deepEqual(await run, ["value-1", "value-2", "value-3"]);
});

test("mapWithConcurrency caps in-flight work and converges on short inputs", async () => {
  let active = 0;
  let maxActive = 0;
  const started = [];
  const seen = [];
  const worker = async (item, index) => {
    started.push(index);
    active += 1;
    maxActive = Math.max(maxActive, active);
    await tick();
    active -= 1;
    seen.push(item);
    return item * 2;
  };
  const items = Array.from({ length: 10 }, (_unused, index) => index);
  assert.deepEqual(await mapWithConcurrency(items, 3, worker), items.map((item) => item * 2));
  assert.equal(maxActive, 3);
  assert.deepEqual(started, [0, 1, 2, 3, 4, 5, 6, 7, 8, 9]);
  assert.deepEqual([...seen].sort((left, right) => left - right), items);

  let shortMaxActive = 0;
  let shortActive = 0;
  const shortResult = await mapWithConcurrency([7, 8, 9], 100, async (item) => {
    shortActive += 1;
    shortMaxActive = Math.max(shortMaxActive, shortActive);
    await tick();
    shortActive -= 1;
    return item;
  });
  assert.deepEqual(shortResult, [7, 8, 9]);
  assert.equal(shortMaxActive, 3);
});

test("mapWithConcurrency stops new starts, drains in-flight work and rejects", async () => {
  const started = [];
  const gate = deferred();
  const failure = new Error("decode failed");
  const worker = (item, index) => {
    started.push(index);
    if (index === 1) throw failure;
    return gate.promise.then(() => item * 10);
  };
  let settled = false;
  const run = mapWithConcurrency([0, 1, 2, 3, 4], 2, worker).then(
    (value) => {
      settled = true;
      return value;
    },
    (error) => {
      settled = true;
      throw error;
    },
  );
  run.catch(() => undefined);
  await tick();
  assert.deepEqual(started, [0, 1], "no item beyond the failing one is started");
  assert.equal(settled, false, "the in-flight task is still running");
  gate.resolve();
  await assert.rejects(run, (error) => error === failure);
  assert.deepEqual(started, [0, 1]);

  const asyncFailure = new Error("async rejection");
  const asyncStarted = [];
  await assert.rejects(
    mapWithConcurrency([0, 1, 2], 1, (item, index) => {
      asyncStarted.push(index);
      return item === 1 ? Promise.reject(asyncFailure) : Promise.resolve(item);
    }),
    (error) => error === asyncFailure,
  );
  assert.deepEqual(asyncStarted, [0, 1]);
});

test("mapWithConcurrency handles empty input and preserves the source array", async () => {
  let calls = 0;
  assert.deepEqual(await mapWithConcurrency([], 4, () => {
    calls += 1;
    return Promise.resolve(0);
  }), []);
  assert.equal(calls, 0);

  const items = Object.freeze([3, 1, 2]);
  assert.deepEqual(await mapWithConcurrency(items, 2, async (item, index) => ({ item, index })), [
    { item: 3, index: 0 },
    { item: 1, index: 1 },
    { item: 2, index: 2 },
  ]);
  assert.deepEqual(items, [3, 1, 2]);
});

test("mapWithConcurrency rejects invalid items, limits and workers before any call", async () => {
  const calls = [];
  const worker = (item) => {
    calls.push(item);
    return Promise.resolve(item);
  };
  for (const bad of [0, -1, 1.5, NaN, Infinity, "2", null, undefined]) {
    await assert.rejects(mapWithConcurrency([1, 2], bad, worker), TypeError);
  }
  await assert.rejects(mapWithConcurrency(null, 1, worker), TypeError);
  await assert.rejects(mapWithConcurrency([1, 2], 1, null), TypeError);
  assert.deepEqual(calls, []);
});
