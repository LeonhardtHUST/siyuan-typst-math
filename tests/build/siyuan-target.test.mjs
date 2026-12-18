import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolveTarget } from '../../scripts/sync-siyuan-target.mjs';

test('sync only the verified stock release behind the latest patch, without downgrades or digest drift', () => {
  const target = JSON.parse(readFileSync(new URL('../../siyuan-target.json', import.meta.url)));
  assert.match(target.version, /^\d+\.\d+\.\d+$/);
  assert.match(target.linuxSha256, /^[a-f0-9]{64}$/);
  const latest = {tag_name:'v3.10.0-p2', draft:false, prerelease:false};
  const sha = 'a'.repeat(64);
  const stock = {...latest, tag_name:'v3.10.0', assets:[
    {name:'siyuan-3.10.0-linux.tar.gz', state:'uploaded', digest:'sha256:' + sha},
  ]};
  function sync(previous, patch=latest, upstream=stock) {
    return resolveTarget(previous, path => {
      if (path === 'repos/LeonhardtHUST/siyuan-patch/releases/latest') return patch;
      assert.equal(path, 'repos/siyuan-note/siyuan/releases/tags/v3.10.0');
      return upstream;
    });
  }
  const next = sync({version:'3.9.9'});
  assert.deepEqual(next, {version:'3.10.0', linuxSha256:sha});
  assert.deepEqual(sync(next, {...latest, tag_name:'v3.10.0'}), next);
  assert.throws(() => sync({version:'4.0.0'}), /regressing/);
  assert.throws(() => sync({...next, linuxSha256:'b'.repeat(64)}), /changed/);
  assert.throws(() => sync(next, {...latest, tag_name:'v3.10.0-rc1'}), /Invalid/);
  assert.throws(() => sync(next, latest, {...stock, prerelease:true}), /stable/);
  assert.throws(() => sync(next, latest, {...stock, assets:[]}), /digest/);
});
