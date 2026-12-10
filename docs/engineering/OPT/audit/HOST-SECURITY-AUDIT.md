# SA-06 宿主兼容与安全审计（OPT-S01）：Temml 后端 / MathML fast path 实现前边界冻结

| 项 | 值 |
| --- | --- |
| 任务 | OPT-S01 · SA-06 Host Compatibility & Security Auditor |
| 仓库基线 | `siyuan-typst-plugin` @ `3acdf71c4da63e0a830a38610bef6c6aeacda4a8`（`main`，审计开始时工作树 clean） |
| 审计日期 | 2026-12-06（Asia/Shanghai） |
| 审计性质 | **只读**。未修改生产代码/测试/生成物，未格式化，未运行构建、未安装依赖、未联网。 |
| 变更范围 | 仅本文件（`docs/engineering/OPT/audit/HOST-SECURITY-AUDIT.md`） |
| 工作树说明 | 审计开始时（2026-12-06 23:10）`git status --porcelain` 为**空**；`git diff --stat` 在审计结束时仍为空（**无任何被跟踪文件被修改**）。审计期间出现若干**非本审计创建**的未跟踪文件，属并行任务产物（`scripts/test/opt-bench-fixtures.mjs` 23:18:49、`opt-bench-engine.mjs` 23:23:03、`opt-benchmark.mjs` 23:28:20）；本审计未把它们作为证据，也未修改它们。 |
| 证据等级 | 全部结论标注 `file:line`。无法用仓库证据判定的写入 §6 unknown，**不做推测性断言**。 |

> 阅读约定：本文引用的 `src/index.ts` 行号基于上述 HEAD；该文件 6544 行、仍在演进，行号漂移风险见 `docs/security/threat-model.md:5` 的既有提醒。引用均附符号名以抵抗漂移。

---

## 1. 结论

**结论：BLOCKED（有条件放行）** —— 两种新后端在**当前抽象**下均不可直接实现；必须先把「后端身份（backend identity）」提升为一等维度，才能合法接入。这不是「代码质量差」，而是**抽象里没有第三个引擎的位置**，具体是三处封闭点：

1. **引擎判定是二值枚举**：`RenderMode = "katex-first" | "typst-first"`（`src/index.ts:183`）、`DocumentEngineDecision` 只有 `"katex" | "typst"`（`src/index.ts:1621-1626`）。`resolve_typst` 用 `return null` 表达「交给宿主 KaTeX」（`src/index.ts:2403-2481`，例如 `:2429`、`:2445`、`:2459`）；这个 `null` 在 15+ 处被当作「宿主 KaTeX 负责」的语义使用（`canRender` 的 `resolved === null` 分支 → `:4837-4841`；同键已交 KaTeX 的豁免分支 `:4853-4858`；CSS 可见性门 `:6459-6463`；`expose_block_katex_override` `:2803-2806`）。第三个后端没有位置。
2. **渲染键硬编码了引擎与输出格式**：`createRenderKey` 在键里写死 `engine: "typst"`（`src/index.ts:413`）与 `output: RENDER_OUTPUT_FORMAT`，而 `RENDER_OUTPUT_FORMAT = "svg"`（`src/index.ts:352`, `:437`）。同源同 display 的 SVG 结果与 MathML/HTML 结果会落到**同一个缓存键** → 跨后端串味。`StringLruCache` 只是字符串 KV，不做语义校验（`src/renderer/cache.ts:83-153`；实例 `src/index.ts:300-303`）。
3. **编译结果联合类型对成功形态是封闭的**：`TypstCompileSuccess = { kind:"success"; svg: string; ... }`（`src/typst/worker-service.ts:50-56`），`TypstCompileResult` 是它的封闭并集（`:81-84`）。下游全部按「SVG 字符串」消费：调度器按 UTF-8 字节计量（`:113-119`）、挂载走 `mountSanitizedSvg`（`src/renderer/svg-presentation.ts:154-204`）、缓存只存序列化 SVG（`src/index.ts:2707-2714`）。

**可安全扩展的抽象**（详见 §2 矩阵与 §5 验收清单）：

- **调度器 / 请求门控 / 代际**：`CompileScheduler` 与 `CompileSchedulerAdapter` 对「结果是什么」完全无类型假设（`src/renderer/scheduler.ts:100-453`、`src/renderer/compile-scheduler-adapter.ts:122-366`）。新后端只要挂同一个 `execute` 入口，revision/generation/cancel/背压全部继承，**无需改动**。
- **既有跨引擎键的样板**：文档导出路径**已经**实现了「多引擎 + 显式 output token」的键（`src/index.ts:5331-5333` 用 `engine:"katex", output:"mathml-core-v1"`；`:5364-5366` 用 `engine:"typst", output:"static-svg-v1"`）。这是**唯一现成的、可照抄的合法多后端键样板**。
- **净化器的「重建式」架构**：`sanitizeSvg` 是 rebuild-not-strip（解析 → 分析 → 用 `createElementNS` 重建 → 序列化，`src/renderer/svg-sanitizer.ts:830-847`, `:887-946`），这个**架构**可复用；但它内部的白名单与命名空间判定是 SVG 专属（`:79-99`, `:393-395`, `:839-841`），**不可复用**。
- **registry 接口形状**：`canRender/render/isRendered/release`（`src/index.ts:4828-4871`）与 context 字段（`:207-219`）足以承载新后端，**无需改宿主补丁**。

**必须拒绝的三条红线**（无论哪种后端）：

- 覆盖 `window.katex` / 给 KaTeX 打原型猴补丁 —— 仓库目前**完全没有**这类代码（全仓 grep `window.katex`、`globalThis.katex` 无写入点；唯一读取点是导出的 `host.katex`，`src/features/formula-export/native-katex-export.ts:4`, `:51`, `:73-76`, `:89`），这是既有资产，不得为 Temml 破坏。
- 把 MathML/HTML 直接写进**非 shadow 的活 DOM**（`innerHTML`/`replaceChildren` 到公式节点本体）。既有约定是 open shadow root（`src/renderer/render-preview.ts:145-158`）。
- 静默引入公开发布产物：新依赖不做 CREDITS / SBOM / 许可文本 / 锁清单同步即进包 —— 现有 `check:release` **不会**捕获（`scripts/check-release.mjs` 无任何 dependencies/SBOM 检查，见 §3.5）。

**放行条件（摘要）**：完成 §5 的 `AC-01`…`AC-24`，其中 `AC-01`…`AC-05` 是阻塞项（backend identity 贯通、结果联合扩展、净化 profile、键版本 bump、导出/剪贴板一致性声明）。任一缺失即不得进入实现。

---

## 2. 边界矩阵（能力 / 接入层 / 允许 / 禁止）

| # | 能力 | 接入层（代码位置） | 允许 | 禁止 |
| --- | --- | --- | --- | --- |
| B-01 | TeX 意图新增 Temml 后端 | 引擎决议层：`resolve_typst` 及其 `null` 语义（`src/index.ts:2403-2481`）、`document_engine_decision`（`:1628-1649`） | 把 `"katex" \| "typst"` 扩为 `{ engine, backend }` 二维；`null` 语义**保持不变**（仍是「宿主 KaTeX」），Temml 走**非 null 的新 decision** | 复用 `"katex"` 表示 Temml；改 `render_mode` 字符串语义；让 `resolve_typst` 返回 `null` 却由插件渲染 |
| B-02 | TeX 意图下替换宿主 KaTeX 的屏幕输出 | patched registry（`src/index.ts:4828-4873`） | registry 的 `canRender` 对 Tex 意图返回 true 并自己渲染 | 依赖 registry 获得「全局接管 TeX」的保证 —— registry 只在 Typst 认领语义下被本插件使用，且 **Tex 路径当前完全不走插件**（`resolve_typst` 返回 `null` 即交还宿主） |
| B-03 | 覆盖 / 猴补丁宿主 KaTeX | `window.katex`、`katex.renderToString` | 只读探测（既有：`native-katex-export.ts:73-76`，且带 `assertCurrent` `:88-90`） | 任何写 `window.katex`、改 `KaTeX.prototype`、替换 `renderToString`。这会同时污染宿主的剪贴板 MathML 路径（`docs/engineering/R4_GLOBAL_RENDER_CONTRACT.md:75`）与导出路径 |
| B-04 | Typst 意图轻量 MathML/HTML fast path | 主线程渲染 + 提交（`src/index.ts:3531` `mountSanitizedSvg`；`:3572` `render_block_once`；`:3748` `render_inline_once`） | 新增独立的「非 SVG 结果」提交函数，与 `mountSanitizedSvg` 并列；输出仍进 open shadow root | 把 MathML 塞进 `svg: string` 结果字段；复用 `mountSanitizedSvg`（它强制 `tagName === "svg"`：`src/renderer/svg-presentation.ts:60-71`, `:176-191`）；写到元素本体 |
| B-05 | 新增 MathML 净化 profile | 与 `src/renderer/svg-sanitizer.ts` 并列的新模块 | 复制其「预检 → 重建 → 序列化 → 预算」架构 | 复用 `allowedChildElements`/`allowedAttributes`（`svg-sanitizer.ts:79-99`，无 `math`/`mi`/`mrow`）；放宽 `namespaceURI === svgNamespace` 判定（`:393-395`, `:839-841`）；直接复用 `safeExportMathMl`（`src/features/formula-export/export-mathml.ts:15-48`）作为渲染期净化器 —— 它抛 `FormulaExportFailure`、用 HTML 解析（`:19-20`）、且零测试 |
| B-06 | 复用现有 SVG 净化器 | `sanitizeSvg` | 复用（SVG 后端不变时） | 把 SVG 白名单「顺带」扩到 MathML —— 会把 `annotation-xml`/`href` 一类向量带进来 |
| B-07 | 新后端进 Worker | `src/typst/worker-service.ts:179`（`new Worker(..., {type:"module"})`） | 不需要；纯 JS 后端留在主线程 | 为 Temml/HTML fast path 新增 Worker —— 纯 JS 无隔离收益，却多一份 CSP/生命周期负担 |
| B-08 | 新增 npm 运行依赖 | `package.json` / `vite.config.ts:92-96` | 增加**纯 ESM、无 wasm、无可执行二进制**的依赖，并同步 §5 的清单 | 引入需要 `blob:` worker、`eval`/`new Function`、二次 `script` 加载的依赖（触碰 `script-src`）；引入自带字体/二进制的依赖而不走 assets-lock |
| B-09 | 缓存键 | `createRenderKey`（`src/index.ts:399-442`）、`compileContextKeyVersion`（`src/renderer/cache.ts:54-55`） | 增加 `backend`/`output` 维度 + bump key 版本前缀 | 让两个后端共用同一键；在 `StringLruCache` 里混存 SVG 与 MathML 字符串而不区分 |
| B-10 | 调度 / 取消 / 代际 | `CompileScheduler`（`src/renderer/scheduler.ts`）、`CompileSchedulerAdapter`（`src/renderer/compile-scheduler-adapter.ts`）、`compile_through_scheduler`（`src/index.ts:3334-3396`） | 新后端注册自己的 `execute`，共用同一 consumer/revision/generation | 绕过 `dispatch_compile`（`src/index.ts:3190-3196`，「唯一的编译出口」）另开一条不受调度约束的路径 |
| B-11 | 宿主重渲染 / KaTeX 回退 | `host_math_render`（`src/index.ts:1140-1167`） | 继续用 `ProtyleMethod.mathRender` → `window.Protyle` 的降级顺序 | 自己造 DOM 克隆或 `innerHTML` 复原 |
| B-12 | 导出 / 剪贴板引擎一致性 | 文档导出 `resolveEngine`（`src/index.ts:5309-5319`）、`native-katex-export`（`src/features/formula-export/native-katex-export.ts:91-102`） | 新后端**只**在屏幕渲染生效，并在实现文档中显式列出「导出/剪贴板仍为宿主 KaTeX」的差异 | 声称屏幕与导出/剪贴板一致 —— 导出用宿主 KaTeX 的 `output:"mathml"`（`:98`），剪贴板用宿主 KaTeX 的 `output:"mathml"`（`R4…md:75`），二者**不经过插件**，无法被 Temml 覆盖 |

---

## 3. 逐条证据

### 3.1 Q1：两条宿主路径的真实接入点差异；Temml 可合法承载的层

**路径 A：stock DOM adapter（官方思源，无 registry）**

- 判定与回退：`src/index.ts:4817-4820` 注释「patched 版 SiYuan 的 mathRender 会在同步过滤阶段询问 canRender…**官方版思源无此 API，自动回退到上面的观察器 DOM 接管路径**」；探测条件 `src/index.ts:4821-4824`（`registry_api` + `typeof … registerMathRenderer === "function" && typeof … unregisterMathRenderer === "function"`）。
- 接管方式：每个 protyle 一个 `MutationObserver`（`src/index.ts:4777` 创建，`:4803-4809` observe `p.contentElement`，`:4810-4813` 额外 observe 外层 `.protyle` 的 `data-node-id`/`data-doc-id`）。
- 回退给宿主：`host_math_render`（`src/index.ts:1140-1167`）先试 `siyuanApi.ProtyleMethod.mathRender`，再退 `window.Protyle`（`:1148-1152`），注释 `:1145-1148` 明确「frozen Web 只有 `ProtyleMethod`，包括 release/unload 时的纯 KaTeX 复原」。
- 可见性耦合：`KATEX_FALLBACK_ATTR = "data-typst-katex-fallback"`（`:1300`），`mark_katex_fallback`（`:2793-2800`），`request_katex_fallback`（`:2808-2823`）。CSS 规则按「未认领 且 无 fallback 豁免 → `color: transparent`」隐藏未渲染公式（`:6459-6463`）。

**路径 B：siyuan-patch renderer registry**

- 注册：`registry_api.registerMathRenderer("siyuan-typst-math", { canRender, render, isRendered, release })`（`src/index.ts:4828-4871`），成功后日志 `:4873`。
- context 形状（插件侧类型）：`src/index.ts:207-219` —— `element`、`source/mathContent`、`isBlock`、`maxWidth`、`applyInlineMathBoundaries`、`signal`、`surface`、`rootID`、`docMode`、`docAttributes`。
- `context.signal` **确实被消费**：`render_registry_call`（`src/index.ts:3998-4028`，abort 监听 `:4022-4028`，abandon 分支 `:4038-4043`）。但**重放路径不带 signal**：`RegistryRenderOptions = Pick<MathRenderContext, "surface"|"rootID"|"docMode"|"docAttributes">`（`src/index.ts:1139`），`registry_replay_options`（`:4111-4119`）。
- 宿主契约是**设计态**，不是已实现事实：`docs/engineering/R4_GLOBAL_RENDER_CONTRACT.md:114-148` 为 proposal（新增 `surface/rootID/docMode/docAttributes/signal/isConnected`）；`:88-112` 列出 G1–G12 现状缺口，其中 `:100` G6「**没有取消信号**」与 `:92` G2「canRender 依赖活 DOM」说明补丁侧接口未定型。
- 补丁接入面**不是全平台**：`docs/engineering/R5-PATCH-BASELINE-20261129.md:6-7` —— Docker 发布应用数学 registry，**Windows 工作流明确不应用它**。

**接入点差异汇总（决定性差异）**

| 维度 | stock DOM adapter | patched registry |
| --- | --- | --- |
| 谁决定「该不该渲染」 | 插件自己（observer + `resolve_typst`） | 宿主同步问 `canRender`（`src/index.ts:4830`） |
| 时序 | 变更后异步扫描 | `mathRender` 同步过滤阶段，早于 KaTeX 加载（`R4…md:152`） |
| 取消 | 插件自建 `RenderRequestGate`（`src/renderer/render-requests.ts:95-184`） | 同上 **+** `context.signal`（`src/index.ts:3998`） |
| 回退责任 | 插件主动 `host_math_render`（`:2814-2822`） | 宿主在同一次调用内回退（`src/index.ts:4003`, `:4068`；`fallback_global_errors` `:4827`） |
| 与 TeX 的关系 | 完全不参与：`resolve_typst` 返回 `null` → `canRender` false → 宿主 KaTeX | 同左 |

**结论（Q1）**：在 TeX 意图下切换 Temml，**唯一能合法承载的层是「引擎决议 + 插件自有的 TeX 渲染后端」**，即给 `resolve_typst` 的返回值增加第三种「由插件渲染 Tex」的 decision，**两条宿主路径共用同一决议**。不可承载的层与理由：

- **registry 层不能单独承载**：registry 只在路径 B 存在；路径 A 没有任何 registry。若把 Temml 挂在 registry 上，路径 A 的 TeX 仍然走宿主 KaTeX → 两个宿主渲染不同（同一份源码，Linux Electron 和 patched Web 显示不同公式）。这直接违反 `compiler-service-contract` 的「引擎判定结果进入渲染键…同一源不得在刷新间反复切换引擎」（`docs/architecture/compiler-service-contract.md:160-163`，`:202` 同义要求）。
- **DOM adapter 层不能单独承载**：DOM 路径拿不到 `surface/docMode/docAttributes` 的宿主权威值，只能靠 DOM 推断（`src/renderer/render-surface.ts:116-161`）。TeX 渲染需要与 Typst 相同的键输入（`surface`、`maxWidth`），否则同一公式在不同表面产生不同键。
- **禁止项落地方式**：`window.katex` 覆盖/原型猴补丁在本仓库**没有先例**（全仓无写入点；`native-katex-export.ts:89` 的 `host.katex!==renderer` 是**只读一致性断言**，恰是反例——它在检测宿主是否换了实例，而不是替换它）。落地约束：新增代码**不得**出现对 `window.katex`/`globalThis.katex` 的任何赋值或 `renderToString` 替换；若需要 KaTeX 能力，只能通过 `host.katex` 只读调用并保留 `assertCurrent` 式身份校验。建议加一条源码级门禁断言（见 `AC-16`）。

### 3.2 Q2：CSP 与 Worker 契约；Temml（纯 JS）与 MathML fast path 是否触碰边界

**CSP 事实（实测，非声明）**

- 强制策略原文：`docs/compatibility/legacy-sdk-csp.md:85`（2026-11-29 packaged 段；节标题 `:96`）—— `Content-Security-Policy: default-src 'self'; script-src 'self' 'unsafe-inline' 'wasm-unsafe-eval'; style-src 'self' 'unsafe-inline'; connect-src 'self'; img-src 'self' data:; font-src 'self'; object-src 'none'; base-uri 'none'; worker-src 'self'`。历史夹具策略见 `:24-29`（同一节记录 `'unsafe-eval'` 缺失导致的 `EvalError`），关键澄清见 `:49`「`wasm-unsafe-eval` **不是** JavaScript `new Function` 的许可」。
- 机读证据：`docs/engineering/evidence/E1-04/worker-strict-csp-packaged.json` → `status: "PASS strict packaged browser Worker and native root hosts; parent open for reverse-proxy prefix"`；`strict.policy` 同上；`strict.canary = { allowed:false, name:"EvalError", message:"Evaluating a string as JavaScript violates ... 'unsafe-eval'" }`。
- **覆盖边界（重要）**：同文件 `notCovered` 明确「真实 SiYuan 的 CSP（内核不发 CSP 头）」「Electron 桌面壳」「移动端」（`docs/engineering/evidence/E1-04/strict-csp-current-artifact.json` 的 `notCovered` 数组）；`docs/security/threat-model.md:78` 也记「宿主 CSP/meta 是否存在、事件属性是否实际执行**未实测**」。→ 真实宿主 CSP **unknown**（§6）。

**Worker 契约**

- 真实文件 URL，非 blob：`src/typst/worker-service.ts:179`（`new Worker(workerUrl, { type: "module" })`）；URL 由 `getTypstWorkerUrl` 拼接并校验（`src/typst/worker-url.ts:77-80`），校验包含：必须 http(s) 或站内绝对路径、无凭据、无 `?`/`#`、无 `%`/重复斜杠/点段、路径必须以 `/plugins/<name>/` 结尾（`:22-75`）。
- 构建期产物名固定：`vite.config.ts:75-84`（`worker.format:"es"`、`entryFileNames:"typst-worker.mjs"`、`inlineDynamicImports:true`）。
- `blob:` 只用于**下载**，不用于 Worker：`URL.createObjectURL` 出现于 `src/features/typst-document/compile-panel.ts:114,176`、`src/features/typst-document/dialog.ts:145`、`src/index.ts:1882,4432,4456,4561,5992,6212` — 均为 Blob 下载/预览 URL，与 Worker 无关。故 `worker-src 'self'` 足够。
- 资产同源拉取并逐项校验 size+SHA-256：`src/typst/worker-client.ts:438-443`。

**WASM 与 eval**

- `wasm-unsafe-eval` 是**必需**的（`legacy-sdk-csp.md` 的 2026-11-29 段与 E1-04 证据的 policy 均含该 token；`docs/compatibility/legacy-sdk-csp.md` 亦有 `'unsafe-eval'` 不足的实测 EvalError 记录）。
- 插件用**构建期改写**把 wasm-bindgen 的 `new Function` 从 Worker 产物中彻底消除：`scripts/typst-worker-csp-plugin.ts:3-13`（仅三个精确 descriptor 站点）、`:56-67`（改写为 `__typstAuditedWasmFunction` 导入）、`:69-81`（`generateBundle` 若仍残留 `Function`/`eval` 直接 `this.error`），静态等价物 `src/typst/wasm-bindgen-static-functions.ts:5-19`，未知 descriptor 抛错（`:18`）。
- 该门禁**只作用于 Worker chunk**（`vite.config.ts:77` 的 `worker.plugins`），主入口 `index.js`（`:92-96`, `:128-131`）**没有**同等门禁 → 若新依赖把 `new Function` 带进主包，当前构建**不会**报警（见风险 R-06）。

**WebCrypto**

- `crypto.subtle.digest("SHA-256", ...)` 用于资产校验：`src/typst/runtime-assets.ts:30-36`；不可用即抛（`:31-33`），能力探测 `webCryptoUnavailable()`（`:23-24`），用户提示 `:27-28`；安全上下文要求见 `README.en.md:47`。

**对两个新后端的影响（判定）**

| 新后端 | 是否触碰 CSP 边界 | 依据 |
| --- | --- | --- |
| Temml（纯 JS，主线程） | **不触碰** `script-src`/`worker-src`/WASM 三条 | 由 vite 打进 `index.js` 同一 bundle（`vite.config.ts:92-96`, `:128-131`），不新增 `script` 标签、不新增 Worker、不新增 `eval`（前提：依赖自身无 `new Function`，需在 vendor 时验证） |
| Typst MathML/HTML fast path | **不触碰**，且**顺带解除 WebCrypto 依赖** | fast path 不需要资产校验，因此在「非安全上下文」（`http://<lan-ip>:6806`，`README.en.md:47`）下可渲染，而 Typst 全量 WASM 路径会退回 KaTeX（`runtime-assets.ts:27-28`） |
| 二者的**新增风险** | 若引入「按需加载 Temml 的二次 `script`」或「`blob:` worker」即触碰 `script-src`/`worker-src` | `script-src 'self' 'unsafe-inline'` 允许同源脚本，但**不允许** `eval`；`worker-src 'self'` **不允许** `blob:` worker |

**结论（Q2）**：Temml 与 MathML fast path 均**不触碰**已实测的 CSP 边界，前提是三条硬约束：(a) 通过构建期打包进入既有 bundle，不新增运行时 `script` 注入；(b) 不引入 `eval`/`new Function`（主包无门禁，须人工核查 + 新增门禁）；(c) 不新增 Worker，尤其不用 `blob:`。另需注意 fast path 的**能力差异必须显式暴露**，不能因为它在非安全上下文下可用就静默替代 Typst 全量引擎（见 `INV-11`）。

### 3.3 Q3：MathML/HTML 输出的安全面；净化断言清单

**现有 SVG 净化器可复用性裁定**

- **架构可用**：`sanitizeSvg` 是 rebuild-not-strip —— 预检（`svg-sanitizer.ts:296-310` 拒绝 DOCTYPE/PI；`:246-288` 解析前扫 `on*`）、`analyzeTree`（`:429-433`）、用 `implementation.createDocument` + `createElementNS` **重建**（`:914-924`, `:843`）、最后序列化（`:930-938`）。ID 全部重映射到作用域前缀（`:404-409`, `:789-795`），杜绝 `id` 冲突与选择器污染。
- **白名单不可复用**：`allowedChildElements`（`:79-86`）是 SVG 标签集合（`path/g/defs/use/...`），`allowedAttributes`（`:88-99`）是 SVG 属性集合；**没有** `math`/`mrow`/`mi`/`mfrac`/`semantics` 等。
- **命名空间判定是硬门**：`analyzeElement` 只把「`namespaceURI === svgNamespace` 且（根为 `svg` 或标签在白名单）」视为存活（`:393-395`）；`buildNode` 对非 SVG 命名空间的元素**整棵丢弃**（`:839-841`）。→ 直接用现有函数处理 MathML，结果是**空输出**（既不是通过也不是拒绝）。
- **挂载函数也是 SVG 专属**：`mountSanitizedSvg` 要求 root `tagName === "svg"`（`svg-presentation.ts:60-71`, `:176-191`），并在挂载前校验 `data-width`/`data-height`/`viewBox` 几何（`:127-152`, `:197`）。MathML 没有等价几何属性 → 必须另写提交函数。

**MathML 特有的注入向量（需断言的攻击面）**

| 向量 | 机理 | 现有 SVG 净化器是否覆盖 | 断言要求 |
| --- | --- | --- | --- |
| `annotation-xml` | MathML 的 HTML 集成点；`encoding="text/html"` 时子节点按 HTML 解析，可带 `<script>`/事件属性/`<iframe>` | **不覆盖**（元素白名单根本没有该标签 → 丢弃；但名为「丢弃」而非「显式拒绝」，无法与「不认识的合法标签」区分） | **显式拒绝**并计入 `removedElements`，且必须**拒绝整个 `semantics` 子树**或明确策略（见 AC-09） |
| `href` / `xlink:href` | MathML Core 允许在任意元素上挂 `href`；`javascript:` URL → 执行 | 部分：`allowedAttributes` 含 `href`（`:97`）但仅对 `<image>` 走 data-URI 白名单、其余只接受**片段引用**（`:731-753`, `:779-788`）。MathML 无同名语义，直接复用会把 `href` 当片段引用处理 | 白名单**不含** `href`；如确需 `href`（如 `\href{url}{x}`），只接受 `https?://` 且强制 `rel`/`target`，或直接不支持 |
| `style` 属性 | `background:url(javascript:…)`、`expression()`、`-moz-binding`、`behavior:url()` | 有值重建（`sanitizeStyleAttribute` `:631-634` → `sanitizeCssValue` `:585-606`），但属性名白名单（`:120-125`）是 CSS 属性白名单，**不是** MathML 属性 | 新 profile **不含** `style` 属性；若需要，必须复用 `sanitizeCssValue` 的逐属性重建（不可整串透传） |
| `foreignObject`（若 HTML fast path 混入 SVG） | SVG 内的 HTML 容器，可带任意 HTML | SVG 侧**不在** `allowedChildElements`（`:79-86`），会被丢弃 | 新 profile 亦**禁止**；若 fast path 产 HTML，则 HTML 走独立 profile，绝不与 MathML 混用一套白名单 |
| **DOM 克隆时的事件属性** | `cloneNode(true)` 复制 `onclick=` 等**属性**（监听器不复制），插入文档后内联属性**会**生效 | 净化器有**双重**防线：解析前拒绝（`isEventAttributeName` `:200-202`，在 `readStartTag` `:223` 触发 `active-content-forbidden`）+ 重建时再次丢弃（`copyAttributes` `:764`） | 新 profile 必须保持**双重**（预检 + 重建），只做一层不够：预检保护「浏览器解析器从未见到」这一点 |
| XML 声明/DTD/实体 | `<!DOCTYPE` + 实体展开（billion laughs / 外部实体） | 有：`scanMarkupDeclarations` `:299-306`、`validateDocumentEnvelope` `:877-885`（`doctype-forbidden` / `processing-instruction-forbidden`） | 继承 |
| `id`/`name` DOM clobbering | `id` 与 `document.<name>`/`window.<name>` 冲突，或与宿主 CSS 选择器冲突 | 有：ID 全部重写为 `<scope>-i<N>`（`:404-409`, `:789-795`）；`name` 不在白名单 | 继承 |
| 尺寸/预算 DoS | 超大节点数/深度/属性数/属性值 | 有：`:5-13` 默认值、`:386-411` 限额检查、`:406-409` 输出字节上限（8 MiB） | 继承并调小（MathML 有更紧凑的放大向量，如嵌套 `mfrac`） |
| 命名空间混淆 / mXSS | HTML 解析器与 XML 解析器对 `math`+`svg`+`mtext` 的处理不同；`<math><mtext><style>` 类解析差异 | 现有实现用 `DOMParser("image/svg+xml")`（`:869`）即 **XML 解析**；重建使用 `createElementNS` 而非 `innerHTML` | 新 profile 必须同样用 **XML 解析 + createElementNS 重建**；**禁止**沿用 `safeExportMathMl` 的 `template.innerHTML` HTML 解析（`export-mathml.ts:19-20`） |

**「新增后端输出必须通过的净化断言清单」**（可直接作为测试用例名）

> 适用于 Temml 输出与 MathML fast path 输出；`profile` 指新写的 MathML profile。

- **NM-01 根唯一且命名空间正确**：输出恰好 1 个根，`localName === "math"`，`namespaceURI === "http://www.w3.org/1998/Math/MathML"`；否则 fail-closed。
- **NM-02 元素白名单闭集**：任何不在 profile 白名单内的元素（含 `script`/`style`/`iframe`/`object`/`embed`/`foreignObject`/`annotation-xml`/`maction`）被**丢弃且计数**；不做「未知标签保留」。
- **NM-03 属性白名单闭集**：任何不在白名单内的属性被丢弃；`style`/`on*`/`href`/`xlink:href`/`id`/`name` 不在默认白名单。
- **NM-04 事件属性双重拒绝**：`on*` 在**解析前**（文本预检）即拒绝整份输入，且重建时再丢一次；断言两个分支各有独立用例。
- **NM-05 禁 DTD/实体/PI/XML 声明之外的 PI**：含 `<!DOCTYPE …>`、`<!ENTITY`、`<?xml-stylesheet` 的输入一律拒绝。
- **NM-06 解析器类型**：必须用 XML 解析器；断言传入 `<math><mtext><style>` 不会产生 HTML `<style>` 元素残留。
- **NM-07 `annotation` 仅文本**：`annotation` 子节点若含元素（哪怕合法 MathML）→ 拒绝或丢弃整棵；`encoding` 仅允许 `application/x-tex`（沿用 `export-mathml.ts:35-37`, `:44` 的既有口径）。
- **NM-08 `semantics` 降级规则**：`semantics` 只保留第一个 presentation 子节点 + 允许的 `annotation`；其余 `annotation-xml` 一律丢弃。
- **NM-09 无外部资源**：输出不含任何 `http(s):`/`file:`/相对路径引用；`img-src 'self' data:` 的白名单只对**内嵌 base64 位图**开放（与 `embeddedImagePattern` `:730` 同口径），MathML 侧默认不开放。
- **NM-10 无 CSS/无内联样式**：输出不含 `<style>` 元素；`style` 属性不出现（若将来需要，只允许逐属性重建后的值，复用 `sanitizeCssValue`）。
- **NM-11 预算**：节点数/深度/属性数/属性值长度/输出 UTF-8 字节均有上限，超限 fail-closed（对齐 `:5-13` 与 worker 的 8 MiB 口径 `src/typst/worker-service.ts:113-119`）。
- **NM-12 序列化后不可再解析出脚本**：对**序列化结果**再跑一遍 `DOMParser` 并断言元素/属性集合与白名单一致（防御序列化器差异导致的二次注入）。
- **NM-13 净化后只走 `importNode`**：挂载路径必须 `document.importNode(sanitizedElement, true)` 后再 `replaceChildren`（沿用 `svg-presentation.ts:185`, `:199`），**禁止** `innerHTML = 净化后字符串`。
- **NM-14 信任标记可失效**：若采用「已净化标记」短路（参照 `svg-presentation.ts:5`、`:242-244`），MathML 必须使用**独立**标记且版本化；升级 profile 时旧标记必须失效（否则旧缓存/克隆节点绕过新净化）。
- **NM-15 克隆语义**：`cloneNode(true)` 得到的节点不带 shadow root（`render-preview.ts:80-86` 注释已确认）→ 必须被判定为「未渲染」并重渲染，不得把克隆体当已净化输出。
- **NM-16 导出注入面**：若输出进入导出 HTML，必须经过与 `safeExportMathMl` 同级（不低于）的重建；导出 HTML 自带 CSP `default-src 'none'; img-src …; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'`（`src/features/formula-export/document-export-files.ts:251`）**不能替代**净化（CSP 是纵深，不是替换）。

**现有 MathML 净化的实测缺口**：`safeExportMathMl`（`export-mathml.ts:15-48`）是仓库里唯一的 MathML 白名单，但**全仓测试对 `mathml` 零引用**（`grep -rl "mathml\|MathMl\|MathML" tests/` 退出码 1，无输出）。即：既有 MathML 路径**没有回归网**，新后端不能假定它「已经可靠」。

### 3.4 Q4：缓存 / 调度不变量（fast path 与 Temml 接入时必须保持）

以下 12 条为**接入前置不变量**，逐条附现有实现位置。「必须保持」= 新后端不得破坏、且必须显式验证。

| ID | 不变量 | 现有实现证据 | 新后端必须做什么 |
| --- | --- | --- | --- |
| INV-01 | **revision 单调**：同一 consumer（DOM 节点）的 revision 只增；低 revision 一律 `superseded` 且不写 DOM | `src/renderer/render-requests.ts:104-105`（`revision+1`）、`:86-88`、`:164-176`（`isCurrent`）；`src/renderer/scheduler.ts:153`（`revision < lastRevision → superseded`） | 复用同一 gate；不得为 fast path 另建 revision 空间 |
| INV-02 | **generation 隔离**：Worker 重建/换池后旧代际成功结果**一律当取消**，不提交 | `src/renderer/scheduler.ts:219-228`（`reset` → `generation+=1`）、`:389`（`job.generation !== this.generation` 丢弃）；`src/renderer/compile-scheduler-adapter.ts:309-313`（success + stale generation → cancelled）；`src/index.ts:3365-3367` | Temml/fast path 若不走 Worker，仍需在提交前比对 `compile_scheduler.generation`，否则「切换后端」期间旧结果会挂到新状态上 |
| INV-03 | **cancel 隔离**：一个订阅者取消不伤害同 key 的其他订阅者 | `scheduler.ts:304-309`（只 settle 自己）、`:301`（最后一个订阅者离开才 `retireJob`）；`compile-scheduler-adapter.ts:151-154`、`:181-190` | 同上；fast path 的同步渲染也必须可放弃（检查 `request.isCurrent()`） |
| INV-04 | **同 key 同 source 只执行一次**（跨节点去重） | `scheduler.ts:183-194`（`liveByKey` 复用 → `createSubscriber`）；`:172-180`（同 revision 复用订阅）；`:174`/`:187`（同 key 不同 source → `key-source-mismatch`） | 新后端的 key 必须**包含 backend 身份**，否则会把 SVG 任务与 MathML 任务合并（这是最危险的错误，因为它「看起来成功了」） |
| INV-05 | **缓存键组成完整**：source/display/mode/decision/模板版本/引擎版本/字体栈指纹/preamble/宏集合/预设/主题/后处理/输出格式/资产身份/依赖版本 | `src/index.ts:399-442`（`createRenderKey` 全字段）；`:317-343`（`render_asset_identity`）；`:448-457`（资源键 `resource_render_key`）；`src/renderer/cache.ts:249-272`（canonical 序列化 + 预算） | **必须增加 `backend` 与 `output` 两个维度**（当前 `engine:"typst"` 写死 `:413`、`output:"svg"` 写死 `:352/:437`），并 bump `compileContextKeyVersion`（`cache.ts:54-55`） |
| INV-06 | **失败不污染成功缓存**：只有「成功且无诊断」才写缓存 | `src/index.ts:3541-3549`（`if (request.isCurrent())` + `if (compiled.diagnostics?.length) {...} else { cache_presented_svg(...) }`）；`cache_presented_svg` `:2707-2714`；诊断分支 `:3501-3519` 不写缓存；基础设施错误 `:3551-3568` 不写缓存 | 新后端同样只在提交成功后写；MathML 字符串**不得**与 SVG 字符串混用同一 LRU 键空间 |
| INV-07 | **提交前最后一道 revision 校验**：提交路径上至少一次 `isCurrent()` / `packageScopeCurrent()` | `src/index.ts:3497-3500`、`:3521-3524`、`:3541`（三处）；`:3295-3296`（`execute` 入口 `if (stopped \|\| !request.isCurrent() \|\| !ready.packageScopeCurrent())`） | 新提交函数必须在 `replaceChildren` **之前**再查一次，不能只在入口查 |
| INV-08 | **旧结果保持**：新请求接管时，未提交的旧 run 不得回滚新输出；坏几何不得替换上次成功预览 | `src/index.ts:2732-2752`（`cleanup_claim_output`：`active_render_requests.get(element) !== request` 直接返回 `:2738-2741`；后继者接管时保留 last-good `:2742-2745`，注释「A queued successor owns recovery. Keep any last-good output until it gets a slot.」在 `:2744`）；`guardBlockPresentationPreview`（`:3537`） | 同上；MathML 提交失败时必须**保留**上一次成功的 SVG 或 MathML，不能清空 |
| INV-09 | **引擎切换期间不产生空白**：先释放认领再重扫 | `src/index.ts:1683-1719`（`set_render_mode` → `release_claims({removeHostClaim:true, rerender:true, clearFallbackExemption:true})` `:1706` → 逐 wysiwyg `sync_typst_math_flag` + `scan_element` `:1707-1710`）；`R4…md:178`（对应 G4 缺口） | 新增后端切换开关必须走同一条释放-重扫路径；不得只改内存标志 |
| INV-10 | **consumer 生命周期与 release 语义**：释放后不可复用；dispose 只清自己 | `scheduler.ts:149`（`releasedConsumers` → `consumer-released`）、`:241-250`（`releaseConsumer`）；`compile-scheduler-adapter.ts:205-213`；`src/index.ts:3787-3846`（`release_claim`） | 新后端若增加「按后端释放」，必须复用 `releaseConsumer`，不得自建 |
| INV-11 | **后端能力差异不得静默**：同一 source 不得因后端可用性在刷新间切换引擎 | `docs/architecture/compiler-service-contract.md:160-163`、`:202`；`src/index.ts:2817-2818`（`katex_fallback_keys` 记住同一渲染键，避免反复切换）；`:4853-4858`（同键已交 KaTeX 时保持豁免） | fast path **接受即渲染、不接受即落到全量 Typst** 必须在**同一 revision 内一次性决定**并记入键；不得「先渲染 fast path，失败再补全量」 |
| INV-12 | **输出预算一致**：成功结果按 UTF-8 字节计量，超限即失败 | `src/typst/worker-service.ts:113-119`（`measureTypstCompileOutput`）；`scheduler.ts:406-409`（`maxOutputBytes` 8 MiB）、`:419-438`（`readMeasurement`）；`svg-sanitizer.ts:5-13`（8 MiB 输入） | MathML 结果必须走同一 `measureOutput` 契约；不得跳过预算 |

补充（调度层「唯一出口」约束）：所有编译必须经 `dispatch_compile`（`src/index.ts:3190-3196`，注释 `:3188-3189`「**唯一**的编译出口…这样『编译路径只有一条漏斗』是可以用源码计数守住的不变量」）。fast path 是**主线程**计算，不经过 worker，但仍必须经过 `compile_through_scheduler`（`:3334-3396`）以继承队列/优先级/aging/超时重排。

### 3.5 Q5：构建与发布门禁；新依赖需同步的文件

**逐文件事实**

| 文件 | 实际管什么 | 新 npm 依赖是否触发 | 证据 |
| --- | --- | --- | --- |
| `scripts/assets-lock.json` | **只**锁 `public/` 下的 24 字体 + 2 wasm（共 25 项）+ `totalBytes` + `verifiedIdentities` | **否**（纯 JS 依赖不产生资产）。若依赖自带字体/wasm 则**是** | `scripts/assets-lock.json:1-144`（`assets[]` 路径均为 `fonts/*`、`wasm/*`：`:7`、`:122-130`）；消费方 `src/typst/runtime-assets.ts:10-13`、`:50-52` |
| `scripts/verify-assets.mjs` | 校验 `public/` 与 lock 一致；schema v1（`:7`）、预算 64 MiB/项 & 512 MiB/合计（`:9-11`）；**未声明文件即报 `unexpected`**（`:249`） | **否**（不扫 node_modules） | `DEFAULT_ROOT = public`（`:17`）、`DEFAULT_MANIFEST`（`:18`） |
| `scripts/check-abi.mjs` | 只校验 wasm-bindgen 胶水与 `public/wasm/*.wasm` 的 import key 对齐（`:26`, `:29-31`, `:141-170`） | **否** | 产物中必须存在 `__wbg_`/`__wbindgen_` 符号（`:26`, `:135-139`） |
| `scripts/check-release.mjs` | 打包完整性：`REQUIRED_ROOT_FILES`（`:94-100`）、`LEGAL_TEXT_PATHS`（**硬编码闭集** `:65-83`）、`LICENSE_METADATA_PATHS`（`:84-93`）、`EXPECTED_LOCKED_ASSET_COUNT = 25`（`:17`）、`package.json` license 必须 GPL-3.0（`:885-886`）、打包 `CREDITS.md` 与源文件**逐字节相等**（`:1066-1092`）、`LICENSE` 必须 GPLv3 且与源一致（`:1149-1176`）、`disabledInPublish` 只告警（`:924-933`） | **否（关键缺口）**：`grep -n "dependencies" scripts/check-release.mjs` 对 `package.json` 的 `dependencies` **零命中**；也无 SBOM 检查。检查项集合只有 `assets/credits/files/icon/identity/license/manifest/preview/readme`（`addError(report, "<id>")` 去重列举） | 同上 |
| `vite.config.ts` | 主入口单 CJS bundle（`:92-96`, `:128-131`，`inlineDynamicImports:true`）；`external:["siyuan","process"]`（`:126`）；`viteStaticCopy` 只拷 README/MARKETPLACE/RELEASE_NOTES/**CREDITS.md**/plugin.json/png/asset-png（`:56-67`） | **是**（会被打进 `index.js`，体积直接增长） | 无 license banner 插件 → 第三方许可文本**不会自动产生**，必须手工放置 |
| `CREDITS.md` | 人工清单 + §10 维护规则 | **是（人工强制）** | `CREDITS.md:123`「新增第三方代码、字体、WASM、示例或素材时，**必须**同步更新本 CREDITS、对应法律文本/随附文件、来源说明与字节/SHA-256 锁；**不得只改代码不补许可**」；§9 `:112-119` 定义 SBOM/锁边界；§4 `:42-47` 是依赖表格式样板 |
| `docs/licenses/sbom.json` | `lockfile.path/sha256/bytes/packageCount`（`bun.lock`, 307）+ `workspaceRoots.dependencies` 显式枚举 4 个 `@myriaddreamin` 包 | **是** | `docs/licenses/sbom.json` 头部字段；`tests/publication/sbom.test.mjs:24`（`sbom.lockDigest === ledger.bunLock`） |
| `docs/licenses/third-party-inventory.json` | 义务台账（OBL-xx）+ 覆盖层 | **可能**（新增义务项） | `currentStatusOverlay20261117` 段落 |
| `docs/engineering/PUBLICATION_POLICY.json` | `state:"release-approved"`（`:38`）、`publicReleaseApproved:true`（`:5`）、`releaseApprovedBasis`（`:205`）、`openObligations:[]`（`:10`）、任务豁免（`:46-198`） | **是**（若新依赖带入新义务，`openObligations` 不得保持空） | 同上 |
| `bun.lock` | 唯一被跟踪锁（`CREDITS.md:115`） | **是** | 同上 |

**明确回答：新增 npm 依赖必须同步的落点**

1. `package.json`（`dependencies`）与 `bun.lock`（`bun install --frozen-lockfile` 必须通过且锁变化被审阅）。
2. `docs/licenses/sbom.json`：`workspaceRoots.dependencies` 增项、`lockfile.sha256/bytes/packageCount` 重算。
3. `CREDITS.md`：§4 依赖表增行（包名/声明许可/随附文本/随包字节）；若该依赖有可分发许可文本，§6 增行并在 `public/licenses/<pkg>/` 放原文。
4. `scripts/check-release.mjs` 的 `LEGAL_TEXT_PATHS`（`:65-83`）与 `LICENSE_METADATA_PATHS`（`:84-93`）：**新增许可文件必须手工加入这两个硬编码数组**，否则 `check:release` 不会检查它 —— 这是「静默引入」的真正缺口所在。
5. `docs/licenses/third-party-inventory.json` 与 `docs/engineering/PUBLICATION_POLICY.json`：若触发新义务（署名、对应源码、copyleft 传染分析）。
6. `scripts/assets-lock.json`：**仅当**该依赖带字体/wasm/可分发二进制时；同时 `EXPECTED_LOCKED_ASSET_COUNT`（`:17`）与 `verify-assets.mjs` 的 `unexpected` 判定（`:249`）会强制它同步。

**ABI 校验与 vite 打包有无阻碍**

- **ABI**：无阻碍。`check-abi.mjs` 只关心 `__wbg_`/`__wbindgen_` 与 `public/wasm`（`:26`, `:141-170`）；纯 JS 依赖不参与。
- **vite 打包**：无技术阻碍，但有两个**副作用**必须预算：(a) 主包是单 CJS bundle（`:92-96`），依赖体积直接进入 `index.js`；(b) 无 license banner → 许可文本靠人工，不能指望构建产物自带。
- **`patchedDependencies`**（`package.json`）只针对 `@myriaddreamin/typst-ts-web-compiler@0.6.1-rc3`；新依赖不受影响。

**「不得静默引入公开发布产物」的落点**

- 规则落点：`CREDITS.md:123`（人工强制）+ `check-release.mjs:65-93`（机器门禁，但**闭集**，需人工扩表）+ `vite.config.ts:56-67`（只有显式列出的文件会随包）。
- **机器不会替你发现漏项**：`check:release` 不比对 `package.json` 依赖与 `CREDITS.md`/SBOM 的一致性。因此「静默引入」的**唯一**可靠防线是：**新增依赖必须在同一个提交里同时改 `package.json`、`bun.lock`、`sbom.json`、`CREDITS.md`、`check-release.mjs` 的两个许可数组**，并在实现 PR 里把「未扩表即为不完整」写成显式验收项（`AC-20`）。
- 另需注意 `plugin.json:7` `disabledInPublish: true`：`check-release` 只对此**告警**（`:924-933`），不阻塞。发布前若忘记评估，新后端会进入 SiYuan 的 Web 发布服务执行环境 —— 该环境的 CSP/能力**未实测**（§6）。

### 3.6 Q6：兼容性事实（实测 vs 声明）

| 平台 / 版本 | 声明（位置） | 实测证据 | 判定 |
| --- | --- | --- | --- |
| **desktop（Electron）** | `plugin.json:12-15` `frontends:["desktop","browser-desktop"]` | stock Linux Electron 3.8.12 为两条已验证宿主路径之一（`README.en.md:43`）；E1-04 `status:"PASS … native root hosts"`；`docs/engineering/evidence/E5-06-platform-readiness.md` 表格「r248 原版 Linux 独立复核」列 3.8.12/Electron 44.11.5 | **有实测**（Linux Electron） |
| **browser-desktop** | 同上 | `README.en.md:43` 第二条路径：frozen 3.8.10 patched desktop **Web**；E1-04 worker 严格 CSP 实测（`worker-strict-csp-packaged.json`） | **有实测**（mock loopback + patched Web） |
| **Linux** | `plugin.json:8-11` `backends:["linux","docker"]` | 同上 + `E5-06` 的 r248/r242 记录 | **有实测** |
| **Docker** | `plugin.json:10` | `docs/compatibility/engineering-baseline-2026-11-15.md:5` 记「`docker` 为真机验证后补充」；`siyuan-v3.8.8.md:9-11` 有 Docker kernel 3.8.8 的端到端实测（**但那是 v0.0.8 历史版本**，非当前候选） | **部分实测**：Docker 宿主能力有历史实测；**当前候选**在 Docker 下的实测**无证据** → 建议记 `unknown` |
| **Windows（原生 / Store Electron）** | 未声明（`plugin.json` 无 `windows`） | `E5-06-platform-readiness.md:14`「本次仅审静态源码，未核实安装身份、启动参数、隔离或读回，**不能判定支持**」；`PUBLICATION_POLICY.json:178-182`（E5-06 豁免：`environment-absent`「Windows 原生（Store Electron）与移动端平台均未入场」） | **未验证（声明为不支持）** |
| **Android** | 未声明 | `docs/engineering/E5-03-MOBILE-ACCEPTANCE.md:3`「**已准备，未执行（prepared / unrun）**」；`:32` 判定表「**UNRUN（未执行）**：当前 Android、iOS 全部如此」；`PUBLICATION_POLICY.json:163-167`（E5-03 豁免） | **未验证** |
| **iOS** | 未声明 | 同上 | **未验证** |
| **macOS** | 未声明 | 仅出现在 `E5-06` 的「按平台各自记录」清单里，无任何实测 | **未验证** |
| **SiYuan 3.8.8** | 历史报告对标版本 | `docs/compatibility/siyuan-v3.8.8.md` 是 **v0.0.8 插件**的 Docker 实测，结论「完全不可用」到「修复后可用」；与当前候选无关 | **历史，不可当作当前候选证据** |
| **SiYuan 3.8.10** | `plugin.json:6` `minAppVersion` | 作为 patched desktop Web 宿主被实测（`README.en.md:43`） | **有实测**（仅 patched Web 形态） |
| **SiYuan 3.8.12** | 实测地板之上 | stock Linux Electron 实测（`README.en.md:43`、E1-04、E5-06 r248） | **有实测** |
| **> 3.8.12 / 其他版本** | 未声明 | 无 | **unknown** |
| **registry 在三平台的行为** | — | `R4_GLOBAL_RENDER_CONTRACT.md:215`「移动端、Web、发布静态页的 registry 行为未在本文核对」；`R5-PATCH-BASELINE-20261129.md:6-7` Windows 工作流**不应用**数学 registry 补丁 | **unknown / 平台不一致** |
| **CSP（真实宿主）** | README 只声明「已实测 packed Worker 在 `wasm-unsafe-eval` 允许、`unsafe-eval` 禁止时可编译」 | 实测对象是**仓库自带 loopback 夹具**；证据本身标注 `notCovered: ["真实 SiYuan 的 CSP（内核不发 CSP 头）","Electron 桌面壳","移动端"]` | **夹具实测 / 真实宿主 unknown** |

> 2026-12-10 更新：本表是 2026-12-07 的审计快照。用户已指示扩展 Windows 桌面，
> `backends` 现为 `["linux","docker","windows"]`，并在 Microsoft Store 思源 3.8.12
> Electron 上实测插件加载与行内/块级 Typst 渲染（[E5-07](../../evidence/E5-07/windows-desktop-store-20261210.json)）。
> Linux/Docker/CSP 的结论不受影响；AC-23 的「新平台声明必须单独取证」由该收据满足。

**关键结论（Q6）**：仓库对兼容性的自我声明是**诚实且收窄的**（`README.en.md:43` 明确「That is not a blanket compatibility promise」、`engineering-baseline-2026-11-15.md:3-5` 记录 48 项主张中 23 项过期并按用户裁决收窄为 `backends:["linux","docker"]`）。**新后端不得扩大任何平台声明**：新增 Temml/MathML 后端不构成对 Windows/macOS/Android/iOS 的任何支持证据，因为这两个后端仍需宿主 CSP、`Protyle`/registry API 与 DOM 结构，而这些在未测平台上一概 unknown。特别地：fast path 若声称「移动端可用」，等于**新增**一条未验证平台声明，必须单独取证（`AC-23`）。

---

## 4. 风险清单

### 4.1 高（阻塞实现或可致安全/正确性事故）

| ID | 风险 | 影响 | 建议防御性回归 |
| --- | --- | --- | --- |
| **R-01** | 缓存键无 backend 维度（`src/index.ts:413` `engine:"typst"` 写死；`:352/:437` `output:"svg"`） | 同一公式在 SVG 与 MathML 后端间**共用缓存条目** → 切换后端后显示另一个后端的产物；`StringLruCache` 无类型校验（`cache.ts:83-153`）会静默返回错误格式 | 键增 `backend`/`output`；bump `compileContextKeyVersion`（`cache.ts:54-55`）；单测：同 source 两后端必须得到不同键，且**不得**命中彼此 |
| **R-02** | 成功结果类型封闭为 `svg: string`（`src/typst/worker-service.ts:50-56`, `:81-84`） | 强行塞 MathML 会污染 `measureTypstCompileOutput`（`:113-119`）、`mountSanitizedSvg`（`svg-presentation.ts:154-204`）、缓存序列化（`index.ts:2707-2714`）→ 运行时抛错或缓存脏数据 | 扩为 tagged union（`svg` \| `mathml` \| `html`）并让每个消费点 exhaustively 分支；`tsc` 严格模式保证无遗漏 |
| **R-03** | 引擎判定为二值枚举（`src/index.ts:183`, `:1621-1626`） | Temml 无处安放；若硬塞进 `"katex"`，会让 `resolve_typst` 的 `null` 语义（「交还宿主」）与「插件已渲染」混淆，波及 15+ 处判定（`:2429`, `:2445`, `:2459`, `:4832-4838`, `:6459-6463`） | 引入 `{ engine: "katex"\|"typst"\|"latex", backend?: string }`；**保留** `null` 语义；加「decision → 渲染责任方」的穷尽映射单测 |
| **R-04** | 现有 SVG 净化器不可直接服务 MathML（`svg-sanitizer.ts:393-395`, `:839-841`） | 若「顺手放开」命名空间，SVG 侧防御（ID 重写、href 白名单、`foreignObject` 丢弃）会一起被放宽 → 引入 mXSS/`annotation-xml` 向量 | 新写 MathML profile（独立文件、独立白名单、独立测试）；**禁止**修改 `svg-sanitizer.ts` 的命名空间判定 |
| **R-05** | MathML 净化零测试基座（`grep -rl "mathml" tests/` 无命中；唯一净化器 `export-mathml.ts` 未被任何测试引用） | 新后端的安全断言无回归保护；`annotation-xml`/`href`/`style` 类向量一旦回归无人发现 | 必须先建 `tests/renderer/mathml-sanitizer.test.mjs`，覆盖 §3.3 的 NM-01…NM-16，再写实现 |
| **R-06** | CSP 的 `new Function` 门禁**只管 Worker chunk**（`vite.config.ts:77` 仅 `worker.plugins`；`:69-81` 的 `generateBundle` 检查只在该实例内） | 新依赖若在主包引入 `eval`/`new Function`，构建**不报警**，运行时在严格宿主 CSP 下抛 `EvalError`（历史已发生：`legacy-sdk-csp.md` 的 EvalError 实测） | 把同一 `hasDirectDynamicFunction` 检查（`scripts/typst-worker-csp-plugin.ts:15-29`）也挂到主 `build.rollupOptions.plugins`，覆盖 `index.js` |
| **R-07** | 新依赖静默进包：`check-release` **不检查** `package.json` dependencies（无匹配）、无 SBOM 校验；`LEGAL_TEXT_PATHS` 是硬编码闭集（`:65-83`） | 未署名/未附许可文本的第三方代码随包发布 → GPL 分发义务风险；`CREDITS.md:123` 的人工规则是唯一防线 | 新增「依赖↔SBOM↔CREDITS」一致性门禁（参照 `tests/publication/sbom.test.mjs:24` 与 `tests/publication/credits-claim-parity.test.mjs:20-43` 的既有风格） |
| **R-08** | Temml 会让插件**首次**开始渲染 TeX；而剪贴板与导出仍由宿主 KaTeX 渲染（`R4…md:75`；`native-katex-export.ts:98`） | 屏幕与剪贴板/PDF 导出**引擎不一致**，用户可感知差异且难以归因；且 `\t{}` 之外的普通 TeX 公式从此有两条渲染路径 | 二选一：(a) 不做 Temml；(b) 做，但把「导出/剪贴板仍为宿主 KaTeX」写入用户可见文案 + 实现文档 + 验收矩阵（`AC-12`），并在 `resolveEngine`（`index.ts:5309-5319`）显式记录差异 |

### 4.2 中

| ID | 风险 | 影响 | 建议防御性回归 |
| --- | --- | --- | --- |
| **R-09** | fast path 的 Typst 子集与全量引擎语义不等价 | 同一 `.typ` 源码在 fast path 与全量 WASM 下产出不同公式；用户「看起来是对的」但导出不同 | 严格「全接受或全落到全量」：fast path 必须先完成完整语法接受判定再渲染，**禁止**部分渲染；键里记 `backend`（INV-11） |
| **R-10** | fast path 绕过 WebCrypto，使非安全上下文可用（`runtime-assets.ts:23-24`, `:27-28`） | 同一部署在 `http://<lan-ip>:6806` 下 fast path 可用而 Typst 不可用 → 「后端可用性随上下文安全等级变化」 | 引擎决议不得以 `webCryptoUnavailable()` 作为选后端的输入；后端选择只看用户/文档意图；可用性失败走既有 fallback 提示（`request_katex_fallback` `:2808-2823`） |
| **R-11** | 新后端输出未标记 `data-render-typst` | 被 CSS 隐藏为 `color: transparent`（`index.ts:6459-6463`）→ 公式**不可见但已渲染**，且「已认领」判定（`is_claim_rendered` `:3766-3785`）失配 | 提交成功才置 `data-render-typst`（与 `data-typst-preview` 容器一致）；加「可见性」单测：渲染后元素 computed color ≠ transparent |
| **R-12** | 复用「已净化标记」短路（`svg-presentation.ts:242-244`） | MathML 若共用 `data-typst-sanitized` 标记，旧 profile 版本的节点会被判 `trusted` 而跳过新净化 | MathML 用独立标记 + 独立版本常量（NM-14） |
| **R-13** | 克隆路径（`R4…md:83-85`, G3）会复制 `data-render`/`data-render-typst` 但不复制 shadow | 脑图/标题增量/`fragmentEditor` 序列化得到「标记已渲染、实际空白」的节点 | 新后端沿用 shadow 容器 + 提供克隆复位入口；加克隆即「未渲染」断言（NM-15），并把既有判定 `src/index.ts:3764-3765`（「cloneNode 不复制 shadow root，所以克隆节点在这里一定判为未渲染」）推广到 MathML |
| **R-14** | `disabledInPublish: true` 只是告警（`check-release.mjs:924-933`），发布环境 CSP 未测 | 新后端可能进入 SiYuan Web 发布服务的执行环境（未知 CSP/未知 API） | 发布前把「新后端在发布服务环境的行为」列为显式 unknown 并评估 |

### 4.3 低

| ID | 风险 | 影响 | 建议防御性回归 |
| --- | --- | --- | --- |
| **R-15** | Temml 的许可/体积/依赖树在仓库中**无任何记录**（全仓无 `temml` 命中，仅 MathJax 出现在 R4 文档的宿主私有路径描述里） | vendor 时可能引入 GPL 传染或超大体积而不自知 | vendor 前记录：`npm view temml version license dependencies dist.unpackedSize` 输出、tarball SHA-256、许可原文；写进 CREDITS/SBOM |
| **R-16** | fast path 增大主线程同步计算 | 主线程卡顿（`scheduler.ts` 的优先级/aging 对同步计算无效） | fast path 必须有节点数/深度预算与时间上限；超限即走全量路径 |
| **R-17** | 新增 `output` 维度但旧 key 未失效 | 会话内旧条目可能被新代码误读 | bump `compileContextKeyVersion`（`cache.ts:54-55`）；LRU 是内存态（`index.ts:300-303`），进程内无跨版本持久化风险 |
| **R-18** | 文档漂移：`docs/security/threat-model.md` 是 2026-11-15 快照且部分结论已被覆盖层修正（`:8`, `:36`） | 误把历史 `open` 当作当前状态，或反之 | 新后端的威胁条目须写入**最新**覆盖层，并标注证据等级（该文档 `:4` 的等级约定） |

---

## 5. 接入约束清单（可直接作为实现验收项）

> 每一行都是**可判定的验收断言**。`阻塞`列 = 该项未满足则不得进入实现（对应 §1 的 BLOCKED 条件）。

| ID | 约束 | 验收方式（可执行断言） | 阻塞 |
| --- | --- | --- | --- |
| **AC-01** | 引擎决议扩展为 `{ engine, backend }`，`null` 语义不变 | 单测：`resolve_typst` 对纯 TeX 仍返回 `null`（宿主负责）；新 backend 返回非 null 且 `decision` 可区分 | 是 |
| **AC-02** | 渲染键增加 `backend` + `output` 两维度 | 单测：同 source/display/decision，backend=A/B 得到的键**不相等**；`output:"svg"` 与 `output:"mathml"` 不相等 | 是 |
| **AC-03** | `compileContextKeyVersion`（`cache.ts:54-55`）递增 | 断言前缀版本号已变；断言旧前缀键不再被写入 | 是 |
| **AC-04** | 成功结果扩展为 tagged union，全部消费点穷尽分支 | `typecheck` + 单测：MathML 结果不得进入 `mountSanitizedSvg`；SVG 结果不得进入 MathML 提交函数 | 是 |
| **AC-05** | MathML profile 独立文件 + NM-01…NM-16 测试全部存在并通过 | `node --test tests/renderer/mathml-sanitizer.test.mjs` 通过；断言用例名覆盖 NM 编号 | 是 |
| **AC-06** | `svg-sanitizer.ts` 的命名空间判定与白名单**未被修改** | `git diff --stat src/renderer/svg-sanitizer.ts` 为空（或仅注释）；既有 `tests/renderer/svg-sanitizer.test.mjs`（`grep -c "test("` = 78 个用例）必须全绿 | 是 |
| **AC-07** | 输出只进 open shadow root，走 `importNode`，不 `innerHTML` | 源码断言：新提交函数不含 `innerHTML` 赋值；断言 shadow root 存在且 `mode==="open"` | 是 |
| **AC-08** | 提交前 `request.isCurrent()` / generation 校验 | 单测：抛错路径下（模拟 abort）不写 DOM、不写缓存 | 是 |
| **AC-09** | `annotation-xml` / `semantics` 策略显式且有测试 | 用例：`<semantics><annotation-xml encoding="text/html"><img onerror=…>` 必须 fail-closed 且不产生任何活动内容 | 是 |
| **AC-10** | 失败不污染成功缓存（INV-06） | 单测：先成功→再失败，断言 L2 仍返回首次成功产物 | 否 |
| **AC-11** | 旧结果保持（INV-08） | 单测：新请求接管时旧 run 不清理新输出；坏几何不替换上次成功预览 | 否 |
| **AC-12** | 屏幕/导出/剪贴板引擎差异显式化 | 文档 + 测试：`resolveEngine`（`index.ts:5309-5319`）与 `native-katex-export` 的差异被断言或列成矩阵；用户可见文案说明 | 是（若做 Temml） |
| **AC-13** | 新后端不进 Worker、不用 `blob:`、不新增 `script` 标签 | 源码断言：`grep -c "new Worker"` 不变；新代码无 `createObjectURL` 用于 worker；无 `createElement("script")` | 是 |
| **AC-14** | 主包也禁止 `eval`/`new Function` | 把 `hasDirectDynamicFunction`（`typst-worker-csp-plugin.ts:15-29`）接入主 build；构建失败即验收失败 | 是 |
| **AC-15** | `window.katex` / `KaTeX.prototype` 零写入 | 源码门禁：断言 `window.katex =`、`globalThis.katex =`、`renderToString =` 赋值零命中 | 是 |
| **AC-16** | 若读宿主 KaTeX，必须保留身份校验 | 断言新代码对 `host.katex` 的使用带 `assertCurrent` 式校验（参照 `native-katex-export.ts:88-90`） | 是（若读） |
| **AC-17** | `package.json` + `bun.lock` 同步且 frozen 可解析 | `bun install --frozen-lockfile` 成功且锁文件不变 | 是 |
| **AC-18** | `docs/licenses/sbom.json` 增项 + 摘要重算 | `tests/publication/sbom.test.mjs` 全绿；`workspaceRoots.dependencies` 含新包 | 是 |
| **AC-19** | `CREDITS.md` §4 增行 + 若有许可文本则 §6 增行并放入 `public/licenses/` | `tests/publication/credits-claim-parity.test.mjs` 全绿；`viteStaticCopy` 后 `dist/CREDITS.md` 与源一致（`check-release.mjs:1066-1092`） | 是 |
| **AC-20** | `check-release.mjs` 的两个许可数组已扩表（或不扩的书面理由） | `node scripts/check-release.mjs --json` 无 error；review 记录「未扩表原因」 | 是 |
| **AC-21** | 后端切换不产生空白（INV-09） | 集成测试：切换 backend → 断言无「已认领但无输出」节点（对齐 `R4…md:251` 的空白审计判据） | 否 |
| **AC-22** | fast path 接受语义严格（全接受或全落到全量） | 单测：一组必须失败的 Typst 构造全部落到全量路径；无「部分渲染」 | 是 |
| **AC-23** | 不扩大平台声明 | 断言 `plugin.json` 的 `backends`/`frontends`/`minAppVersion` 未变；文档未新增平台断言 | 是 |
| **AC-24** | 输出预算走同一 `measureOutput` 契约（INV-12） | 单测：超大 MathML 输出被 `maxOutputBytes` 拒绝（`scheduler.ts:406-409`） | 否 |

---

## 6. unknown 列表

以下项目**本仓库内无可用证据**，且本次只读审计未能（也不应）通过运行/联网关闭。任何实现都必须先把它们变成事实或显式假设。

| ID | unknown | 为什么是 unknown | 关闭方式 |
| --- | --- | --- | --- |
| U-01 | **Temml 的许可、版本、依赖树、产物体积、是否自带 `eval`/`new Function`** | 仓库中零 `temml` 引用（`grep -rin temml src/ docs/ scripts/` 无命中）；本次未联网、未安装 | vendor 前在隔离环境执行 `npm view temml license version dependencies dist.unpackedSize` + 下载 tarball 记 SHA-256 + 人工读许可原文 |
| U-02 | **Temml 输出与宿主 KaTeX 的 MathML 语义差异**（是否 `annotation` 带 TeX、`displaystyle` 处理、宏展开） | 无实证 | 用同一组黄金公式在两者下产出 MathML，做结构差分报告 |
| U-03 | **真实 SiYuan 的 CSP** | 证据自身标注 `notCovered: ["真实 SiYuan 的 CSP（内核不发 CSP 头）", …]`；`threat-model.md:78` 记「未实测」 | 真机（Electron / Docker）抓响应头与 `securitypolicyviolation` 事件 |
| U-04 | **SiYuan Web 发布服务（`disabledInPublish`）的执行环境能力** | `check-release.mjs:927-933` 只把它当告警，无环境证据 | 发布服务环境的 CSP/API 探针 |
| U-05 | **目标 Electron/Chromium 版本的 MathML Core 支持度**（3.8.10/3.8.12 地板） | 仓库无任何浏览器特性探测或 UA 矩阵 | 在实测地板版本上跑 MathML 渲染探针（`<math>` 布局断言） |
| U-06 | **MathML 在 shadow DOM 内的渲染与几何测量行为** | 现有 `svg-layout`/`block-presentation` 全部针对 SVG（`src/renderer/svg-layout.ts`、`block-presentation.ts:1-13`），无 MathML 几何证据 | 真机/夹具测量：MathML 的 `getBoundingClientRect` 与基线偏移 |
| U-07 | **fast path 「Typst 子集」的接受边界** | 尚不存在实现，无法枚举 | 先写 spec 再写实现；用 `docs/engineering/evidence/E3-02/failure-corpus-per-construct.json` 类语料做拒绝集 |
| U-08 | **registry 补丁在 frozen 3.8.10 之外的实际形态** | 补丁源码不在本仓库（`patches/` 只有两个 typst-ts patch：`typst-ts-web-compiler-0.6.1-rc3-wasm-bindgen.patch`、`…-success-warnings.patch`）；R4 引用的是外部 `siyuan-patch` 仓库 | 以补丁仓库对应 commit 的 `.d.ts`/实现为准，并记录 commit |
| U-09 | **宿主 KaTeX 是否被懒加载**（Temml 是否真能带来「零 KaTeX 加载」收益） | `src/index.ts:4819-4820` 的注释声称「KaTeX 的 CSS/JS 完全不加载（零渲染冗余）」，但这是**针对 Typst 认领节点**的描述，非实测 KaTeX 网络行为 | 抓包：Typst 全占文档下是否出现 `katex.min.js` 请求 |
| U-10 | **`safeExportMathMl` 对恶意输入的实测边界** | 无任何测试引用它（`grep -rl mathml tests/` 无命中） | 先补测试（NM-01…NM-16 的导出版本）再评估复用 |
| U-11 | **新增依赖对 `package.zip` 体积/`MAX_ARCHIVE_BYTES`（64 MiB）的影响** | `check-release.mjs:10-13` 有上限，但本次未构建、未打包 | 构建后读 `package.zip` 字节并与上限比较 |
| U-12 | **`docs/security/threat-model.md` 中哪些条目仍是当前状态** | 该文档是 2026-11-15 快照，其后有多层覆盖（`:8` worker 迁移层、`:18` 供应链层、`:36` 控制变更层），且明确「不将其旧行号或『未实现』直接当作当前源码状态」（`:38`） | 以源码为准重写威胁条目，并在新后端实现时同步 |

---

## 附录 A：本次审计的只读核查方法

- 仅使用 `read` / `grep` / `glob` / `git rev-parse` / `git status --porcelain` / `wc` 等只读操作；未执行 `npm|bun install`、`vite`、`tsc`、`node scripts/*`、`node --test`。
- 未修改任何生产代码、测试、生成物；未格式化。唯一写盘为本文件。
- 第三方库（Temml）的外部属性**未凭记忆断言**，一律进入 §6 unknown（U-01、U-02）。

## 附录 B：结论一句话

**BLOCKED，但可解**：三处封闭点（引擎二值枚举 / 键硬编码 `engine:"typst"`+`output:"svg"` / 结果联合只有 `svg`）必须先打开，MathML 净化 profile 必须先建（含 16 条 NM 断言），新依赖必须先完成 CREDITS+SBOM+锁+许可门禁的同步；完成 §5 的阻塞项后，Temml 与 MathML fast path 都能在**不触碰**已实测 CSP 边界、**不破坏** 12 条调度/缓存不变量的前提下合法接入。
