/**
 * OPT-FP-01 · Typlet MathML 轻量后端（契约 A 的实现）。
 *
 * 形状约束（全部来自 `docs/engineering/OPT/ARCHITECTURE-FREEZE.md` §5 硬性语义）：
 * - F-1 `render()` 同步、纯函数、**绝不抛异常**：后端异常收敛成 outcome；
 * - F-2 warnings 不得丢弃：带警告的成功是独立类别，由调用方判定；
 * - F-4 不做语法改写、不注入 preamble、不补默认 `scr`；
 * - F-5 不碰 DOM、不写 window、不做宿主特性探测；
 * - F-6 依赖注入 `{ load }`；未提供或加载失败 → `needs-full-compiler{reason:"unavailable"}`。
 *
 * 关于 Typlet 选项的两个实测事实（决定了下面的写法，见 reports/FASTPATH-SEMANTICS.md）：
 * 1. `renderToString` 只返回 markup，**拿不到 warnings**（`RenderOptions` 没有 warnings
 *    字段）；warnings 只出现在 `renderToResult(...).warnings`。因此有 `renderToResult`
 *    时优先用它 —— 实测两者对同一 source 产出的 markup **逐字节相等**（conformance
 *    用例钉死这一点），同时保证 F-2。
 * 2. `strict:false` 在 Typlet 里等价于「保留 warnings、既不抛也不打日志」：其内部是
 *    `const mode = options.strict ?? "warn"; if (mode === "error") throw; mode === "warn" && log`，
 *    `false` 既不等于 `"error"` 也不等于 `"warn"`。所以 `strict:false` 是安全写法
 *    （`"ignore"` 同样安全，但 `false` 与任务书一致）。
 *
 * 本模块不引用 `typlet` 的类型：`typlet` **未**加入 package.json 依赖（契约 §12
 * 未决项 1），所以这里用结构化类型（TypletModuleLike）描述注入契约，默认 loader
 * 走运行期动态 import，模块不存在时只在 `preload()`/`render()` 里收敛为 unavailable。
 */

import type {
  LightMathBackend,
  MathFastPathDiagnostic,
  MathFastPathOutcome,
  MathFastPathWarning,
  MathOutputKind,
  RenderQuickMathOptions,
} from "./types.ts";

/** Typlet 的 MathML-only 入口（不含布局引擎与字体度量）。 */
export const TYPLET_PACKAGE_SPECIFIER = "typlet/mathml";

/** 本轮锁定的 Typlet 版本（架构冻结 §2/§9 的 `typlet@0.2.0`）。 */
export const TYPLET_DECLARED_VERSION = "0.2.0";

/** `dist/mathml.js` 的 brotli 体积（架构冻结 §3.1 实测 70,427 B）。 */
export const TYPLET_TRANSFER_BYTES_BROTLI = 70_427;

export type TypletWarningLike = {
  readonly kind?: string;
  readonly severity?: string;
  readonly message?: string;
  readonly hints?: readonly string[];
  readonly span?: { readonly start?: number; readonly end?: number } | null;
  readonly in?: string;
};

export type TypletRenderResultLike = {
  readonly markup: string;
  readonly warnings?: readonly TypletWarningLike[];
  readonly drawnAs?: string;
  readonly number?: string | null;
};

export type TypletRenderOptionsLike = {
  readonly displayMode?: boolean;
  readonly output?: string;
  /** Typlet 的 Strictness 是三值字符串；`false` 表示不处置告警（实测等价 ignore）。 */
  readonly strict?: boolean | "ignore" | "warn" | "error";
  readonly throwOnError?: boolean;
  readonly trust?: boolean;
  readonly [option: string]: unknown;
};

/** 注入契约：只要求 Typlet 模块里我们真正会用的成员，其余字段忽略。 */
export type TypletModuleLike = {
  readonly version?: string;
  readonly typstVersion?: string;
  readonly renderToResult?: (source: string, options?: TypletRenderOptionsLike) => TypletRenderResultLike;
  readonly renderToString?: (source: string, options?: TypletRenderOptionsLike) => string;
  readonly TypletError?: unknown;
};

export type TypletLoader = () => Promise<TypletModuleLike>;

export type TypletBackendOptions = {
  /** 依赖注入点（F-6）；缺省 `() => import("typlet/mathml")`。 */
  readonly load?: TypletLoader;
};

export type TypletPreloadResult =
  | { readonly ok: true; readonly version: string; readonly typstVersion: string | null }
  | { readonly ok: false; readonly detail: string };

/** 契约 A 的 LightMathBackend 再加两个「加载预热」辅助成员（不改变 render 语义）。 */
export type TypletBackend = LightMathBackend & {
  /** 预热：把模块加载结果收敛成纯数据；永不 reject。 */
  preload(): Promise<TypletPreloadResult>;
  /** 一次性读取当前加载状态（供调用方决定走 fast path 还是完整编译器）。 */
  readonly loadState: "idle" | "loading" | "ready" | "failed";
};

/**
 * 默认 loader：运行期动态 import。
 *
 * 用变量说明符是为了让 TS 不把 `typlet/mathml` 当成本包已解析的模块
 * （该依赖**未**引入）；模块不存在时只会在 preload/render 收敛为 unavailable，
 * 不会让构建或测试崩。
 */
/**
 * 运行期拼装 specifier：**不要**直接 `import(TYPLET_PACKAGE_SPECIFIER)`。
 * 打包器会把常量折叠成字面量并静态解析，从而把 240 KB 的 typlet 内联进主 bundle
 * ——那会让"轻量路径默认关闭"的用户白付这份传输（实测 index.js +173 KB）。
 * 生产路径由 `createLightMathBackend({load})` 指向 dist/vendor 下的同源资源。
 */
const runtimeSpecifier = (): string => ["typlet", "mathml"].join("/");

const defaultLoader: TypletLoader = async () => {
  const loaded: unknown = await import(/* @vite-ignore */ runtimeSpecifier());
  if (loaded === null || typeof loaded !== "object") {
    throw new Error(`typlet loader returned ${typeof loaded}`);
  }
  return loaded as TypletModuleLike;
};

function describeUnknownError(error: unknown): string {
  if (error instanceof Error) {
    const name = error.name || "Error";
    const message = error.message || "(no message)";
    return `${name}: ${message}`;
  }
  if (typeof error === "string") return error.length > 0 ? error : "(empty string thrown)";
  try {
    return `non-error thrown: ${JSON.stringify(error)}`.slice(0, 400);
  } catch {
    return "non-error thrown: <unserializable>";
  }
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return typeof value === "object" && value !== null ? (value as Record<string, unknown>) : null;
}

function readString(record: Record<string, unknown> | null, key: string): string | null {
  if (record === null) return null;
  const value = record[key];
  return typeof value === "string" && value.length > 0 ? value : null;
}

function readRange(value: unknown): { readonly start: number; readonly end: number } | null {
  const record = asRecord(value);
  if (record === null) return null;
  const start = record["start"];
  const end = record["end"];
  if (typeof start !== "number" || typeof end !== "number") return null;
  if (!Number.isFinite(start) || !Number.isFinite(end)) return null;
  if (start < 0 || end < start) return null;
  return { start, end };
}

function readDiagnosticSeverity(value: unknown): MathFastPathDiagnostic["severity"] {
  return value === "error" || value === "warning" || value === "info" ? value : "error";
}

/**
 * Typlet 的 diagnostic/warning 数组 → 契约的 `MathFastPathDiagnostic`。
 * `range` 只来自 Typlet 的 `span`，取不到就是 null —— 不编造位置（契约注释要求）。
 */
function mapTypletDiagnostics(value: unknown): readonly MathFastPathDiagnostic[] {
  if (!Array.isArray(value)) return [];
  const mapped: MathFastPathDiagnostic[] = [];
  for (const entry of value) {
    const record = asRecord(entry);
    if (record === null) continue;
    const message = readString(record, "message");
    if (message === null) continue;
    mapped.push({
      severity: readDiagnosticSeverity(record["severity"]),
      message,
      range: readRange(record["span"]),
    });
  }
  return mapped;
}

/**
 * Typlet warning kind → 契约的三值告警 kind。
 *
 * 契约 §5 的 `MathFastPathWarning.kind` 是封闭三值，而 Typlet 的 WarningKind 有
 * `approximation | deprecation | fallback | other`。映射规则（原始 kind 一律保留在
 * message 前缀里，信息不丢）：
 * - `approximation` → `"approximation"`
 * - `fallback`（HTML 画不出、退回 MathML）→ `"mathml-fallback"`
 * - `deprecation`（符号改名）→ `"unsupported-symbol"`
 * - 未知 / `other` → `"mathml-fallback"`（契约要求的未知兜底）
 */
function mapWarningKind(kind: string | null): MathFastPathWarning["kind"] {
  switch (kind) {
    case "approximation":
      return "approximation";
    case "deprecation":
      return "unsupported-symbol";
    case "fallback":
      return "mathml-fallback";
    default:
      return "mathml-fallback";
  }
}

function mapTypletWarnings(value: unknown): readonly MathFastPathWarning[] {
  if (!Array.isArray(value)) return [];
  const mapped: MathFastPathWarning[] = [];
  for (const entry of value) {
    const record = asRecord(entry);
    if (record === null) continue;
    const rawKind = readString(record, "kind");
    const message = readString(record, "message") ?? "(no message)";
    mapped.push({
      kind: mapWarningKind(rawKind),
      message: `[typlet:${rawKind ?? "unknown"}] ${message}`,
    });
  }
  return mapped;
}

function needsFullCompiler(
  reason: "unsupported" | "invalid" | "uncertain" | "unavailable",
  detail: string,
  diagnostics: readonly MathFastPathDiagnostic[] = [],
): MathFastPathOutcome {
  return { kind: "needs-full-compiler", reason, detail, diagnostics };
}

function runtimeFailure(detail: string): MathFastPathOutcome {
  return { kind: "failed", reason: "runtime", detail };
}

/**
 * 把后端抛出的异常收敛为 outcome（F-1 / §10）。
 *
 * `kind` 映射（Typlet 的 ErrorKind 是 `syntax | eval | unsupported | limit`）：
 * - `unsupported` → `needs-full-compiler/unsupported`（预期路径）；
 * - `limit`      → `needs-full-compiler/unsupported`（Typlet 自身预算上限，不是 Typst 语义
 *                  错误；完整编译器有自己的预算，必须由它裁决）；
 * - `syntax`     → `needs-full-compiler/invalid`（让完整编译器出**权威**诊断）；
 * - `eval`       → `needs-full-compiler/uncertain`（求值失败可能是 Typlet 的语义缺口，
 *                   例如版本偏斜；无法区分「Typst 真错」与「Typlet 不支持」，交完整编译器）；
 * - 其它/非 Typlet 异常 → `failed/runtime`（轻量后端自身缺陷，必须单独计数）。
 */
function mapBackendError(error: unknown): MathFastPathOutcome {
  const record = asRecord(error);
  const kind = readString(record, "kind");
  const name = readString(record, "name");
  const message = readString(record, "message") ?? describeUnknownError(error);
  const diagnostics = mapTypletDiagnostics(record?.["diagnostics"]);
  if (name === "TypletError" || kind !== null) {
    switch (kind) {
      case "unsupported":
        return needsFullCompiler("unsupported", message, diagnostics);
      case "limit":
        return needsFullCompiler("unsupported", `limit: ${message}`, diagnostics);
      case "syntax":
        return needsFullCompiler("invalid", message, diagnostics);
      case "eval":
        return needsFullCompiler("uncertain", message, diagnostics);
      default:
        break;
    }
  }
  const detail = kind === null ? describeUnknownError(error) : `${kind}: ${message}`;
  return runtimeFailure(detail);
}

/**
 * 创建 Typlet 后端。
 *
 * 注意 `version` 是 getter：模块加载前返回**声明常量** `0.2.0`（架构冻结 §9 的缓存键
 * 身份就是这个常量）；加载成功后若模块自报 `version` 则改用模块版本。注释在此明确
 * 「未取到运行时版本时用的是声明常量」，避免把声明值误当实测值。
 */
export function createTypletBackend(options: TypletBackendOptions = {}): TypletBackend {
  const loader: TypletLoader = options.load ?? defaultLoader;
  let moduleRef: TypletModuleLike | null = null;
  let loadDetail: string | null = null;
  let loadPromise: Promise<TypletPreloadResult> | null = null;
  let state: "idle" | "loading" | "ready" | "failed" = "idle";
  let moduleVersion: string | null = null;
  let typstVersion: string | null = null;

  const currentVersion = (): string => moduleVersion ?? TYPLET_DECLARED_VERSION;

  async function runLoad(): Promise<TypletPreloadResult> {
    state = "loading";
    try {
      const loaded = await loader();
      const hasResult = typeof loaded.renderToResult === "function";
      const hasString = typeof loaded.renderToString === "function";
      if (!hasResult && !hasString) {
        state = "failed";
        loadDetail = "loaded module exposes neither renderToResult nor renderToString";
        return { ok: false, detail: loadDetail };
      }
      moduleRef = loaded;
      const reportedVersion = typeof loaded.version === "string" && loaded.version.length > 0 ? loaded.version : null;
      moduleVersion = reportedVersion;
      typstVersion = typeof loaded.typstVersion === "string" && loaded.typstVersion.length > 0 ? loaded.typstVersion : null;
      state = "ready";
      loadDetail = null;
      // 未取到运行时版本时 currentVersion() 回落到声明常量 0.2.0（见上方注释）。
      return { ok: true, version: currentVersion(), typstVersion };
    } catch (error) {
      state = "failed";
      loadDetail = describeUnknownError(error);
      return { ok: false, detail: loadDetail };
    }
  }

  async function preload(): Promise<TypletPreloadResult> {
    if (state === "ready") {
      return { ok: true, version: currentVersion(), typstVersion };
    }
    if (state === "failed" && loadDetail !== null) {
      return { ok: false, detail: loadDetail };
    }
    if (loadPromise === null) loadPromise = runLoad();
    return await loadPromise;
  }

  function render(source: string, renderOptions: RenderQuickMathOptions): MathFastPathOutcome {
    try {
      if (renderOptions.signal?.aborted === true) {
        // 调用方已放弃这次渲染：不产出结果，也不算后端缺陷之外的成功。
        return runtimeFailure("aborted by caller signal before rendering");
      }
      if (typeof source !== "string") {
        return needsFullCompiler("invalid", "source is not a string");
      }
      if (moduleRef === null) {
        // 同步 API 不能 await；顺手发起加载，本次直接按不可用收敛（F-6）。
        if (state === "idle") void preload();
        const detail =
          state === "failed" && loadDetail !== null
            ? `typlet module unavailable: ${loadDetail}`
            : "typlet module not loaded yet (preload() has not resolved)";
        return needsFullCompiler("unavailable", detail);
      }

      const loaded = moduleRef;
      const typletOptions: TypletRenderOptionsLike = {
        displayMode: renderOptions.displayMode === true,
        output: "mathml",
        // 见文件头注释 2：false ≡ 保留 warnings、不抛、不打日志。
        strict: false,
        throwOnError: true,
        // 不绘制链接：链接是 HTML 能力，且默认 trust=false 时 Typlet 会降级并把
        // 降级作为 warning 报出来（不丢信息）。
        trust: false,
      };

      let markup: unknown;
      let warnings: unknown = [];
      if (typeof loaded.renderToResult === "function") {
        const result = loaded.renderToResult(source, typletOptions);
        const record = asRecord(result);
        if (record === null) return runtimeFailure("typlet renderToResult returned a non-object");
        markup = record["markup"];
        warnings = record["warnings"];
      } else if (typeof loaded.renderToString === "function") {
        markup = loaded.renderToString(source, typletOptions);
      } else {
        return needsFullCompiler("unavailable", "loaded typlet module exposes no renderer");
      }

      if (typeof markup !== "string" || markup.length === 0) {
        return runtimeFailure("typlet produced empty or non-string markup");
      }

      // warnings 的映射也在 try 内：映射本身出错同样不许抛给宿主（F-1）。
      const mappedWarnings = mapTypletWarnings(warnings);
      return {
        kind: "rendered",
        backend: "typlet",
        version: currentVersion(),
        outputKind: "mathml",
        markup,
        warnings: mappedWarnings,
      };
    } catch (error) {
      // F-1 的字面要求：`render()` 绝不抛。第 1 层 catch 只保证"后端抛出的东西"被接住；
      // 但如果这个值本身是 Proxy / 带抛异常 getter 的对象，`mapBackendError` 内部的属性
      // 读取会**再次**抛出，从而穿透出去。所以收敛动作自身也必须兜一层。
      try {
        return mapBackendError(error);
      } catch {
        return runtimeFailure("backend threw an uninspectable error value");
      }
    }
  }

  return {
    id: "typlet",
    get version(): string {
      return currentVersion();
    },
    outputKinds: Object.freeze(["mathml"] as readonly MathOutputKind[]),
    get loadState(): "idle" | "loading" | "ready" | "failed" {
      return state;
    },
    render,
    preload,
  };
}
