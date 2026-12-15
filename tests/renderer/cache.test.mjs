import assert from "node:assert/strict";
import test from "node:test";
import {
  compileContextKeyPrefix,
  compileContextKeyVersion,
  createCompileContextKey,
  StringLruCache,
} from "../../src/renderer/cache.ts";
import { createCacheOrderDataset } from "../../scripts/test/fixtures.mjs";

const textEncoder = new TextEncoder();

function utf8ByteLength(text) {
  return textEncoder.encode(text).byteLength;
}

function baseContext(overrides = {}) {
  return { source: "x", display: "inline", mode: "math", ...overrides };
}

function contextPayload(key) {
  return JSON.parse(key.slice(compileContextKeyPrefix.length));
}

function nestedStyle(levels) {
  let current = { value: 1 };
  for (let index = 0; index < levels; index += 1) current = { child: current };
  return current;
}

test("P0 fixture keeps versioned render contexts and dependency bytes isolated through all three orderings", () => {
  const dataset = createCacheOrderDataset();
  const byId = new Map(dataset.contexts.map(row => [row.contextId,row.context]));
  const versions = ["aa", "bb"].map(byte => byte.repeat(32));
  const identity = (id, sha256) => createCompileContextKey({
    ...byId.get(id), resources: [{ path: "fixture/input.typ", size: 10, sha256 }],
  });
  const forward = dataset.contexts.map(row => row.contextId);
  const reverse = [...forward].reverse();
  const interleaved = dataset.requests.map(row => row.contextId);
  const sequences = [forward,reverse,interleaved];
  const expected = (id, version) => `synthetic ownership sentinel for ${id}:${version}`;
  for (const [index, perm] of sequences.entries()) {
    const cache = new StringLruCache();
    let cold = 0;
    for (const id of perm) for (const version of versions) {
      const key = identity(id,version);
      assert.equal(cache.get(key),undefined,`${id} ${version}: cold requests cannot alias`);
      assert.equal(cache.set(key,expected(id,version)),true);
      cold++;
    }
    assert.equal(cold,40);
    assert.equal(cache.size,40);
    for (const id of sequences[(index+1)%sequences.length]) for (const version of [...versions].reverse()) {
      assert.equal(cache.get(identity(id,version)),expected(id,version));
    }
    const edited = identity(perm[0],"cc".repeat(32));
    assert.equal(cache.get(edited),undefined,"changing only resource bytes invalidates that context");
    assert.equal(cache.get(identity(perm[1],versions[0])),expected(perm[1],versions[0]),"other contexts remain warm");
  }
});

test("defaults to 1024 entries and 16 MiB with an empty snapshot", () => {
  const cache = new StringLruCache();
  const snapshot = cache.snapshot();
  assert.equal(snapshot.maxEntries, 1024);
  assert.equal(snapshot.maxBytes, 16 * 1024 * 1024);
  assert.equal(snapshot.bytes, 0);
  assert.deepEqual(snapshot.entries, []);
  assert.equal(cache.size, 0);
  assert.equal(cache.bytes, 0);
});

test("rejects invalid cache budget containers and values", () => {
  const invalidOptions = [
    null,
    [],
    new Date(0),
    Object.create({ inherited: 1 }),
    { maxEntries: 0 },
    { maxEntries: -1 },
    { maxEntries: 1.5 },
    { maxEntries: Number.NaN },
    { maxEntries: Number.POSITIVE_INFINITY },
    { maxEntries: Number.MAX_SAFE_INTEGER + 1 },
    { maxEntries: "8" },
    { maxBytes: 0 },
    { maxBytes: -4 },
    { maxBytes: 2.5 },
    { maxBytes: Number.NEGATIVE_INFINITY },
    { maxBytes: {} },
  ];
  for (const options of invalidOptions) {
    assert.throws(() => new StringLruCache(options), (error) => {
      return error instanceof TypeError || error instanceof RangeError;
    });
  }
});

test("treats explicitly undefined budgets as absent", () => {
  const cache = new StringLruCache({ maxEntries: undefined, maxBytes: undefined });
  const snapshot = cache.snapshot();
  assert.equal(snapshot.maxEntries, 1024);
  assert.equal(snapshot.maxBytes, 16 * 1024 * 1024);
});

test("UTF-8 accounting survives replacement, deletion and clear", () => {
  const cache = new StringLruCache({maxEntries: 8, maxBytes: 128});
  let total = 0;
  const exact = "line one\r\nline two \uD800 😀";
  for (const [key, value] of [["k", "v"], ["数学", "😀"], ["\uD800", ""], ["pair", "\uD800\uDC00"], ["key", exact]]) {
    for (const part of [key, value]) {
      assert.equal(utf8ByteLength(part), Buffer.byteLength(part));
      total += Buffer.byteLength(part);
    }
    assert.ok(cache.set(key, value));
    assert.equal(cache.bytes, total);
    assert.equal(cache.get(key), value);
  }
  assert.equal(utf8ByteLength("\uDC00"), 3);
  assert.ok(cache.set("k", "longer"));
  assert.equal(cache.size, 5);
  assert.equal(cache.get("k"), "longer");
  assert.equal(cache.bytes, total + 5);
  assert.ok(cache.delete("k"));
  assert.equal(cache.delete("k"), false);
  assert.equal(cache.has("k"), false);
  assert.equal(cache.bytes, total - 2);
  cache.clear();
  assert.equal(cache.size, 0);
  assert.equal(cache.bytes, 0);
  assert.deepEqual(cache.snapshot().entries, []);
  assert.equal(cache.get("key"), undefined);
});

test("only get refreshes recency before capacity eviction", () => {
  const cache = new StringLruCache({maxEntries: 2, maxBytes: 128});
  const keys = () => cache.snapshot().entries.map(entry => entry.key);
  cache.set("a", "1");
  cache.set("b", "2");
  assert.equal(cache.get("missing"), undefined);
  assert.equal(cache.has("missing"), false);
  assert.ok(cache.has("a"));
  assert.deepEqual(keys(), ["a", "b"]);
  cache.set("c", "3");
  assert.deepEqual(keys(), ["b", "c"]);
  assert.equal(cache.get("b"), "2");
  assert.deepEqual(keys(), ["c", "b"]);
  cache.set("d", "4");
  assert.deepEqual(keys(), ["b", "d"]);
});

test("byte budget permits exact fits, rejects oversize writes atomically and evicts oldest first", () => {
  const cache = new StringLruCache({maxEntries: 10, maxBytes: 12});
  cache.set("a", "123456");
  cache.set("b", "1");
  assert.equal(cache.bytes, 9);
  assert.ok(cache.set("b", "1234"));
  assert.equal(cache.bytes, 12);
  const full = cache.snapshot();
  for (const key of ["new", "a"]) {
    assert.equal(cache.set(key, "x".repeat(12)), false);
    assert.deepEqual(cache.snapshot(), full);
  }
  cache.set("c", "");
  assert.deepEqual(cache.snapshot().entries.map(entry => entry.key), ["b", "c"]);
  assert.equal(cache.bytes, 6);
  assert.ok(cache.set("d", "x".repeat(11)));
  assert.equal(cache.size, 1);
  assert.equal(cache.bytes, 12);
  assert.ok(cache.has("d"));
});

test("caches empty key and value with zero bytes while enforcing maxEntries", () => {
  const cache = new StringLruCache({ maxEntries: 2, maxBytes: 8 });
  assert.equal(cache.set("", ""), true);
  assert.equal(cache.get(""), "");
  assert.equal(cache.bytes, 0);
  assert.equal(cache.set("a", ""), true);
  assert.equal(cache.bytes, 1);
  assert.equal(cache.set("b", ""), true);
  assert.equal(cache.bytes, 2);
  assert.equal(cache.size, 2);
  assert.equal(cache.has(""), false);
  assert.equal(cache.has("a"), true);
  assert.equal(cache.has("b"), true);
});

test("keeps only the newest entry when maxEntries is one", () => {
  const cache = new StringLruCache({ maxEntries: 1, maxBytes: 1024 });
  cache.set("a", "1");
  cache.set("b", "2");
  assert.equal(cache.size, 1);
  assert.equal(cache.has("a"), false);
  assert.equal(cache.has("b"), true);
});

test("snapshot returns detached frozen copies of entries", () => {
  const cache = new StringLruCache({ maxEntries: 8, maxBytes: 128 });
  cache.set("a", "1");
  const snapshot = cache.snapshot();
  assert.ok(Object.isFrozen(snapshot));
  assert.ok(Object.isFrozen(snapshot.entries));
  assert.ok(Object.isFrozen(snapshot.entries[0]));
  assert.deepEqual(snapshot.entries, [{ key: "a", value: "1", bytes: 2 }]);
  assert.throws(() => {
    snapshot.entries[0].value = "changed";
  }, TypeError);
  assert.throws(() => {
    snapshot.entries.push({ key: "b", value: "2", bytes: 2 });
  }, TypeError);
  assert.equal(cache.get("a"), "1");
  assert.equal(cache.size, 1);
});

test("rejects non-string keys and values at runtime", () => {
  const cache = new StringLruCache({ maxEntries: 8, maxBytes: 128 });
  const invalidValues = [null, undefined, 1, true, {}, [], Symbol("key"), () => "value"];
  for (const invalid of invalidValues) {
    assert.throws(() => cache.get(invalid), TypeError);
    assert.throws(() => cache.has(invalid), TypeError);
    assert.throws(() => cache.delete(invalid), TypeError);
    assert.throws(() => cache.set(invalid, "value"), TypeError);
    assert.throws(() => cache.set("key", invalid), TypeError);
  }
  assert.equal(cache.size, 0);
});

test("compile keys use a versioned canonical JSON encoding", () => {
  assert.equal(compileContextKeyVersion, 1);
  assert.equal(compileContextKeyPrefix, "typst-compile-context/v1:");
  const key = createCompileContextKey(baseContext());
  assert.equal(key, compileContextKeyPrefix + '{"display":"inline","mode":"math","source":"x"}');
  assert.equal(createCompileContextKey({mode:"math", display:"inline", source:"x"}), key);
  assert.deepEqual(contextPayload(key), baseContext());
});

test("sorts nested record keys recursively", () => {
  const left = createCompileContextKey(baseContext({ style: { outer: { second: 2, first: 1 }, z: 3 } }));
  const right = createCompileContextKey(baseContext({ style: { z: 3, outer: { first: 1, second: 2 } } }));
  assert.equal(left, right);
  assert.deepEqual(contextPayload(left).style, { outer: { first: 1, second: 2 }, z: 3 });
});

test("preserves array order instead of sorting it", () => {
  const forward = createCompileContextKey(baseContext({ style: [1, 2] }));
  const backward = createCompileContextKey(baseContext({ style: [2, 1] }));
  assert.notEqual(forward, backward);
  assert.deepEqual(contextPayload(forward).style, [1, 2]);
  assert.equal(forward, createCompileContextKey(baseContext({ style: [1, 2] })));
});

test("treats inline and block display as distinct valid modes", () => {
  const inlineKey = createCompileContextKey(baseContext({ display: "inline" }));
  const blockKey = createCompileContextKey(baseContext({ display: "block" }));
  assert.notEqual(inlineKey, blockKey);
  assert.equal(contextPayload(blockKey).display, "block");
  assert.throws(() => createCompileContextKey(baseContext({ display: "Inline" })), TypeError);
  assert.throws(() => createCompileContextKey(baseContext({ display: null })), TypeError);
});

test("treats math, raw and document modes as distinct valid modes", () => {
  const mathKey = createCompileContextKey(baseContext({ mode: "math" }));
  const rawKey = createCompileContextKey(baseContext({ mode: "raw" }));
  const documentKey = createCompileContextKey(baseContext({ mode: "document" }));
  assert.notEqual(mathKey, rawKey);
  assert.notEqual(mathKey, documentKey);
  assert.notEqual(rawKey, documentKey);
  assert.throws(() => createCompileContextKey(baseContext({ mode: "Math" })), TypeError);
  assert.throws(() => createCompileContextKey(baseContext({ mode: "" })), TypeError);
});

test("requires the exact source, display and mode fields", () => {
  assert.throws(() => createCompileContextKey({ display: "inline", mode: "math" }), TypeError);
  assert.throws(() => createCompileContextKey({ source: "x", mode: "math" }), TypeError);
  assert.throws(() => createCompileContextKey({ source: "x", display: "inline" }), TypeError);
  assert.throws(() => createCompileContextKey(baseContext({ source: 42 })), TypeError);
  assert.throws(() => createCompileContextKey(baseContext({ source: null })), TypeError);
});

test("version, style and output changes partition cached results, including absent fields", () => {
  const plain = createCompileContextKey(baseContext());
  const seen = new Set([plain]);
  for (const field of ["templateVersion", "preambleVersion", "fontVersion", "engineVersion", "style", "output"]) {
    const values = field === "style" ? ["compact", "default"] : field === "output" ? ["svg", "pdf"] : ["", "1", "2"];
    assert.ok(!Object.hasOwn(contextPayload(plain), field));
    for (const value of values) {
      const key = createCompileContextKey(baseContext({[field]: value}));
      assert.equal(contextPayload(key)[field], value);
      assert.ok(!seen.has(key), key);
      seen.add(key);
    }
  }
});

test("sorts dependency records but never invents empty dependencies", () => {
  const left = createCompileContextKey(baseContext({ dependencies: { b: "2", a: "1" } }));
  const right = createCompileContextKey(baseContext({ dependencies: { a: "1", b: "2" } }));
  assert.equal(left, right);
  assert.deepEqual(contextPayload(left).dependencies, { a: "1", b: "2" });
  assert.notEqual(createCompileContextKey(baseContext({ dependencies: { a: "2" } })), left);
  const absentKey = createCompileContextKey(baseContext());
  assert.notEqual(createCompileContextKey(baseContext({ dependencies: {} })), absentKey);
});

test("source keys preserve line endings, unpaired surrogates and Unicode normalization", () => {
  const sources = ["第一行\r\n😀\uD800", "第一行\n😀\uD800", "第一行\r\n😀\uFFFD", "é", "e\u0301"];
  const keys = sources.map(source => {
    const key = createCompileContextKey(baseContext({source}));
    assert.equal(contextPayload(key).source, source);
    assert.equal(key, createCompileContextKey(baseContext({source})));
    return key;
  });
  assert.equal(new Set(keys).size, sources.length);
});

test("context records and arrays reject non-JSON values", () => {
  for (const value of [undefined, () => 1, Symbol("value"), 10n, NaN, Infinity, -Infinity]) {
    for (const style of [{value}, [1, value]]) {
      assert.throws(() => createCompileContextKey(baseContext({style})),
        typeof value === "number" ? RangeError : TypeError, String(value));
    }
  }
});

test("rejects sparse arrays and arrays carrying extra properties", () => {
  const sparse = new Array(2);
  sparse[0] = 1;
  assert.throws(() => createCompileContextKey(baseContext({ style: sparse })), TypeError);
  const withExtra = [1];
  withExtra.tag = "extra";
  assert.throws(() => createCompileContextKey(baseContext({ style: withExtra })), TypeError);
});

test("rejects cycles but allows repeated non-cyclic references", () => {
  const cyclic = {};
  cyclic.self = cyclic;
  assert.throws(() => createCompileContextKey(baseContext({ style: cyclic })), TypeError);
  const shared = { value: 1 };
  const repeated = createCompileContextKey(baseContext({ style: { first: shared, second: shared } }));
  const duplicated = createCompileContextKey(baseContext({ style: { first: { value: 1 }, second: { value: 1 } } }));
  assert.equal(repeated, duplicated);
});

test("accepts only plain objects and null prototypes in the context", () => {
  class CustomRecord {
    constructor() {
      this.value = 1;
    }
  }
  const invalidStyles = [
    new CustomRecord(),
    new Date(0),
    new Map([["a", 1]]),
    new Set([1]),
    new Uint8Array([1]),
    /pattern/,
  ];
  for (const invalidStyle of invalidStyles) {
    assert.throws(() => createCompileContextKey(baseContext({ style: invalidStyle })), TypeError);
  }
  const bare = Object.create(null);
  bare.value = 1;
  assert.equal(createCompileContextKey(baseContext({ style: bare })), createCompileContextKey(baseContext({ style: { value: 1 } })));
  assert.throws(() => createCompileContextKey(baseContext({ style: Object.create({ inherited: 1 }) })), TypeError);
});

test("serializes an own __proto__ data property without prototype pollution", () => {
  const hostile = JSON.parse('{"source":"x","display":"inline","mode":"math","style":{"__proto__":{"polluted":true}}}');
  const key = createCompileContextKey(hostile);
  assert.equal(Object.prototype.polluted, undefined);
  assert.equal({}.polluted, undefined);
  const payload = contextPayload(key);
  assert.equal(Object.hasOwn(payload.style, "__proto__"), true);
  assert.notEqual(key, createCompileContextKey(baseContext({ style: {} })));
});

test("rejects accessors without invoking them", () => {
  let getterCalls = 0;
  const styleWithGetter = {
    get value() {
      getterCalls += 1;
      return 1;
    },
  };
  assert.throws(() => createCompileContextKey(baseContext({ style: styleWithGetter })), TypeError);
  const contextWithGetter = { display: "inline", mode: "math" };
  Object.defineProperty(contextWithGetter, "source", {
    get() {
      getterCalls += 1;
      return "x";
    },
    enumerable: true,
  });
  assert.throws(() => createCompileContextKey(contextWithGetter), TypeError);
  assert.equal(getterCalls, 0);
});

test("rejects non-enumerable and symbol keyed properties", () => {
  const hiddenStyle = {};
  Object.defineProperty(hiddenStyle, "hidden", { value: 1, enumerable: false });
  assert.throws(() => createCompileContextKey(baseContext({ style: hiddenStyle })), TypeError);
  const symbolStyle = { [Symbol("hidden")]: 1 };
  assert.throws(() => createCompileContextKey(baseContext({ style: symbolStyle })), TypeError);
  const symbolContext = baseContext();
  symbolContext[Symbol("extra")] = 1;
  assert.throws(() => createCompileContextKey(symbolContext), TypeError);
  const hiddenContext = baseContext();
  Object.defineProperty(hiddenContext, "hidden", { value: 1, enumerable: false });
  assert.throws(() => createCompileContextKey(hiddenContext), TypeError);
});

test("allows extra plain JSON fields without pruning them", () => {
  const extraKey = createCompileContextKey(baseContext({ customField: { z: 1 } }));
  assert.notEqual(extraKey, createCompileContextKey(baseContext()));
  assert.deepEqual(contextPayload(extraKey).customField, { z: 1 });
});

test("enforces the default and custom depth budget", () => {
  assert.throws(() => createCompileContextKey(baseContext({ style: nestedStyle(70) })), RangeError);
  assert.equal(
    createCompileContextKey(baseContext({ style: nestedStyle(70) }), { maxDepth: 100 }),
    createCompileContextKey(baseContext({ style: nestedStyle(70) }), { maxDepth: 100 }),
  );
  const shallow = baseContext({ style: nestedStyle(2) });
  assert.throws(() => createCompileContextKey(shallow, { maxDepth: 2 }), RangeError);
  assert.ok(createCompileContextKey(shallow, { maxDepth: 4 }).startsWith(compileContextKeyPrefix));
});

test("enforces the node budget at an exact boundary", () => {
  const withStyle = baseContext({ style: { a: 1, b: 2 } });
  assert.ok(createCompileContextKey(withStyle, { maxNodes: 7 }).startsWith(compileContextKeyPrefix));
  assert.throws(() => createCompileContextKey(withStyle, { maxNodes: 6 }), RangeError);
});

test("rejects invalid context key budgets and containers", () => {
  const invalidOptions = [null, [], new Date(0), { maxDepth: 0 }, { maxDepth: -1 }, { maxDepth: 1.5 }, { maxDepth: "3" }, { maxNodes: 0 }, { maxNodes: Number.NaN }, { maxNodes: Number.POSITIVE_INFINITY }];
  for (const options of invalidOptions) {
    assert.throws(() => createCompileContextKey(baseContext(), options), (error) => {
      return error instanceof TypeError || error instanceof RangeError;
    });
  }
});

test("rejects non-object roots", () => {
  const invalidRoots = [null, undefined, [], "context", 42, true, new Date(0), new Map()];
  for (const invalidRoot of invalidRoots) {
    assert.throws(() => createCompileContextKey(invalidRoot), TypeError);
  }
});
