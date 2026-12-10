import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { gzipSync } from "node:zlib";
import test from "node:test";

import {
  ASSET_STORAGE_SCHEMA, PACKED_TRANSPORT_PATH_PATTERN, findAssetStorageEntry, parseAssetStorage,
  serializeAssetStorage, transportPathFor, validateAssetStorage,
} from "../../src/typst/asset-storage.ts";

const sha256 = (bytes) => createHash("sha256").update(bytes).digest("hex");
const raw = Buffer.from("完整中文覆盖 ∫ x² 龘 𠮷\n".repeat(200));
const rawSha = sha256(raw);
const lock = [{ path: "fonts/Test.otf", size: raw.length, sha256: rawSha }];
const packed = gzipSync(raw, { level: 9 });
const transportSha = sha256(packed);
const validEntry = (overrides = {}) => ({
  path: "fonts/Test.otf",
  rawSize: raw.length,
  rawSha256: rawSha,
  transport: {
    path: transportPathFor("fonts/Test.otf", transportSha),
    codec: "gzip",
    size: packed.length,
    sha256: transportSha,
  },
  ...overrides,
});
const valid = () => ({ schema: ASSET_STORAGE_SCHEMA, assets: [validEntry()] });

test("transport names are canonical, deterministic and content addressed", () => {
  const name = transportPathFor("fonts/Noto.otf", "a".repeat(64));
  assert.equal(name, `packed-assets/fonts--Noto.otf.${"a".repeat(16)}.gz.bin`);
  assert.match(name, PACKED_TRANSPORT_PATH_PATTERN);
  const brotli = transportPathFor("fonts/Noto.otf", "b".repeat(64), "br");
  assert.equal(brotli, `packed-assets/fonts--Noto.otf.${"b".repeat(16)}.br.bin`);
  assert.match(brotli, PACKED_TRANSPORT_PATH_PATTERN);
});

test("accepts a manifest that replays the lock identity", () => {
  const storage = validateAssetStorage(valid(), lock);
  assert.equal(storage.assets.length, 1);
  assert.equal(storage.assets[0].rawSha256, rawSha);
  assert.equal(findAssetStorageEntry(storage, "fonts/Test.otf")?.transport.size, packed.length);
  assert.equal(findAssetStorageEntry(storage, "fonts/Other.otf"), undefined);
});

test("serialization round-trips through the parser", () => {
  const text = serializeAssetStorage(validateAssetStorage(valid(), lock));
  assert.deepEqual(parseAssetStorage(text, lock), validateAssetStorage(valid(), lock));
  assert.equal(text.endsWith("\n"), true);
});

const rejects = [
  ["non-object", "not an object", /JSON object/],
  ["wrong schema", { schema: 2, assets: [validEntry()] }, /schema/],
  ["extra top-level key", { ...valid(), extra: true }, /exactly the schema and assets/],
  ["empty assets", { schema: 1, assets: [] }, /non-empty array/],
  ["unknown logical path", { schema: 1, assets: [validEntry({ path: "fonts/Other.otf" })] }, /not a locked asset/],
  ["raw digest drift", { schema: 1, assets: [validEntry({ rawSha256: "b".repeat(64) })] }, /raw identity/],
  ["raw size drift", { schema: 1, assets: [validEntry({ rawSize: raw.length + 1 })] }, /raw identity/],
  ["unknown codec", { schema: 1, assets: [validEntry({ transport: { ...validEntry().transport, codec: "zstd" } })] }, /codec/],
  ["transport path traversal", { schema: 1, assets: [validEntry({ transport: { ...validEntry().transport, path: "../x.gz.bin" } })] }, /canonical packed asset name/],
  ["transport not smaller", { schema: 1, assets: [validEntry({ transport: { ...validEntry().transport, size: raw.length } })] }, /smaller than the raw asset/],
  ["transport digest format", { schema: 1, assets: [validEntry({ transport: { ...validEntry().transport, sha256: "XYZ" } })] }, /sha256/],
  ["transport extra key", { schema: 1, assets: [validEntry({ transport: { ...validEntry().transport, mode: "gzip" } })] }, /exactly path, codec, size and sha256/],
];
for (const [name, manifest, pattern] of rejects) {
  test(`rejects ${name}`, () => {
    assert.throws(() => validateAssetStorage(manifest, lock), pattern);
  });
}

test("rejects duplicated logical and transport paths", () => {
  const duplicated = (second) => ({ schema: 1, assets: [validEntry(), second] });
  assert.throws(() => validateAssetStorage(duplicated(validEntry()), lock), /duplicated/);
  const otherLock = [...lock, { path: "fonts/Second.otf", size: raw.length, sha256: rawSha }];
  const sameTransport = {
    ...validEntry(),
    path: "fonts/Second.otf",
  };
  assert.throws(
    () => validateAssetStorage({ schema: 1, assets: [validEntry(), sameTransport] }, otherLock),
    /transport path is duplicated/,
  );
});
