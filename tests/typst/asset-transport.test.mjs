import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import test from "node:test";
import { gzipSync } from "node:zlib";

import {
  assetStorageUrl, decodeAssetTransport, fetchAssetStorage, resolveAssetStorageMode,
} from "../../src/typst/asset-transport.ts";
import { transportPathFor, validateAssetStorage } from "../../src/typst/asset-storage.ts";

const sha256 = async (bytes) => createHash("sha256").update(new Uint8Array(bytes)).digest("hex");
const arrayBuffer = (bytes) => Uint8Array.from(bytes).buffer;
const raw = arrayBuffer(Buffer.from("完整中文覆盖 ∫ x² 龘 𠮷\n".repeat(400)));
const rawSha = await sha256(raw);
const lock = [{ path: "fonts/Test.otf", size: raw.byteLength, sha256: rawSha }];
const packed = arrayBuffer(gzipSync(new Uint8Array(raw), { level: 9 }));
const transportSha = await sha256(packed);
const entry = {
  path: "fonts/Test.otf",
  rawSize: raw.byteLength,
  rawSha256: rawSha,
  transport: {
    path: transportPathFor("fonts/Test.otf", transportSha),
    codec: "gzip",
    size: packed.byteLength,
    sha256: transportSha,
  },
};

test("source runs default to raw; explicit packed is honoured", () => {
  assert.equal(resolveAssetStorageMode(), "raw");
  assert.equal(resolveAssetStorageMode("packed"), "packed");
  assert.equal(resolveAssetStorageMode("raw"), "raw");
  assert.equal(resolveAssetStorageMode("bogus"), "raw");
});

test("storage manifest is fetched from the versioned base URL", async () => {
  const requested = [];
  const storage = await fetchAssetStorage({
    baseUrl: "https://example.test/plugins/siyuan-typst-math/",
    version: "9.9.9",
    lock,
    fetcher: async (url) => {
      requested.push(url);
      return { ok: true, arrayBuffer: async () => arrayBuffer(Buffer.from(JSON.stringify({ schema: 1, assets: [entry] }))) };
    },
  });
  assert.equal(requested.length, 1);
  assert.equal(requested[0], "https://example.test/plugins/siyuan-typst-math/asset-storage.json?v=9.9.9");
  assert.equal(storage.assets.length, 1);
});

test("storage manifest fetch fails closed on non-ok status and bad JSON", async () => {
  const fail = (response) => fetchAssetStorage({
    baseUrl: "https://example.test/plugins/siyuan-typst-math/",
    version: "9.9.9",
    lock,
    fetcher: async () => response,
  });
  await assert.rejects(fail({ ok: false, status: 404, arrayBuffer: async () => new ArrayBuffer(0) }), /status 404/);
  await assert.rejects(fail({ ok: true, arrayBuffer: async () => arrayBuffer(Buffer.from("{not json")) }), /not valid JSON/);
  await assert.rejects(
    fail({ ok: true, arrayBuffer: async () => arrayBuffer(Buffer.from(JSON.stringify({ schema: 1, assets: [] }))) }),
    /non-empty/,
  );
});

test("lossless decode replays the locked bytes", async () => {
  const decoded = await decodeAssetTransport(packed, entry, sha256);
  assert.deepEqual(new Uint8Array(decoded), new Uint8Array(raw));
});

test("rejects corrupt, truncated and re-digested transports", async () => {
  const corrupt = packed.slice(0);
  new Uint8Array(corrupt)[12] ^= 1;
  await assert.rejects(decodeAssetTransport(corrupt, entry, sha256), /does not match its digest/);
  await assert.rejects(decodeAssetTransport(packed.slice(1), entry, sha256), /has \d+ bytes, expected/);
  for (const tampered of [
    { ...entry, transport: { ...entry.transport, sha256: "0".repeat(64) } },
    { ...entry, rawSha256: "0".repeat(64) },
    { ...entry, rawSize: entry.rawSize - 1 },
  ]) {
    await assert.rejects(decodeAssetTransport(packed, tampered, sha256), /mismatch|budget|declared size|digest/);
  }
});

test("a fresh digest rejects decoder output that is not the locked asset", async () => {
  const wrongDigest = async () => "f".repeat(64);
  await assert.rejects(decodeAssetTransport(packed, entry, wrongDigest), /does not match its digest/);
});

test("manifest validation and URL helper reject unsafe values", () => {
  assert.equal(assetStorageUrl("https://cdn.test/pkg/", "1.2.3"), "https://cdn.test/pkg/asset-storage.json?v=1.2.3");
  assert.throws(() => validateAssetStorage({ schema: 1, assets: [{ ...entry, transport: { ...entry.transport, path: "x.gz.bin" } }] }, lock), /canonical/);
});

// --- brotli transport -------------------------------------------------------
import { readFile } from "node:fs/promises";
import { brotliCompressSync } from "node:zlib";
import { resetBrotliDecoderForTests } from "../../src/typst/brotli-decoder.ts";

const brotliRaw = arrayBuffer(Buffer.from("Brotli 传输 ∫ x² 龘 𠮷\n".repeat(600)));
const brotliRawSha = await sha256(brotliRaw);
const brotliTransport = arrayBuffer(brotliCompressSync(new Uint8Array(brotliRaw), {
  params: { 1: 11 }, // BROTLI_PARAM_QUALITY = 1
}));
const brotliTransportSha = await sha256(brotliTransport);
const brotliEntry = {
  path: "fonts/Test.otf",
  rawSize: brotliRaw.byteLength,
  rawSha256: brotliRawSha,
  transport: {
    path: transportPathFor("fonts/Test.otf", brotliTransportSha, "br"),
    codec: "br",
    size: brotliTransport.byteLength,
    sha256: brotliTransportSha,
  },
};
const brotliLock = [{ path: "fonts/Test.otf", size: brotliRaw.byteLength, sha256: brotliRawSha }];
const loadDecoderWasm = async () => {
  const bytes = await readFile(new URL("../../node_modules/brotli-dec-wasm/pkg/brotli_dec_wasm_bg.wasm", import.meta.url));
  return Uint8Array.from(bytes).buffer;
};

test("brotli transport decodes to the locked bytes", async () => {
  resetBrotliDecoderForTests();
  const decoded = await decodeAssetTransport(brotliTransport, brotliEntry, sha256, { brotliWasm: loadDecoderWasm });
  assert.deepEqual(new Uint8Array(decoded), new Uint8Array(brotliRaw));
  assert.equal(validateAssetStorage({ schema: 1, assets: [brotliEntry] }, brotliLock).assets[0].transport.codec, "br");
});

test("brotli transport requires a decoder and rejects corrupt input", async () => {
  resetBrotliDecoderForTests();
  await assert.rejects(decodeAssetTransport(brotliTransport, brotliEntry, sha256), /needs the Brotli decoder/);
  const truncated = brotliTransport.slice(0, brotliTransport.byteLength - 8);
  const shortenedEntry = {
    ...brotliEntry,
    transport: { ...brotliEntry.transport, size: truncated.byteLength, sha256: await sha256(truncated) },
  };
  await assert.rejects(
    decodeAssetTransport(truncated, shortenedEntry, sha256, { brotliWasm: loadDecoderWasm }),
    /decode|Brotli/,
  );
});
