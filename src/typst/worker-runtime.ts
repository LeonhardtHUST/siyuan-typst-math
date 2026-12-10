import type { TypstCompiler } from "@myriaddreamin/typst.ts/dist/esm/compiler.mjs";
import type { RenderSession, TypstRenderer } from "@myriaddreamin/typst.ts/dist/esm/renderer.mjs";
import { MemoryAccessModel, MemoryPackageRegistry } from "../features/packages/memory-vfs.ts";
import { workerMainSourceFilename } from "../features/resources/paths.ts";
import { classifyCompileOutcome, type CompileDiagnostic } from "../renderer/compile-outcome.ts";
import { parseInlineBaselineQuery } from "../renderer/render-requests.ts";
import {
  collectTransferables, protocolLimits, rasterLimits, validateMainMessage, validateWorkerMessage,
  type CancelledReason, type CancelMessage, type CompileContext, type CompileMessage,
  type CompileOutcome, type Diagnostic, type DisposeMessage, type EngineIdentity,
  type InitializeMessage, type ProgressMessage, type ProtocolBudgets, type ProtocolFailure,
  type Rect, type ResourceManifestEntry, type ResourceRole, type SvgPage, type Timings,
  type TrustedValidationOptions, type WorkerMessage,
} from "./worker-protocol.ts";
import {
  getRuntimeEngineIdentity, runtimeAssetVirtualPath, runtimeAssets, runtimePluginName,
  runtimePluginVersion, runtimeSdkVersion, sha256Hex, type RuntimeAsset,
} from "./runtime-assets.ts";
import {
  assetStorageEntryFor, decodeAssetTransport, fetchAssetStorage, resolveAssetStorageMode,
  type AssetFetcher, type AssetStorage, type AssetStorageMode,
} from "./asset-transport.ts";
import { TemporarySourceCleanupError, withTemporarySource } from "./temporary-source.ts";

export type WorkerPostMessage = (message: WorkerMessage, transfer?: ArrayBuffer[]) => void;

export type WorkerEngineRequest = {
  readonly identity: EngineIdentity; readonly sdkVersion: typeof runtimeSdkVersion;
  readonly assetBaseUrl: string; readonly budgets: ProtocolBudgets;
  readonly compilerWasm: ArrayBuffer | null; readonly rendererWasm: ArrayBuffer | null;
  readonly fonts: readonly Uint8Array[]; readonly totalAssetBytes: number;
  /** E3-04：预置的 Universe 包（已通过协议校验）。 */
  readonly packages?: readonly {
    readonly namespace: string; readonly name: string; readonly version: string;
    readonly files: readonly { readonly path: string; readonly bytes: ArrayBuffer }[];
  }[];
};
export type WorkerEngine = {
  readonly identity: EngineIdentity; readonly compiler: TypstCompiler;
  readonly renderer: TypstRenderer; readonly dispose?: () => void | Promise<void>;
};
export type WorkerEngineFactory = (request: WorkerEngineRequest) => Promise<WorkerEngine>;

export type VerifiedBootstrapAssets = { readonly compilerWasm: ArrayBuffer | null; readonly rendererWasm: ArrayBuffer | null; readonly fonts: readonly Uint8Array[]; readonly totalAssetBytes: number };
export type WorkerBootstrapVerifierInput = {
  readonly assets: readonly ResourceManifestEntry[] | undefined; readonly assetBaseUrl: string;
  readonly trustedOrigin: string; readonly pluginName: string; readonly budgets: ProtocolBudgets;
  readonly expectedAssets: readonly RuntimeAsset[]; readonly sha256: (bytes: ArrayBuffer) => Promise<string>;
  /** Packed layout applies only to the fallback asset fetch, never to transferred bytes. */
  readonly assetStorageMode: AssetStorageMode;
};
export type WorkerBootstrapVerifier = (input: WorkerBootstrapVerifierInput) => Promise<VerifiedBootstrapAssets>;

export type WorkerFatalTransport = { readonly code: string; readonly detail: string };
export type WorkerRuntimeOptions = {
  readonly postMessage: WorkerPostMessage; readonly trustedOrigin: string; readonly assetBaseUrl?: string;
  readonly pluginName?: string; readonly engineFactory?: WorkerEngineFactory;
  readonly assetsVerifier?: WorkerBootstrapVerifier; readonly expectedAssets?: readonly RuntimeAsset[];
  readonly onFatalTransportError?: (failure: WorkerFatalTransport) => void;
  /** Override for the compile-time packed/raw transport mode (tests). */
  readonly assetStorageMode?: AssetStorageMode;
};
export type WorkerRuntimeState = "new" | "initializing" | "ready" | "failed" | "disposed";

export type WorkerRuntimeCounts = { readonly receivedMessages: number; readonly completedJobs: number; readonly failedJobs: number; readonly cancelledJobs: number; readonly activeJobs: number };

export type TypstWorkerRuntime = {
  receive(input: unknown): Promise<void>; dispose(): void; readonly counts: WorkerRuntimeCounts;
  readonly state: WorkerRuntimeState; readonly fatal: WorkerFatalTransport | null;
};

type WorkerJob = { readonly jobId: number; readonly context: CompileContext; cancelled: boolean; cancelReason: CancelledReason | null; settled: boolean };
type RuntimeHeader = { readonly workerInstanceId: string; readonly generation: number };
type DeliveryStatus = "posted" | "fallback" | "fatal";
type ValidationStatus = "posted" | "invalid" | "threw";
type PreparedDiagnostics = { readonly diagnostics: readonly Diagnostic[] } | { readonly failure: CompileOutcome };
type MutableTimings = { compileMs: number; renderMs: number; queryMs: number };
type MutableCounts = { receivedMessages: number; completedJobs: number; failedJobs: number; cancelledJobs: number; activeJobs: number };
type FetchResponse = { readonly ok: boolean; readonly status: number; arrayBuffer(): Promise<ArrayBuffer> };
type FetchLike = (url: string, init: { readonly credentials: "same-origin"; readonly cache: "no-store"; readonly redirect: "error" }) => Promise<FetchResponse>;

const preparedTemplateVersion = "prepared-v1";
const projectVirtualPrefix = "/project/";
const jobDirectory = `${projectVirtualPrefix}.jobs`;
// The pump awaits execution and cleanup before starting the next job. A stable
// slot keeps both resource lookup and diagnostics independent of the job ID.
const mainFilePath = `${jobDirectory}/${workerMainSourceFilename}`;
const reservedSourcePathCode = "reserved-source-path";
const reservedSourcePathDetail = `resource path resolves to the reserved Worker source ${mainFilePath}`;
const baselineQuerySelector = "<label>";
const inlineBaselineEmDivisor = 11;
const errorDetailLimit = 480;
const fallbackHeader: RuntimeHeader = { workerInstanceId: "worker-not-initialized", generation: 1 };
const pluginNamePattern = /^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/;
const outboundValidationFailure = "outbound-validation-failed";
const postMessageFailure = "post-message-failed";
const diagnosticLocationFailure = "diagnostic-location-too-long";
const diagnosticBudgetFailure = "diagnostics-budget-exceeded";
const outputBudgetFailure = "output-budget-exceeded";
const truncationMarker = "[truncated]";
const utf8Encoder = new TextEncoder();
const outboundDetail = {
  validation: "worker outbound message failed protocol validation",
  transport: "worker postMessage failed while delivering an outbound message",
  fatal: "worker outbound transport failed permanently",
} as const;

class WorkerRuntimeError extends Error {
  readonly code: string;
  constructor(code: string, detail: string) {
    super(detail);
    this.name = "WorkerRuntimeError";
    this.code = code;
  }
}
function failure(code: string, detail: string): never {
  throw new WorkerRuntimeError(code, detail);
}
function describeError(error: unknown): string {
  const text = error instanceof Error ? error.message : "unknown failure";
  if (text.length <= errorDetailLimit) return text;
  // 不在代理对中间截断：若截断点前一位是高代理，则少取一位。
  const lead = text.charCodeAt(errorDetailLimit - 1);
  const end = lead >= 0xd800 && lead <= 0xdbff ? errorDetailLimit - 1 : errorDetailLimit;
  return text.slice(0, end);
}
function canonicalTrustedOrigin(value: unknown): string {
  if (typeof value !== "string" || value.length === 0) failure("invalid-options", "trustedOrigin must be a non-empty string");
  let parsed: URL;
  try {
    parsed = new URL(value);
  } catch {
    failure("invalid-options", "trustedOrigin must be an absolute origin");
  }
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") failure("invalid-options", "trustedOrigin must use http or https");
  if (parsed.username !== "" || parsed.password !== "" || parsed.search !== "" || parsed.hash !== "" || parsed.pathname !== "/") {
    failure("invalid-options", "trustedOrigin must be a bare origin");
  }
  return parsed.origin;
}
function canonicalPluginName(value: unknown): string {
  if (typeof value !== "string" || !pluginNamePattern.test(value)) failure("invalid-options", "pluginName must be a bounded plugin directory name");
  return value;
}
function canonicalAssetBaseUrl(value: unknown, trustedOrigin: string, pluginName: string): string {
  if (typeof value !== "string" || value.length === 0 || /[\s\\%\x00-\x1f\x7f?#]/.test(value)) failure("invalid-options", "assetBaseUrl must be canonical");
  let parsed: URL;
  try {
    parsed = new URL(value);
  } catch {
    failure("invalid-options", "assetBaseUrl must be absolute");
  }
  if (parsed.username !== "" || parsed.password !== "") failure("invalid-options", "assetBaseUrl must not contain credentials");
  if (parsed.origin !== trustedOrigin || parsed.href !== value || parsed.pathname.includes("//")) failure("invalid-options", "assetBaseUrl must stay on the trusted origin");
  if (!parsed.pathname.endsWith(`/plugins/${pluginName}/`)) failure("invalid-options", `assetBaseUrl must end with /plugins/${pluginName}/`);
  if (parsed.pathname.split("/").some((segment) => segment === "." || segment === ".." || segment.includes(":"))) failure("invalid-options", "assetBaseUrl must not contain dot segments");
  return value;
}
function equalEngineIdentity(left: EngineIdentity, right: EngineIdentity): boolean {
  return left.sdkVersion === right.sdkVersion && left.compilerSha256 === right.compilerSha256 &&
    left.rendererSha256 === right.rendererSha256 && left.fontDigest === right.fontDigest &&
    left.resourceLockDigest === right.resourceLockDigest;
}
function nowMilliseconds(): number {
  const clock = (globalThis as { performance?: { now?: () => number } }).performance;
  if (clock !== undefined && typeof clock.now === "function") {
    const value = clock.now();
    if (Number.isFinite(value)) return value;
  }
  return Date.now();
}
function elapsedMilliseconds(start: number): number {
  const value = nowMilliseconds() - start;
  return Number.isFinite(value) && value > 0 ? value : 0;
}
function readFallbackHeader(input: unknown): RuntimeHeader {
  if (input === null || typeof input !== "object" || Array.isArray(input)) return fallbackHeader;
  try {
    const candidate = input as { workerInstanceId?: unknown; generation?: unknown };
    if (typeof candidate.workerInstanceId === "string" && /^[\x21-\x7e]{1,128}$/.test(candidate.workerInstanceId) &&
      typeof candidate.generation === "number" && Number.isSafeInteger(candidate.generation) && candidate.generation > 0) {
      return { workerInstanceId: candidate.workerInstanceId, generation: candidate.generation };
    }
  } catch {
    return fallbackHeader;
  }
  return fallbackHeader;
}
function infrastructureOutcome(code: string, detail: string): CompileOutcome {
  return { type: "infrastructure-error", code, detail };
}
function resourceMountPath(virtualPath: string): string {
  // Manifest paths are canonical /project/-relative paths. Mount beside the
  // main file so ordinary Typst relative references retain their meaning.
  return `${jobDirectory}/${virtualPath.slice(projectVirtualPrefix.length)}`;
}
function cancelledOutcome(reason: CancelledReason, settledBy: string): CompileOutcome {
  return { type: "cancelled", reason, settledBy };
}
function utf8ByteLength(value: string): number {
  return utf8Encoder.encode(value).byteLength;
}
function truncateUtf8(value: string, maxBytes: number): string {
  if (maxBytes <= 0) return "";
  let low = 0;
  let high = value.length;
  while (low < high) {
    const middle = Math.ceil((low + high) / 2);
    if (utf8ByteLength(value.slice(0, middle)) <= maxBytes) low = middle;
    else high = middle - 1;
  }
  let end = low;
  const finalUnit = value.charCodeAt(end - 1);
  if (finalUnit >= 0xd800 && finalUnit <= 0xdbff) end -= 1;
  return value.slice(0, end);
}
function boundDiagnosticMessage(message: string, alreadyTruncated: boolean): string {
  const textLimit = protocolLimits.maxDiagnosticTextBytes;
  if (!alreadyTruncated && utf8ByteLength(message) <= textLimit) return message;
  return `${truncateUtf8(message, textLimit - utf8ByteLength(truncationMarker))}${truncationMarker}`;
}
function prepareOutboundDiagnostics(diagnostics: readonly CompileDiagnostic[]): PreparedDiagnostics {
  const countLimit = protocolLimits.maxDiagnostics;
  if (diagnostics.length > countLimit) {
    return { failure: infrastructureOutcome("diagnostics-overflow", `compile produced ${diagnostics.length} diagnostics, above the limit of ${countLimit}`) };
  }
  const textLimit = protocolLimits.maxDiagnosticTextBytes;
  const totalLimit = protocolLimits.maxDiagnosticTextTotalBytes;
  const prepared: Diagnostic[] = [];
  let total = 0;
  for (const diagnostic of diagnostics) {
    const packageName = diagnostic.package;
    const sourcePath = diagnostic.path;
    const range = diagnostic.range;
    const locationTooLong = (packageName !== null && utf8ByteLength(packageName) > textLimit)
      || (sourcePath !== null && utf8ByteLength(sourcePath) > textLimit)
      || (range !== null && utf8ByteLength(range) > textLimit);
    if (locationTooLong) {
      return { failure: infrastructureOutcome(diagnosticLocationFailure, `compile diagnostic package, path or range exceeds ${textLimit} UTF-8 bytes`) };
    }
    const message = boundDiagnosticMessage(diagnostic.message, diagnostic.messageTruncated);
    total += utf8ByteLength(message) + utf8ByteLength(packageName ?? "") + utf8ByteLength(sourcePath ?? "") + utf8ByteLength(range ?? "");
    if (total > totalLimit) {
      return { failure: infrastructureOutcome(diagnosticBudgetFailure, `compile diagnostic text exceeds ${totalLimit} UTF-8 bytes`) };
    }
    prepared.push({ severity: diagnostic.severity, message, package: packageName, path: sourcePath, range });
  }
  return { diagnostics: prepared };
}
function mergeTimings(timings: MutableTimings): Timings {
  return { compileMs: timings.compileMs, renderMs: timings.renderMs, queryMs: timings.queryMs };
}
const svgNumberText = "[+-]?(?:\\d+(?:\\.\\d*)?|\\.\\d+)(?:[eE][+-]?\\d+)?";
const svgNumberPattern = new RegExp(`^${svgNumberText}$`);
const svgTagPattern = /^<svg(?=[\s/>])/;
const svgAttributePattern = /([A-Za-z_][A-Za-z0-9_.:-]*)\s*=\s*(?:"([^"<]*)"|'([^'<]*)')/g;

function readSvgNumber(value: string | undefined, label: string): number {
  if (value === undefined || !svgNumberPattern.test(value.trim())) failure("invalid-svg-metadata", `svg root ${label} must be a finite decimal number`);
  const parsed = Number(value.trim());
  if (!Number.isFinite(parsed)) failure("invalid-svg-metadata", `svg root ${label} must be finite`);
  return parsed;
}
function parseSvgViewBox(value: string | undefined): Rect {
  if (value === undefined) failure("invalid-svg-metadata", "svg root viewBox is required");
  const parts = value.trim().split(/\s*,\s*|\s+/);
  if (parts.length !== 4 || parts.some((part) => !svgNumberPattern.test(part))) failure("invalid-svg-metadata", "svg root viewBox must contain four plain numbers");
  const numbers = parts.map(Number);
  if (!numbers.every(Number.isFinite)) failure("invalid-svg-metadata", "svg root viewBox must be finite");
  const [minimumX, minimumY, width, height] = numbers;
  if (width <= 0 || height <= 0) failure("invalid-svg-metadata", "svg root viewBox must have positive sizes");
  if (!Number.isFinite(minimumX + width) || !Number.isFinite(minimumY + height)) failure("invalid-svg-metadata", "svg root viewBox edges must be finite");
  return { x: minimumX, y: minimumY, width, height };
}
function readSvgRootMetadata(svg: unknown): { viewBox: Rect; dataWidth: number; dataHeight: number } {
  if (typeof svg !== "string" || svg.length === 0) failure("invalid-svg-metadata", "renderer svg output must be a non-empty string");
  const start = svg.search(/\S/);
  if (start < 0 || svgTagPattern.exec(svg.slice(start)) === null) failure("invalid-svg-metadata", "renderer svg output must start with an svg root element");
  let cursor = start + 4;
  let quote: string | null = null;
  for (; cursor < svg.length; cursor += 1) {
    if (quote !== null) {
      if (svg[cursor] === quote) quote = null;
      continue;
    }
    if (svg[cursor] === '"' || svg[cursor] === "'") quote = svg[cursor];
    else if (svg[cursor] === ">") break;
  }
  if (cursor >= svg.length) failure("invalid-svg-metadata", "svg root element is unterminated");
  const tagBody = svg.slice(start + 4, cursor);
  if (tagBody.includes("<")) failure("invalid-svg-metadata", "svg root attributes must not contain markup");
  const attributes = new Map<string, string>();
  svgAttributePattern.lastIndex = 0;
  let consumed = 0;
  for (let match = svgAttributePattern.exec(tagBody); match !== null; match = svgAttributePattern.exec(tagBody)) {
    const name = match[1];
    const gap = tagBody.slice(consumed, match.index);
    if (!/^[\s/]*$/.test(gap)) failure("invalid-svg-metadata", "svg root attributes must be well formed");
    if (attributes.has(name)) failure("invalid-svg-metadata", `svg root attribute ${name} is duplicated`);
    attributes.set(name, match[2] ?? match[3]);
    consumed = svgAttributePattern.lastIndex;
  }
  if (!/^[\s/]*$/.test(tagBody.slice(consumed))) failure("invalid-svg-metadata", "svg root attributes must be well formed");
  return {
    viewBox: parseSvgViewBox(attributes.get("viewBox")),
    dataWidth: readSvgNumber(attributes.get("data-width"), "data-width"),
    dataHeight: readSvgNumber(attributes.get("data-height"), "data-height"),
  };
}
function pinnedAssetRole(asset: RuntimeAsset): ResourceRole {
  return asset.path.startsWith("fonts/") ? "font" : "asset";
}
function resolveBootstrapAssetUrl(assetBaseUrl: string, trustedOrigin: string, assetPath: string): string {
  const base = new URL(assetBaseUrl);
  if (base.origin !== trustedOrigin || !base.pathname.endsWith("/")) failure("assets-load-failed", "assetBaseUrl must stay on the trusted origin");
  if (/[\\\x00-\x1f\x7f?#]/.test(assetPath) || assetPath.startsWith("/") || assetPath.split("/").some((segment) => segment === "" || segment === "." || segment === "..")) {
    failure("assets-load-failed", `asset path ${assetPath} must be canonical`);
  }
  const resolved = new URL(assetPath, base);
  if (resolved.origin !== trustedOrigin || resolved.href !== `${base.href}${assetPath}`) failure("assets-load-failed", "bootstrap asset URL escaped the plugin asset directory");
  return resolved.href;
}
async function verifyPinnedBootstrapAssets(input: WorkerBootstrapVerifierInput): Promise<VerifiedBootstrapAssets> {
  let total = 0;
  if (input.expectedAssets.length > input.budgets.maxResources) failure("assets-budget-exceeded", "bootstrap assets exceed maxResources");
  for (const expected of input.expectedAssets) {
    if (expected.size > input.budgets.maxResourceBytes) failure("assets-budget-exceeded", `bootstrap asset ${expected.path} exceeds maxResourceBytes`);
    total += expected.size;
    if (total > input.budgets.maxTotalResourceBytes) failure("assets-budget-exceeded", "bootstrap assets exceed maxTotalResourceBytes");
  }
  const expectedByVirtualPath = new Map(input.expectedAssets.map((asset) => [runtimeAssetVirtualPath(asset), asset]));
  const buffers = new Map<string, ArrayBuffer>();
  if (input.assets !== undefined) {
    if (input.assets.length !== input.expectedAssets.length) failure("assets-mismatch", "bootstrap assets must contain exactly the pinned asset set");
    for (const entry of input.assets) {
      const expected = expectedByVirtualPath.get(entry.virtualPath);
      if (expected === undefined) failure("assets-mismatch", `bootstrap asset ${entry.virtualPath} is not pinned`);
      if (buffers.has(expected.path)) failure("assets-mismatch", `bootstrap asset ${expected.path} is duplicated`);
      if (entry.role !== pinnedAssetRole(expected)) failure("assets-mismatch", `bootstrap asset ${expected.path} has an unexpected role`);
      if (entry.payload.type !== "bytes") failure("assets-mismatch", `bootstrap asset ${expected.path} must carry bytes`);
      if (entry.sizeBytes !== expected.size || entry.payload.bytes.byteLength !== expected.size) failure("assets-mismatch", `bootstrap asset ${expected.path} has an unexpected size`);
      if (entry.sha256 !== expected.sha256 || await input.sha256(entry.payload.bytes) !== expected.sha256) failure("assets-mismatch", `bootstrap asset ${expected.path} bytes do not match the pinned digest`);
      buffers.set(expected.path, entry.payload.bytes);
    }
  } else {
    const fetchCandidate = (globalThis as { fetch?: FetchLike }).fetch;
    if (typeof fetchCandidate !== "function") failure("assets-load-failed", "bootstrap assets require fetch when no assets are provided");
    const assetFetcher: AssetFetcher = (url) => fetchCandidate(url, { credentials: "same-origin", cache: "no-store", redirect: "error" });
    let storage: AssetStorage | null = null;
    if (input.assetStorageMode === "packed") {
      try {
        storage = await fetchAssetStorage({
          baseUrl: input.assetBaseUrl, version: runtimePluginVersion, lock: input.expectedAssets, fetcher: assetFetcher,
        });
      } catch (error) {
        failure("assets-load-failed", `bootstrap asset storage is unavailable: ${describeError(error)}`);
      }
    }
    for (const expected of input.expectedAssets) {
      const entry = storage === null ? undefined : assetStorageEntryFor(storage, expected);
      const target = entry === undefined ? expected.path : entry.transport.path;
      const response = await fetchCandidate(resolveBootstrapAssetUrl(input.assetBaseUrl, input.trustedOrigin, target), { credentials: "same-origin", cache: "no-store", redirect: "error" });
      if (response.ok !== true) failure("assets-load-failed", `bootstrap asset ${target} returned status ${response.status}`);
      const transport = await response.arrayBuffer();
      if (entry !== undefined) {
        try {
          buffers.set(expected.path, await decodeAssetTransport(transport, entry, input.sha256, {
            brotliWasm: async () => {
              const wasmUrl = resolveBootstrapAssetUrl(input.assetBaseUrl, input.trustedOrigin, "vendor/brotli-dec.wasm");
              const wasmResponse = await fetchCandidate(wasmUrl, { credentials: "same-origin", cache: "no-store", redirect: "error" });
              if (wasmResponse.ok !== true) failure("assets-load-failed", `Brotli decoder returned status ${wasmResponse.status}`);
              return wasmResponse.arrayBuffer();
            },
          }));
        } catch (error) {
          failure("assets-load-failed", `bootstrap asset ${expected.path} cannot be decoded: ${describeError(error)}`);
        }
        continue;
      }
      if (transport.byteLength !== expected.size || await input.sha256(transport) !== expected.sha256) failure("assets-load-failed", `bootstrap asset ${target} bytes do not match the pinned digest`);
      buffers.set(expected.path, transport);
    }
  }
  for (const expected of input.expectedAssets) {
    if (!buffers.has(expected.path)) failure("assets-mismatch", `bootstrap asset ${expected.path} is missing`);
  }
  return {
    compilerWasm: buffers.get("wasm/typst_ts_web_compiler_bg.wasm") ?? null,
    rendererWasm: buffers.get("wasm/typst_ts_renderer_bg.wasm") ?? null,
    fonts: input.expectedAssets.filter((asset) => pinnedAssetRole(asset) === "font").map((asset) => new Uint8Array(buffers.get(asset.path) as ArrayBuffer)),
    totalAssetBytes: total,
  };
}
async function createSdkEngine(request: WorkerEngineRequest): Promise<WorkerEngine> {
  const compilerWasm = request.compilerWasm;
  const rendererWasm = request.rendererWasm;
  if (compilerWasm === null || rendererWasm === null) failure("initialize-failed", "pinned compiler and renderer wasm buffers are required");
  const compilerModule = await import("@myriaddreamin/typst.ts/dist/esm/compiler.mjs");
  const rendererModule = await import("@myriaddreamin/typst.ts/dist/esm/renderer.mjs");
  const initOptions = await import("@myriaddreamin/typst.ts/dist/esm/options.init.mjs");
  // E3-04：有预置包时安装内存 access model + 包注册表，让 `#import "@preview/..."` 能解析；
  // 没有包时保持原来的"全拒绝"模型（行为与之前逐字节一致）。
  const hasPackages = (request.packages?.length ?? 0) > 0;
  const memoryModel = hasPackages ? new MemoryAccessModel() : null;
  const registry = memoryModel === null ? null : new MemoryPackageRegistry(memoryModel);
  for (const entry of request.packages ?? []) {
    registry?.register({
      spec: { namespace: entry.namespace, name: entry.name, version: entry.version },
      files: entry.files.map((file) => ({ path: file.path, bytes: new Uint8Array(file.bytes) })),
    });
  }
  const compiler = compilerModule.createTypstCompiler();
  await compiler.init({
    getModule: () => compilerWasm,
    beforeBuild: [
      initOptions.preloadRemoteFonts([...request.fonts], { assets: false }),
      initOptions.disableDefaultFontAssets(),
      memoryModel === null
        ? initOptions.withAccessModel({
          getMTime: () => undefined, isFile: () => false, getRealPath: () => undefined, readAll: () => undefined,
        })
        : initOptions.withAccessModel({
          getMTime: (path: string) => memoryModel.getMTime(path),
          isFile: (path: string) => memoryModel.isFile(path),
          getRealPath: (path: string) => memoryModel.getRealPath(path),
          readAll: (path: string) => memoryModel.readAll(path),
        }),
      registry === null
        ? initOptions.withPackageRegistry({ resolve: () => undefined })
        : initOptions.withPackageRegistry({ resolve: (spec: { namespace?: string; name?: string; version?: string }) => registry.resolve(spec) }),
    ],
  });
  const renderer = rendererModule.createTypstRenderer();
  await renderer.init({ getModule: () => rendererWasm });
  return { identity: request.identity, compiler, renderer };
}

class WorkerRuntime implements TypstWorkerRuntime {
  private readonly postMessageOption: WorkerPostMessage;
  private readonly trustedOrigin: string;
  private readonly pluginName: string;
  private readonly engineFactory: WorkerEngineFactory;
  private readonly assetsVerifier: WorkerBootstrapVerifier;
  private readonly expectedAssets: readonly RuntimeAsset[];
  private readonly assetStorageMode: AssetStorageMode;
  private readonly creationTrust: TrustedValidationOptions;
  private sessionTrust: TrustedValidationOptions | null = null;
  private header: RuntimeHeader | null = null;
  private engine: WorkerEngine | null = null;
  private runtimeState: WorkerRuntimeState = "new";
  private fatalTransport: WorkerFatalTransport | null = null;
  private readonly onFatalTransportError: ((failure: WorkerFatalTransport) => void) | undefined;
  private readonly queue: WorkerJob[] = [];
  private readonly seenJobs = new Set<number>();
  private activeJob: WorkerJob | null = null;
  private pumpPromise: Promise<void> | null = null;
  private releasingEngine = false;
  private disposeRequested = false;
  private readonly runtimeCounts: MutableCounts = { receivedMessages: 0, completedJobs: 0, failedJobs: 0, cancelledJobs: 0, activeJobs: 0 };
  constructor(options: WorkerRuntimeOptions) {
    if (options === null || typeof options !== "object") failure("invalid-options", "worker runtime options must be an object");
    if (typeof options.postMessage !== "function") failure("invalid-options", "postMessage must be a function");
    if (options.onFatalTransportError !== undefined && typeof options.onFatalTransportError !== "function") {
      failure("invalid-options", "onFatalTransportError must be a function when provided");
    }
    this.postMessageOption = options.postMessage;
    this.onFatalTransportError = options.onFatalTransportError;
    this.trustedOrigin = canonicalTrustedOrigin(options.trustedOrigin);
    this.pluginName = canonicalPluginName(options.pluginName ?? runtimePluginName);
    this.engineFactory = options.engineFactory ?? createSdkEngine;
    this.assetsVerifier = options.assetsVerifier ?? verifyPinnedBootstrapAssets;
    this.expectedAssets = options.expectedAssets ?? runtimeAssets;
    this.assetStorageMode = resolveAssetStorageMode(options.assetStorageMode);
    const assetBaseUrl = options.assetBaseUrl === undefined ? null : canonicalAssetBaseUrl(options.assetBaseUrl, this.trustedOrigin, this.pluginName);
    this.creationTrust = assetBaseUrl === null
      ? { trustedOrigin: this.trustedOrigin, trustedPluginName: this.pluginName }
      : { trustedOrigin: this.trustedOrigin, trustedPluginName: this.pluginName, assetBaseUrl };
  }
  get counts(): WorkerRuntimeCounts {
    return { ...this.runtimeCounts };
  }
  get state(): WorkerRuntimeState {
    return this.runtimeState;
  }
  get fatal(): WorkerFatalTransport | null {
    return this.fatalTransport === null ? null : { ...this.fatalTransport };
  }
  dispose(): void {
    this.beginDispose();
  }
  async receive(input: unknown): Promise<void> {
    try {
      this.runtimeCounts.receivedMessages += 1;
      const validation = validateMainMessage(input, this.sessionTrust ?? this.creationTrust);
      if (!validation.ok) {
        this.postError(this.header ?? readFallbackHeader(input), "protocol-invalid", (validation as ProtocolFailure).detail);
        return;
      }
      const message = validation.message;
      if (message.kind === "initialize") return await this.handleInitialize(message);
      if (message.kind === "compile") return this.handleCompile(message);
      if (message.kind === "cancel") return this.handleCancel(message);
      this.handleDispose(message);
    } catch (error) {
      this.postError(this.header ?? fallbackHeader, "internal-error", describeError(error));
    }
  }
  private async handleInitialize(message: InitializeMessage): Promise<void> {
    if (this.runtimeState !== "new") {
      const code = this.runtimeState === "failed" ? "runtime-failed" : this.runtimeState === "disposed" ? "disposed" : "already-initialized";
      this.postError(this.header ?? readFallbackHeader(message), code, "worker runtime cannot be re-initialized");
      return;
    }
    this.header = { workerInstanceId: message.workerInstanceId, generation: message.generation };
    this.runtimeState = "initializing";
    this.sessionTrust = {
      trustedOrigin: this.trustedOrigin, trustedPluginName: this.pluginName,
      assetBaseUrl: message.assetBaseUrl, budgets: message.budgets,
    };
    try {
      const anchoredIdentity = await getRuntimeEngineIdentity();
      if (!equalEngineIdentity(anchoredIdentity, message.engine)) failure("engine-mismatch", "initialize.engine does not match the compiled engine identity");
      const verified = await this.assetsVerifier({
        assets: message.assets, assetBaseUrl: message.assetBaseUrl, trustedOrigin: this.trustedOrigin,
        pluginName: this.pluginName, budgets: message.budgets, expectedAssets: this.expectedAssets, sha256: sha256Hex,
        assetStorageMode: this.assetStorageMode,
      });
      // E3-05：用户导入的字体。只校验自洽性（字节长度与摘要、体积预算），不要求属于 pinned 集合。
      const extraFontBytes: Uint8Array[] = [];
      let extraFontTotal = 0;
      for (const entry of message.extraFonts ?? []) {
        if (entry.payload.type !== "bytes") failure("assets-mismatch", `extra font ${entry.virtualPath} must carry bytes`);
        const bytes = entry.payload.bytes;
        if (bytes.byteLength !== entry.sizeBytes) failure("assets-mismatch", `extra font ${entry.virtualPath} has an unexpected size`);
        if (await sha256Hex(bytes) !== entry.sha256) failure("assets-mismatch", `extra font ${entry.virtualPath} bytes do not match the declared digest`);
        extraFontTotal += entry.sizeBytes;
        if (extraFontTotal > message.budgets.maxTotalResourceBytes) failure("assets-budget-exceeded", "extra fonts exceed maxTotalResourceBytes");
        extraFontBytes.push(new Uint8Array(bytes));
      }
      const engine = await this.engineFactory({
        identity: anchoredIdentity, sdkVersion: runtimeSdkVersion, assetBaseUrl: message.assetBaseUrl,
        budgets: message.budgets, compilerWasm: verified.compilerWasm, rendererWasm: verified.rendererWasm,
        fonts: [...verified.fonts, ...extraFontBytes], totalAssetBytes: verified.totalAssetBytes + extraFontTotal,
        ...(message.extraPackages === undefined ? {} : { packages: message.extraPackages }),
      });
      if (!equalEngineIdentity(engine.identity, anchoredIdentity)) failure("engine-mismatch", "engine factory identity does not match the compiled identity");
      if (typeof engine.compiler !== "object" || engine.compiler === null || typeof engine.renderer !== "object" || engine.renderer === null) {
        failure("initialize-failed", "engine factory must provide compiler and renderer");
      }
      this.engine = engine;
      if (this.disposeRequested) return this.finalizeDispose();
      this.runtimeState = "ready";
      this.deliver({ protocolVersion: 1, kind: "ready", workerInstanceId: message.workerInstanceId, generation: message.generation, engine: anchoredIdentity }, undefined);
    } catch (error) {
      this.runtimeState = "failed";
      this.postError(this.header ?? fallbackHeader, error instanceof WorkerRuntimeError ? error.code : "initialize-failed", describeError(error));
    }
  }
  private handleCompile(message: CompileMessage): void {
    const jobId = message.job.jobId;
    if (this.runtimeState === "disposed") return this.postError(this.header ?? readFallbackHeader(message), "disposed", "worker runtime is disposed", jobId);
    if (this.runtimeState !== "ready") {
      return this.postError(this.header ?? readFallbackHeader(message), this.runtimeState === "failed" ? "runtime-failed" : "not-initialized", "worker runtime is not ready", jobId);
    }
    if (!this.requireCurrentInstance(message.workerInstanceId, message.generation, jobId)) return;
    const currentHeader = this.header;
    if (currentHeader === null) return this.postError(readFallbackHeader(message), "not-initialized", "worker runtime is not initialized", jobId);
    if (this.seenJobs.has(jobId)) return this.postError(currentHeader, "duplicate-job", "jobId has already been used", jobId);
    this.seenJobs.add(jobId);
    const job: WorkerJob = { jobId, context: message.job.context, cancelled: false, cancelReason: null, settled: false };
    this.queue.push(job);
    this.postProgress(job, "queued");
    this.ensurePump();
  }
  private handleCancel(message: CancelMessage): void {
    if (this.runtimeState === "disposed") return;
    if (this.runtimeState !== "ready") return this.postError(this.header ?? readFallbackHeader(message), "not-initialized", "worker runtime is not ready", message.jobId);
    if (!this.requireCurrentInstance(message.workerInstanceId, message.generation, message.jobId)) return;
    const reason: CancelledReason = Date.now() >= message.deadlineMs ? "timeout" : "consumer";
    if (this.activeJob !== null && this.activeJob.jobId === message.jobId) {
      this.activeJob.cancelled = true;
      this.activeJob.cancelReason = this.activeJob.cancelReason ?? reason;
      return;
    }
    const queuedIndex = this.queue.findIndex((job) => job.jobId === message.jobId);
    if (queuedIndex < 0) return;
    this.postResult(this.queue.splice(queuedIndex, 1)[0], cancelledOutcome(reason, "queue"));
  }
  private handleDispose(message: DisposeMessage): void {
    if (this.runtimeState === "new") return this.beginDispose();
    if (this.runtimeState === "disposed") return;
    if (!this.requireCurrentInstance(message.workerInstanceId, message.generation, undefined)) return;
    this.beginDispose();
  }
  private requireCurrentInstance(workerInstanceId: string, generation: number, jobId: number | undefined): boolean {
    if (this.header === null) {
      this.postError(fallbackHeader, "not-initialized", "worker runtime is not initialized", jobId);
      return false;
    }
    if (workerInstanceId !== this.header.workerInstanceId) {
      this.postError(this.header, "invalid-instance", "worker instance id does not match", jobId);
      return false;
    }
    if (generation !== this.header.generation) {
      this.postError(this.header, "stale-generation", "worker generation is stale", jobId);
      return false;
    }
    return true;
  }
  private beginDispose(): void {
    if (this.runtimeState === "disposed") return;
    this.disposeRequested = true;
    if (this.runtimeState === "initializing") return;
    this.finalizeDispose();
  }
  private finalizeDispose(): void {
    this.runtimeState = "disposed";
    for (const job of this.queue.splice(0, this.queue.length)) this.postResult(job, cancelledOutcome("disposed", "dispose"));
    if (this.activeJob !== null) {
      this.activeJob.cancelled = true;
      this.activeJob.cancelReason = "disposed";
    }
    void this.releaseEngineWhenIdle();
  }
  private ensurePump(): void {
    if (this.pumpPromise !== null) return;
    this.pumpPromise = this.pump().finally(() => {
      this.pumpPromise = null;
    });
  }
  private async pump(): Promise<void> {
    while (this.queue.length > 0 && this.runtimeState !== "disposed" && this.runtimeState !== "failed") {
      const job = this.queue.shift();
      if (job === undefined || job.settled) continue;
      this.activeJob = job;
      this.runtimeCounts.activeJobs += 1;
      let outcome: CompileOutcome;
      try {
        outcome = await this.executeJob(job);
      } catch (error) {
        outcome = infrastructureOutcome("compile-failed", describeError(error));
      } finally {
        this.activeJob = null;
        this.runtimeCounts.activeJobs -= 1;
      }
      if (job.cancelled && outcome.type === "success") outcome = cancelledOutcome(job.cancelReason ?? "consumer", "worker");
      this.postResult(job, outcome);
    }
  }
  private async executeJob(job: WorkerJob): Promise<CompileOutcome> {
    const context = job.context;
    if (context.mode !== "document" || context.templateVersion !== preparedTemplateVersion) {
      return infrastructureOutcome("unsupported-context", "prepared worker bootstrap only compiles context.mode=document with templateVersion=prepared-v1");
    }
    // Reject a manifest alias before touching the VFS. Do not infer file
    // access from source text: comments and strings can look like calls.
    // A Typst self-read of the reserved slot sees only this request's prepared
    // source, not another job's data or a filename that depends on the job ID.
    if (context.resources.some((entry) => resourceMountPath(entry.virtualPath) === mainFilePath)) {
      return infrastructureOutcome(reservedSourcePathCode, reservedSourcePathDetail);
    }
    // Mount each job's VFS and always unmap at the end; later jobs may use the
    // same paths with different bytes (or with no resource at all).
    const mountedResources: string[] = [];
    const mountResources = (compiler: { mapShadow?: (path: string, content: Uint8Array | string) => void; unmapShadow?: (path: string) => void }): void => {
      if (typeof compiler.mapShadow !== "function") {
        throw new Error("compiler does not support resource VFS");
      }
      for (const entry of context.resources) {
        const mountPath = resourceMountPath(entry.virtualPath);
        if (entry.payload.type === "bytes") {
          compiler.mapShadow(mountPath, new Uint8Array(entry.payload.bytes));
        } else if (entry.payload.type === "text") {
          compiler.mapShadow(mountPath, entry.payload.text);
        } else {
          throw new Error(`resource payload type ${entry.payload.type} is not mountable in the worker`);
        }
        mountedResources.push(mountPath);
      }
    };
    const unmountResources = (compiler: { unmapShadow?: (path: string) => void }): void => {
      if (typeof compiler.unmapShadow !== "function") return;
      for (const virtualPath of mountedResources.splice(0)) {
        try {
          compiler.unmapShadow(virtualPath);
        } catch {
          // 卸载失败不应影响已完成的编译结果
        }
      }
    };
    const engine = this.engine;
    if (engine === null) return infrastructureOutcome("not-initialized", "worker engine is unavailable");
    if (context.fontDigest !== engine.identity.fontDigest) return infrastructureOutcome("font-digest-mismatch", "context.fontDigest does not match the initialized engine");
    const timings: MutableTimings = { compileMs: 0, renderMs: 0, queryMs: 0 };
    let operationCompleted = false;
    try {
      if (context.resources.length > 0) {
        mountResources(engine.compiler as unknown as { mapShadow?: (path: string, content: Uint8Array | string) => void });
      }
      return await withTemporarySource(engine.compiler, mainFilePath, context.source, async () => {
        const outcome = await this.runPreparedDocument(job, engine, timings);
        operationCompleted = true;
        return outcome;
      });
    } catch (error) {
      const cleanupFailure = operationCompleted || error instanceof TemporarySourceCleanupError;
      return infrastructureOutcome(cleanupFailure ? "temporary-source-cleanup" : "compile-failed", describeError(error));
    } finally {
      // 无论成功失败都卸载资源，避免虚拟路径跨 job 残留。
      unmountResources(engine.compiler as unknown as { unmapShadow?: (path: string) => void });
    }
  }
  private async runPreparedDocument(job: WorkerJob, engine: WorkerEngine, timings: MutableTimings): Promise<CompileOutcome> {
    const context = job.context;
    this.postProgress(job, "compiling");
    const compileStart = nowMilliseconds();
    const rawResult = await engine.compiler.compile({
      mainFilePath, inputs: context.inputs, format: context.format === "pdf" ? "pdf" : "vector", diagnostics: "full",
    });
    timings.compileMs = elapsedMilliseconds(compileStart);
    if (job.cancelled) return cancelledOutcome(job.cancelReason ?? "consumer", "worker");
    const maxOutputBytes = this.sessionTrust?.budgets?.maxOutputBytes ?? protocolLimits.maxPdfOutputBytes;
    const classified = classifyCompileOutcome(rawResult, { maxResultBytes: maxOutputBytes });
    if (classified.status === "compile-error") {
      const diagnostics = prepareOutboundDiagnostics(classified.diagnostics);
      if ("failure" in diagnostics) return diagnostics.failure;
      return { type: "compile-error", diagnostics: diagnostics.diagnostics };
    }
    if (classified.status !== "success" || classified.result === null) {
      return infrastructureOutcome(classified.reason ?? "missing-result", classified.message);
    }
    const diagnostics = prepareOutboundDiagnostics(classified.diagnostics);
    if ("failure" in diagnostics) return diagnostics.failure;
    if (context.format === "pdf") {
      const pdfBudget = Math.min(maxOutputBytes, protocolLimits.maxPdfOutputBytes);
      if (classified.result.byteLength > pdfBudget) {
        return infrastructureOutcome(outputBudgetFailure, `compiled pdf exceeds ${pdfBudget} bytes`);
      }
      const artifact: CompileOutcome = {
        type: "success",
        artifact: { format: "pdf", mediaType: "application/pdf", bytes: new Uint8Array(classified.result).buffer, pageCount: null },
        diagnostics: diagnostics.diagnostics, timings: mergeTimings(timings), cache: { hit: false },
      };
      return artifact;
    }
    this.postProgress(job, "rendering");
    const renderStart = nowMilliseconds();
    if(context.format==='png'){
      const options=context.raster;
      if(!options||typeof OffscreenCanvas!=='function')return infrastructureOutcome('raster-unavailable','document raster preview is unavailable');
      const artifact=await engine.renderer.runWithSession(async (session:RenderSession)=>{
        engine.renderer.manipulateData({renderSession:session,action:'reset',data:classified.result as Uint8Array});
        const pages=engine.renderer.retrievePagesInfoFromSession(session);
        if(pages.length>rasterLimits.pages)return 'raster-page-budget' as const;
        const info=pages[options.page-1];
        if(!info)return 'raster-page-range' as const;
        const width=Math.ceil(info.width*options.scale),height=Math.ceil(info.height*options.scale);
        if(!Number.isSafeInteger(width)||!Number.isSafeInteger(height)||width<1||height<1||width>rasterLimits.axis||height>rasterLimits.axis||width*height>rasterLimits.pixels)
          return 'raster-pixel-budget' as const;
        const canvas=new OffscreenCanvas(width,height);
        const ctx=canvas.getContext('2d');
        if(!ctx)return 'raster-unavailable' as const;
        await engine.renderer.renderCanvas({renderSession:session,pageOffset:options.page-1,pixelPerPt:options.scale,
          canvas:ctx as unknown as CanvasRenderingContext2D,dataSelection:{body:true},backgroundColor:'#ffffff'});
        const blob=await canvas.convertToBlob({type:'image/png'});
        if(blob.size>Math.min(maxOutputBytes,rasterLimits.bytes))return outputBudgetFailure;
        return {format:'png' as const,page:options.page,pageCount:pages.length,scale:options.scale,width,height,bytes:await blob.arrayBuffer()};
      });
      timings.renderMs=elapsedMilliseconds(renderStart);
      if(job.cancelled)return cancelledOutcome(job.cancelReason??'consumer','worker');
      if(typeof artifact==='string')return infrastructureOutcome(artifact,'document raster page is unavailable or exceeds the selected bounds');
      return {type:'success',artifact,diagnostics:diagnostics.diagnostics,timings:mergeTimings(timings),cache:{hit:false}};
    }
    const rendered = await engine.renderer.runWithSession(async (session: RenderSession) => {
      engine.renderer.manipulateData({ renderSession: session, action: "reset", data: classified.result as Uint8Array });
      const pages=engine.renderer.retrievePagesInfoFromSession(session);
      if(context.format==='document-svg'&&pages.length>protocolLimits.maxSvgPages)return 'svg-page-budget' as const;
      const svg = await engine.renderer.renderSvg({ renderSession: session, data_selection: { body: true, defs: true, css: false, js: false } });
      return { svg, pages };
    });
    timings.renderMs = elapsedMilliseconds(renderStart);
    if (job.cancelled) return cancelledOutcome(job.cancelReason ?? "consumer", "worker");
    if(typeof rendered==='string')return infrastructureOutcome(rendered,'document SVG exceeds the page budget');
    const svgBudget = Math.min(maxOutputBytes, protocolLimits.maxSvgOutputBytes);
    if (utf8ByteLength(rendered.svg) > svgBudget) return infrastructureOutcome(outputBudgetFailure, `rendered svg exceeds ${svgBudget} UTF-8 bytes`);
    if (rendered.pages.length === 0) return infrastructureOutcome("invalid-page-info", "renderer reported zero pages");
    for (const info of rendered.pages) {
      if (!Number.isFinite(info.width) || !Number.isFinite(info.height) || info.width <= 0 || info.height <= 0) {
        return infrastructureOutcome("invalid-page-info", "renderer page info must expose finite positive point sizes");
      }
    }
    const pageCount = rendered.pages.length;
    if(context.format==='document-svg'){
      // The pinned renderer emits a single stacked SVG. The UI verifies each direct page group
      // and its coordinates against these independent session sizes before allowing a download.
      return {type:'success',artifact:{format:'document-svg',svg:rendered.svg,
        pages:rendered.pages.map(({width,height})=>({width,height}))},diagnostics:diagnostics.diagnostics,
        timings:mergeTimings(timings),cache:{hit:false}};
    }
    // The existing formula / block artifact describes one page only; keep its fail-closed contract.
    if (pageCount !== 1) {
      return infrastructureOutcome(
        "unsupported-multipage",
        `document spans ${pageCount} pages; preview renders single page only (set a taller page height or split the block)`,
      );
    }
    const pageInfo = { width: rendered.pages[0].width, height: rendered.pages[0].height };
    let metadata: { readonly viewBox: Rect };
    try {
      metadata = readSvgRootMetadata(rendered.svg);
    } catch (error) {
      return infrastructureOutcome("invalid-svg-metadata", describeError(error));
    }
    let inlineBaselineEm: number | null = null;
    if (context.baselinePolicy === "inline-metadata" && pageCount === 1) {
      this.postProgress(job, "querying");
      const queryStart = nowMilliseconds();
      const query = await engine.compiler.query({ mainFilePath, inputs: context.inputs, selector: baselineQuerySelector });
      timings.queryMs = elapsedMilliseconds(queryStart);
      let baselinePt: number;
      try {
        baselinePt = parseInlineBaselineQuery(query);
      } catch (error) {
        return infrastructureOutcome("baseline-query-failed", describeError(error));
      }
      if (!Number.isFinite(baselinePt)) return infrastructureOutcome("baseline-query-failed", "inline baseline must be a finite pt value");
      inlineBaselineEm = baselinePt / inlineBaselineEmDivisor;
    }
    if (job.cancelled) return cancelledOutcome(job.cancelReason ?? "consumer", "worker");
    const page: SvgPage = {
      pageIndex: 0, svg: rendered.svg, viewBox: metadata.viewBox,
      naturalSizePt: { width: pageInfo.width, height: pageInfo.height }, inkBounds: null,
      ...(inlineBaselineEm === null ? {} : { inlineBaselineEm }),
    };
    return {
      type: "success",
      artifact: { format: "svg", pages: [page] },
      diagnostics: diagnostics.diagnostics,
      timings: mergeTimings(timings),
      cache: { hit: false },
    };
  }
  private postProgress(job: WorkerJob, phase: ProgressMessage["phase"]): void {
    const header = this.header;
    if (header === null) return;
    this.deliver({
      protocolVersion: 1, kind: "progress", workerInstanceId: header.workerInstanceId, generation: header.generation, jobId: job.jobId, phase,
    }, job.jobId);
  }
  private postResult(job: WorkerJob, outcome: CompileOutcome): void {
    if (job.settled) return;
    job.settled = true;
    const header = this.header;
    if (header === null) return;
    const status = this.deliver({
      protocolVersion: 1, kind: "result", workerInstanceId: header.workerInstanceId, generation: header.generation, jobId: job.jobId, outcome,
    }, undefined);
    if (status === "fatal") return;
    if (status === "fallback") {
      this.runtimeCounts.failedJobs += 1;
      return;
    }
    if (outcome.type === "success") this.runtimeCounts.completedJobs += 1;
    else if (outcome.type === "cancelled") this.runtimeCounts.cancelledJobs += 1;
    else this.runtimeCounts.failedJobs += 1;
  }
  private postError(header: RuntimeHeader, code: string, detail: string, jobId?: number): void {
    this.deliver({
      protocolVersion: 1, kind: "error", workerInstanceId: header.workerInstanceId, generation: header.generation,
      ...(jobId === undefined ? {} : { jobId }), code, detail,
    }, jobId);
  }
  private postValidated(message: WorkerMessage): ValidationStatus {
    try {
      const validated = validateWorkerMessage(message, this.sessionTrust ?? this.creationTrust);
      if (!validated.ok) return "invalid";
      try {
        const transfer = collectTransferables(validated.message);
        this.postMessageOption(validated.message, transfer.length === 0 ? undefined : transfer);
        return "posted";
      } catch {
        return "threw";
      }
    } catch {
      return "invalid";
    }
  }
  private buildFallback(message: WorkerMessage, failureCode: string): WorkerMessage {
    const detail = failureCode === outboundValidationFailure ? outboundDetail.validation : outboundDetail.transport;
    const jobId = message.kind === "ready" ? undefined : message.jobId;
    if (message.kind === "result" && jobId !== undefined) {
      return {
        protocolVersion: 1, kind: "result", workerInstanceId: message.workerInstanceId, generation: message.generation,
        jobId, outcome: infrastructureOutcome(failureCode, detail),
      };
    }
    return {
      protocolVersion: 1, kind: "error", workerInstanceId: message.workerInstanceId, generation: message.generation,
      ...(jobId === undefined ? {} : { jobId }), code: failureCode, detail,
    };
  }
  private deliver(message: WorkerMessage, jobId: number | undefined): DeliveryStatus {
    const primary = this.postValidated(message);
    if (primary === "posted") return "posted";
    const failureCode = primary === "invalid" ? outboundValidationFailure : postMessageFailure;
    if (this.postValidated(this.buildFallback(message, failureCode)) !== "posted") {
      this.handleFatalTransport(failureCode);
      return "fatal";
    }
    if (message.kind !== "result" && jobId !== undefined) this.settleJobAfterTransportFailure(jobId);
    return "fallback";
  }
  private settleJobAfterTransportFailure(jobId: number): void {
    const active = this.activeJob;
    if (active !== null && active.jobId === jobId) {
      if (active.settled) return;
      active.settled = true;
      this.runtimeCounts.failedJobs += 1;
      return;
    }
    const queuedIndex = this.queue.findIndex((job) => job.jobId === jobId);
    if (queuedIndex < 0) return;
    const [job] = this.queue.splice(queuedIndex, 1);
    if (job.settled) return;
    job.settled = true;
    this.runtimeCounts.failedJobs += 1;
  }
  private handleFatalTransport(failureCode: string): void {
    this.runtimeState = "failed";
    for (const job of this.queue.splice(0, this.queue.length)) job.settled = true;
    if (this.activeJob !== null) this.activeJob.settled = true;
    if (this.fatalTransport !== null) return;
    this.fatalTransport = {
      code: failureCode,
      detail: outboundDetail.fatal,
    };
    const notify = this.onFatalTransportError;
    if (notify !== undefined) {
      try {
        notify({ ...this.fatalTransport });
      } catch {}
    }
    void this.releaseEngineWhenIdle();
  }
  private async releaseEngineWhenIdle(): Promise<void> {
    if (this.releasingEngine) return;
    this.releasingEngine = true;
    try {
      if (this.pumpPromise !== null) await this.pumpPromise;
      const engine = this.engine;
      this.engine = null;
      if (engine !== null && typeof engine.dispose === "function") {
        try {
          await engine.dispose();
        } catch {
          return;
        }
      }
    } finally {
      this.releasingEngine = false;
    }
  }
}
export function createTypstWorkerRuntime(options: WorkerRuntimeOptions): TypstWorkerRuntime {
  return new WorkerRuntime(options);
}
