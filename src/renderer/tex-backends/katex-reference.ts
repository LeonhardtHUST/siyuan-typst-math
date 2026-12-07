/**
 * OPT-TEX-01 · KaTeX **对照实现**（契约 B / `ARCHITECTURE-FREEZE.md` §6 T-3）。
 *
 * ⚠️ 仅测试/对照用：**生产 KaTeX 仍由宿主 `mathRender` 负责，本实现不参与生产路由。**
 * 它的存在只为给 Temml 提供"同接口、同请求、同预算"的对照臂（差分评估用），
 * 以及给契约测试一个真实的第二实现。任何生产路径都不得调用它：
 * - 它不加载宿主 `katex.css`，与宿主渲染的可见结果本就不同；
 * - 它是独立 vendored 副本，版本与宿主自带 KaTeX 无关联（宿主版本由宿主决定）；
 * - 宿主已有 `host.katex`（唯一合法读取点：`src/features/formula-export/native-katex-export.ts`，
 *   带 `assertCurrent` 身份断言），本模块**不读、不写**任何宿主 KaTeX 句柄（T-1）。
 *
 * 与 Temml 后端的刻意差异：
 * - 原生输出是 `html`（宿主基线口径：思源 v3.8.12 Protyle 显式传 `output:"html"`），
 *   请求 `mathml` 时按 KaTeX 能力允许（返回 `<span class="katex">…<math>` 包装）；
 * - `throwOnError` 同样强制 `true`（KaTeX 默认也是 true，这里只做显式化）；
 * - `trust` 强制 `false`（`\href`/`\includegraphics` 由宿主决定，样板实现不开口子）。
 */

import type {
  TexBackend,
  TexBackendLoadState,
  TexBackendOutcome,
  TexMhchemSupport,
  TexModuleLoader,
  TexOutputKind,
  TexRenderOptions,
} from "./types.ts";
import {
  copyMacros,
  errorMessage,
  errorRange,
  isEngineParseError,
  normalizeMaxSourceLength,
  pickModuleFunction,
  pickModuleString,
} from "./support.ts";

/** 对照臂的声明基线（SA-06 / BENCH-BASELINE 记录的宿主自带版本）。 */
export const KATEX_REFERENCE_VERSION = "0.19.0";

/**
 * 默认加载器：同样用变量间接 + `@vite-ignore`。
 * 仓库里**没有** `node_modules/katex`（`BENCH-BASELINE.md:67` 明确记录），
 * 字面量 specifier 会让生产构建失败；未注入 loader 时本后端恒为 `unavailable`。
 */
const KATEX_SPECIFIER = "katex";

const defaultLoadKatex: TexModuleLoader = () => import(/* @vite-ignore */ KATEX_SPECIFIER);

const MHCEMM_PROBE_SOURCE = "\\ce{H2O}";
const MHCEMM_SOURCE = /\\(?:ce|pu)(?![A-Za-z])/;
const HTML_MARKUP = /<span[^>]*class="katex/;
const MATH_MARKUP = /<math[\s>]/;

const MAX_EXPAND = 1_000;
const MAX_SIZE_EM = 20;

export type KatexRenderOptions = {
  readonly displayMode: boolean;
  readonly macros: Record<string, string>;
  readonly output: TexOutputKind;
  readonly throwOnError: true;
  readonly trust: false;
  readonly strict: boolean;
  readonly maxExpand: number;
  readonly maxSize: number;
};

export type KatexLike = {
  readonly version?: string;
  readonly renderToString: (expression: string, options?: KatexRenderOptions) => string;
};

/**
 * `load` 注入点的推荐类型：`() => Promise<KatexLike>`。
 * 实际接受更宽的 `TexModuleLoader`（`() => Promise<unknown>`），加载时做结构校验。
 */
export type KatexModuleLoader = () => Promise<KatexLike>;

export type KatexReferenceOptions = {
  readonly load?: TexModuleLoader;
  /**
   * mhchem 加载器注入点（可选）。KaTeX 的 `katex/contrib/mhchem` 是**可 import 的模块**
   * （BENCH-BASELINE 用它跑通 `\ce`），但它会在模块作用域注册宏、改变同一实例的解析行为，
   * 属于"给对照臂加能力"，默认不挂；需要 `\ce` 对照时由测试显式注入。
   */
  readonly loadMhchem?: TexModuleLoader;
  readonly maxSourceLength?: number;
};

type LoadedKatex = {
  readonly renderToString: (expression: string, options: KatexRenderOptions) => unknown;
  readonly version: string;
  readonly mhchem: TexMhchemSupport;
};

type LoadResult =
  | { readonly kind: "loaded"; readonly module: LoadedKatex }
  | { readonly kind: "unavailable"; readonly detail: string };

const engineOptions = (overrides: Partial<KatexRenderOptions> = {}): KatexRenderOptions => ({
  displayMode: false,
  macros: Object.create(null) as Record<string, string>,
  output: "html",
  throwOnError: true,
  trust: false,
  strict: false,
  maxExpand: MAX_EXPAND,
  maxSize: MAX_SIZE_EM,
  ...overrides,
});

const resolveMhchem = async (
  renderToString: LoadedKatex["renderToString"],
  loadMhchem: TexModuleLoader | undefined,
): Promise<TexMhchemSupport> => {
  const probe = (): boolean => {
    try {
      const markup = renderToString(MHCEMM_PROBE_SOURCE, engineOptions());
      return typeof markup === "string" && HTML_MARKUP.test(markup);
    } catch {
      return false;
    }
  };
  if (probe()) return { available: true, source: "bundled" };
  if (loadMhchem === undefined) {
    return {
      available: false,
      reason:
        "katex-mhchem-unavailable: 裸 KaTeX 不含 \\ce；宿主通过独立脚本注册" +
        "（native-katex-export.ts:8-11 的 protyleKatexMhchemScript），对照臂默认不加载",
    };
  }
  try {
    await loadMhchem();
  } catch (error) {
    return { available: false, reason: `katex-mhchem-contrib-failed: ${errorMessage(error)}` };
  }
  if (probe()) return { available: true, source: "contrib" };
  return { available: false, reason: "katex-mhchem-contrib-noop: loadMhchem 成功但 \\ce 探测仍失败" };
};

/**
 * 创建 KaTeX 对照后端。**不参与生产路由**（见文件头）。
 * 无注入 loader 时只能得到 `unavailable`——仓库没有 katex 依赖，这是预期状态。
 */
export const createKatexReferenceBackend = (options: KatexReferenceOptions = {}): TexBackend => {
  const maxSourceLength = normalizeMaxSourceLength(options.maxSourceLength);
  let loaded: LoadedKatex | null = null;
  let failure: string | null = null;
  let pending: Promise<TexBackendLoadState> | null = null;

  const loadedState = (module: LoadedKatex): TexBackendLoadState => ({
    kind: "loaded",
    backend: "katex",
    version: module.version,
    mhchem: module.mhchem,
  });
  const unavailableState = (detail: string): TexBackendLoadState => ({
    kind: "unavailable",
    backend: "katex",
    detail,
  });

  const performLoad = async (): Promise<LoadResult> => {
    let raw: unknown;
    try {
      raw = await (options.load ?? defaultLoadKatex)();
    } catch (error) {
      return { kind: "unavailable", detail: `katex-load-failed: ${errorMessage(error)}` };
    }
    const renderToString = pickModuleFunction(raw, "renderToString");
    if (renderToString === null) {
      return {
        kind: "unavailable",
        detail: "katex-shape-invalid: 模块没有可调用的 renderToString",
      };
    }
    const module: LoadedKatex = {
      renderToString: (expression, renderOptions) => renderToString(expression, renderOptions),
      version: pickModuleString(raw, "version") ?? "unknown",
      mhchem: { available: false, reason: "katex-mhchem-unprobed" },
    };
    const mhchem = await resolveMhchem(module.renderToString, options.loadMhchem);
    return { kind: "loaded", module: { ...module, mhchem } };
  };

  const load = (): Promise<TexBackendLoadState> => {
    if (loaded !== null) return Promise.resolve(loadedState(loaded));
    if (failure !== null) return Promise.resolve(unavailableState(failure));
    if (pending !== null) return pending;
    pending = performLoad()
      .then((result) => {
        if (result.kind === "loaded") {
          loaded = result.module;
          return loadedState(result.module);
        }
        failure = result.detail;
        return unavailableState(result.detail);
      })
      .catch((error: unknown) => {
        failure = `katex-load-failed: ${errorMessage(error)}`;
        return unavailableState(failure);
      })
      .then((state) => {
        pending = null;
        return state;
      });
    return pending;
  };

  const invalidOutcome = (detail: string): TexBackendOutcome => ({
    kind: "invalid",
    detail,
    diagnostics: [{ severity: "error", message: detail, range: null }],
  });

  const invalidFromError = (error: unknown, sourceLength: number): TexBackendOutcome => {
    const message = errorMessage(error);
    const prefix = isEngineParseError(error) ? "katex-parse" : "katex-runtime";
    return {
      kind: "invalid",
      detail: `${prefix}: ${message}`,
      diagnostics: [{ severity: "error", message, range: errorRange(error, sourceLength) }],
    };
  };

  const render = (source: string, renderOptions: TexRenderOptions): TexBackendOutcome => {
    if (typeof source !== "string") return invalidOutcome("katex-source-not-string: 源必须是字符串");
    if (source.length > maxSourceLength) {
      return invalidOutcome(
        `katex-source-too-large: 源文 ${source.length} 字符超过预算 ${maxSourceLength}`,
      );
    }
    const requestedOutput: TexOutputKind = renderOptions.output ?? "html";
    if (loaded === null) {
      return {
        kind: "unavailable",
        backend: "katex",
        detail:
          failure !== null
            ? `katex-unavailable: ${failure}`
            : "katex-not-loaded: 调用 backend.load() 之前不渲染（仓库无 katex 依赖，只作对照）",
      };
    }
    const mhchem = loaded.mhchem;
    if (mhchem.available !== true && MHCEMM_SOURCE.test(source)) {
      return { kind: "unavailable", backend: "katex", detail: `katex-mhchem-unavailable: ${mhchem.reason}` };
    }
    const copied = copyMacros(renderOptions.macros);
    let markup: unknown;
    try {
      markup = loaded.renderToString(
        source,
        engineOptions({
          displayMode: renderOptions.displayMode === true,
          strict: renderOptions.strict === true,
          macros: copied.macros,
          output: requestedOutput,
        }),
      );
    } catch (error) {
      return invalidFromError(error, source.length);
    }
    const expected = requestedOutput === "html" ? HTML_MARKUP : MATH_MARKUP;
    if (typeof markup !== "string" || !expected.test(markup)) {
      return invalidOutcome(
        `katex-no-markup: renderToString 未返回期望的 ${requestedOutput} 标记（拒绝把未知产物交给调用方）`,
      );
    }
    return {
      kind: "rendered",
      backend: "katex",
      version: loaded.version,
      output: requestedOutput,
      markup,
      diagnostics: copied.diagnostics,
    };
  };

  return Object.freeze({ id: "katex" as const, output: "html" as const, load, render });
};
