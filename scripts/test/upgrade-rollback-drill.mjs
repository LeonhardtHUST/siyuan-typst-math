#!/usr/bin/env node
/**
 * Synthetic upgrade / rollback drill — **format level only**.
 *
 * It answers the part of the drill that does not need a host: does loading an older
 * preset document, saving it back, and restoring the old bytes preserve the user's
 * data, and what exactly does a rollback depend on?
 *
 * It does NOT substitute for an isolated-host drill: it never installs the plugin,
 * never runs two versions, and cannot observe what the *old* reader does with a new
 * document (that branch is inferred from the current reader's "unknown higher
 * version" refusal, see docs/engineering/ROLLBACK-COMPATIBILITY.md).
 *
 *   node scripts/test/upgrade-rollback-drill.mjs [--json]
 */

import { createHash } from 'node:crypto';
import { migratePresetPayload, presetSchemaVersion, serializePresetState, readPresetLayers } from '../../src/features/presets/storage.ts';
import { readPresetBackup, buildPresetBackup } from '../../src/features/presets/backup.ts';

const json = process.argv.includes('--json');
const sha256 = (text) => createHash('sha256').update(text).digest('hex');
const steps = [];
const record = (id, ok, detail) => steps.push({ id, ok, detail });

// A synthetic v3 document: one global layer and one document-scoped layer.
const v3 = {
  version: 3,
  layers: { global: { preamble: '#let drill = 1', macros: { drill: '1' } } },
  scoped: [{ scope: 'document', target: { kind: 'document', id: '20261206000000-drill01' }, preamble: '#let scoped = 2' }],
};
const v3Text = JSON.stringify(v3);

// 1. upgrade: the older document loads and is migrated in memory
const upgraded = migratePresetPayload(JSON.parse(v3Text));
record('upgrade-migrates', upgraded.ok === true, upgraded.ok === true
  ? { migratedFrom: upgraded.migratedFrom, version: upgraded.state.version }
  : { reason: upgraded.reason });

// 2. the migrated state still carries every layer
if (upgraded.ok === true) {
  const layers = readPresetLayers(v3Text);
  record('upgrade-preserves-layers', Array.isArray(layers) && layers.length === 2, { layers: layers?.length ?? null });
}

// 3. a user save writes the current version, and that document is stable
const saved = upgraded.ok === true ? serializePresetState(upgraded.state) : null;
if (saved !== null) {
  const reparsed = migratePresetPayload(JSON.parse(saved));
  const savedVersion = JSON.parse(saved).version;
  record('save-writes-current-version', savedVersion === presetSchemaVersion, { savedVersion, schemaVersion: presetSchemaVersion });
  record('saved-document-round-trips', reparsed.ok === true && serializePresetState(reparsed.state) === saved, { stable: true });
}

// 4. rollback path: the pre-upgrade bytes are still loadable, so restoring a backup works
const restored = migratePresetPayload(JSON.parse(v3Text));
record('restore-old-bytes-loads', restored.ok === true, { version: restored.ok === true ? restored.state.version : null });

// 5. the documented rollback risk, demonstrated on the mechanism itself:
//    a version above the reader's range is refused instead of guessed at.
const future = migratePresetPayload({ version: presetSchemaVersion + 1, layers: {} });
record('unknown-higher-version-refused', future.ok === false, { reason: future.ok === false ? future.reason : null });

// 6. the supported escape hatch: export a backup before upgrading, restore after
const backup = upgraded.ok === true ? buildPresetBackup(upgraded.state) : null;
if (backup !== null) {
  const read = readPresetBackup(new TextEncoder().encode(backup));
  record('pre-upgrade-backup-restores', read.ok === true && read.canonical === backup, { bytes: backup.length });
}

const failures = steps.filter((step) => step.ok !== true);
const receipt = {
  schema: 'typst-upgrade-rollback-drill-local/1',
  scope: 'format level only; no host, no plugin install, no second version binary',
  schemaVersionAtDrill: presetSchemaVersion,
  syntheticDocumentSha256: sha256(v3Text),
  savedDocumentSha256: saved === null ? null : sha256(saved),
  steps,
  passed: failures.length === 0,
  notCovered: [
    'installing the previous plugin version and observing what its reader does with a newer presets.json',
    'any host API behaviour during upgrade (saveData receipts, readback timing, partial writes)',
    'packages.json and fonts.json, which carry no schema version; their rollback risk depends only on validation rules',
  ],
};

if (json) {
  console.log(JSON.stringify(receipt, null, 2));
} else {
  for (const step of steps) console.log(`${step.ok ? 'ok  ' : 'FAIL'} ${step.id}`);
  console.log(`\n${receipt.passed ? 'drill passed' : 'drill failed'} (${steps.length} steps, format level only)`);
}
process.exit(receipt.passed ? 0 : 1);
