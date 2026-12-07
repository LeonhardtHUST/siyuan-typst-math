#!/usr/bin/env node
/**
 * Refuse to publish the repository root.
 *
 * The publishable artifact is the npm staging tree built by
 * `scripts/publication/npm-stage.mjs` (index.js, typst-worker.mjs, fonts/, wasm/…).
 * Publishing from the repository root ships the source tree instead — it happened
 * once with 0.1.0, so the mistake is now blocked mechanically rather than documented.
 */
import { existsSync } from 'node:fs';
import { join } from 'node:path';

const required = ['index.js', 'typst-worker.mjs', 'plugin.json'];
const missing = required.filter((name) => !existsSync(join(process.cwd(), name)));

if (missing.length > 0) {
  console.error(
    [
      'refusing to publish: this directory is not a plugin package.',
      `missing: ${missing.join(', ')}`,
      'publish the staged tree instead:',
      '  node scripts/publication/npm-stage.mjs --verify <stage-dir>',
      '  cd <stage-dir> && npm publish --access public',
    ].join('\n'),
  );
  process.exit(1);
}
