/**
 * OPT-TEX-01 · 契约 B（`docs/engineering/OPT/ARCHITECTURE-FREEZE.md` §6）的公共类型。
 *
 * 本文件的类型字段与冻结契约**逐字段一致**：不得增删字段、不得改字面量集合。
 * 诊断类型直接复用契约 A（§5）的 `MathFastPathDiagnostic`——§6 明确要求
 * `diagnostics: readonly MathFastPathDiagnostic[]`，两侧必须是同一形状，
 * 否则接线（OPT-INT-01）时调用方要写两套映射。
 *
 * 本模块纯类型，无运行时代码；不碰 DOM、不写 `window`、不做宿主探测（T-1/T-2）。
 */

import type { MathFastPathDiagnostic } from "../fastpath/types.ts";

/** 本轮只有两个 TeX 后端身份；默认仍是宿主 KaTeX（D3）。 */
export type TexBackendId = "katex" | "temml";

/** TeX 后端的输出种类。Temml 只产出 `mathml`；KaTeX 两种都能产出。 */
export type TexOutputKind = "html" | "mathml";

/** 与契约 A 同形（§6 直接复用），不新增字段。 */
export type TexDiagnostic = MathFastPathDiagnostic;

/**
 * 三态结果（§6 冻结）。语义边界：
 * - `rendered`  → 已产出 markup 字符串；`diagnostics` 只放 warning/info（宏被裁剪等）；
 * - `unavailable` → 后端不可用（模块缺失、加载失败、能力缺失），**不是**源文错误；
 * - `invalid`   → 请求或源文无法渲染（解析错误、预算超限、输出种类与后端能力不符）。
 *
 * 三个分支互斥：`rendered` 才有 `markup`/`version`/`output`，另两个只有
 * `detail`（+ 诊断），调用方必须按 `kind` 收窄，不能读未收窄的字段（T-4 的反向约束：
 * 不得把加载失败伪装成 `invalid`，也不得把解析失败伪装成 `unavailable`）。
 */
export type TexBackendOutcome =
  | {
      readonly kind: "rendered";
      readonly backend: TexBackendId;
      readonly version: string;
      readonly output: TexOutputKind;
      readonly markup: string;
      readonly diagnostics: readonly TexDiagnostic[];
    }
  | { readonly kind: "unavailable"; readonly backend: TexBackendId; readonly detail: string }
  | { readonly kind: "invalid"; readonly detail: string; readonly diagnostics: readonly TexDiagnostic[] };

/**
 * 渲染请求。字段名由任务书 §6 冻结：
 * - `displayMode` 必填（行内/块级），后端原样传给引擎，不做推断；
 * - `macros`: 用户/宿主宏，**只读**输入；后端必须复制后再交给引擎（Temml 与 KaTeX
 *   都会就地改写入参：删保留键、`setPrototypeOf(null)`、`\gdef` 回写），
 *   直接透传会把宿主宏对象改脏并让 `\gdef` 跨公式泄漏；
 * - `output`: 期望输出种类，缺省 = 后端原生输出（Temml 原生 mathml，KaTeX 原生 html）。
 *   Temml 只有 MathML，请求 `html` 时返回 `invalid` 而不是把 MathML 冒充成 HTML
 *   ——T-2 要求 HTML 走宿主既有 KaTeX 净化路径、MathML 走 §7 profile，两者不可互换；
 * - `strict`: 引擎的 strict 开关，缺省 `false`。Temml 自身默认就是 `false`；
 *   KaTeX 的默认值是字符串 `"warn"`，这里归一为 `false` 以免插件把
 *   "LaTeX-incompatible input" 之类告警刷进宿主控制台——语义不受影响（只影响告警行为）。
 */
export type TexRenderOptions = {
  readonly displayMode: boolean;
  readonly macros?: Readonly<Record<string, string>>;
  readonly output?: TexOutputKind;
  readonly strict?: boolean;
};

/**
 * mhchem（`\ce` / `\pu`）能力状态。不得"假装支持"：不可用时调用方必须看到原因，
 * 且后端对 `\ce` 源文返回 `unavailable` 而不是渲染出一个缺字形的结果。
 */
export type TexMhchemSupport =
  | { readonly available: true; readonly source: "bundled" | "contrib" }
  | { readonly available: false; readonly reason: string };

/**
 * 加载状态。`load()` 必须幂等且永不 reject（T-4：加载异常不得抛给宿主）。
 * 已加载时一并给出探得的 mhchem 能力与真实版本号。
 */
export type TexBackendLoadState =
  | {
      readonly kind: "loaded";
      readonly backend: TexBackendId;
      readonly version: string;
      readonly mhchem: TexMhchemSupport;
    }
  | { readonly kind: "unavailable"; readonly backend: TexBackendId; readonly detail: string };

/**
 * 模块加载器注入点。推荐传 `() => import("temml")`；声明为 `Promise<unknown>`
 * 是因为动态 import 的返回在运行时仍是 `unknown`——后端必须做结构校验，
 * 不能靠类型断言信任模块形状。
 */
export type TexModuleLoader = () => Promise<unknown>;

/** 后端实例接口（契约 B §6 未冻结此形状，此处是本模块给接线方的最小接口）。 */
export interface TexBackend {
  readonly id: TexBackendId;
  /** 原生输出种类，不随请求变化。 */
  readonly output: TexOutputKind;
  /** 幂等、永不 reject；未加载时不渲染也不抛。 */
  load(): Promise<TexBackendLoadState>;
  /** 同步、不抛异常；未加载时一律 `unavailable`（契约测试钉死）。 */
  render(source: string, options: TexRenderOptions): TexBackendOutcome;
}

/**
 * 后端身份描述（`ARCHITECTURE-FREEZE.md` §2 版本体系 + §9 缓存键口径）。
 * 必须是纯数据：可 JSON 序列化、可 deepEqual、不含函数/闭包/宿主句柄。
 * `version` 是**声明基线**（vendored/对照版本），运行时真实版本以
 * `rendered.version` 为准；两者不一致时调用方应以运行时版本记账。
 */
export type TexBackendIdentity = {
  readonly id: TexBackendId;
  readonly version: string;
  /** 原生输出种类；§9 的缓存键 `output` token 由接线任务决定，本字段只描述实际产物。 */
  readonly output: TexOutputKind;
  /**
   * 相对"宿主已自带 KaTeX"的**净增** brotli 传输字节（仅 JS 主体）。
   * KaTeX 对照实现为 0（宿主已有）；Temml 为 93,250（`dist/temml.mjs` brotli）。
   * CSS/字体不计入本字段，见 `docs/engineering/OPT/reports/TEMML-EVALUATION.md` §3。
   */
  readonly extraTransferBytes: number;
};
