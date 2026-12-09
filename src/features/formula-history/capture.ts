/**
 * 公式历史检查点（§9.2/§9.3）的捕获控制：纯调度，不碰 DOM 与存储实现。
 *
 * 约束：
 * - 绝不阻塞输入：`offer()` 只记下最新请求并在间隔到点后异步写；
 * - 同一公式同一内容不重复写（签名去重，含上下文摘要）；
 * - 失败不抛给调用方，只记统计并回调 `onError`；
 * - 有界：最多保留 32 个待写公式，超出丢最旧；单公式最多一个在途写。
 */

import { defaultHistoryLimits, type FormulaCheckpoint, type FormulaContext } from "./types.ts";

export type HistoryCaptureRequest = Readonly<{
  docId: string;
  blockId: string;
  display: "block" | "inline";
  slot: number | null;
  source: string;
  mode: string;
  context: FormulaContext;
}>;

export type HistoryCaptureSettings = Readonly<{
  enabled: boolean;
  intervalSec: number;
}>;

export type HistoryAppendResult = { readonly ok: boolean; readonly reason?: string; readonly deduped?: boolean };

export type HistoryCaptureSink = {
  appendCheckpoint(checkpoint: FormulaCheckpoint): Promise<HistoryAppendResult>;
};

export type HistoryCaptureDeps = Readonly<{
  now: () => number;
  sink: HistoryCaptureSink;
  makeId?: () => string;
  onError?: (reason: string) => void;
  setTimer?: (callback: () => void, milliseconds: number) => unknown;
  clearTimer?: (handle: unknown) => void;
}>;

export type HistoryCaptureStats = Readonly<{
  queued: number;
  saved: number;
  deduped: number;
  skippedDisabled: number;
  errors: number;
  lastError: string | null;
}>;

export type HistoryCapture = Readonly<{
  offer(request: HistoryCaptureRequest, options?: { immediate?: boolean }): void;
  flush(): Promise<void>;
  dispose(): void;
  stats(): HistoryCaptureStats;
}>;

const maxPending = 32;

/** 文本摘要用的 32 位 FNV-1a：只用于去重，不承担安全语义。 */
export const digestText = (text: string): string => {
  let hash = 0x811c9dc5;
  for (let index = 0; index < text.length; index += 1) {
    hash ^= text.charCodeAt(index);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash.toString(16).padStart(8, "0");
};

export const captureKey = (request: Pick<HistoryCaptureRequest, "docId" | "blockId" | "display" | "slot">): string =>
  `${request.docId}\u0000${request.blockId}\u0000${request.display}\u0000${request.slot === null ? "b" : request.slot}`;

/** 去重签名：源 + 上下文；上下文变化（例如前后文被编辑）也算一次新检查点。 */
export const captureSignature = (request: HistoryCaptureRequest): string =>
  digestText(`${request.source}\u0000${request.context.headingPath}\u0000${request.context.blockText}`);

const clampContext = (value: string, limit: number): string => {
  const text = String(value ?? "").replace(/[\u200b-\u200d\ufeff]/g, "").replace(/\s+/g, " ").trim();
  return text.length <= limit ? text : `${text.slice(0, Math.max(0, limit - 1))}…`;
};

const normalizeContext = (context: FormulaContext): FormulaContext => ({
  title: clampContext(context.title, defaultHistoryLimits.maxTitleChars),
  headingPath: clampContext(context.headingPath, defaultHistoryLimits.maxContextChars),
  before: clampContext(context.before, defaultHistoryLimits.maxContextChars),
  after: clampContext(context.after, defaultHistoryLimits.maxContextChars),
  blockText: clampContext(context.blockText, defaultHistoryLimits.maxContextChars),
});

const makeDefaultId = (): string => {
  const random = Math.random().toString(36).slice(2, 12);
  return `${Date.now().toString(36)}${random}`.slice(0, defaultHistoryLimits.maxIdChars);
};

/**
 * 校验请求是否值得存：空源、缺标识、源超限、上下文超限都拒绝；返回 null 表示丢弃。
 * 不在这里做截断（截断可能改变用户源码），宁可不存。
 */
export function validateCaptureRequest(request: HistoryCaptureRequest): string | null {
  if (request.docId.length === 0 || request.docId.length > defaultHistoryLimits.maxDocIdChars) return "invalid-doc-id";
  if (request.blockId.length === 0 || request.blockId.length > defaultHistoryLimits.maxDocIdChars) return "invalid-block-id";
  if (request.source.trim().length === 0) return "empty-source";
  const bytes = new TextEncoder().encode(request.source).byteLength;
  if (bytes > defaultHistoryLimits.maxSourceBytes) return "source-too-large";
  if (request.mode.length > defaultHistoryLimits.maxModeChars) return "invalid-mode";
  if (request.display === "inline" && (request.slot === null || !Number.isSafeInteger(request.slot) || request.slot < 0)) {
    return "invalid-slot";
  }
  if (request.display === "block" && request.slot !== null) return "invalid-slot";
  return null;
}

type Pending = {
  request: HistoryCaptureRequest;
  signature: string;
  readonly queuedAt: number;
  timer: unknown;
  readonly handle: symbol;
};

export function createHistoryCapture(
  settings: () => HistoryCaptureSettings,
  deps: HistoryCaptureDeps,
): HistoryCapture {
  const now = deps.now;
  const makeId = deps.makeId ?? makeDefaultId;
  const setTimer = deps.setTimer ?? ((callback, milliseconds) => setTimeout(callback, milliseconds));
  const clearTimer = deps.clearTimer ?? ((handle) => clearTimeout(handle as ReturnType<typeof setTimeout>));
  const pending = new Map<string, Pending>();
  const lastSaved = new Map<string, string>();
  const inflight = new Set<string>();
  let disposed = false;
  let sequence = 0;
  const counters = { queued: 0, saved: 0, deduped: 0, skippedDisabled: 0, errors: 0, lastError: null as string | null };

  const reportError = (reason: string) => {
    counters.errors += 1;
    const changed = counters.lastError !== reason;
    counters.lastError = reason;
    if (!changed) return;
    try {
      deps.onError?.(reason);
    } catch {
      // Error reporting must not break capture.
    }
  };

  const intervalMs = (): number => {
    const seconds = Number(settings().intervalSec);
    return Number.isFinite(seconds) ? Math.max(5, Math.min(300, Math.trunc(seconds))) * 1000 : 30_000;
  };

  const dropPending = (key: string) => {
    const item = pending.get(key);
    if (!item) return;
    if (item.timer !== null && item.timer !== undefined) clearTimer(item.timer);
    pending.delete(key);
  };

  const save = async (key: string, item: Pending): Promise<void> => {
    if (disposed || inflight.has(key)) return;
    inflight.add(key);
    const checkpoint: FormulaCheckpoint = Object.freeze({
      id: makeId(),
      capturedAt: now(),
      docId: item.request.docId,
      blockId: item.request.blockId,
      display: item.request.display,
      slot: item.request.slot,
      source: item.request.source,
      mode: item.request.mode,
      context: normalizeContext(item.request.context),
    });
    try {
      const result = await deps.sink.appendCheckpoint(checkpoint);
      if (result.ok === true) {
        counters.saved += 1;
        lastSaved.set(key, item.signature);
        if (result.deduped === true) counters.deduped += 1;
      } else {
        reportError(result.reason ?? "append-failed");
      }
    } catch (error) {
      reportError(error instanceof Error ? error.message : String(error));
    } finally {
      inflight.delete(key);
    }
  };

  const schedule = (key: string, item: Pending) => {
    const delay = Math.max(0, item.queuedAt + intervalMs() - now());
    item.timer = setTimer(() => {
      if (disposed) return;
      const current = pending.get(key);
      if (!current || current.handle !== item.handle) return;
      dropPending(key);
      void save(key, current);
    }, delay);
  };

  const offer: HistoryCapture["offer"] = (request, options) => {
    if (disposed) return;
    const config = settings();
    if (!config.enabled) {
      counters.skippedDisabled += 1;
      return;
    }
    const invalid = validateCaptureRequest(request);
    if (invalid !== null) {
      if (invalid !== "empty-source") reportError(invalid);
      return;
    }
    const key = captureKey(request);
    const signature = captureSignature(request);
    if (lastSaved.get(key) === signature) {
      counters.deduped += 1;
      return;
    }
    const existing = pending.get(key);
    if (existing && options?.immediate !== true) {
      // 保持第一次入队的时间：持续输入时仍按 interval 落一次检查点，而不是无限推迟。
      existing.request = request;
      existing.signature = signature;
      return;
    }
    if (existing) {
      if (existing.timer !== null && existing.timer !== undefined) clearTimer(existing.timer);
      pending.delete(key);
    }
    // 有界：超过上限时丢掉最旧的一条（先按入队时间，再按顺序）。
    if (pending.size >= maxPending) {
      let oldestKey: string | null = null;
      let oldestAt = Number.POSITIVE_INFINITY;
      for (const [candidate, item] of pending) {
        if (item.queuedAt < oldestAt) {
          oldestAt = item.queuedAt;
          oldestKey = candidate;
        }
      }
      if (oldestKey !== null) dropPending(oldestKey);
    }
    const handle = Symbol(`capture-${++sequence}`);
    const item: Pending = { request, signature, queuedAt: now(), timer: null, handle };
    counters.queued += 1;
    pending.set(key, item);
    if (options?.immediate === true) {
      dropPending(key);
      void save(key, item);
      return;
    }
    schedule(key, item);
  };

  const flush: HistoryCapture["flush"] = async () => {
    if (disposed) return;
    const entries = [...pending.entries()];
    for (const [key] of entries) dropPending(key);
    await Promise.all(entries.map(([key, item]) => save(key, item)));
  };

  const dispose = () => {
    if (disposed) return;
    disposed = true;
    for (const key of [...pending.keys()]) dropPending(key);
  };

  const stats: HistoryCapture["stats"] = () => Object.freeze({
    queued: counters.queued,
    saved: counters.saved,
    deduped: counters.deduped,
    skippedDisabled: counters.skippedDisabled,
    errors: counters.errors,
    lastError: counters.lastError,
  });

  return { offer, flush, dispose, stats };
}
