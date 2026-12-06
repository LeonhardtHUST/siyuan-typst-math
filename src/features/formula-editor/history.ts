/**
 * E2-02/E2-05 的编辑器内撤销/重做：**快照式**历史，纯逻辑，不依赖宿主事务。
 *
 * 为什么用快照而不是操作逆推：公式文本很短（几 KB），快照实现简单且不会出现"逆操作算错"；
 * 上限 200 条足以覆盖一次编辑会话，超限丢最旧的。
 *
 * 每次文本变更保留对应的选区与片段状态；占位符移动本身不是文本撤销步骤。
 */
import type { DraftSnippetSession } from "../snippets/draft-session.ts";

export type Snapshot = {
  readonly text: string;
  readonly selectionFrom: number;
  readonly selectionTo: number;
  readonly snippet?: DraftSnippetSession | null;
};

export type History = {
  readonly entries: readonly Snapshot[];
  /** 当前所处快照下标；-1 表示空历史。 */
  readonly index: number;
  readonly limit: number;
};

export const createHistory = (limit = 200): History => ({
  entries: [],
  index: -1,
  limit: Math.max(1, Math.floor(limit)),
});

const trimToLimit = (entries: Snapshot[], limit: number): Snapshot[] =>
  entries.length <= limit ? entries : entries.slice(entries.length - limit);

/**
 * 记录一次快照。
 * `coalesceWithPrevious` 为 true 时（连续输入），若当前处于历史末尾则**替换**最后一条，
 * 避免每个字符都占一条历史。
 */
export const pushSnapshot = (
  history: History,
  snapshot: Snapshot,
  options: { readonly coalesceWithPrevious?: boolean } = {},
): History => {
  const atEnd = history.index === history.entries.length - 1;
  if (options.coalesceWithPrevious === true && atEnd && history.entries.length > 0) {
    const entries = [...history.entries];
    entries[entries.length - 1] = snapshot;
    return { ...history, entries };
  }
  const kept = history.index < history.entries.length - 1
    ? history.entries.slice(0, history.index + 1)
    : [...history.entries];
  kept.push(snapshot);
  const entries = trimToLimit(kept, history.limit);
  return { ...history, entries, index: entries.length - 1 };
};

/** 撤销：返回退一步后的快照；已在最旧时返回 null。 */
export const undoSnapshot = (history: History): { readonly history: History; readonly snapshot: Snapshot } | null => {
  if (history.index <= 0) return null;
  const index = history.index - 1;
  return { history: { ...history, index }, snapshot: history.entries[index] };
};

/** 重做：返回前进一步的快照；已在最新时返回 null。 */
export const redoSnapshot = (history: History): { readonly history: History; readonly snapshot: Snapshot } | null => {
  if (history.index >= history.entries.length - 1) return null;
  const index = history.index + 1;
  return { history: { ...history, index }, snapshot: history.entries[index] };
};

/** 当前快照（空历史返回 null）。 */
export const currentSnapshot = (history: History): Snapshot | null =>
  history.index >= 0 && history.index < history.entries.length ? history.entries[history.index] : null;
