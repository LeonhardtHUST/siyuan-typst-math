/**
 * 公式历史（PLAN-20261208 §9）的**类型与硬上限**。
 *
 * 这是一份「常驻存储」特性：历史会跨会话累积，所以先把边界定死在这里——
 * 所有上限集中导出、可被注入覆盖（仅用于测试或用户设置收窄），任何模块都不得
 * 另写魔法数字。分片模型见 §9.1：
 *
 * | 文件 | 上限 | 内容 |
 * |---|---|---|
 * | `formula-history/index.json` | 64 KiB | 版本、策略快照、文档摘要、总量统计；**不含任何公式源** |
 * | `formula-history/doc-<sha16>.json` | 压缩负载 768 KiB；base64 后 1 MiB | 单文档检查点分片（gzip + 摘要 + base64） |
 * | 总量 | 16 MiB 压缩字节 / 100 个文档 | 超出按「最久未更新文档」整片淘汰 |
 *
 * 解析预算：单分片解压后 ≤ 4 MiB、检查点 ≤ 2048 条；单条 `source` ≤ 8 KiB（UTF-8 字节），
 * 上下文各字段 ≤ 256 字符，`id` ≤ 32 字符。
 *
 * 本文件只有类型、常量与不依赖运行环境的纯函数；不 import 任何宿主或 Node API。
 */

/** 公式在块里的呈现方式；块公式的 `slot` 恒为 `null`，行内公式为第 N 条（从 0 起）。 */
export type FormulaDisplay = "block" | "inline";

/** 捕获时从 DOM 读取并冻结的上下文摘要；恢复时即使上下文已变也能看清原貌。 */
export type FormulaContext = Readonly<{
  title: string;
  headingPath: string;
  before: string;
  after: string;
  blockText: string;
  /** 其余行内公式按原顺序组成的 JSON 数组。旧记录、重名或超限时仅可复制。 */
  inlineSiblings?: string;
}>;

/** 一条检查点（§9.2）。所有字段在写入前都经 `codec.ts` 的校验，超限整体拒绝。 */
export type FormulaCheckpoint = Readonly<{
  /** 稳定 id，≤ 32 字符；由调用方生成（去重命中时保留原 id，只更新时间）。 */
  id: string;
  /** 捕获时刻（epoch 毫秒）。 */
  capturedAt: number;
  docId: string;
  blockId: string;
  display: FormulaDisplay;
  slot: number | null;
  /** 公式源码，UTF-8 ≤ 8 KiB。 */
  source: string;
  /** 渲染方言/模式名，例如 `typst`。 */
  mode: string;
  context: FormulaContext;
}>;

/**
 * 保留策略（五个维度）。用户可在设置里收窄；`retention.normalizeRetentionPolicy`
 * 负责把它夹在 `[下限, HistoryLimits]` 之内，所以策略永远不会放宽硬上限。
 */
export type RetentionPolicy = Readonly<{
  /** 每个公式最多保留的条数（永远保留最新一条）。 */
  maxPerFormula: number;
  /** 超过多少天的检查点被淘汰（每公式最新一条除外）。 */
  maxAgeDays: number;
  /** 单文档分片的压缩字节预算。 */
  maxDocumentBytes: number;
  /** 所有分片的压缩字节总预算。 */
  maxTotalBytes: number;
  /** 最多保留的文档数。 */
  maxDocuments: number;
}>;

/**
 * 硬上限。默认值即 §9.1 的表；测试通过注入 `Partial<HistoryLimits>` 把边界缩小后断言。
 */
export type HistoryLimits = Readonly<{
  /** `index.json` 序列化后的 UTF-8 字节上限。 */
  maxIndexBytes: number;
  /** 单分片 gzip 负载的字节上限（base64 之前）。 */
  maxPayloadBytes: number;
  /** 单分片整体 base64 文本的字节上限。 */
  maxShardBase64Bytes: number;
  /** 所有分片 gzip 负载的字节总和上限。 */
  maxTotalBytes: number;
  /** 文档（分片）数量上限。 */
  maxDocuments: number;
  /** 单分片解压后的字节上限（防解压炸弹，解压过程中即生效）。 */
  maxDecodedBytes: number;
  /** 单分片检查点条数上限。 */
  maxCheckpointsPerDocument: number;
  /** 单条 `source` 的 UTF-8 字节上限。 */
  maxSourceBytes: number;
  /** 上下文各字段的字符上限。 */
  maxContextChars: number;
  /** 检查点 `id` 的字符上限。 */
  maxIdChars: number;
  /** 索引里文档标题的字符上限（索引必须保持小文件，完整标题在分片里）。 */
  maxTitleChars: number;
  /** `docId` / `blockId` 的字符上限。 */
  maxDocIdChars: number;
  /** `mode` 的字符上限。 */
  maxModeChars: number;
}>;

export const kib = 1024;
export const mib = 1024 * 1024;

/** §9.1 的硬上限（集中导出，测试直接断言）。 */
export const defaultHistoryLimits: HistoryLimits = Object.freeze({
  maxIndexBytes: 64 * kib,
  maxPayloadBytes: 768 * kib,
  maxShardBase64Bytes: 1 * mib,
  maxTotalBytes: 16 * mib,
  maxDocuments: 100,
  maxDecodedBytes: 4 * mib,
  maxCheckpointsPerDocument: 2048,
  maxSourceBytes: 8 * kib,
  maxContextChars: 256,
  maxIdChars: 32,
  maxTitleChars: 64,
  maxDocIdChars: 128,
  maxModeChars: 32,
});

/** 默认保留策略：条数/天数取保守值，字节与文档数取硬上限。 */
export const defaultRetentionPolicy: RetentionPolicy = Object.freeze({
  maxPerFormula: 50,
  maxAgeDays: 30,
  maxDocumentBytes: 720 * kib, // 留出包头与 base64 膨胀的余量，避免 768 KiB 负载刚好撞 1 MiB 上限
  maxTotalBytes: defaultHistoryLimits.maxTotalBytes,
  maxDocuments: defaultHistoryLimits.maxDocuments,
});

export const historyIndexVersion = 1;
export const historyDocumentVersion = 1;

/** 索引里的文档摘要；不含公式源。 */
export type DocumentSummary = Readonly<{
  docId: string;
  /** 取自最新检查点的 `context.title`，截断到 `maxTitleChars`。 */
  title: string;
  checkpointCount: number;
  /** 该分片 gzip 负载的字节数（base64 之前）。 */
  compressedBytes: number;
  /** 该文档最近一次写入检查点的时刻（epoch 毫秒），文档 LRU 的依据。 */
  updatedAt: number;
}>;

/** `formula-history/index.json` 的内容（明文 JSON，最后写入）。 */
export type HistoryIndex = Readonly<{
  version: typeof historyIndexVersion;
  /** 使其他窗口在清空前排队的旧草稿失效。旧索引无此字段。 */
  clearedAt?: number;
  /** 写入索引时生效的策略快照。 */
  policy: RetentionPolicy;
  documents: readonly DocumentSummary[];
  /** `documents[].compressedBytes` 之和，加载时重新求和。 */
  totalBytes: number;
  updatedAt: number;
}>;

/** 单文档分片解压后的内容：检查点数组 + 写入时的策略快照。 */
export type HistoryDocument = Readonly<{
  version: typeof historyDocumentVersion;
  docId: string;
  policy: RetentionPolicy;
  /** 按 `capturedAt` 升序；同一时刻按 `id` 升序。 */
  checkpoints: readonly FormulaCheckpoint[];
}>;

/** 「同一个公式」的判定键：文档 + 块 + 呈现方式 + 行内序号。 */
export const formulaKeyOf = (checkpoint: FormulaCheckpoint): string =>
  `${checkpoint.docId}\u0000${checkpoint.blockId}\u0000${checkpoint.display}\u0000${checkpoint.slot === null ? "" : String(checkpoint.slot)}`;

/** 按 `capturedAt` 升序、同一时刻按 `id` 升序——所有模块共用这一确定性顺序。 */
export const sortCheckpoints = (checkpoints: readonly FormulaCheckpoint[]): FormulaCheckpoint[] =>
  [...checkpoints].sort((left, right) => left.capturedAt - right.capturedAt || (left.id < right.id ? -1 : left.id > right.id ? 1 : 0));

/** 不截断或归一化源码，避免相似段落被错认。空数组表示原段落仅此一条。 */
export const inlineSiblingSnapshot = (
  sources: readonly (string | null)[], slot: number,
): string | undefined => {
  const limit = defaultHistoryLimits.maxContextChars;
  if (slot < 0 || slot >= sources.length || sources.length > limit) return undefined;
  const siblings: string[] = [];
  let length = 0;
  for (const [i, value] of sources.entries()) {
    if (value === null || !value.length) return undefined;
    if (i === slot) continue;
    length += value.length;
    if (length > limit || value === sources[slot]) return undefined;
    siblings.push(value);
  }
  const snapshot = JSON.stringify(siblings);
  return snapshot.length <= limit ? snapshot : undefined;
};

/** 去重时也要区分不同的行内上下文。 */
export const contextDigestInput = (context: FormulaContext): string =>
  JSON.stringify([context.title, context.headingPath, context.before, context.after, context.blockText, context.inlineSiblings]);

/**
 * 判别 `{ok:true|false}` 结果的失败分支。本仓库基础 tsconfig 关着 `strict`，`!result.ok` 不能按
 * 字面量收窄联合类型，而显式的类型谓词可以——本特性内所有结果分支都经它判别。
 */
export const failed = <T extends { readonly ok: boolean }>(result: T): result is Extract<T, { readonly ok: false }> =>
  result.ok === false;

/** 按字符截断（不切坏代理对：截断点落在高位代理上时再退一格）。 */
export const truncateChars = (text: string, maxChars: number): string => {
  if (text.length <= maxChars) return text;
  const cut = text.slice(0, maxChars);
  const last = cut.charCodeAt(cut.length - 1);
  return last >= 0xd800 && last <= 0xdbff ? cut.slice(0, -1) : cut;
};

const sharedEncoder = new TextEncoder();

/** UTF-8 字节数。只用于已知很短的字符串（索引、上下文字段、≤ 8 KiB 的源码）。 */
export const utf8ByteLength = (text: string): number => sharedEncoder.encode(text).length;
