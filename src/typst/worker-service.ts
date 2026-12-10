import { TypstWorkerClient } from "./worker-client.ts";
import type { TypstWorkerClientOptions, WorkerPort, WorkerSessionEvent } from "./worker-client.ts";
import type { AssetFetchFailureReason, AssetSource } from "./asset-source.ts";
import { getRuntimeEngineIdentity, runtimePluginName, sha256Hex } from "./runtime-assets.ts";
import { protocolLimits, protocolVersion, validateMainMessage } from "./worker-protocol.ts";
import type {
  CompileContext, CompileOutcome as WorkerCompileOutcome, Diagnostic, EngineIdentity,
  TrustedValidationOptions, PngArtifact, RasterRequest, DocumentSvgArtifact,
} from "./worker-protocol.ts";
import type { CompileDiagnostic, CompileOutcome } from "../renderer/compile-outcome.ts";
import { createCompileContextKey, StringLruCache } from "../renderer/cache.ts";
import { validateDocumentDependencies, type DocumentDependencies } from "../features/typst-document/dependencies.ts";
import { readGeneratedNotePdf, type GeneratedNotePdfInput } from "../features/formula-export/note-pdf-source.ts";

/**
 * 主线程组合根与 Worker 之间的最小桥。
 *
 * 包装完整 Typst 源、映射协议终态并保存有限的成功编译产物。不合成模板、不碰 DOM，
 * 也不提供任何主线程 SDK 回退。缓存不替代接下来的 SVG 净化与宿主呈现。
 */

/** Worker 后端当前唯一接受的上下文版本（见 worker-runtime.ts）。 */
export const compileServiceTemplateVersion = "prepared-v1";

/** 宿主静态净化/后处理策略版本；后端只把它记进上下文身份。 */
export const compileServicePostProcessVersion = "svg-ink-v1-static-safe";

/** 模板里写死的字号（13pt）与呈现换算单位（1em = 11pt）。 */
export const compileServiceTextSize = 13;

/** SVG 输出按 1:1 呈现，缩放由宿主后处理负责。 */
export const compileServiceDisplayScale = 1;

const digestSchemaVersion = "typst-compile-service/v1";
const encoder = new TextEncoder();

export type TypstCompileRequest = {
  readonly source: string;
  readonly display: "block" | "inline";
  readonly baseline: boolean;
  /** Origin of the prepared source, for the host cache only; wire mode stays document. */
  readonly sourceKind?: "math" | "raw" | "document";
  /** E3-03：公式引用的资源（工作区相对路径），由调用方读好并给出摘要后带进来。 */
  readonly resources?: readonly {
    readonly path: string;
    readonly bytes: Uint8Array;
    readonly sha256: string;
    readonly role?: "source" | "asset" | "package" | "font";
  }[];
};

export type TypstCompileSuccess = {
  readonly kind: "success";
  readonly svg: string;
  readonly inlineBaselineEm: number | null;
  /** Validated Worker warnings and info, omitted when there are none. */
  readonly diagnostics?: readonly CompileDiagnostic[];
};

/** 在诊断面板呈现并标记 invalid 的结果：compile-error，或 Worker 报告的 missing-result。 */
export type TypstCompileFailure = {
  readonly kind: "compile-error";
  readonly outcome: CompileOutcome;
};

export type TypstCompileCancelled = { readonly kind: "cancelled" };
export type TypstPdfResult = TypstCompileFailure | TypstCompileCancelled | Readonly<{
  kind:'success';bytes:ArrayBuffer;diagnostics:readonly CompileDiagnostic[];
}>;
export type TypstPngResult = TypstCompileFailure | TypstCompileCancelled | Readonly<{
  kind:'success';page:PngArtifact;diagnostics:readonly CompileDiagnostic[];
}>;
export type TypstDocumentSvgResult=TypstCompileFailure|TypstCompileCancelled|Readonly<{
  kind:'success';vector:DocumentSvgArtifact;diagnostics:readonly CompileDiagnostic[];
}>;
export type TypstNotePdfCompileService = {
  compileNotePdf(input:GeneratedNotePdfInput, signal?:AbortSignal):Promise<TypstPdfResult>;
  dispose():void;
};
export type TypstDocumentCompileService = {
  compilePdf(source:string,signal?:AbortSignal,dependencies?:DocumentDependencies):Promise<TypstPdfResult>;
  compilePng(source:string,options:RasterRequest,signal?:AbortSignal,dependencies?:DocumentDependencies):Promise<TypstPngResult>;
  compileDocumentSvg(source:string,signal?:AbortSignal,dependencies?:DocumentDependencies):Promise<TypstDocumentSvgResult>;
  dispose():void;
};

export type TypstCompileResult =
  | TypstCompileSuccess
  | TypstCompileFailure
  | TypstCompileCancelled;

export type TypstCompileService = {
  compileSvg(
    request: TypstCompileRequest,
    signal?: AbortSignal,
  ): Promise<TypstCompileResult>;
  /**
   * 观察 worker 会话的 generation/restart。生产组合根据此只在不可恢复态重置调度
   * 代际；返回取消订阅函数，可重复调用。dispose 后再订阅只返回 no-op 取消函数。
   */
  subscribeSessionEvents(listener: (event: TypstCompileSessionEvent) => void): () => void;
  dispose(): void;
};

/** worker 会话事件（generation 单调递增；recoverable 区分正常重启与整体放弃）。 */
export type TypstCompileSessionEvent = WorkerSessionEvent;

/**
 * 调度器成功输出预算的测量契约。
 *
 * success 结果的 SVG 字符串在这里按 UTF-8 字节计量：worker-runtime.ts 已经用同一
 * UTF-8 长度（maxSvgOutputBytes，8 MiB）拒绝过大的 SVG，主线程调度器只是把同一口径
 * 显式带进 queue/backpressure 判定，不另造一套字节定义。
 *
 * compile-error 与 cancelled 不属于成功输出：诊断文本与取消信号从不呈现为 SVG，
 * 也不应挤占成功预算，因此计 0 字节。调用方仍按原有 diagnostic/cancelled 分支处理
 * 这两种结果，不会把它们当成功 SVG 提交。
 */
export function measureTypstCompileOutput(result: TypstCompileResult): number {
  if (typeof result !== "object" || result === null || result.kind !== "success") {
    return 0;
  }
  const svg = result.svg;
  return typeof svg === "string" ? encoder.encode(svg).byteLength : 0;
}

export type TypstCompileServiceClientOptions = Omit<
  TypstWorkerClientOptions,
  "workerFactory" | "assetBaseUrl" | "trustedOrigin" | "pluginName"
>;

export type TypstCompileServiceOptions = {
  /** 插件目录名，同时用于校验 assetBaseUrl 的部署前缀。 */
  readonly pluginName: string;
  /** 站点相对路径（`/plugins/<name>/`）或规范的绝对 http(s) URL。 */
  readonly assetBaseUrl: string;
  /** 站点相对 assetBaseUrl 的解析基准；缺省取 assetBaseUrl 的 origin。 */
  readonly trustedOrigin?: string;
  /** ADR-012：主线程取资产的来源；direct 默认，jsdelivr 失败自动回退 direct。 */
  readonly assetSource?: AssetSource;
  /** 首次回退时通知一次；不会改变 Worker 协议或 assetBaseUrl。 */
  readonly onAssetSourceFallback?: (info: {
    readonly reason: AssetFetchFailureReason;
    readonly detail: string;
  }) => void;
  /**
   * Worker 产物 URL。Worker URL 由 worker-url.ts 通过 Vite 的 `?worker&url`
   * 取得，Node 单测无法静态导入该模块，因此默认工厂的脚本地址由调用方注入。
   */
  readonly workerUrl?: string;
  /** 测试注入点；与 workerUrl 二选一。 */
  readonly workerFactory?: () => WorkerPort;
  /** E3-05：用户导入的字体（role 必须为 font，随初始化下发）。 */
  readonly extraFonts?: readonly import("./worker-protocol.ts").ResourceManifestEntry[];
  /** E3-04：预置的 Universe 包。 */
  readonly extraPackages?: NonNullable<import("./worker-protocol.ts").InitializeMessage["extraPackages"]>;
  /** 宿主静态后处理策略版本；缺省用 compileServicePostProcessVersion。 */
  readonly hostPostProcessVersion?: string;
  readonly clientOptions?: TypstCompileServiceClientOptions;
};

/** 带协议错误码的服务异常；宿主的 presentInfrastructureFailure 路径直接消费它。 */
export class TypstCompileServiceError extends Error {
  readonly code: string;

  constructor(code: string, detail: string) {
    super(detail);
    this.name = "TypstCompileServiceError";
    this.code = code;
  }
}

type ServiceDigests = {
  readonly preambleDigest: string;
  readonly presetDigest: string;
  readonly dependencyDigest: string;
  readonly fontDigest: string;
};

type WorkerSuccess = Extract<WorkerCompileOutcome, { readonly type: "success" }>;

function describeError(error: unknown): string {
  if (error instanceof Error) {
    const text = `${error.name}: ${error.message}`;
    return text.length > 480 ? text.slice(0, 480) : text;
  }
  return "unknown compile service failure";
}

function moduleWorkerFactory(workerUrl: string): () => WorkerPort {
  return () => {
    const worker = new Worker(workerUrl, { type: "module" });
    return {
      postMessage: (message, transfer) => worker.postMessage(message, transfer),
      addEventListener: (type, listener) => worker.addEventListener(type, listener),
      removeEventListener: (type, listener) => worker.removeEventListener(type, listener),
      terminate: () => worker.terminate(),
    };
  };
}

function resolveDeployment(
  assetBaseUrl: unknown,
  trustedOrigin: unknown,
): { assetBaseUrl: string; trustedOrigin: string } {
  if (typeof assetBaseUrl !== "string" || assetBaseUrl.length === 0) {
    throw new TypeError("assetBaseUrl must be a non-empty string");
  }
  let absolute: URL | null = null;
  try {
    absolute = new URL(assetBaseUrl);
  } catch {
    absolute = null;
  }
  let origin: string;
  if (typeof trustedOrigin === "string" && trustedOrigin.length > 0) {
    origin = trustedOrigin;
  } else if (absolute !== null) {
    origin = absolute.origin;
  } else {
    const scope = (globalThis as { location?: { origin?: unknown } }).location;
    if (typeof scope?.origin !== "string" || scope.origin.length === 0) {
      throw new TypeError("assetBaseUrl must be absolute or be paired with trustedOrigin");
    }
    origin = scope.origin;
  }
  let base: URL;
  if (absolute !== null) {
    base = absolute;
  } else {
    if (!assetBaseUrl.startsWith("/") || assetBaseUrl.startsWith("//")) {
      throw new TypeError("assetBaseUrl must be an absolute http(s) URL or a site-relative path");
    }
    base = new URL(assetBaseUrl, origin);
  }
  if (base.protocol !== "http:" && base.protocol !== "https:") {
    throw new TypeError("assetBaseUrl must use http or https");
  }
  if (!base.href.endsWith("/")) {
    throw new TypeError("assetBaseUrl must end with a slash");
  }
  return { assetBaseUrl: base.href, trustedOrigin: origin };
}

async function digestText(text: string): Promise<string> {
  const bytes = encoder.encode(text);
  const buffer = new ArrayBuffer(bytes.byteLength);
  new Uint8Array(buffer).set(bytes);
  return await sha256Hex(buffer);
}

/**
 * 协议要求四个稳定摘要，后端只用 fontDigest 做引擎一致性校验。这里不谎称摘要覆盖了
 * 源码（source 逐字节原值传输）：preamble 覆盖模板/宿主后处理身份，preset 覆盖呈现
 * 预设，dependency 覆盖锁定的 SDK 与资产清单。
 */
async function deriveDigests(
  engine: EngineIdentity,
  hostPostProcessVersion: string,
): Promise<ServiceDigests> {
  const [preambleDigest, presetDigest, dependencyDigest] = await Promise.all([
    digestText(JSON.stringify({
      schemaVersion: digestSchemaVersion,
      kind: "preamble",
      templateVersion: compileServiceTemplateVersion,
      hostPostProcessVersion,
      textSize: compileServiceTextSize,
      colorMode: "theme",
    })),
    digestText(JSON.stringify({
      schemaVersion: digestSchemaVersion,
      kind: "preset",
      displayScale: compileServiceDisplayScale,
      format: "svg",
      maxWidth: null,
    })),
    digestText(JSON.stringify({
      schemaVersion: digestSchemaVersion,
      kind: "dependencies",
      engine: {
        sdkVersion: engine.sdkVersion,
        compilerSha256: engine.compilerSha256,
        rendererSha256: engine.rendererSha256,
        fontDigest: engine.fontDigest,
        resourceLockDigest: engine.resourceLockDigest,
      },
    })),
  ]);
  return { preambleDigest, presetDigest, dependencyDigest, fontDigest: engine.fontDigest };
}

function isBoundedNoteAssets(dependencies:DocumentDependencies):boolean {
  if (dependencies.length > 64) return false;
  const paths = new Set<string>();
  let total = 0;
  for (const {path,bytes,role,sha256} of dependencies) {
    if (!/^pdf-assets\/a[1-9][0-9]{0,2}\.(?:svg|png|jpg)$/.test(path) || paths.has(path) ||
        role !== "asset" || !/^[a-f0-9]{64}$/.test(sha256) ||
        !(bytes instanceof Uint8Array) || !(bytes.buffer instanceof ArrayBuffer) ||
        bytes.byteLength === 0 || bytes.byteLength > 2*1024*1024) return false;
    paths.add(path);
    total += bytes.byteLength;
    if (total > 8*1024*1024) return false;
  }
  return true;
}

function snapshotResources(resources: TypstCompileRequest["resources"]) {
  const input = resources ?? [];
  if (!Array.isArray(input)) throw new TypeError("resources must be an array");
  let cacheable = resources !== null;
  // Do not let a caller's array species or map override own the resulting array.
  const entries = new Array<CompileContext["resources"][number]>(input.length);
  for (let index = 0; index < entries.length; index += 1) {
    if (!(index in input)) continue; // Leave holes for the protocol validator to reject.
    const { path, bytes, role, sha256 } = input[index];
    const buffer = bytes.buffer;
    const canOwnBytes = ArrayBuffer.isView(bytes) && bytes instanceof Uint8Array && buffer instanceof ArrayBuffer;
    const sizeBytes = bytes.byteLength;
    // Copy the exact view, not its backing allocation. Keep the old wire path for
    // other backing stores (e.g. SharedArrayBuffer is rejected by the protocol).
    const payloadBytes = canOwnBytes
      ? new Uint8Array(bytes).buffer
      : buffer.slice(bytes.byteOffset, bytes.byteOffset + sizeBytes) as ArrayBuffer;
    cacheable &&= canOwnBytes && sizeBytes === payloadBytes.byteLength && typeof path === "string" && role !== null;
    entries[index] = {
      // Worker mounts /project/-relative paths under the current job directory.
      virtualPath: `/project/${path.replace(/^\/+/, "")}`,
      role: role ?? "asset",
      sizeBytes,
      sha256,
      payload: { type: "bytes", bytes: payloadBytes },
    };
  }
  return { entries, cacheable };
}

function buildContext(
  request: Omit<TypstCompileRequest, "resources">,
  resources: CompileContext["resources"],
  digests: ServiceDigests,
  hostPostProcessVersion: string,
): CompileContext {
  return {
    source: request.source,
    inputs: {},
    mode: "document",
    display: request.display,
    format: "svg",
    templateVersion: compileServiceTemplateVersion,
    preambleDigest: digests.preambleDigest,
    presetDigest: digests.presetDigest,
    fontDigest: digests.fontDigest,
    dependencyDigest: digests.dependencyDigest,
    hostPostProcessVersion,
    textSize: compileServiceTextSize,
    displayScale: compileServiceDisplayScale,
    colorMode: "theme",
    baselinePolicy: request.baseline ? "inline-metadata" : "none",
    maxWidth: null,
    resources,
  };
}

function isValidArtifactContext(context: CompileContext, trust: TrustedValidationOptions): boolean {
  // Use the wire validator so duplicate paths, invalid roles and protocol bounds
  // cannot be hidden by a cache hit. Misses still go through normal client admission.
  return validateMainMessage({
    protocolVersion, kind: "compile", workerInstanceId: "validation", generation: 1,
    job: { jobId: 1, context },
  }, trust).ok;
}

async function verifyArtifactResources(
  resources: CompileContext["resources"],
  cancelled: () => boolean,
) {
  const manifest = [];
  for (const { virtualPath, role, sizeBytes, sha256, payload } of resources) {
    if (cancelled() || payload.type !== "bytes") return undefined;
    try {
      const verified = await sha256Hex(payload.bytes);
      if (verified !== sha256) return undefined;
      manifest.push({ virtualPath, role, sizeBytes, sha256: verified });
    } catch {
      // A digest is a cache prerequisite, not an additional Worker admission rule.
      return undefined;
    }
  }
  return manifest;
}

/** Worker 按 4096 UTF-8 字节截断诊断时追加的可见标记（worker-runtime.ts truncationMarker）。 */
const workerTruncationMarker = "[truncated]";

function toRenderDiagnostics(diagnostics: readonly Diagnostic[]): readonly CompileDiagnostic[] {
  return diagnostics.map((diagnostic) => ({
    severity: diagnostic.severity,
    message: diagnostic.message,
    // Worker 只传截断后的文本，原长度不可知：messageLength 是收到的长度，截断与否看标记。
    messageLength: diagnostic.message.length,
    messageTruncated: diagnostic.message.endsWith(workerTruncationMarker),
    package: diagnostic.package,
    path: diagnostic.path,
    range: diagnostic.range,
  }));
}

function freezeSuccessDiagnostics(result: TypstCompileSuccess): TypstCompileSuccess {
  const diagnostics = result.diagnostics;
  if (diagnostics === undefined) return result;
  // Diagnostic fields are scalars. JSON cache reads recreate every object, so
  // apply the same immutability to both freshly compiled and cached results.
  for (const diagnostic of diagnostics) Object.freeze(diagnostic);
  Object.freeze(diagnostics);
  return Object.freeze(result);
}

/**
 * 协议 compile-error 没有 result 字节，映射后也必须是 result:null；不从诊断编造产物。
 */
function toCompileErrorOutcome(diagnostics: readonly Diagnostic[]): CompileOutcome {
  const converted = toRenderDiagnostics(diagnostics);
  let errorCount = 0;
  let warningCount = 0;
  let infoCount = 0;
  for (const diagnostic of converted) {
    if (diagnostic.severity === "error") errorCount += 1;
    else if (diagnostic.severity === "warning") warningCount += 1;
    else infoCount += 1;
  }
  return {
    status: "compile-error",
    result: null,
    diagnostics: converted,
    diagnosticCount: converted.length,
    errorCount,
    warningCount,
    infoCount,
    reason: "compile-error",
    message: `compile failed with ${errorCount} error diagnostics`,
  };
}

/**
 * Worker 把"编译成功但没有可渲染结果"报成 infrastructure-error/missing-result。主线程时代
 * 它在诊断面板显示为 missing-result 并标记 invalid，而不是走基础设施失败与重试；这里映射回
 * 同一呈现。协议不携带此情形的诊断，因此 diagnostics 为空，result 仍为 null。
 */
function toMissingResultOutcome(detail: string): CompileOutcome {
  return {
    status: "missing-result",
    result: null,
    diagnostics: [],
    diagnosticCount: 0,
    errorCount: 0,
    warningCount: 0,
    infoCount: 0,
    reason: "missing-result",
    message: detail.length > 0 ? detail : "compiler returned no renderable result",
  };
}

/**
 * 首次初始化要拉取并校验 25 项锁内资产，共 56,668,895 字节（约 54MiB；其中 21.7MB 编译器
 * WASM、24.5MB Noto CJK）；
 * 远端反代链路曾记录首屏 70s 以上，client 默认的 30s 会让慢网络首次初始化必然失败。
 * 单任务超时不变（见 compileServiceJobTimeoutMs）。
 */
export const compileServiceInitializationTimeoutMs = 180_000;

/**
 * 单个活动编译任务的硬超时。与初始化超时、取消宽限期互相独立：
 * - 初始化 180s 覆盖慢网络首屏资产拉取；
 * - 任务 30s 是单次编译的 fail-fast 上界（超时后活动任务失败，不自动重排）；
 * - 取消宽限 10s 只约束 abort 后等待 worker 收尾的时间。
 * 组合根对可见请求的最多重排一次不由这个常量驱动，见 index.ts。
 */
export const compileServiceJobTimeoutMs = 30_000;

/**
 * 取消执行中任务后的宽限期。同步 WASM 编译无法被协作打断；client 默认 500ms 到期即硬杀
 * Worker，新会话要重新转移约 54MiB 锁内资产并重注册 WASM/字体，而 FIFO 单飞下后继任务还得
 * 等新会话初始化——比等当前编译跑完更慢。快速改写同一公式是常态，因此放宽到 10s：短编译跑完
 * 后结果被丢弃、热 Worker 保留；真正卡住的编译仍由本宽限期和单任务 30s 超时兜底终止。
 * 排队中的任务不受影响，abort 时立即出队。
 */
export const compileServiceCancelGraceMs = 10_000;

class WorkerCompileService implements TypstCompileService {
  private readonly client: TypstWorkerClient;
  private readonly configuredEngine: EngineIdentity | undefined;
  private readonly hostPostProcessVersion: string;
  private readonly artifactTrust: TrustedValidationOptions;
  private readonly artifactMaxResourceBytes: number;
  private readonly sessionListeners = new Set<(event: TypstCompileSessionEvent) => void>();
  // Separate from the index's presented SVG cache. Bounds cover both UTF-8 keys and results.
  private readonly artifacts = new StringLruCache({ maxEntries: 512, maxBytes: 8 * 1024 * 1024 });
  private artifactEpoch = 0;
  private digests: Promise<ServiceDigests> | null = null;
  private disposed = false;

  constructor(options: TypstCompileServiceOptions) {
    const deployment = resolveDeployment(options.assetBaseUrl, options.trustedOrigin);
    let workerFactory: () => WorkerPort;
    if (options.workerFactory !== undefined) {
      workerFactory = options.workerFactory;
    } else {
      const workerUrl = options.workerUrl;
      if (typeof workerUrl !== "string" || workerUrl.length === 0) {
        throw new TypeError("workerUrl is required when workerFactory is not provided");
      }
      workerFactory = moduleWorkerFactory(workerUrl);
    }
    this.client = new TypstWorkerClient({
      ...options.clientOptions,
      // E3-05：用户导入的字体必须能透传到初始化消息里。
      ...(options.extraFonts === undefined ? {} : { extraFonts: options.extraFonts }),
      ...(options.extraPackages === undefined ? {} : { extraPackages: options.extraPackages }),
      // 放在展开之后并用 ??：调用方显式传 undefined 时也落到服务默认值，而不是 client
      // 默认的 30s 初始化 / 30s 任务 / 500ms 取消宽限。三个超时在这里显式、互不相同。
      initializationTimeoutMs:
        options.clientOptions?.initializationTimeoutMs ?? compileServiceInitializationTimeoutMs,
      jobTimeoutMs: options.clientOptions?.jobTimeoutMs ?? compileServiceJobTimeoutMs,
      cancelGraceMs: options.clientOptions?.cancelGraceMs ?? compileServiceCancelGraceMs,
      workerFactory,
      assetBaseUrl: deployment.assetBaseUrl,
      trustedOrigin: deployment.trustedOrigin,
      pluginName: options.pluginName,
      ...(options.assetSource === undefined ? {} : { assetSource: options.assetSource }),
      ...(options.onAssetSourceFallback === undefined ? {} : { onAssetSourceFallback: options.onAssetSourceFallback }),
      onSessionEvent: (event) => this.emitSessionEvent(event),
    });
    this.configuredEngine = options.clientOptions?.engineIdentity;
    this.hostPostProcessVersion =
      options.hostPostProcessVersion ?? compileServicePostProcessVersion;
    this.artifactTrust = { ...deployment, trustedPluginName: options.pluginName ?? runtimePluginName };
    // A payload alone larger than the client's static queue byte budget can
    // never produce a reusable artifact. Let the client report the admission error.
    this.artifactMaxResourceBytes = options.clientOptions?.maxQueuedBytes ?? 16 * 1024 * 1024;
  }

  async compileSvg(
    request: TypstCompileRequest,
    signal?: AbortSignal,
  ): Promise<TypstCompileResult> {
    const cancelled = () => this.disposed || signal?.aborted === true;
    if (cancelled()) return { kind: "cancelled" };
    const { source, display, sourceKind = "document", baseline, resources } = request;
    // Own the payload and metadata before yielding to digest initialization or hashing.
    const snapshot = snapshotResources(resources);
    const digests = await this.loadDigests();
    if (cancelled()) return { kind: "cancelled" };
    const context = buildContext({ source, display, baseline }, snapshot.entries, digests, this.hostPostProcessVersion);
    let key: string | undefined;
    if (snapshot.cacheable && typeof baseline === "boolean" &&
        typeof source === "string" && source.length <= protocolLimits.maxSourceBytes &&
        (display === "inline" || display === "block") &&
        (sourceKind === "math" || sourceKind === "raw" || sourceKind === "document")) {
      const entries = context.resources;
      const manifest = entries.length === 0 ? []
        : entries.length <= protocolLimits.maxResources &&
            entries.reduce((total, entry) => total + entry.sizeBytes, 0) <= this.artifactMaxResourceBytes &&
            isValidArtifactContext(context, this.artifactTrust)
          ? await verifyArtifactResources(entries, cancelled)
          : undefined;
      if (cancelled()) return { kind: "cancelled" };
      if (manifest !== undefined) {
        const { maxWidth: compileMaxWidth, resources: _, ...keyContext } = context;
        try {
          key = `artifact/v1:${createCompileContextKey({
            ...keyContext, mode: sourceKind, wireMode: context.mode, compileMaxWidth, resources: manifest,
          })}`;
        } catch (error) {
          // Canonical key bounds are independent of valid Worker input bounds.
          if (!(error instanceof RangeError)) throw error;
        }
      }
    }
    const cached = key === undefined ? undefined : this.artifacts.get(key);
    if (cached !== undefined) return freezeSuccessDiagnostics(JSON.parse(cached) as TypstCompileSuccess);
    const artifactEpoch = this.artifactEpoch;
    const outcome = await this.client.execute(context, signal);
    if (cancelled() || outcome.type === "cancelled") {
      return { kind: "cancelled" };
    }
    if (outcome.type === "infrastructure-error") {
      if (outcome.code === "missing-result") {
        return { kind: "compile-error", outcome: toMissingResultOutcome(outcome.detail) };
      }
      throw new TypstCompileServiceError(outcome.code, outcome.detail);
    }
    if (outcome.type === "compile-error") {
      return { kind: "compile-error", outcome: toCompileErrorOutcome(outcome.diagnostics) };
    }
    const result = this.toSuccess(outcome, context.baselinePolicy === "inline-metadata");
    if (key !== undefined && artifactEpoch === this.artifactEpoch) {
      this.artifacts.set(key, JSON.stringify(result));
    }
    return result;
  }

  private async compileDocument(source:string,signal:AbortSignal|undefined,dependencies:DocumentDependencies,
      output:'document-svg'|'pdf'|RasterRequest, origin:'file'|'generated-note'='file'):Promise<WorkerSuccess|TypstCompileFailure|TypstCompileCancelled> {
    const cancelled=()=>this.disposed||signal?.aborted===true;
    if(cancelled())return {kind:'cancelled'};
    if (!(origin==='file' ? validateDocumentDependencies(dependencies) : isBoundedNoteAssets(dependencies))) {
      throw new TypstCompileServiceError('invalid-document-dependency','document dependency selection is invalid');
    }
    const snapshot=snapshotResources(dependencies);
    const verified=await verifyArtifactResources(snapshot.entries,cancelled);
    if(cancelled())return {kind:'cancelled'};
    if(!verified)throw new TypstCompileServiceError('document-dependency-mismatch','document dependency bytes do not match the selection');
    const digests=await this.loadDigests();
    if(cancelled())return {kind:'cancelled'};
    const dependencyDigest=await digestText(JSON.stringify(['typst-document-dependencies/v1',digests.dependencyDigest,verified]));
    if(cancelled())return {kind:'cancelled'};
    const context:CompileContext={...buildContext({source,display:'block',baseline:false},snapshot.entries,digests,this.hostPostProcessVersion),
      ...(typeof output==='string'?{format:output}:{format:'png' as const,raster:output}),colorMode:'original',dependencyDigest};
    const outcome=await this.client.execute(context,signal);
    if(cancelled()||outcome.type==='cancelled')return {kind:'cancelled'};
    if(outcome.type==='compile-error')return {kind:'compile-error',outcome:toCompileErrorOutcome(outcome.diagnostics)};
    if(outcome.type==='infrastructure-error')throw new TypstCompileServiceError(outcome.code,outcome.detail);
    return outcome;
  }

  async compilePdf(source:string,signal?:AbortSignal,dependencies:DocumentDependencies=[]):Promise<TypstPdfResult> {
    return this.pdfResult(await this.compileDocument(source,signal,dependencies,'pdf'));
  }

  async compileNotePdf(input:GeneratedNotePdfInput,signal?:AbortSignal):Promise<TypstPdfResult> {
    if (this.disposed || signal?.aborted) return {kind:'cancelled'};
    const generated = readGeneratedNotePdf(input);
    // The image exception belongs only to our internal layout source. An
    // ordinary file-picker request cannot enter it with arbitrary .typ or SVG.
    if (generated===null || encoder.encode(generated.source).byteLength > protocolLimits.maxSourceBytes) {
      throw new TypstCompileServiceError('invalid-document-dependency','note PDF source has no valid generated layout');
    }
    return this.pdfResult(await this.compileDocument(generated.source,signal,generated.resources,'pdf','generated-note'));
  }

  private pdfResult(outcome:WorkerSuccess|TypstCompileFailure|TypstCompileCancelled):TypstPdfResult {
    if('kind' in outcome)return outcome;
    const {artifact}=outcome;
    if(artifact.format!=='pdf'||artifact.bytes.byteLength<5||
        !new Uint8Array(artifact.bytes,0,5).every((byte,i)=>byte==='%PDF-'.charCodeAt(i))){
      throw new TypstCompileServiceError('unsupported-artifact','document compiler did not return a PDF');
    }
    return {kind:'success',bytes:artifact.bytes,diagnostics:toRenderDiagnostics(outcome.diagnostics)};
  }

  async compileDocumentSvg(source:string,signal?:AbortSignal,dependencies:DocumentDependencies=[]):Promise<TypstDocumentSvgResult> {
    const outcome=await this.compileDocument(source,signal,dependencies,'document-svg');
    if('kind' in outcome)return outcome;
    if(outcome.artifact.format!=='document-svg')throw new TypstCompileServiceError('unsupported-artifact','document SVG artifact is required');
    return {kind:'success',vector:outcome.artifact,diagnostics:toRenderDiagnostics(outcome.diagnostics)};
  }

  async compilePng(source:string,options:RasterRequest,signal?:AbortSignal,dependencies:DocumentDependencies=[]):Promise<TypstPngResult> {
    const raster={page:options.page,scale:options.scale};
    const outcome=await this.compileDocument(source,signal,dependencies,raster);
    if('kind' in outcome)return outcome;
    const {artifact}=outcome;
    if(artifact.format!=='png'||artifact.page!==raster.page||artifact.scale!==raster.scale)
      throw new TypstCompileServiceError('unsupported-artifact','document compiler did not return the requested page');
    return {kind:'success',page:artifact,diagnostics:toRenderDiagnostics(outcome.diagnostics)};
  }

  subscribeSessionEvents(listener: (event: TypstCompileSessionEvent) => void): () => void {
    if (typeof listener !== "function") {
      throw new TypeError("session event listener must be a function");
    }
    if (this.disposed) {
      return () => undefined;
    }
    this.sessionListeners.add(listener);
    return () => {
      this.sessionListeners.delete(listener);
    };
  }

  dispose(): void {
    if (this.disposed) {
      return;
    }
    this.disposed = true;
    this.artifacts.clear();
    this.client.dispose();
    this.sessionListeners.clear();
  }

  private emitSessionEvent(event: TypstCompileSessionEvent): void {
    if (event.type === "session-closed") {
      // Initializer inputs are re-read by the client on rotation. Do not carry a
      // product into another Worker session or admit a late result from a closed one.
      this.artifactEpoch += 1;
      this.artifacts.clear();
    }
    // 快照迭代：观察者在回调里取消订阅不能跳过其他监听者。
    for (const listener of [...this.sessionListeners]) {
      try {
        listener(event);
      } catch {
        // 观察者只读：组合根的 reset 失败不应冒泡进 worker 状态机。
      }
    }
  }

  private async loadDigests(): Promise<ServiceDigests> {
    if (this.digests === null) {
      const pending = this.computeDigests();
      this.digests = pending;
      pending.catch(() => {
        if (this.digests === pending) {
          this.digests = null;
        }
      });
    }
    return await this.digests;
  }

  private async computeDigests(): Promise<ServiceDigests> {
    let engine: EngineIdentity;
    try {
      engine = this.configuredEngine ?? (await getRuntimeEngineIdentity());
    } catch (error) {
      throw new TypstCompileServiceError("engine-identity-unavailable", describeError(error));
    }
    try {
      return await deriveDigests(engine, this.hostPostProcessVersion);
    } catch (error) {
      throw new TypstCompileServiceError("digest-unavailable", describeError(error));
    }
  }

  private toSuccess(outcome: WorkerSuccess, baseline: boolean): TypstCompileSuccess {
    const artifact = outcome.artifact;
    if (artifact.format !== "svg") {
      throw new TypstCompileServiceError(
        "unsupported-artifact",
        `compile service requires svg artifacts, received ${artifact.format}`,
      );
    }
    if (artifact.pages.length !== 1) {
      throw new TypstCompileServiceError(
        "unsupported-multipage",
        `compile service requires exactly one svg page, received ${artifact.pages.length}`,
      );
    }
    const page = artifact.pages[0];
    if (typeof page.svg !== "string" || page.svg.length === 0) {
      throw new TypstCompileServiceError("empty-svg", "compile service requires a non-empty svg page");
    }
    let inlineBaselineEm: number | null = null;
    if (baseline) {
      const measured = page.inlineBaselineEm;
      if (typeof measured !== "number" || !Number.isFinite(measured)) {
        throw new TypstCompileServiceError(
          "baseline-missing",
          "compile service requires inlineBaselineEm when inline baseline is requested",
        );
      }
      inlineBaselineEm = measured;
    }
    const result: TypstCompileSuccess = { kind: "success", svg: page.svg, inlineBaselineEm };
    // The client has already validated the wire diagnostics. Only warning/info
    // entries are appropriate on a successful artifact.
    if (outcome.diagnostics.length === 0) return result;
    const nonErrors = outcome.diagnostics.filter(({ severity }) => severity !== "error");
    if (nonErrors.length === 0) return result;
    return freezeSuccessDiagnostics({ ...result, diagnostics: toRenderDiagnostics(nonErrors) });
  }
}

export function createTypstCompileService(
  options: TypstCompileServiceOptions,
): TypstCompileService {
  return new WorkerCompileService(options);
}

/** A distinct lifecycle and VFS; do not inherit presets, imported fonts or packages from a notebook. */
export function createTypstDocumentCompileService(options:Omit<TypstCompileServiceOptions,'extraFonts'|'extraPackages'>):TypstDocumentCompileService {
  const service=new WorkerCompileService({...options,extraFonts:[],extraPackages:[]});
  return {compilePdf:(source,signal,dependencies)=>service.compilePdf(source,signal,dependencies),
    compilePng:(source,options,signal,dependencies)=>service.compilePng(source,options,signal,dependencies),
    compileDocumentSvg:(source,signal,dependencies)=>service.compileDocumentSvg(source,signal,dependencies),dispose:()=>service.dispose()};
}

/** Isolated generated PDF layout; typeset no paths or code supplied by the note itself. */
export function createTypstNotePdfCompileService(options:Omit<TypstCompileServiceOptions,'extraFonts'|'extraPackages'>):TypstNotePdfCompileService {
  const service = new WorkerCompileService({...options,extraFonts:[],extraPackages:[]});
  return {compileNotePdf:(input,signal)=>service.compileNotePdf(input,signal),dispose:()=>service.dispose()};
}
