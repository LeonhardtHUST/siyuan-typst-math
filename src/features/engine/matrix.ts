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

/**
 * OPT-ARCH-01：**数学后端**选择层（与上面的完整引擎选择同层，不另建第二套决策系统）。
 *
 * 与 `selectEngine` 的分工：
 * - `selectEngine` 回答"完整编译器该用哪一套 JS/WASM/字体"；
 * - `selectMathBackend` 回答"这条公式该由哪个数学后端画"：TeX 意图下的 KaTeX/Temml，
 *   Typst 意图下的轻量后端（Typlet）或完整 Worker。
 *
 * 三条硬规则：
 *   1. 只在同一 family 内选择——TeX 意图绝不落到 Typst 后端，反之亦然
 *      （fast path 不得自行把 TeX 公式转成 Typst）。
 *   2. 声明顺序优先：多个后端都满足时取第一个（稳定、可预测，与 `selectEngine` 同语义）。
 *   3. 轻量后端不得覆盖 `advanced`/`document`：即使某描述符错误地声明了这两项，
 *      这里也会 fail-closed 跳过它，把高级需求强制交给完整编译器。
 */

/** 数学后端所属的源语言族；对应既有引擎意图（katex/typst）。 */
export type MathBackendFamily = "tex" | "typst";

/** 一条公式对后端提出的特性需求；语义见 `lightBackendForbiddenFeatures`。 */
export type MathFeature =
  | "syntax"
  | "macro"
  | "mhchem"
  | "cjk"
  | "advanced"
  | "document";

/** 后端产出物的种类。MathML 与 SVG 是两种成本结构不同的结果，不能互相冒充。 */
export type MathBackendOutputKind = "html" | "mathml" | "svg";

/** 轻量后端永远不覆盖这两项；它们必须落到完整编译器/宿主。 */
export const lightBackendForbiddenFeatures: readonly MathFeature[] = Object.freeze([
  "advanced",
  "document",
]);

export type MathBackendDescriptor = {
  readonly id: string;
  readonly family: MathBackendFamily;
  /** 该后端**能正确解释**的特性；空数组表示什么都不支持。 */
  readonly features: readonly MathFeature[];
  readonly outputs: readonly MathBackendOutputKind[];
  /** 仅用于展示与审计，**不参与比较**（与 ADR-009 一致）。 */
  readonly version: string;
  /** light = 不初始化完整 WASM；full = 需要 Worker 编译器。 */
  readonly weight: "light" | "full";
};

export type MathBackendSelection =
  | { readonly ok: true; readonly backend: MathBackendDescriptor }
  | {
      readonly ok: false;
      readonly reason: "no-backend" | "unsupported-features";
      /** 最能解释失败原因的缺失特性集合；`no-backend` 时是全部需求。 */
      readonly missing: readonly MathFeature[];
    };

const isCoveredByLightBackend = (required: readonly MathFeature[]): boolean =>
  !required.some((feature) => lightBackendForbiddenFeatures.includes(feature));

export const selectMathBackend = (
  intent: MathBackendFamily,
  required: readonly MathFeature[],
  backends: readonly MathBackendDescriptor[],
): MathBackendSelection => {
  const wanted = [...new Set(required)];
  const sameFamily = backends.filter((backend) => backend.family === intent);
  if (sameFamily.length === 0) {
    return { ok: false, reason: "no-backend", missing: wanted };
  }
  const allowLight = isCoveredByLightBackend(wanted);
  let bestMissing: MathFeature[] | null = null;
  for (const backend of sameFamily) {
    if (backend.weight === "light" && !allowLight) {
      // fail-closed：不信任描述符自称的 advanced/document 能力。
      continue;
    }
    const available = new Set(backend.features);
    const missing = wanted.filter((feature) => !available.has(feature));
    if (missing.length === 0) return { ok: true, backend };
    if (bestMissing === null || missing.length < bestMissing.length) bestMissing = missing;
  }
  // 同族都只剩 light 且需求含 advanced/document 时，也要给出可解释的缺失项。
  if (bestMissing === null) {
    return { ok: false, reason: "unsupported-features", missing: wanted };
  }
  return { ok: false, reason: "unsupported-features", missing: bestMissing };
};

/**
 * 审计用：把后端的能力面并排展示（不比较版本、不排序）。
 * 只输出声明值，不做任何"哪个更好"的推断。
 */
export const describeMathBackendMatrix = (
  backends: readonly MathBackendDescriptor[],
): readonly {
  readonly id: string;
  readonly family: MathBackendFamily;
  readonly weight: "light" | "full";
  readonly version: string;
  readonly features: readonly MathFeature[];
  readonly outputs: readonly MathBackendOutputKind[];
}[] =>
  backends.map((backend) => ({
    id: backend.id,
    family: backend.family,
    weight: backend.weight,
    version: backend.version,
    features: [...backend.features],
    outputs: [...backend.outputs],
  }));
