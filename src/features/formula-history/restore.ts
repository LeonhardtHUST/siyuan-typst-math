/**
 * 检查点恢复（§9.3）：显式、可核对、**非原子**。
 *
 * 这里不假装有 CAS：先读当前内容、再写入、最后读回校验。写前不阻止"当前源与
 * 检查点不同"（否则最主要的使用场景——公式被改坏后恢复——永远不成立），
 * 结构变化时拒绝写入。写后校验失败仍有可能已经写入，需提醒用户核对。
 */

import {
  buildMathBlockMarkdown,
  extractMathBlockContent,
  type HostMarkdownDeps,
  type KernelPost,
  createHostMarkdownDeps,
} from "../conversion/host-writeback.ts";
import { findInlineMathSpans, replaceInlineMathSpan } from "../formula-editor/inline-writeback.ts";
import { inlineSiblingSnapshot, type FormulaCheckpoint } from "./types.ts";

export type RestoreFailureReason =
  | "invalid-checkpoint"
  | "source-unsupported"
  | "block-missing"
  | "not-math-block"
  | "slot-missing"
  | "slot-count-changed"
  | "slot-unverified"
  | "replace-refused"
  | "write-failed"
  | "readback-failed"
  | "readback-mismatch";

export type RestoreResult =
  | { readonly ok: true; readonly previousSource: string; readonly restoredSource: string }
  | { readonly ok: false; readonly reason: RestoreFailureReason; readonly detail?: string };

export type RestoreDeps = Readonly<{
  /** 默认由 post 构造；测试可直接注入内存实现。 */
  markdown?: HostMarkdownDeps;
  post?: KernelPost;
}>;

const describeError = (error: unknown): string => error instanceof Error ? error.message : String(error);

const resolveMarkdownDeps = (deps: RestoreDeps): HostMarkdownDeps | null => {
  if (deps.markdown !== undefined) return deps.markdown;
  if (deps.post !== undefined) return createHostMarkdownDeps(deps.post);
  return null;
};

/** 恢复前的静态校验：空源、行内换行、块级 `$$` 都明确拒绝。 */
export function validateRestoreTarget(checkpoint: FormulaCheckpoint): RestoreFailureReason | null {
  if (typeof checkpoint.source !== "string" || checkpoint.source.trim().length === 0) return "invalid-checkpoint";
  if (checkpoint.source.length > 8 * 1024) return "invalid-checkpoint";
  if (/[\x00\r]/.test(checkpoint.source)) return "source-unsupported";
  if (checkpoint.display === "block") {
    if (checkpoint.source.includes("$$")) return "source-unsupported";
    if (checkpoint.slot !== null) return "invalid-checkpoint";
    return null;
  }
  if (!Number.isSafeInteger(checkpoint.slot) || (checkpoint.slot as number) < 0) return "invalid-checkpoint";
  if (/[\r\n]/.test(checkpoint.source)) return "source-unsupported";
  return null;
}

export type InlineInspection =
  | { readonly ok: true; readonly before: string; readonly previousSource: string; readonly count: number }
  | Extract<RestoreResult, { ok: false }>;

/** 确认前展示当前源码。写前重复同一检查，另核对用户确认过的整块快照。 */
export async function inspectInlineRestore(
  checkpoint: FormulaCheckpoint, deps: RestoreDeps,
): Promise<InlineInspection> {
  const invalid = validateRestoreTarget(checkpoint);
  if (invalid !== null || checkpoint.slot === null || checkpoint.display !== "inline") {
    return { ok: false, reason: invalid ?? "invalid-checkpoint" };
  }
  const siblings = checkpoint.context.inlineSiblings;
  if (siblings === undefined) return { ok: false, reason: "slot-unverified" };
  const markdown = resolveMarkdownDeps(deps);
  if (markdown === null) return { ok: false, reason: "write-failed", detail: "no host markdown adapter" };
  let before: string;
  try {
    before = await markdown.readMarkdown(checkpoint.blockId);
  } catch (error) {
    return { ok: false, reason: "block-missing", detail: describeError(error) };
  }
  const sources = findInlineMathSpans(before).map(span => span.content);
  const slot = checkpoint.slot;
  if (slot >= sources.length) return { ok: false, reason: "slot-missing" };
  if (inlineSiblingSnapshot(sources, slot) !== siblings ||
      sources.some((source, index) => index !== slot && source === checkpoint.source)) {
    return { ok: false, reason: "slot-unverified" };
  }
  return { ok: true, before, previousSource: sources[slot], count: sources.length };
}

/**
 * 把一条检查点写回它原来的公式槽位。
 *
 * - 块公式：`blockId` 是数学块本身，kramdown 必须是 `$$\n…\n$$`；
 * - 行内公式：`blockId` 是父块，`slot` 是该块内第 N 条行内公式；槽位数变化即拒绝。
 */
export async function restoreCheckpoint(
  checkpoint: FormulaCheckpoint,
  deps: RestoreDeps,
  expectedMarkdown?: string,
): Promise<RestoreResult> {
  const invalid = validateRestoreTarget(checkpoint);
  if (invalid !== null) return { ok: false, reason: invalid };
  const markdown = resolveMarkdownDeps(deps);
  if (markdown === null) return { ok: false, reason: "write-failed", detail: "no host markdown adapter" };

  if (checkpoint.display === "block") {
    let before: string;
    try {
      before = await markdown.readMarkdown(checkpoint.blockId);
    } catch (error) {
      return { ok: false, reason: "block-missing", detail: describeError(error) };
    }
    let previousSource: string;
    try {
      previousSource = extractMathBlockContent(before);
    } catch {
      return { ok: false, reason: "not-math-block" };
    }
    let next: string;
    try {
      // 保留块属性（custom-typstmath / 编号等 IAL）：只替换 $$ 之间的内容，不让恢复丢档位。
      const ial = /\r?\n(\{:[^}]*\})\s*$/.exec(before);
      next = buildMathBlockMarkdown(checkpoint.source) + (ial === null ? "" : `\n${ial[1].trim()}`);
    } catch (error) {
      return { ok: false, reason: "source-unsupported", detail: describeError(error) };
    }
    try {
      await markdown.writeMarkdown(checkpoint.blockId, next);
    } catch (error) {
      return { ok: false, reason: "write-failed", detail: describeError(error) };
    }
    let after: string;
    try {
      after = await markdown.readMarkdown(checkpoint.blockId);
    } catch (error) {
      return { ok: false, reason: "readback-failed", detail: describeError(error) };
    }
    let restored: string;
    try {
      restored = extractMathBlockContent(after);
    } catch {
      return { ok: false, reason: "readback-mismatch", detail: "readback is no longer a block math node" };
    }
    if (restored !== checkpoint.source) {
      return { ok: false, reason: "readback-mismatch", detail: "readback source differs from the checkpoint" };
    }
    return { ok: true, previousSource, restoredSource: restored };
  }

  // 行内：父块 kramdown → 第 N 条 $…$ → 只替换该片段 → 写回 → 读回校验。
  const slot = checkpoint.slot as number;
  const current = await inspectInlineRestore(checkpoint, { markdown });
  if (current.ok === false) return current;
  const { before, previousSource, count } = current;
  if (expectedMarkdown !== undefined && before !== expectedMarkdown) return { ok: false, reason: "slot-unverified" };
  const next = replaceInlineMathSpan(before, slot, previousSource, checkpoint.source);
  if (next === null) return { ok: false, reason: "replace-refused" };
  try {
    await markdown.writeMarkdown(checkpoint.blockId, next);
  } catch (error) {
    return { ok: false, reason: "write-failed", detail: describeError(error) };
  }
  let after: string;
  try {
    after = await markdown.readMarkdown(checkpoint.blockId);
  } catch (error) {
    return { ok: false, reason: "readback-failed", detail: describeError(error) };
  }
  const afterSpans = findInlineMathSpans(after);
  if (afterSpans.length !== count) {
    return { ok: false, reason: "slot-count-changed", detail: `${count} → ${afterSpans.length}` };
  }
  if (after !== next || afterSpans[slot].content !== checkpoint.source) {
    return { ok: false, reason: "readback-mismatch" };
  }
  return { ok: true, previousSource, restoredSource: afterSpans[slot].content };
}
