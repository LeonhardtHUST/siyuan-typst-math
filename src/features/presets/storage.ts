/**
 * E3-01 的预设存储与**版本迁移**。
 *
 * 设计原则（对应「版本迁移」验收与仓库一贯口径）：
 *   1. 迁移要么**完整成功**，要么**原样拒绝**——绝不半迁移（半残数据比不迁移更危险）；
 *   2. 遇到未知的更高版本时**拒绝**而不是猜，让用户/未来版本处理；
 *   3. 迁移可重复执行（幂等）：同一份旧数据迁移两次结果相同。
 *
 * 本模块不碰存储介质：只做「JSON 文本 ↔ 结构化状态」的迁移与校验，落盘由调用方负责。
 */
import type { PresetLayer, PresetScope } from "./presets.ts";
import { isFormulaProcessorName } from "../../renderer/math-source-template.ts";

/** 当前 schema 版本。任何结构变化都要 +1 并补一条迁移分支。 */
export const presetSchemaVersion = 4;

export type PresetLayerBody = { readonly preamble?: string; readonly macros?: Readonly<Record<string, string>>; readonly processor?: string | null };

export type PresetState = {
  readonly version: number;
  /** 全局/内置等"无具体目标"的层，按 scope 键存放（保持既有形态）。 */
  readonly layers: Readonly<Partial<Record<PresetScope, PresetLayerBody>>>;
  /**
   * v3 起：带具体目标（笔记本/文档/公式）的层。
   * 放在数组里而不是 layers 对象里，是因为同一个 scope 可以有多份（每个文档一份）。
   */
  readonly scoped?: readonly {
    readonly scope: PresetScope;
    readonly target: { readonly kind: "notebook" | "document" | "formula"; readonly id: string };
    readonly preamble?: string;
    readonly macros?: Readonly<Record<string, string>>;
    readonly processor?: string | null;
  }[];
};

export type PresetMigrationResult =
  | { readonly ok: true; readonly state: PresetState; readonly migratedFrom: number | null }
  | { readonly ok: false; readonly reason: string };

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const readPreamble = (value: unknown): string | undefined =>
  typeof value === "string" && value.length > 0 ? value : undefined;

const readMacros = (value: unknown): Record<string, string> | undefined => {
  if (!isRecord(value)) return undefined;
  const entries = Object.entries(value);
  if (entries.some(([,expansion]) => typeof expansion !== "string")) return undefined;
  return entries.length > 0 ? Object.fromEntries(entries) as Record<string,string> : undefined;
};

/** 校验 v2 结构；任何字段类型不符都整体拒绝。 */
const readFlatLayers = (raw: Record<string, unknown>, version: number): PresetMigrationResult => {
  if (!isRecord(raw.layers)) {
    return { ok: false, reason: "layers 缺失或不是对象" };
  }
  const layers: Record<string, PresetLayerBody> = {};
  for (const [scope, value] of Object.entries(raw.layers)) {
    if (!["builtin", "global", "notebook", "document", "formula"].includes(scope) || !isRecord(value) ||
        Object.keys(value).some(key => key !== "preamble" && key !== "macros" && !(version === 4 && key === "processor"))) {
      return { ok: false, reason: "预设层名称或结构非法" };
    }
    const preamble = readPreamble(value.preamble);
    const macros = readMacros(value.macros);
    if (value.preamble !== undefined && preamble === undefined && value.preamble !== "") {
      return { ok: false, reason: `层 ${scope} 的 preamble 类型非法` };
    }
    if (value.macros !== undefined && (!isRecord(value.macros) || (macros === undefined && Object.keys(value.macros).length > 0))) {
      return { ok: false, reason: `层 ${scope} 的 macros 类型非法` };
    }
    const processor = value.processor;
    if (processor !== undefined && processor !== null && !isFormulaProcessorName(processor)) return { ok:false, reason:"Invalid processor name" };
    if (preamble === undefined && macros === undefined && processor === undefined) continue;
    layers[scope] = { ...(preamble === undefined ? {} : { preamble }), ...(macros === undefined ? {} : { macros }), ...(processor === undefined ? {} : { processor:processor as string | null }) };
  }
  return { ok: true, state: { version: presetSchemaVersion, layers }, migratedFrom: null };
};

/**
 * 把任意历史形态的预设数据迁移到当前版本。
 * 支持：v0（裸 `{preamble}`）、v1（`{version:1, globalPreamble, documentPreamble?}`）、v2。
 */
export const migratePresetPayload = (raw: unknown): PresetMigrationResult => {
  if (!isRecord(raw)) {
    return { ok: false, reason: "预设数据不是对象" };
  }
  const version = raw.version;
  if (version !== undefined && typeof version !== "number") {
    return { ok: false, reason: "version 字段不是数字" };
  }
  if (typeof version === "number" && version > presetSchemaVersion) {
    return { ok: false, reason: `未知的更高版本 ${version}（当前支持到 ${presetSchemaVersion}），拒绝猜测` };
  }

  // v0：只有 preamble 字段（最早期的单层形态）
  if (version === undefined) {
    if (Object.keys(raw).length !== 1 || (raw.preamble === undefined && raw.globalPreamble === undefined)) {
      return { ok: false, reason: "既没有 version 也没有可识别的旧字段" };
    }
    const preamble = readPreamble(raw.preamble) ?? readPreamble(raw.globalPreamble);
    if (preamble === undefined) {
      return { ok: false, reason: "旧形态的 preamble 类型非法" };
    }
    return { ok: true, state: { version: presetSchemaVersion, layers: { global: { preamble } } }, migratedFrom: 0 };
  }

  // v1：globalPreamble / documentPreamble 两个平铺字段
  if (version === 1) {
    if (Object.keys(raw).some(key => key !== "version" && key !== "globalPreamble" && key !== "documentPreamble")) {
      return { ok: false, reason: "v1 含未知字段，未覆盖" };
    }
    const layers: Record<string, { preamble?: string; macros?: Record<string, string> }> = {};
    const global = readPreamble(raw.globalPreamble);
    const document = readPreamble(raw.documentPreamble);
    if (raw.globalPreamble !== undefined && global === undefined) {
      return { ok: false, reason: "v1 的 globalPreamble 类型非法" };
    }
    if (raw.documentPreamble !== undefined && document === undefined) {
      return { ok: false, reason: "v1 的 documentPreamble 类型非法" };
    }
    if (global !== undefined) layers.global = { preamble: global };
    if (document !== undefined) layers.document = { preamble: document };
    return { ok: true, state: { version: presetSchemaVersion, layers }, migratedFrom: 1 };
  }

  if (version !== 2 && version !== 3 && version !== 4) return { ok: false, reason: "不支持的预设版本" };
  if (Object.keys(raw).some(key => key !== "version" && key !== "layers" && !(version >= 3 && key === "scoped"))) {
    return { ok: false, reason: "预设含未知字段，未覆盖" };
  }
  const flat = readFlatLayers(raw,version);
  if (flat.ok !== true) return flat;
  // v3：额外解析 scoped 数组；结构非法时**整体拒绝**（与"绝不半迁移"一致）。
  if (version >= 3 && raw.scoped !== undefined) {
    if (!Array.isArray(raw.scoped)) return { ok: false, reason: "v3 的 scoped 必须是数组" };
    const scoped: NonNullable<PresetState["scoped"]>[number][] = [];
    for (const [index, entry] of raw.scoped.entries()) {
      if (!isRecord(entry) || Object.keys(entry).some(key => !["scope","target","preamble","macros"].includes(key) && !(version === 4 && key === "processor"))) {
        return { ok: false, reason: `scoped[${index}] 含未知结构` };
      }
      const scope = entry.scope;
      if (typeof scope !== "string" || !["builtin", "global", "notebook", "document", "formula"].includes(scope)) {
        return { ok: false, reason: `scoped[${index}].scope 非法` };
      }
      const target = entry.target;
      if (!isRecord(target) || Object.keys(target).length !== 2 || typeof target.id !== "string" || target.id.length === 0) {
        return { ok: false, reason: `scoped[${index}].target 非法` };
      }
      const kind = target.kind;
      if (kind !== "notebook" && kind !== "document" && kind !== "formula") {
        return { ok: false, reason: `scoped[${index}].target.kind 非法` };
      }
      const preamble = readPreamble(entry.preamble);
      const macros = readMacros(entry.macros);
      if (entry.preamble !== undefined && preamble === undefined) {
        return { ok: false, reason: `scoped[${index}].preamble 类型非法` };
      }
      if (entry.macros !== undefined && macros === undefined) {
        return { ok: false, reason: `scoped[${index}].macros 类型非法` };
      }
      const processor = entry.processor;
      if (processor !== undefined && processor !== null && !isFormulaProcessorName(processor)) return { ok:false, reason:"Invalid scoped processor name" };
      if (preamble === undefined && macros === undefined && processor === undefined) continue;
      scoped.push({
        scope: scope as PresetScope,
        target: { kind, id: target.id },
        ...(preamble === undefined ? {} : { preamble }),
        ...(macros === undefined ? {} : { macros }),
        ...(processor === undefined ? {} : { processor:processor as string | null }),
      });
    }
    return { ok: true, state: { ...flat.state, version: presetSchemaVersion, scoped }, migratedFrom: flat.migratedFrom };
  }
  return flat;
};

/** 序列化为当前版本的 JSON 文本（键顺序稳定，便于 diff 与指纹复现）。 */
export const serializePresetState = (state: PresetState): string => {
  const scopes: PresetScope[] = ["builtin", "global", "notebook", "document", "formula"];
  const layers: Record<string, unknown> = {};
  for (const scope of scopes) {
    const layer = state.layers[scope];
    if (layer === undefined) continue;
    const entry: Record<string, unknown> = {};
    if (layer.preamble !== undefined) entry.preamble = layer.preamble;
    if (layer.macros !== undefined) {
      const macros = layer.macros;
      entry.macros = Object.fromEntries(Object.keys(macros).sort().map(name=>[name,macros[name]]));
    }
    if (layer.processor !== undefined) entry.processor = layer.processor;
    layers[scope] = entry;
  }
  const scoped = (state.scoped ?? []).map((entry) => ({
    scope: entry.scope,
    target: { kind: entry.target.kind, id: entry.target.id },
    ...(entry.processor === undefined ? {} : {processor:entry.processor}),
    ...(entry.preamble === undefined ? {} : { preamble: entry.preamble }),
    ...(entry.macros === undefined ? {} : {
      macros: Object.fromEntries(Object.keys(entry.macros).sort().map((name) => [name, entry.macros?.[name] ?? ""])),
    }),
  }));
  return JSON.stringify({ version: presetSchemaVersion, layers, ...(scoped.length === 0 ? {} : { scoped }) });
};

/** 从 JSON 文本读出可直接交给 resolvePresets 的层数组；失败返回 null（调用方保持原状态）。 */
export const readPresetLayers = (json: string): readonly PresetLayer[] | null => {
  let parsed: unknown;
  try {
    parsed = JSON.parse(json);
  } catch {
    return null;
  }
  const migrated = migratePresetPayload(parsed);
  if (!migrated.ok) return null;
  const result: (PresetLayer & { target?: { kind: "notebook" | "document" | "formula"; id: string } })[] = [];
  for (const scope of ["builtin", "global", "notebook", "document", "formula"] as PresetScope[]) {
    const layer = migrated.state.layers[scope];
    if (layer === undefined) continue;
    result.push({scope,...layer});
  }
  // v3：带具体目标的层（笔记本/文档/公式）。顺序由调用方按上下文筛选，这里按写入顺序保留。
  for (const entry of migrated.state.scoped ?? []) {
    result.push({
      scope: entry.scope,
      target: { kind: entry.target.kind, id: entry.target.id },
      ...(entry.processor === undefined ? {} : {processor:entry.processor}),
      ...(entry.preamble === undefined ? {} : { preamble: entry.preamble }),
      ...(entry.macros === undefined ? {} : { macros: entry.macros }),
    });
  }
  return result;
};
