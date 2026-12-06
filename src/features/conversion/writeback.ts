/**
 * E3-02 → 写回适配层（纯逻辑，依赖注入）。
 *
 * 为什么先做适配层而不是直接调宿主 API：
 * 总计划的写回约束是**未确认零写入、写前核对源版本、写后读回验证、失败不得静默**。
 * 这些性质必须能在没有宿主的情况下被测试锁住，否则接宿主时最先丢的就是它们。
 *
 * 三条硬规则：
 *   1. 写前读一次当前源，必须与计划里的 `source` 完全一致，否则 `stale` 且**不写**；
 *   2. 写入后必须读回，且等于 `target`，否则 `verify-failed`（可能已被其他端改动）；
 *   3. 任何异常都映射成显式失败，绝不返回成功。
 *
 * 本模块不做 I/O：`readSource` / `writeSource` 由调用方注入（宿主事务另属 E2-02）。
 */

import { normalizeMathContent as normalizeForCompare } from "./content.ts";

export type WritebackDeps = {
  /** 读取当前源；不存在返回 null。 */
  readonly readSource: (id: string) => Promise<string | null>;
  /** 写入目标源（宿主事务）。抛出即视为失败。 */
  readonly writeSource: (id: string, source: string) => Promise<void>;
};

export type WritebackItem = {
  readonly id: string;
  /** 计划里记录的原始源；写前必须与当前源逐字符一致。 */
  readonly source: string;
  /** 转换结果。 */
  readonly target: string;
};

export type WritebackResult =
  | { readonly status: "written"; readonly id: string; readonly target: string }
  | { readonly status: "stale"; readonly id: string; readonly expected: string; readonly actual: string }
  | { readonly status: "missing"; readonly id: string }
  | { readonly status: "unchanged"; readonly id: string }
  | { readonly status: "write-failed"; readonly id: string; readonly message: string }
  | { readonly status: "verify-failed"; readonly id: string; readonly expected: string; readonly actual: string };

const messageOf = (error: unknown): string =>
  error instanceof Error ? `${error.name}: ${error.message}` : String(error);

/** 写一条。任何一步不满足都返回显式失败，不抛异常（批量场景由调用方汇总）。 */
export const writeConversion = async (
  item: WritebackItem,
  deps: WritebackDeps,
): Promise<WritebackResult> => {
  if (typeof item?.id !== "string" || item.id.length === 0) {
    throw new TypeError("writeback item needs a non-empty id");
  }
  // Deliberate trade-off, pinned by tests/conversion/writeback.test.mjs
  // ("无变化项直接 unchanged，不做任何 I/O"): a no-op item must not touch the
  // host at all. A consequence is that a deleted block whose plan target equals
  // its source reports `unchanged` rather than `missing` — nothing was written
  // either way, and the caller re-plans on the next attempt.
  if (item.target === item.source) {
    return { status: "unchanged", id: item.id };
  }

  let current: string | null;
  try {
    current = await deps.readSource(item.id);
  } catch (error) {
    return { status: "write-failed", id: item.id, message: `read failed: ${messageOf(error)}` };
  }
  if (current === null) {
    return { status: "missing", id: item.id };
  }
  // 归一化后再比较：计划源来自（已窄化的）转换入口，而 readSource 返回宿主原始内容；
  // 若宿主把内容包了一层引号，不归一化就会误判"源已变化"（真机踩到）。
  if (normalizeForCompare(current) !== normalizeForCompare(item.source)) {
    // 计划生成后源已变：拒绝覆盖，交给上层重新出计划。
    return { status: "stale", id: item.id, expected: normalizeForCompare(item.source), actual: normalizeForCompare(current) };
  }

  try {
    await deps.writeSource(item.id, item.target);
  } catch (error) {
    return { status: "write-failed", id: item.id, message: messageOf(error) };
  }

  let after: string | null;
  try {
    after = await deps.readSource(item.id);
  } catch (error) {
    return { status: "write-failed", id: item.id, message: `reread failed: ${messageOf(error)}` };
  }
  // 写后读回同样归一化：宿主可能继续给内容加一层引号，那是表示层差异而非写入失败。
  if (after === null || normalizeForCompare(after) !== normalizeForCompare(item.target)) {
    return { status: "verify-failed", id: item.id, expected: item.target, actual: after ?? "<missing>" };
  }
  return { status: "written", id: item.id, target: item.target };
};

export type BatchWritebackResult = {
  readonly written: readonly string[];
  /** 所有非成功项，含原因；UI 必须逐条展示，不能只报"部分失败"。 */
  readonly failures: readonly WritebackResult[];
  /** 是否全部成功（空批次视为成功）。 */
  readonly ok: boolean;
};

/**
 * 批量写回。顺序执行（宿主的写操作不应并发争用同一文档），
 * 单项失败**不中断**后续项，全部收集到 `failures`。
 */
export const writeConversionBatch = async (
  items: readonly WritebackItem[],
  deps: WritebackDeps,
): Promise<BatchWritebackResult> => {
  const seen = new Set<string>();
  for (const item of items) {
    if (typeof item?.id !== "string" || item.id.length === 0) {
      throw new TypeError("writeback item needs a non-empty id");
    }
    if (seen.has(item.id)) {
      throw new TypeError(`duplicate writeback item id: ${item.id}`);
    }
    seen.add(item.id);
  }
  const written: string[] = [];
  const failures: WritebackResult[] = [];
  for (const item of items) {
    const result = await writeConversion(item, deps);
    if (result.status === "written") written.push(result.id);
    else failures.push(result);
  }
  return { written, failures, ok: failures.length === 0 };
};
