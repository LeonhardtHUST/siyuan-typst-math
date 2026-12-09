import assert from 'node:assert/strict';
import test from 'node:test';
import {
  applyCheckpointRetention,
  normalizeRetentionPolicy,
  trimCheckpointsToFit,
} from '../../src/features/formula-history/retention.ts';
import { defaultHistoryLimits, defaultRetentionPolicy } from '../../src/features/formula-history/types.ts';

const checkpoint = (id, overrides = {}) => ({
  id,
  capturedAt: 1,
  docId: 'doc',
  blockId: 'block',
  display: 'block',
  slot: null,
  source: `\\t{${id}}`,
  mode: 'typst',
  context: { title: '', headingPath: '', before: '', after: '', blockText: '' },
  ...overrides,
});

test('maxAgeDays=0 means never age out, not one day', () => {
  const policy = normalizeRetentionPolicy({ ...defaultRetentionPolicy, maxAgeDays: 0, maxPerFormula: 50 });
  assert.equal(policy.maxAgeDays, 0);
  const old = checkpoint('old', { capturedAt: 1 });
  const result = applyCheckpointRetention([old], policy, 10 ** 12);
  assert.equal(result.kept.length, 1);
  assert.equal(result.dropped.length, 0);
});

test('single-document total checkpoint cap keeps the newest per formula and bounds the shard', () => {
  const policy = normalizeRetentionPolicy({ ...defaultRetentionPolicy, maxPerFormula: 50, maxAgeDays: 0 });
  const checkpoints = [];
  for (let block = 0; block < 100; block += 1) {
    for (let index = 0; index < 50; index += 1) {
      checkpoints.push(checkpoint(`b${block}-${index}`, { blockId: `b${block}`, capturedAt: block * 1000 + index }));
    }
  }
  const result = applyCheckpointRetention(checkpoints, policy, 10 ** 12);
  assert.ok(result.kept.length <= defaultHistoryLimits.maxCheckpointsPerDocument);
  assert.equal(result.kept.length, defaultHistoryLimits.maxCheckpointsPerDocument);
  for (let block = 0; block < 100; block += 1) {
    assert.ok(result.kept.some((item) => item.blockId === `b${block}` && item.id === `b${block}-49`), `missing newest of b${block}`);
  }
});

test('total cap follows injected limits, not only the production default', () => {
  const policy = normalizeRetentionPolicy({ ...defaultRetentionPolicy, maxPerFormula: 10, maxAgeDays: 0 });
  const checkpoints = [];
  for (let block = 0; block < 20; block += 1) {
    for (let index = 0; index < 10; index += 1) {
      checkpoints.push(checkpoint(`b${block}-${index}`, { blockId: `b${block}`, capturedAt: block * 1000 + index }));
    }
  }
  const result = applyCheckpointRetention(checkpoints, policy, 10 ** 12, {
    ...defaultHistoryLimits,
    maxCheckpointsPerDocument: 25,
  });
  assert.equal(result.kept.length, 25);
});

test('trim stops on a non-finite measurement instead of computing a NaN batch', async () => {
  const checkpoints = Array.from({ length: 10 }, (_, index) => checkpoint(`c-${index}`, { capturedAt: index }));
  const result = await trimCheckpointsToFit(checkpoints, 1, async () => Number.POSITIVE_INFINITY);
  assert.equal(result.fits, false);
  assert.equal(result.kept.length, 1, 'only the protected newest survives');
  assert.equal(result.dropped.length, 9);
  assert.equal(result.kept[0].id, 'c-9');
});
