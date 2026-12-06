import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { webCryptoHint, webCryptoUnavailable } from '../../src/typst/runtime-assets.ts';

// Found on a second real host: over plain http:// on a LAN address the page is an
// insecure context, WebCrypto is missing, and the plugin could only say "requires
// WebCrypto SHA-256". The hint must exist and must tell the user what to change.

const repositoryRoot = fileURLToPath(new URL('../../', import.meta.url));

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

test('the hint names both the cause and the fixes', () => {
  assert.match(webCryptoHint, /安全上下文/);
  assert.match(webCryptoHint, /https:\/\//);
  assert.match(webCryptoHint, /localhost/);
  assert.match(webCryptoHint, /KaTeX/);
});

test('the diagnostic panel appends the hint for WebCrypto failures', () => {
  const source = readFileSync(join(repositoryRoot, 'src', 'renderer', 'diagnostic-view.ts'), 'utf8');
  assert.match(source, /outcome\.message\.includes\("WebCrypto"\)/);
  assert.match(source, /安全上下文/);
});
