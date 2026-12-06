/**
 * E3-02 的"逐项确认替换"纯模型层。
 *
 * 粒度决定（重要）：**以单条公式为一项**。公式内部的构造（\\frac、mat 等）不单独接受/拒绝，
 * 因为一个公式的 AST 是整体的——只替换其中一段很容易产出语法不完整的中间态。因此：
 *   - 每条公式独立转换：成功 → 可接受；拒绝 → 永远不写入（"失败留原文"）；
 *   - 公式内部用到的构造、以及不可逆/不支持信息，作为 `changes` / `notes` 呈现给用户，
 *     供其判断"这条要不要替换"，而不是拆开逐段替换。
 *
 * 本模块不做 I/O、不碰 DOM：调用方拿到 `writes` 后再决定如何写回（宿主事务另属 E2-02）。
 */
import {
  convertLatexToTypst,
  type ConversionChange,
  type ConversionNote,
  type ConversionOutcome,
} from "./latex-to-typst.ts";
import { convertTypstToLatex } from "./typst-to-latex.ts";

export type ConversionDirection = "latex-to-typst" | "typst-to-latex";

export type ConversionRequest = {
  /** 调用方的稳定标识（如 blockId）；必须唯一。 */
  readonly id: string;
  /** 原始公式源。 */
  readonly source: string;
};

export type PlanItemStatus = "converted" | "refused" | "unchanged";

export type PlanItem = {
  readonly id: string;
  readonly source: string;
  readonly status: PlanItemStatus;
  /** 转换结果；status 为 refused 时等于 source（失败留原文）。 */
  readonly target: string;
  readonly changes: readonly ConversionChange[];
  readonly notes: readonly ConversionNote[];
  /** 拒绝原因；非 refused 时为 null。 */
  readonly reason: string | null;
  /** 该公式所用的子集条目 id（去重，便于 UI 分组展示）。 */
  readonly subsetIds: readonly string[];
};

export type ConversionPlan = {
  readonly direction: ConversionDirection;
  readonly items: readonly PlanItem[];
  readonly summary: {
    readonly total: number;
    readonly converted: number;
    readonly refused: number;
    readonly unchanged: number;
    /** 含不可逆构造的条数：替换会丢信息，UI 应显著提示。 */
    readonly lossy: number;
  };
};

export type ApplyResult = {
  /** 需要写回的内容；只包含被接受且状态为 converted 的项。 */
  readonly writes: readonly { readonly id: string; readonly source: string; readonly target: string }[];
  /** 未写入的项及原因（供 UI 逐条展示，不能静默丢弃）。 */
  readonly skipped: readonly { readonly id: string; readonly reason: string }[];
};

const convert = (source: string, direction: ConversionDirection): ConversionOutcome =>
  direction === "latex-to-typst" ? convertLatexToTypst(source) : convertTypstToLatex(source);

const normalizeTarget = (target: string): string => target.trim();

/**
 * 构造转换计划。重复 id、空 id 直接报错——这类错误会破坏"逐项确认"的对应关系，
 * 不能降级成跳过。
 */
export const buildConversionPlan = (
  requests: readonly ConversionRequest[],
  direction: ConversionDirection,
): ConversionPlan => {
  if (direction !== "latex-to-typst" && direction !== "typst-to-latex") {
    throw new TypeError(`unknown conversion direction: ${String(direction)}`);
  }
  const seen = new Set<string>();
  const items: PlanItem[] = [];
  for (const request of requests) {
    if (typeof request?.id !== "string" || request.id.length === 0) {
      throw new TypeError("conversion request needs a non-empty id");
    }
    if (seen.has(request.id)) {
      throw new TypeError(`duplicate conversion request id: ${request.id}`);
    }
    seen.add(request.id);
    if (typeof request.source !== "string") {
      throw new TypeError(`conversion request ${request.id} needs a string source`);
    }
    const outcome = convert(request.source, direction);
    if (outcome.status === "refused") {
      items.push({
        id: request.id,
        source: request.source,
        status: "refused",
        target: request.source,
        changes: [],
        notes: [],
        reason: outcome.reason,
        subsetIds: [],
      });
      continue;
    }
    const target = normalizeTarget(outcome.source);
    const subsetIds = [...new Set(outcome.changes.map((change) => change.id))];
    const status: PlanItemStatus = target === normalizeTarget(request.source) ? "unchanged" : "converted";
    items.push({
      id: request.id,
      source: request.source,
      status,
      target: status === "unchanged" ? request.source : target,
      changes: outcome.changes,
      notes: outcome.notes,
      reason: null,
      subsetIds,
    });
  }
  return {
    direction,
    items,
    summary: {
      total: items.length,
      converted: items.filter((item) => item.status === "converted").length,
      refused: items.filter((item) => item.status === "refused").length,
      unchanged: items.filter((item) => item.status === "unchanged").length,
      lossy: items.filter((item) => item.notes.length > 0).length,
    },
  };
};

/** UI 默认选中：只勾"能转换且确实会变化"的项；含不可逆构造的不默认勾选。 */
export const defaultAcceptance = (plan: ConversionPlan): readonly string[] =>
  plan.items
    .filter((item) => item.status === "converted" && item.notes.length === 0)
    .map((item) => item.id);

/**
 * 应用选择。规则：
 *   - 未在 accepted 里的 → skipped（reason=not-accepted）；
 *   - accepted 但状态 refused → skipped（reason=refused:…），**绝不写入**；
 *   - accepted 但状态 unchanged → skipped（reason=unchanged）；
 *   - accepted 且 converted → 写入。
 * 未知 id 不会报错也不写入，会出现在 skipped 里，避免调用方以为生效了。
 */
export const applyConversionPlan = (
  plan: ConversionPlan,
  accepted: readonly string[],
): ApplyResult => {
  const acceptedSet = new Set(accepted);
  const writes: { id: string; source: string; target: string }[] = [];
  const skipped: { id: string; reason: string }[] = [];
  const known = new Set(plan.items.map((item) => item.id));
  for (const item of plan.items) {
    if (!acceptedSet.has(item.id)) {
      skipped.push({ id: item.id, reason: "not-accepted" });
      continue;
    }
    if (item.status === "refused") {
      skipped.push({ id: item.id, reason: `refused: ${item.reason ?? "unknown"}` });
      continue;
    }
    if (item.status === "unchanged") {
      skipped.push({ id: item.id, reason: "unchanged" });
      continue;
    }
    writes.push({ id: item.id, source: item.source, target: item.target });
  }
  for (const id of acceptedSet) {
    if (!known.has(id)) {
      skipped.push({ id, reason: "unknown-id" });
    }
  }
  return { writes, skipped };
};

/** 给 UI 的一行摘要（中英各一条，避免调用方自己拼字符串时口径不一致）。 */
export const describePlan = (plan: ConversionPlan): { zh: string; en: string } => {
  const { total, converted, refused, unchanged, lossy } = plan.summary;
  return {
    zh: `共 ${total} 条：可替换 ${converted}、拒绝 ${refused}、无变化 ${unchanged}、含不可逆构造 ${lossy}`,
    en: `${total} item(s): ${converted} convertible, ${refused} refused, ${unchanged} unchanged, ${lossy} lossy`,
  };
};
