import {
  collectTransferables, protocolLimits, validateMainMessage, validateWorkerMessage,
} from "./worker-protocol.ts";
import type {
  CompileContext, CompileOutcome, EngineIdentity, InitializeMessage, MainMessage,
  ProtocolBudgets, ResourceManifestEntry, TrustedValidationOptions,
} from "./worker-protocol.ts";
import {
  getRuntimeEngineIdentity, runtimeAssets, runtimeAssetVirtualPath, runtimePluginName, runtimePluginVersion, sha256Hex,
} from "./runtime-assets.ts";
import type { RuntimeAsset } from "./runtime-assets.ts";
import {
  classifyAssetFetchFailure, resolveAssetFetchPlan,
  type AssetFetchFailureReason, type AssetSource,
} from "./asset-source.ts";
import {
  assetStorageEntryFor, decodeAssetTransport, fetchAssetStorage, resolveAssetStorageMode,
  type AssetStorage, type AssetStorageMode,
} from "./asset-transport.ts";
import { createDecodedAssetCache, mapWithConcurrency } from "./asset-decode-cache.ts";

export interface WorkerPort {
  postMessage(message: MainMessage, transfer: ArrayBuffer[]): void;
  addEventListener(type: string, listener: (event: any) => void): void;
  removeEventListener(type: string, listener: (event: any) => void): void;
  terminate(): void;
}

export type ClientTimers = {
  now(): number;
  setTimeout(callback: () => void, delay: number): unknown;
  clearTimeout(handle: unknown): void;
};

/**
 * 会话代际的可观察事件。
 *
 * generation 每次新建 Worker 会话单调递增（worker-instance 与 job 身份之外的第二层
 * 隔离）：组合根拿它判断“这个结果是不是旧代际的”，生产入口只在 recoverable=false
 * 时重置调度代际；正常轮换/活动 job 超时重启会话时 client 会保留自己的队列，此时
 * 重置调度器会错误取消可见请求，所以事件必须自带这个区分。
 */
export type WorkerSessionEvent =
  | {
    readonly type: "session-started";
    readonly generation: number;
    /** 当前初始化尝试序号：1 是首次，2 是初始化超时后的唯一一次自动重试。 */
    readonly attempt: number;
  }
  | {
    readonly type: "session-closed";
    readonly generation: number;
    readonly reason: string;
    /**
     * true：client 仍能继续（队列保留，pump 会用新会话重试排队任务）。
     * false：client 已整体放弃（初始化失败/重试用尽后清空队列、worker 创建失败、
     * 释放），组合根应让调度器进入新代际，旧请求不再提交。
     */
    readonly recoverable: boolean;
  };

export type TypstWorkerClientOptions = {
  workerFactory: () => WorkerPort;
  assetBaseUrl: string;
  trustedOrigin?: string;
  pluginName?: string;
  initializationTimeoutMs?: number;
  jobTimeoutMs?: number;
  cancelGraceMs?: number;
  rotateAfter?: number;
  /** How many pinned assets may be fetched/decoded concurrently (default 4). */
  assetConcurrency?: number;
  /** Test seam: use the page-wide decoded cache for a custom manifest. */
  sharedDecodedAssets?: boolean;
  maxQueued?: number;
  maxQueuedBytes?: number;
  fetcher?: typeof fetch;
  engineIdentity?: EngineIdentity;
  assets?: readonly RuntimeAsset[];
  digest?: (bytes: ArrayBuffer) => Promise<string>;
  timers?: ClientTimers;
  /** 会话 start/close 观察者；异常只被吞掉，不影响 client 状态机。 */
  onSessionEvent?: (event: WorkerSessionEvent) => void;
  /** E3-05：用户导入的字体，随初始化下发（role 必须为 font）。 */
  readonly extraFonts?: readonly ResourceManifestEntry[];
  /** E3-04：预置的 Universe 包（worker 会装进内存 access model）。 */
  readonly extraPackages?: NonNullable<InitializeMessage["extraPackages"]>;
  /**
   * ADR-012：静态资产来源。direct（默认）保持同源；jsdelivr 只改主线程 fetch base，
   * Worker 脚本、协议 assetBaseUrl 与同源校验不变。任何 CDN 失败都回退 direct。
   */
  readonly assetSource?: AssetSource;
  /** 首次回退时通知一次（原因只用于日志/UI 归类，回退判定本身是“任何异常”）。 */
  readonly onAssetSourceFallback?: (info: {
    readonly reason: AssetFetchFailureReason;
    readonly detail: string;
  }) => void;
  /**
   * Packed storage mode. Production bundles get it from the Vite define; the
   * option exists for tests. A custom `assets` manifest always stays raw.
   */
  readonly assetStorageMode?: AssetStorageMode;
};

type PendingJob = {
  id: number; context: CompileContext; bytes: number;
  resolve: (outcome: CompileOutcome) => void;
  signal?: AbortSignal; abort?: () => void;
  timer?: unknown; cancelTimer?: unknown; cancelling: boolean; settled: boolean;
};

type Session = {
  port: WorkerPort; id: string; generation: number; ready: boolean;
  completed: number; timer?: unknown; controller: AbortController;
  engine?: EngineIdentity;
  listeners: [string, (event: any) => void][];
};

const budgets: ProtocolBudgets = Object.freeze({
  maxSourceBytes: protocolLimits.maxSourceBytes,
  maxOutputBytes: protocolLimits.maxPdfOutputBytes,
  maxResources: protocolLimits.maxResources,
  maxResourceBytes: protocolLimits.maxResourceBytes,
  maxTotalResourceBytes: protocolLimits.maxTotalResourceBytes,
});
const defaultTimers: ClientTimers = {
  now: () => Date.now(),
  setTimeout: (callback, delay) => globalThis.setTimeout(callback, delay),
  clearTimeout: (handle) => globalThis.clearTimeout(handle as ReturnType<typeof setTimeout>),
};
const encoder = new TextEncoder();
let instanceSequence = 0;
/**
 * One decoded copy per locked digest for the page lifetime. Multiple service
 * clients (global + document scopes) otherwise hold and decode the same 56 MB
 * independently; the buffers are immutable and the Worker protocol copies them
 * before transfer, so sharing the reference is safe.
 */
const sharedDecodedAssets = createDecodedAssetCache({ maxBytes: 96 * 1024 * 1024 });
/** Test-only: forget page-wide decoded bytes between fixtures. */
export function clearSharedDecodedAssetsForTests(): void {
  sharedDecodedAssets.clear();
}

function positive(value: number, name: string, maximum = Number.MAX_SAFE_INTEGER): number {
  if (!Number.isSafeInteger(value) || value <= 0 || value > maximum) {
    throw new TypeError(`${name} must be a positive safe integer <= ${maximum}`);
  }
  return value;
}

function failure(code: string, detail: string): CompileOutcome {
  return { type: "infrastructure-error", code, detail: detail.slice(0, 512) };
}

function cancelled(reason: "consumer" | "disposed", settledBy: string): CompileOutcome {
  return { type: "cancelled", reason, settledBy };
}

function sameEngine(left: EngineIdentity, right: EngineIdentity): boolean {
  return left.sdkVersion === right.sdkVersion && left.compilerSha256 === right.compilerSha256
    && left.rendererSha256 === right.rendererSha256 && left.fontDigest === right.fontDigest
    && left.resourceLockDigest === right.resourceLockDigest;
}

export class TypstWorkerClient {
  private readonly options: TypstWorkerClientOptions;
  private readonly trust: TrustedValidationOptions;
  private readonly timers: ClientTimers;
  private readonly assets: readonly RuntimeAsset[];
  /** E3-05：用户导入的字体（随初始化下发，与 pinned assets 分开）。 */
  private readonly extraFonts: readonly ResourceManifestEntry[];
  private readonly extraPackages: NonNullable<InitializeMessage["extraPackages"]>;
  private readonly initializationTimeoutMs: number;
  private readonly jobTimeoutMs: number;
  private readonly cancelGraceMs: number;
  private readonly rotateAfter: number;
  private readonly maxQueued: number;
  private readonly maxQueuedBytes: number;
  private readonly onSessionEvent: ((event: WorkerSessionEvent) => void) | undefined;
  private readonly byteCache = new Map<string, ArrayBuffer>();
  private readonly assetConcurrency: number;
  /** Shared decoded cache applies to the built-in runtime assets only. */
  private readonly useSharedDecodedAssets: boolean;
  private readonly fetchCounts = new Map<string, number>();
  private readonly queue: PendingJob[] = [];
  private session?: Session;
  private active?: PendingJob;
  private disposed = false;
  private generation = 0;
  private nextJobId = 0;
  private queuedBytes = 0;
  private settledJobs = 0;
  /** 当前初始化回合内是否已经用掉唯一一次“超时后换新会话”的重试。 */
  private initializationRetryUsed = false;
  /** 当前初始化回合的尝试序号，只用于可观察事件。 */
  private initializationAttempt = 0;
  /** ADR-012：当前会话仍可尝试的来源；任一次 CDN 失败后固定为 direct。 */
  private assetFetchKind: AssetSource;
  /** 回退通知每次 client 生命周期只发一次。 */
  private assetFallbackReported = false;
  /** CDN 计划的 base；解析失败时为 null（直接 direct）。 */
  private readonly cdnAssetBaseUrl: string | null;
  /** 解析失败原因（仅日志）。 */
  private readonly assetSourceRejection: string | null;
  /** Packed transport: `raw` keeps the historic direct byte fetch. */
  private readonly assetStorageMode: AssetStorageMode;
  /** One validated storage manifest per asset base (immutable for a version). */
  private readonly storageByBase = new Map<string, Promise<AssetStorage>>();
  /** Brotli decoder WASM for this client (the module-level decoder is shared). */
  private brotliWasmPromise: Promise<ArrayBuffer> | null = null;

  constructor(options: TypstWorkerClientOptions) {
    if (typeof options.workerFactory !== "function") throw new TypeError("workerFactory is required");
    if (options.onSessionEvent !== undefined && typeof options.onSessionEvent !== "function") {
      throw new TypeError("onSessionEvent must be a function");
    }
    this.options = { ...options };
    this.timers = options.timers ?? defaultTimers;
    this.onSessionEvent = options.onSessionEvent;
    this.initializationTimeoutMs = positive(options.initializationTimeoutMs ?? 30000, "initializationTimeoutMs", 2147483647);
    this.jobTimeoutMs = positive(options.jobTimeoutMs ?? 30000, "jobTimeoutMs", 2147483647);
    this.cancelGraceMs = positive(options.cancelGraceMs ?? 500, "cancelGraceMs", 2147483647);
    this.rotateAfter = positive(options.rotateAfter ?? 400, "rotateAfter");
    this.assetConcurrency = positive(options.assetConcurrency ?? 4, "assetConcurrency", 8);
    // Custom test/embedding manifests (with their own digest hook) must not
    // populate or read the page-wide cache: their identities are fixtures.
    this.useSharedDecodedAssets = options.sharedDecodedAssets
      ?? (options.assets === undefined && options.digest === undefined);
    this.maxQueued = positive(options.maxQueued ?? 4096, "maxQueued", 4096);
    this.maxQueuedBytes = positive(options.maxQueuedBytes ?? 16 * 1024 * 1024, "maxQueuedBytes", 16 * 1024 * 1024);
    this.trust = {
      trustedOrigin: options.trustedOrigin ?? new URL(options.assetBaseUrl).origin,
      trustedPluginName: options.pluginName ?? runtimePluginName,
      assetBaseUrl: options.assetBaseUrl,
      budgets,
    };
    // ADR-012：CDN 只影响主线程 fetch 前缀；Worker 协议里的 assetBaseUrl 仍是同源值。
    const assetResolution = resolveAssetFetchPlan({
      source: options.assetSource,
      directBaseUrl: options.assetBaseUrl,
      packageName: this.trust.trustedPluginName,
      pluginVersion: runtimePluginVersion,
    });
    this.assetFetchKind = assetResolution.ok ? assetResolution.plan.kind : "direct";
    this.cdnAssetBaseUrl = assetResolution.ok && assetResolution.plan.kind === "jsdelivr"
      ? assetResolution.plan.baseUrl
      : null;
    this.assetSourceRejection = "reason" in assetResolution
      ? `${assetResolution.reason}: ${assetResolution.detail}`
      : null;
    if (this.assetSourceRejection !== null && options.assetSource === "jsdelivr") {
      // 不阻断启动：非法/过期的 CDN 计划直接按 direct 运行，只在日志留痕。
      console.warn(`[typst] 静态资产 CDN 不可用，已使用服务器资产：${this.assetSourceRejection}`);
    }
    validateWorkerMessage(null, this.trust);
    if (options.engineIdentity !== undefined) {
      const identity = validateMainMessage({
        protocolVersion: 1, kind: "initialize", workerInstanceId: "configuration", generation: 1,
        engine: options.engineIdentity, assetBaseUrl: options.assetBaseUrl, budgets,
      }, this.trust);
      if (identity.ok === false || identity.message.kind !== "initialize") {
        throw new TypeError("Invalid configured engine identity");
      }
      this.options.engineIdentity = Object.freeze(identity.message.engine);
    }
    if (options.assets !== undefined && (!options.engineIdentity || !options.digest)) {
      throw new TypeError("Custom test assets require explicit engineIdentity and digest");
    }
    this.assets = Object.freeze((options.assets ?? runtimeAssets).map((asset) => Object.freeze({ ...asset })));
    this.extraFonts = Object.freeze([...(options.extraFonts ?? [])]);
    this.extraPackages = Object.freeze([...(options.extraPackages ?? [])]);
    const seen = new Set<string>();
    let totalBytes = 0;
    for (const asset of this.assets) {
      if (!/^(fonts|wasm)\/[A-Za-z0-9._-]+$/.test(asset.path) || seen.has(asset.path)
        || !Number.isSafeInteger(asset.size) || asset.size < 0 || asset.size > budgets.maxResourceBytes
        || !/^[0-9a-f]{64}$/.test(asset.sha256)) throw new TypeError("Invalid pinned asset manifest");
      seen.add(asset.path);
      totalBytes += asset.size;
    }
    if (this.assets.length > budgets.maxResources || totalBytes > budgets.maxTotalResourceBytes) {
      throw new TypeError("Pinned assets exceed protocol budgets");
    }
    // The compiled bundle decides the production layout. Custom asset manifests
    // carry their own bytes and stay raw unless a test asks for packed explicitly.
    this.assetStorageMode = options.assetStorageMode === "packed" || options.assetStorageMode === "raw"
      ? options.assetStorageMode
      : options.assets === undefined ? resolveAssetStorageMode() : "raw";
  }

  snapshot() {
    return {
      disposed: this.disposed, workerGeneration: this.generation,
      inFlight: this.active ? 1 : 0, jobs: this.queue.length + (this.active ? 1 : 0),
      queued: this.queue.length, queuedBytes: this.queuedBytes, settledJobs: this.settledJobs,
      cachedAssets: this.byteCache.size,
      cachedAssetBytes: Array.from(this.byteCache.values()).reduce((sum, bytes) => sum + bytes.byteLength, 0),
      assetFetchCounts: Object.fromEntries(this.fetchCounts),
      assetStorageMode: this.assetStorageMode,
      sharedDecodedAssets: sharedDecodedAssets.stats(),
    };
  }

  execute(context: CompileContext, signal?: AbortSignal): Promise<CompileOutcome> {
    if (this.disposed) return Promise.resolve(cancelled("disposed", "client-disposed"));
    if (signal?.aborted) return Promise.resolve(cancelled("consumer", "queued-abort"));
    if (this.nextJobId >= Number.MAX_SAFE_INTEGER) return Promise.resolve(failure("job-id-exhausted", "Job IDs exhausted"));
    const id = ++this.nextJobId;
    const checked = validateMainMessage({
      protocolVersion: 1, kind: "compile", workerInstanceId: "validation", generation: 1,
      job: { jobId: id, context },
    }, this.trust);
    if (checked.ok === false) return Promise.resolve(failure(checked.code, checked.detail));
    if (checked.message.kind !== "compile") return Promise.resolve(failure("invalid-message", "Expected compile"));
    const normalized = checked.message.job.context;
    if (normalized.mode !== "document" || normalized.templateVersion !== "prepared-v1") {
      return Promise.resolve(failure("unprepared-context", "Worker client requires a prepared-v1 document"));
    }
    const bytes = encoder.encode(JSON.stringify(normalized)).byteLength
      + normalized.resources.reduce((total, resource) => total + resource.sizeBytes, 0);
    if (this.queue.length >= this.maxQueued || bytes > this.maxQueuedBytes - this.queuedBytes) {
      return Promise.resolve(failure("queue-full", "Worker client queue budget exceeded"));
    }
    return new Promise((resolve) => {
      const job: PendingJob = { id, context: normalized, bytes, resolve, signal, cancelling: false, settled: false };
      job.abort = () => this.abortJob(job);
      signal?.addEventListener("abort", job.abort, { once: true });
      this.queue.push(job);
      this.queuedBytes += bytes;
      if (signal?.aborted) this.abortJob(job);
      this.pump();
    });
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.closeSession("disposed", false);
    if (this.active) this.settle(this.active, cancelled("disposed", "client-disposed"));
    this.drainQueue(cancelled("disposed", "client-disposed"));
    this.byteCache.clear();
  }

  private settle(job: PendingJob, outcome: CompileOutcome): void {
    if (job.settled) return;
    job.settled = true;
    if (job.timer !== undefined) this.timers.clearTimeout(job.timer);
    if (job.cancelTimer !== undefined) this.timers.clearTimeout(job.cancelTimer);
    if (job.abort) job.signal?.removeEventListener("abort", job.abort);
    if (this.active === job) this.active = undefined;
    this.settledJobs += 1;
    job.resolve(outcome);
  }

  private drainQueue(outcome: CompileOutcome): void {
    const pending = this.queue.splice(0);
    this.queuedBytes = 0;
    pending.forEach((job) => this.settle(job, outcome));
  }

  private closeSession(reason: string, recoverable: boolean): void {
    const session = this.session;
    this.session = undefined;
    if (!session) return;
    session.controller.abort();
    if (session.timer !== undefined) this.timers.clearTimeout(session.timer);
    for (const [type, listener] of session.listeners) {
      try { session.port.removeEventListener(type, listener); } catch { }
    }
    try { session.port.terminate(); } catch { }
    this.emitSession({
      type: "session-closed", generation: session.generation, reason, recoverable,
    });
  }

  private emitSession(event: WorkerSessionEvent): void {
    const listener = this.onSessionEvent;
    if (listener === undefined) return;
    try {
      listener(event);
    } catch {
      // 观察者只读：它抛错不能改变 client 的状态机。
    }
  }

  /** 结束当前初始化回合：下一次显式请求重新获得一次“超时后换新会话”的重试预算。 */
  private resetInitializationBudget(): void {
    this.initializationRetryUsed = false;
    this.initializationAttempt = 0;
  }

  private failSession(session: Session, outcome: CompileOutcome): void {
    if (this.session !== session) return;
    const code = outcome.type === "infrastructure-error" ? outcome.code : outcome.type;
    if (!session.ready) {
      if (code === "initialization-timeout" && this.queue.length === 0) {
        // 已无等待者，仅回收超时的会话；下一次显式请求从新的初始化回合开始。
        // closeSession 会通知组合根，先复位预算以免同步订阅者看到上一回合的状态。
        this.resetInitializationBudget();
        this.closeSession(code, true);
        return;
      }
      // 初始化超时的典型成因是慢网络/冷启动；立即清空整队会让一次 180s 抖动杀掉
      // 所有可见请求。这里最多换一个新会话重试一次：排队中的 promise 保持 pending，
      // 新会话 ready 后照常按 FIFO 执行。第二次仍超时才整体失败。
      if (code === "initialization-timeout" && !this.initializationRetryUsed) {
        this.initializationRetryUsed = true;
        this.closeSession(code, true);
        this.pump();
        return;
      }
      this.closeSession(code, false);
      this.drainQueue(outcome);
      // 本回合已放弃；下一次显式请求重新获得一次重试预算，自动路径不会自循环。
      this.resetInitializationBudget();
      return;
    }
    // 已就绪会话的失败（活动 job 超时、worker error、协议错误）：活动 job 按
    // fail-fast 结算，不自动重排；排队任务保留，由新会话继续。
    this.closeSession(code, true);
    if (this.active) this.settle(this.active, outcome);
    this.pump();
  }

  private pump(): void {
    if (this.disposed || this.active || this.queue.length === 0) return;
    if (!this.session) {
      this.startSession();
      return;
    }
    const session = this.session;
    if (!session.ready) return;
    if (session.completed >= this.rotateAfter) {
      this.closeSession("rotated", true);
      this.startSession(true);
      return;
    }
    let job: PendingJob | undefined;
    while (this.queue.length > 0) {
      const candidate = this.queue.shift()!;
      this.queuedBytes -= candidate.bytes;
      if (candidate.context.fontDigest !== session.engine?.fontDigest) {
        this.settle(candidate, failure("engine-mismatch", "Context font digest differs from pinned engine"));
      } else {
        job = candidate;
        break;
      }
    }
    if (!job) return;
    this.active = job;
    job.timer = this.timers.setTimeout(() => {
      this.failSession(session, failure("compile-timeout", "Worker compile hard timeout"));
    }, this.jobTimeoutMs);
    try {
      const message: MainMessage = {
        protocolVersion: 1, kind: "compile", workerInstanceId: session.id,
        generation: session.generation, job: { jobId: job.id, context: job.context },
      };
      session.port.postMessage(message, collectTransferables(message));
    } catch {
      this.failSession(session, failure("worker-post-failed", "Cannot send compile message"));
    }
  }

  private startSession(afterRotation = false): void {
    let port: WorkerPort;
    try { port = this.options.workerFactory(); } catch {
      this.drainQueue(failure("worker-create-failed", "Cannot create Worker"));
      // 创建 Worker 失败是整队不可恢复的回合终点（这里不再 pump，因此不会自循环）；
      // 同时必须复位初始化预算，否则下一次显式请求会沿用上一回合已用掉的重试标记，
      // 首次 init timeout 直接整队失败，违背“每个显式请求各有一回合预算”。
      this.resetInitializationBudget();
      if (!afterRotation) {
        // No old pool has already signalled retirement in this path.
        this.emitSession({
          type: "session-closed", generation: this.generation,
          reason: "worker-create-failed", recoverable: false,
        });
      }
      // Rotation already closed the preceding generation. A second fatal close
      // for that same generation would reset the upper scheduler before its
      // subscribers could see worker-create-failed from drainQueue().
      return;
    }
    const session: Session = {
      port, id: `typst-${++instanceSequence}-${globalThis.crypto?.randomUUID?.() ?? "opaque"}`,
      generation: ++this.generation, ready: false, completed: 0,
      controller: new AbortController(), listeners: [],
    };
    this.session = session;
    this.initializationAttempt += 1;
    this.emitSession({
      type: "session-started", generation: session.generation, attempt: this.initializationAttempt,
    });
    try {
      const message = (event: MessageEvent) => this.receive(session, event.data);
      const error = () => this.failSession(session, failure("worker-error", "Worker error event"));
      const messageerror = () => this.failSession(session, failure("worker-message-error", "Worker message decoding failed"));
      session.listeners = [["message", message], ["error", error], ["messageerror", messageerror]];
      for (const [type, listener] of session.listeners) port.addEventListener(type, listener);
      session.timer = this.timers.setTimeout(() => {
        this.failSession(session, failure("initialization-timeout", "Worker initialization hard timeout"));
      }, this.initializationTimeoutMs);
      void this.initialize(session).catch(() => {
        this.failSession(session, failure("initialization-failed", "Pinned asset verification or initialization failed"));
      });
    } catch {
      this.failSession(session, failure("initialization-failed", "Cannot attach Worker session"));
    }
  }

  private async initialize(session: Session): Promise<void> {
    const engine = this.options.engineIdentity ?? await getRuntimeEngineIdentity();
    if (this.session !== session || this.disposed) return;
    session.engine = engine;
    // Fetch/decode up to `assetConcurrency` assets at once, but keep the
    // pinned manifest order and the per-session abort semantics. Cached decoded
    // bytes are shared by digest across clients (see sharedDecodedAssets).
    const loaded = await mapWithConcurrency(this.assets, this.assetConcurrency, async (asset) => {
      if (this.session !== session || this.disposed) return null;
      let bytes = this.byteCache.get(asset.path)
        ?? (this.useSharedDecodedAssets ? sharedDecodedAssets.get(asset.sha256) : undefined);
      if (bytes === undefined) {
        const fetched = await this.fetchAssetBytes(session, asset);
        if (fetched === null || this.session !== session || this.disposed) return null;
        bytes = fetched;
      }
      this.byteCache.set(asset.path, bytes);
      if (this.useSharedDecodedAssets) sharedDecodedAssets.set(asset.sha256, bytes);
      return { asset, bytes };
    });
    if (this.session !== session || this.disposed) return;
    const assets: ResourceManifestEntry[] = [];
    for (const item of loaded) {
      if (item === null) return;
      assets.push({
        virtualPath: runtimeAssetVirtualPath(item.asset), role: item.asset.path.startsWith("fonts/") ? "font" : "asset",
        sizeBytes: item.asset.size, sha256: item.asset.sha256, payload: { type: "bytes", bytes: item.bytes },
      });
    }
    const raw: InitializeMessage = {
      protocolVersion: 1, kind: "initialize", workerInstanceId: session.id, generation: session.generation,
      engine, assetBaseUrl: this.options.assetBaseUrl, budgets, assets,
      ...(this.extraFonts.length === 0 ? {} : { extraFonts: this.extraFonts }),
      ...(this.extraPackages.length === 0 ? {} : { extraPackages: this.extraPackages }),
    };
    const checked = validateMainMessage(raw, this.trust);
    if (checked.ok === false || checked.message.kind !== "initialize") throw new Error("Invalid initialization");
    session.port.postMessage(checked.message, collectTransferables(checked.message));
  }

  /** 一次资产请求 + size/SHA-256 校验；CSP/CORS/网络在 JS 侧都表现为异常。 */
  private async fetchVerifiedAsset(session: Session, asset: RuntimeAsset, baseUrl: string): Promise<ArrayBuffer> {
    const fetcher = this.options.fetcher ?? globalThis.fetch;
    const entry = await this.transportEntry(asset, baseUrl, session.controller.signal);
    this.fetchCounts.set(asset.path, (this.fetchCounts.get(asset.path) ?? 0) + 1);
    const response = await fetcher(new URL(entry === undefined ? asset.path : entry.transport.path, baseUrl).href, {
      signal: session.controller.signal,
      credentials: "same-origin",
      redirect: "error",
      mode: "cors",
      // 只对跨源 CDN 去掉 Referer；同源 direct 保持既有行为。
      ...(baseUrl === this.options.assetBaseUrl ? {} : { referrerPolicy: "no-referrer" as ReferrerPolicy }),
    });
    if (!response.ok) {
      const error = new Error("Asset response failed");
      (error as { status?: number }).status = typeof response.status === "number" ? response.status : 0;
      throw error;
    }
    const transport = await response.arrayBuffer();
    if (entry !== undefined) {
      // decodeAssetTransport verifies both the transport digest and the
      // reconstructed locked digest, so no second digest pass is needed here.
      return decodeAssetTransport(transport, entry, this.options.digest ?? sha256Hex, {
        brotliWasm: () => this.loadBrotliWasm(),
      });
    }
    if (transport.byteLength !== asset.size || await (this.options.digest ?? sha256Hex)(transport) !== asset.sha256) {
      throw new Error("Asset integrity mismatch");
    }
    return transport;
  }

  /**
   * The decoder is deliberately loaded from the direct deployment base: it is
   * part of the plugin package, not a locked runtime asset, so a CDN asset
   * source never needs to serve it and a CDN failure never blocks decoding.
   */
  private loadBrotliWasm(): Promise<ArrayBuffer> {
    if (this.brotliWasmPromise !== null) return this.brotliWasmPromise;
    const fetcher = this.options.fetcher ?? globalThis.fetch;
    const url = new URL("vendor/brotli-dec.wasm", this.options.assetBaseUrl).href;
    const pending = (async () => {
      const response = await fetcher(url, { credentials: "same-origin", cache: "force-cache", redirect: "error" });
      if (!response.ok) {
        const error = new Error("Brotli decoder response failed");
        (error as { status?: number }).status = typeof response.status === "number" ? response.status : 0;
        throw error;
      }
      const bytes = await response.arrayBuffer();
      if (bytes.byteLength === 0) throw new Error("Brotli decoder bytes are empty");
      return bytes;
    })();
    pending.catch(() => {
      if (this.brotliWasmPromise === pending) this.brotliWasmPromise = null;
    });
    this.brotliWasmPromise = pending;
    return pending;
  }

  /**
   * Packed transport lookup for one base. In `raw` mode (or for a partial
   * manifest) the caller keeps the historic raw path. A manifest fetch failure
   * is fatal for the direct base and triggers the CDN→direct fallback for the
   * CDN base, exactly like a failed asset request.
   */
  private async transportEntry(asset: RuntimeAsset, baseUrl: string, signal?: AbortSignal) {
    if (this.assetStorageMode !== "packed") return undefined;
    let pending = this.storageByBase.get(baseUrl);
    if (pending === undefined) {
      const crossOrigin = baseUrl !== this.options.assetBaseUrl;
      pending = fetchAssetStorage({
        baseUrl,
        version: runtimePluginVersion,
        lock: this.assets,
        fetcher: this.options.fetcher ?? globalThis.fetch,
        crossOrigin,
        signal,
      });
      // A rejected manifest must not poison later sessions/retries.
      pending.catch(() => this.storageByBase.delete(baseUrl));
      this.storageByBase.set(baseUrl, pending);
    }
    return assetStorageEntryFor(await pending, asset);
  }

  /**
   * 取一个锁资产：jsdelivr 失败一次后本会话固定 direct；已校验字节由 byteCache 复用。
   * 回退发生在 initialize 消息之前，不重建 Worker，也不会把 CDN 失败升级成 KaTeX。
   */
  private async fetchAssetBytes(session: Session, asset: RuntimeAsset): Promise<ArrayBuffer | null> {
    const attempt = async (baseUrl: string): Promise<ArrayBuffer | null> => {
      const bytes = await this.fetchVerifiedAsset(session, asset, baseUrl);
      return this.session !== session || this.disposed ? null : bytes;
    };
    if (this.assetFetchKind === "jsdelivr" && this.cdnAssetBaseUrl !== null) {
      try {
        return await attempt(this.cdnAssetBaseUrl);
      } catch (error) {
        if (this.session !== session || this.disposed) throw error;
        this.assetFetchKind = "direct";
        const reason = classifyAssetFetchFailure(error);
        const status = (error as { status?: number } | null)?.status;
        const message = error instanceof Error ? error.message : String(error ?? "");
        const detail = status && status >= 100 && status <= 599 ? `HTTP ${status}` : message.trim() || reason;
        this.reportAssetSourceFallback(reason, detail);
      }
    }
    // direct 失败保持原来的初始化失败语义，由上层决定重试/呈现。
    return attempt(this.options.assetBaseUrl);
  }

  private reportAssetSourceFallback(reason: AssetFetchFailureReason, detail: string): void {
    if (this.assetFallbackReported) return;
    this.assetFallbackReported = true;
    try {
      this.options.onAssetSourceFallback?.({ reason, detail });
    } catch {
      // 观察者异常不能影响初始化。
    }
  }

  private receive(session: Session, data: unknown): void {
    if (this.session !== session || this.disposed) return;
    const checked = validateWorkerMessage(data, this.trust);
    if (checked.ok === false) {
      this.failSession(session, failure(checked.code, checked.detail));
      return;
    }
    const message = checked.message;
    if (message.workerInstanceId !== session.id || message.generation !== session.generation) return;
    if (message.kind === "ready") {
      if (session.ready) return;
      if (!session.engine || !sameEngine(message.engine, session.engine)) {
        this.failSession(session, failure("engine-mismatch", "Worker ready engine differs from pinned engine"));
        return;
      }
      session.ready = true;
      // 成功初始化结束本回合：下一次（由轮换或后续请求触发的）初始化超时重新拥有
      // 一次自动重试预算，但单次队列失败仍最多换一个新会话。
      this.resetInitializationBudget();
      if (session.timer !== undefined) this.timers.clearTimeout(session.timer);
      session.timer = undefined;
      this.pump();
      return;
    }
    const job = this.active;
    if (message.kind === "error" && message.jobId === undefined) {
      this.failSession(session, failure(message.code, message.detail));
      return;
    }
    if (!job || message.jobId !== job.id) return;
    if (message.kind === "progress") return;
    if (message.kind === "error") {
      this.failSession(session, failure(message.code, message.detail));
      return;
    }
    if (message.outcome.type === "success" && message.outcome.artifact.format !== job.context.format) {
      this.failSession(session, failure("format-mismatch", "Worker returned unexpected artifact format"));
      return;
    }
    session.completed += 1;
    this.settle(job, job.cancelling ? cancelled("consumer", "worker-terminal") : message.outcome);
    this.pump();
  }

  private abortJob(job: PendingJob): void {
    if (job.settled || job.cancelling) return;
    if (this.active !== job) {
      const index = this.queue.indexOf(job);
      if (index < 0) return;
      this.queue.splice(index, 1);
      this.queuedBytes -= job.bytes;
      this.settle(job, cancelled("consumer", "queued-abort"));
      return;
    }
    const session = this.session;
    if (!session) return;
    job.cancelling = true;
    const deadlineMs = this.timers.now() + this.cancelGraceMs;
    if (!Number.isSafeInteger(deadlineMs) || deadlineMs <= 0) {
      this.failSession(session, cancelled("consumer", "invalid-cancel-clock"));
      return;
    }
    job.cancelTimer = this.timers.setTimeout(() => {
      this.failSession(session, cancelled("consumer", "cancel-grace-terminated"));
    }, this.cancelGraceMs);
    try {
      session.port.postMessage({
        protocolVersion: 1, kind: "cancel", workerInstanceId: session.id,
        generation: session.generation, jobId: job.id, deadlineMs,
      }, []);
    } catch {
      this.failSession(session, cancelled("consumer", "cancel-post-failed"));
    }
  }
}
