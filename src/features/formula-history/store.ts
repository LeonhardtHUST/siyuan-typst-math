/**
 * 公式历史存储内核（PLAN-20261208 §9.1、task-6）：在「分片有界 JSON」之上做读写编排。
 *
 * 文件（名字都带 `formula-history/` 前缀，由宿主适配器映射到插件私有目录）：
 *   - `index.json`          明文 JSON：版本、策略快照、文档摘要、总量；不含公式源；≤ 64 KiB；**最后写**
 *   - `doc-<sha16>.json`    `{ data: base64(envelope) }`，envelope 见 codec.ts；一个文档一个分片
 *
 * 不变式（每一条都有测试）：
 *   - 启动不加载任何分片；`loadDocument` 只加载一个分片，内存里最多保留 1 份解压结果（LRU=1）。
 *   - 写流程固定为「读旧分片 → 裁剪 → 编码 → 写 → 回读校验 → 成功后才更新内存索引 → 写索引」；
 *     任何一步失败都不更新索引（不半写），失败一律返回 `{ok:false, reason}`，`reason` 是固定字符串。
 *   - 索引与分片不一致时**以分片为准**修复索引：分片缺失则删摘要；分片存在而摘要缺失/不符则按分片重写摘要。
 *   - 去重：同一公式内 `source + context` 相同 → 不新增，只更新时间（保留原 id）。
 *   - 每次追加后都执行全局预算：先按「最久未更新文档」整片淘汰（删分片 + 更新索引），
 *     仍超总量时再在文档内按「每公式最旧」裁剪；每公式最新一条永远保留。
 *
 * 所有 IO、压缩、摘要、时钟都可注入；本模块不 import 宿主 API，也不碰 settings/预设。
 */
import type { DocumentSummary, FormulaCheckpoint, HistoryDocument, HistoryIndex, HistoryLimits, RetentionPolicy } from "./types.ts";
import {
  contextDigestInput,
  defaultHistoryLimits,
  failed,
  formulaKeyOf,
  historyIndexVersion,
  historyDocumentVersion,
  sortCheckpoints,
  truncateChars,
  utf8ByteLength,
} from "./types.ts";
import { decodeDocument, encodeDocument, defaultSha256, parseCheckpoint, type CompressionCodec, type Sha256Fn } from "./codec.ts";
import {
  applyCheckpointRetention,
  droppableCheckpoints,
  normalizeRetentionPolicy,
  planDocumentEviction,
  summarizeDocuments,
  trimCheckpointsToFit,
} from "./retention.ts";

export type HistoryReadResult = Readonly<{ missing: boolean; data: string | null }>;

/** 宿主 IO 适配器：`read` 不存在返回 `{missing:true, data:null}`；`write` 返回是否成功；`remove` 可选。 */
export type HistoryIo = Readonly<{
  read(name: string): Promise<HistoryReadResult>;
  write(name: string, text: string): Promise<boolean>;
  remove?(name: string): Promise<boolean>;
}>;

export type HistoryStoreOptions = Readonly<{
  io: HistoryIo;
  codec?: CompressionCodec;
  sha256?: Sha256Fn;
  /** epoch 毫秒；默认 `Date.now()`。 */
  clock?: () => number;
  limits?: Partial<HistoryLimits>;
  /** 用户策略；缺省沿用索引里的策略快照，再缺省用默认值。 */
  policy?: Partial<RetentionPolicy>;
  /** 文件名前缀；宿主不支持子目录时适配器可改成空前缀。 */
  pathPrefix?: string;
}>;

export const historyPathPrefix = "formula-history/";
export const historyIndexFileName = "index.json";
export const shardBasename = (sha16: string): string => `doc-${sha16}.json`;
export const shardHostJson = (base64: string): string => JSON.stringify({ data: base64 });

type Failure<Reason extends string, Extra extends object = object> = Readonly<{ ok: false; reason: Reason } & Extra>;

export type LoadIndexResult = Readonly<{ ok: true; index: HistoryIndex }> | Failure<"io-error" | "index-corrupt", { detail?: string }>;
export type SaveIndexResult = Readonly<{ ok: true; bytes: number }> | Failure<"io-error" | "index-corrupt" | "index-too-large" | "write-failed" | "readback-mismatch">;
export type IndexRepair = "entry-added" | "entry-updated" | "entry-removed";
export type LoadDocumentResult =
  | Readonly<{ ok: true; document: HistoryDocument; cached: boolean; missing: boolean; payloadBytes: number; repaired: IndexRepair | null }>
  | Failure<"io-error" | "index-corrupt" | "index-too-large" | "write-failed" | "readback-mismatch" | "shard-corrupt" | "shard-doc-mismatch", { detail?: string }>;
export type AppendResult =
  | Readonly<{
    ok: true;
    /** 是否新增了一条检查点（false = 命中去重，只更新了时间）。 */
    appended: boolean;
    /** 目标检查点是否仍在写入后的文档里（过旧的检查点可能当场被保留策略淘汰）。 */
    kept: boolean;
    checkpoint: FormulaCheckpoint;
    /** 本次被保留策略淘汰的条数（含条数/天数/字节三个维度）。 */
    dropped: number;
    checkpointCount: number;
    payloadBytes: number;
    /** 本次追加后因全局预算被整片淘汰的文档。 */
    evicted: readonly string[];
    overBudget: boolean;
  }>
  | Failure<"io-error" | "index-corrupt" | "index-too-large" | "write-failed" | "readback-mismatch" | "shard-corrupt" | "shard-doc-mismatch" | "invalid-checkpoint" | "cleared" | "document-too-large" | "budget-exceeded", { detail?: string }>;
export type BudgetResult =
  | Readonly<{ ok: true; evicted: readonly string[]; trimmed: readonly string[]; failed: readonly string[]; totalBytes: number; overBudget: boolean }>
  | Failure<"io-error" | "index-corrupt" | "index-too-large" | "write-failed" | "readback-mismatch" | "shard-corrupt" | "shard-doc-mismatch", { evicted?: readonly string[]; detail?: string }>;
export type ClearResult = Readonly<{ ok: true; removed: number }> | Failure<"io-error" | "index-corrupt" | "index-too-large" | "write-failed" | "readback-mismatch" | "remove-unavailable" | "remove-failed", { removed?: number; failed?: readonly string[] }>;
export type StatsResult =
  | Readonly<{ ok: true; documents: number; checkpoints: number; compressedBytes: number; policy: RetentionPolicy; lastError: string | null }>
  | Failure<"io-error" | "index-corrupt", { lastError: string | null; detail?: string }>;

export type FormulaHistoryStore = Readonly<{
  /** 重新读取索引。缓存只在一次独占操作内有效。 */
  loadIndex(): Promise<LoadIndexResult>;
  /** 重读、校验并写回当前索引。 */
  saveIndex(): Promise<SaveIndexResult>;
  /** 加载一个文档分片（LRU=1）；缺分片视为空文档；索引不一致时以分片为准修复并写回索引。 */
  loadDocument(docId: string): Promise<LoadDocumentResult>;
  /** 追加一条检查点：读取 → 去重 → 裁剪 → 编码 → 写 → 回读 → 更新索引 → 全局预算。 */
  appendCheckpoint(checkpoint: FormulaCheckpoint, offeredAt?: number): Promise<AppendResult>;
  /** 执行全局预算：淘汰最久未更新的文档（删分片 + 更新索引），仍超总量则裁剪文档内最旧检查点。 */
  enforceGlobalBudget(): Promise<BudgetResult>;
  /** 删除所有分片并写回空索引；任何分片删不掉就不清空它对应的摘要。 */
  clearAll(): Promise<ClearResult>;
  /** 文档数、检查点数、压缩字节与最近错误。 */
  stats(): Promise<StatsResult>;
  /** 设置面板改了保留策略后即时生效（只影响后续裁剪，不改写已有分片）。 */
  setPolicy(policy: Partial<RetentionPolicy>): void;
}>;

type CacheEntry = { docId: string; document: HistoryDocument; payloadBytes: number };

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const emptyDocument = (docId: string, policy: RetentionPolicy): HistoryDocument =>
  ({ version: historyDocumentVersion, docId, policy, checkpoints: [] });

const compareDocId = (left: string, right: string): number => (left < right ? -1 : left > right ? 1 : 0);

const rebuildIndex = (documents: readonly DocumentSummary[], policy: RetentionPolicy, updatedAt: number, clearedAt?: number): HistoryIndex => ({
  ...(clearedAt === undefined ? {} : { clearedAt }),
  version: historyIndexVersion,
  policy,
  documents: [...documents].sort((left, right) => compareDocId(left.docId, right.docId)),
  totalBytes: documents.reduce((sum, summary) => sum + summary.compressedBytes, 0),
  updatedAt,
});

const titleOf = (document: HistoryDocument, limits: HistoryLimits): string => {
  const latest = document.checkpoints.reduce<FormulaCheckpoint | null>(
    (newest, checkpoint) => newest === null || checkpoint.capturedAt > newest.capturedAt ? checkpoint : newest, null);
  return latest === null ? "" : truncateChars(latest.context.title, limits.maxTitleChars);
};

// 同源窗口通过 Web Locks 串行。没有此 API 的宿主仍在同一加载上下文内串行。
let localHistoryQueue: Promise<unknown> = Promise.resolve();

export const createFormulaHistoryStore = (options: HistoryStoreOptions): FormulaHistoryStore => {
  const io = options.io;
  const codec = options.codec;
  const sha256 = options.sha256 ?? defaultSha256;
  const clock = options.clock ?? (() => Date.now());
  const limits = { ...defaultHistoryLimits, ...(options.limits ?? {}) } as HistoryLimits;
  const prefix = options.pathPrefix ?? historyPathPrefix;
  const indexName = `${prefix}${historyIndexFileName}`;

  let index: HistoryIndex | null = null;
  let cache: CacheEntry | null = null;
  let lastError: string | null = null;
  let policySource: Partial<RetentionPolicy> = options.policy ?? {};

  // loadDocument 也可能修复索引。所有入口都在拿到锁之后重读，不能用另一窗口修改前的缓存。
  const exclusive = async <T>(task: () => Promise<T>): Promise<T | Failure<"io-error", { lastError: string }>> => {
    const fresh = () => {
      index = null;
      cache = null;
      return task();
    };
    try {
      const locks = globalThis.navigator?.locks;
      if (locks) return await locks.request("siyuan-typst-math-formula-history", fresh);
      const run = localHistoryQueue.then(fresh, fresh);
      localHistoryQueue = run.catch(() => undefined);
      return await run;
    } catch {
      // 已有锁 API 但申请失败时不能在锁外重试写入。
      return fail("io-error", { lastError: "io-error" });
    }
  };

  const fail = <Reason extends string, Extra extends object>(reason: Reason, extra: Extra = {} as Extra): Failure<Reason, Extra> => {
    lastError = reason;
    return { ok: false, reason, ...extra };
  };

  const now = (): number => clock();
  const livePolicy = (): RetentionPolicy => normalizeRetentionPolicy({ ...(index?.policy ?? {}), ...policySource }, limits);

  const shardNameOf = async (docId: string): Promise<string | null> => {
    try {
      return `${prefix}${shardBasename((await sha256(new TextEncoder().encode(docId))).slice(0, 16))}`;
    } catch {
      return null;
    }
  };

  const readText = async (name: string): Promise<{ ok: true; missing: boolean; text: string | null } | Failure<"io-error">> => {
    try {
      const result = await io.read(name);
      if (result.missing || result.data === null) return { ok: true, missing: true, text: null };
      if (typeof result.data !== "string") return fail("io-error");
      // 适配层已按月上限预检；这里再兜底，避免异常宿主把超大字符串交给 JSON/base64 解码。
      if (result.data.length > limits.maxShardBase64Bytes + 1024) return fail("io-error");
      return { ok: true, missing: false, text: result.data };
    } catch {
      return fail("io-error");
    }
  };

  /** 回读比对按 JSON 语义（容忍宿主重新序列化空白），无法解析时退化为逐字比较。 */
  const sameJson = (left: string, right: string): boolean => {
    if (left === right) return true;
    try {
      return JSON.stringify(JSON.parse(left)) === JSON.stringify(JSON.parse(right));
    } catch {
      return false;
    }
  };

  const writeVerified = async (name: string, text: string): Promise<{ ok: true } | Failure<"io-error" | "write-failed" | "readback-mismatch">> => {
    try {
      if (!(await io.write(name, text))) return fail("write-failed");
    } catch {
      return fail("io-error");
    }
    const back = await readText(name);
    if (failed(back)) return back;
    if (back.missing || back.text === null || !sameJson(back.text, text)) return fail("readback-mismatch");
    return { ok: true };
  };

  const parseIndex = (text: string): { ok: true; index: HistoryIndex } | Failure<"index-corrupt", { detail: string }> => {
    if (utf8ByteLength(text) > limits.maxIndexBytes) return fail("index-corrupt", { detail: "index exceeds the size limit" });
    let parsed: unknown;
    try {
      parsed = JSON.parse(text);
    } catch {
      return fail("index-corrupt", { detail: "index is not JSON" });
    }
    if (!isRecord(parsed) || parsed.version !== historyIndexVersion) return fail("index-corrupt", { detail: "unsupported index version" });
    if (!isRecord(parsed.policy)) return fail("index-corrupt", { detail: "policy must be an object" });
    if (!Array.isArray(parsed.documents)) return fail("index-corrupt", { detail: "documents must be an array" });
    const documents: DocumentSummary[] = [];
    const seen = new Set<string>();
    for (const item of parsed.documents) {
      if (!isRecord(item) || typeof item.docId !== "string" || item.docId.length === 0 || item.docId.length > limits.maxDocIdChars || seen.has(item.docId)) {
        return fail("index-corrupt", { detail: "invalid or duplicate docId" });
      }
      if (typeof item.title !== "string" || typeof item.checkpointCount !== "number" || !Number.isInteger(item.checkpointCount) || item.checkpointCount < 0 ||
          typeof item.compressedBytes !== "number" || !Number.isInteger(item.compressedBytes) || item.compressedBytes < 0 ||
          typeof item.updatedAt !== "number" || !Number.isFinite(item.updatedAt) || item.updatedAt < 0) {
        return fail("index-corrupt", { detail: `invalid summary for ${item.docId}` });
      }
      seen.add(item.docId);
      documents.push({
        docId: item.docId,
        title: truncateChars(item.title, limits.maxTitleChars),
        checkpointCount: item.checkpointCount,
        compressedBytes: item.compressedBytes,
        updatedAt: Math.floor(item.updatedAt),
      });
    }
    const clearedAt = parsed.clearedAt;
    if (clearedAt !== undefined && (typeof clearedAt !== "number" || !Number.isFinite(clearedAt) || clearedAt < 0)) {
      return fail("index-corrupt", { detail: "invalid clear timestamp" });
    }
    return { ok: true, index: rebuildIndex(documents, normalizeRetentionPolicy(parsed.policy as RetentionPolicy, limits), now(),
      typeof clearedAt === "number" ? clearedAt : undefined) };
  };

  const loadIndexInternal = async (): Promise<LoadIndexResult> => {
    const read = await readText(indexName);
    if (failed(read)) return read;
    let next: HistoryIndex;
    if (read.missing || read.text === null) {
      next = rebuildIndex([], normalizeRetentionPolicy(options.policy ?? {}, limits), now());
    } else {
      const parsed = parseIndex(read.text);
      if (failed(parsed)) {
        index = null;
        return parsed;
      }
      next = parsed.index;
    }
    index = next;
    if (cache !== null && !next.documents.some((summary) => summary.docId === cache?.docId)) cache = null;
    return { ok: true, index: next };
  };

  const ensureIndexInternal = async (): Promise<LoadIndexResult> => (index === null ? loadIndexInternal() : { ok: true, index });

  const saveIndexInternal = async (): Promise<SaveIndexResult> => {
    const ensured = await ensureIndexInternal();
    if (failed(ensured)) return ensured;
    const text = JSON.stringify(ensured.index);
    const bytes = utf8ByteLength(text);
    if (bytes > limits.maxIndexBytes) return fail("index-too-large");
    const written = await writeVerified(indexName, text);
    return failed(written) ? written : { ok: true, bytes };
  };

  const summarize = (docId: string, entry: CacheEntry): DocumentSummary => {
    const previous = index?.documents.find((summary) => summary.docId === docId);
    const newest = Math.max(now(), ...(index?.documents.map((summary) => summary.updatedAt + 1) ?? [0]));
    return {
      docId,
      title: titleOf(entry.document, limits),
      checkpointCount: entry.document.checkpoints.length,
      compressedBytes: entry.payloadBytes,
      updatedAt: Math.max(previous?.updatedAt ?? 0, newest),
    };
  };

  const upsertIndex = (summaries: readonly DocumentSummary[]): void => {
    if (index === null) return;
    const byDocId = new Map(index.documents.map((summary) => [summary.docId, summary]));
    for (const summary of summaries) byDocId.set(summary.docId, summary);
    index = rebuildIndex([...byDocId.values()], index.policy, now(), index.clearedAt);
  };

  type LoadedDocument = { entry: CacheEntry; missing: boolean; cached: boolean; repaired: IndexRepair | null };

  /** 读取并解码一个分片；内存索引按分片修正（`persistRepair` 为 true 时立刻写回索引）。 */
  const loadDocumentInternal = async (docId: string, persistRepair: boolean): Promise<{ ok: true; loaded: LoadedDocument } | Failure<"io-error" | "index-corrupt" | "index-too-large" | "write-failed" | "readback-mismatch" | "shard-corrupt" | "shard-doc-mismatch", { detail?: string }>> => {
    if (cache !== null && cache.docId === docId) return { ok: true, loaded: { entry: cache, missing: false, cached: true, repaired: null } };
    const ensured = await ensureIndexInternal();
    if (failed(ensured)) return ensured;
    const name = await shardNameOf(docId);
    if (name === null) return fail("io-error");
    const read = await readText(name);
    if (failed(read)) return read;
    let entry: CacheEntry;
    let missing = false;
    if (read.missing || read.text === null) {
      missing = true;
      entry = { docId, document: emptyDocument(docId, ensured.index.policy), payloadBytes: 0 };
    } else {
      let host: unknown;
      try {
        host = JSON.parse(read.text);
      } catch {
        return fail("shard-corrupt", { detail: "host JSON is invalid" });
      }
      if (!isRecord(host) || typeof host.data !== "string") return fail("shard-corrupt", { detail: "host JSON has no data string" });
      const decoded = await decodeDocument(host.data, { codec, sha256, limits });
      if (failed(decoded)) return fail("shard-corrupt", { detail: decoded.reason });
      if (decoded.document.docId !== docId) return fail("shard-doc-mismatch");
      entry = { docId, document: decoded.document, payloadBytes: decoded.payloadBytes };
    }
    cache = entry;
    const existing = ensured.index.documents.find((summary) => summary.docId === docId);
    let repaired: IndexRepair | null = null;
    if (missing && existing !== undefined) repaired = "entry-removed";
    else if (!missing && (existing === undefined || existing.checkpointCount !== entry.document.checkpoints.length || existing.compressedBytes !== entry.payloadBytes)) {
      repaired = existing === undefined ? "entry-added" : "entry-updated";
    }
    if (repaired === null) return { ok: true, loaded: { entry, missing, cached: false, repaired: null } };
    upsertIndex([]);
    if (repaired === "entry-removed") {
      if (index !== null) index = rebuildIndex(index.documents.filter((summary) => summary.docId !== docId), index.policy, index.updatedAt, index.clearedAt);
    } else {
      upsertIndex([summarize(docId, entry)]);
    }
    if (!persistRepair) return { ok: true, loaded: { entry, missing, cached: false, repaired } };
    const saved = await saveIndexInternal();
    if (failed(saved)) return saved;
    return { ok: true, loaded: { entry, missing, cached: false, repaired } };
  };

  type WrittenShard = { ok: true; entry: CacheEntry; base64: string; digest: string } | Failure<"io-error" | "write-failed" | "readback-mismatch" | "shard-corrupt" | "shard-doc-mismatch">;

  const writeShard = async (docId: string, checkpoints: readonly FormulaCheckpoint[]): Promise<WrittenShard> => {
    if (index === null) return fail("io-error");
    const encoded = await encodeDocument({ version: historyDocumentVersion, docId, policy: index.policy, checkpoints }, { codec, sha256, limits });
    if (failed(encoded)) return fail("shard-corrupt", { detail: encoded.reason });
    const name = await shardNameOf(docId);
    if (name === null) return fail("io-error");
    const written = await writeVerified(name, shardHostJson(encoded.base64));
    if (failed(written)) return written;
    const entry: CacheEntry = { docId, document: { version: historyDocumentVersion, docId, policy: index.policy, checkpoints: sortCheckpoints(checkpoints) }, payloadBytes: encoded.payloadBytes };
    cache = entry;
    return { ok: true, entry, base64: encoded.base64, digest: encoded.digest };
  };

  /** 第 3 维：编码一次量字节；超预算则按「每公式最旧」成批淘汰后复测，仍超限则拒绝写入。 */
  const fitAndWriteShard = async (docId: string, checkpoints: readonly FormulaCheckpoint[], limitBytes: number):
    Promise<{ ok: true; written: WrittenShard; dropped: number } | Failure<"io-error" | "write-failed" | "readback-mismatch" | "shard-corrupt" | "shard-doc-mismatch" | "document-too-large">> => {
    if (index === null) return fail("io-error");
    const measure = async (kept: readonly FormulaCheckpoint[]): Promise<number> => {
      const encoded = await encodeDocument({ version: historyDocumentVersion, docId, policy: index?.policy ?? livePolicy(), checkpoints: kept }, { codec, sha256, limits });
      return failed(encoded) ? Number.POSITIVE_INFINITY : encoded.payloadBytes;
    };
    const first = await measure(checkpoints);
    let kept = checkpoints;
    let dropped = 0;
    if (first > limitBytes) {
      const trimmed = await trimCheckpointsToFit(checkpoints, limitBytes, measure);
      kept = trimmed.kept;
      dropped = trimmed.dropped.length;
      if (!trimmed.fits) return fail("document-too-large");
    }
    const written = await writeShard(docId, kept);
    return failed(written) ? written : { ok: true, written, dropped };
  };

  const removeShard = async (docId: string): Promise<boolean> => {
    if (typeof io.remove !== "function") return false;
    const name = await shardNameOf(docId);
    if (name === null) return false;
    try {
      return (await io.remove(name)) === true;
    } catch {
      return false;
    }
  };

  const enforceBudgetInternal = async (): Promise<BudgetResult> => {
    const ensured = await ensureIndexInternal();
    if (failed(ensured)) return ensured;
    const policy = livePolicy();
    const plan = planDocumentEviction(ensured.index.documents, policy);
    const evicted: string[] = [];
    const failedRemovals: string[] = [];
    if (plan.dropped.length > 0) {
      for (const summary of plan.dropped) {
        if (await removeShard(summary.docId)) evicted.push(summary.docId);
        else failedRemovals.push(summary.docId);
      }
      const evictedSet = new Set(evicted);
      index = rebuildIndex(ensured.index.documents.filter((summary) => !evictedSet.has(summary.docId)), policy, now(), ensured.index.clearedAt);
      if (cache !== null && evictedSet.has(cache.docId)) cache = null;
      const saved = await saveIndexInternal();
      if (failed(saved)) return { ...saved, evicted };
    }
    const trimmed: string[] = [];
    const exhausted = new Set<string>();
    while (index !== null && index.totalBytes > policy.maxTotalBytes) {
      const candidate = [...index.documents]
        .sort((left, right) => left.updatedAt - right.updatedAt || compareDocId(left.docId, right.docId))
        .find((summary) => !exhausted.has(summary.docId));
      if (candidate === undefined || index === null) break;
      const loaded = await loadDocumentInternal(candidate.docId, false);
      if (failed(loaded)) return loaded;
      if (loaded.loaded.missing || droppableCheckpoints(loaded.loaded.entry.document.checkpoints).length === 0 || index === null) {
        exhausted.add(candidate.docId);
        continue;
      }
      const target = Math.max(1, loaded.loaded.entry.payloadBytes - (index.totalBytes - policy.maxTotalBytes));
      const trimmedResult = await trimCheckpointsToFit(loaded.loaded.entry.document.checkpoints, target, async (kept) => {
        if (index === null) return Number.POSITIVE_INFINITY;
        const encoded = await encodeDocument({ version: historyDocumentVersion, docId: candidate.docId, policy: index.policy, checkpoints: kept }, { codec, sha256, limits });
        return failed(encoded) ? Number.POSITIVE_INFINITY : encoded.payloadBytes;
      });
      const written = await writeShard(candidate.docId, trimmedResult.kept);
      if (failed(written)) return written;
      upsertIndex([summarize(candidate.docId, (written as { ok: true; entry: CacheEntry }).entry)]);
      trimmed.push(candidate.docId);
      if (!trimmedResult.fits) exhausted.add(candidate.docId);
    }
    if (trimmed.length > 0) {
      const saved = await saveIndexInternal();
      if (failed(saved)) return saved;
    }
    return {
      ok: true,
      evicted,
      trimmed,
      failed: failedRemovals,
      totalBytes: index?.totalBytes ?? 0,
      overBudget: (index?.totalBytes ?? 0) > policy.maxTotalBytes || (index?.documents.length ?? 0) > policy.maxDocuments,
    };
  };

  return {
    loadIndex: () => exclusive(loadIndexInternal),
    saveIndex: () => exclusive(saveIndexInternal),
    loadDocument: (docId) => exclusive(async () => {
      const loaded = await loadDocumentInternal(docId, true);
      if (failed(loaded)) return loaded;
      const { entry, missing, cached, repaired } = loaded.loaded;
      return { ok: true, document: entry.document, cached, missing, payloadBytes: entry.payloadBytes, repaired };
    }),
    appendCheckpoint: (checkpoint, offeredAt) => exclusive(async (): Promise<AppendResult> => {
      const parsed = parseCheckpoint(checkpoint, limits);
      if (failed(parsed)) return fail("invalid-checkpoint", { detail: parsed.detail });
      const incoming = parsed.checkpoint;
      const ensured = await ensureIndexInternal();
      if (failed(ensured)) return ensured;
      if (offeredAt !== undefined && ensured.index.clearedAt !== undefined && offeredAt <= ensured.index.clearedAt) {
        return fail("cleared");
      }
      const policy = livePolicy();
      const known = ensured.index.documents.some((summary) => summary.docId === incoming.docId);
      if (!known && ensured.index.documents.length >= policy.maxDocuments && typeof io.remove !== "function") return fail("budget-exceeded");
      const before = ensured.index;
      const loaded = await loadDocumentInternal(incoming.docId, false);
      if (failed(loaded)) return loaded;
      const entry = loaded.loaded.entry;
      const context = contextDigestInput(incoming.context);
      const key = formulaKeyOf(incoming);
      let duplicate: FormulaCheckpoint | null = null;
      for (const existing of entry.document.checkpoints) {
        if (formulaKeyOf(existing) !== key || existing.source !== incoming.source) continue;
        if (contextDigestInput(existing.context) === context) {
          duplicate = existing;
          break;
        }
      }
      let merged: readonly FormulaCheckpoint[];
      let target: FormulaCheckpoint;
      if (duplicate === null) {
        merged = [...entry.document.checkpoints, incoming];
        target = incoming;
      } else {
        target = { ...duplicate, capturedAt: incoming.capturedAt };
        merged = entry.document.checkpoints.map((existing) => (existing === duplicate ? target : existing));
      }
      const retained = applyCheckpointRetention(merged, policy, now(), limits);
      const fitted = await fitAndWriteShard(incoming.docId, retained.kept, policy.maxDocumentBytes);
      if (failed(fitted)) return fitted;
      const fittedOk = fitted as { ok: true; written: WrittenShard; dropped: number };
      const writtenOk = fittedOk.written as { ok: true; entry: CacheEntry; base64: string; digest: string };
      index = before;
      upsertIndex([summarize(incoming.docId, writtenOk.entry)]);
      const saved = await saveIndexInternal();
      if (failed(saved)) {
        index = before;
        return saved;
      }
      const budget = await enforceBudgetInternal();
      const evicted = failed(budget) ? budget.evicted ?? [] : budget.evicted;
      return {
        ok: true,
        appended: duplicate === null,
        kept: writtenOk.entry.document.checkpoints.includes(target),
        checkpoint: target,
        dropped: retained.dropped.length + fittedOk.dropped,
        checkpointCount: writtenOk.entry.document.checkpoints.length,
        payloadBytes: writtenOk.entry.payloadBytes,
        evicted,
        overBudget: failed(budget) ? true : budget.overBudget,
      };
    }),
    enforceGlobalBudget: () => exclusive(enforceBudgetInternal),
    clearAll: () => exclusive(async (): Promise<ClearResult> => {
      const ensured = await ensureIndexInternal();
      if (failed(ensured)) return ensured;
      if (ensured.index.documents.length > 0 && typeof io.remove !== "function") return fail("remove-unavailable");
      const failedRemovals: string[] = [];
      let removed = 0;
      for (const summary of ensured.index.documents) {
        if (await removeShard(summary.docId)) removed += 1;
        else failedRemovals.push(summary.docId);
      }
      const clearedAt = now();
      index = rebuildIndex(ensured.index.documents.filter((summary) => failedRemovals.includes(summary.docId)),
        ensured.index.policy, clearedAt, clearedAt);
      cache = null;
      const saved = await saveIndexInternal();
      if (failed(saved)) return saved;
      if (failedRemovals.length > 0) return fail("remove-failed", { removed, failed: failedRemovals });
      lastError = null;
      return { ok: true, removed };
    }),
    setPolicy: (next) => { policySource = { ...next }; },
    stats: () => exclusive(async (): Promise<StatsResult> => {
      const ensured = await ensureIndexInternal();
      if (failed(ensured)) return { ...fail(ensured.reason, { detail: ensured.detail }), lastError: lastError };
      const summary = summarizeDocuments(ensured.index.documents);
      return { ok: true, documents: summary.documents, checkpoints: summary.checkpoints, compressedBytes: summary.bytes, policy: livePolicy(), lastError };
    }),
  };
};
