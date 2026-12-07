/**
 * OPT-TEX-01 · Temml 隔离适配（契约 B / `ARCHITECTURE-FREEZE.md` §6）。
 *
 * 定位（D3 冻结）：**实验后端，不进默认、不接线**。本模块只把 Temml 包成一个
 * 与 KaTeX 同接口的纯函数后端，供评估与对照使用；生产 TeX 渲染仍由宿主
 * `mathRender`（KaTeX）负责。
 *
 * 铁律（T-1/T-2，SA-06）：
 * - 不读写宿主 KaTeX 全局、不猴补丁原型、不改第三方插件状态；
 * - 不改任何全局、不碰 DOM（`renderToString` 是纯字符串函数，Node 下实测可跑）；
 * - 只返回 markup 字符串，净化由调用方负责（MathML 走 §7 profile）。
 *
 * 失败一律收敛为 outcome（T-4）：加载失败 → `unavailable`；解析/引擎异常 →
 * `invalid`；`render()` 永不抛异常。
 */

import type {
  TexBackend,
  TexBackendLoadState,
  TexBackendOutcome,
  TexMhchemSupport,
  TexModuleLoader,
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

/** Temml 的声明基线（`ARCHITECTURE-FREEZE.md` §3.1 实测版本，MIT）。 */
export const TEMML_BASELINE_VERSION = "0.14.0";

/**
 * 默认加载器。为什么用常量间接而不是字面量 `import("temml")`：
 * `temml` **未**进 `package.json`（§12 未决项 1：是否引入运行时依赖需用户确认），
 * 字面量 specifier 会让生产构建在解析期直接失败，违反"绝不让构建失败"；
 * `@vite-ignore` + 变量则把解析推迟到运行时，模块缺失时由 `load()` 收敛成
 * `unavailable`。接线时若决定引入依赖，改成字面量即可获得打包内联。
 */
const TEMML_SPECIFIER = "temml";

const defaultLoadTemml: TexModuleLoader = () => import(/* @vite-ignore */ TEMML_SPECIFIER);

/** mhchem 能力探测源：只要引擎认识 `\ce`，就会产出 MathML。 */
const MHCEMM_PROBE_SOURCE = "\\ce{H2O}";
/** 判定源文是否用到 mhchem 命令（`\ce`/`\pu` 后面不能再接字母）。 */
const MHCEMM_SOURCE = /\\(?:ce|pu)(?![A-Za-z])/;
/** MathML 标记判定：Temml 的 `renderToString` 只应产出 `<math …>`。 */
const MATH_MARKUP = /<math[\s>]/;

/** 与宿主 KaTeX 路径同口径的资源预算（防宏无限展开 / 超大 `\rule`）。 */
const MAX_EXPAND = 1_000;
/**
 * Temml 的 `maxSize` 是 `[em 上限, pt 上限]` 二元组（KaTeX 是单值 em）。
 * 20 em 与宿主导出 `maxSize:20` 同口径；pt 上限按 20 em 粗算兜底绝对单位。
 */
const MAX_SIZE_EM = 20;
const MAX_SIZE_PT = 1_440;

export type TemmlRenderOptions = {
  readonly displayMode: boolean;
  readonly macros: Record<string, string>;
  readonly annotate: boolean;
  readonly leqno: boolean;
  readonly wrap: "none";
  readonly xml: boolean;
  readonly colorIsTextColor: boolean;
  /** 强制 true：默认 false 时 Temml 会把错误渲染成 `<span class="temml-error">`，
   *  那是"假成功"——必须让解析失败抛出来才能映射到 `invalid`。 */
  readonly throwOnError: true;
  /** 强制 false：`trust:true` 时 `\includegraphics` 会输出原始 `<img src>`，
   *  等于在 markup 里开一个内容注入口；本后端不给调用方开这道门。 */
  readonly trust: false;
  readonly strict: boolean;
  readonly maxExpand: number;
  readonly maxSize: readonly [number, number];
};

/** Temml 模块的最小结构约定（只用这些成员，别的入口一概不碰）。 */
export type TemmlLike = {
  readonly version?: string;
  readonly renderToString: (expression: string, options?: TemmlRenderOptions) => string;
};

/**
 * `load` 注入点的推荐类型：`() => Promise<TemmlLike>`。
 * 后端实际接受的类型是更宽的 `TexModuleLoader`（`() => Promise<unknown>`，
 * 协变兼容），因为动态 import 的返回值在运行时仍是 unknown，加载时必须做结构校验。
 */
export type TemmlModuleLoader = () => Promise<TemmlLike>;

export type TemmlBackendOptions = {
  /**
   * 模块加载器；缺省为 `() => import("temml")`（变量间接 + `@vite-ignore`，见上）。
   * 推荐传 `TemmlModuleLoader`；返回值仍会在加载时做结构校验，
   * `{ default: Temml }` 命名空间与裸对象都接受。
   */
  readonly load?: TexModuleLoader;
  /**
   * mhchem contrib 加载器（可选）。**默认不挂**：`temml/contrib/mhchem/mhchem.js`
   * 是浏览器脚本，顶层直接引用全局 `temml`（`temml.__defineMacro(…)`），
   * `import()` 实测抛 `ReferenceError: temml is not defined`；唯一"修法"是先写全局，
   * 而 T-1 禁止改全局。0.14.0 的 `dist/temml.mjs` 已把 mhchem 打进主体
   * （`defineMacro("\\ce", …)`，实测 `\ce{H2O}` 直接可用），所以默认路径是
   * **能力探测**而不是 contrib 加载；注入点留给未来真的提供 ESM contrib 的版本。
   */
  readonly loadMhchem?: TexModuleLoader;
  /** 源文长度预算，缺省 32,768（与宿主 `readExportMacros`/导出路径同口径）。 */
  readonly maxSourceLength?: number;
};

type LoadedTemml = {
  readonly renderToString: (expression: string, options: TemmlRenderOptions) => unknown;
  readonly version: string;
  readonly mhchem: TexMhchemSupport;
};

type LoadResult =
  | { readonly kind: "loaded"; readonly module: LoadedTemml }
  | { readonly kind: "unavailable"; readonly detail: string };

/** 引擎选项的唯一构造点：安全默认值集中在这里，调用点只覆盖三个用户可见项。 */
const engineOptions = (overrides: Partial<TemmlRenderOptions> = {}): TemmlRenderOptions => {
  const base: TemmlRenderOptions = {
    displayMode: false,
    macros: Object.create(null) as Record<string, string>,
    annotate: false,
    leqno: false,
    wrap: "none",
    xml: false,
    colorIsTextColor: false,
    throwOnError: true,
    trust: false,
    strict: false,
    maxExpand: MAX_EXPAND,
    maxSize: [MAX_SIZE_EM, MAX_SIZE_PT],
  };
  return { ...base, ...overrides };
};

/**
 * 加载后探一次 mhchem。顺序：先探"主体是否内建"（0.14.0 实测内建），
 * 再按需走注入的 contrib 加载器，最后如实报告"不可用 + 原因"。
 * 任何一步抛异常都不外泄，只降级成原因文本。
 */
const resolveMhchem = async (
  renderToString: LoadedTemml["renderToString"],
  loadMhchem: TexModuleLoader | undefined,
): Promise<TexMhchemSupport> => {
  const probe = (): boolean => {
    try {
      const markup = renderToString(MHCEMM_PROBE_SOURCE, engineOptions());
      return typeof markup === "string" && MATH_MARKUP.test(markup);
    } catch {
      return false;
    }
  };
  if (probe()) return { available: true, source: "bundled" };
  if (loadMhchem === undefined) {
    return {
      available: false,
      reason:
        "temml-mhchem-unavailable: 主体未内建 \\ce，且未注入 loadMhchem" +
        "（contrib/mhchem 是依赖全局 temml 的浏览器脚本，显式 import 会 ReferenceError，见模块注释）",
    };
  }
  try {
    await loadMhchem();
  } catch (error) {
    return { available: false, reason: `temml-mhchem-contrib-failed: ${errorMessage(error)}` };
  }
  if (probe()) return { available: true, source: "contrib" };
  return {
    available: false,
    reason: "temml-mhchem-contrib-noop: loadMhchem 返回成功但 \\ce 探测仍失败，不视为支持",
  };
};

/**
 * 创建 Temml 后端。构造本身零副作用：不加载模块、不探测、不做 I/O。
 * 未 `load()` 前调用 `render()` 一律得到 `unavailable`（契约测试钉死）。
 */
export const createTemmlBackend = (options: TemmlBackendOptions = {}): TexBackend => {
  const maxSourceLength = normalizeMaxSourceLength(options.maxSourceLength);
  let loaded: LoadedTemml | null = null;
  let failure: string | null = null;
  let pending: Promise<TexBackendLoadState> | null = null;

  const loadedState = (module: LoadedTemml): TexBackendLoadState => ({
    kind: "loaded",
    backend: "temml",
    version: module.version,
    mhchem: module.mhchem,
  });
  const unavailableState = (detail: string): TexBackendLoadState => ({
    kind: "unavailable",
    backend: "temml",
    detail,
  });

  const performLoad = async (): Promise<LoadResult> => {
    let raw: unknown;
    try {
      raw = await (options.load ?? defaultLoadTemml)();
    } catch (error) {
      return { kind: "unavailable", detail: `temml-load-failed: ${errorMessage(error)}` };
    }
    const renderToString = pickModuleFunction(raw, "renderToString");
    if (renderToString === null) {
      return {
        kind: "unavailable",
        detail: "temml-shape-invalid: 模块没有可调用的 renderToString（拒绝猜测其它入口）",
      };
    }
    const module: LoadedTemml = {
      renderToString: (expression, renderOptions) => renderToString(expression, renderOptions),
      version: pickModuleString(raw, "version") ?? "unknown",
      mhchem: { available: false, reason: "temml-mhchem-unprobed" },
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
      // performLoad 已自行兜住所有异常；这一层只防"未来改动忘了兜底"，
      // 保证 load() 永不 reject（T-4）。
      .catch((error: unknown) => {
        failure = `temml-load-failed: ${errorMessage(error)}`;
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
    const prefix = isEngineParseError(error) ? "temml-parse" : "temml-runtime";
    return {
      kind: "invalid",
      detail: `${prefix}: ${message}`,
      diagnostics: [{ severity: "error", message, range: errorRange(error, sourceLength) }],
    };
  };

  const render = (source: string, renderOptions: TexRenderOptions): TexBackendOutcome => {
    if (typeof source !== "string") return invalidOutcome("temml-source-not-string: 源必须是字符串");
    if (source.length > maxSourceLength) {
      return invalidOutcome(
        `temml-source-too-large: 源文 ${source.length} 字符超过预算 ${maxSourceLength}（不做静默截断）`,
      );
    }
    const requestedOutput = renderOptions.output ?? "mathml";
    if (requestedOutput !== "mathml") {
      // 不把 MathML 冒充成 HTML：T-2 要求 HTML 走宿主 KaTeX 净化路径、MathML 走 §7 profile。
      return invalidOutcome(
        'temml-output-mismatch: Temml 只产出 MathML，拒绝 output:"html"（后端能力与请求不符）',
      );
    }
    if (loaded === null) {
      return {
        kind: "unavailable",
        backend: "temml",
        detail:
          failure !== null
            ? `temml-unavailable: ${failure}`
            : "temml-not-loaded: 调用 backend.load() 之前不渲染（模块未进依赖，D3/§12）",
      };
    }
    const mhchem = loaded.mhchem;
    if (mhchem.available !== true && MHCEMM_SOURCE.test(source)) {
      return { kind: "unavailable", backend: "temml", detail: `temml-mhchem-unavailable: ${mhchem.reason}` };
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
        }),
      );
    } catch (error) {
      return invalidFromError(error, source.length);
    }
    if (typeof markup !== "string" || !MATH_MARKUP.test(markup)) {
      return invalidOutcome(
        "temml-no-markup: renderToString 未返回 MathML 标记（拒绝把未知产物交给调用方）",
      );
    }
    return {
      kind: "rendered",
      backend: "temml",
      version: loaded.version,
      output: "mathml",
      markup,
      diagnostics: copied.diagnostics,
    };
  };

  return Object.freeze({ id: "temml" as const, output: "mathml" as const, load, render });
};
