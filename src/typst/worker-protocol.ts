import {packageFileLimit,packageNameLimit,packageVersionLimit} from "../features/packages/limits.ts";

export const protocolVersion = 1;

export type ProtocolErrorCode = "protocol-mismatch" | "invalid-message" | "limit-exceeded";

export type ProtocolFailure = { readonly ok: false; readonly code: ProtocolErrorCode; readonly detail: string };

export type ProtocolSuccess<Message> = { readonly ok: true; readonly message: Message };

export type ValidationResult<Message> = ProtocolSuccess<Message> | ProtocolFailure;

export type ProtocolBudgets = {
  readonly maxSourceBytes: number; readonly maxOutputBytes: number; readonly maxResources: number;
  readonly maxResourceBytes: number; readonly maxTotalResourceBytes: number;
};

export type EngineIdentity = {
  readonly sdkVersion: "0.6.1-rc3"; readonly compilerSha256: string; readonly rendererSha256: string;
  readonly fontDigest: string; readonly resourceLockDigest: string;
};

export type ResourceRole = "source" | "asset" | "package" | "font";

export type ResourcePayload =
  | { readonly type: "text"; readonly text: string }
  | { readonly type: "bytes"; readonly bytes: ArrayBuffer }
  | { readonly type: "bundled-url"; readonly url: string };

export type ResourceManifestEntry = {
  readonly virtualPath: string; readonly role: ResourceRole; readonly sizeBytes: number;
  readonly sha256: string; readonly payload: ResourcePayload;
};

export type CompileContext = {
  readonly source: string; readonly inputs: Readonly<Record<string, string>>;
  readonly mode: "math" | "raw" | "document"; readonly display: "inline" | "block";
  readonly format: "svg" | "pdf" | "png" | "document-svg"; readonly templateVersion: string;
  readonly raster?: RasterRequest;
  readonly preambleDigest: string; readonly presetDigest: string; readonly fontDigest: string;
  readonly dependencyDigest: string; readonly hostPostProcessVersion: string;
  readonly textSize: number; readonly displayScale: number;
  readonly colorMode: "theme" | "original"; readonly baselinePolicy: "none" | "inline-metadata";
  readonly maxWidth: number | null; readonly resources: readonly ResourceManifestEntry[];
};

export type CompileJob = { readonly jobId: number; readonly context: CompileContext };

export type InitializeMessage = {
  readonly protocolVersion: 1; readonly kind: "initialize"; readonly workerInstanceId: string;
  readonly generation: number; readonly engine: EngineIdentity;
  readonly assetBaseUrl: string; readonly budgets: ProtocolBudgets;
  readonly assets?: readonly ResourceManifestEntry[];
  /**
   * E3-05：用户导入的字体。与 `assets`（必须与 pinned 集合完全一致）分开，
   * 只允许 role="font" 且带字节；数量与体积同样受 budgets 限制。
   */
  readonly extraFonts?: readonly ResourceManifestEntry[];
  /**
   * E3-04：预置的 Universe 包（`@preview/name:version`）。
   * 每项给出 spec 与包内文件；worker 会把它们装进内存 access model，
   * 让 Typst 的 `#import "@preview/..."` 能解析。只允许 `preview` 命名空间。
   */
  readonly extraPackages?: readonly {
    readonly namespace: string;
    readonly name: string;
    readonly version: string;
    readonly files: readonly { readonly path: string; readonly bytes: ArrayBuffer }[];
  }[];
};

export type CompileMessage = {
  readonly protocolVersion: 1; readonly kind: "compile"; readonly workerInstanceId: string;
  readonly generation: number; readonly job: CompileJob;
};

export type CancelMessage = {
  readonly protocolVersion: 1; readonly kind: "cancel"; readonly workerInstanceId: string;
  readonly generation: number; readonly jobId: number; readonly deadlineMs: number;
};

export type DisposeMessage = {
  readonly protocolVersion: 1; readonly kind: "dispose"; readonly workerInstanceId: string;
  readonly generation: number;
};

export type MainMessage = InitializeMessage | CompileMessage | CancelMessage | DisposeMessage;

export type Rect = {
  readonly x: number; readonly y: number; readonly width: number; readonly height: number;
};

export type SizePt = { readonly width: number; readonly height: number };

export type SvgPage = {
  readonly pageIndex: number; readonly svg: string; readonly viewBox: Rect;
  readonly naturalSizePt: SizePt; readonly inkBounds: Rect | null;
  readonly inlineBaselineEm?: number;
};

export type SvgArtifact = { readonly format: "svg"; readonly pages: readonly SvgPage[] };

export type PdfArtifact = {
  readonly format: "pdf"; readonly mediaType: "application/pdf";
  readonly bytes: ArrayBuffer; readonly pageCount: number | null;
};

export type RasterRequest = Readonly<{page:number;scale:1|2|3}>;
export type PngArtifact = Readonly<{
  format:'png';page:number;pageCount:number;scale:RasterRequest['scale'];
  width:number;height:number;bytes:ArrayBuffer;
}>;
export type DocumentSvgArtifact = Readonly<{format:'document-svg';svg:string;pages:readonly SizePt[]}>;
export type CompileArtifact = SvgArtifact | PdfArtifact | PngArtifact | DocumentSvgArtifact;

export type DiagnosticSeverity = "error" | "warning" | "info";

export type DiagnosticRange = string;

export type Diagnostic = {
  readonly severity: DiagnosticSeverity; readonly message: string;
  readonly package: string | null; readonly path: string | null;
  readonly range: DiagnosticRange | null;
};

export type Timings = { readonly compileMs: number; readonly renderMs: number; readonly queryMs: number };

export type CacheInfo = { readonly hit: boolean };

export type DependencyEntry = { readonly virtualPath: string; readonly sha256: string };

export type CancelledReason = "consumer" | "superseded" | "worker-restart" | "timeout" | "disposed";

export type CompileOutcome =
  | {
      readonly type: "success"; readonly artifact: CompileArtifact;
      readonly diagnostics: readonly Diagnostic[]; readonly timings: Timings;
      readonly cache: CacheInfo; readonly dependencies?: readonly DependencyEntry[];
    }
  | { readonly type: "compile-error"; readonly diagnostics: readonly Diagnostic[] }
  | { readonly type: "infrastructure-error"; readonly code: string; readonly detail: string }
  | { readonly type: "cancelled"; readonly reason: CancelledReason; readonly settledBy: string };

export type ReadyMessage = {
  readonly protocolVersion: 1; readonly kind: "ready"; readonly workerInstanceId: string;
  readonly generation: number; readonly engine: EngineIdentity;
};

export type ProgressMessage = {
  readonly protocolVersion: 1; readonly kind: "progress"; readonly workerInstanceId: string;
  readonly generation: number; readonly jobId: number;
  readonly phase: "queued" | "compiling" | "rendering" | "querying";
};

export type ResultMessage = {
  readonly protocolVersion: 1; readonly kind: "result"; readonly workerInstanceId: string;
  readonly generation: number; readonly jobId: number; readonly outcome: CompileOutcome;
};

export type WorkerErrorMessage = {
  readonly protocolVersion: 1; readonly kind: "error"; readonly workerInstanceId: string;
  readonly generation: number; readonly jobId?: number;
  readonly code: string; readonly detail: string;
};

export type WorkerMessage = ReadyMessage | ProgressMessage | ResultMessage | WorkerErrorMessage;

export type TrustedValidationOptions = {
  readonly trustedOrigin: string; readonly trustedPluginName?: string;
  readonly assetBaseUrl?: string; readonly budgets?: Partial<ProtocolBudgets>;
};

export const protocolLimits = Object.freeze({
  maxWorkerInstanceIdLength: 128, maxSourceBytes: 262144, maxSvgOutputBytes: 8388608,
  maxPdfOutputBytes: 33554432, maxSvgPages: 32, maxResources: 512, maxResourceBytes: 67108864,
  maxTotalResourceBytes: 134217728, maxDiagnostics: 1000, maxDiagnosticTextBytes: 4096,
  maxDiagnosticTextTotalBytes: 4194304, maxInputs: 128, maxInputKeyBytes: 256,
  maxInputValueBytes: 4096, maxInputTotalBytes: 262144, maxVirtualPathLength: 1024,
  maxUrlLength: 2048, maxTokenLength: 128,
});

export const rasterLimits = Object.freeze({pages:32,axis:4096,pixels:8_000_000,bytes:16*1024*1024});

const defaultPluginName = "siyuan-typst-math";

const hardBudgets: ProtocolBudgets = {
  maxSourceBytes: protocolLimits.maxSourceBytes, maxOutputBytes: protocolLimits.maxPdfOutputBytes,
  maxResources: protocolLimits.maxResources, maxResourceBytes: protocolLimits.maxResourceBytes,
  maxTotalResourceBytes: protocolLimits.maxTotalResourceBytes,
};

const budgetKeys = [
  "maxSourceBytes", "maxOutputBytes", "maxResources", "maxResourceBytes", "maxTotalResourceBytes",
] as const;

const engineKeys = ["sdkVersion", "compilerSha256", "rendererSha256", "fontDigest", "resourceLockDigest"] as const;

const contextKeys = [
  "source", "inputs", "mode", "display", "format", "templateVersion", "preambleDigest",
  "presetDigest", "fontDigest", "dependencyDigest", "hostPostProcessVersion", "textSize",
  "displayScale", "colorMode", "baselinePolicy", "maxWidth", "resources", "raster",
] as const;

const resourceKeys = ["virtualPath", "role", "sizeBytes", "sha256", "payload"] as const;

const diagnosticKeys = ["severity", "message", "package", "path", "range"] as const;

const resourceRoles = ["source", "asset", "package", "font"] as const;
const compileModes = ["math", "raw", "document"] as const;
const displayModes = ["inline", "block"] as const;
const outputFormats = ["svg", "pdf", "png", "document-svg"] as const;
const colorModes = ["theme", "original"] as const;
const baselinePolicies = ["none", "inline-metadata"] as const;
const diagnosticSeverities = ["error", "warning", "info"] as const;
const progressPhases = ["queued", "compiling", "rendering", "querying"] as const;
const cancelledReasons = ["consumer", "superseded", "worker-restart", "timeout", "disposed"] as const;

type BudgetDraft = { -readonly [Key in keyof ProtocolBudgets]: number };

type TrustedBase = {
  readonly origin: string; readonly pluginName: string;
  readonly baseUrl: string; readonly basePath: string; readonly limits: ProtocolBudgets;
};

type Fields = ReadonlyMap<string, unknown>;

type DescriptorMap = Record<PropertyKey, PropertyDescriptor>;

class Rejection extends Error {
  readonly code: ProtocolErrorCode;

  constructor(code: ProtocolErrorCode, detail: string) {
    super(detail);
    this.name = "ProtocolRejection";
    this.code = code;
  }
}

const utf8 = new TextEncoder();
const byteLengthGetter = Object.getOwnPropertyDescriptor(ArrayBuffer.prototype, "byteLength")?.get;
const digestPattern = /^[0-9a-f]{64}$/;
const tokenPattern = /^[\x21-\x7e]{1,128}$/;
const pluginNamePattern = /^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/;
const indexPattern = /^(0|[1-9][0-9]*)$/;

function reject(detail: string, code: ProtocolErrorCode = "invalid-message"): never {
  throw new Rejection(code, detail);
}

function rejectLimit(detail: string): never {
  reject(detail, "limit-exceeded");
}

function boundDetail(detail: string): string {
  return detail.length > 512 ? detail.slice(0, 512) : detail;
}

function utf8Length(value: string): number {
  return utf8.encode(value).byteLength;
}

function readPlainDataFields(value: unknown, path: string): Fields {
  if (value === null || typeof value !== "object" || Array.isArray(value)) {
    reject(`${path} must be a plain object`);
  }
  let prototype: unknown;
  try {
    prototype = Object.getPrototypeOf(value);
  } catch {
    reject(`${path} must expose plain data properties`);
  }
  if (prototype !== Object.prototype && prototype !== null) reject(`${path} must be a plain object`);
  let descriptors: DescriptorMap;
  try {
    descriptors = Object.getOwnPropertyDescriptors(value as object) as unknown as DescriptorMap;
  } catch {
    reject(`${path} must expose plain data properties`);
  }
  const fields = new Map<string, unknown>();
  for (const key of Reflect.ownKeys(descriptors)) {
    if (typeof key !== "string") reject(`${path} must not have symbol properties`);
    const holder = Object.getOwnPropertyDescriptor(descriptors, key);
    const descriptor = holder?.value as PropertyDescriptor | undefined;
    if (descriptor === undefined || !("value" in descriptor)) reject(`${path}.${key} must be a data property`);
    if (descriptor.enumerable !== true) reject(`${path}.${key} must be enumerable`);
    fields.set(key, descriptor.value);
  }
  return fields;
}

function optionFields(value: unknown, path: string): Fields {
  try {
    return readPlainDataFields(value, path);
  } catch {
    throw new TypeError(`${path} must be a plain object of enumerable data properties`);
  }
}

function expectKeys(fields: Fields, allowed: readonly string[], path: string): void {
  for (const key of fields.keys()) {
    if (!allowed.includes(key)) reject(`${path} has unexpected field ${key}`);
  }
}

function expectOptionKeys(fields: Fields, allowed: readonly string[], path: string): void {
  for (const key of fields.keys()) {
    if (!allowed.includes(key)) throw new TypeError(`${path} has unexpected field ${key}`);
  }
}

function take(fields: Fields, key: string, path: string): unknown {
  if (!fields.has(key)) reject(`${path}.${key} is required`);
  return fields.get(key);
}

function boundedString(value: unknown, path: string, maxBytes: number): string {
  if (typeof value !== "string") reject(`${path} must be a string`);
  if (utf8Length(value) > maxBytes) rejectLimit(`${path} exceeds ${maxBytes} UTF-8 bytes`);
  return value;
}

function finiteNumber(value: unknown, path: string): number {
  if (typeof value !== "number" || !Number.isFinite(value)) reject(`${path} must be a finite number`);
  return value;
}

function positiveNumber(value: unknown, path: string): number {
  const number = finiteNumber(value, path);
  if (number <= 0) reject(`${path} must be positive`);
  return number;
}

function nonNegativeNumber(value: unknown, path: string): number {
  const number = finiteNumber(value, path);
  if (number < 0) reject(`${path} must not be negative`);
  return number;
}

function positiveSafeInteger(value: unknown, path: string): number {
  if (typeof value !== "number" || !Number.isSafeInteger(value) || value <= 0) {
    reject(`${path} must be a positive safe integer`);
  }
  return value;
}

function nonNegativeSafeInteger(value: unknown, path: string): number {
  if (typeof value !== "number" || !Number.isSafeInteger(value) || value < 0) {
    reject(`${path} must be a non-negative safe integer`);
  }
  return value;
}

function choice<Value extends string>(value: unknown, path: string, options: readonly Value[]): Value {
  if (typeof value !== "string" || !options.includes(value as Value)) {
    reject(`${path} must be one of ${options.join("|")}`);
  }
  return value as Value;
}

function readDigest(value: unknown, path: string): string {
  if (typeof value !== "string" || !digestPattern.test(value)) reject(`${path} must be a lowercase sha256`);
  return value;
}

function readToken(value: unknown, path: string): string {
  if (typeof value !== "string" || !tokenPattern.test(value)) reject(`${path} must be 1..128 printable ASCII`);
  return value;
}

function readBoolean(value: unknown, path: string): boolean {
  if (typeof value !== "boolean") reject(`${path} must be a boolean`);
  return value;
}

function nullOrString(value: unknown, path: string, maxBytes: number): string | null {
  return value === null ? null : boundedString(value, path, maxBytes);
}

function fieldString(fields: Fields, key: string, path: string, maxBytes: number): string {
  return boundedString(take(fields, key, path), `${path}.${key}`, maxBytes);
}

function fieldDigest(fields: Fields, key: string, path: string): string {
  return readDigest(take(fields, key, path), `${path}.${key}`);
}

function fieldToken(fields: Fields, key: string, path: string): string {
  return readToken(take(fields, key, path), `${path}.${key}`);
}

function fieldEnum<Value extends string>(
  fields: Fields, key: string, path: string, options: readonly Value[],
): Value {
  return choice(take(fields, key, path), `${path}.${key}`, options);
}

function fieldPositiveInteger(fields: Fields, key: string, path: string): number {
  return positiveSafeInteger(take(fields, key, path), `${path}.${key}`);
}

function readArray(value: unknown, path: string, maxLength: number): unknown[] {
  if (!Array.isArray(value)) reject(`${path} must be an array`);
  let prototype: unknown;
  try {
    prototype = Object.getPrototypeOf(value);
  } catch {
    reject(`${path} must expose plain data properties`);
  }
  if (prototype !== Array.prototype) reject(`${path} must be a plain array`);
  let descriptors: DescriptorMap;
  try {
    descriptors = Object.getOwnPropertyDescriptors(value as object) as unknown as DescriptorMap;
  } catch {
    reject(`${path} must expose plain data properties`);
  }
  const lengthHolder = Object.getOwnPropertyDescriptor(descriptors, "length");
  const lengthDescriptor = lengthHolder?.value as PropertyDescriptor | undefined;
  if (lengthDescriptor === undefined || typeof lengthDescriptor.value !== "number") {
    reject(`${path} must have a readable length`);
  }
  const length = lengthDescriptor.value;
  if (!Number.isSafeInteger(length) || length < 0) reject(`${path} must have a valid length`);
  if (length > maxLength) rejectLimit(`${path} must not contain more than ${maxLength} entries`);
  const entries: unknown[] = [];
  let count = 0;
  for (const key of Reflect.ownKeys(descriptors)) {
    if (key === "length") continue;
    if (typeof key !== "string" || !indexPattern.test(key)) reject(`${path} must not have non-index properties`);
    const index = Number(key);
    if (index >= length) reject(`${path} must not have out-of-range indexes`);
    const holder = Object.getOwnPropertyDescriptor(descriptors, key);
    const descriptor = holder?.value as PropertyDescriptor | undefined;
    if (descriptor === undefined || !("value" in descriptor) || descriptor.enumerable !== true) {
      reject(`${path}[${index}] must be an enumerable data property`);
    }
    entries[index] = descriptor.value;
    count += 1;
  }
  if (count !== length) reject(`${path} must not have holes`);
  return entries;
}

function canonicalOrigin(value: unknown): string {
  if (typeof value !== "string" || value.length === 0 || value.length > protocolLimits.maxUrlLength) {
    throw new TypeError("trustedOrigin must be a bounded absolute URL");
  }
  let parsed: URL;
  try {
    parsed = new URL(value);
  } catch {
    throw new TypeError("trustedOrigin must be an absolute http(s) origin");
  }
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    throw new TypeError("trustedOrigin must use http or https");
  }
  if (parsed.username !== "" || parsed.password !== "" || parsed.search !== "" || parsed.hash !== "") {
    throw new TypeError("trustedOrigin must not contain credentials, query, or fragment");
  }
  if (parsed.pathname !== "/") throw new TypeError("trustedOrigin must not contain a path");
  return parsed.origin;
}

function canonicalPluginName(value: unknown): string {
  if (typeof value !== "string" || !pluginNamePattern.test(value)) {
    throw new TypeError("trustedPluginName must be a bounded plugin directory name");
  }
  return value;
}

function readOptionBudgets(value: unknown, base: ProtocolBudgets): ProtocolBudgets {
  if (value === undefined) return base;
  const fields = optionFields(value, "trustedOptions.budgets");
  expectOptionKeys(fields, budgetKeys, "trustedOptions.budgets");
  const result: BudgetDraft = { ...base };
  for (const key of budgetKeys) {
    if (!fields.has(key)) continue;
    const raw = fields.get(key);
    if (typeof raw !== "number" || !Number.isSafeInteger(raw) || raw <= 0) {
      throw new TypeError(`trustedOptions.budgets.${key} must be a positive safe integer`);
    }
    if (raw > base[key]) throw new TypeError(`trustedOptions.budgets.${key} must not exceed ${base[key]}`);
    result[key] = raw;
  }
  return result;
}

function readTrustedOptions(value: unknown): TrustedBase {
  const fields = optionFields(value, "trustedOptions");
  expectOptionKeys(fields, ["trustedOrigin", "trustedPluginName", "assetBaseUrl", "budgets"], "trustedOptions");
  const origin = canonicalOrigin(fields.get("trustedOrigin"));
  const pluginName = fields.has("trustedPluginName")
    ? canonicalPluginName(fields.get("trustedPluginName"))
    : defaultPluginName;
  let basePath = `/plugins/${pluginName}/`;
  let baseUrl = `${origin}${basePath}`;
  if (fields.has("assetBaseUrl")) {
    const supplied = fields.get("assetBaseUrl");
    if (typeof supplied !== "string" || supplied.length > protocolLimits.maxUrlLength
      || /[\s\\%\x00-\x1f\x7f?#]/.test(supplied)) {
      // 空 query/fragment 解析后 search/hash 为空串而 href 仍保留 "?"/"#"，必须按原文拒绝。
      throw new TypeError("trustedOptions.assetBaseUrl must be a canonical plugin deployment URL");
    }
    let parsed: URL;
    try { parsed = new URL(supplied); } catch {
      throw new TypeError("trustedOptions.assetBaseUrl must be absolute");
    }
    if (parsed.origin !== origin || parsed.href !== supplied || parsed.username || parsed.password
      || parsed.search || parsed.hash || parsed.pathname.includes("//")
      || !parsed.pathname.endsWith(`/plugins/${pluginName}/`)
      || parsed.pathname.split("/").some((segment) => segment === "." || segment === ".." || segment.includes(":"))) {
      throw new TypeError("trustedOptions.assetBaseUrl must be a canonical same-origin plugin deployment URL");
    }
    basePath = parsed.pathname;
    baseUrl = supplied;
  }
  return { origin, pluginName, baseUrl, basePath, limits: readOptionBudgets(fields.get("budgets"), hardBudgets) };
}

function readEngine(value: unknown, path: string): EngineIdentity {
  const fields = readPlainDataFields(value, path);
  expectKeys(fields, engineKeys, path);
  const sdkVersion = take(fields, "sdkVersion", path);
  if (sdkVersion !== "0.6.1-rc3") reject(`${path}.sdkVersion must be 0.6.1-rc3`);
  return {
    sdkVersion,
    compilerSha256: fieldDigest(fields, "compilerSha256", path),
    rendererSha256: fieldDigest(fields, "rendererSha256", path),
    fontDigest: fieldDigest(fields, "fontDigest", path),
    resourceLockDigest: fieldDigest(fields, "resourceLockDigest", path),
  };
}

function readBudgets(value: unknown, caps: ProtocolBudgets): ProtocolBudgets {
  const path = "initialize.budgets";
  const fields = readPlainDataFields(value, path);
  expectKeys(fields, budgetKeys, path);
  const budgets: BudgetDraft = { ...hardBudgets };
  for (const key of budgetKeys) {
    const raw = positiveSafeInteger(take(fields, key, path), `${path}.${key}`);
    if (raw > caps[key]) rejectLimit(`${path}.${key} must not exceed ${caps[key]}`);
    budgets[key] = raw;
  }
  return budgets;
}

function readCommon(fields: Fields, path: string): { workerInstanceId: string; generation: number } {
  return {
    workerInstanceId: fieldToken(fields, "workerInstanceId", path),
    generation: fieldPositiveInteger(fields, "generation", path),
  };
}

function readVirtualPath(value: unknown, path: string): string {
  if (typeof value !== "string") reject(`${path} must be a string`);
  if (value.length > protocolLimits.maxVirtualPathLength) {
    rejectLimit(`${path} exceeds ${protocolLimits.maxVirtualPathLength} characters`);
  }
  if (!value.startsWith("/project/")) reject(`${path} must start with /project/`);
  if (/[\\\x00-\x1f\x7f?#]/.test(value)) reject(`${path} must not contain separators, controls, query, or fragment`);
  const rest = value.slice("/project/".length);
  if (rest.length === 0 || rest.endsWith("/")) reject(`${path} must name a file below /project/`);
  for (const segment of rest.split("/")) {
    if (segment === "" || segment === "." || segment === "..") reject(`${path} must not contain empty or dot segments`);
    if (/[:%]/.test(segment)) reject(`${path} must not contain drive, stream, or encoded separators`);
  }
  return value;
}

function readBundledUrl(value: unknown, path: string, trust: TrustedBase): string {
  const text = boundedString(value, path, protocolLimits.maxUrlLength);
  if (/[\s\\\x00-\x1f\x7f]/.test(text)) reject(`${path} must not contain whitespace, separators, or controls`);
  // 空 query/fragment 解析后 search/hash 为空串而 href 仍保留 "?"/"#"，按原文拒绝。
  if (/[?#]/.test(text)) reject(`${path} must not contain credentials, query, or fragment`);
  if (/%2e|%2f|%5c|%25/i.test(text)) reject(`${path} must not contain encoded path traversal`);
  let parsed: URL;
  try {
    parsed = new URL(text);
  } catch {
    reject(`${path} must be an absolute URL`);
  }
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") reject(`${path} must use http or https`);
  if (parsed.origin !== trust.origin) reject(`${path} must stay on the trusted origin`);
  if (parsed.username !== "" || parsed.password !== "" || parsed.search !== "" || parsed.hash !== "") {
    reject(`${path} must not contain credentials, query, or fragment`);
  }
  if (parsed.href !== text) reject(`${path} must be a canonical URL`);
  if (!parsed.pathname.startsWith(trust.basePath) || parsed.pathname === trust.basePath) {
    reject(`${path} must point inside the trusted plugin asset directory`);
  }
  if (parsed.pathname.endsWith("/") || parsed.pathname.includes("//")) {
    reject(`${path} must name an asset file without empty segments`);
  }
  for (const segment of parsed.pathname.split("/")) {
    if (segment === "") continue;
    if (segment === "." || segment === ".." || /[:\\]/.test(segment)) {
      reject(`${path} must not contain dot or separator segments`);
    }
    let decoded: string;
    try {
      decoded = decodeURIComponent(segment);
    } catch {
      reject(`${path} must use valid percent encoding`);
    }
    if (decoded === "." || decoded === ".." || decoded.includes("/") || decoded.includes("\\")) {
      reject(`${path} must not contain encoded path separators`);
    }
    if (/[\x00-\x1f\x7f]/.test(decoded)) reject(`${path} must not contain encoded control characters`);
    if (encodeURIComponent(decoded) !== segment) reject(`${path} must use canonical percent encoding`);
  }
  return text;
}

function isArrayBufferObject(value: unknown): boolean {
  if (value === null || typeof value !== "object" || byteLengthGetter === undefined) return false;
  try {
    byteLengthGetter.call(value);
    return true;
  } catch {
    return false;
  }
}

function arrayBufferByteLength(value: unknown, path: string): number {
  if (!isArrayBufferObject(value)) reject(`${path} must be a real ArrayBuffer`);
  let length = -1;
  try {
    length = byteLengthGetter?.call(value as ArrayBuffer) ?? -1;
  } catch {
    reject(`${path} must be a real ArrayBuffer`);
  }
  if (length < 0) reject(`${path} must be a real ArrayBuffer`);
  try {
    new Uint8Array(value as ArrayBuffer);
  } catch {
    reject(`${path} must not be a detached ArrayBuffer`);
  }
  return length;
}

const ownedTransferBuffers = new WeakSet<ArrayBuffer>();

function copyArrayBuffer(value: unknown, path: string): ArrayBuffer {
  const length = arrayBufferByteLength(value, path);
  const copy = new ArrayBuffer(length);
  new Uint8Array(copy).set(new Uint8Array(value as ArrayBuffer));
  ownedTransferBuffers.add(copy);
  return copy;
}

export function copyForTransfer(buffer: ArrayBuffer): ArrayBuffer {
  try {
    return copyArrayBuffer(buffer, "buffer");
  } catch {
    throw new TypeError("copyForTransfer requires a non-detached ArrayBuffer");
  }
}

function collectBuffers(value: unknown, found: ArrayBuffer[], seen: Set<ArrayBuffer>, depth: number): void {
  if (depth > 12 || found.length >= 4096) return;
  if (isArrayBufferObject(value)) {
    const buffer = value as ArrayBuffer;
    if (ownedTransferBuffers.has(buffer) && !seen.has(buffer)) {
      seen.add(buffer);
      found.push(buffer);
    }
    return;
  }
  if (Array.isArray(value)) {
    for (const entry of value) collectBuffers(entry, found, seen, depth + 1);
    return;
  }
  if (value === null || typeof value !== "object") return;
  let descriptors: DescriptorMap;
  try {
    descriptors = Object.getOwnPropertyDescriptors(value as object) as unknown as DescriptorMap;
  } catch {
    return;
  }
  for (const key of Reflect.ownKeys(descriptors)) {
    if (typeof key !== "string") continue;
    const holder = Object.getOwnPropertyDescriptor(descriptors, key);
    const descriptor = holder?.value as PropertyDescriptor | undefined;
    if (descriptor === undefined || !("value" in descriptor) || descriptor.enumerable !== true) continue;
    collectBuffers(descriptor.value, found, seen, depth + 1);
  }
}

export function collectTransferables(message: unknown): ArrayBuffer[] {
  const found: ArrayBuffer[] = [];
  collectBuffers(message, found, new Set<ArrayBuffer>(), 0);
  return found;
}

function readInputs(value: unknown, path: string): Readonly<Record<string, string>> {
  const fields = readPlainDataFields(value, path);
  if (fields.size > protocolLimits.maxInputs) rejectLimit(`${path} must not contain more than ${protocolLimits.maxInputs} entries`);
  let total = 0;
  const inputs: Record<string, string> = {};
  for (const [key, entry] of fields) {
    const keyBytes = utf8Length(key);
    if (keyBytes === 0) reject(`${path} keys must not be empty`);
    if (keyBytes > protocolLimits.maxInputKeyBytes) rejectLimit(`${path} key exceeds ${protocolLimits.maxInputKeyBytes} UTF-8 bytes`);
    const text = boundedString(entry, `${path}.${key}`, protocolLimits.maxInputValueBytes);
    total += keyBytes + utf8Length(text);
    if (total > protocolLimits.maxInputTotalBytes) rejectLimit(`${path} exceeds ${protocolLimits.maxInputTotalBytes} total UTF-8 bytes`);
    Object.defineProperty(inputs, key, { value: text, enumerable: true, configurable: true, writable: true });
  }
  return inputs;
}

function readResource(value: unknown, path: string, trust: TrustedBase, limits: ProtocolBudgets): ResourceManifestEntry {
  const fields = readPlainDataFields(value, path);
  expectKeys(fields, resourceKeys, path);
  const virtualPath = readVirtualPath(take(fields, "virtualPath", path), `${path}.virtualPath`);
  const role = fieldEnum(fields, "role", path, resourceRoles);
  const sizeBytes = nonNegativeSafeInteger(take(fields, "sizeBytes", path), `${path}.sizeBytes`);
  if (sizeBytes > limits.maxResourceBytes) rejectLimit(`${path}.sizeBytes must not exceed ${limits.maxResourceBytes}`);
  const sha256 = fieldDigest(fields, "sha256", path);
  const payloadFields = readPlainDataFields(take(fields, "payload", path), `${path}.payload`);
  const payloadType = take(payloadFields, "type", `${path}.payload`);
  let payload: ResourcePayload;
  let actualBytes: number;
  if (payloadType === "text") {
    expectKeys(payloadFields, ["type", "text"], `${path}.payload`);
    const text = fieldString(payloadFields, "text", `${path}.payload`, limits.maxResourceBytes);
    actualBytes = utf8Length(text);
    payload = { type: "text", text };
  } else if (payloadType === "bytes") {
    expectKeys(payloadFields, ["type", "bytes"], `${path}.payload`);
    const raw = take(payloadFields, "bytes", `${path}.payload`);
    actualBytes = arrayBufferByteLength(raw, `${path}.payload.bytes`);
    if (actualBytes > limits.maxResourceBytes) rejectLimit(`${path}.payload.bytes must not exceed ${limits.maxResourceBytes}`);
    payload = { type: "bytes", bytes: copyArrayBuffer(raw, `${path}.payload.bytes`) };
  } else if (payloadType === "bundled-url") {
    expectKeys(payloadFields, ["type", "url"], `${path}.payload`);
    payload = { type: "bundled-url", url: readBundledUrl(take(payloadFields, "url", `${path}.payload`), `${path}.payload.url`, trust) };
    actualBytes = sizeBytes;
  } else {
    reject(`${path}.payload.type must be text, bytes, or bundled-url`);
  }
  if (actualBytes !== sizeBytes) reject(`${path}.sizeBytes must match the payload byte length`);
  return { virtualPath, role, sizeBytes, sha256, payload };
}

function readResources(value: unknown, path: string, trust: TrustedBase, limits: ProtocolBudgets): readonly ResourceManifestEntry[] {
  const entries = readArray(value, path, limits.maxResources);
  const resources: ResourceManifestEntry[] = [];
  const paths = new Set<string>();
  let total = 0;
  entries.forEach((entry, index) => {
    const resource = readResource(entry, `${path}[${index}]`, trust, limits);
    if (paths.has(resource.virtualPath)) reject(`${path}[${index}].virtualPath must be unique`);
    paths.add(resource.virtualPath);
    total += resource.sizeBytes;
    if (total > limits.maxTotalResourceBytes) rejectLimit(`${path} exceeds ${limits.maxTotalResourceBytes} total declared bytes`);
    resources.push(resource);
  });
  return resources;
}

function readCompileContext(value: unknown, trust: TrustedBase, limits: ProtocolBudgets): CompileContext {
  const path = "compile.job.context";
  const fields = readPlainDataFields(value, path);
  expectKeys(fields, contextKeys, path);
  const maxWidthRaw = take(fields, "maxWidth", path);
  const format=fieldEnum(fields,"format",path,outputFormats);
  const mode=fieldEnum(fields,"mode",path,compileModes);
  const display=fieldEnum(fields,"display",path,displayModes);
  const baselinePolicy=fieldEnum(fields,"baselinePolicy",path,baselinePolicies);
  let raster:RasterRequest|undefined;
  if((format==='png'||format==='document-svg')&&(mode!=='document'||display!=='block'||baselinePolicy!=='none'))
    reject(`${path} format is only for standalone documents`);
  if(format==='png'){
    const at=`${path}.raster`,data=readPlainDataFields(take(fields,'raster',path),at);
    expectKeys(data,['page','scale'],at);
    const page=fieldPositiveInteger(data,'page',at),scale=take(data,'scale',at);
    if(page>rasterLimits.pages)rejectLimit(`${at}.page exceeds preview limit`);
    if(scale!==1&&scale!==2&&scale!==3)reject(`${at}.scale is unsupported`);
    raster={page,scale};
  } else if(fields.has('raster')) reject(`${path}.raster only applies to PNG`);
  return {
    source: fieldString(fields, "source", path, limits.maxSourceBytes),
    inputs: readInputs(take(fields, "inputs", path), `${path}.inputs`),
    mode,display,format,...(raster===undefined?{}:{raster}),
    templateVersion: fieldToken(fields, "templateVersion", path),
    preambleDigest: fieldDigest(fields, "preambleDigest", path),
    presetDigest: fieldDigest(fields, "presetDigest", path),
    fontDigest: fieldDigest(fields, "fontDigest", path),
    dependencyDigest: fieldDigest(fields, "dependencyDigest", path),
    hostPostProcessVersion: fieldToken(fields, "hostPostProcessVersion", path),
    textSize: positiveNumber(take(fields, "textSize", path), `${path}.textSize`),
    displayScale: positiveNumber(take(fields, "displayScale", path), `${path}.displayScale`),
    colorMode: fieldEnum(fields, "colorMode", path, colorModes),
    baselinePolicy,
    maxWidth: maxWidthRaw === null ? null : positiveNumber(maxWidthRaw, `${path}.maxWidth`),
    resources: readResources(take(fields, "resources", path), `${path}.resources`, trust, limits),
  };
}

function readProtocolKind(fields: Fields, path: string): string {
  if (take(fields, "protocolVersion", path) !== protocolVersion) reject(`${path}.protocolVersion is not supported`, "protocol-mismatch");
  const kind = take(fields, "kind", path);
  if (typeof kind !== "string") reject(`${path}.kind must be a string`);
  return kind;
}

function readInitialize(fields: Fields, trust: TrustedBase): InitializeMessage {
  const path = "initialize";
  expectKeys(fields, ["protocolVersion", "kind", "workerInstanceId", "generation", "engine", "assetBaseUrl", "budgets", "assets", "extraFonts", "extraPackages"], path);
  const assetBaseUrl = take(fields, "assetBaseUrl", path);
  if (assetBaseUrl !== trust.baseUrl) reject(`${path}.assetBaseUrl must equal ${trust.baseUrl}`);
  const budgets = readBudgets(take(fields, "budgets", path), trust.limits);
  const assets = fields.has("assets")
    ? readResources(fields.get("assets"), `${path}.assets`, trust, budgets) : undefined;
  const extraFonts = fields.has("extraFonts")
    ? readResources(fields.get("extraFonts"), `${path}.extraFonts`, trust, budgets) : undefined;
  const extraPackages = fields.has("extraPackages")
    ? readExtraPackages(fields.get("extraPackages"), `${path}.extraPackages`, budgets) : undefined;
  if (extraFonts !== undefined) {
    for (const [index, entry] of extraFonts.entries()) {
      if (entry.role !== "font") reject(`${path}.extraFonts[${index}].role must be "font"`);
      if (entry.payload.type !== "bytes") reject(`${path}.extraFonts[${index}].payload must carry bytes`);
    }
  }
  return {
    protocolVersion,
    kind: "initialize",
    ...readCommon(fields, path),
    engine: readEngine(take(fields, "engine", path), `${path}.engine`),
    assetBaseUrl,
    budgets,
    ...(assets === undefined ? {} : { assets }),
    ...(extraFonts === undefined ? {} : { extraFonts }),
    ...(extraPackages === undefined ? {} : { extraPackages }),
  };
}

function readExtraPackages(value: unknown, path: string, budgets: ProtocolBudgets): InitializeMessage["extraPackages"] {
  const entries = readArray(value, path, budgets.maxResources);
  const packages: NonNullable<InitializeMessage["extraPackages"]>[number][] = [];
  const seen = new Set<string>();
  const safePath = (filePath: unknown, at: string): string => {
    if (typeof filePath !== "string" || filePath.length === 0) reject(`${at}.path must be a non-empty string`);
    const raw = filePath.trim();
    if (raw.startsWith("/") || /^[a-zA-Z]:[\\/]/.test(raw)) reject(`${at}.path must be relative`);
    const parts: string[] = [];
    for (const part of raw.replace(/\\/g, "/").split("/")) {
      if (part === "" || part === ".") continue;
      if (part === "..") { if (parts.length === 0) reject(`${at}.path escapes the package root`); parts.pop(); continue; }
      parts.push(part);
    }
    if (parts.length === 0) reject(`${at}.path must not be empty after normalization`);
    return parts.join("/");
  };
  entries.forEach((entry, index) => {
    const at = `${path}[${index}]`;
    if (typeof entry !== "object" || entry === null) reject(`${at} must be an object`);
    const fields = readPlainDataFields(entry, at);
    expectKeys(fields, ["namespace", "name", "version", "files"], at);
    const namespace = take(fields, "namespace", at);
    if (namespace !== "preview") reject(`${at}.namespace must be "preview"`);
    const name = boundedString(take(fields, "name", at), `${at}.name`, packageNameLimit);
    const version = boundedString(take(fields, "version", at), `${at}.version`, packageVersionLimit);
    if (!/^[a-zA-Z0-9][a-zA-Z0-9._-]*$/.test(name)) reject(`${at}.name is not a valid package name`);
    if (!/^[0-9]+\.[0-9]+\.[0-9]+$/.test(version)) reject(`${at}.version must be semver`);
    const key = `${namespace}/${name}@${version}`;
    if (seen.has(key)) reject(`${at} duplicates package ${key}`);
    seen.add(key);
    const fileFields = readArray(take(fields, "files", at), `${at}.files`, packageFileLimit);
    const paths = new Set<string>();
    let total = 0;
    const files = fileFields.map((file, fileIndex) => {
      const fileAt = `${at}.files[${fileIndex}]`;
      if (typeof file !== "object" || file === null) reject(`${fileAt} must be an object`);
      const fileData = readPlainDataFields(file, fileAt);
      expectKeys(fileData, ["path", "bytes"], fileAt);
      const normalized = safePath(take(fileData, "path", fileAt), fileAt);
      if (paths.has(normalized)) reject(`${fileAt}.path is duplicated`);
      paths.add(normalized);
      const bytes = take(fileData, "bytes", fileAt);
      if (!(bytes instanceof ArrayBuffer)) reject(`${fileAt}.bytes must be an ArrayBuffer`);
      total += bytes.byteLength;
      if (total > budgets.maxTotalResourceBytes) rejectLimit(`${at}.files exceed ${budgets.maxTotalResourceBytes} bytes`);
      return { path: normalized, bytes };
    });
    packages.push({ namespace, name, version, files });
  });
  return packages;
}

function readCompile(fields: Fields, trust: TrustedBase): CompileMessage {
  const path = "compile";
  expectKeys(fields, ["protocolVersion", "kind", "workerInstanceId", "generation", "job"], path);
  const jobFields = readPlainDataFields(take(fields, "job", path), "compile.job");
  expectKeys(jobFields, ["jobId", "context"], "compile.job");
  return {
    protocolVersion,
    kind: "compile",
    ...readCommon(fields, path),
    job: {
      jobId: fieldPositiveInteger(jobFields, "jobId", "compile.job"),
      context: readCompileContext(take(jobFields, "context", "compile.job"), trust, trust.limits),
    },
  };
}

function readCancel(fields: Fields): CancelMessage {
  const path = "cancel";
  expectKeys(fields, ["protocolVersion", "kind", "workerInstanceId", "generation", "jobId", "deadlineMs"], path);
  return {
    protocolVersion,
    kind: "cancel",
    ...readCommon(fields, path),
    jobId: fieldPositiveInteger(fields, "jobId", path),
    deadlineMs: fieldPositiveInteger(fields, "deadlineMs", path),
  };
}

function readDispose(fields: Fields): DisposeMessage {
  const path = "dispose";
  expectKeys(fields, ["protocolVersion", "kind", "workerInstanceId", "generation"], path);
  return { protocolVersion, kind: "dispose", ...readCommon(fields, path) };
}

function readRect(value: unknown, path: string, positiveSize: boolean): Rect {
  const fields = readPlainDataFields(value, path);
  expectKeys(fields, ["x", "y", "width", "height"], path);
  return {
    x: finiteNumber(take(fields, "x", path), `${path}.x`),
    y: finiteNumber(take(fields, "y", path), `${path}.y`),
    width: positiveSize ? positiveNumber(take(fields, "width", path), `${path}.width`) : nonNegativeNumber(take(fields, "width", path), `${path}.width`),
    height: positiveSize ? positiveNumber(take(fields, "height", path), `${path}.height`) : nonNegativeNumber(take(fields, "height", path), `${path}.height`),
  };
}

function readSizePt(value: unknown, path: string): SizePt {
  const fields = readPlainDataFields(value, path);
  expectKeys(fields, ["width", "height"], path);
  return {
    width: positiveNumber(take(fields, "width", path), `${path}.width`),
    height: positiveNumber(take(fields, "height", path), `${path}.height`),
  };
}

function readSvgPage(value: unknown, path: string): SvgPage {
  const fields = readPlainDataFields(value, path);
  const hasBaseline = fields.has("inlineBaselineEm");
  expectKeys(fields, hasBaseline
    ? ["pageIndex", "svg", "viewBox", "naturalSizePt", "inkBounds", "inlineBaselineEm"]
    : ["pageIndex", "svg", "viewBox", "naturalSizePt", "inkBounds"], path);
  const inkBoundsRaw = take(fields, "inkBounds", path);
  const pageIndex = nonNegativeSafeInteger(take(fields, "pageIndex", path), `${path}.pageIndex`);
  if (pageIndex >= protocolLimits.maxSvgPages) {
    rejectLimit(`${path}.pageIndex must be below ${protocolLimits.maxSvgPages}`);
  }
  const page: SvgPage = {
    pageIndex,
    svg: boundedString(take(fields, "svg", path), `${path}.svg`, protocolLimits.maxSvgOutputBytes),
    viewBox: readRect(take(fields, "viewBox", path), `${path}.viewBox`, true),
    naturalSizePt: readSizePt(take(fields, "naturalSizePt", path), `${path}.naturalSizePt`),
    inkBounds: inkBoundsRaw === null ? null : readRect(inkBoundsRaw, `${path}.inkBounds`, false),
  };
  if (!hasBaseline) return page;
  return { ...page, inlineBaselineEm: finiteNumber(fields.get("inlineBaselineEm"), `${path}.inlineBaselineEm`) };
}

function readDiagnostics(value: unknown, path: string): readonly Diagnostic[] {
  const entries = readArray(value, path, protocolLimits.maxDiagnostics);
  const diagnostics: Diagnostic[] = [];
  let total = 0;
  entries.forEach((entry, index) => {
    const itemPath = `${path}[${index}]`;
    const fields = readPlainDataFields(entry, itemPath);
    expectKeys(fields, diagnosticKeys, itemPath);
    const message = fieldString(fields, "message", itemPath, protocolLimits.maxDiagnosticTextBytes);
    const packageName = nullOrString(take(fields, "package", itemPath), `${itemPath}.package`, protocolLimits.maxDiagnosticTextBytes);
    const sourcePath = nullOrString(take(fields, "path", itemPath), `${itemPath}.path`, protocolLimits.maxDiagnosticTextBytes);
    const range = nullOrString(take(fields, "range", itemPath), `${itemPath}.range`, protocolLimits.maxDiagnosticTextBytes);
    total += utf8Length(message) + utf8Length(packageName ?? "") + utf8Length(sourcePath ?? "") + utf8Length(range ?? "");
    if (total > protocolLimits.maxDiagnosticTextTotalBytes) {
      rejectLimit(`${path} exceeds ${protocolLimits.maxDiagnosticTextTotalBytes} total UTF-8 bytes`);
    }
    diagnostics.push({
      severity: fieldEnum(fields, "severity", itemPath, diagnosticSeverities),
      message,
      package: packageName,
      path: sourcePath,
      range,
    });
  });
  return diagnostics;
}

function readTimings(value: unknown, path: string): Timings {
  const fields = readPlainDataFields(value, path);
  expectKeys(fields, ["compileMs", "renderMs", "queryMs"], path);
  return {
    compileMs: nonNegativeNumber(take(fields, "compileMs", path), `${path}.compileMs`),
    renderMs: nonNegativeNumber(take(fields, "renderMs", path), `${path}.renderMs`),
    queryMs: nonNegativeNumber(take(fields, "queryMs", path), `${path}.queryMs`),
  };
}

function readCache(value: unknown, path: string): CacheInfo {
  const fields = readPlainDataFields(value, path);
  expectKeys(fields, ["hit"], path);
  return { hit: readBoolean(take(fields, "hit", path), `${path}.hit`) };
}

function readDependencies(value: unknown, path: string): readonly DependencyEntry[] {
  const entries = readArray(value, path, protocolLimits.maxResources);
  const dependencies: DependencyEntry[] = [];
  const paths = new Set<string>();
  entries.forEach((entry, index) => {
    const itemPath = `${path}[${index}]`;
    const fields = readPlainDataFields(entry, itemPath);
    expectKeys(fields, ["virtualPath", "sha256"], itemPath);
    const virtualPath = readVirtualPath(take(fields, "virtualPath", itemPath), `${itemPath}.virtualPath`);
    if (paths.has(virtualPath)) reject(`${itemPath}.virtualPath must be unique`);
    paths.add(virtualPath);
    dependencies.push({ virtualPath, sha256: fieldDigest(fields, "sha256", itemPath) });
  });
  return dependencies;
}

function readArtifact(value: unknown, path: string, limits: ProtocolBudgets): CompileArtifact {
  const fields = readPlainDataFields(value, path);
  const format = take(fields, "format", path);
  if (format === "svg") {
    expectKeys(fields, ["format", "pages"], path);
    const entries = readArray(take(fields, "pages", path), `${path}.pages`, protocolLimits.maxSvgPages);
    if (entries.length === 0) reject(`${path}.pages must not be empty`);
    const maxBytes = Math.min(limits.maxOutputBytes, protocolLimits.maxSvgOutputBytes);
    const pages: SvgPage[] = [];
    const indexes = new Set<number>();
    let total = 0;
    entries.forEach((entry, index) => {
      const page = readSvgPage(entry, `${path}.pages[${index}]`);
      if (indexes.has(page.pageIndex)) reject(`${path}.pages[${index}].pageIndex must be unique`);
      indexes.add(page.pageIndex);
      total += utf8Length(page.svg);
      if (total > maxBytes) rejectLimit(`${path}.pages exceeds ${maxBytes} total UTF-8 bytes`);
      pages.push(page);
    });
    return { format: "svg", pages };
  }
  if (format === "pdf") {
    expectKeys(fields, ["format", "mediaType", "bytes", "pageCount"], path);
    if (take(fields, "mediaType", path) !== "application/pdf") reject(`${path}.mediaType must be application/pdf`);
    const maxBytes = Math.min(limits.maxOutputBytes, protocolLimits.maxPdfOutputBytes);
    const raw = take(fields, "bytes", path);
    if (arrayBufferByteLength(raw, `${path}.bytes`) > maxBytes) rejectLimit(`${path}.bytes must not exceed ${maxBytes}`);
    const pageCountRaw = take(fields, "pageCount", path);
    return {
      format: "pdf",
      mediaType: "application/pdf",
      bytes: copyArrayBuffer(raw, `${path}.bytes`),
      pageCount: pageCountRaw === null ? null : positiveSafeInteger(pageCountRaw, `${path}.pageCount`),
    };
  }
  if(format==='png'){
    expectKeys(fields,['format','page','pageCount','scale','width','height','bytes'],path);
    const page=fieldPositiveInteger(fields,'page',path),pageCount=fieldPositiveInteger(fields,'pageCount',path);
    const width=fieldPositiveInteger(fields,'width',path),height=fieldPositiveInteger(fields,'height',path),scale=take(fields,'scale',path);
    if(page>pageCount||pageCount>rasterLimits.pages||width>rasterLimits.axis||height>rasterLimits.axis||width*height>rasterLimits.pixels)rejectLimit(`${path} PNG geometry exceeds limits`);
    if(scale!==1&&scale!==2&&scale!==3)reject(`${path}.scale is unsupported`);
    const raw=take(fields,'bytes',path),size=arrayBufferByteLength(raw,`${path}.bytes`);
    if(size>Math.min(limits.maxOutputBytes,rasterLimits.bytes))rejectLimit(`${path}.bytes exceeds PNG output budget`);
    const bytes=copyArrayBuffer(raw,`${path}.bytes`);
    if(size<33||![137,80,78,71,13,10,26,10].every((byte,i)=>new Uint8Array(bytes,0,8)[i]===byte))reject(`${path}.bytes must be PNG`);
    const header=new DataView(bytes);
    if(header.getUint32(8)!==13||header.getUint32(12)!==0x49484452||header.getUint32(16)!==width||header.getUint32(20)!==height)reject(`${path}.bytes has mismatched PNG geometry`);
    return {format,page,pageCount,scale,width,height,bytes};
  }
  if(format==='document-svg'){
    expectKeys(fields,['format','svg','pages'],path);
    const svg=fieldString(fields,'svg',path,Math.min(limits.maxOutputBytes,protocolLimits.maxSvgOutputBytes));
    const entries=readArray(take(fields,'pages',path),`${path}.pages`,protocolLimits.maxSvgPages);
    if(!svg||!entries.length)reject(`${path} document SVG and page sizes are required`);
    const pages=entries.map((raw,index)=>{
      const at=`${path}.pages[${index}]`,size=readPlainDataFields(raw,at);
      expectKeys(size,['width','height'],at);
      return {width:positiveNumber(take(size,'width',at),`${at}.width`),height:positiveNumber(take(size,'height',at),`${at}.height`)};
    });
    return {format,svg,pages};
  }
  return reject(`${path}.format must be svg, pdf, png or document-svg`);
}

function readOutcome(value: unknown, path: string, limits: ProtocolBudgets): CompileOutcome {
  const fields = readPlainDataFields(value, path);
  const type = take(fields, "type", path);
  if (type === "success") {
    expectKeys(fields, ["type", "artifact", "diagnostics", "timings", "cache", "dependencies"], path);
    const artifact = readArtifact(take(fields, "artifact", path), `${path}.artifact`, limits);
    const diagnostics = readDiagnostics(take(fields, "diagnostics", path), `${path}.diagnostics`);
    const timings = readTimings(take(fields, "timings", path), `${path}.timings`);
    const cache = readCache(take(fields, "cache", path), `${path}.cache`);
    if (!fields.has("dependencies")) return { type: "success", artifact, diagnostics, timings, cache };
    return {
      type: "success", artifact, diagnostics, timings, cache,
      dependencies: readDependencies(fields.get("dependencies"), `${path}.dependencies`),
    };
  }
  if (type === "compile-error") {
    expectKeys(fields, ["type", "diagnostics"], path);
    return { type: "compile-error", diagnostics: readDiagnostics(take(fields, "diagnostics", path), `${path}.diagnostics`) };
  }
  if (type === "infrastructure-error") {
    expectKeys(fields, ["type", "code", "detail"], path);
    return {
      type: "infrastructure-error",
      code: fieldToken(fields, "code", path),
      detail: fieldString(fields, "detail", path, protocolLimits.maxDiagnosticTextBytes),
    };
  }
  if (type === "cancelled") {
    expectKeys(fields, ["type", "reason", "settledBy"], path);
    return {
      type: "cancelled",
      reason: fieldEnum(fields, "reason", path, cancelledReasons),
      settledBy: fieldToken(fields, "settledBy", path),
    };
  }
  return reject(`${path}.type is not a known worker outcome`);
}

function readReady(fields: Fields): ReadyMessage {
  const path = "ready";
  expectKeys(fields, ["protocolVersion", "kind", "workerInstanceId", "generation", "engine"], path);
  return {
    protocolVersion, kind: "ready", ...readCommon(fields, path),
    engine: readEngine(take(fields, "engine", path), `${path}.engine`),
  };
}

function readProgress(fields: Fields): ProgressMessage {
  const path = "progress";
  expectKeys(fields, ["protocolVersion", "kind", "workerInstanceId", "generation", "jobId", "phase"], path);
  return {
    protocolVersion, kind: "progress", ...readCommon(fields, path),
    jobId: fieldPositiveInteger(fields, "jobId", path),
    phase: fieldEnum(fields, "phase", path, progressPhases),
  };
}

function readResult(fields: Fields, limits: ProtocolBudgets): ResultMessage {
  const path = "result";
  expectKeys(fields, ["protocolVersion", "kind", "workerInstanceId", "generation", "jobId", "outcome"], path);
  return {
    protocolVersion, kind: "result", ...readCommon(fields, path),
    jobId: fieldPositiveInteger(fields, "jobId", path),
    outcome: readOutcome(take(fields, "outcome", path), `${path}.outcome`, limits),
  };
}

function readWorkerError(fields: Fields): WorkerErrorMessage {
  const path = "error";
  const hasJobId = fields.has("jobId");
  expectKeys(fields, hasJobId
    ? ["protocolVersion", "kind", "workerInstanceId", "generation", "jobId", "code", "detail"]
    : ["protocolVersion", "kind", "workerInstanceId", "generation", "code", "detail"], path);
  const message: WorkerErrorMessage = {
    protocolVersion, kind: "error", ...readCommon(fields, path),
    code: fieldToken(fields, "code", path),
    detail: fieldString(fields, "detail", path, protocolLimits.maxDiagnosticTextBytes),
  };
  return hasJobId ? { ...message, jobId: fieldPositiveInteger(fields, "jobId", path) } : message;
}

function readMainMessage(input: unknown, trust: TrustedBase): MainMessage {
  const fields = readPlainDataFields(input, "message");
  const kind = readProtocolKind(fields, "message");
  switch (kind) {
    case "initialize":
      return readInitialize(fields, trust);
    case "compile":
      return readCompile(fields, trust);
    case "cancel":
      return readCancel(fields);
    case "dispose":
      return readDispose(fields);
    default:
      return reject(`message.kind ${kind} is not part of protocol v1`, "protocol-mismatch");
  }
}

function readWorkerMessage(input: unknown, trust: TrustedBase): WorkerMessage {
  const fields = readPlainDataFields(input, "message");
  const kind = readProtocolKind(fields, "message");
  switch (kind) {
    case "ready":
      return readReady(fields);
    case "progress":
      return readProgress(fields);
    case "result":
      return readResult(fields, trust.limits);
    case "error":
      return readWorkerError(fields);
    default:
      return reject(`message.kind ${kind} is not part of protocol v1`, "protocol-mismatch");
  }
}

function toFailure(failure: unknown): ProtocolFailure {
  if (failure instanceof Rejection) return { ok: false, code: failure.code, detail: boundDetail(failure.message) };
  return { ok: false, code: "invalid-message", detail: "message is not a readable plain data structure" };
}

export function validateMainMessage(
  input: unknown,
  trustedOptions: TrustedValidationOptions,
): ValidationResult<MainMessage> {
  const trust = readTrustedOptions(trustedOptions);
  try {
    return { ok: true, message: readMainMessage(input, trust) };
  } catch (failure) {
    return toFailure(failure);
  }
}

export function validateWorkerMessage(
  input: unknown,
  trustedOptions: TrustedValidationOptions,
): ValidationResult<WorkerMessage> {
  const trust = readTrustedOptions(trustedOptions);
  try {
    return { ok: true, message: readWorkerMessage(input, trust) };
  } catch (failure) {
    return toFailure(failure);
  }
}
