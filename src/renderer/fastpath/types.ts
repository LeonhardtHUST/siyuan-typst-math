/**
 * OPT-FP-01 · 契约 A（`docs/engineering/OPT/ARCHITECTURE-FREEZE.md` §5）的公共类型。
 *
 * 本文件的类型字段与冻结契约**逐字段一致**：不得增删字段、不得改字面量集合。
 * 新增的辅助类型一律放在各自模块（classify.ts / typlet-backend.ts /
 * mathml-sanitizer.ts），避免把实现细节污染进公共契约。
 *
 * 本模块纯类型，无运行时代码；不碰 DOM、不写 `window`、不做宿主探测（F-5）。
 */

/** 本轮唯一的轻量 fast path 后端身份。 */
export type MathFastPathId = "typlet";

/** 本轮唯一输出种类；SVG 仍由完整 Worker 产出（D2：不为统一 API 强转）。 */
export type MathOutputKind = "mathml";

/**
 * 后端告警。带警告的成功 ≠ 无警告成功（F-2）：调用方必须把
 * `warnings.length > 0` 的 `rendered` 记为独立输出类别。
 */
export type MathFastPathWarning = {
  readonly kind: "approximation" | "mathml-fallback" | "unsupported-symbol";
  readonly message: string;
};

export type MathFastPathDiagnostic = {
  readonly severity: "error" | "warning" | "info";
  readonly message: string;
  /** 用户源文中的偏移区间；无法定位时为 null，不得编造。 */
  readonly range: { readonly start: number; readonly end: number } | null;
};

/**
 * 四分类：三分类错误 + 一种成功。
 * unsupported/invalid 都要走完整编译器，但记录原因不同；
 * runtime 是轻量后端自身缺陷，必须单独计数。
 */
export type MathFastPathOutcome =
  | {
      readonly kind: "rendered";
      readonly backend: MathFastPathId;
      readonly version: string;
      readonly outputKind: MathOutputKind;
      readonly markup: string;
      readonly warnings: readonly MathFastPathWarning[];
    }
  | {
      readonly kind: "needs-full-compiler";
      readonly reason: "unsupported" | "invalid" | "uncertain" | "unavailable";
      readonly detail: string;
      readonly diagnostics: readonly MathFastPathDiagnostic[];
    }
  | { readonly kind: "failed"; readonly reason: "runtime"; readonly detail: string };

export type RenderQuickMathOptions = {
  readonly displayMode: boolean;
  /** 宿主 TeX 宏不适用于 Typst；保留位以对齐接口（不参与渲染）。 */
  readonly macros?: Readonly<Record<string, string>>;
  readonly signal?: AbortSignal;
};

export interface LightMathBackend {
  readonly id: MathFastPathId;
  readonly version: string;
  readonly outputKinds: readonly MathOutputKind[];
  /** 同步、纯函数、不抛异常；必须把后端异常收敛为 outcome（F-1）。 */
  render(source: string, options: RenderQuickMathOptions): MathFastPathOutcome;
}
