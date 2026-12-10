import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdir, mkdtemp, readFile, readdir, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test, { after } from "node:test";

import { applyAssetStorageLayout, normalizeStorageMode } from "../../scripts/build-asset-storage.mjs";
import { verifyAssetStorage, verifyAssets } from "../../scripts/verify-assets.mjs";
import { loadManifest } from "../../scripts/verify-assets.mjs";

const temporaryDirectories = [];
after(async () => {
  for (const directory of temporaryDirectories) await rm(directory, { recursive: true, force: true });
});

const sha256 = (bytes) => createHash("sha256").update(bytes).digest("hex");
const compressible = Buffer.from("font payload ∫ 中文 龘\n".repeat(400));
const incompressible = Buffer.from(Array.from({ length: 96 }, (_, index) => (index * 37 + 11) & 0xff));

async function fixture({ assets = [{ path: "fonts/Test-Regular.ttf", bytes: compressible }] } = {}) {
  const root = await mkdtemp(join(tmpdir(), "typst-storage-"));
  temporaryDirectories.push(root);
  const dist = join(root, "dist");
  const lockPath = join(root, "assets-lock.json");
  await mkdir(join(dist, "fonts"), { recursive: true });
  await writeFile(join(dist, "index.js"), "module.exports = {};\n");
  const declared = [];
  for (const asset of assets) {
    await writeFile(join(dist, ...asset.path.split("/")), asset.bytes);
    declared.push({ path: asset.path, size: asset.bytes.length, sha256: sha256(asset.bytes) });
  }
  await writeFile(lockPath, `${JSON.stringify({
    schemaVersion: 1,
    sourceObservation: "local-snapshot",
    totalBytes: declared.reduce((sum, asset) => sum + asset.size, 0),
    assets: declared,
  }, null, 2)}\n`);
  return { root, dist, lockPath, declared };
}

test("packed layout writes a replayable manifest and removes the raw copies", async () => {
  const state = await fixture();
  const result = await applyAssetStorageLayout({ distDir: state.dist, lockManifestPath: state.lockPath, mode: "packed" });
  assert.equal(result.mode, "packed");
  assert.equal(result.packedAssets, 1);
  assert.equal(result.savedBytes, compressible.length - result.transportBytes);
  const lock = await loadManifest(state.lockPath);
  const storage = JSON.parse(await readFile(join(state.dist, "asset-storage.json"), "utf8"));
  const report = await verifyAssetStorage({ root: state.dist, manifest: lock, storage });
  assert.equal(report.ok, true, JSON.stringify(report.failures));
  assert.equal(report.transportBytes, result.transportBytes);
  await assert.rejects(stat(join(state.dist, "fonts", "Test-Regular.ttf")), { code: "ENOENT" });
  await assert.rejects(stat(join(state.dist, "fonts")), { code: "ENOENT" });
  assert.deepEqual((await readdir(join(state.dist, "packed-assets"))).length, 1);
});

test("packed layout is deterministic for the same inputs", async () => {
  const first = await fixture();
  const second = await fixture();
  await applyAssetStorageLayout({ distDir: first.dist, lockManifestPath: first.lockPath, mode: "packed" });
  await applyAssetStorageLayout({ distDir: second.dist, lockManifestPath: second.lockPath, mode: "packed" });
  const manifestA = await readFile(join(first.dist, "asset-storage.json"));
  const manifestB = await readFile(join(second.dist, "asset-storage.json"));
  assert.deepEqual(manifestA, manifestB);
  const entriesA = (await readdir(join(first.dist, "packed-assets"))).sort();
  const entriesB = (await readdir(join(second.dist, "packed-assets"))).sort();
  assert.deepEqual(entriesA, entriesB);
});

test("raw mode removes packed leftovers and keeps the locked raw tree", async () => {
  const state = await fixture();
  await mkdir(join(state.dist, "packed-assets"), { recursive: true });
  await writeFile(join(state.dist, "packed-assets", "stale.gz.bin"), "stale");
  await writeFile(join(state.dist, "asset-storage.json"), "{}\n");
  const result = await applyAssetStorageLayout({ distDir: state.dist, lockManifestPath: state.lockPath, mode: "raw" });
  assert.equal(result.mode, "raw");
  assert.equal(result.packedAssets, 0);
  const report = await verifyAssets({ root: state.dist, manifest: await loadManifest(state.lockPath) });
  assert.equal(report.ok, true, JSON.stringify(report.failures));
  await assert.rejects(stat(join(state.dist, "asset-storage.json")), { code: "ENOENT" });
  await assert.rejects(stat(join(state.dist, "packed-assets")), { code: "ENOENT" });
});

test("a non-compressible asset stays raw and the manifest covers the rest", async () => {
  const state = await fixture({
    assets: [
      { path: "fonts/Test-Regular.ttf", bytes: compressible },
      { path: "fonts/Small.ttf", bytes: incompressible },
    ],
  });
  const result = await applyAssetStorageLayout({ distDir: state.dist, lockManifestPath: state.lockPath, mode: "packed" });
  assert.equal(result.packedAssets, 1);
  assert.equal(result.rawAssets, 1);
  const lock = await loadManifest(state.lockPath);
  const storage = JSON.parse(await readFile(join(state.dist, "asset-storage.json"), "utf8"));
  const report = await verifyAssetStorage({ root: state.dist, manifest: lock, storage });
  assert.equal(report.ok, true, JSON.stringify(report.failures));
  assert.equal((await stat(join(state.dist, "fonts", "Small.ttf"))).size, incompressible.length);
});

test("refuses to pack a dist that does not carry the exact locked assets", async () => {
  const state = await fixture();
  await rm(join(state.dist, "fonts", "Test-Regular.ttf"));
  await assert.rejects(
    applyAssetStorageLayout({ distDir: state.dist, lockManifestPath: state.lockPath, mode: "packed" }),
    /exact locked raw assets/,
  );
});

test("rejects unknown storage modes", async () => {
  assert.equal(normalizeStorageMode(undefined), "packed");
  assert.equal(normalizeStorageMode("raw"), "raw");
  assert.throws(() => normalizeStorageMode("br"), /unknown asset storage mode/);
});

test("auto codec picks Brotli when smaller and vendors the decoder WASM", async () => {
  const state = await fixture();
  const result = await applyAssetStorageLayout({ distDir: state.dist, lockManifestPath: state.lockPath, codec: "auto" });
  assert.equal(result.codecs.br, 1);
  const storage = JSON.parse(await readFile(join(state.dist, "asset-storage.json"), "utf8"));
  assert.equal(storage.assets[0].transport.codec, "br");
  assert.match(storage.assets[0].transport.path, /\.br\.bin$/);
  const decoder = await stat(join(state.dist, "vendor", "brotli-dec.wasm"));
  assert.equal(decoder.size, 208439);
  const report = await verifyAssetStorage({ root: state.dist, manifest: await loadManifest(state.lockPath), storage });
  assert.equal(report.ok, true, JSON.stringify(report.failures));
  assert.equal(report.codecs.br, 1);
});

test("gzip codec mode keeps .gz.bin transports and no decoder", async () => {
  const state = await fixture();
  const result = await applyAssetStorageLayout({ distDir: state.dist, lockManifestPath: state.lockPath, codec: "gzip" });
  assert.equal(result.codecs.gzip, 1);
  const storage = JSON.parse(await readFile(join(state.dist, "asset-storage.json"), "utf8"));
  assert.equal(storage.assets[0].transport.codec, "gzip");
  assert.match(storage.assets[0].transport.path, /\.gz\.bin$/);
  await assert.rejects(stat(join(state.dist, "vendor", "brotli-dec.wasm")), { code: "ENOENT" });
});

test("raw mode removes a decoder left by an earlier packed build", async () => {
  const state = await fixture();
  await mkdir(join(state.dist, "vendor"), { recursive: true });
  await writeFile(join(state.dist, "vendor", "brotli-dec.wasm"), "stale decoder");
  await applyAssetStorageLayout({ distDir: state.dist, lockManifestPath: state.lockPath, mode: "raw" });
  await assert.rejects(stat(join(state.dist, "vendor", "brotli-dec.wasm")), { code: "ENOENT" });
});
