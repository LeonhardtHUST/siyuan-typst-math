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

test("counts UTF-8 bytes of key and value", () => {
  const cache = new StringLruCache({ maxEntries: 8, maxBytes: 1024 });
  assert.equal(cache.set("k", "v"), true);
  assert.equal(cache.bytes, utf8ByteLength("k") + utf8ByteLength("v"));
  assert.equal(cache.bytes, 2);
});

test("counts multi-byte CJK and emoji text by UTF-8 bytes", () => {
  const cache = new StringLruCache({ maxEntries: 8, maxBytes: 4096 });
  const key = "数学";
  const value = "😀";
  assert.equal(utf8ByteLength(key), 6);
  assert.equal(utf8ByteLength(value), 4);
  cache.set(key, value);
  assert.equal(cache.bytes, 10);
});

test("counts unpaired surrogates using TextEncoder replacement semantics", () => {
  assert.equal(utf8ByteLength("\uD800"), 3);
  assert.equal(utf8ByteLength("\uDC00"), 3);
  const cache = new StringLruCache({ maxEntries: 4, maxBytes: 64 });
  cache.set("\uD800", "");
  assert.equal(cache.bytes, 3);
  cache.set("pair", "\uD800\uDC00");
  assert.equal(cache.bytes, 3 + utf8ByteLength("pair") + 4);
});

test("returns undefined and does not touch for a missing key", () => {
  const cache = new StringLruCache({ maxEntries: 4, maxBytes: 64 });
  assert.equal(cache.get("missing"), undefined);
  assert.equal(cache.has("missing"), false);
  assert.equal(cache.bytes, 0);
});

test("get refreshes recency so the untouched oldest entry is evicted", () => {
  const cache = new StringLruCache({ maxEntries: 2, maxBytes: 1024 });
  cache.set("a", "1");
  cache.set("b", "2");
  assert.equal(cache.get("a"), "1");
  cache.set("c", "3");
  assert.equal(cache.has("a"), true);
  assert.equal(cache.has("b"), false);
  assert.equal(cache.has("c"), true);
});

test("has is a non-touching membership probe", () => {
  const cache = new StringLruCache({ maxEntries: 2, maxBytes: 1024 });
  cache.set("a", "1");
  cache.set("b", "2");
  assert.equal(cache.has("a"), true);
  assert.deepEqual(cache.snapshot().entries.map((entry) => entry.key), ["a", "b"]);
  cache.set("c", "3");
  assert.equal(cache.has("a"), false);
  assert.equal(cache.has("b"), true);
  assert.equal(cache.has("c"), true);
});

test("snapshot lists entries from oldest to newest", () => {
  const cache = new StringLruCache({ maxEntries: 8, maxBytes: 128 });
  cache.set("first", "1");
  cache.set("second", "2");
  cache.get("first");
  assert.deepEqual(cache.snapshot().entries.map((entry) => entry.key), ["second", "first"]);
});

test("replacing a key updates the value and deducts the old bytes", () => {
  const cache = new StringLruCache({ maxEntries: 8, maxBytes: 128 });
  cache.set("k", "v");
  assert.equal(cache.bytes, 2);
  assert.equal(cache.set("k", "longer"), true);
  assert.equal(cache.bytes, utf8ByteLength("k") + utf8ByteLength("longer"));
  assert.equal(cache.bytes, 7);
  assert.equal(cache.get("k"), "longer");
  assert.equal(cache.size, 1);
});

test("rejects an oversized new entry without evicting other entries", () => {
  const cache = new StringLruCache({ maxEntries: 4, maxBytes: 4 });
  assert.equal(cache.set("a", "1"), true);
  assert.equal(cache.set("b", "2"), true);
  assert.equal(cache.bytes, 4);
  assert.equal(cache.set("big", "value"), false);
  assert.equal(cache.bytes, 4);
  assert.equal(cache.size, 2);
  assert.equal(cache.has("a"), true);
  assert.equal(cache.has("b"), true);
  assert.equal(cache.has("big"), false);
});

test("rejects an oversized replacement and keeps the previous value and recency", () => {
  const cache = new StringLruCache({ maxEntries: 4, maxBytes: 4 });
  cache.set("a", "1");
  cache.set("b", "1");
  assert.equal(cache.set("a", "toolong"), false);
  const retained = cache.snapshot().entries.find((entry) => entry.key === "a");
  assert.equal(retained.value, "1");
  assert.equal(cache.bytes, 4);
  assert.deepEqual(cache.snapshot().entries.map((entry) => entry.key), ["a", "b"]);
  cache.set("c", "");
  assert.equal(cache.has("a"), false);
  assert.equal(cache.has("b"), true);
  assert.equal(cache.bytes, 3);
});

test("deducts replaced bytes before applying the byte budget", () => {
  const cache = new StringLruCache({ maxEntries: 10, maxBytes: 12 });
  cache.set("a", "123456");
  cache.set("b", "1");
  assert.equal(cache.bytes, 9);
  assert.equal(cache.set("b", "1234"), true);
  assert.equal(cache.bytes, 12);
  assert.equal(cache.has("a"), true);
  assert.equal(cache.has("b"), true);
  cache.set("c", "");
  assert.equal(cache.has("a"), false);
  assert.equal(cache.has("b"), true);
  assert.equal(cache.has("c"), true);
  assert.equal(cache.bytes, 6);
});

test("evicts the oldest entries until the byte budget holds", () => {
  const cache = new StringLruCache({ maxEntries: 10, maxBytes: 10 });
  cache.set("a", "1234");
  cache.set("b", "1234");
  assert.equal(cache.bytes, 10);
  cache.set("c", "");
  assert.equal(cache.has("a"), false);
  assert.equal(cache.has("b"), true);
  assert.equal(cache.has("c"), true);
  assert.equal(cache.bytes, 6);
  assert.deepEqual(cache.snapshot().entries.map((entry) => entry.key), ["b", "c"]);
});

test("accepts an entry that exactly fills the byte budget", () => {
  const cache = new StringLruCache({ maxEntries: 4, maxBytes: 5 });
  assert.equal(cache.set("a", "1234"), true);
  assert.equal(cache.bytes, 5);
  assert.equal(cache.size, 1);
  assert.equal(cache.set("b", "123456"), false);
  assert.equal(cache.bytes, 5);
  assert.equal(cache.has("a"), true);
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

test("delete reports existence and adjusts bytes", () => {
  const cache = new StringLruCache({ maxEntries: 8, maxBytes: 128 });
  cache.set("a", "1");
  cache.set("b", "2");
  assert.equal(cache.delete("a"), true);
  assert.equal(cache.has("a"), false);
  assert.equal(cache.bytes, 2);
  assert.equal(cache.delete("a"), false);
  assert.equal(cache.delete("missing"), false);
  assert.equal(cache.size, 1);
});

test("clear removes every entry and resets bytes", () => {
  const cache = new StringLruCache({ maxEntries: 8, maxBytes: 128 });
  cache.set("a", "1");
  cache.set("b", "2");
  cache.clear();
  assert.equal(cache.size, 0);
  assert.equal(cache.bytes, 0);
  assert.deepEqual(cache.snapshot().entries, []);
  assert.equal(cache.get("a"), undefined);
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

test("stores strings and returns the exact stored string", () => {
  const cache = new StringLruCache({ maxEntries: 8, maxBytes: 128 });
  const value = "line one\r\nline two \uD800 😀";
  assert.equal(cache.set("key", value), true);
  assert.equal(cache.get("key"), value);
  assert.equal(typeof cache.get("key"), "string");
});

test("produces a versioned deterministic key independent of property order", () => {
  assert.equal(compileContextKeyVersion, 1);
  assert.equal(compileContextKeyPrefix, `typst-compile-context/v${compileContextKeyVersion}:`);
  const left = createCompileContextKey({ source: "x", display: "inline", mode: "math" });
  const right = createCompileContextKey({ mode: "math", display: "inline", source: "x" });
  assert.equal(left, right);
  assert.ok(left.startsWith(compileContextKeyPrefix));
});

test("serializes the canonical JSON with sorted top-level keys", () => {
  const key = createCompileContextKey(baseContext());
  assert.equal(key, `${compileContextKeyPrefix}{"display":"inline","mode":"math","source":"x"}`);
  assert.deepEqual(contextPayload(key), { display: "inline", mode: "math", source: "x" });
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

test("includes each declared version field in the key", () => {
  const plainKey = createCompileContextKey(baseContext());
  const fieldNames = ["templateVersion", "preambleVersion", "fontVersion", "engineVersion"];
  for (const fieldName of fieldNames) {
    const withValue = createCompileContextKey(baseContext({ [fieldName]: "1" }));
    const otherValue = createCompileContextKey(baseContext({ [fieldName]: "2" }));
    assert.notEqual(plainKey, withValue);
    assert.notEqual(withValue, otherValue);
    assert.equal(contextPayload(withValue)[fieldName], "1");
  }
});

test("does not fill absent optional fields with implicit defaults", () => {
  const absentKey = createCompileContextKey(baseContext());
  const emptyStringKey = createCompileContextKey(baseContext({ templateVersion: "" }));
  assert.notEqual(absentKey, emptyStringKey);
  assert.equal(Object.hasOwn(contextPayload(absentKey), "templateVersion"), false);
  assert.equal(Object.hasOwn(contextPayload(emptyStringKey), "templateVersion"), true);
});

test("distinguishes style and output values", () => {
  const compact = createCompileContextKey(baseContext({ style: "compact" }));
  const fallback = createCompileContextKey(baseContext({ style: "default" }));
  const svg = createCompileContextKey(baseContext({ output: "svg" }));
  const pdf = createCompileContextKey(baseContext({ output: "pdf" }));
  assert.notEqual(compact, fallback);
  assert.notEqual(svg, pdf);
  assert.notEqual(createCompileContextKey(baseContext()), svg);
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

test("preserves source Unicode, CRLF and lone surrogates verbatim", () => {
  const source = "第一行\r\n😀\uD800";
  const key = createCompileContextKey(baseContext({ source }));
  assert.equal(contextPayload(key).source, source);
  assert.equal(key, createCompileContextKey(baseContext({ source })));
  const lineFeed = createCompileContextKey(baseContext({ source: "第一行\n😀\uD800" }));
  assert.notEqual(key, lineFeed);
  const replacement = createCompileContextKey(baseContext({ source: "第一行\r\n😀\uFFFD" }));
  assert.notEqual(key, replacement);
});

test("does not Unicode-normalize source text", () => {
  const composed = createCompileContextKey(baseContext({ source: "\u00E9" }));
  const decomposed = createCompileContextKey(baseContext({ source: "e\u0301" }));
  assert.notEqual(composed, decomposed);
});

test("rejects undefined values in objects and arrays", () => {
  assert.throws(() => createCompileContextKey(baseContext({ style: { value: undefined } })), TypeError);
  assert.throws(() => createCompileContextKey(baseContext({ style: [1, undefined] })), TypeError);
});

test("rejects function, symbol and bigint values", () => {
  assert.throws(() => createCompileContextKey(baseContext({ style: { value: () => 1 } })), TypeError);
  assert.throws(() => createCompileContextKey(baseContext({ style: { value: Symbol("value") } })), TypeError);
  assert.throws(() => createCompileContextKey(baseContext({ style: { value: 10n } })), TypeError);
});

test("rejects non-finite numbers", () => {
  assert.throws(() => createCompileContextKey(baseContext({ style: { value: Number.NaN } })), RangeError);
  assert.throws(() => createCompileContextKey(baseContext({ style: { value: Number.POSITIVE_INFINITY } })), RangeError);
  assert.throws(() => createCompileContextKey(baseContext({ style: { value: Number.NEGATIVE_INFINITY } })), RangeError);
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
