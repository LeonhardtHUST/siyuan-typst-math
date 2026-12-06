/**
 * E3-02 的"一次操作"组合层：计划 → 逐项接受 → 写回 → 汇总。
 *
 * 插件入口（命令/菜单）只需要调用 `runConversion`，不必自己拼计划、接受集与失败汇总；
 * UI 需要的信息（计划、拒绝原因、不可逆提示、写回失败）都在返回值里。
 *
 * 三条不可妥协的语义：
 *   1. 拒绝项永不写入（plan 里 refused 的项不会进 writes）；
 *   2. 写回前的源核对与写后验证由 writeback.ts 负责，本层只透传其失败；
 *   3. `ok` 只有在"没有任何失败"时才为 true——包括计划里的拒绝项（如果需要"忽略拒绝也算成功"，
 *      由调用方看 `ignored` 字段，不要放宽 `ok`）。
 */
import {
  applyConversionPlan,
  buildConversionPlan,
  defaultAcceptance,
  type ConversionDirection,
  type ConversionPlan,
  type ConversionRequest,
} from "./plan.ts";
import {
  writeConversionBatch,
  type BatchWritebackResult,
  type WritebackDeps,
  type WritebackResult,
} from "./writeback.ts";

export type ConversionRunOptions = {
  readonly direction: ConversionDirection;
  /** 用户显式勾选的项；省略时用 `defaultAcceptance`（只选可转换且不丢信息的）。 */
  readonly acceptedIds?: readonly string[];
};

export type ConversionRunResult = {
  readonly plan: ConversionPlan;
  readonly accepted: readonly string[];
  /** 实际写入的内容（只含 accepted 且状态 converted 的项）。 */
  readonly writes: readonly { readonly id: string; readonly source: string; readonly target: string }[];
  /** 计划层被跳过/拒绝的项（含原因），供 UI 逐条展示。 */
  readonly skipped: readonly { readonly id: string; readonly reason: string }[];
  /** 写回层的结果（stale / verify-failed / write-failed 等）。 */
  readonly writeback: BatchWritebackResult;
  /** 是否有任何失败（计划拒绝、写回失败都算）。 */
  readonly ok: boolean;
};

export const runConversion = async (
  requests: readonly ConversionRequest[],
  deps: WritebackDeps,
  options: ConversionRunOptions,
): Promise<ConversionRunResult> => {
  const plan = buildConversionPlan(requests, options.direction);
  const accepted = options.acceptedIds ?? defaultAcceptance(plan);
  const applied = applyConversionPlan(plan, accepted);
  const writeback = await writeConversionBatch(applied.writes, deps);
  const hasPlanRefusal = plan.items.some((item) => item.status === "refused");
  return {
    plan,
    accepted,
    writes: applied.writes,
    skipped: applied.skipped,
    writeback,
    ok: writeback.ok && !hasPlanRefusal,
  };
};

/** 把结果压成一行可读摘要（UI 直接用，避免各处自拼导致口径漂移）。 */
export const describeRun = (result: ConversionRunResult): string => {
  const { total, converted, refused, unchanged, lossy } = result.plan.summary;
  const written = result.writeback.written.length;
  const failed = result.writeback.failures.length;
  return `共 ${total} 条：可替换 ${converted}、拒绝 ${refused}、无变化 ${unchanged}、含不可逆 ${lossy}；`
    + `已写入 ${written} 条，失败 ${failed} 条`;
};

/** 失败项的人类可读说明；UI 用它逐条提示，而不是只报"部分失败"。 */
export const describeFailure = (failure: WritebackResult): string => {
  switch (failure.status) {
    case "stale":
      return `${failure.id}: 源已变化（计划为 ${JSON.stringify(failure.expected)}，当前为 ${JSON.stringify(failure.actual)}），已拒绝覆盖`;
    case "missing":
      return `${failure.id}: 目标块不存在`;
    case "unchanged":
      return `${failure.id}: 内容没有变化`;
    case "write-failed":
      return `${failure.id}: 写入失败（${failure.message}）`;
    case "verify-failed":
      return `${failure.id}: 写入后校验不一致（期望 ${JSON.stringify(failure.expected)}，实际 ${JSON.stringify(failure.actual)}）`;
    default:
      return `${failure.id}: 未知失败`;
  }
};
