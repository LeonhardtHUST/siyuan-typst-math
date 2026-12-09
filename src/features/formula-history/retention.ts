/**
 * 公式历史的保留策略（PLAN-20261208 §9.1、task-6）：**五个维度**的裁剪，纯逻辑。
 *
 *   1. 每公式最大条数      `maxPerFormula`
 *   2. 最大天数            `maxAgeDays`
 *   3. 单文档压缩字节      `maxDocumentBytes`
 *   4. 总量压缩字节        `maxTotalBytes`
 *   5. 文档数              `maxDocuments`
 *
 * 恒定不变量：**每个公式的最新一条检查点永远保留**（整篇文档被 LRU 淘汰是另一回事，
 * 那是文档级的整片淘汰，不做条目级的部分删除）。
 *
 * 淘汰顺序是确定的（先超龄 → 再按文档 LRU/总量 → 再每公式最旧），所有排序都带稳定的
 * 次级键（`id` / `docId`），所以同样的输入永远得到同样的结果；每次裁剪都返回
 * `{kept, dropped, bytes}` 供统计。
 *
 * 本模块不做 IO、不压缩：需要知道「压缩后多大」的第 3 维通过 `measure` 回调由 store
 * 提供（store 编码一次得到真实字节数，retention 据此按比例成批地丢最旧条目再复测）。
 */
import type { DocumentSummary, FormulaCheckpoint, HistoryLimits, RetentionPolicy } from "./types.ts";
import { defaultHistoryLimits, defaultRetentionPolicy, formulaKeyOf, sortCheckpoints, utf8ByteLength } from "./types.ts";

export type RetentionOutcome<T> = Readonly<{
  kept: readonly T[];
  dropped: readonly T[];
  /** 对检查点：保留部分的未压缩 JSON 字节数（估计值）；对文档：保留部分的压缩字节总和。 */
  bytes: number;
}>;

const dayMs = 24 * 60 * 60 * 1000;

const clampInteger = (value: unknown, fallback: number, min: number, max: number): number => {
  if (typeof value !== "number" || !Number.isFinite(value)) return fallback;
  return Math.min(max, Math.max(min, Math.floor(value)));
};

/**
 * 把用户策略夹进 `[下限, 硬上限]`：策略只能收紧，不能放宽 `HistoryLimits`。
 * 缺省或非法的维度取默认值。
 */
export const normalizeRetentionPolicy = (
  input: Partial<RetentionPolicy> | null | undefined,
  limits: HistoryLimits = defaultHistoryLimits,
): RetentionPolicy => ({
  maxPerFormula: clampInteger(input?.maxPerFormula, defaultRetentionPolicy.maxPerFormula, 1, limits.maxCheckpointsPerDocument),
  maxAgeDays: clampInteger(input?.maxAgeDays, defaultRetentionPolicy.maxAgeDays, 0, 36500),
  maxDocumentBytes: clampInteger(input?.maxDocumentBytes, defaultRetentionPolicy.maxDocumentBytes, 1024, limits.maxPayloadBytes),
  maxTotalBytes: clampInteger(input?.maxTotalBytes, defaultRetentionPolicy.maxTotalBytes, 1024, limits.maxTotalBytes),
  maxDocuments: clampInteger(input?.maxDocuments, defaultRetentionPolicy.maxDocuments, 1, limits.maxDocuments),
});

/** 每个公式的最新一条（`capturedAt` 最大，同一时刻 `id` 最大）。 */
const newestPerFormula = (checkpoints: readonly FormulaCheckpoint[]): Map<string, FormulaCheckpoint> => {
  const newest = new Map<string, FormulaCheckpoint>();
  for (const checkpoint of checkpoints) {
    const key = formulaKeyOf(checkpoint);
    const current = newest.get(key);
    if (current === undefined || checkpoint.capturedAt > current.capturedAt ||
        (checkpoint.capturedAt === current.capturedAt && checkpoint.id > current.id)) {
      newest.set(key, checkpoint);
    }
  }
  return newest;
};

/**
 * 可淘汰的检查点及其确定顺序：去掉每个公式的最新一条后，按 `capturedAt` 升序（最旧优先），
 * 同一时刻按 `id` 升序。任何条目级裁剪都只从这个序列的头部取。
 */
export const droppableCheckpoints = (checkpoints: readonly FormulaCheckpoint[]): FormulaCheckpoint[] => {
  const newest = newestPerFormula(checkpoints);
  const keep = new Set<FormulaCheckpoint>(newest.values());
  return sortCheckpoints(checkpoints.filter((checkpoint) => !keep.has(checkpoint)));
};

/**
 * 第 1、2 维（条数、天数）：不做 IO，直接得出保留集合。
 * 先淘汰超龄条目，再对每个公式只保留最新的 `maxPerFormula` 条；每公式最新一条恒定保留。
 */
export const applyCheckpointRetention = (
  checkpoints: readonly FormulaCheckpoint[],
  policy: RetentionPolicy,
  now: number,
  limits: HistoryLimits = defaultHistoryLimits,
): RetentionOutcome<FormulaCheckpoint> => {
  const sorted = sortCheckpoints(checkpoints);
  const newest = newestPerFormula(sorted);
  // 0 表示“永不按时间淘汰”，不能被当成 0 天；用 -Infinity 让超龄过滤失效。
  const cutoff = policy.maxAgeDays > 0 ? now - policy.maxAgeDays * dayMs : Number.NEGATIVE_INFINITY;
  const isProtected = (checkpoint: FormulaCheckpoint): boolean => newest.get(formulaKeyOf(checkpoint)) === checkpoint;
  const notAged = sorted.filter((checkpoint) => isProtected(checkpoint) || checkpoint.capturedAt >= cutoff);
  const perFormula = new Map<string, FormulaCheckpoint[]>();
  for (const checkpoint of notAged) {
    const key = formulaKeyOf(checkpoint);
    const list = perFormula.get(key);
    if (list === undefined) perFormula.set(key, [checkpoint]);
    else list.push(checkpoint);
  }
  const kept = new Set<FormulaCheckpoint>();
  for (const list of perFormula.values()) {
    // 每个公式内已按时间升序；超过上限时丢最旧的。
    for (const checkpoint of list.length > policy.maxPerFormula ? list.slice(list.length - policy.maxPerFormula) : list) kept.add(checkpoint);
  }
  // 第 0 维：单文档总条数硬上限。仍保护每个公式的最新一条，避免“每公式 50 条 × 很多公式”
  // 把单分片撑到 2048 条以上。
  let keptList = sortCheckpoints([...kept]);
  const totalCap = limits.maxCheckpointsPerDocument;
  if (keptList.length > totalCap) {
    const removable = droppableCheckpoints(keptList);
    const dropCount = keptList.length - totalCap;
    const droppedByCap = new Set(removable.slice(0, Math.min(dropCount, removable.length)));
    keptList = keptList.filter((checkpoint) => !droppedByCap.has(checkpoint));
  }
  return { kept: keptList, dropped: sorted.filter((checkpoint) => !keptList.includes(checkpoint)), bytes: utf8ByteLength(JSON.stringify(keptList)) };
};

export type FitMeasure = (kept: readonly FormulaCheckpoint[]) => Promise<number> | number;

export type FitOutcome = RetentionOutcome<FormulaCheckpoint> & Readonly<{ fits: boolean }>;

/**
 * 第 3 维（单文档压缩字节）：反复「量一次 → 超限则从可淘汰序列头部成批丢最旧 → 再量」。
 * 批量大小按超出比例估算（至少 1 条、外加 1 条余量），所以通常两次编码即可收敛；
 * 丢到只剩每公式最新一条仍然超限时停止并如实返回 `fits:false`，由调用方决定拒绝写入。
 */
export const trimCheckpointsToFit = async (
  checkpoints: readonly FormulaCheckpoint[],
  limitBytes: number,
  measure: FitMeasure,
): Promise<FitOutcome> => {
  const sorted = sortCheckpoints(checkpoints);
  const droppable = droppableCheckpoints(sorted);
  const droppedSet = new Set<FormulaCheckpoint>();
  const survivorsOf = (): FormulaCheckpoint[] => sorted.filter((checkpoint) => !droppedSet.has(checkpoint));
  let bytes = await measure(survivorsOf());
  let cursor = 0;
  while (bytes > limitBytes && cursor < droppable.length) {
    // measure 可能返回 Infinity（编码失败/超限）；此时不能拿 Infinity 算 batch（NaN 会让裁剪停滞）。
    const remaining = Math.max(1, sorted.length - cursor);
    const perItem = Number.isFinite(bytes) && bytes > 0 ? bytes / remaining : 0;
    const batch = perItem > 0
      ? Math.min(droppable.length - cursor, Math.max(1, Math.ceil((bytes - limitBytes) / perItem) + 1))
      : 1;
    for (let index = 0; index < batch; index += 1) droppedSet.add(droppable[cursor + index]);
    cursor += batch;
    bytes = await measure(survivorsOf());
  }
  const survivors = survivorsOf();
  return {
    kept: survivors,
    dropped: sorted.filter((checkpoint) => droppedSet.has(checkpoint)),
    bytes,
    fits: bytes <= limitBytes,
  };
};

/**
 * 第 4、5 维（总量、文档数）的**计划**：按「最久未更新优先」（`updatedAt` 升序，`docId` 升序）
 * 整片淘汰，直到文档数与压缩字节总量都不超过预算；总量维度下至少保留最新的一个文档
 * （单个文档自身超预算由第 3 维在文档内处理）。只返回计划，删除分片由 store 执行。
 */
export const planDocumentEviction = (
  documents: readonly DocumentSummary[],
  policy: RetentionPolicy,
): RetentionOutcome<DocumentSummary> => {
  const lru = [...documents].sort((left, right) => left.updatedAt - right.updatedAt || (left.docId < right.docId ? -1 : left.docId > right.docId ? 1 : 0));
  const kept: DocumentSummary[] = [];
  const dropped: DocumentSummary[] = [];
  let bytes = documents.reduce((sum, summary) => sum + summary.compressedBytes, 0);
  for (let index = 0; index < lru.length; index += 1) {
    const summary = lru[index];
    const remaining = lru.length - index;
    const overCount = remaining > policy.maxDocuments;
    const overBytes = bytes > policy.maxTotalBytes && remaining > 1;
    if (overCount || overBytes) {
      dropped.push(summary);
      bytes -= summary.compressedBytes;
    } else {
      kept.push(summary);
    }
  }
  const keptSorted = [...kept].sort((left, right) => left.docId < right.docId ? -1 : left.docId > right.docId ? 1 : 0);
  return { kept: keptSorted, dropped, bytes };
};

/** 文档摘要的总量统计（文档数、检查点数、压缩字节）。 */
export const summarizeDocuments = (documents: readonly DocumentSummary[]): Readonly<{ documents: number; checkpoints: number; bytes: number }> => {
  let checkpoints = 0;
  let bytes = 0;
  for (const summary of documents) {
    checkpoints += summary.checkpointCount;
    bytes += summary.compressedBytes;
  }
  return { documents: documents.length, checkpoints, bytes };
};
