/**
 * E3-01 的**作用域**：全局 / 笔记本 / 文档 / 公式。
 *
 * 背景（独立复核）：此前 `layers` 只按 scope 键存放，实际只能表达"全局一层"，
 * 文档层与公式层没有标识，写进去会污染所有文档。这里补上显式作用域键。
 *
 * 设计取舍：
 *   - 作用域是**数据**而不是隐含位置：每层自带 `target`，解析时按"内置 → 全局 → 笔记本 → 文档 → 公式"叠加；
 *   - 目标不匹配的层**完全不参与**，因此不同文档互不污染，可被单测直接证明；
 *   - 未给 target 的层视为全局层（兼容既有数据）。
 */

import { presetScopeOrder, type PresetLayer, type PresetScope } from "./presets.ts";

export type PresetTargetKind = "notebook" | "document" | "formula";

export type PresetTarget = {
  readonly kind: PresetTargetKind;
  readonly id: string;
};

/** 带作用域的层：`target` 缺省表示该 scope 的全局层。 */
export type ScopedPresetLayer = PresetLayer & { readonly target?: PresetTarget };

export type ResolutionContext = {
  readonly notebookId?: string;
  readonly documentId?: string;
  readonly formulaId?: string;
};

const targetMatches = (layer: ScopedPresetLayer, context: ResolutionContext): boolean => {
  const target = layer.target;
  if (target === undefined) return true; // 全局层：任何上下文都参与
  if (target.kind === "notebook") return context.notebookId !== undefined && context.notebookId === target.id;
  if (target.kind === "document") return context.documentId !== undefined && context.documentId === target.id;
  return context.formulaId !== undefined && context.formulaId === target.id;
};

const scopeRank = (scope: PresetScope): number => {
  const index = presetScopeOrder.indexOf(scope);
  return index === -1 ? presetScopeOrder.length : index;
};

/**
 * 按上下文筛选出应参与的层，并按"内置 → 全局 → 笔记本 → 文档 → 公式"排序。
 * 同 scope 同 target 出现多次时保留**最后一条**（后写覆盖，与其它配置一致）。
 */
export const selectLayersForContext = (
  layers: readonly ScopedPresetLayer[],
  context: ResolutionContext,
): readonly ScopedPresetLayer[] => {
  const chosen = new Map<string, ScopedPresetLayer>();
  for (const layer of layers) {
    if (!targetMatches(layer, context)) continue;
    const key = `${layer.scope}\u0000${layer.target?.kind ?? "global"}\u0000${layer.target?.id ?? ""}`;
    chosen.set(key, layer);
  }
  return [...chosen.values()].sort((left, right) => {
    const byScope = scopeRank(left.scope) - scopeRank(right.scope);
    if (byScope !== 0) return byScope;
    // 同 scope 内：全局层在前，越具体越靠后
    const rank = (layer: ScopedPresetLayer): number =>
      layer.target === undefined ? 0 : layer.target.kind === "notebook" ? 1 : layer.target.kind === "document" ? 2 : 3;
    return rank(left) - rank(right);
  });
};

/** 只保留**该作用域**的层（供"重置某一层"使用）：未命中任何层时返回原数组。 */
export const removeLayerForTarget = (
  layers: readonly ScopedPresetLayer[],
  scope: PresetScope,
  target: PresetTarget | undefined,
): readonly ScopedPresetLayer[] => {
  const sameTarget = (layer: ScopedPresetLayer): boolean => {
    if (layer.scope !== scope) return false;
    if (target === undefined) return layer.target === undefined;
    return layer.target?.kind === target.kind && layer.target.id === target.id;
  };
  return layers.filter((layer) => !sameTarget(layer));
};
