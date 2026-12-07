# OPT-ARCH-01 架构决策与公共契约冻结（Wave 1 前置）

> 计划：`TYM-2026-11` · 任务：`OPT-ARCH-01` · 基线：`3acdf71c4da63e0a830a38610bef6c6aeacda4a8`（`main`，工作树 clean）
> 关联：[EXECUTION_STATE](../EXECUTION_STATE.md) · [SA-06 宿主与安全审计](audit/HOST-SECURITY-AUDIT.md) · [候选引擎矩阵](research/ENGINE-MATRIX.md)（OPT-R01）
> 本文件冻结的是**本轮实现的公共契约**；它不是完成声明，未接线/未验收项在 §9 逐条列出。

## 1. 结论（5 条决策）

| # | 决策 | 依据 |
|---|---|---|
| D1 | **Typst 轻量 fast path 选 Typlet 的 MathML 输出**（`output: "mathml"`），不引入其 CSS 与字体 | 纯 JS、零 WASM、零 `new Function`/`eval`；`dist/mathml.js` 240,049 B（brotli 70,427）；实测热态 0.3–2.6 ms/式；MathML 由浏览器排版，无需 `typlet.css`（624 KB 字体） |
| D2 | **不把 MathML 转成 SVG**，fast path 输出与完整 Worker 的 SVG 输出是两种结果类型 | 任务书 §6 明确禁止为统一 API 强转；两者 DOM/排版/缓存成本不同（见 §5） |
| D3 | **TeX 后端保持 KaTeX 为默认**，Temml 只做隔离适配 + 评估，不进默认、不接线 | Temml 在宿主已自带 KaTeX 0.19.0 的前提下净增 brotli 93,250 B；SA-06 `R-08`：屏幕用 Temml 而导出/剪贴板仍由宿主 KaTeX 生成，插件侧无解 |
| D4 | **不建第二套引擎决策系统**：在既有 `src/features/engine/matrix.ts` 同层新增 `selectMathBackend` 纯函数 | 任务书 §3 明确要求；现有 `selectEngine`/`planUpgrade` 已定义"按特性、不比版本"的语义 |
| D5 | **本轮不修改宿主接线**（`src/index.ts` 的 `RenderMode`/`resolve_typst`/`createRenderKey`/`TypstCompileResult`） | 见 §4：需要键版本升级 + 结果联合类型 + 真实宿主验收，SA-06 判定为 BLOCKED（有条件放行）。接线规格见 §8，属 `OPT-INT-01` 的**后续**任务 |

## 2. 版本体系（不得混用）

| 层 | 身份 | 说明 |
|---|---|---|
| Typst 核心（生产完整编译器） | 0.13.1 | 由锁定 WASM 决定（docs/engineering/evidence/E1-05 固定） |
| `@myriaddreamin/typst.ts` 包族 | 0.6.1-rc3 | SDK/glue 版本，**不是** Typst 核心版本 |
| 轻量后端 Typlet | 0.2.0（MIT） | 自述"reproduces Typst 0.15.1"→ **与生产 0.13.1 存在版本偏斜** |
| 候选升级 typst.ts | 0.7.0（含 Typst 0.14.2） | 编译器 WASM 由 21,732,903 B 增至 28,325,178 B（brotli 6,480,256 → 8,145,949），**包体无收益**，本轮不升级 |

**分发中的编译器 WASM 不是 npm 原件（OPT-R01 实测）**：`public/wasm/typst_ts_web_compiler_bg.wasm` = 21,678,478 B / sha256 `4c99d98b…`，来自 `vendor/typst-compiler-rc3-warning/` 的本地 warning backport 重建；npm `@myriaddreamin/typst-ts-web-compiler@0.6.1-rc3` 原件为 21,732,903 B / sha256 `5343822b…`。且有 `scripts/typst-worker-csp-plugin.ts` 对 wasm-bindgen glue 中 3 处 `new Function` 做精确字符串替换、不匹配即 fail build。因此「升级到 0.7.0」= 重做 backport 重建 + 重钉 CSP 替换点 + 重验 assets-lock/ABI，**不是改版本号**；本轮不做（见 §12 未决项）。

**Typlet 的许可栈**：代码 MIT（`LICENSE` 1063 B），另随包 Apache-2.0 与 GUST 字体许可（后者只作用于 `fonts/**` 的 19 个 woff2）。本方案只使用 `output:"mathml"`、**不分发其字体**，故分发面仅 MIT 代码 + 必要的第三方声明（引入决策见 §12）。

**路由原则**：轻量后端只承接"在 0.13.1 与 Typlet 目标版本下都成立"的普通数学子集；任何版本敏感语法（新函数、新符号、新修饰）一律走完整 Worker。`scr(L)` 作为兼容性门禁单独记录，不计入吞吐统计。

**`scr(L)` 实测门禁结果（OPT-B01，真实 0.13.1 worker）**：`scr(L) + cal(L) + frak(g)` → **编译错误**（`expectedGateError: true`）。即生产完整编译器拒绝该构造，而 Typlet 接受。结论：这类构造必须由完整编译器裁决，fast path **不得**抢先呈现成功（silent divergence 防线）。逐符号门禁表见 `docs/engineering/OPT/bench/TYPST-0131-SYNTAX-GATE.md`。

## 3. 实测证据（本轮实测，可复跑）

### 3.1 体积与传输（字节，原始值）

| 资产 | 未压缩 | gzip -9 | brotli |
|---|---:|---:|---:|
| 完整编译器 `typst_ts_web_compiler_bg.wasm`（0.6.1-rc3） | 21,732,903 | 8,438,607 | 6,480,256 |
| 渲染器 `typst_ts_renderer_bg.wasm` | 981,128 | 352,867 | 300,563 |
| 随包字体（23 个文件） | 33,954,864 | — | — |
| **锁定资源合计** | **56,614,470** | — | — |
| Typlet `dist/mathml.js` | 240,049 | 84,163 | 70,427 |
| Typlet `dist/index.js`（HTML+MathML） | 446,841 | 153,208 | 125,919 |
| Temml `dist/temml.mjs` | 478,952 | 115,418 | 93,250 |
| typst.ts 0.7.0 编译器 WASM | 28,325,178 | 10,839,742 | 8,145,949 |

> 复跑命令：`node tmp/opt-research/measure.mjs`（OPT-R01 产出，含原始 JSON `tmp/opt-research/evidence/measure.json`）。

### 3.2 运行时（Node v26.13.1，函数级，非宿主端到端）

| 项 | 结果 | 说明 |
|---|---|---|
| Typlet 首次调用 | 24–42 ms | 模块惰性初始化 |
| Typlet 热态/次（`output:"mathml"`，100 次均值） | 0.31–2.61 ms | 简单/分式/矩阵/求和/`scr(L)`/复杂积分/9 元矩阵 |
| Typlet 输出字节（MathML） | 189–523 B | 同公式完整 Worker 输出为 SVG（数量级更大，见 OPT-B01） |
| 典型失败分类 | `TypletError: Typlet does not support loops` | 可直接映射 `unsupported` |
| 转义 | `<`→`&lt;`，`&`→`&amp;`（含 `<annotation>` 内源文） | 已实测 6 组注入源文，无原始标签逃逸 |

> 复跑命令：`node tmp/opt-lead/typlet-perf.mjs`、`node tmp/opt-lead/typlet-inject.mjs`、`node tmp/opt-lead/typlet-probe.mjs`。

### 3.3 CSP 与依赖面

- Typlet `dist/*.js` 中 `new Function` / `eval` 出现次数 = **0**；无 WASM、无 Worker、无 blob:、无第三方 CDN 引用（字体仅在 HTML 输出路径需要，本方案不启用）。
- Temml 同类静态扫描通过（纯 JS，MIT），但其**净增传输**与 SA-06 `R-08` 使其不进入默认。
- 两者均**未**加入 `package.json`：是否引入运行时依赖属公共契约变更，见 §9。

## 4. SA-06 审计结论对本轮的约束（BLOCKED，有条件放行）

三处封闭点（证据见 [HOST-SECURITY-AUDIT](audit/HOST-SECURITY-AUDIT.md)）：

1. `RenderMode = "katex-first" | "typst-first"`（`src/index.ts:183`）与 `DocumentEngineDecision` 只有二值，`resolve_typst` 用 `return null` 表达"交还宿主 KaTeX"（`:2403-2481`），该语义被 15+ 处依赖。
2. 渲染键硬编码 `engine:"typst"` 与 `output:"svg"`（`src/index.ts:352`、`:413`）→ SVG 与 MathML 结果会共用同一键。
3. 成功结果类型封闭为 `{ svg: string }`（`src/typst/worker-service.ts:50-56`），下游 `mountSanitizedSvg`、SVG 布局/呈现全部按字符串消费。

**因此本轮边界**：交付纯模块 + 纯决策函数 + 净化 profile + 实测数据；**不改**上述三处，不接线，不声称用户可见收益。

## 5. 契约 A — Fast path 模块（`src/renderer/fastpath/`）

```ts
export type MathFastPathId = "typlet";
export type MathOutputKind = "mathml";           // 本轮唯一输出种类；SVG 仍由完整 Worker 产出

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

/** 四分类：三分类错误 + 一种成功。unsupported/invalid 都要走完整编译器，
 *  但记录原因不同；runtime 是轻量后端自身缺陷，必须单独计数。 */
export type MathFastPathOutcome =
  | { readonly kind: "rendered"; readonly backend: MathFastPathId; readonly version: string;
      readonly outputKind: MathOutputKind; readonly markup: string;
      readonly warnings: readonly MathFastPathWarning[] }
  | { readonly kind: "needs-full-compiler";
      readonly reason: "unsupported" | "invalid" | "uncertain" | "unavailable";
      readonly detail: string; readonly diagnostics: readonly MathFastPathDiagnostic[] }
  | { readonly kind: "failed"; readonly reason: "runtime"; readonly detail: string };

export type RenderQuickMathOptions = {
  readonly displayMode: boolean;
  readonly macros?: Readonly<Record<string, string>>;   // 宿主 TeX 宏不适用于 Typst；保留位以对齐接口
  readonly signal?: AbortSignal;
};

export interface LightMathBackend {
  readonly id: MathFastPathId;
  readonly version: string;
  readonly outputKinds: readonly MathOutputKind[];
  /** 同步、纯函数、不抛异常；必须把后端异常收敛为 outcome。 */
  render(source: string, options: RenderQuickMathOptions): MathFastPathOutcome;
}
```

**硬性语义**

- F-1 `render()` 不抛异常；所有错误收敛为 `outcome`。
- F-2 **带警告的成功 ≠ 无警告成功**：`warnings` 非空的 `rendered` 必须被调用方记为独立输出类别（对应任务书"带警告的 MathML"）。
- F-3 静态预筛（`classifySource`）与引擎判定（try/catch）两段式：预筛命中 `unsupported`（`#for`/`#while`/`#show`/`context`/`counter`/`read(`/`include`/`image(`/`import`/`#let` 定义等）或 `uncertain`（版本偏斜/语义未对齐/文档级构造）时**都不调用后端**，直接交完整编译器；只有 `plain` 才进入后端调用。后端的 warnings 只在 `plain` 路径上作为"带警告的成功"上报，不得与干净成功混算。（本句在 OPT-VER-01 的 D-8 裁定后定稿：不存在"uncertain + 后端成功"的组合。）
- F-4 不做任何语法改写、不注入 preamble、不补默认 `scr`。
- F-5 模块自身不碰 DOM、不写 `window`、不 feature-detect 宿主。
- F-6 依赖注入：`createLightMathBackend({ load: () => import("typlet/mathml") })`；未提供/加载失败 → `needs-full-compiler{reason:"unavailable"}`。

## 6. 契约 B — TeX 后端（`src/renderer/tex-backends/`）

```ts
export type TexBackendId = "katex" | "temml";
export type TexBackendOutcome =
  | { readonly kind: "rendered"; readonly backend: TexBackendId; readonly version: string;
      readonly output: "html" | "mathml"; readonly markup: string;
      readonly diagnostics: readonly MathFastPathDiagnostic[] }
  | { readonly kind: "unavailable"; readonly backend: TexBackendId; readonly detail: string }
  | { readonly kind: "invalid"; readonly detail: string;
      readonly diagnostics: readonly MathFastPathDiagnostic[] };
```

**硬性语义**

- T-1 不覆盖 `window.katex`、不猴补丁原型、不改第三方插件状态。
- T-2 只产出字符串/结构，不写 DOM；净化由调用方负责（MathML 走 §7 profile，HTML 走宿主既有 KaTeX 净化路径）。
- T-3 KaTeX 后端的**唯一**用途是提供同接口对照实现，生产 KaTeX 仍由宿主 `mathRender` 负责。
- T-4 `unavailable` 必须在 import 前探测，不得把加载异常抛给宿主。

## 7. 契约 C — MathML 净化 profile（`src/renderer/fastpath/mathml-sanitizer.ts`）

现有 `src/features/formula-export/export-mathml.ts` 的 `safeExportMathMl` 是**唯一** MathML 白名单，且 SA-06 记录其**零测试引用**。本轮：

- 不修改 `svg-sanitizer.ts` 的命名空间/白名单（SVG 与 MathML 结构不同，混用会整棵丢弃）。
- 新增独立 MathML profile，沿用 `safeExportMathMl` 的"惰性 template + 逐节点白名单 + 预算 + 序列化后复检"模型，差异点：
  - 允许 `<semantics>` 与其 `<annotation>` 子节点，但 **`annotation` 文本按纯文本转义**；`annotation-xml` 一律拒绝；
  - 拒绝 `href`/`xlink:href`/`style`/`class` 以外的任何 URL 或事件属性；
  - Typlet 的 `encoding="application/x-typst"` 接受为纯文本注解（导出路径的 `x-tex` 规则不变）。
- 断言清单以 SA-06 `NM-01…NM-16` 为准，测试文件 `tests/renderer/fastpath/mathml-sanitizer.test.mjs`。
- **DOM 依赖声明**：净化需要 `document`，Node 单测用最小 DOM 替身或跳过并在报告中标注"净化仅浏览器可验"；不得用正则伪造"安全"。

## 8. 契约 D — 引擎决策（`src/features/engine/matrix.ts` 扩展）

```ts
export type MathBackendFamily = "tex" | "typst";
export type MathFeature =
  | "syntax"      // 普通语法
  | "macro"       // 用户/preamble 宏
  | "mhchem"
  | "cjk"
  | "advanced"    // 函数、循环、规则、包
  | "document";   // 文档级能力

export type MathBackendDescriptor = {
  readonly id: string;
  readonly family: MathBackendFamily;
  readonly features: readonly MathFeature[];
  readonly outputs: readonly MathOutputKind[];
  readonly version: string;
  /** light = 不初始化完整 WASM；full = 需要 Worker 编译器。 */
  readonly weight: "light" | "full";
};

export type MathBackendSelection =
  | { readonly ok: true; readonly backend: MathBackendDescriptor }
  | { readonly ok: false; readonly reason: "no-backend" | "unsupported-features" | "unavailable";
      readonly missing: readonly MathFeature[] };

export const selectMathBackend = (
  intent: MathBackendFamily,          // 既有引擎意图，**不推断、不改写**
  required: readonly MathFeature[],
  backends: readonly MathBackendDescriptor[],
): MathBackendSelection;
```

**规则**

- M-1 只在同 family 内选择；`intent: "tex"` 绝不会选到 typst 后端，反之亦然（"fast path 不得自行把 TeX 公式转成 Typst"）。
- M-2 按声明顺序取第一个完全覆盖 `required` 的后端（稳定、可预测，与 `selectEngine` 同语义）。
- M-3 任何 `weight:"light"` 后端都不覆盖 `advanced`/`document`，因此高级需求必然落到 `full`。
- M-4 不比较版本号（与 ADR-009 一致）。

## 9. 缓存键身份约定

不新增键字段、不升级 `compileContextKeyVersion`：现有 `createCompileContextKey` 已把 `engineVersion`、`output`、`assets`、`preset`、`theme`、`surface` 纳入键（测试钉死在 `tests/renderer/cache-context.test.mjs:276-284`）。约定：

| 后端 | `engineVersion` | `output` | 说明 |
|---|---|---|---|
| 完整 Worker | `0.6.1-rc3` | `"svg"` | 现状不变 |
| Typlet fast path | `typlet@0.2.0` | `"mathml"` | 与上者键必然不同 |
| Temml | `temml@0.14.0` | `"html"` | 与宿主流 `<katex>` 域不混用 |

**实际接线（2026-12-07 已实现，用户批准 D1 + CJK 全回退）**：

原计划 W-1/W-2（改 `createRenderKey` 签名 + 把 `TypstCompileResult` 改成 tagged union）**没有采用**：SA-06 的 R-01/R-02/R-03 假设"轻量结果要流经同一条 SVG 结果管道"，但那样要动 4 个共享模块且无法脱离宿主验证。实际采用**平行渲染分支**，把改动收敛到一个新模块 + 两处 3 行调用：

| 项 | 实现 | 位置 |
|---|---|---|
| 引擎身份 | 渲染键后缀 `\|typlet@0.2.0\|mathml`（`lightMathRenderKey`），与 SVG 键天然不同 | `src/renderer/light-math-presentation.ts` |
| 缓存 | 独立 `Map<string,string>`（上限 256），**不碰** `lru_cache` / `createCompileContextKey` / 键版本 | `src/index.ts`（`light_math_cache`） |
| 结果类型 | 不扩展 `TypstCompileResult`：轻量分支直接 mount 并 `return committedAttempt` | `src/index.ts:light_math_render` |
| 呈现 | 复用 `.katex-display` holder 类；`data-typst-layout="mathml"`；**不写** width/height（尺寸交给浏览器排版） | `presentLightBlockMath` |
| 挂载 | 只进 open shadow root；`sanitizeMathMlFragment` → 惰性 template → 取唯一 `<math>` → `importNode` | `mountLightMathMl` |
| 失败语义 | 净化/解析失败 → `failed`，**DOM 未被改动**，返回 `null` 交回完整 Worker（fail-closed） | 同上 |
| 升级条件 | `resolved.raw`、`plan.refs.length > 0`、`classifySource !== "plain"`（含 CJK/循环/宏/文档级/版本偏斜）、开关关闭 | `light_math_render` |
| 开关 | `settings.json` 的 `lightMath: "off" \| "on"`，默认 `off`；切换时 `release_claims(rerender)` + 重扫 | `src/index.ts` 设置面板 |
| 发行 | typlet 的 `dist/mathml.js` 由 `vite` 插件发到 `dist/vendor/typlet-mathml.js`，运行期同源 `import()` 按需加载（**不进主 bundle**） | `vite.config.ts`、`npm-stage.mjs` |

**与原计划的差异与理由**：
- 键版本**不 bump**：轻量结果根本不进 `createCompileContextKey`，不存在"共用键"风险；改键反而会作废所有现有缓存。
- `TypstCompileResult`**不扩**：轻量分支在调度之前就返回，不参与 worker/ABI 契约，共享面更小。
- W-4/W-5/W-6 全部满足；W-3 由"独立缓存 + 失败不写"满足。

## 10. Fallback 状态机

```text
SiYuan math node
   │
   ├─ 既有引擎意图决议（不改：\traw{} > \t{} > 块属性 > 文档属性 > 头部标记 > 全局档位）
   │
   ├─ intent = tex  → 宿主 KaTeX（现状不变）；Temml 未接线
   │
   └─ intent = typst
        ├─ 静态预筛：命中 advanced/document → 完整 Worker
        ├─ 轻量后端不可用 → 完整 Worker（reason=unavailable）
        ├─ Typlet 成功且无警告 → rendered/mathml（唯一"干净成功"）
        ├─ Typlet 成功但带警告 → rendered/mathml + warnings（独立类别，不计入干净成功）
        └─ Typlet 抛错
             ├─ unsupported → 完整 Worker（预期路径）
             ├─ invalid     → 完整 Worker 产权威诊断（预期路径）
             └─ otherwise   → 完整 Worker + 记为 runtime（缺陷信号，需计数）
```

## 11. 门禁（本轮到哪一步）

| 门禁 | 内容 | 本轮状态 |
|---|---|---|
| G1 Architecture | 模块职责/接口/fallback/缓存键/兼容规则明确 | **本文件冻结** |
| G2 Correctness | 语法、持久化、预览、导出、Worker 测试通过；`scr(L)` 与编辑器/发布兼容性由冻结候选实测签收 | 模块级单测 + 既有 2376 用例回归；**宿主/发布双端 `scr(L)` 未签收** |
| G3 Performance | 与实测宿主 HTML-only 基线比较的可重复数据 | 函数级实测已得（§3.2）；宿主端到端 **unsuitable**（无真实浏览器会话） |
| G4 Security & Integration | CSP、净化、宿主生命周期、依赖许可、回归 | 净化 profile + 断言清单待落测；依赖**未引入**；宿主集成未做 |

## 11.5 契约裁定（独立审查 OPT-VER-01 之后）

独立审查结论为 **PASS（条件性 / 模块级）**，详见 [INDEPENDENT-REVIEW](audit/INDEPENDENT-REVIEW.md)。需要裁定的偏离项裁定如下：

| 偏离 | 裁定 | 落地 |
|---|---|---|
| **D-8**（原 F-03）：F-3 后半句"uncertain + 后端成功仍记 warnings"未实现；`uncertain` 一律短路到完整编译器 | **接受短路**，并把 F-3 改写为：`uncertain` 只做"升级判定"，**不调用后端**；因此不存在"uncertain + 后端成功"的组合。原句作废。 | 本文件 §5 F-3 语义以本表为准 |
| **AC-05**（原 F-09）：SA-06 要求 NM-01…NM-16 全覆盖，实际 NM-14/15/16 属挂载/导出路径 | **重新界定**：本轮范围 = NM-01…NM-12（净化）+ NM-13（浏览器实测）；NM-14/15/16 归 `OPT-INT-01` 接线任务，未完成前不得声称满足 AC-05 | 本文件 §7 |
| **F-01**（`render()` 对"错误值本身是 Proxy / 抛异常 getter"仍会抛） | **必修，已修**：`mapBackendError` 外包一层 try/catch，退化为 `failed/runtime: uninspectable error value`；新增回归测试 3 例 | `src/renderer/fastpath/typlet-backend.ts`、`tests/renderer/fastpath/typlet-backend.test.mjs` |
| **F-02**（classify 注释把 `cal(`/`frak(` 误称"0.13.1 编译失败"） | **必修，已修**：理由文本按逐符号门禁改写；`cal/frak/sect` 保留 `uncertain` 的真实理由是**语义/排版对齐风险**，不是编译器拒绝。FASTPATH-SEMANTICS §6 同步纠正 | `src/renderer/fastpath/classify.ts`、`FASTPATH-SEMANTICS.md` |
| **F-04**（`matrix.ts` 的 `MathOutputKind` 与契约 A 同名异义；`unavailable` 成员不可达） | **必修，已修**：重命名为 `MathBackendOutputKind`；`MathBackendSelection` 的 reason 收窄为 `"no-backend" | "unsupported-features"` | `src/features/engine/matrix.ts` |
| **D-01**（审查窗口内 `docs/**`、`scripts/test/opt-bench*` 有并发写入） | **确认授权**：`OPT-REPORT.md`、`BENCH-AFTER.md`、`opt-bench-fastpath.mjs`、`EXECUTION_STATE.md` 属主执行与 OPT-B02 的合法产出；`src/**` 与 `tests/**` 在审查期间零漂移，故源码判定有效 | 本表 |
| F-05…F-08、F-10（abort 计入缺陷计数、`renderToString`-only 回退丢 warnings、净化器文本级误杀、tex 后端缺 options 抛错等） | **登记不阻断本轮模块级签收**，随 `OPT-INT-01` 接线 PR 一并处理 | INDEPENDENT-REVIEW |

## 12. 未决项（不得当成已完成）

1. **是否引入 Typlet 为运行时依赖**：属公共契约/关键依赖变更，需用户确认（vendoring 方式、是否进发布产物、CREDITS/SBOM/assets-lock 同步）。
2. **宿主接线**（§9 W-1…W-6）：需要真实 SiYuan 宿主（stock Electron + patched Web）验收，当前无授权会话。
3. **`scr(L)` 双端兼容性**：Typlet 侧已渲染成功；完整 Worker 侧已实测**拒绝**（见 [TYPST-0131-SYNTAX-GATE](bench/TYPST-0131-SYNTAX-GATE.md)），故 fast path 对该构造一律 `uncertain`；发布端（导出/集市）仍待签收。
4. **MathML 在目标 Chromium/Electron 的排版与基线**（SA-06 U-05）：已在 headless Chrome 158 测得，**目标宿主未测**；且保真度 A/B 为 5/5 mismatch。
5. **Temml 的屏幕/导出分叉**（R-08）：插件侧无解，只能以用户可见声明缓解；本轮不接线。
