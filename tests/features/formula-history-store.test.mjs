import assert from "node:assert/strict";
import test from "node:test";
import { createHash } from "node:crypto";
import { gzipSync, gunzipSync } from "node:zlib";
import {
  decodeDocument,
  encodeDocument,
  encodePayload,
  historyEnvelopeMagic,
  parseCheckpoint,
} from "../../src/features/formula-history/codec.ts";
import {
  createFormulaHistoryStore,
  historyIndexFileName,
  shardBasename,
} from "../../src/features/formula-history/store.ts";
import { restoreCheckpoint } from "../../src/features/formula-history/restore.ts";
import { defaultHistoryLimits } from "../../src/features/formula-history/types.ts";

const sha256 = async (bytes) => createHash("sha256").update(Buffer.from(bytes)).digest("hex");
const gzipCodec = {
  compress: async (bytes) => new Uint8Array(gzipSync(Buffer.from(bytes))),
  decompress: async (bytes, budget) => {
    const output = gunzipSync(Buffer.from(bytes));
    if (output.byteLength > budget.maxBytes) throw new Error("budget");
    return new Uint8Array(output);
  },
};

const checkpoint = (overrides = {}) => ({
  id: "cp-1",
  capturedAt: 1_000,
  docId: "doc-1",
  blockId: "block-1",
  display: "block",
  slot: null,
  source: "\\t{x + 1}",
  mode: "typst",
  context: { title: "Doc", headingPath: "H", before: "a", after: "b", blockText: "x + 1" },
  ...overrides,
});

const documentOf = (checkpoints, policyOverrides = {}) => ({
  version: 1,
  docId: "doc-1",
  policy: { maxPerFormula: 50, maxAgeDays: 14, maxDocumentBytes: 768 * 1024, maxTotalBytes: 16 * 1024 * 1024, maxDocuments: 100, ...policyOverrides },
  checkpoints,
});

const memoryIo = () => {
  const files = new Map();
  const writes = [];
  return {
    files, writes,
    async read(name) {
      return files.has(name) ? { missing: false, data: files.get(name) } : { missing: true, data: null };
    },
    async write(name, text) {
      writes.push(name);
      files.set(name, text);
      return true;
    },
    async remove(name) {
      return files.delete(name);
    },
  };
};

test("codec round-trips documents and rejects tampering with structured reasons", async () => {
  const document = documentOf([checkpoint()]);
  const encoded = await encodeDocument(document, { codec: gzipCodec, sha256 });
  assert.equal(encoded.ok, true);
  const decoded = await decodeDocument(encoded.base64, { codec: gzipCodec, sha256 });
  assert.equal(decoded.ok, true);
  assert.deepEqual(decoded.document.checkpoints, document.checkpoints);

  const bytes = Buffer.from(encoded.base64, "base64");
  const notMagic = Buffer.from(bytes);
  notMagic.write("XXXX", 0, "utf8");
  const badMagic = await decodeDocument(notMagic.toString("base64"), { codec: gzipCodec, sha256 });
  assert.equal(badMagic.ok, false);
  assert.equal(badMagic.reason, "bad-magic");

  const notJson = Buffer.from(bytes);
  notJson[bytes.length - 1] ^= 0xff;
  const digestMismatch = await decodeDocument(notJson.toString("base64"), { codec: gzipCodec, sha256 });
  assert.equal(digestMismatch.ok, false);
  assert.ok(["digest-mismatch", "decompress-failed", "invalid-utf8", "invalid-json"].includes(digestMismatch.reason));

  const tooLarge = await decodeDocument(encoded.base64, {
    codec: gzipCodec, sha256, limits: { maxShardBase64Bytes: 16 },
  });
  assert.equal(tooLarge.ok, false);
  assert.equal(tooLarge.reason, "shard-too-large");

  const bomb = await decodeDocument(encoded.base64, {
    codec: gzipCodec, sha256, limits: { maxDecodedBytes: 4 },
  });
  assert.equal(bomb.ok, false);
  assert.ok(["decoded-too-large", "decompress-failed"].includes(bomb.reason));
});

test("parseCheckpoint enforces source/context/id bounds", () => {
  assert.equal(parseCheckpoint(checkpoint(), defaultHistoryLimits).ok, true);
  assert.equal(parseCheckpoint(checkpoint({ id: "x".repeat(40) }), defaultHistoryLimits).ok, false);
  assert.equal(parseCheckpoint(checkpoint({ source: "x".repeat(9000) }), defaultHistoryLimits).ok, false);
  assert.equal(parseCheckpoint(checkpoint({ display: "inline", slot: null }), defaultHistoryLimits).ok, false);
  assert.equal(parseCheckpoint(checkpoint({ context: { title: "t", headingPath: "", before: "", after: "", blockText: "" } }), defaultHistoryLimits).ok, true);
});

test("store appends, dedupes identical source+context and persists the index last", async () => {
  const io = memoryIo();
  const store = createFormulaHistoryStore({ io, codec: gzipCodec, sha256, clock: () => 5_000 });
  const first = await store.appendCheckpoint(checkpoint());
  assert.equal(first.ok, true);
  assert.equal(first.appended, true);
  assert.ok(io.files.has(`formula-history/${historyIndexFileName}`));
  assert.equal(io.writes[io.writes.length - 1], `formula-history/${historyIndexFileName}`, "index is written last");

  const duplicate = await store.appendCheckpoint(checkpoint({ capturedAt: 2_000 }));
  assert.equal(duplicate.ok, true);
  assert.equal(duplicate.appended, false, "identical source+context is deduped");
  const loaded = await store.loadDocument("doc-1");
  assert.equal(loaded.ok, true);
  assert.equal(loaded.document.checkpoints.length, 1);
  assert.equal(loaded.document.checkpoints[0].capturedAt, 2_000, "dedupe updates the timestamp");

  const stats = await store.stats();
  assert.equal(stats.ok, true);
  assert.equal(stats.documents, 1);
  assert.equal(stats.checkpoints, 1);
  assert.ok(stats.compressedBytes > 0);
});

test("store enforces per-formula retention and keeps the newest checkpoint", async () => {
  const io = memoryIo();
  const store = createFormulaHistoryStore({
    io, codec: gzipCodec, sha256, clock: () => 10_000,
    policy: { maxPerFormula: 2, maxAgeDays: 0, maxDocumentBytes: 768 * 1024, maxTotalBytes: 16 * 1024 * 1024, maxDocuments: 100 },
  });
  for (let index = 0; index < 5; index += 1) {
    const result = await store.appendCheckpoint(checkpoint({ id: `cp-${index}`, source: `\\t{${index}}`, capturedAt: index + 1 }));
    assert.equal(result.ok, true);
  }
  const loaded = await store.loadDocument("doc-1");
  assert.equal(loaded.ok, true);
  assert.equal(loaded.document.checkpoints.length, 2);
  assert.deepEqual(loaded.document.checkpoints.map((item) => item.source), ["\\t{3}", "\\t{4}"]);
});

test("store keeps LRU document eviction under the document cap", async () => {
  const io = memoryIo();
  const store = createFormulaHistoryStore({
    io, codec: gzipCodec, sha256, clock: (() => { let now = 1_000; return () => (now += 1_000); })(),
    policy: { maxPerFormula: 50, maxAgeDays: 0, maxDocumentBytes: 768 * 1024, maxTotalBytes: 16 * 1024 * 1024, maxDocuments: 2 },
  });
  for (const docId of ["doc-a", "doc-b", "doc-c"]) {
    const result = await store.appendCheckpoint(checkpoint({ id: `cp-${docId}`, docId, blockId: `b-${docId}` }));
    assert.equal(result.ok, true);
  }
  const stats = await store.stats();
  assert.equal(stats.ok, true);
  assert.equal(stats.documents, 2);
  const index = await store.loadIndex();
  assert.equal(index.ok, true);
  assert.deepEqual(index.index.documents.map((item) => item.docId), ["doc-b", "doc-c"]);
});

test("store repairs a missing shard summary and reports corrupt shards without overwriting", async () => {
  const io = memoryIo();
  const store = createFormulaHistoryStore({ io, codec: gzipCodec, sha256, clock: () => 2_000 });
  await store.appendCheckpoint(checkpoint());
  const shardName = `formula-history/${shardBasename((await sha256(new TextEncoder().encode("doc-1"))).slice(0, 16))}`;
  io.files.set(shardName, JSON.stringify({ data: "not-base64!!!" }));
  // A fresh instance has no in-memory cache, so loadDocument must read and reject the shard.
  const reader = createFormulaHistoryStore({ io, codec: gzipCodec, sha256, clock: () => 2_000 });
  const corrupt = await reader.loadDocument("doc-1");
  assert.equal(corrupt.ok, false);
  assert.equal(corrupt.reason, "shard-corrupt");
  io.files.delete(shardName);
  const repaired = await reader.loadDocument("doc-1");
  assert.equal(repaired.ok, true);
  assert.equal(repaired.missing, true);
  const index = await store.loadIndex();
  assert.equal(index.ok, true);
  assert.equal(index.index.documents.length, 0, "missing shard removes its summary");
});

test("clearAll removes shards and index contents; stats then report zero", async () => {
  const io = memoryIo();
  const store = createFormulaHistoryStore({ io, codec: gzipCodec, sha256, clock: () => 3_000 });
  await store.appendCheckpoint(checkpoint());
  assert.equal(io.files.size, 2);
  const cleared = await store.clearAll();
  assert.equal(cleared.ok, true);
  assert.equal(cleared.removed, 1);
  const stats = await store.stats();
  assert.equal(stats.ok, true);
  assert.equal(stats.documents, 0);
  assert.equal(stats.checkpoints, 0);
});

test("independent stores serialize changes and reread the latest index and shards after clear", async () => {
  const io = memoryIo();
  let time = 5_000;
  const make = () => createFormulaHistoryStore({ io, codec: gzipCodec, sha256, clock: () => time });
  const a = make();
  const b = make();
  const append = (store, id, offeredAt = ++time, docId = "doc-1") =>
    store.appendCheckpoint(checkpoint({ id, source: id, capturedAt: ++time, docId }), offeredAt);
  const read = async () => (await make().loadDocument("doc-1")).document.checkpoints.map(cp => cp.source);
  assert.equal((await append(a, "a1")).ok, true);
  assert.deepEqual(await read(), ["a1"]);
  assert.equal((await append(b, "b1")).ok, true);
  assert.deepEqual(await read(), ["a1", "b1"]);
  assert.equal((await append(a, "a2")).ok, true);
  assert.deepEqual(await read(), ["a1", "b1", "a2"]);
  const pendingAt = time++;
  assert.equal((await a.clearAll()).ok, true);
  assert.deepEqual(await read(), []);
  assert.equal((await b.stats()).documents, 0);
  assert.equal((await append(b, "b2")).ok, true);
  assert.equal((await append(a, "queued-before-clear", pendingAt)).reason, "cleared");
  assert.deepEqual(await read(), ["b2"]);
  const results = await Promise.all([append(a, "a3"), append(b, "b3"), append(a, "other", ++time, "doc-2")]);
  assert.ok(results.every(result => result.ok));
  assert.deepEqual(await read(), ["b2", "a3", "b3"]);
  const stats = await make().stats();
  assert.equal(stats.documents, 2);
  assert.equal(stats.checkpoints, 4);
});

test("inline snapshots survive codec round-trips without deduping against old or changed siblings", async () => {
  const io = memoryIo();
  const make = () => createFormulaHistoryStore({ io, codec: gzipCodec, sha256, clock: () => 5_000 });
  const store = make();
  const snapshots = [undefined, '["a"]', '["b"]'];
  for (const inlineSiblings of ["bad-json", '["draft"]', "[]"]) {
    const parsed = parseCheckpoint(checkpoint({ display: "inline", slot: 1, source: "draft",
      context: { ...checkpoint().context, inlineSiblings } }), defaultHistoryLimits);
    assert.equal(parsed.checkpoint.context.inlineSiblings, undefined);
  }
  for (const [index, inlineSiblings] of snapshots.entries()) {
    const cp = checkpoint({ id: String(index), display: "inline", slot: 1, capturedAt: index + 1,
      context: { ...checkpoint().context, inlineSiblings } });
    assert.equal((await store.appendCheckpoint(cp)).appended, true);
  }
  const loaded = await make().loadDocument("doc-1");
  assert.deepEqual(loaded.document.checkpoints.map(cp => cp.context.inlineSiblings), snapshots);
});

test("legacy shards normalize once, including sibling snapshots, and keep editor literals on resave", async () => {
  const options = {codec: gzipCodec, sha256};
  const legacy = documentOf([
    checkpoint({ id: "dom", source: "x &amp;= &quot;&amp;amp;&quot; /* &lt;eq:a&gt; */" }),
    checkpoint({ id: "draft", source: 'x &= "&amp;"' }),
    checkpoint({ id: "inline", display: "inline", slot: 1, source: "x &lt; y",
      context: { ...checkpoint().context, inlineSiblings: JSON.stringify(["a &amp; b"]) } }),
    checkpoint({ id: "literal", source: "&amp;lt;" }),
  ]);
  const bytes = await encodePayload(JSON.stringify(legacy), options);
  const result = await decodeDocument(bytes.base64, options);
  assert.ok(result.ok);
  const rows = Object.fromEntries(result.document.checkpoints.map(cp => [cp.id, cp]));
  assert.equal(rows.dom.source, 'x &= "&amp;" /* <eq:a> */');
  assert.equal(rows.draft.source, 'x &= "&amp;"');
  assert.equal(rows.literal.source, "&lt;");
  assert.equal(rows.inline.source, "x < y");
  assert.equal(rows.inline.context.inlineSiblings, JSON.stringify(["a & b"]));
  let markdown = "$$\nold\n$$";
  const restore = await restoreCheckpoint(rows.dom, { markdown: {
    readMarkdown: async () => markdown,
    writeMarkdown: async (_, next) => { markdown = next; },
  } });
  assert.ok(restore.ok);
  assert.equal(markdown, '$$\nx &= "&amp;" /* <eq:a> */\n$$');
  const saved = await encodeDocument(result.document, options);
  const reloaded = await decodeDocument(saved.base64, options);
  assert.deepEqual(reloaded.document, result.document);
});
