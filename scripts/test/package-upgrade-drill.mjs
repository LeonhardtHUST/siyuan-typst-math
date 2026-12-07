#!/usr/bin/env node
/**
 * File-level upgrade/rollback drill bound to a candidate archive.
 *
 * What this proves: the candidate package replaces an older one cleanly at the file
 * level — plugin.json/index.js land, user data survives, and rolling back restores the
 * previous tree. What it does NOT prove: that SiYuan itself loads and runs it. A real
 * host drill is still required for that, and the receipt says so.
 *
 *   node scripts/test/package-upgrade-drill.mjs --candidate <new.zip> --previous <old.zip> \
 *     [--out docs/engineering/evidence/E6-02/package-upgrade-rollback-<date>.json]
 */
import { createHash } from 'node:crypto';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { execFileSync } from 'node:child_process';

const args = process.argv.slice(2);
const option = (name) => {
  const index = args.indexOf(name);
  return index === -1 ? null : args[index + 1] ?? null;
};
const candidate = option('--candidate');
const previous = option('--previous');
const out = option('--out');
if (!candidate || !previous) {
  console.error('usage: node scripts/test/package-upgrade-drill.mjs --candidate <new.zip> --previous <old.zip> [--out <receipt.json>]');
  process.exit(2);
}
const sha256 = (path) => createHash('sha256').update(readFileSync(path)).digest('hex');

const work = mkdtempSync(join(tmpdir(), 'typst-upgrade-drill-'));
const install = join(work, 'plugin');
const userData = join(work, 'user-data');
const steps = [];
const step = (id, detail) => steps.push({ id, ok: true, detail });

try {
  mkdirSync(install, { recursive: true });
  mkdirSync(userData, { recursive: true });

  // A representative user-data file that must survive both directions.
  const presets = JSON.stringify({ version: 4, layers: { global: { preamble: '#let drill = 1' } } });
  writeFileSync(join(userData, 'presets.json'), presets);
  step('baseline', 'empty install directory plus a presets.json user-data file');

  const extract = (archive) => {
    rmSync(install, { recursive: true, force: true });
    mkdirSync(install, { recursive: true });
    execFileSync('unzip', ['-qq', archive, '-d', install]);
  };

  extract(previous);
  step('install-previous', 'unpacked the previous package into the install directory');

  extract(candidate);
  const manifest = JSON.parse(readFileSync(join(install, 'plugin.json'), 'utf8'));
  for (const required of ['index.js', 'typst-worker.mjs', 'plugin.json']) {
    if (!existsSync(join(install, required))) throw new Error(`candidate is missing ${required}`);
  }
  step('install-candidate', `unpacked the candidate; plugin.json version ${manifest.version}`);

  if (readFileSync(join(userData, 'presets.json'), 'utf8') !== presets) {
    throw new Error('user data changed during the upgrade');
  }
  step('data-survived-upgrade', 'presets.json is byte-identical after replacing the package');

  extract(previous);
  const rolledBack = JSON.parse(readFileSync(join(install, 'plugin.json'), 'utf8'));
  if (readFileSync(join(userData, 'presets.json'), 'utf8') !== presets) {
    throw new Error('user data changed during the rollback');
  }
  step('rollback', `restored the previous package; plugin.json version ${rolledBack.version}`);

  const receipt = {
    schema: 'typst-package-upgrade-rollback-drill/1',
    recordedAt: new Date().toISOString().slice(0, 10),
    passed: steps.every((entry) => entry.ok),
    environment: {
      host: 'local workstation, file-level package drill (no application host was started)',
      isolation: 'temporary directory under the system temp root; the real application workspace was not touched',
    },
    artifact: { path: candidate, sha256: sha256(candidate) },
    previousArtifact: { path: previous, sha256: sha256(previous) },
    steps,
    limits: [
      'file replacement only: it does not show that SiYuan loads or renders this build',
      'no preset-schema downgrade is exercised',
      'one host, two archives',
    ],
  };
  const text = `${JSON.stringify(receipt, null, 2)}\n`;
  if (out) {
    writeFileSync(resolve(out), text);
    console.log(`wrote ${out}`);
  }
  console.log(text);
} finally {
  rmSync(work, { recursive: true, force: true });
}
