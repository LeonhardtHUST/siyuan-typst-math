import test from 'node:test';
import assert from 'node:assert/strict';
import { webCryptoUnavailable } from '../../src/typst/runtime-assets.ts';

test('WebCrypto absence is detected from the environment', () => {
  const original = globalThis.crypto;
  try {
    Object.defineProperty(globalThis, 'crypto', { value: {}, configurable: true });
    assert.equal(webCryptoUnavailable(), true);
  } finally {
    Object.defineProperty(globalThis, 'crypto', { value: original, configurable: true });
  }
  // Node provides WebCrypto, so a normal environment reports it as available.
  assert.equal(webCryptoUnavailable(), false);
});
