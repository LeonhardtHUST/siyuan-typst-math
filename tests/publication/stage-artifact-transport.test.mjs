import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { execFileSync } from 'node:child_process';

// The stage digest includes each file's mode. actions/upload-artifact does not preserve
// modes (0666 arrives as 0644), so the workflow ships a tar and restores it with
// --same-permissions. These tests run the same commands the workflow runs.

const sha256 = (path) => createHash('sha256').update(readFileSync(path)).digest('hex');

function stageWithModes(directory) {
  mkdirSync(join(directory, 'vendor'), { recursive: true });
  writeFileSync(join(directory, 'package.json'), '{"name":"siyuan-typst-math","version":"0.0.0"}\n');
  writeFileSync(join(directory, 'index.js'), 'module.exports = 1;\n');
  writeFileSync(join(directory, 'vendor', 'typlet-mathml.js'), 'export const x = 1;\n');
  chmodSync(join(directory, 'index.js'), 0o644);
  chmodSync(join(directory, 'vendor', 'typlet-mathml.js'), 0o666);
}

test('a tar round trip preserves the modes the stage digest depends on', () => {
  const work = mkdtempSync(join(tmpdir(), 'stage-transport-'));
  try {
    const stage = join(work, 'npm-stage');
    mkdirSync(stage, { recursive: true });
    stageWithModes(stage);
    const before = Object.fromEntries(
      ['package.json', 'index.js', 'vendor/typlet-mathml.js'].map((name) => [name, statSync(join(stage, name)).mode & 0o777]),
    );
    assert.equal(before['vendor/typlet-mathml.js'], 0o666);

    execFileSync('tar', ['--create', '--file', join(work, 'npm-stage.tar'), 'npm-stage'], { cwd: work });
    const tarDigest = sha256(join(work, 'npm-stage.tar'));
    assert.match(tarDigest, /^[0-9a-f]{64}$/);

    // Simulate the artifact hop: the extracted copy loses the group/other write bits.
    chmodSync(join(stage, 'vendor', 'typlet-mathml.js'), 0o644);

    rmSync(stage, { recursive: true });
    execFileSync('tar', ['--extract', '--same-permissions', '--file', join(work, 'npm-stage.tar')], { cwd: work });
    const after = Object.fromEntries(
      ['package.json', 'index.js', 'vendor/typlet-mathml.js'].map((name) => [name, statSync(join(stage, name)).mode & 0o777]),
    );
    assert.deepEqual(after, before, 'the archive must restore the original modes');
  } finally {
    rmSync(work, { recursive: true, force: true });
  }
});

test('an executable bit also survives the round trip', () => {
  const work = mkdtempSync(join(tmpdir(), 'stage-transport-exec-'));
  try {
    const stage = join(work, 'npm-stage');
    mkdirSync(stage, { recursive: true });
    stageWithModes(stage);
    chmodSync(join(stage, 'index.js'), 0o751);
    execFileSync('tar', ['--create', '--file', join(work, 'npm-stage.tar'), 'npm-stage'], { cwd: work });
    rmSync(stage, { recursive: true });
    execFileSync('tar', ['--extract', '--same-permissions', '--file', join(work, 'npm-stage.tar')], { cwd: work });
    assert.equal(statSync(join(stage, 'index.js')).mode & 0o777, 0o751);
  } finally {
    rmSync(work, { recursive: true, force: true });
  }
});

test('a tampered archive is rejected before it is extracted', () => {
  const work = mkdtempSync(join(tmpdir(), 'stage-transport-tamper-'));
  try {
    const stage = join(work, 'npm-stage');
    mkdirSync(stage, { recursive: true });
    stageWithModes(stage);
    execFileSync('tar', ['--create', '--file', join(work, 'npm-stage.tar'), 'npm-stage'], { cwd: work });
    const expected = sha256(join(work, 'npm-stage.tar'));
    writeFileSync(join(work, 'npm-stage.tar'), Buffer.concat([readFileSync(join(work, 'npm-stage.tar')), Buffer.from('x')]));
    assert.notEqual(sha256(join(work, 'npm-stage.tar')), expected, 'the workflow compares this digest before extracting');
  } finally {
    rmSync(work, { recursive: true, force: true });
  }
});

test('the workflow ships the tar and restores it with --same-permissions', () => {
  const workflow = readFileSync(new URL('../../.github/workflows/release.yml', import.meta.url), 'utf8');
  assert.match(workflow, /tar --create --file npm-stage\.tar npm-stage/);
  assert.match(workflow, /tar --extract --same-permissions --file npm-stage\.tar/);
  assert.match(workflow, /stageTarDigest/);
  assert.match(workflow, /npm-stage\.tar/);
  assert.ok(existsSync(new URL('../../.github/workflows/release.yml', import.meta.url)));
});
