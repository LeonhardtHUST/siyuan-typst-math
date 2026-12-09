import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { hasCode, indexOfCode } from './source-assertions.mjs';

// E4-03 backup/restore: the pure format module has its own unit tests, but the
// guarantee that matters is the *restore* chain. A future edit that drops the
// readback comparison would still compile and still "work" — while silently
// accepting a restore the host never confirmed. This pins the chain.

const repositoryRoot = fileURLToPath(new URL('../../', import.meta.url));
const source = readFileSync(join(repositoryRoot, 'src', 'index.ts'), 'utf8');
const block = source.slice(source.indexOf('preset_backup_box = document.createElement'));

test('export reads fresh state and canonicalises it before downloading', () => {
  const exportHandler = block.slice(block.indexOf('preset_backup_export.addEventListener'), block.indexOf('preset_backup_import.addEventListener'));
  assert.equal(hasCode(exportHandler, 'read_fresh_presets()'), true);
  assert.equal(hasCode(exportHandler, 'buildPresetBackup(current.state)'), true);
  assert.equal(hasCode(exportHandler, 'triggerDownload('), true);
  assert.equal(hasCode(exportHandler, 'presets-backup-'), true, 'the download carries a recognisable name');
  // Nothing is written on export.
  assert.equal(hasCode(exportHandler, 'saveData('), false);
});

test('restore refuses to run beside a pending save', () => {
  const importHandler = block.slice(block.indexOf('preset_backup_input.addEventListener'));
  assert.equal(hasCode(importHandler, 'preset_save_pending'), true);
});

test('restore only accepts after a matching readback', () => {
  const importHandler = block.slice(block.indexOf('preset_backup_input.addEventListener'));
  const receiptAt = indexOfCode(importHandler, 'saveData("presets.json"');
  const readbackAt = indexOfCode(importHandler, 'read_fresh_presets()');
  const acceptAt = indexOfCode(importHandler, 'accept_confirmed_presets(');
  assert.ok(receiptAt > 0, 'restore must write through saveData');
  assert.ok(readbackAt > receiptAt, 'readback must follow the write');
  assert.ok(acceptAt > readbackAt, 'the view is updated only after the readback');
  assert.equal(hasCode(importHandler, 'serializePresetState(confirmed.state) !== parsed.canonical'), true, 'readback must be compared with the restored text');
  assert.equal(hasCode(importHandler, 'readPresetBackup(bytes)'), true);
  assert.equal(hasCode(importHandler, 'readPresetLayers(parsed.canonical)'), true);
  assert.equal(hasCode(importHandler, 'preset_backup_export.disabled = preset_backup_import.disabled = true'), true, 'actions are locked during restore');
});

test('a refused restore reports the reason and writes nothing', () => {
  const importHandler = block.slice(block.indexOf('preset_backup_input.addEventListener'));
  const refusal = importHandler.slice(indexOfCode(importHandler, 'if (parsed.ok !== true)'), indexOfCode(importHandler, 'preset_save_pending = true;'));
  assert.equal(hasCode(refusal, 'index.backupNotRestored'), true);
  assert.equal(hasCode(refusal, 'saveData('), false);
  assert.equal(hasCode(refusal, 'accept_confirmed_presets('), false);
});

test('a successful restore also refreshes the visible global fields', () => {
  const importHandler = block.slice(block.indexOf('preset_backup_input.addEventListener'));
  const acceptAt = indexOfCode(importHandler, 'accept_confirmed_presets(');
  const refreshAt = indexOfCode(importHandler, 'preset_preamble_area.value = restoredGlobal');
  const baselineAt = indexOfCode(importHandler, 'form_preset_baseline = [');
  assert.ok(refreshAt > acceptAt, 'the form is refreshed after the new layers are accepted');
  assert.ok(baselineAt > refreshAt, 'the baseline is taken from the refreshed fields, not the stale ones');
});

test('both handlers stop touching the view once the plugin is stopped', () => {
  const exportHandler = block.slice(block.indexOf('preset_backup_export.addEventListener'), block.indexOf('preset_backup_import.addEventListener'));
  assert.ok(indexOfCode(exportHandler, 'if (stopped) return;') > indexOfCode(exportHandler, 'read_fresh_presets()'), 'export checks stopped after its await');
  const importHandler = block.slice(block.indexOf('preset_backup_input.addEventListener'));
  const stoppedAt = indexOfCode(importHandler, 'if (stopped) return;');
  const acceptAt = indexOfCode(importHandler, 'accept_confirmed_presets(');
  assert.ok(stoppedAt > 0 && stoppedAt < acceptAt, 'restore must not accept layers after the plugin stopped');
});

test('backup and restore both disclose unsaved form edits', () => {
  const exportHandler = block.slice(block.indexOf('preset_backup_export.addEventListener'), block.indexOf('preset_backup_import.addEventListener'));
  assert.equal(hasCode(exportHandler, 'formDirty'), true, 'export warns that unsaved edits are excluded');
  const importHandler = block.slice(block.indexOf('preset_backup_input.addEventListener'));
  const editsAt = indexOfCode(importHandler, 'editsWerePending');
  const writeAt = indexOfCode(importHandler, 'preset_save_pending = true;');
  assert.ok(editsAt > 0 && editsAt < writeAt, 'the pending-edit flag is captured before the write replaces the form');
  assert.equal(hasCode(importHandler, 'index.unsaved-form-edits-were-replaced'), true);
});
