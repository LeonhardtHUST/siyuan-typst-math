import { isFormulaProcessorName } from "../../renderer/math-source-template.ts";
import { parseMacroLines } from "./editor-form.ts";
import { type PresetLayerBody, type PresetState } from "./storage.ts";
import { type PresetTarget } from "./targets.ts";

export type ScopedPresetDraft = Readonly<{preamble:string; macros:string; processor?:string}>;
const sameTarget = (layer: NonNullable<PresetState["scoped"]>[number], target: PresetTarget) =>
  layer.scope === target.kind && layer.target.kind === target.kind && layer.target.id === target.id;

/** Snapshot all entries for the target (not just the last effective layer).
 * Compare semantics, ignoring only map key order. Retain other targets on save. */
export function scopedRevision(state: PresetState,target: PresetTarget): string {
  return JSON.stringify((state.scoped ?? []).filter(entry=>sameTarget(entry,target)).map(entry=>[
    entry.preamble ?? null, entry.processor === undefined ? [] : [entry.processor], Object.entries(entry.macros ?? {}).sort(([a],[b])=>a<b?-1:a>b?1:0),
  ]));
}

export function scopedDraft(state: PresetState,target: PresetTarget): ScopedPresetDraft {
  const entries=(state.scoped ?? []).filter(entry=>sameTarget(entry,target));
  const layer=entries[entries.length-1];
  return {preamble:layer?.preamble ?? "",macros:Object.entries(layer?.macros ?? {}).map(([name,value])=>`${name} = ${value}`).join("\n"), ...(layer?.processor === undefined ? {} : {processor:layer.processor ?? "-"})};
}

export function updateScopedPreset(state: PresetState,target: PresetTarget,expected: string,draft: ScopedPresetDraft):
  {ok:true;state:PresetState} | {ok:false;reason:"invalid-target"|"conflict"|"invalid-macros"|"invalid-processor"} {
  if (!["notebook","document","formula"].includes(target.kind) || !/^[0-9]{14}-[a-z0-9]{7}$/.test(target.id)) {
    return {ok:false,reason:"invalid-target"};
  }
  if (scopedRevision(state,target) !== expected) return {ok:false,reason:"conflict"};
  // The editor is line-based. Do not silently discard non-comment lines, an
  // empty value or duplicate names; user can correct them and save again.
  const activeLines=draft.macros.split(/\r?\n/).map(line=>line.trim()).filter(line=>line!==""&&!line.startsWith("#"));
  const macros=parseMacroLines(draft.macros);
  if (activeLines.length!==Object.keys(macros).length || Object.entries(macros).some(([key,value])=>
    !/^[A-Za-z_][A-Za-z0-9_]*(?:-[A-Za-z0-9_]+)*$/.test(key) || !value || key==="__proto__" || key==="constructor" || key==="prototype")) {
    return {ok:false,reason:"invalid-macros"};
  }
  const processor = draft.processor?.trim() ?? "";
  if (processor !== "" && processor !== "-" && !isFormulaProcessorName(processor)) return {ok:false,reason:"invalid-processor"};
  const next=(state.scoped ?? []).filter(entry=>!sameTarget(entry,target));
  const body: PresetLayerBody={...(draft.preamble.trim() ? {preamble:draft.preamble} : {}),
    ...(Object.keys(macros).length>0 ? {macros} : {}), ...(processor === "" ? {} : {processor:processor === "-" ? null : processor})};
  if (Object.keys(body).length>0) next.push({scope:target.kind,target:{...target},...body});
  return {ok:true,state:{...state,scoped:next}};
}
