/**
 * E3-08 引擎特性矩阵与**有条件升级**的判定层。
 *
 * 三条验收要求在这里落地：
 *   1. 「不比较 typst.ts 与 Typst 不同组件版本号」→ 选择只看**特性需求**（syntax/macro/package/font/multipage/export），
 *      任何地方都不把 typst.ts 的版本与 Typst 编译器版本拿来做排序或大小比较；
 *   2. 「用固定语法/宏包/字体/多页/导出特性选择引擎」→ `selectEngine` 用特性集合匹配引擎能力；
 *   3. 「JS/WASM/字体原子配套且可回退，旧公式黄金集通过」→ `planUpgrade` 校验三者来自同一套件，并给出回退目标与黄金集门禁。
 */

export type EngineFeature =
  | "syntax"
  | "macro"
  | "package"
  | "font"
  | "multipage"
  | "export";

export type EngineDescriptor = {
  readonly id: string;
  /** 该引擎支持的**特性**；空数组表示什么都不支持。 */
  readonly features: readonly EngineFeature[];
  /** 组件版本：仅用于展示与审计，**不参与比较**。 */
  readonly components: {
    readonly sdk: string;
    readonly compiler: string;
    readonly fonts: string;
  };
};

export type EngineSelection =
  | { readonly ok: true; readonly engine: EngineDescriptor }
  | { readonly ok: false; readonly reason: "no-engine" | "missing-features"; readonly missing: readonly EngineFeature[] };

/**
 * 按特性需求选择引擎：要求被**完全覆盖**才算可用；多个可用时取声明顺序第一个（稳定、可预测）。
 * 注意：这里**没有**任何版本号比较——版本只作展示。
 */
export const selectEngine = (
  required: readonly EngineFeature[],
  engines: readonly EngineDescriptor[],
): EngineSelection => {
  const wanted = [...new Set(required)];
  let bestMissing: EngineFeature[] | null = null;
  for (const engine of engines) {
    const available = new Set(engine.features);
    const missing = wanted.filter((feature) => !available.has(feature));
    if (missing.length === 0) return { ok: true, engine };
    if (bestMissing === null || missing.length < bestMissing.length) bestMissing = missing;
  }
  if (engines.length === 0) return { ok: false, reason: "no-engine", missing: wanted };
  return { ok: false, reason: "missing-features", missing: bestMissing ?? wanted };
};

export type UpgradeBundle = {
  readonly target: EngineDescriptor;
  /** 升级后要一起换掉的 JS/WASM/字体来源标识（三者必须来自同一套件）。 */
  readonly jsSource: string;
  readonly wasmSource: string;
  readonly fontsSource: string;
  /** 回退目标（当前在用的引擎）；缺失时不得升级。 */
  readonly rollback: EngineDescriptor | null;
  /** 旧公式黄金集是否已通过。 */
  readonly goldenSetPassed: boolean;
};

export type UpgradeDecision =
  | { readonly ok: true; readonly target: EngineDescriptor; readonly rollback: EngineDescriptor }
  | {
      readonly ok: false;
      readonly reason: "not-atomic" | "no-rollback" | "golden-set-failed" | "missing-feature";
      readonly detail: string;
    };

/**
 * 有条件升级：三件事同时成立才允许升级——原子配套（同一套件）、有回退目标、黄金集通过。
 * 另外目标引擎必须覆盖当前引擎的全部特性（升级不能"丢能力"）。
 */
export const planUpgrade = (bundle: UpgradeBundle, currentFeatures: readonly EngineFeature[]): UpgradeDecision => {
  const sources = [bundle.jsSource, bundle.wasmSource, bundle.fontsSource].map((value) => value.trim());
  if (sources.some((value) => value.length === 0)) {
    return { ok: false, reason: "not-atomic", detail: "JS/WASM/字体来源必须都给出，缺一不可" };
  }
  if (new Set(sources).size !== 1) {
    return {
      ok: false,
      reason: "not-atomic",
      detail: `JS/WASM/字体必须来自同一套件，当前分别为 ${sources.join(" / ")}`,
    };
  }
  if (bundle.rollback === null) {
    return { ok: false, reason: "no-rollback", detail: "没有回退目标：不允许升级" };
  }
  if (bundle.goldenSetPassed !== true) {
    return { ok: false, reason: "golden-set-failed", detail: "旧公式黄金集未通过：不允许升级" };
  }
  const targetFeatures = new Set(bundle.target.features);
  const lost = currentFeatures.filter((feature) => !targetFeatures.has(feature));
  if (lost.length > 0) {
    return { ok: false, reason: "missing-feature", detail: `目标引擎缺少当前能力：${lost.join("、")}` };
  }
  return { ok: true, target: bundle.target, rollback: bundle.rollback };
};

/**
 * 审计用：把两个引擎的组件版本并排展示（不比较、不排序）。
 * 存在的意义就是让人看到"它们是不同组件"，从而不去比较。
 */
export const describeComponentMatrix = (
  engines: readonly EngineDescriptor[],
): readonly { readonly id: string; readonly sdk: string; readonly compiler: string; readonly fonts: string }[] =>
  engines.map((engine) => ({
    id: engine.id,
    sdk: engine.components.sdk,
    compiler: engine.components.compiler,
    fonts: engine.components.fonts,
  }));
