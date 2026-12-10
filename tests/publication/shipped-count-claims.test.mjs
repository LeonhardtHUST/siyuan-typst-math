import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

// Guard any shipped explicit asset counts against drift. The marketplace guide
// can describe the locked assets without duplicating their count; release notes
// retain the original explicit count for the historical build.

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

test('the marketplace guide refers to locked assets and does not state a stale explicit count', () => {
  const marketplace = readFileSync(join(repositoryRoot, 'MARKETPLACE.md'), 'utf8');
  assert.match(marketplace,/build:offline[^\n]+已验证的本地资产/);
  for (const [,count] of marketplace.matchAll(/锁内 (\d+) 个字体\/WASM 文件/g)) {
    assert.equal(Number(count), assets.length);
  }
});

test('the lock splits cleanly into fonts, WASM and nothing else surprising', () => {
  assert.equal(fontCount + wasmCount, assets.length);
  assert.equal(new Set(assets.map((asset) => asset.path)).size, assets.length);
  for (const asset of assets) {
    assert.match(String(asset.sha256), /^[0-9a-f]{64}$/);
    assert.ok(Number.isSafeInteger(asset.size) && asset.size > 0);
  }
});
