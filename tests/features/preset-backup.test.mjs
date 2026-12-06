import test from 'node:test';
import assert from 'node:assert/strict';
import { buildPresetBackup, presetBackupLimits, readPresetBackup } from '../../src/features/presets/backup.ts';
import { presetSchemaVersion, serializePresetState } from '../../src/features/presets/storage.ts';

const state = {
  version: presetSchemaVersion,
  layers: { global: { preamble: 'g', macros: { beta: '2', alpha: '1' } } },
  scoped: [
    { scope: 'document', target: { kind: 'document', id: '20261201000000-abcdefg' }, macros: { gamma: '3' } },
  ],
};
const encode = (text) => new TextEncoder().encode(text);

test('a current backup round-trips and reports what it contains', () => {
  const text = buildPresetBackup(state);
  const read = readPresetBackup(encode(text));
  assert.equal(read.ok, true);
  assert.deepEqual(read.summary.scopes, ['global']);
  assert.equal(read.summary.scopedTargets, 1);
  assert.equal(read.summary.macroCount, 3);
  assert.equal(read.summary.migratedFrom, null);
  assert.equal(read.canonical, serializePresetState(read.state), 'the canonical form is stable');
  // Restoring a canonical backup must be a no-op when written back verbatim.
  assert.equal(buildPresetBackup(read.state), text);
  assert.deepEqual(read.state.layers.global.macros, { alpha: '1', beta: '2' });
});

test('macros are canonicalised regardless of key order in the file', () => {
  const reordered = JSON.stringify({
    version: presetSchemaVersion,
    layers: { global: { macros: { alpha: '1', beta: '2' }, preamble: 'g' } },
    scoped: state.scoped,
  });
  const read = readPresetBackup(encode(reordered));
  assert.equal(read.ok, true);
  assert.equal(read.canonical, buildPresetBackup(state));
});

test('an older backup is migrated and reported, not rejected', () => {
  // v1 shape: two flat preamble fields.
  const legacy = JSON.stringify({ version: 1, globalPreamble: 'old' });
  const read = readPresetBackup(encode(legacy));
  assert.equal(read.ok, true);
  assert.equal(read.summary.migratedFrom, 1);
  assert.equal(read.state.layers.global.preamble, 'old');
  // v2 already uses the layers shape, so it normalises to the current version but
  // is not reported as a legacy migration (only v0/v1 are).
  const v2 = readPresetBackup(encode(JSON.stringify({ version: 2, layers: { global: { preamble: 'v2' } } })));
  assert.equal(v2.ok, true);
  assert.equal(v2.summary.migratedFrom, null);
  assert.equal(v2.state.layers.global.preamble, 'v2');
});

test('malformed, oversized, non-UTF-8 and empty backups are refused with a reason', () => {
  assert.deepEqual(readPresetBackup(null), { ok: false, reason: 'empty' });
  assert.deepEqual(readPresetBackup(new Uint8Array()), { ok: false, reason: 'empty' });
  assert.deepEqual(readPresetBackup(new Uint8Array(presetBackupLimits.bytes + 1)), { ok: false, reason: 'too-large' });
  assert.deepEqual(readPresetBackup(Uint8Array.of(0xff, 0xfe)), { ok: false, reason: 'encoding' });
  assert.deepEqual(readPresetBackup(encode('{')), { ok: false, reason: 'invalid-json' });
  assert.deepEqual(readPresetBackup(encode('{"version":999,"layers":{}}')), { ok: false, reason: 'unsupported' });
  assert.deepEqual(readPresetBackup(encode('{"version":4,"layers":{}}')), { ok: false, reason: 'no-layers' });
});

test('a backup from the current version with no content cannot silently wipe presets', () => {
  // `no-layers` is the guard: restoring this would replace a real configuration
  // with nothing, so it is refused instead of applied.
  assert.deepEqual(readPresetBackup(encode(buildPresetBackup({ version: presetSchemaVersion, layers: {} }))), {
    ok: false,
    reason: 'no-layers',
  });
});
