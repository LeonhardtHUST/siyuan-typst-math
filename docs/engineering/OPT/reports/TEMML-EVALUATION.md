# OPT-TEX-01 · Temml 后端评估（TEMML-EVALUATION）

> 计划 `TYM-2026-11` · 任务 `OPT-TEX-01`（SA-04 TeX Backend Engineer）· 基线 `3acdf71`（`main`）
> 契约：`docs/engineering/OPT/ARCHITECTURE-FREEZE.md` §6 契约 B（冻结）、§2 版本体系、§9 缓存键
> 审计：`docs/engineering/OPT/audit/HOST-SECURITY-AUDIT.md`（R-08、AC-12/13/14/15/16、B-01/B-03/B-07/B-12）
> 基准：`docs/engineering/OPT/bench/BENCH-BASELINE.md` §10（TeX 函数级基线）、§11（DOM/layout proxy）
> 交付代码：`src/renderer/tex-backends/`（`types.ts` / `support.ts` / `temml-backend.ts` / `katex-reference.ts` / `index.ts`）
> 本轮测试：`tests/renderer/tex-backends/`（顶层 22 项；加载真实 Temml 时为 33 项，含 11 个 conformance 子测试）

## 0. 结论（BLUF）

**不建议把 Temml 放进默认，仅保留为实验后端（当前未接线）。** 维持 `ARCHITECTURE-FREEZE` D3。

一句话声明：**本模块未接线（`src/` 中除自身外零引用）、`window.katex` 零写入、未改任何全局、未碰 DOM、未新增 Worker/blob/`eval`。**
生产 TeX（含导出与剪贴板）仍由宿主 `mathRender` / `host.katex` 负责（T-3）。

三条否决理由（按权重）：

1. **体积是净增，不是替代**：宿主已自带 KaTeX，Temml 的 `dist/temml.mjs` brotli **93,250 B** 全部是净增；连 CSS 与必需字体算上约 **+105,163 B**；相对插件现有 `dist/index.js`（brotli 107,518 B）**+86.7%**，而 KaTeX 一个字节都省不掉。
2. **R-08 无法在插件侧消除**：屏幕若用 Temml，而导出与剪贴板仍由宿主 KaTeX 生成（`native-katex-export.ts:98`、`R4_GLOBAL_RENDER_CONTRACT.md:75`），同一公式必然两种外观；唯一"硬改"手段（替换 `window.katex`）被 T-1/AC-15 明令禁止。
3. **覆盖与失败模式都不同**：`\href`/`\htmlClass` 在 Temml 是硬失败、在 KaTeX 是红色错误回显；`\label` 只有 Temml 支持；Temml 默认 `throwOnError:false` 会产出 `<span class="temml-error">` 的"假成功"；样式依赖 `Temml-*.css` + 本地数学字体（Latin Modern Math / Asana 不随包分发）。任何一条都会在"用户同一份公式换后端"时变成可感知差异。

## 1. 评估对象与身份

| 项 | 值 | 证据/口径 |
|---|---|---|
| 包 | `temml@0.14.0`，MIT，© 2020 Ron Kok | `tmp/opt-research/unpacked/temml-0.14.0/package/{LICENSE,package.json}` |
| 产物 | `dist/temml.mjs` 478,952 B | 本轮 `stat` 复测（与 `ARCHITECTURE-FREEZE` §3.1 一致） |
| 纯度 | 纯 JS、零 WASM、`new Function`/`eval(` 计数 **0** | `grep -c "new Function\|[^a-zA-Z]eval(" dist/temml.mjs` → `0` |
| 入口 | `renderToString(expression, options)`，只产出 MathML 字符串 | `dist/temml.d.ts`、实测 |
| 对照臂 | `katex@0.19.0`（**仅** `tmp/opt-bench-tex/node_modules/`，仓库无此依赖） | `BENCH-BASELINE.md:67` |
| 宿主基线口径 | `output: "html"`（思源 v3.8.12 Protyle 显式传），**不是** KaTeX 默认的 HTML+MathML 双输出 | 任务书给定事实；`BENCH-BASELINE.md:223` |
| 声明基线版本 | Temml `0.14.0`；KaTeX 对照 `0.19.0` | `describeTexBackendIdentity()` |

## 2. 覆盖差异表（本轮实测）

同一请求、同一参数（`displayMode:true`、`macros:{\RR:\mathbb{R}}`、`trust:false`、`throwOnError:true`）下逐项实测。
"红字回显" = KaTeX 在 `trust:false` 时把不支持的扩展渲染成 `style="color:#cc0000"` 的字面文本 —— 它**返回了 markup，但不是语义支持**，视觉上是一处红色报错。

| 能力 | Temml 0.14.0 | KaTeX 0.19.0（裸库） | 宿主 KaTeX（含 mhchem 脚本） | 影响 |
|---|---|---|---|---|
| 分式 / 根式 / 上下标 | ✅ `<mfrac>` | ✅ HTML 盒模型 | ✅ | 两者皆可 |
| 矩阵（`pmatrix`/`matrix`/`cases`…） | ✅ `<mtable>/<mtr>/<mtd>` | ✅ | ✅ | 结构等价，DOM 类型不同 |
| 多行（`aligned`/`align`/`gather`/`split`） | ✅ 单个 `<mtable class="tml-jot">`，`<mtd class="tml-right\|tml-left">` 表达对齐 | ✅ `katex-align` 类 + CSS | ✅ | 对齐实现机制不同（MathML 属性 vs HTML 盒） |
| `\tag{7}` / `\tag*` | ✅ `<mtext class="tml-tag">(7)</mtext>`（`tml-tageqn` 行） | ✅ `<mtext>(7)</mtext>` + annotation | ✅ | 语义一致 |
| `\color` / `\textcolor` / `\colorbox` / `\fcolorbox` | ✅ 内联 `style="color:…"` / `mathbackground` | ✅ 类名 + CSS 变量 | ✅ | 颜色表达式都可用，但由不同层解析 |
| 宏（`macros` 选项） | ✅ 支持，且**就地改写入参**（`delete` 保留键 + `setPrototypeOf(null)`） | ✅ 支持，同样就地改写入参 | ✅（宿主导出已复制） | 两边都必须**每渲染一复制**（已实现） |
| `\gdef` 跨渲染泄漏 | 不泄漏（传入新对象时） | 不泄漏（宿主导出 `native-katex-export.ts:97` 已复制） | — | 复制语义一致 |
| mhchem `\ce` / `\pu` | ✅ **核心 bundle 已内建**（`defineMacro("\\ce")`，实测 `\ce{H2O}`、`\ce{CO2 + C -> 2 CO}`、`\pu{123 kJ/mol}` 全部成功；`contrib/mhchem` 是另一条脚本路径） | ❌ `Undefined control sequence: \ce` | ✅ 由独立脚本注册（`native-katex-export.ts:8-11` 注入 `protyleKatexMhchemScript`，`:80-82` 用 `\ce{H2O}` 探测） | **表面一致、机制不同**：屏幕（Temml 主体）与导出（宿主 KaTeX+mhchem）能渲染同一 `\ce`，但一个是 MathML、一个是 HTML；化学式是最容易出现"两种外观"的场景 |
| CJK 文本 `\text{质能方程}` | ✅ `<mtext>质能方程</mtext>` | ✅ | ✅ | 都可用；字体栈由各自 CSS 决定 |
| `\label` | ✅（`<mrow class="tml-label">`） | ❌ `Undefined control sequence` | ❌ | Temml 独有的"额外支持"，会让"换后端才不报错"形成能力倒挂 |
| `\href` | ❌ 硬失败 `Unsupported function name`（`trust:true` 也一样） | ⚠️ 红字回显（非链接） | 取决于宿主 trust | 失败模式不同：整式失败 vs 内联红字 |
| `\htmlClass` | ❌ 硬失败 | ⚠️ 红字回显 | 取决于宿主 | 同上 |
| `\includegraphics` | `trust:false` → 硬失败 `Function "\includegraphics" is not trusted`；`trust:true` → **输出原始 `<img src=…>`** | ⚠️ 红字回显（`trust:false`） | 取决于宿主 trust | **安全面**：Temml 的 trust 一旦打开就等于在 markup 里开内容注入口 → 本后端把 `trust` 硬钉为 `false`，不给调用方开关 |
| TeX 注解 `<annotation>` | 默认**不带**；`annotate:true` 才加 `<annotation encoding="application/x-tex">` | `output:"mathml"` 恒带 annotation | 导出路径带 | 走 §7 MathML 净化 profile 时是**不同结构**，不能按同一预期断言 |
| 输出种类 | 仅 `mathml` | `html` / `mathml` / `htmlAndMathml` | `html`（屏幕）/ `mathml`（导出） | 契约 B 的 `output` 字段因此不对称（见 §5.4） |
| 外层包装 | `<math display="block" class="tml-display" style="display:block math;">` 直出 | `html`：`<span class="katex"><span class="katex-html">…`；`mathml`：额外套一层 `<span class="katex">` | 同裸库 | DOM 选择器、净化 profile、CSS 全部不同 |
| `throwOnError` 默认值 | **`false`** → 解析失败时返回 `<span class="temml-error">…</span>`（"假成功"） | `true` → 抛出 | `true` | 后端必须显式 `throwOnError:true` 才能把错误映射到 `invalid`（已实现） |
| 错误定位 | `ParseError.position`（**只给起点**）：`\frac{1}` → 8（= EOF） | 同：`ParseError.position` → 8 | — | 契约 `range.end` 只能保守派生（见 §4.3） |
| 样式/字体依赖 | 需 `Temml-*.css`（如 `Temml-Latin-Modern.css`）+ 本地数学字体 `Latin Modern Math` / `Asana Math`（**不随包**）；`*.mathscr` 另需 `Temml.woff2` | 宿主已加载 `katex.min.css` | — | 用户机器缺字体时度量/字形与 KaTeX 必然不同，且这是**部署态**差异，插件无法检测 |

> 表格来源：本轮 Node 探针（两侧同一组源文）＋ `BENCH-BASELINE.md` §10 的交叉核对（其 fixture 与本节不同，字节数不可直接对齐）。KaTeX 两个"✅"的区别是"语义支持"与"红字回显"，已在行内标注。

### 2.1 同请求输出字节（本轮实测，`displayMode:true`）

| 源文 | Temml（MathML） | KaTeX（HTML，宿主口径） | 比值 |
|---|---:|---:|---:|
| `\frac{a}{b}` | 112 B | 1,048 B | 9.4× |
| `\begin{pmatrix}a&b\\c&d\end{pmatrix}` | 516 B | 1,734 B | 3.4× |
| `\begin{aligned}a&=b\\c&=d\end{aligned}` | 528 B | 1,742 B | 3.3× |
| `x=1\tag{7}` | 332 B | 748 B | 2.3× |
| `\color{red}{x+y}` | 156 B | 593 B | 3.8× |
| `\text{质能方程}E=mc^2` | 192 B | 1,020 B | 5.3× |
| `\RR`（宏） | 87 B | 237 B | 2.7× |
| `\begin{cases}x&a>0\\-x&a<0\end{cases}` | 689 B | 2,014 B | 2.9× |

**读法**：Temml 的**输出 markup** 明显更小（MathML 由浏览器排版，不需要 KaTeX 的辅助 span 树），
`BENCH-BASELINE.md` §11 的布局代理也显示 Temml 在 100 节点批量下更快（0.4/3.5/5.7 ms vs 1.8/7.3/13.2 ms）。
但这两项都是**每公式**收益，抵不掉 §3 的**一次性**净增传输；且 §11 明确自述"不是宿主基线"，
不足以签发"用户可见更快"的结论。

## 3. 体积账：93,250 B 是净增，不是替代

宿主已经自带 KaTeX（屏幕与导出都在用）。引入 Temml **不会**卸载或减少宿主 KaTeX 的任何字节，
因此这不是"两个引擎二选一"，而是"在既有 KaTeX 之上再叠一个引擎"。

| 资产 | 未压缩 | gzip（zlib 9） | brotli | 说明 |
|---|---:|---:|---:|---|
| `temml/dist/temml.mjs` | 478,952 | 115,418 | **93,250** | brotli 与 `ARCHITECTURE-FREEZE` §3.1 一致；gzip 与 `gzip -9` 命令行实现差 ±100 B |
| `temml/dist/Temml-Latin-Modern.css` | 9,288 | 2,962 | 2,505 | 其它字体变体 2,312–2,505 B |
| `temml/dist/Temml.woff2` | 9,404 | 9,427 | 9,408 | 已压缩，gzip/brotli 都无法再压；`*.mathscr` 用 |
| **Temml 净增小计** | **497,644** | — | **105,163** | = 93,250 + 2,505 + 9,408 |
| 参照：宿主已自带 `katex/dist/katex.min.js` | 272,868 | 76,088 | 63,029 | **不因 Temml 减少** |
| 参照：插件现有 `dist/index.js` | 372,440 | 121,294 | 107,518 | `BENCH-BASELINE.md` §9 |

- 只算 JS：`93,250 / 107,518 = +86.7%` 的现有主包 brotli 体积，且每次插件更新都要重付。
- 含 CSS+字体：约 `+105,163 B`（≈ 现有主包的 +97.8%）。
- 相对首会话 30.5 MB 的 brotli 基线（字体 23.8 MB + wasm 6.8 MB）比例很小 —— **这不是"免费"的理由**：
  成立的前提是用户真的走到了需要 TeX 的路径，而 TeX 路径本来就已经有 KaTeX 在渲染。
- 字体还有一个**不可测成本**：`Temml-Latin-Modern.css` 依赖本地安装的 `Latin Modern Math`（未随包），
  `Temml-Asana.css` 依赖 `Asana Math`。缺字体时的回退度量差异无法在插件里审计，只能靠视觉验收。

## 4. 本轮实现与实测（`src/renderer/tex-backends/`）

### 4.1 三态收敛（T-4 / F-1 同精神）

| 场景 | 结果 | 实测 |
|---|---|---|
| 正常渲染 | `rendered`（`output:"mathml"`、`version`、`markup`） | `\frac{a}{b}` → `<math …><mfrac><mi>a</mi><mi>b</mi></mfrac></math>` |
| 模块缺失/加载抛出 | `unavailable`，`detail` 以 `temml-load-failed:` 开头；`load()` **永不 reject** | `load: () => { throw new Error("Cannot find module 'temml'") }` |
| 模块形状非法（无 `renderToString`） | `unavailable`（`temml-shape-invalid:`），**不猜其它入口** | `{}`、`{render}`、`{version}`、`null` 四种 |
| 未 `load()` 就 `render()` | `unavailable`（`temml-not-loaded:`） | 契约测试钉死；仓库未装 temml 时也是这条路径 |
| 解析失败 | `invalid`（`temml-parse:`）+ 诊断保留 `range` 起点 | `\frac{1}` → `{start:8,end:8}`（8 = 源文长度，EOF 零宽） |
| 引擎内部异常 / 非 Error 抛出 | `invalid`（`temml-runtime:`），异常不逃逸 | 抛数组 `["MhchemBugT", …]` → `detail` 仍可读 |
| 请求 `output:"html"` | `invalid`（`temml-output-mismatch:`），**不把 MathML 冒充 HTML** | 引擎零调用 |
| 源文超预算（默认 32,768 字符） | `invalid`（`temml-source-too-large:`），不静默截断 | 与宿主导出 `native-katex-export.ts:95` 同口径 |
| mhchem 不可用且源文使用 `\ce` | `unavailable`（`temml-mhchem-unavailable:` + 原因） | 只拦 `\ce`/`\pu`，其它公式照常渲染 |

### 4.2 mhchem：核心内建，contrib 不能显式 import

- **核心内建**：`dist/temml.mjs` 里直接有 `defineMacro("\\ce", …)`（`grep -c chemParse` = 108），
  实测 `\ce{H2O}`、`\ce{CO2 + C -> 2 CO}`、`\pu{123 kJ/mol}` 均产出 MathML。后端据此外报
  `mhchem: {available:true, source:"bundled"}`（**能力探测**，不是假设）。
- **contrib 路径不可用**：`contrib/mhchem/mhchem.js` 是浏览器脚本，顶层直接写
  `temml.__defineMacro(…)`，`import()` 实测抛 `ReferenceError: temml is not defined`。
  它要求页面先有全局 `temml`——写全局违反 T-1，所以后端**不**默认加载 contrib，
  只保留 `loadMhchem` 注入点，并在探测失败时把上述原因如实记进 `mhchem.reason`。
- 对照臂相反：KaTeX 的 `katex/contrib/mhchem` 是**可 import 的模块**（`BENCH-BASELINE.md:223` 用它跑通），
  但宿主实际用的是独立 `<script>`（`native-katex-export.ts:8-11`）。所以"裸 KaTeX 对照臂测不到 `\ce`"
  是**对照臂的已知差异**，不构成 Temml 的优势证据——宿主侧 `\ce` 一直是可用的。

### 4.3 错误区间：只给起点，就不编造终点

KaTeX 与 Temml 的 `ParseError` 都只暴露 `position`（起点）。契约要求"无法定位时为 null，不得编造"，
因此实现取 `start = clamp(position)`、`end = min(start+1, length)`（EOF 时为零宽区间），
并在 `support.ts` 写清这个推导。实测两侧对同一 `\frac{1}` 都给 `position = 8`，口径一致。

### 4.4 安全默认值（调用方不可覆盖）

`TexRenderOptions` **没有** `trust` 字段；后端把 `trust:false`、`throwOnError:true` 硬钉：
- `throwOnError:false`（Temml 默认）会返回 `<span class="temml-error">…` 的"假成功"——必须拒绝；
- `trust:true` 时 `\includegraphics` 会输出原始 `<img src>`，等于内容注入口——本后端不开这道门。

### 4.5 T-1 证据

- `src/renderer/tex-backends/**` 源码（去注释后）零 `window` / `document` / `globalThis` / `new Worker` /
  `createObjectURL` / `createElement` / `eval` / `new Function`；零 `…katex` 宿主句柄引用（源码门禁测试）；
- 渲染前后 `globalThis` 无 `katex` / `temml` / `Temml`；真实 Temml 在**无 `window`、无 `document`** 的
  Node 环境下正常产出 markup（MathML 纯字符串，不碰 DOM）；
- `native-katex-export.ts`（宿主 KaTeX 唯一合法读取点，自带 `assertCurrent` 身份断言）**未被触碰**，
  本模块既没有 import 它，也没有替换/覆盖任何宿主 KaTeX 行为。

## 5. R-08：屏幕/导出引擎分叉（插件侧无解）

### 5.1 事实链

1. 屏幕：若接入 Temml，插件首次**自己**渲染 TeX（此前 TeX 一律交宿主）。
2. 导出（PDF/文档）：`src/features/formula-export/native-katex-export.ts:98` 用
   `renderer.renderToString(source, {output:"mathml", …})`，`renderer` = `host.katex` —— **不经插件**。
3. 剪贴板（富文本外发）：`docs/engineering/R4_GLOBAL_RENDER_CONTRACT.md:75` 记录宿主
   `richClipboard.ts` 直接 `window.katex.renderToString(..., {output:"mathml"})` —— **不经插件**。
4. 导出的引擎选择在 `src/index.ts:5309-5319`（`resolveEngine`），插件能做的只有"记录差异"。

### 5.2 为什么会"两种外观"

- 排版层不同：Temml 产出 MathML，由**浏览器 MathML 引擎**排版；宿主 KaTeX 产出 HTML 盒模型 + `katex.min.css`。
  两者字形、间距、上下标基线、伸缩括号、对齐列宽都不是同一套实现。
- 样式层不同：KaTeX 依赖宿主已加载的 `katex.min.css` 与 KaTeX 字体；Temml 需要 `Temml-*.css`，
  且默认 CSS 依赖**本地安装**的 `Latin Modern Math`（或 `Asana Math`）——缺字体时回退字体不同。
- 注解层不同：KaTeX `output:"mathml"` 恒带 `<annotation encoding="application/x-tex">`，
  Temml 默认不带；导出的 MathML 与屏幕的 DOM 因此不是同一结构。

### 5.3 为什么"插件侧无法消除"

导出/剪贴板都在宿主内部执行、不经过插件；唯一能把它们也换到 Temml 的手段是替换
`window.katex` 或猴补丁 `KaTeX.prototype.renderToString` —— 被 T-1/AC-15 与 SA-06 B-03 明确禁止，
而且会同时污染宿主的剪贴板与导出路径（`R4…md:75`）。所以 R-08 的处置只有"声明"（用户可见文案 +
导出差异矩阵，即 AC-12），不是"修复"。

### 5.4 与 §9 缓存键口径的一处待决议差异（不改契约，仅记录）

`ARCHITECTURE-FREEZE` §9 把 Temml 的键 `output` 记为 `"html"`；但实测 Temml **只产出 MathML 标记**
（`output:"mathml"`），本模块因此如实报告 `describeTexBackendIdentity("temml").output === "mathml"`、
`rendered.output === "mathml"`。键 token 属于 `OPT-INT-01` 的接线决定，本模块不改 §9、也不假装
Temml 会产出 HTML；接线时必须显式决定该键用 `"mathml"` 还是保留 `"html"` 作为域隔离标记（见 A3）。

## 6. 结论与启用前置验收项

### 6.1 结论：**不建议进入默认**

- 收益侧只有"每公式 markup 更小 + 可能的布局批量优势"（§2.1、§3 末），都是函数级/代理级证据，
  没有宿主端到端数据（`BENCH-BASELINE.md` §12 明确标注 unsuitable）。
- 成本侧是确定的：+86.7% 主包传输（含 CSS/字体 ≈ +97.8%）、CSS/字体部署面、R-08 双外观、
  覆盖与失败模式差异、`throwOnError` 陷阱。
- 因此维持 D3：**Temml 只作实验后端**，本模块保持未接线；生产 TeX 继续由宿主 KaTeX 负责。

### 6.2 若要启用，必须先满足的验收项

| # | 项 | 判据（可复核） |
|---|---|---|
| A1 | **依赖引入决策**（用户确认） | `package.json`/锁文件新增 `temml@0.14.0`（或 vendoring 方案）、`CREDITS.md`/SBOM 记录 MIT 原文与 tarball SHA-256；`AC-…` 许可门禁通过（SA-06 R-15） |
| A2 | **引擎决议三值化**（R-03） | `resolve_typst` 的 `null` 语义保持"宿主 KaTeX"；Temml 走**非 null** 的新 decision；`{engine, backend}` 穷尽映射单测（SA-06 R-03 / B-01） |
| A3 | **缓存键身份** | 键的 `engineVersion`/`output` 与 §9 一致或显式改写 §9；`createRenderKey` 的 `engine`/`output` 参数化（`src/index.ts:352`/`:413`，W-1）；`output` token 用 `"mathml"` 还是 `"html"` 必须书面决定 |
| A4 | **MathML 净化 profile** | 契约 C 的 `mathml-sanitizer.ts` + `NM-01…NM-16` 断言落地；Temml 默认无 `annotation`、`annotate:true` 才有 → 两种结构分别断言；`annotation-xml` 一律拒绝 |
| A5 | **屏幕 CSS/字体策略** | 选择 `Temml-*.css` 变体并确认字体可用性（缺字体时的回退与度量差异需给出验收样本）；与宿主 `katex.min.css` 共存不互相污染；`display:block math` 在目标 Chromium/Electron 的排版实测（对应 SA-06 U-05） |
| A6 | **R-08 用户可见声明**（AC-12） | 文案 + 导出/剪贴板差异矩阵进实现文档与用户可见说明；`resolveEngine`（`src/index.ts:5309-5319`）记录差异；验收矩阵落测 |
| A7 | **视觉差分金标** | 同一组黄金公式（含 `\ce`、CJK、矩阵、`\tag`、`\color`、`aligned`）在"屏幕 Temml / 导出 KaTeX"两侧的人工签收样本；`\ce` 单列一行（§2 的机制差异） |
| A8 | **降级策略** | `\href`/`\htmlClass` 硬失败与 KaTeX 红字回显的差异如何处理（落到宿主 KaTeX？还是显示诊断？）必须一次性决定并记入键（INV-11 不得按可用性在刷新间切换）；`invalid`/`unavailable` 不写成功缓存 |
| A9 | **调度/生命周期不变量** | INV-02 提交前比对 `compile_scheduler.generation`；INV-11 同一 revision 一次性决定；不新增 Worker、不用 `blob:`（AC-13）；主包 `eval`/`new Function` 门禁（AC-14） |
| A10 | **源码门禁与平台声明** | `window.katex`/`KaTeX.prototype` 零写入断言（AC-15）；若读宿主 KaTeX 必须带 `assertCurrent` 式校验（AC-16）；**不得**因 Temml 扩大任何平台支持声明（SA-06 Q6） |

在这些项完成之前，本模块的正确状态就是"存在、被测、未接线"。

## 7. 复跑与证据

命令（在仓库根执行）：

```bash
# 1) 三态/宏/门禁 + 契约边界（无外部依赖，真实臂 skip）
node --test "tests/renderer/tex-backends/**/*.test.mjs"
#    → exit 0；tests 22 / pass 21 / fail 0 / skipped 1（skip 原因由 t.diagnostic 打印）

# 2) 真实 Temml conformance（分式/矩阵/aligned/\ce/CJK/非法源/宏/displayMode/tag/trust）
TYPST_TEX_TEMML=tmp/opt-research/unpacked/temml-0.14.0/package \
  node --test "tests/renderer/tex-backends/**/*.test.mjs"
#    → exit 0；tests 33 / pass 33 / fail 0 / skipped 0

# 3) 类型检查
npx tsc --noEmit -p tsconfig.json      # → exit 0

# 4a) 既有 renderer 用例回归（不含子目录；本模块纯新增，不改任何既有文件）
node --test "tests/renderer/*.test.mjs"      # → exit 0；tests 755 / pass 755 / fail 0 / skipped 0
# 4b) 递归包含 tests/renderer 下全部子目录（含本轮新增 22 项）
#     → exit 0；fail 0。总数随其它在途任务的新增用例变化，本轮快照 tests 848 / pass 826 / skipped 22
node --test "tests/renderer/**/*.test.mjs"
```

体积复跑（与 §3 同口径，`zlib` 默认质量）：

```bash
node -e 'const z=require("zlib"),fs=require("fs");for(const f of process.argv.slice(1)){const b=fs.readFileSync(f);console.log(f,b.length,z.gzipSync(b,{level:9}).length,z.brotliCompressSync(b).length)}' \
  tmp/opt-research/unpacked/temml-0.14.0/package/dist/temml.mjs \
  tmp/opt-research/unpacked/temml-0.14.0/package/dist/Temml-Latin-Modern.css \
  tmp/opt-research/unpacked/temml-0.14.0/package/dist/Temml.woff2 \
  tmp/opt-bench-tex/node_modules/katex/dist/katex.min.js
```

证据路径：

- 实现：`src/renderer/tex-backends/{types,support,temml-backend,katex-reference,index}.ts`
- 测试：`tests/renderer/tex-backends/{temml-backend,tex-backend-contract}.test.mjs`
- 参考包（只读，未复制进 `src/`/`tests/`）：`tmp/opt-research/unpacked/temml-0.14.0/package/`
  （`dist/temml.mjs`、`dist/temml.d.ts`、`contrib/mhchem/mhchem.js`、`dist/Temml-*.css`）
- 对照臂（只读）：`tmp/opt-bench-tex/node_modules/katex/dist/katex.mjs`、`…/temml/`
- 既有基线交叉核对：`docs/engineering/OPT/bench/BENCH-BASELINE.md` §10（TeX 函数级，明确"不可与宿主比"）、§11（Chrome headless 代理，自述"不是宿主基线"）
- 契约/审计：`docs/engineering/OPT/ARCHITECTURE-FREEZE.md` §2/§3.1/§6/§9/§12、`docs/engineering/OPT/audit/HOST-SECURITY-AUDIT.md`（R-08、R-15、AC-12/13/14/15/16、B-01/B-03/B-07/B-12）

## 8. 声明

**本模块未接线**：`src/` 中除 `src/renderer/tex-backends/` 自身之外**没有任何文件引用** `tex-backends`
（契约测试 `未接线证据` 逐文件扫描断言）；`package.json` 的 `dependencies`/`devDependencies` 均不含
`temml`/`katex`。**`window.katex` 零写入**：源码门禁断言零全局访问、零宿主 KaTeX 句柄引用。**未改任何全局、未碰 DOM、未新增 Worker/blob/`eval`。**
