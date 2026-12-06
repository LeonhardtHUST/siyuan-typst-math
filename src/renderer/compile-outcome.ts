export type CompileDiagnosticSeverity = "error" | "warning" | "info";
/**
 * 诊断位置的来源：
 * - "user"：位置映射到了用户公式源码，userRange 是内容相对行列；
 * - "template"：位置落在主线程合成的模板部分，或来自其它文件；
 * - "unknown"：没有做过映射（worker/classify 产物的缺省语义）。
 */
export type CompileDiagnosticOrigin = "user" | "template" | "unknown";
export type CompileDiagnostic = {
  readonly severity: CompileDiagnosticSeverity;
  readonly message: string;
  readonly messageLength: number;
  readonly messageTruncated: boolean;
  readonly package: string | null;
  readonly path: string | null;
  readonly range: string | null;
  /**
   * 主线程在呈现前附加的只读位置信息（见 diagnostic-source-map.ts）。
   * classify 与 worker 协议都不写这两个字段：缺省即 "unknown"，既不改变
   * 既有 deepEqual 断言，也不改动 worker 报文。
   */
  readonly origin?: CompileDiagnosticOrigin;
  readonly userRange?: string | null;
};
export type CompileOutcomeReason =
  | "invalid-input" | "unreadable-input"
  | "invalid-diagnostics" | "invalid-diagnostic" | "diagnostic-location-too-long"
  | "diagnostics-overflow" | "invalid-result"
  | "result-too-large" | "missing-result"
  | "compile-error";
export type CompileOutcomeStatus = "success" | "compile-error" | "missing-result" | "infrastructure-error";
export type CompileOutcome = {
  readonly status: CompileOutcomeStatus;
  readonly result: Uint8Array | null;
  readonly diagnostics: readonly CompileDiagnostic[];
  readonly diagnosticCount: number;
  readonly errorCount: number;
  readonly warningCount: number;
  readonly infoCount: number;
  readonly reason: CompileOutcomeReason | null;
  readonly message: string;
};
export type ClassifyCompileOutcomeOptions = {
  readonly maxDiagnostics?: number;
  readonly maxTextLength?: number;
  readonly maxResultBytes?: number;
};
type Limits = Required<ClassifyCompileOutcomeOptions>;
type DiagnosticSummary = {
  readonly diagnostics: readonly CompileDiagnostic[];
  readonly count: number;
  readonly errorCount: number;
  readonly warningCount: number;
  readonly infoCount: number;
};
type DiagnosticFailureReason =
  | "invalid-diagnostics" | "invalid-diagnostic"
  | "diagnostic-location-too-long" | "diagnostics-overflow";
type DiagnosticReadResult =
  | { readonly ok: true; readonly summary: DiagnosticSummary }
  | { readonly ok: false; readonly reason: DiagnosticFailureReason; readonly count: number };
type ResultReadResult =
  | { readonly kind: "absent" }
  | { readonly kind: "invalid" }
  | { readonly kind: "too-large" }
  | { readonly kind: "bytes"; readonly bytes: Uint8Array };
const invalidLocation = Symbol("invalidLocation");
const overlongLocation = Symbol("overlongLocation");
const mapSizeGetter = Object.getOwnPropertyDescriptor(Map.prototype, "size")?.get;
const typedArrayPrototype = Object.getPrototypeOf(Uint8Array.prototype);
const byteLengthGetter = Object.getOwnPropertyDescriptor(typedArrayPrototype, "byteLength")?.get;

function isRecord(value: unknown): value is Record<string, unknown> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return false;
  return !(value instanceof Map) && !ArrayBuffer.isView(value);
}

function limitOption(
  options: unknown,
  name: keyof ClassifyCompileOutcomeOptions,
  fallback: number,
): number {
  if (options === undefined) return fallback;
  if (!isRecord(options)) throw new TypeError("options must be an object when provided");
  const value = options[name];
  if (value === undefined) return fallback;
  if (typeof value !== "number") throw new TypeError(`options.${name} must be a number`);
  if (!Number.isSafeInteger(value) || value <= 0) throw new RangeError(`options.${name} must be a finite positive integer`);
  return value;
}

function readLocation(value: unknown, maxTextLength: number): string | null | typeof invalidLocation | typeof overlongLocation {
  if (value === undefined || value === null) return null;
  if (typeof value !== "string") return invalidLocation;
  if (value.length > maxTextLength) return overlongLocation;
  return value;
}

function truncateMessage(message: string, maxTextLength: number): { text: string; truncated: boolean } {
  if (message.length <= maxTextLength) return { text: message, truncated: false };
  let end = maxTextLength;
  const lastUnit = message.charCodeAt(end - 1);
  if (lastUnit >= 0xd800 && lastUnit <= 0xdbff) end -= 1;
  return { text: message.slice(0, end), truncated: true };
}

function normalizeDiagnostic(
  entry: unknown,
  maxTextLength: number,
): CompileDiagnostic | "diagnostic-location-too-long" | null {
  if (!isRecord(entry)) return null;
  // The pinned Typst SDK emits `hint` for import/include trace frames.
  // Translate at the SDK boundary; the Worker wire protocol still only accepts `info`.
  const severity = entry.severity === "hint" ? "info" : entry.severity;
  const message = entry.message;
  const packageName = readLocation(entry.package, maxTextLength);
  const path = readLocation(entry.path, maxTextLength);
  const range = readLocation(entry.range, maxTextLength);
  const validSeverity = severity === "error" || severity === "warning" || severity === "info";
  if (!validSeverity || typeof message !== "string") return null;
  if (packageName === invalidLocation || path === invalidLocation || range === invalidLocation) return null;
  if (packageName === overlongLocation || path === overlongLocation || range === overlongLocation) {
    return "diagnostic-location-too-long";
  }
  const truncated = truncateMessage(message, maxTextLength);
  return {
    severity,
    message: truncated.text,
    messageLength: message.length,
    messageTruncated: truncated.truncated,
    package: packageName,
    path,
    range,
  };
}

function readArrayLength(value: readonly unknown[]): number | null {
  const visibleLength = value.length;
  if (!Number.isSafeInteger(visibleLength) || visibleLength < 0) return null;
  const descriptor = Object.getOwnPropertyDescriptor(value, "length");
  if (descriptor === undefined || descriptor.configurable !== false) return null;
  if (descriptor.value !== visibleLength) return null;
  return visibleLength;
}

function normalizeEntries(entries: readonly unknown[], count: number, maxTextLength: number): DiagnosticReadResult {
  const diagnostics: CompileDiagnostic[] = [];
  let errorCount = 0;
  let warningCount = 0;
  let infoCount = 0;
  for (let index = 0; index < count; index += 1) {
    const diagnostic = normalizeDiagnostic(entries[index], maxTextLength);
    if (diagnostic === null) return { ok: false, reason: "invalid-diagnostic", count: index };
    if (diagnostic === "diagnostic-location-too-long") {
      return { ok: false, reason: "diagnostic-location-too-long", count: index };
    }
    diagnostics.push(diagnostic);
    if (diagnostic.severity === "error") errorCount += 1;
    else if (diagnostic.severity === "warning") warningCount += 1;
    else infoCount += 1;
  }
  return { ok: true, summary: { diagnostics, count, errorCount, warningCount, infoCount } };
}

function normalizeDiagnostics(value: unknown, limits: Limits): DiagnosticReadResult {
  if (value === undefined || value === null) {
    return { ok: true, summary: { diagnostics: [], count: 0, errorCount: 0, warningCount: 0, infoCount: 0 } };
  }
  if (Array.isArray(value)) {
    const length = readArrayLength(value);
    if (length === null) return { ok: false, reason: "invalid-diagnostics", count: 0 };
    if (length > limits.maxDiagnostics) return { ok: false, reason: "diagnostics-overflow", count: length };
    return normalizeEntries(value, length, limits.maxTextLength);
  }
  if (value instanceof Map) {
    if (mapSizeGetter === undefined) throw new TypeError("Map size accessor is unavailable");
    const size = (mapSizeGetter as (this: Map<unknown, unknown>) => number).call(value);
    if (!Number.isSafeInteger(size) || size < 0) return { ok: false, reason: "invalid-diagnostics", count: 0 };
    if (size > limits.maxDiagnostics) return { ok: false, reason: "diagnostics-overflow", count: size };
    const entries: unknown[] = [];
    Map.prototype.forEach.call(value, (diagnostic: unknown) => { entries.push(diagnostic); });
    return normalizeEntries(entries, entries.length, limits.maxTextLength);
  }
  return { ok: false, reason: "invalid-diagnostics", count: 0 };
}

function readByteLength(value: Uint8Array): number {
  if (byteLengthGetter === undefined) throw new TypeError("TypedArray byteLength accessor is unavailable");
  return (byteLengthGetter as (this: Uint8Array) => number).call(value);
}

function inspectResult(value: unknown, maxResultBytes: number): ResultReadResult {
  if (value === undefined || value === null) return { kind: "absent" };
  if (!(value instanceof Uint8Array)) return { kind: "invalid" };
  const actualLength = readByteLength(value);
  if (!Number.isSafeInteger(actualLength) || actualLength < 0) return { kind: "invalid" };
  if (actualLength === 0) return { kind: "absent" };
  if (actualLength > maxResultBytes) return { kind: "too-large" };
  const copied = new Uint8Array(value);
  const copiedLength = readByteLength(copied);
  if (copiedLength !== actualLength || copiedLength <= 0 || copiedLength > maxResultBytes) {
    return { kind: "invalid" };
  }
  return { kind: "bytes", bytes: copied };
}

function createOutcome(
  status: CompileOutcomeStatus,
  reason: CompileOutcomeReason | null,
  message: string,
  summary: DiagnosticSummary,
  result: Uint8Array | null,
): CompileOutcome {
  return {
    status,
    result,
    diagnostics: summary.diagnostics,
    diagnosticCount: summary.count,
    errorCount: summary.errorCount,
    warningCount: summary.warningCount,
    infoCount: summary.infoCount,
    reason,
    message,
  };
}

function createFailure(
  reason: CompileOutcomeReason,
  message: string,
  summary: DiagnosticSummary = { diagnostics: [], count: 0, errorCount: 0, warningCount: 0, infoCount: 0 },
): CompileOutcome {
  return createOutcome("infrastructure-error", reason, message, summary, null);
}

function describeDiagnosticFailure(reason: DiagnosticFailureReason, count: number, limit: number): string {
  if (reason === "diagnostics-overflow") return `compile produced ${count} diagnostics, above the limit of ${limit}`;
  if (reason === "diagnostic-location-too-long") return "compile diagnostic package, path or range exceeds the text limit";
  if (reason === "invalid-diagnostic") return "compile diagnostics contained an invalid entry";
  return "compile diagnostics must be an array or Map";
}

function evaluate(input: unknown, limits: Limits): CompileOutcome {
  if (!isRecord(input)) return createFailure("invalid-input", "compile result must be a non-null object");
  const diagnostics = normalizeDiagnostics(input.diagnostics, limits);
  if (diagnostics.ok === false) {
    const detail = describeDiagnosticFailure(diagnostics.reason, diagnostics.count, limits.maxDiagnostics);
    return createFailure(diagnostics.reason, detail, { diagnostics: [], count: diagnostics.count, errorCount: 0, warningCount: 0, infoCount: 0 });
  }
  const summary = diagnostics.summary;
  if (summary.errorCount > 0) {
    return createOutcome("compile-error", "compile-error", `compile failed with ${summary.errorCount} error diagnostics`, summary, null);
  }
  const result = inspectResult(input.result, limits.maxResultBytes);
  if (result.kind === "invalid") return createFailure("invalid-result", "compile result bytes must be a Uint8Array", summary);
  if (result.kind === "absent") return createOutcome("missing-result", "missing-result", "compile produced no result bytes", summary, null);
  if (result.kind === "too-large") {
    return createFailure("result-too-large", `compile result exceeds ${limits.maxResultBytes} bytes`, summary);
  }
  return createOutcome("success", null, `compile succeeded with ${result.bytes.byteLength} result bytes`, summary, result.bytes);
}

export function classifyCompileOutcome(
  input: unknown,
  options?: ClassifyCompileOutcomeOptions,
): CompileOutcome {
  const limits: Limits = {
    maxDiagnostics: limitOption(options, "maxDiagnostics", 1000),
    maxTextLength: limitOption(options, "maxTextLength", 4096),
    maxResultBytes: limitOption(options, "maxResultBytes", 8 * 1024 * 1024),
  };
  try {
    return evaluate(input, limits);
  } catch {
    return createFailure("unreadable-input", "compile result could not be inspected");
  }
}
