/**
 * 公式历史检查点（§9.2/§9.3）的捕获控制：纯调度，不碰 DOM 与存储实现。
 *
 * 约束：
 * - 绝不阻塞输入：`offer()` 只记下最新请求并在间隔到点后异步写；
 * - 同一公式同一内容不重复写（签名去重，含上下文摘要）；
 * - 失败不抛给调用方，只记统计并回调 `onError`；
 * - 有界：最多保留 32 个待写公式，超出丢最旧；单公式最多一个在途写。
 */

import { contextDigestInput, defaultHistoryLimits, type FormulaCheckpoint, type FormulaContext } from "./types.ts";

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
  appendCheckpoint(checkpoint: FormulaCheckpoint, offeredAt?: number): Promise<HistoryAppendResult>;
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
  reset(): void;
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
  digestText(JSON.stringify([request.source, contextDigestInput(request.context)]));

/** 按公式所在一侧保留上下文，不在历史数据里插入省略号，也不切断代理对。 */
export const formulaExcerpt = (value: string, side: "before" | "after", limit = defaultHistoryLimits.maxContextChars): string => {
  const text = String(value ?? "").replace(/[\u200b-\u200d\ufeff]/g, "").replace(/\s+/g, " ").trim();
  if (text.length <= limit) return text;
  return side === "before"
    ? text.slice(-limit).replace(/^[\udc00-\udfff]/, "")
    : text.slice(0, limit).replace(/[\ud800-\udbff]$/, "");
};

const clampContext = (value: string, limit: number): string => {
  const text = String(value ?? "").replace(/[\u200b-\u200d\ufeff]/g, "").replace(/\s+/g, " ").trim();
  return text.length <= limit ? text : `${text.slice(0, Math.max(0, limit - 1))}…`;
};

const normalizeContext = (context: FormulaContext): FormulaContext => ({
  ...(context.inlineSiblings === undefined ? {} : { inlineSiblings: context.inlineSiblings }),
  title: clampContext(context.title, defaultHistoryLimits.maxTitleChars),
  headingPath: clampContext(context.headingPath, defaultHistoryLimits.maxContextChars),
  before: formulaExcerpt(context.before, "before"),
  after: formulaExcerpt(context.after, "after"),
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
  offeredAt: number;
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
  const inflight = new Map<string, Promise<void>>();
  let disposed = false;
  let epoch = 0;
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

  const save = async (key: string, item: Pending, generation: number): Promise<void> => {
    try {
      const checkpoint: FormulaCheckpoint = Object.freeze({
        ...item.request,
        id: makeId(),
        capturedAt: now(),
        context: normalizeContext(item.request.context),
      });
      const result = await deps.sink.appendCheckpoint(checkpoint, item.offeredAt);
      if (generation !== epoch) return;
      if (result.ok) {
        counters.saved += 1;
        lastSaved.set(key, item.signature);
        if (result.deduped === true) counters.deduped += 1;
      } else if (result.reason === "cleared") {
        lastSaved.clear();
      } else {
        reportError(result.reason ?? "append-failed");
      }
    } catch (error) {
      if (generation === epoch) reportError(error instanceof Error ? error.message : String(error));
    }
  };

  // 到期、立即保存或 flush 都将 timer 设为 null。上一次写完后再取该公式的最新请求。
  const start = (key: string) => {
    const item = pending.get(key);
    if (!item || item.timer !== null || inflight.has(key)) return;
    pending.delete(key);
    if (!settings().enabled) {
      counters.skippedDisabled += 1;
      return;
    }
    if (lastSaved.get(key) === item.signature) {
      counters.deduped += 1;
      return;
    }
    inflight.set(key, save(key, item, epoch).finally(() => {
      inflight.delete(key);
      start(key);
    }));
  };

  const schedule = (key: string, item: Pending) => {
    const delay = Math.max(0, item.queuedAt + intervalMs() - now());
    item.timer = setTimer(() => {
      if (pending.get(key) !== item) return;
      item.timer = null;
      start(key);
    }, delay);
  };

  const offer: HistoryCapture["offer"] = (request, options) => {
    if (disposed) return;
    const config = settings();
    if (!config.enabled) {
      reset();
      counters.skippedDisabled += 1;
      return;
    }
    const invalid = validateCaptureRequest(request);
    if (invalid !== null) {
      dropPending(captureKey(request));
      if (invalid !== "empty-source") reportError(invalid);
      return;
    }
    const key = captureKey(request);
    const signature = captureSignature(request);
    if (!inflight.has(key) && lastSaved.get(key) === signature) {
      dropPending(key);
      counters.deduped += 1;
      return;
    }
    const existing = pending.get(key);
    if (existing && options?.immediate !== true) {
      // 保持第一次入队的时间：持续输入时仍按 interval 落一次检查点，而不是无限推迟。
      existing.request = request;
      existing.signature = signature;
      existing.offeredAt = now();
      return;
    }
    if (existing) dropPending(key);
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
    const queuedAt = now();
    const item: Pending = { request, signature, queuedAt, offeredAt: queuedAt, timer: null };
    counters.queued += 1;
    pending.set(key, item);
    if (options?.immediate === true) start(key);
    else schedule(key, item);
  };

  const flush: HistoryCapture["flush"] = async () => {
    if (disposed) return;
    while (pending.size > 0 || inflight.size > 0) {
      for (const [key, item] of pending) {
        if (item.timer !== null && item.timer !== undefined) clearTimer(item.timer);
        item.timer = null;
        start(key);
      }
      await Promise.all(inflight.values());
    }
  };

  const reset = () => {
    epoch += 1;
    for (const key of pending.keys()) dropPending(key);
    lastSaved.clear();
  };

  const dispose = () => {
    disposed = true;
    reset();
  };

  const stats: HistoryCapture["stats"] = () => Object.freeze({
    queued: counters.queued,
    saved: counters.saved,
    deduped: counters.deduped,
    skippedDisabled: counters.skippedDisabled,
    errors: counters.errors,
    lastError: counters.lastError,
  });

  return { offer, flush, reset, dispose, stats };
}
