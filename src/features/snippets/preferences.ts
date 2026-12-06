import { snippetIds, type SnippetId } from "./snippets.ts";
import { readPluginPrivateJson, type PluginPrivateJsonRead } from "../resources/plugin-private-json.ts";

export type SnippetPreference = Readonly<{
  id: SnippetId;
  category: string;
  /** Only draft-local Alt+digits are accepted; null disables the shortcut. */
  shortcut: string | null;
}>;
export type SnippetPreferences = Readonly<{ version: 1; items: readonly SnippetPreference[] }>;
export type SnippetPreferenceError = "invalid" | "duplicate-shortcut" | "unavailable" | "conflict" | "busy" | "unconfirmed";
export type SnippetPreferenceResult =
  | { readonly ok: true; readonly value: SnippetPreferences }
  | { readonly ok: false; readonly reason: SnippetPreferenceError };

export const snippetPreferencesFilename = "snippet-preferences.json";
export const defaultSnippetPreferences = (): SnippetPreferences => ({ version: 1,
  items: snippetIds.map((id, index) => ({id, category: "", shortcut: String(index + 1)})),
});

const record = (value: unknown): Record<string, unknown> | null =>
  value !== null && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : null;

/** Strict decode: unknown versions, unexpected fields, and duplicates are never repaired by overwriting. */
export function decodeSnippetPreferences(value: unknown): SnippetPreferenceResult {
  const body = record(value);
  if (body === null || body.version !== 1 || Object.keys(body).length !== 2 || !Array.isArray(body.items) ||
      body.items.length !== snippetIds.length) return {ok: false, reason: "invalid"};
  const items = new Map<SnippetId,SnippetPreference>();
  const shortcuts = new Set<string>();
  for (const raw of body.items) {
    const row = record(raw);
    if (row === null || Object.keys(row).length !== 3 || typeof row.id !== "string" ||
        !snippetIds.includes(row.id as SnippetId) || typeof row.category !== "string" || row.category.length > 64 ||
        /[\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/.test(row.category) ||
        (row.shortcut !== null && (typeof row.shortcut !== "string" || !/^[1-9]$/.test(row.shortcut)))) {
      return {ok:false,reason:"invalid"};
    }
    const id = row.id as SnippetId;
    if (items.has(id)) return {ok:false,reason:"invalid"};
    const shortcut = row.shortcut as string | null;
    if (shortcut !== null && shortcuts.has(shortcut)) return {ok:false,reason:"duplicate-shortcut"};
    if (shortcut !== null) shortcuts.add(shortcut);
    items.set(id,{id,category:row.category.trim().normalize("NFC"),shortcut});
  }
  return {ok:true,value:{version:1,items:snippetIds.map(id => items.get(id)!)}};
}

export type SnippetPreferenceRead = PluginPrivateJsonRead;
export const readSnippetPreferenceFile = (request: typeof fetch, pluginName: string): Promise<SnippetPreferenceRead> =>
  readPluginPrivateJson(request, pluginName, snippetPreferencesFilename);
export interface SnippetPreferenceStore {
  read(): Promise<SnippetPreferenceResult>;
  save(expected: SnippetPreferences, next: unknown): Promise<SnippetPreferenceResult>;
}

/** Uses fresh reads of a plugin-private preference file. The host has no atomic
 * CAS for plugin data. A local single-flight guard and readback are not CAS. */
export function createSnippetPreferenceStore(deps: {
  read: () => Promise<SnippetPreferenceRead>;
  write: (value: SnippetPreferences) => Promise<boolean>;
}): SnippetPreferenceStore {
  let inFlight = false;
  const read = async (): Promise<SnippetPreferenceResult> => {
    try {
      const result = await deps.read();
      return result.missing === true ? {ok:true,value:defaultSnippetPreferences()} : decodeSnippetPreferences(result.data);
    } catch { return {ok:false,reason:"unavailable"}; }
  };
  const same = (a: SnippetPreferences,b: SnippetPreferences) => JSON.stringify(a) === JSON.stringify(b);
  return {
    read,
    async save(expected, next) {
      const parsed = decodeSnippetPreferences(next);
      if (!parsed.ok) return parsed;
      if (inFlight) return {ok:false,reason:"busy"};
      inFlight = true;
      try {
        const prior = await read();
        if (!prior.ok) return prior;
        if (!same(prior.value,expected)) return {ok:false,reason:"conflict"};
        if (same(prior.value,parsed.value)) return prior;
        if (!await deps.write(parsed.value)) return {ok:false,reason:"unconfirmed"};
        // Missing supplies defaults for preflight, but cannot confirm a write.
        const receipt = await deps.read();
        if (receipt.missing !== false) return {ok:false,reason:"unconfirmed"};
        const confirmed = decodeSnippetPreferences(receipt.data);
        if (!confirmed.ok || !same(confirmed.value,parsed.value)) return {ok:false,reason:"unconfirmed"};
        return confirmed;
      } catch { return {ok:false,reason:"unconfirmed"}; }
      finally { inFlight = false; }
    },
  };
}
