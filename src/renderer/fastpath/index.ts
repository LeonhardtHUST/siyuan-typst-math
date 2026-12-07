/**
 * OPT-FP-01 · 轻量 Typst fast path 的统一入口（`src/renderer/fastpath/`）。
 *
 * 本模块**未接线**：`src/index.ts` 的 `RenderMode` / `resolve_typst` /
 * `createRenderKey` / `TypstCompileResult` 一行未改（架构冻结 §4 与 D5）。这里只提供
 * 纯模块：静态预筛、Typlet MathML 后端、MathML 净化 profile、身份描述。
 *
 * 对外只暴露纯数据与纯函数：不碰 DOM、不写 `window`、不读宿主全局（F-5）。
 */

import { classifySource } from "./classify.ts";
import { createTypletBackend, TYPLET_DECLARED_VERSION, TYPLET_TRANSFER_BYTES_BROTLI } from "./typlet-backend.ts";
import type { TypletBackend, TypletModuleLike } from "./typlet-backend.ts";
import type { LightMathBackend, MathFastPathId, MathOutputKind } from "./types.ts";

export * from "./types.ts";
export { classifySource } from "./classify.ts";
export type {
  MathFastPathClassification,
  MathFastPathSourceKind,
} from "./classify.ts";
export {
  createTypletBackend,
  TYPLET_DECLARED_VERSION,
  TYPLET_PACKAGE_SPECIFIER,
  TYPLET_TRANSFER_BYTES_BROTLI,
} from "./typlet-backend.ts";
export type {
  TypletBackend,
  TypletBackendOptions,
  TypletLoader,
  TypletModuleLike,
  TypletPreloadResult,
  TypletRenderOptionsLike,
  TypletRenderResultLike,
  TypletWarningLike,
} from "./typlet-backend.ts";
export {
  assertMathMlSafeText,
  MATHML_NAMESPACE,
  MATHML_MAX_ATTRIBUTE_VALUE_CHARS,
  MATHML_MAX_ATTRIBUTES_PER_ELEMENT,
  MATHML_MAX_DEPTH,
  MATHML_MAX_INPUT_CHARS,
  MATHML_MAX_NODES,
  MATHML_MAX_OUTPUT_CHARS,
  MathMlSanitizeError,
  mathMlAllowedAnnotationEncodings,
  mathMlAllowedAttributes,
  mathMlAllowedElements,
  mathMlSanitizeMarkerAttribute,
  mathMlSanitizeProfileVersion,
  sanitizeMathMlFragment,
} from "./mathml-sanitizer.ts";
export type {
  MathMlAttributeLike,
  MathMlContainerLike,
  MathMlDocumentLike,
  MathMlNodeLike,
  MathMlSanitizeErrorCode,
  MathMlSanitizeResult,
} from "./mathml-sanitizer.ts";

/**
 * 缓存键身份（架构冻结 §9）：`engineVersion = "typlet@0.2.0"`、`output = "mathml"`。
 *
 * 之所以是**纯数据**且不读取运行时模块：键必须在模块是否加载都一致，并且
 * 「同一 source 在刷新间不得切换引擎」（INV-11）。真正加载到的模块版本可能不同，
 * 那种情况由调用方在 `preload()` 回来后拒绝 fast path，而不是改键。
 */
export type FastPathIdentity = {
  readonly id: MathFastPathId;
  readonly version: string;
  readonly outputKind: MathOutputKind;
  /** `dist/mathml.js` 的 brotli 传输估算（字节），用于体积预算，不参与键。 */
  readonly transferBytesEstimate: number;
};

/** 架构冻结 §3.1 实测：`dist/mathml.js` 240,049 B，brotli 70,427 B。 */
export function describeFastPathIdentity(): FastPathIdentity {
  return {
    id: "typlet",
    version: TYPLET_DECLARED_VERSION,
    outputKind: "mathml",
    transferBytesEstimate: TYPLET_TRANSFER_BYTES_BROTLI,
  };
}

export type LightMathBackendConfig = {
  /**
   * 依赖注入：默认 `() => import("typlet/mathml")`。模块不存在时，
   * `render()` 收敛为 `needs-full-compiler{reason:"unavailable"}`，不会抛异常（F-6）。
   */
  readonly load?: () => Promise<TypletModuleLike>;
};

/**
 * 工厂：目前只有一个后端（`typlet`），保留参数形状以便后续接入第二个轻量后端。
 * 返回类型带 `preload()`，方便调用方在扫描阶段预热、渲染阶段保持同步。
 */
export function createLightMathBackend(config: LightMathBackendConfig = {}): TypletBackend {
  return createTypletBackend(config.load === undefined ? {} : { load: config.load });
}

/** 便于调用方做类型收窄：`LightMathBackend` 的最小断言（不改变运行语义）。 */
export function isLightMathBackend(value: unknown): value is LightMathBackend {
  if (typeof value !== "object" || value === null) return false;
  const candidate = value as Partial<LightMathBackend>;
  return (
    typeof candidate.render === "function" &&
    Array.isArray(candidate.outputKinds) &&
    candidate.outputKinds.includes("mathml")
  );
}

export { classifySource as classifyMathSource };
