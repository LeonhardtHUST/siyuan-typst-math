# OPT 报告：多引擎优化（轻量 Typst fast path + TeX 后端评估）

> 计划：`TYM-2026-11` · 本轮任务号：`OPT-*` · 基线 HEAD：`3acdf71c4da63e0a830a38610bef6c6aeacda4a8`（`main`，工作树起始 clean）
> 报告日期：2026-12-07（Asia/Shanghai）· 作者：主执行（Orchestrator）
> 关联：[架构契约冻结](ARCHITECTURE-FREEZE.md) · [宿主与安全审计](audit/HOST-SECURITY-AUDIT.md) · [候选引擎矩阵](research/ENGINE-MATRIX.md) · [性能基线](bench/BENCH-BASELINE.md) · [语法门禁](bench/TYPST-0131-SYNTAX-GATE.md) · [Fast path 语义](reports/FASTPATH-SEMANTICS.md) · [Temml 评估](reports/TEMML-EVALUATION.md)

## 0. 一句话结论

**Typlet（纯 JS、零 WASM、MIT）是本轮唯一在语法/许可/体积/CSP 四维同时成立的轻量 Typst 后端**。单公式口径下"轻量路径不初始化 WASM"已被硬证明（`workerFactory` spy：0 次调用，正控 1 次），首次可见结果 ≈162 ms vs 590 ms、首次传输 70 KB vs 30.5 MB（≈433×）。

> **保真度更正（2026-12-07，OPT-FID-02）**：上一轮 §2.3 的"四臂 8/8 mismatch"是**量法错误**——SVG 的 1 user unit = 1pt 且按 **1 CSS px/unit** 呈现（实际 13px/em），而我们用 ~16px/em 的页面去量。受控 32px/em 复测后，**Typlet HTML 通道在五个非 CJK 块级类别上为 0.19%–2.55%（全部 <5%）**；MathML 通道确实更差（2/8）。结论：**不能把 8/8 当作"Typlet 排版不达标"的证据**；CJK 仍不达标（高 +23.1%/+9.7%），inline 量法不可比。详见 [FIDELITY-AB-EMBASIS](bench/FIDELITY-AB-EMBASIS.md) 与 [DECISION-20261207](DECISION-20261207-ENGINE-ROADMAP.md) §3.3。

> **口径更正（2026-12-07，外部评审指出）**：以上是**单公式**口径。文档级看，设单公式命中率 `p≈0.835`，`N` 条公式的笔记完全避免初始化的概率是 `p^N`——`N=20` 时只有 **2.7%**。因此"省掉 WASM 初始化"只在小文档成立；Typlet 的主要价值应表述为**更快呈现部分公式 + 批量吞吐 + 热路径延迟**。文档级/会话级回退率需用真实笔记实测。详见 [DECISION-20261207](DECISION-20261207-ENGINE-ROADMAP.md) §3.1。
**但它还不足以进入默认路由**：与现有 SVG 输出的浏览器保真度 A/B 是 **5/5 mismatch**（尺寸差 15%–36%、inline 基线策略不同、240px 窄列溢出）。
因此本轮交付的是**可独立测试的模块 + 冻结契约 + 可复跑门禁数据**，**没有接线到宿主渲染链路**（三处封闭点 + 真机验收未满足），用户可见行为零变化。是否引入 `typlet` 为运行时依赖、是否接线、以及保真度是否可接受，**需用户裁决**。

## 1. 做了什么 / 没做什么

| 项 | 状态 | 证据 |
|---|---|---|
| 真实基线核查（HEAD、工作树、版本、资产哈希、单测） | ✅ 完成 | 本文件 §2；`git status` 起始为空 |
| 候选引擎调研矩阵（7 个候选） | ✅ 完成 | [ENGINE-MATRIX](research/ENGINE-MATRIX.md)、`research/engine-matrix.json` |
| 宿主接入与安全边界审计 | ✅ 完成（BLOCKED，有条件放行） | [HOST-SECURITY-AUDIT](audit/HOST-SECURITY-AUDIT.md) |
| 性能基线（含真浏览器 DOM 套件、逐符号语法门禁） | ✅ 完成 | [BENCH-BASELINE](bench/BENCH-BASELINE.md)、[TYPST-0131-SYNTAX-GATE](bench/TYPST-0131-SYNTAX-GATE.md) |
| 优化后对照（含 WASM 初始化零调用证明、浏览器保真度 A/B） | ✅ 完成 | [BENCH-AFTER](bench/BENCH-AFTER.md)、`tmp/opt-bench/after.json` |
| 架构决策与公共契约冻结 | ✅ 完成 | [ARCHITECTURE-FREEZE](ARCHITECTURE-FREEZE.md) |
| 轻量 Typst fast path 模块（含 MathML 净化 profile） | ✅ 模块完成、**未接线** | `src/renderer/fastpath/`、[FASTPATH-SEMANTICS](reports/FASTPATH-SEMANTICS.md) |
| TeX 后端（Temml 隔离适配 + KaTeX 对照） | ✅ 模块完成、**未接线**、**不建议进默认** | `src/renderer/tex-backends/`、[TEMML-EVALUATION](reports/TEMML-EVALUATION.md) |
| 引擎决策层（并入既有 matrix，不建第二套） | ✅ 完成 | `src/features/engine/matrix.ts`（`selectMathBackend`）+ `tests/features/engine-math-backend.test.mjs` |
| 惰性初始化预算门禁 | ✅ 完成 | `tests/typst/worker-service.test.mjs` 新增 2 例 |
| 宿主接线（`src/index.ts`，默认 off） | ✅ 已接线（D1 档）：平行渲染分支 + 独立缓存 + 可选开关 | §10 |
| 保真度工程数据（四臂 A/B） | ✅ 完成（结论：无臂达标 → 只做 opt-in） | [FIDELITY-AB](bench/FIDELITY-AB.md) |
| typst.ts 0.7.0 升级 | ❌ 不做（无收益 + 高风险） | §3.3 |
| 引入 `typlet` 运行时依赖 | ✅ 已引入（`bun add typlet@0.2.0`，含 CREDITS/SBOM 口径/许可文本/发行门禁） | §10 |
| npm publish / GitHub Release / 部署 | ❌ 未触碰（无授权） | — |

## 2. 基线与实测数据（本轮实测，不是宣传数字）

环境：Node v26.13.1 · AMD Ryzen 7 7840H（8 逻辑核）· WSL2 Linux 6.18.58.1 · headless Chrome 158.0.8127.88（用于 DOM 测量，**不是** SiYuan 宿主）。

### 2.1 当前生产路径（完整 WASM）

| 指标 | 值 | 口径 |
|---|---:|---|
| 锁定资源合计 | 56,614,470 B | `scripts/assets-lock.json`，25 项 |
| 其中 WASM | 22,659,606 B | 编译器 21,678,478 + 渲染器 981,128（**分发的是本地 warning backport 重建版，非 npm 原件**） |
| 其中字体 | 33,954,864 B | 23 个；`NotoSerifCJKsc-Regular.otf` 单文件 24,543,080 B |
| 首次传输（brotli-9） | **30,533,009 B** | fonts 23,752,941 + wasm 6,780,068 |
| 安装包 | `dist/` 61,822,816 B（67 文件）· `package.zip` 35,644,852 B | 二者不可与"首次传输"混算 |
| 冷启动 ready | p50 **478.8 ms** / p95 638.2 ms | 5 个独立进程；含 compilerInit 213.5 + rendererInit 14.2 |
| 首编 | p50 111.1 ms | 与 ready 分开计数 |
| 单公式（warm，total） | p50 3.77–12.62 ms | compile 部分 p50 2.08–8.58 ms |
| 批量 1000 混合 | 817 ms（250 编译 + 750 去重命中）；不去重 3236 ms | 两行不可相加 |
| 缓存热 | p50 0.02 ms / 命中率 100% | 函数级 LRU 模型，不含 IPC |
| 峰值内存 | rss ≈ 490 MiB | Node 采样，**不可**与 Electron 同表 |

### 2.2 轻量路径（Typlet `output:"mathml"`）

| 指标 | 值 | 对比 |
|---|---:|---|
| 传输体积 | `dist/mathml.js` 240,049 B → **brotli 70,427 B** | 相对 30,533,009 B ≈ **1/433** |
| 是否有 WASM / Worker / `new Function` | 全无（静态扫描 0 次） | CSP 中性 |
| 是否需 CSS/字体 | **不需要**（浏览器原生渲染 MathML） | 连 624 KB 字体也省掉 |
| 热态函数级 | 0.098–0.611 ms/式（经本模块封装，200 次/式） | 完整路径 3.77–12.62 ms（total） |
| 输出字节 | MathML 141–485 B | 完整路径 SVG 6.9–33.4 KB |

### 2.3 优化后对照（OPT-B02，同机同口径，`scripts/test/opt-bench-fastpath.mjs` exit 0）

**"是否真的跳过 WASM"已被硬证明**：用真实 `src/typst/worker-service.ts` 的 `workerFactory` spy —— fast path 全程 **0 次** factory 调用；正控（真实 `compileSvg`）**1 次**（`Cannot create Worker`）。冷进程 rss 127–133 MB vs 完整路径引擎就绪后 ~202 MB。

| 指标 | fast path（Typlet MathML） | 完整 Worker | 倍率 |
|---|---:|---:|---|
| 首次可见结果（冷） | ready p50 140.5 ms + 首渲染 21.9 ms ≈ **162 ms** | ready 478.8 + 首编 111.1 ≈ **590 ms** | ≈3.6× |
| 首次传输 | 70,427 B（brotli） | 30,533,009 B（brotli） | ≈433× |
| 批量 1000 混合 | 77.76 ms（750 命中） | 817.15 ms（250 编译 + 750 命中） | ≈10.5× |
| 缓存热 | p50 0.0025 ms，150/150 命中 | p50 0.02 ms | ≈8× |
| 输出字节 | 262–1276 B（MathML） | 7.3–24.6 KB（SVG） | 3.5%–4.7% |
| 单式热态 | 0.675–2.153 ms（含包装层）；原始控制组 0.085–0.142 ms | 3.77–12.62 ms | 3–10× |

**路由频率（85 条固定混合语料，classify-first）**：`rendered 无警告` 71 / `rendered 带警告` **0** / `needs-full(unsupported)` 4 / `needs-full(invalid)` 2 / `needs-full(uncertain)` 8 / `failed(runtime)` **0**。
> `rendered 带警告 = 0` 是**路由顺序**的结果：唯一的告警证据 `#link(...)`（`mathml-fallback`）先被分类器判为 `uncertain` 转给完整编译器。**若把路由顺序反转，警告就会被静默吞掉** —— 这是必须用回归测试钉死的点。

**浏览器保真度 A/B（headless Chrome 158，同页同式双输出：完整 Worker SVG vs fast path MathML）**：按事先冻结的判据（宽或高相对差 >15%，或高=0 即 mismatch）→ **5/5 mismatch**。

| 用例 | SVG（宽×高） | MathML（宽×高） | 差异 |
|---|---|---|---|
| ab-frac | 57×27 | 66.5×32.8 | 高 +17.7% |
| ab-matrix-cases | 155×49 | 241×53.7 | **宽 +35.7%**；240px 窄容器下 MathML **溢出 +1px**，SVG 不溢出 |
| ab-advanced | — | — | +19.3% / +20.8% |
| ab-cjk-words | — | — | +18.6% / +35.3% |
| ab-cjk-label | — | — | +15.0% / +17.7% |

另外 **inline 基线策略不同**：SVG 为 `above=height / below=0`，MathML 的 above/below 分裂。CJK 文本存在性通过（含 `酉空间/阈值/速度`），但 MathML 依赖宿主字体、SVG 是内嵌轮廓——`fonts.check` 通过不等于真机不缺字。
**归因限制**：两侧字体不同（Typst Libertinus/NewCM 轮廓 vs 浏览器 serif MathML），部分尺寸差来自字体替换，**不能全部归因于 Typlet 布局**；但无论如何，"与现有 SVG 视觉一致"在此口径下不成立。

### 2.4 TeX 侧（函数级，**不可**与 Typst 端到端同表）

| 后端 | block p50 | inline p50 | 体积账 |
|---|---:|---:|---|
| KaTeX 0.19.0（`output:"html"`，宿主基线口径） | 0.06–1.82 ms | 0.06–0.65 ms | 宿主已自带，**0 新增传输** |
| Temml 0.14.0 | 0.03–0.49 ms | 0.02–0.35 ms | **净增** 93,250 B brotli（+CSS/字体 105,163 B） |

DOM 插入+布局（headless Chrome）：Typst SVG 14.0 ms / KaTeX HTML 7.2 ms / Temml MathML **17.3 ms**。

### 2.5 兼容性门禁：逐符号（真实 0.13.x pin 编译）

`scr(L)` → **编译错误**（`unknown variable: scr`）；`cal(L)`、`frak(g)`、`bb(R)`、`sect`、`angle.l`、`dot`、`arrow(v)`、`mat`、`cases`、`#let`、`#for` → 可用（12 例 11 ok / 1 rejected）。
**含义**：Typlet 会接受 `scr(L)`（它面向 0.15.1），而生产编译器拒绝。因此 fast path 对 `scr(`、`cal(`、`frak(`、`#sym.*` 等一律判 `uncertain` 交完整编译器裁决——**不允许出现"编辑器能看、导出报错"或反向的静默差异**。

## 3. 选型结论

### 3.1 进入实现/基准（本轮采用）

- **Typlet 0.2.0**（MIT，另有随包 Apache-2.0 + GUST 字体许可；本方案只用 `dist/mathml.js`、**不分发其字体**）。40/40 语法冒烟通过；纯 JS；`renderToResult` 提供 warnings。
- mmtypst 0.3.1（MIT，brotli 12,472 B）——留作尺寸下界参照，不支持任何 `#` 代码，本轮未实现适配。
- typst.ts 0.7.0——仅作升级对照臂，**不升级**。

### 3.2 排除

| 候选 | 排除理由 |
|---|---|
| Temml（作为 **Typst** 后端） | 只接受 LaTeX，不接受 Typst 语法 |
| @webc.site/math | 同上；且**许可不可核验**（包内无 LICENSE，仓库 LICENSE 404） |
| MiTeX（`mitex-wasm`） | 是 TeX→Typst **源码转换器**，不是渲染引擎；方向相反 |

### 3.3 为什么**不**升级 typst.ts 0.7.0

1. 编译器 WASM 21,732,903 → **28,325,178 B**（+30.3%；brotli 6,480,256 → 8,145,949），体积倒退；
2. 分发的 WASM 不是 npm 原件，而是 `vendor/typst-compiler-rc3-warning/` 的本地 warning backport 重建；升级 = 重做 backport + 重钉 `scripts/typst-worker-csp-plugin.ts` 的 3 处 `new Function` 替换点 + 重验 ABI/assets-lock，不是改版本号；
3. 核心 Typst 由 0.13.x 跳到 0.14.2，属高风险升级，需独立任务与黄金集。

### 3.4 为什么 Temml **不**进默认

1. 净增传输（宿主已自带 KaTeX，Temml 是**加**不是**替**）；
2. DOM 插入+布局慢于 KaTeX（17.3 ms vs 7.2 ms）；
3. **R-08 屏幕/导出分叉**：宿主导出与剪贴板仍走它自己的 KaTeX，插件侧无法消除——同一公式两种外观；
4. 结论：保留为"存在、被测、未接线"的实验后端，启用需过 A1–A10 验收项（见 [TEMML-EVALUATION](reports/TEMML-EVALUATION.md)）。

## 4. 本轮交付的代码（模块级，全部未接线）

| 模块 | 内容 | 关键性质 |
|---|---|---|
| `src/renderer/fastpath/types.ts` | `MathFastPathOutcome` 三态（rendered / needs-full-compiler / failed） | 结构封闭，`reason` 枚举固定 |
| `src/renderer/fastpath/classify.ts` | 静态预筛：plain / uncertain / unsupported（跳过注释/字符串/raw） | `#for`/`#while`/`#show`/`#context`/`read(`/`include`/`image(`/`import/`#let`…→unsupported；`scr(`/`cal(`/`frak(`/`sect(`/`#sym.*`/文档级构造→uncertain |
| `src/renderer/fastpath/typlet-backend.ts` | 同步、绝不抛；`TypletError.kind` → 四分类 | warnings 不丢（用 `renderToResult`）；load 失败 → `unavailable` |
| `src/renderer/fastpath/mathml-sanitizer.ts` | 独立 MathML profile（预检 + 惰性 template + 白名单重建 + 预算 + 序列化后复检） | 拒绝 `annotation-xml`/`on*`/`href`/`style`/`foreignObject`/DTD/实体/`url(`/`var(`；与 `svg-sanitizer.ts` 完全隔离 |
| `src/renderer/fastpath/index.ts` | `createLightMathBackend()` + `describeFastPathIdentity()`（`{id:"typlet",version:"0.2.0",outputKind:"mathml",transferBytesEstimate:70427}`） | 供缓存键身份使用 |
| `src/renderer/tex-backends/**` | Temml 适配 + KaTeX 对照臂 + 工厂/身份 | `trust:false`、`throwOnError:true`、宏复制、`window.katex` 零触碰 |
| `src/features/engine/matrix.ts` | `selectMathBackend` / `describeMathBackendMatrix` / `lightBackendForbiddenFeatures` | 同族隔离、声明顺序、轻量后端 fail-closed、不比版本 |

**契约裁定（对实现者提出的偏离项的裁决）**

- **D-1**（用 `renderToResult` 取 warnings）：**接受**。`renderToString` 无 warnings 字段，且两者 markup 经实测逐字节相等。
- **D-2**（MathML 净化用 HTML 惰性 template 而非 XML 解析）：**接受**。Typlet 输出带 `<span class="typlet">` 包装且 `<math>` 无 `xmlns`，纯 XML 解析会误杀；安全来自"白名单重建 + 序列化后复检"，并已在真 Chromium 上验证仍产出单 `<math>` 根。残余风险（HTML breakout 元素提前结束子树）为 fail-closed。
- **D-5**（`overbrace` 因 `style="math-shift: normal"` 被拒 → 回退完整编译器）：**接受**。宁可少覆盖，不放开 `style` 属性。
- **D-6/D-7**（abort → runtime；`limit→unsupported`、`eval→uncertain`、`syntax→invalid`）：**接受**，已写回报告。

## 5. 验证结果（主执行独立复跑）

| 命令 | 结果 | 退出码 |
|---|---|---:|
| `node --test "tests/**/*.test.mjs"` | **2479 tests / 2457 pass / 0 fail / 22 skipped** | **0** |
| `npx tsc --noEmit -p tsconfig.json` | 无错误 | **0** |
| `TYPST_FASTPATH_TYPLET=… node --test "tests/renderer/fastpath/**/*.test.mjs"` | 71 tests / 60 pass / 0 fail / 11 skipped（DOM 段） | **0** |
| 真 headless Chromium（`mathml-sanitizer.browser-verify.mjs`） | 19 个浏览器内用例 + 排版断言全过（`MathMLElement:true`、`hostHeight=18px`） | **0** |
| `node scripts/test/opt-benchmark.mjs --json --out tmp/opt-bench/baseline.json` | 9 个 suite 全 ok，`ok=true` | **0** |
| `node scripts/test/opt-bench-syntax-gate.mjs` | 12 例 / 11 ok / 1 rejected（仅 `scr`） | **0** |
| `node scripts/test/opt-bench-fastpath.mjs` | fast path 全套 + A/B；`wasmCalls=0`（正控 1）、`after_ok=true` | **0** |

22 个 skip 全部有打印原因（21 个 fastpath：真实 Typlet 未 vendored 10 + DOM 段 11；1 个 tex：真实 Temml 未 vendored），**没有静默跳过**。

### 5.1 独立验收（OPT-VER-01）与修复

独立审查者对冻结候选（`3acdf71` + 工作树改动，`src/**` 与 `tests/**` 在审查窗口内零漂移）给出 **PASS（条件性 / 模块级）**：G1 Architecture PASS、G2 Correctness PASS（条件性）、G3 Performance PASS（方法学）、G4 Security & Integration PASS（条件性）。报告：[INDEPENDENT-REVIEW](audit/INDEPENDENT-REVIEW.md)。

审查独立复跑：全量 2479/2457 pass/0 fail、`tsc` 0、fastpath 71/60、tex 33/33、语法门禁 11/12；另用 8 组自建对抗构造验证净化器全部 fail-closed、11 类敌意源文零抛出。

**审查发现的必修项已全部修复**（由主执行执行，非审查者自修）：

| 编号 | 问题 | 修复 |
|---|---|---|
| F-01 | `render()` 对"错误值本身是 Proxy/抛异常 getter"仍会抛（违反 F-1 字面） | `mapBackendError` 外层再兜一层 try/catch → `failed/runtime: uninspectable error value`；新增 3 例回归测试 |
| F-02 | `classify.ts` 把 `cal(`/`frak(` 误称"0.13.1 编译失败"（与逐符号门禁矛盾） | 理由文本与 FASTPATH-SEMANTICS §6 表格按实测改写；保留 `uncertain` 的真实理由改为"语义/排版对齐风险" |
| F-04 | `matrix.ts` 的 `MathOutputKind` 与契约 A 同名异义；`unavailable` 成员不可达 | 重命名 `MathBackendOutputKind`；reason 收窄为 `no-backend` / `unsupported-features` |
| D-8 | F-3「uncertain + 后端成功仍记 warnings」未实现 | 裁定为"`uncertain` 不调用后端"，F-3 语义已按此定稿 |
| AC-05 | NM-14/15/16 覆盖面被要求为全部 | 重新界定为本轮 NM-01…NM-13，14/15/16 归接线任务 |

**未阻断本轮但已登记**：F-05（abort 计入 runtime 缺陷计数）、F-06（`renderToString`-only 回退丢 warnings）、F-07（净化器文本级误杀/breakout 不计数）、F-08（tex 后端缺 options 抛错）、F-10（`scr` 反向差异未穷尽）——随 `OPT-INT-01` 接线处理。

**候选冻结漂移说明**：审查期间 `docs/**` 与 `scripts/test/opt-bench*` 有合法并发写入（主执行与 OPT-B02），`src/**`、`tests/**` 零漂移，故源码判定有效；已在 [ARCHITECTURE-FREEZE §11.5](ARCHITECTURE-FREEZE.md) 记录。

## 6. 未完成项与阻塞（不得当成已完成）

| # | 未完成项 | 原因 | 关闭条件 |
|---|---|---|---|
| 1 | ~~宿主接线~~（已接线） | 已用平行分支实现，**真机验收仍未做**（本环境无 SiYuan 宿主可跑） | 真机（Electron 3.8.12 / patched Web 3.8.10）跑一次开关开/关 |
| 2 | ~~引入 `typlet`~~（已引入） | 已同步 CREDITS/licenses/`npm-stage`/`check-release` 与发行目录 | 已在 §10 记录 |
| 3 | MathML 在目标宿主的排版/基线/shadow 几何 | 无 SiYuan 宿主会话；只在 headless Chrome 验证 | 真机探针（SA-06 U-05/U-06） |
| 4 | `scr` 反向差异（Typlet 宽容 vs 编译器拒绝） | 已用预筛 `uncertain` 防住"抢答"，但反向（Typlet 接受而编译器语义不同）仍未穷尽 | 0.13.x 符号表快照 + 失败语料对齐 |
| 5 | 移动端/Windows | 截至本报告仓库没有实测证据；2026-12-10 起 Windows 加载与 Typst 渲染已有 [E5-07](../evidence/E5-07/windows-desktop-store-20261210.json)，本表 OPT 模块自身仍未在 Windows 验收 | 独立平台验收（本轮不扩大声明） |
| 6 | 0.7.0 升级 | 无收益 + 需重做 backport | 独立任务，需黄金集与回退演练 |
| 7 | **显示保真度未达标**（5/5 mismatch、inline 基线不同、240px 溢出） | 字体栈/math sizing/baseline 均未做工程对齐；且部分差异可能来自字体替换 | 保真度工程 + 同一 A/B 脚本作 pass/fail 门禁（判据已冻结） |
| 8 | `rendered 带警告` 类别当前不可达 | classify-first 把唯一告警用例先判 `uncertain` | 加回归测试钉死路由顺序（否则反转会静默吞警告） |

## 7. 用户裁决结果（2026-12-07）

**已裁决**：引入 typlet（是）· 授权接线（是）· 保真度先行（b）· Temml 不接线（否）· 接入深度 **D1（默认关，可选）** · 含中文公式**强制完整编译器**。

留待后续的只有一项：**真机验收**（本环境没有可运行的 SiYuan 宿主，见 §6 第 1 项）。

1. ~~是否引入 `typlet@0.2.0` 作为运行时依赖~~ → **是**。
   - 收益（实测）：首次可见 162 ms vs 590 ms；首次传输 70,427 B vs 30,533,009 B；批 1000 混合 77.76 ms vs 817.15 ms。
   - 代价：新增第三方运行时依赖，需同步 `package.json`/`bun.lock`/`CREDITS.md`/`docs/licenses/sbom.json`/`check-release.mjs` 许可数组；且不接线就只是"没人用的模块"。
   - **前置**：保真度必须先生效（见第 3 点）。
2. **是否授权进行宿主接线**（`src/index.ts` + 结果联合类型 + 缓存键版本升级）。
   - 需要真实 SiYuan 宿主（Electron 3.8.12 + patched Web 3.8.10）验收；当前会话只能给 headless Chrome 数据。
3. **保真度取舍是否接受**（这是本轮新出现的、最重要的产品决策）。
   - 现状：同一公式，SVG 与 Typlet MathML 在浏览器里尺寸差 15%–36%，inline 基线策略不同，240px 窄列下矩阵会溢出 1px。
   - 三条路可选：**(a)** 接受差异、只对"新公式"启用（可 flag/canary）；**(b)** 先投一轮保真度工程（字体栈/math sizing/基线对齐）再启用；**(c)** 放弃 fast path 的显示用途，只把 Typlet 用于导出/离线预览等非主渲染面。
   - 我的建议：**(b)**，理由是 433× 传输与 3.6× 首显收益足够大，值得为它做保真度工程；**(c)** 是低风险退路。
4. **Temml 是否接线**：我的建议是**不授权**——净增传输、DOM 更慢（17.3 ms vs 7.2 ms）、屏幕/导出分叉无解，收益为负。

## 8. 回滚方式

- 本轮全部为**新增文件** + 两处**追加式**修改（`matrix.ts` 追加导出、`worker-service.test.mjs` 追加 2 例）。回滚 = 删除 `src/renderer/fastpath/`、`src/renderer/tex-backends/`、`docs/engineering/OPT/`、`scripts/test/opt-*.mjs`、`tests/renderer/{fastpath,tex-backends}/`、`tests/features/engine-math-backend.test.mjs`，并 `git checkout -- src/features/engine/matrix.ts tests/typst/worker-service.test.mjs`。
- 无持久化格式变化、无 assets-lock 变化、无 ABI 变化、无 Worker 协议变化。

## 9. 证据索引

| 类别 | 路径 |
|---|---|
| 架构契约 | [ARCHITECTURE-FREEZE.md](ARCHITECTURE-FREEZE.md) |
| 安全审计 | [audit/HOST-SECURITY-AUDIT.md](audit/HOST-SECURITY-AUDIT.md) |
| 独立验收 | [audit/INDEPENDENT-REVIEW.md](audit/INDEPENDENT-REVIEW.md) |
| 引擎矩阵 | [research/ENGINE-MATRIX.md](research/ENGINE-MATRIX.md) · `research/engine-matrix.json` |
| 性能基线 | [bench/BENCH-BASELINE.md](bench/BENCH-BASELINE.md) · `tmp/opt-bench/baseline.json` |
| 语法门禁 | [bench/TYPST-0131-SYNTAX-GATE.md](bench/TYPST-0131-SYNTAX-GATE.md) · `tmp/opt-bench/syntax-gate.json` |
| 优化后对照 | [bench/BENCH-AFTER.md](bench/BENCH-AFTER.md) |
| Fast path 语义 | [reports/FASTPATH-SEMANTICS.md](reports/FASTPATH-SEMANTICS.md) · `reports/FASTPATH-VERIFY-BROWSER.log` |
| Temml 评估 | [reports/TEMML-EVALUATION.md](reports/TEMML-EVALUATION.md) |
| 复跑入口 | `node scripts/test/opt-benchmark.mjs --json` · `node scripts/test/opt-bench-syntax-gate.mjs` · `node --test "tests/**/*.test.mjs"` |

## 10. 第二轮记录：依赖引入 + 保真度数据 + 宿主接线（2026-12-07）

### 10.1 用户裁决（本轮执行的授权边界）

| 事项 | 裁决 |
|---|---|
| 引入 `typlet@0.2.0` 为运行时依赖 | **是** |
| 授权宿主接线（默认关） | **是** |
| 保真度取舍 | **(b) 先做保真度工程再启用** |
| Temml 接线 | **否** |
| 接入深度 | **D1：默认关 + 设置项可选** |
| 含中文公式 | **强制走完整编译器**（保住内嵌 Noto CJK 的精确字形） |

### 10.2 依赖与发行合规（已完成）

- `bun add typlet@0.2.0` → `package.json` + `bun.lock` 各 3 行变更，生产依赖由 4 个变为 5 个。
- 随包法律文本：`public/licenses/typlet/{LICENSE, THIRD_PARTY_NOTICES.md, Apache-2.0.txt, W3C-2023.txt, SOURCE.json}`（逐字节复制 + sha256 记录在 `SOURCE.json`）。
- 发行门禁同步：`scripts/check-release.mjs` 的 `LEGAL_TEXT_PATHS` / `LICENSE_METADATA_PATHS`、`scripts/publication/npm-stage.mjs` 的同名数组、`docs/engineering/CURRENT-BASELINE.json` 重新生成、`CREDITS.md` 明确记录"本轮引入 typlet、未引入 temml"。
- **不锁进 `scripts/assets-lock.json`**：那张表是 Worker 的 25 项"字体 + WASM"运行资产，语义不同；新增 `RUNTIME_VENDOR_FILES = ['vendor/typlet-mathml.js']` 由 npm stage 与 release 校验覆盖。

### 10.3 保真度数据（OPT-FID-01，四臂 A/B，8 夹具）

结论：**没有一臂达到 ±15%**——MathML 8/8、MathML+对齐 CSS 8/8、Typlet HTML 8/8、HTML+document 字体 8/8 mismatch。因此：

- **HTML 通道否决**（还要额外 545 KB 字体、inline `style` 会突破我们的净化白名单）。
- 系统性 ~18–20% 尺度差是主因（em 基准/字号），矩阵类 MathML 宽差达 40%。
- shadow root 隔离成立（宿主选择器未穿透），但**相对字体 URL 依赖页面位置**，生产必须用绝对 URL。
- CJK 在 HTML 通道下仍是"浏览器字体、一字一 em"近似（Typlet 自身告警原文已存档）→ 独立佐证 CJK 全回退决策。

→ 采用 **MathML 通道**（70 KB、无字体、无 CSS、无 GUST 义务），并把"排版与 Typst 不同"**显式写进开关说明**，定位为性能选项而非透明优化。

### 10.4 接线实现（D1，默认 off）

- 新增 `src/renderer/light-math-presentation.ts`（挂载/呈现/幂等/清理，5 例无 DOM 测试）。
- `src/index.ts`：`light_math_render()` 平行分支 + `light_math_cache`（上限 256，键带 `|typlet@0.2.0|mathml`）+ 设置面板"轻量数学渲染（实验）"开关 + `set_light_math()` 切档重渲染。
- 升级/回退规则：`raw`、依赖附件（`plan.refs`）、`classifySource !== "plain"`（含 CJK/循环/宏/文档级/版本偏斜）、净化失败、渲染失败 → 一律回完整 Worker；失败不写成功缓存。
- **没有**修改 `scheduler.ts` / `cache.ts` / `TypstCompileResult` / `createRenderKey` / 键版本（详见 [ARCHITECTURE-FREEZE §9](ARCHITECTURE-FREEZE.md) 的差异说明）。

### 10.5 发行架构：按需加载，不进主 bundle

- `vite` 插件（`typletAssetPlugin`）在 `writeBundle` 把 `node_modules/typlet/dist/mathml.js` 发到 `dist/vendor/typlet-mathml.js`（240,049 B）。放 `closeBundle` 会被 release ZIP 抢先打包而漏文件（实测 gate 报 `archive is missing 1 dist file`）。
- 运行期 `import(/* @vite-ignore */ \`${asset_base_url}vendor/typlet-mathml.js\`)`：同源、无 eval、无 `blob:`，与 wasm/字体共用 asset base。
- **实测代价**：`dist/index.js` 由 522,479 → 545,933 B（brotli 142,956 → 149,120 B，**+6.2 KB** 给所有用户）；typlet 本体 240,049 B（gzip ≈ 84 KB）**只在开关打开、首个公式出现时才下载**。
  > 若把 typlet 内联进主 bundle（早期尝试过），index.js 会 +173 KB 且默认关闭的用户也要付——已通过运行期拼装 specifier 阻止打包器静态解析。

### 10.6 验证（真实退出码）

| 命令 | 结果 | 退出码 |
|---|---|---:|
| `node --test "tests/**/*.test.mjs"` | **2486 tests / 2474 pass / 0 fail / 12 skipped** | **0** |
| `npx tsc --noEmit -p tsconfig.json` | 无错误 | **0** |
| `node scripts/test/local-verify.mjs --skip-tests` | `pass:true`，73 文件，gate 0 错误，smoke 6/6，npmStage 73 文件 / 62,294,389 B，reconcile ok | **0** |
| 发行资产可加载性 | `import(dist/vendor/typlet-mathml.js)` → `renderToResult` 输出 322 B MathML，version 0.2.0 / typstVersion 0.15.1 | **0** |

12 个 skip 全部有打印原因（11 个 DOM 段 + 1 个真实 Temml 未 vendored）；真实 Typlet conformance 因依赖已安装而**不再 skip**。

### 10.7 仍开（不得当成已完成）

1. **真机验收**：本环境无 SiYuan 宿主（`~/.config/siyuan` 有历史记录，但桌面构建已不在磁盘、内核未运行），开关开/关、块级高度、inline 基线、表格单元格、导出/剪贴板均未在真实宿主验证。
2. **保真度**：8/8 mismatch 未收敛；opt-in 且带显式说明是当前唯一诚实形态。
3. `rendered 带警告` 类别仍不可达（classify-first 会把告警用例先判 uncertain）。
4. INDEPENDENT-REVIEW 的 F-05…F-08/F-10。
