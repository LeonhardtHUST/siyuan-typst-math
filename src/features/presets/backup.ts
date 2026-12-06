/**
 * E4-03: preset backup and restore.
 *
 * The symbol library is a *derived view* over the preset layers, so the thing to
 * back up and restore is the preset document itself (`presets.json`). This module
 * only reads and canonicalises a supplied backup; it never writes. A restore must
 * still go through the caller's verified save path (fresh read → compare → save →
 * read back), which is why nothing here touches storage.
 *
 * The format is the storage format, already versioned and migrated by
 * `migratePresetPayload`, so a backup written by an older version stays readable
 * and a file from the future fails closed instead of being half-applied.
 */

import { migratePresetPayload, serializePresetState, type PresetState } from "./storage.ts";

export const presetBackupLimits = Object.freeze({ bytes: 1024 * 1024 });

export type PresetBackupSummary = Readonly<{
  scopes: readonly string[];
  scopedTargets: number;
  macroCount: number;
  migratedFrom: number | null;
  bytes: number;
}>;

export type PresetBackupRead =
  | Readonly<{ ok: true; state: PresetState; canonical: string; summary: PresetBackupSummary }>
  | Readonly<{ ok: false; reason: "empty" | "too-large" | "encoding" | "invalid-json" | "unsupported" | "no-layers" }>;

const decoder = new TextDecoder("utf-8", { fatal: true });

const countMacros = (state: PresetState): number => {
  let total = 0;
  for (const layer of Object.values(state.layers)) total += Object.keys(layer?.macros ?? {}).length;
  for (const entry of state.scoped ?? []) total += Object.keys(entry.macros ?? {}).length;
  return total;
};

/**
 * Read a backup file. `bytes` is the raw file content, so encoding and size are
 * checked before parsing.
 */
export function readPresetBackup(bytes: Uint8Array | null | undefined): PresetBackupRead {
  if (!(bytes instanceof Uint8Array) || bytes.byteLength === 0) return { ok: false, reason: "empty" };
  if (bytes.byteLength > presetBackupLimits.bytes) return { ok: false, reason: "too-large" };
  let text: string;
  try {
    text = decoder.decode(bytes);
  } catch {
    return { ok: false, reason: "encoding" };
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return { ok: false, reason: "invalid-json" };
  }
  const migrated = migratePresetPayload(parsed);
  if (migrated.ok !== true) return { ok: false, reason: "unsupported" };
  const state = migrated.state;
  const scopes = Object.keys(state.layers);
  const scopedTargets = state.scoped?.length ?? 0;
  const macroCount = countMacros(state);
  // An empty document would silently wipe the current presets on restore, so it
  // is refused here rather than treated as a valid "backup of nothing".
  if (scopes.length === 0 && scopedTargets === 0) return { ok: false, reason: "no-layers" };
  return {
    ok: true,
    state,
    canonical: serializePresetState(state),
    summary: {
      scopes,
      scopedTargets,
      macroCount,
      migratedFrom: migrated.migratedFrom,
      bytes: bytes.byteLength,
    },
  };
}

/** Canonical backup text for the current state; identical to what storage writes. */
export function buildPresetBackup(state: PresetState): string {
  return serializePresetState(state);
}
