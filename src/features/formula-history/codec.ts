/**
 * 公式历史分片的编码/解码（PLAN-20261208 §9.1）。
 *
 *   envelope = MAGIC "TYH1"(4B) + version(1B) + payloadLen(uint32 BE, 4B) + sha256(payload)(32B) + payload
 *   payload  = gzip(UTF-8 JSON)；运行环境没有 CompressionStream 时退化为纯 UTF-8（仍受全部上限约束）
 *   落盘     = JSON.stringify({ data: base64(envelope) })
 *
 * 解码顺序固定，任何一步不符都返回 `{ok:false, reason}`——**不抛未捕获异常、不猜测、不部分恢复**：
 *   base64 长度 → base64 → 包头长度 → MAGIC → 版本 → 负载长度/上限 → 摘要 →
 *   带预算的解压（输出超过 4 MiB 即中止，不等它解完）→ UTF-8 → JSON → 文档结构/条数。
 *
 * 压缩与摘要都可注入（`CompressionCodec` / `Sha256Fn`），Node 测试用 node:zlib 替身保证确定性；
 * 默认实现只依赖浏览器与 Node 18+ 都有的全局对象（CompressionStream、crypto.subtle、btoa/atob）。
 */
import type { FormulaCheckpoint, HistoryDocument, HistoryLimits, RetentionPolicy } from "./types.ts";
import { defaultHistoryLimits, failed, historyDocumentVersion, sortCheckpoints, utf8ByteLength } from "./types.ts";
import { decodeFormulaAttribute, legacyFormulaSource } from "./source.ts";
import { normalizeRetentionPolicy } from "./retention.ts";

export const historyEnvelopeMagic = "TYH1";
export const historyEnvelopeVersion = 1;
export const envelopeMagicOffset = 0;
export const envelopeVersionOffset = 4;
export const envelopeLengthOffset = 5;
export const envelopeDigestOffset = 9;
export const envelopePayloadOffset = 41;
const digestHexLength = 64;

/** 小写十六进制 sha256。默认走 `crypto.subtle`；测试可注入确定性替身。 */
export type Sha256Fn = (bytes: Uint8Array) => Promise<string>;

/**
 * 压缩层。`decompress` 必须尊重 `budget.maxBytes`：输出一旦超限就抛 `DecompressionBudgetError`，
 * 而不是把整份结果解出来再检查——否则解压炸弹仍会先撑爆内存。
 */
export type CompressionCodec = Readonly<{
  compress(bytes: Uint8Array): Promise<Uint8Array>;
  decompress(bytes: Uint8Array, budget: Readonly<{ maxBytes: number }>): Promise<Uint8Array>;
}>;

export type CodecOptions = Readonly<{
  codec?: CompressionCodec;
  sha256?: Sha256Fn;
  limits?: Partial<HistoryLimits>;
}>;

export type DecodeFailure =
  | "shard-too-large" | "invalid-base64" | "envelope-too-short" | "bad-magic" | "unsupported-version"
  | "payload-too-large" | "length-mismatch" | "digest-mismatch" | "hash-failed" | "gzip-unavailable"
  | "decompress-failed" | "decoded-too-large" | "invalid-utf8" | "invalid-json" | "invalid-document"
  | "too-many-checkpoints";

export type EncodeFailure = "text-too-large" | "compress-failed" | "payload-too-large" | "shard-too-large" | "hash-failed";

export type PayloadEncodeResult =
  | Readonly<{ ok: true; envelope: Uint8Array; payload: Uint8Array; payloadBytes: number; base64: string; base64Bytes: number; digest: string }>
  | Readonly<{ ok: false; reason: EncodeFailure }>;

export type PayloadDecodeResult =
  | Readonly<{ ok: true; json: string; payloadBytes: number; digest: string; compressed: boolean }>
  | Readonly<{ ok: false; reason: DecodeFailure }>;

export type DocumentEncodeResult =
  | Readonly<{ ok: true; base64: string; envelope: Uint8Array; payloadBytes: number; base64Bytes: number; digest: string; checkpointCount: number }>
  | Readonly<{ ok: false; reason: EncodeFailure | "invalid-document" | "too-many-checkpoints"; detail?: string }>;

export type DocumentDecodeResult =
  | Readonly<{ ok: true; document: HistoryDocument; payloadBytes: number; digest: string; compressed: boolean }>
  | Readonly<{ ok: false; reason: DecodeFailure; detail?: string }>;

/** 解压输出超过预算：由默认 codec 在流式解压途中抛出，映射为 `decoded-too-large`。 */
export class DecompressionBudgetError extends Error {
  constructor() {
    super("decompressed output exceeds the budget");
    this.name = "DecompressionBudgetError";
  }
}

/** 负载是 gzip 但运行环境没有 DecompressionStream：无法解码，不猜测。 */
export class DecompressionUnavailableError extends Error {
  constructor() {
    super("gzip payload cannot be decompressed without DecompressionStream");
    this.name = "DecompressionUnavailableError";
  }
}

const isGzip = (bytes: Uint8Array): boolean => bytes.length >= 2 && bytes[0] === 0x1f && bytes[1] === 0x8b;

type GzipStreamConstructor = new (format: "gzip") => TransformStream<Uint8Array, Uint8Array>;

const streamConstructors = (): { compress: GzipStreamConstructor | null; decompress: GzipStreamConstructor | null } => {
  const scope = globalThis as unknown as {
    CompressionStream?: GzipStreamConstructor;
    DecompressionStream?: GzipStreamConstructor;
  };
  return {
    compress: typeof scope.CompressionStream === "function" ? scope.CompressionStream : null,
    decompress: typeof scope.DecompressionStream === "function" ? scope.DecompressionStream : null,
  };
};

const singleChunkStream = (bytes: Uint8Array): ReadableStream<Uint8Array> =>
  new ReadableStream<Uint8Array>({
    start(controller) {
      controller.enqueue(bytes);
      controller.close();
    },
  });

/**
 * 默认压缩层：优先 `CompressionStream("gzip")`；不可用（或压缩过程失败）时退化为纯 UTF-8。
 * 解压按 gzip 魔数 `1f 8b` 识别，所以同一份解码逻辑同时接受 gzip 与 plain 两种负载。
 * 解压是**流式带预算**的：累计输出超过 `budget.maxBytes` 立刻取消并抛 `DecompressionBudgetError`。
 */
export const gzipCodec: CompressionCodec = {
  async compress(bytes) {
    const Compressor = streamConstructors().compress;
    if (Compressor === null) return bytes;
    try {
      const stream = singleChunkStream(bytes).pipeThrough(new Compressor("gzip"));
      return new Uint8Array(await new Response(stream).arrayBuffer());
    } catch {
      return bytes;
    }
  },
  async decompress(bytes, budget) {
    if (!isGzip(bytes)) return bytes;
    const Decompressor = streamConstructors().decompress;
    if (Decompressor === null) throw new DecompressionUnavailableError();
    const reader = singleChunkStream(bytes).pipeThrough(new Decompressor("gzip")).getReader();
    const chunks: Uint8Array[] = [];
    let total = 0;
    try {
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        total += value.byteLength;
        if (total > budget.maxBytes) {
          await reader.cancel(new DecompressionBudgetError()).catch(() => undefined);
          throw new DecompressionBudgetError();
        }
        chunks.push(value);
      }
    } finally {
      reader.releaseLock();
    }
    const output = new Uint8Array(total);
    let offset = 0;
    for (const chunk of chunks) {
      output.set(chunk, offset);
      offset += chunk.byteLength;
    }
    return output;
  },
};

/** 纯 UTF-8 替身：模拟「没有 CompressionStream」的环境；遇到 gzip 负载明确报不可用。 */
export const plainCodec: CompressionCodec = {
  async compress(bytes) {
    return bytes;
  },
  async decompress(bytes) {
    if (isGzip(bytes)) throw new DecompressionUnavailableError();
    return bytes;
  },
};

const toHex = (bytes: Uint8Array): string => {
  let hex = "";
  for (let index = 0; index < bytes.length; index += 1) hex += bytes[index].toString(16).padStart(2, "0");
  return hex;
};

const hexToBytes = (hex: string): Uint8Array => {
  const bytes = new Uint8Array(digestHexLength);
  for (let index = 0; index < digestHexLength; index += 1) {
    bytes[index] = Number.parseInt(hex.slice(index * 2, index * 2 + 2), 16);
  }
  return bytes;
};

/** 默认 sha256：`crypto.subtle`（浏览器与 Node 18+ 都有）。 */
export const defaultSha256: Sha256Fn = async (bytes) => {
  const digest = await crypto.subtle.digest("SHA-256", bytes as BufferSource);
  return toHex(new Uint8Array(digest));
};

const sharedEncoder = new TextEncoder();

const resolveOptions = (options: CodecOptions) => ({
  codec: options.codec ?? gzipCodec,
  sha256: options.sha256 ?? defaultSha256,
  limits: { ...defaultHistoryLimits, ...(options.limits ?? {}) } as HistoryLimits,
});

/** 分块转换，避免大数组展开超出调用栈。 */
export const bytesToBase64 = (bytes: Uint8Array): string => {
  let binary = "";
  const chunkSize = 0x8000;
  for (let offset = 0; offset < bytes.length; offset += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(offset, offset + chunkSize));
  }
  return btoa(binary);
};

/** 非法 base64 返回 `null`（`atob` 对非法字符抛错）。 */
export const base64ToBytes = (text: string): Uint8Array | null => {
  let binary: string;
  try {
    binary = atob(text);
  } catch {
    return null;
  }
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) bytes[index] = binary.charCodeAt(index);
  return bytes;
};

/**
 * 编码任意 JSON 文本：UTF-8 → 压缩 → 包头（长度 + 摘要）→ base64。
 * 依次拒绝：明文超过解压预算、压缩失败、压缩负载超过 768 KiB、base64 超过 1 MiB。
 */
export const encodePayload = async (json: string, options: CodecOptions = {}): Promise<PayloadEncodeResult> => {
  const { codec, sha256, limits } = resolveOptions(options);
  const plain = sharedEncoder.encode(json);
  if (plain.byteLength > limits.maxDecodedBytes) return { ok: false, reason: "text-too-large" };
  let payload: Uint8Array;
  try {
    const compressed = await codec.compress(plain);
    if (!(compressed instanceof Uint8Array)) return { ok: false, reason: "compress-failed" };
    payload = compressed;
  } catch {
    return { ok: false, reason: "compress-failed" };
  }
  if (payload.byteLength > limits.maxPayloadBytes) return { ok: false, reason: "payload-too-large" };
  let digest: unknown;
  try {
    digest = await sha256(payload);
  } catch {
    return { ok: false, reason: "hash-failed" };
  }
  if (typeof digest !== "string" || !/^[0-9a-f]{64}$/i.test(digest)) return { ok: false, reason: "hash-failed" };
  const envelope = new Uint8Array(envelopePayloadOffset + payload.byteLength);
  envelope.set(sharedEncoder.encode(historyEnvelopeMagic), envelopeMagicOffset);
  envelope[envelopeVersionOffset] = historyEnvelopeVersion;
  new DataView(envelope.buffer).setUint32(envelopeLengthOffset, payload.byteLength, false);
  envelope.set(hexToBytes(digest.toLowerCase()), envelopeDigestOffset);
  envelope.set(payload, envelopePayloadOffset);
  const base64 = bytesToBase64(envelope);
  if (base64.length > limits.maxShardBase64Bytes) return { ok: false, reason: "shard-too-large" };
  return { ok: true, envelope, payload, payloadBytes: payload.byteLength, base64, base64Bytes: base64.length, digest };
};

/**
 * 解码 base64 文本并还原 JSON 文本。校验顺序见文件头；解压调用带预算的 `codec.decompress`。
 */
export const decodePayload = async (base64: string, options: CodecOptions = {}): Promise<PayloadDecodeResult> => {
  const { codec, sha256, limits } = resolveOptions(options);
  if (typeof base64 !== "string") return { ok: false, reason: "invalid-base64" };
  if (base64.length > limits.maxShardBase64Bytes) return { ok: false, reason: "shard-too-large" };
  const envelope = base64ToBytes(base64);
  if (envelope === null) return { ok: false, reason: "invalid-base64" };
  if (envelope.byteLength < envelopePayloadOffset) return { ok: false, reason: "envelope-too-short" };
  const magic = String.fromCharCode(...envelope.subarray(envelopeMagicOffset, envelopeVersionOffset));
  if (magic !== historyEnvelopeMagic) return { ok: false, reason: "bad-magic" };
  if (envelope[envelopeVersionOffset] !== historyEnvelopeVersion) return { ok: false, reason: "unsupported-version" };
  const declaredLength = new DataView(envelope.buffer, envelope.byteOffset, envelope.byteLength).getUint32(envelopeLengthOffset, false);
  if (declaredLength > limits.maxPayloadBytes) return { ok: false, reason: "payload-too-large" };
  const payload = envelope.subarray(envelopePayloadOffset);
  if (declaredLength !== payload.byteLength) return { ok: false, reason: "length-mismatch" };
  let digest: unknown;
  try {
    digest = await sha256(payload);
  } catch {
    return { ok: false, reason: "hash-failed" };
  }
  if (typeof digest !== "string" || !/^[0-9a-f]{64}$/i.test(digest)) return { ok: false, reason: "hash-failed" };
  const declaredDigest = toHex(envelope.subarray(envelopeDigestOffset, envelopePayloadOffset));
  if (digest.toLowerCase() !== declaredDigest) return { ok: false, reason: "digest-mismatch" };
  const compressed = isGzip(payload);
  let plain: Uint8Array;
  try {
    const decompressed = await codec.decompress(payload, { maxBytes: limits.maxDecodedBytes });
    if (!(decompressed instanceof Uint8Array)) return { ok: false, reason: "decompress-failed" };
    plain = decompressed;
  } catch (error) {
    if (error instanceof DecompressionBudgetError) return { ok: false, reason: "decoded-too-large" };
    if (error instanceof DecompressionUnavailableError) return { ok: false, reason: "gzip-unavailable" };
    return { ok: false, reason: "decompress-failed" };
  }
  if (plain.byteLength > limits.maxDecodedBytes) return { ok: false, reason: "decoded-too-large" };
  let json: string;
  try {
    json = new TextDecoder("utf-8", { fatal: true }).decode(plain);
  } catch {
    return { ok: false, reason: "invalid-utf8" };
  }
  return { ok: true, json, payloadBytes: payload.byteLength, digest, compressed };
};

/** 单条检查点的解析结果：字段不全/类型不符/超限都整体拒绝，并给出字段名。 */
export type CheckpointParseResult =
  | Readonly<{ ok: true; checkpoint: FormulaCheckpoint }>
  | Readonly<{ ok: false; reason: "invalid-checkpoint"; detail: string }>;

type FieldRead = Readonly<{ ok: true; value: string }> | Readonly<{ ok: false; detail: string }>;

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const readBoundedString = (value: unknown, maxChars: number, field: string, allowEmpty: boolean): FieldRead => {
  if (typeof value !== "string") return { ok: false, detail: `${field} must be a string` };
  if (!allowEmpty && value.length === 0) return { ok: false, detail: `${field} must not be empty` };
  if (value.length > maxChars) return { ok: false, detail: `${field} exceeds ${maxChars} chars` };
  return { ok: true, value };
};

const failCheckpoint = (detail: string): CheckpointParseResult => ({ ok: false, reason: "invalid-checkpoint", detail });

/** 校验并重建一条检查点（只保留已知字段；未知字段忽略，便于未来加字段）。 */
export const parseCheckpoint = (value: unknown, limits: HistoryLimits, legacy = false): CheckpointParseResult => {
  if (!isRecord(value)) return failCheckpoint("checkpoint must be an object");
  const id = readBoundedString(value.id, limits.maxIdChars, "id", false);
  if (failed(id)) return failCheckpoint(id.detail);
  if (typeof value.capturedAt !== "number" || !Number.isFinite(value.capturedAt) || value.capturedAt < 0) {
    return failCheckpoint("capturedAt must be a non-negative finite number");
  }
  const docId = readBoundedString(value.docId, limits.maxDocIdChars, "docId", false);
  if (failed(docId)) return failCheckpoint(docId.detail);
  const blockId = readBoundedString(value.blockId, limits.maxDocIdChars, "blockId", false);
  if (failed(blockId)) return failCheckpoint(blockId.detail);
  if (value.display !== "block" && value.display !== "inline") return failCheckpoint("display must be block or inline");
  const display = value.display;
  const slotValid = display === "block"
    ? value.slot === null
    : typeof value.slot === "number" && Number.isInteger(value.slot) && value.slot >= 0;
  if (!slotValid) return failCheckpoint("slot must be null for block or a non-negative integer for inline");
  if (typeof value.source !== "string") return failCheckpoint("source must be a string");
  if (value.source.length > limits.maxSourceBytes || utf8ByteLength(value.source) > limits.maxSourceBytes) {
    return failCheckpoint(`source exceeds ${limits.maxSourceBytes} bytes`);
  }
  const source = legacy ? legacyFormulaSource(value.source) : value.source;
  const mode = readBoundedString(value.mode, limits.maxModeChars, "mode", false);
  if (failed(mode)) return failCheckpoint(mode.detail);
  const context = value.context;
  if (!isRecord(context)) return failCheckpoint("context must be an object");
  const fields: Record<string, string> = { title: "", headingPath: "", before: "", after: "", blockText: "" };
  for (const field of Object.keys(fields)) {
    const read = readBoundedString(context[field], limits.maxContextChars, `context.${field}`, true);
    if (failed(read)) return failCheckpoint(read.detail);
    fields[field] = read.value;
  }
  let inlineSiblings = context.inlineSiblings;
  if (inlineSiblings !== undefined && (display !== "inline" || typeof inlineSiblings !== "string" ||
      inlineSiblings.length > limits.maxContextChars)) return failCheckpoint("invalid inline siblings");
  if (typeof inlineSiblings === "string") {
    // 输入框草稿可能与 DOM 里的原公式不同。与兄弟公式重名时保留历史，仅允许复制。
    try {
      const sources: unknown = JSON.parse(inlineSiblings);
      if (!Array.isArray(sources) || sources.length < (value.slot as number) ||
          sources.some(item => typeof item !== "string" || !item)) {
        inlineSiblings = undefined;
      } else {
        // Sibling snapshots always came from DOM attributes, even for drafts.
        const siblings = legacy ? sources.map(decodeFormulaAttribute) : sources;
        if (siblings.includes(source)) inlineSiblings = undefined;
        else if (legacy) inlineSiblings = JSON.stringify(siblings);
      }
    } catch {
      inlineSiblings = undefined;
    }
  }
  const checkpoint: FormulaCheckpoint = {
    id: id.value,
    capturedAt: Math.floor(value.capturedAt),
    docId: docId.value,
    blockId: blockId.value,
    display,
    slot: display === "block" ? null : (value.slot as number),
    source,
    mode: mode.value,
    context: {
      title: fields.title ?? "",
      headingPath: fields.headingPath ?? "",
      before: fields.before ?? "",
      after: fields.after ?? "",
      blockText: fields.blockText ?? "",
      ...(typeof inlineSiblings === "string" ? { inlineSiblings } : {}),
    },
  };
  return { ok: true, checkpoint };
};

const policyKeys: readonly (keyof RetentionPolicy)[] = ["maxPerFormula", "maxAgeDays", "maxDocumentBytes", "maxTotalBytes", "maxDocuments"];

type DocumentParseResult =
  | Readonly<{ ok: true; document: HistoryDocument }>
  | Readonly<{ ok: false; reason: "invalid-document" | "too-many-checkpoints"; detail: string }>;

/** 解析分片文档：结构、策略、每条检查点、文档归属与条数全部校验；任何一项不符整体拒绝。 */
export const parseHistoryDocument = (value: unknown, limits: HistoryLimits): DocumentParseResult => {
  if (!isRecord(value)) return { ok: false, reason: "invalid-document", detail: "document must be an object" };
  if (value.version !== historyDocumentVersion) return { ok: false, reason: "invalid-document", detail: "unsupported document version" };
  if (typeof value.docId !== "string" || value.docId.length === 0 || value.docId.length > limits.maxDocIdChars) {
    return { ok: false, reason: "invalid-document", detail: "docId must be a bounded non-empty string" };
  }
  if (!isRecord(value.policy)) return { ok: false, reason: "invalid-document", detail: "policy must be an object" };
  for (const key of policyKeys) {
    const raw = value.policy[key];
    if (typeof raw !== "number" || !Number.isFinite(raw) || raw < 0) {
      return { ok: false, reason: "invalid-document", detail: `policy.${key} must be a non-negative finite number` };
    }
  }
  if (!Array.isArray(value.checkpoints)) return { ok: false, reason: "invalid-document", detail: "checkpoints must be an array" };
  if (value.checkpoints.length > limits.maxCheckpointsPerDocument) {
    return { ok: false, reason: "too-many-checkpoints", detail: `${value.checkpoints.length} checkpoints exceed ${limits.maxCheckpointsPerDocument}` };
  }
  if (value.sourceEncoding !== undefined && value.sourceEncoding !== "plain") {
    return { ok: false, reason: "invalid-document", detail: "unsupported formula source encoding" };
  }
  const checkpoints: FormulaCheckpoint[] = [];
  for (const item of value.checkpoints) {
    const parsed = parseCheckpoint(item, limits, value.sourceEncoding === undefined);
    if (failed(parsed)) return { ok: false, reason: "invalid-document", detail: parsed.detail };
    if (parsed.checkpoint.docId !== value.docId) return { ok: false, reason: "invalid-document", detail: "checkpoint docId does not match the document" };
    checkpoints.push(parsed.checkpoint);
  }
  return {
    ok: true,
    document: {
      version: historyDocumentVersion,
      docId: value.docId,
      policy: normalizeRetentionPolicy(value.policy as RetentionPolicy, limits),
      checkpoints: sortCheckpoints(checkpoints),
    },
  };
};

/** 编码一个分片文档（先校验条数与每条检查点，再 `encodePayload`）。 */
export const encodeDocument = async (document: HistoryDocument, options: CodecOptions = {}): Promise<DocumentEncodeResult> => {
  const limits = { ...defaultHistoryLimits, ...(options.limits ?? {}) } as HistoryLimits;
  if (document.checkpoints.length > limits.maxCheckpointsPerDocument) {
    return { ok: false, reason: "too-many-checkpoints", detail: `${document.checkpoints.length} checkpoints` };
  }
  for (const checkpoint of document.checkpoints) {
    const parsed = parseCheckpoint(checkpoint, limits);
    if (failed(parsed)) return { ok: false, reason: "invalid-document", detail: parsed.detail };
  }
  // All in-memory checkpoints are plain source. Mark the entire shard so a
  // migrated literal entity survives subsequent saves and reloads unchanged.
  const payload = await encodePayload(JSON.stringify({ ...document, sourceEncoding: "plain" }), { ...options, limits });
  if (failed(payload)) return payload;
  return {
    ok: true,
    base64: payload.base64,
    envelope: payload.envelope,
    payloadBytes: payload.payloadBytes,
    base64Bytes: payload.base64Bytes,
    digest: payload.digest,
    checkpointCount: document.checkpoints.length,
  };
};

/** 解码一个分片文档（base64 → 校验 → 解压 → JSON → 结构校验）。 */
export const decodeDocument = async (base64: string, options: CodecOptions = {}): Promise<DocumentDecodeResult> => {
  const limits = { ...defaultHistoryLimits, ...(options.limits ?? {}) } as HistoryLimits;
  const payload = await decodePayload(base64, { ...options, limits });
  if (failed(payload)) return payload;
  let parsed: unknown;
  try {
    parsed = JSON.parse(payload.json);
  } catch {
    return { ok: false, reason: "invalid-json" };
  }
  const document = parseHistoryDocument(parsed, limits);
  if (failed(document)) return document;
  return { ok: true, document: document.document, payloadBytes: payload.payloadBytes, digest: payload.digest, compressed: payload.compressed };
};
