export type StringLruCacheOptions = { readonly maxEntries?: number; readonly maxBytes?: number };
export type StringLruCacheSnapshot = {
  readonly entries: readonly Readonly<{ key: string; value: string; bytes: number }>[];
  readonly bytes: number;
  readonly maxEntries: number;
  readonly maxBytes: number;
};
export type ContextJson =
  | string
  | number
  | boolean
  | null
  | readonly ContextJson[]
  | { readonly [key: string]: ContextJson };
export type CompileContext = {
  readonly source: string;
  readonly display: "inline" | "block";
  readonly mode: "math" | "raw" | "document";
  readonly templateVersion?: string;
  readonly preambleVersion?: string;
  readonly fontVersion?: string;
  readonly engineVersion?: string;
  /** 呈现预设（字号、单位换算、缩放、颜色模式）；只放稳定摘要，不放运行时动态值。 */
  readonly presetVersion?: string;
  readonly preset?: ContextJson;
  /** 主题替换策略身份；映射本身在序列化前应用，键里只记录稳定版本/目标变量。 */
  readonly themeVersion?: string;
  readonly theme?: ContextJson;
  /** 宿主静态后处理策略版本；同时保留在 style 中以兼容旧键。 */
  readonly postprocessVersion?: string;
  /** 渲染表面；旧调用点没有字段时写入明确的稳定值而不是省略。 */
  readonly surface?: string;
  readonly maxWidth?: boolean;
  /** 实际 runtime 资产身份：compiler/renderer SHA、字体/资源清单摘要。 */
  readonly assets?: ContextJson;
  readonly style?: ContextJson;
  readonly output?: string;
  readonly dependencies?: Readonly<Record<string, string>>;
  readonly [field: string]: unknown;
};
export type CompileContextKeyOptions = { readonly maxDepth?: number; readonly maxNodes?: number };

type CacheRecord = { readonly value: string; readonly bytes: number };

type ContextBudget = { readonly maxDepth: number; readonly maxNodes: number; nodes: number };

type UnknownRecord = Record<string, unknown>;

const defaultMaxEntries = 1024;
const defaultMaxBytes = 16 * 1024 * 1024;
const defaultMaxDepth = 64;
const defaultMaxNodes = 20000;
const textEncoder = new TextEncoder();
export const compileContextKeyVersion = 1;
export const compileContextKeyPrefix = `typst-compile-context/v${compileContextKeyVersion}:`;

function readOptionsRecord(options: unknown, name: string): UnknownRecord {
  if (options === undefined) return {};
  if (typeof options !== "object" || options === null || Array.isArray(options) || !isPlainRecord(options)) {
    throw new TypeError(`${name} must be a plain object when provided`);
  }
  return options as UnknownRecord;
}

function readPositiveSafeInteger(value: unknown, name: string, fallback: number): number {
  if (value === undefined) return fallback;
  if (typeof value !== "number") throw new TypeError(`${name} must be a number`);
  if (!Number.isSafeInteger(value) || value <= 0) {
    throw new RangeError(`${name} must be a finite positive safe integer`);
  }
  return value;
}

function utf8ByteLength(text: string): number {
  return textEncoder.encode(text).byteLength;
}

function requireString(value: unknown, name: string): string {
  if (typeof value !== "string") throw new TypeError(`${name} must be a string`);
  return value;
}

export class StringLruCache {
  private readonly maxEntries: number;
  private readonly maxBytes: number;
  private readonly records = new Map<string, CacheRecord>();
  private totalBytes = 0;
  constructor(options: StringLruCacheOptions = {}) {
    const optionsRecord = readOptionsRecord(options, "cache options");
    this.maxEntries = readPositiveSafeInteger(optionsRecord.maxEntries, "cache options.maxEntries", defaultMaxEntries);
    this.maxBytes = readPositiveSafeInteger(optionsRecord.maxBytes, "cache options.maxBytes", defaultMaxBytes);
  }
  get size(): number { return this.records.size; }
  get bytes(): number { return this.totalBytes; }
  get(key: string): string | undefined {
    requireString(key, "cache key");
    const record = this.records.get(key);
    if (record === undefined) return undefined;
    this.records.delete(key);
    this.records.set(key, record);
    return record.value;
  }
  has(key: string): boolean {
    return this.records.has(requireString(key, "cache key"));
  }
  set(key: string, value: string): boolean {
    requireString(key, "cache key");
    requireString(value, "cache value");
    const bytes = utf8ByteLength(key) + utf8ByteLength(value);
    if (bytes > this.maxBytes) return false;
    const existing = this.records.get(key);
    if (existing !== undefined) {
      this.records.delete(key);
      this.totalBytes -= existing.bytes;
    }
    this.records.set(key, { value, bytes });
    this.totalBytes += bytes;
    this.evictToBudget();
    return true;
  }
  delete(key: string): boolean {
    const record = this.records.get(requireString(key, "cache key"));
    if (record === undefined) return false;
    this.records.delete(key);
    this.totalBytes -= record.bytes;
    return true;
  }
  clear(): void {
    this.records.clear();
    this.totalBytes = 0;
  }
  snapshot(): StringLruCacheSnapshot {
    const entries: Readonly<{ key: string; value: string; bytes: number }>[] = [];
    for (const [key, record] of this.records) {
      entries.push(Object.freeze({ key, value: record.value, bytes: record.bytes }));
    }
    return Object.freeze({
      entries: Object.freeze(entries),
      bytes: this.totalBytes,
      maxEntries: this.maxEntries,
      maxBytes: this.maxBytes,
    });
  }
  private evictToBudget(): void {
    while (this.records.size > this.maxEntries || this.totalBytes > this.maxBytes) {
      const oldestKey = this.records.keys().next().value;
      if (oldestKey === undefined) return;
      const oldest = this.records.get(oldestKey);
      this.records.delete(oldestKey);
      if (oldest !== undefined) this.totalBytes -= oldest.bytes;
    }
  }
}

function quoteText(text: string): string {
  return JSON.stringify(text) as string;
}

function isPlainRecord(value: object): value is UnknownRecord {
  const prototype = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
}

function readContextDataProperty(record: UnknownRecord, name: string): unknown {
  const descriptor = Object.getOwnPropertyDescriptor(record, name);
  if (descriptor === undefined) throw new TypeError(`context.${name} is required`);
  if (!("value" in descriptor) || !descriptor.enumerable) {
    throw new TypeError(`context.${name} must be an own enumerable data property`);
  }
  return descriptor.value;
}

function canonicalContextArray(
  items: readonly unknown[],
  depth: number,
  budget: ContextBudget,
  ancestors: Set<object>,
): string {
  if (Reflect.ownKeys(items).length !== items.length + 1) {
    throw new TypeError("context arrays must be dense and carry no extra properties");
  }
  const parts: string[] = [];
  for (let index = 0; index < items.length; index += 1) {
    const descriptor = Object.getOwnPropertyDescriptor(items, index);
    if (descriptor === undefined || !("value" in descriptor)) {
      throw new TypeError("context arrays must be dense own data elements");
    }
    parts.push(canonicalContextValue(descriptor.value, depth + 1, budget, ancestors));
  }
  return `[${parts.join(",")}]`;
}

function canonicalContextRecord(
  record: object,
  depth: number,
  budget: ContextBudget,
  ancestors: Set<object>,
): string {
  if (!isPlainRecord(record)) throw new TypeError("context must contain only plain objects");
  const keys: string[] = [];
  for (const key of Reflect.ownKeys(record)) {
    if (typeof key !== "string") throw new TypeError("context must not contain symbol keys");
    keys.push(key);
  }
  keys.sort();
  const parts: string[] = [];
  for (const key of keys) {
    const descriptor = Object.getOwnPropertyDescriptor(record, key);
    if (descriptor === undefined || !("value" in descriptor)) {
      throw new TypeError(`context.${key} must be a data property`);
    }
    if (!descriptor.enumerable) throw new TypeError(`context.${key} must be enumerable`);
    parts.push(`${quoteText(key)}:${canonicalContextValue(descriptor.value, depth + 1, budget, ancestors)}`);
  }
  return `{${parts.join(",")}}`;
}

function canonicalContextValue(
  value: unknown,
  depth: number,
  budget: ContextBudget,
  ancestors: Set<object>,
): string {
  if (depth > budget.maxDepth) throw new RangeError(`context nesting exceeds maxDepth ${budget.maxDepth}`);
  budget.nodes += 1;
  if (budget.nodes > budget.maxNodes) throw new RangeError(`context node count exceeds maxNodes ${budget.maxNodes}`);
  if (value === null) return "null";
  if (typeof value === "string") return quoteText(value);
  if (typeof value === "number") {
    if (!Number.isFinite(value)) throw new RangeError("context numbers must be finite");
    return String(value);
  }
  if (typeof value === "boolean") return value ? "true" : "false";
  if (typeof value === "undefined") throw new TypeError("context must not contain undefined");
  if (typeof value === "bigint" || typeof value === "function" || typeof value === "symbol") {
    throw new TypeError(`context must not contain ${typeof value} values`);
  }
  const container = value as object;
  if (ancestors.has(container)) throw new TypeError("context must not contain cycles");
  ancestors.add(container);
  try {
    if (Array.isArray(container)) return canonicalContextArray(container, depth, budget, ancestors);
    return canonicalContextRecord(container, depth, budget, ancestors);
  } finally {
    ancestors.delete(container);
  }
}

export function createCompileContextKey(
  context: CompileContext,
  options?: CompileContextKeyOptions,
): string {
  const contextValue: unknown = context;
  if (contextValue === null || typeof contextValue !== "object" || Array.isArray(contextValue) || !isPlainRecord(contextValue)) {
    throw new TypeError("context must be a plain object");
  }
  const source = readContextDataProperty(contextValue, "source");
  if (typeof source !== "string") throw new TypeError("context.source must be a string");
  const display = readContextDataProperty(contextValue, "display");
  if (display !== "inline" && display !== "block") throw new TypeError('context.display must be "inline" or "block"');
  const mode = readContextDataProperty(contextValue, "mode");
  if (mode !== "math" && mode !== "raw" && mode !== "document") {
    throw new TypeError('context.mode must be "math", "raw" or "document"');
  }
  const optionsRecord = readOptionsRecord(options, "context key options");
  const budget: ContextBudget = {
    maxDepth: readPositiveSafeInteger(optionsRecord.maxDepth, "context key options.maxDepth", defaultMaxDepth),
    maxNodes: readPositiveSafeInteger(optionsRecord.maxNodes, "context key options.maxNodes", defaultMaxNodes),
    nodes: 0,
  };
  return `${compileContextKeyPrefix}${canonicalContextValue(contextValue, 0, budget, new Set<object>())}`;
}
