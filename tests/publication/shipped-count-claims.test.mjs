import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

// The release notes and the marketplace note both ship and both state how many
// files the asset lock covers. Those numbers are hand-written, so a lock update
// would leave the shipped documents describing a different package than the one
// they are attached to. This ties the printed counts to the lock itself.

const repositoryRoot = fileURLToPath(new URL('../../', import.meta.url));
const lock = JSON.parse(readFileSync(join(repositoryRoot, 'scripts', 'assets-lock.json'), 'utf8'));
const assets = lock.assets;
const fontCount = assets.filter((asset) => String(asset.path).startsWith('fonts/')).length;
const wasmCount = assets.filter((asset) => String(asset.path).endsWith('.wasm')).length;

test('the release notes state the real locked font and WASM counts', () => {
  const notes = readFileSync(join(repositoryRoot, 'RELEASE_NOTES.md'), 'utf8');
  const claim = /Verify all (\d+) fonts and (two|(\d+)) WASM binaries/.exec(notes);
  assert.ok(claim, 'RELEASE_NOTES.md must state how many fonts and WASM binaries the lock covers');
  assert.equal(Number(claim[1]), fontCount);
  const claimedWasm = claim[2] === 'two' ? 2 : Number(claim[3]);
  assert.equal(claimedWasm, wasmCount);
});

test('the marketplace note states the real total locked file count', () => {
  const marketplace = readFileSync(join(repositoryRoot, 'MARKETPLACE.md'), 'utf8');
  const claim = /锁内 (\d+) 个字体\/WASM 文件/.exec(marketplace);
  assert.ok(claim, 'MARKETPLACE.md must state how many locked files the build expects');
  assert.equal(Number(claim[1]), assets.length);
});

test('the lock splits cleanly into fonts, WASM and nothing else surprising', () => {
  assert.equal(fontCount + wasmCount, assets.length);
  assert.equal(new Set(assets.map((asset) => asset.path)).size, assets.length);
  for (const asset of assets) {
    assert.match(String(asset.sha256), /^[0-9a-f]{64}$/);
    assert.ok(Number.isSafeInteger(asset.size) && asset.size > 0);
  }
});
