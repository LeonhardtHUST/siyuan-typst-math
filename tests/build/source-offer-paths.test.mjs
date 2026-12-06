import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

// OBL-15 revolves around a local source archive. A document that keeps linking a
// path that no longer exists reads as "the archive is here", which is exactly the
// wrong impression for a legal obligation. Anything referenced under `tmp/` must
// either exist or be disclosed as missing in the same document.

const repositoryRoot = fileURLToPath(new URL('../../', import.meta.url));
const docPath = join('docs', 'licenses', 'CORRESPONDING_SOURCE.md');
const text = readFileSync(join(repositoryRoot, docPath), 'utf8');

const referenced = [...new Set([...text.matchAll(/tmp\/[A-Za-z0-9._/-]+\.(?:tar\.gz|zip)/g)].map((match) => match[0]))];

test('every scratch archive the document points at either exists or is disclosed', () => {
  assert.ok(referenced.length > 0, 'the document should reference the local archive');
  const disclosed = /补充包路径已不存在|缺失/.test(text);
  const missing = referenced.filter((relative) => !existsSync(join(repositoryRoot, ...relative.split('/'))));
  if (missing.length > 0) {
    assert.equal(disclosed, true, `missing archive(s) must be disclosed in the document: ${missing.join(', ')}`);
  }
});

test('the document does not claim the local archive is available', () => {
  assert.equal(text.includes('归档已在本地生成'), true, 'the historical statement stays as history');
  assert.equal(
    /2026-12-06 复核：本工作区中该补充包路径已不存在/.test(text),
    true,
    'the review banner must state that the record cannot be reproduced locally',
  );
});
