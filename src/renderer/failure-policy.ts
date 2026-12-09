/**
 * 编译失败行为策略（用户问题 #4）。
 *
 * 三态设置：
 * - immediate：立刻用诊断面板/行内标记呈现失败（与旧行为一致）；
 * - ghost：编辑期间保留上一次成功渲染并置灰（`data-typst-ghost`），退出输入框后
 *   再按 immediate 重扫呈现错误；没有 last-good 时退化为 immediate；
 * - fallback：走现有 KaTeX 回退路径（显式 Typst 也允许），回退后由调用方记录键，
 *   源变化前不再重试。
 *
 * 本模块只做判定，不碰 DOM、不读设置、不写缓存，便于在 index 的 block/inline
 * 两个分支和测试里复用同一套语义。
 */

export type RenderFailurePolicy = "immediate" | "ghost" | "fallback";

export const renderFailurePolicies: readonly RenderFailurePolicy[] = [
  "immediate",
  "ghost",
  "fallback",
];

export type FailureAction = "immediate" | "ghost" | "fallback";

export type CompileFailureDecisionInput = Readonly<{
  policy: RenderFailurePolicy;
  /** 当前 shadow 是否已有上一次成功的 SVG。 */
  hasLastGood: boolean;
  /** 宿主公式编辑面板是否正打开该公式。 */
  editing: boolean;
}>;

export type CompileFailureDecision = Readonly<{ action: FailureAction }>;

/**
 * ghost 只在“编辑中且确有 last-good”时保留旧图；其它情况一律按 immediate 呈现，
 * 避免把错误藏起来。fallback 与 immediate 不受编辑态影响。
 */
export function decideCompileFailure(
  input: CompileFailureDecisionInput,
): CompileFailureDecision {
  switch (input.policy) {
    case "fallback":
      return { action: "fallback" };
    case "ghost":
      return { action: input.editing && input.hasLastGood ? "ghost" : "immediate" };
    case "immediate":
    default:
      return { action: "immediate" };
  }
}

/** 归一化设置值：未知值按 immediate，保证失败可见。 */
export function normalizeRenderFailurePolicy(value: unknown): RenderFailurePolicy {
  return value === "ghost" || value === "fallback" ? value : "immediate";
}

/** 置灰标记只加在公式节点上；CSS 由插件样式表统一处理。 */
export const ghostAttribute = "data-typst-ghost";

export function markGhost(element: Element | null | undefined): void {
  if (element === null || element === undefined) return;
  try {
    element.setAttribute(ghostAttribute, "1");
  } catch {
    // 只读/已卸载节点：失败不影响错误呈现。
  }
}

export function clearGhost(element: Element | null | undefined): void {
  if (element === null || element === undefined) return;
  try {
    element.removeAttribute(ghostAttribute);
  } catch {
    // 同上。
  }
}

export function isGhost(element: Element | null | undefined): boolean {
  return element?.getAttribute?.(ghostAttribute) === "1";
}
