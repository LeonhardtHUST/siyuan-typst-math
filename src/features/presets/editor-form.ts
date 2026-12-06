/**
 * E3-01 设置面板的纯逻辑：把「两个文本框」变成可保存的预设状态。
 *
 * 抽出来的原因：UI 里的解析/合并最容易变成"写了但没人验证"的代码；这里给它单测。
 */

import { presetSchemaVersion, type PresetLayerBody, type PresetState } from "./storage.ts";

/** 解析 `名字 = 值` 行；忽略空行与 `#` 注释，只按**第一个** `=` 切分。 */
export const parseMacroLines = (text: string): Readonly<Record<string, string>> => {
  const macros: Record<string, string> = {};
  if (typeof text !== "string") return macros;
  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (line.length === 0 || line.startsWith("#")) continue;
    const separator = line.indexOf("=");
    if (separator <= 0) continue;
    const name = line.slice(0, separator).trim();
    const value = line.slice(separator + 1).trim();
    if (name.length === 0) continue;
    macros[name] = value;
  }
  return macros;
};

/**
 * 只替换 `global` 层，其它层原样保留；两个字段都为空时删除 global 层。
 * 不修改入参（返回新对象），避免 UI 状态与持久化状态互相污染。
 */
export const applyGlobalLayer = (
  state: PresetState,
  preamble: string,
  macros: Readonly<Record<string, string>>,
  options: Readonly<{processor?: string | null}> = {processor:state.layers.global?.processor},
): PresetState => {
  const layers: Record<string, PresetLayerBody> = {};
  for (const [scope, layer] of Object.entries(state.layers)) {
    layers[scope] = { ...layer };
  }
  const next: { preamble?: string; macros?: Record<string, string>; processor?: string | null } = {};
  if (typeof preamble === "string" && preamble.trim().length > 0) next.preamble = preamble;
  if (Object.keys(macros).length > 0) next.macros = { ...macros };
  if (options.processor !== undefined) next.processor = options.processor;
  if (Object.keys(next).length === 0) delete layers.global;
  else layers.global = next;
  return { ...state, version: presetSchemaVersion, layers };
};
