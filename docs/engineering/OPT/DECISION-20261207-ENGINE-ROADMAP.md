# 开发决策记录：轻量渲染引擎路线（2026-12-07）

> 决策来源：用户/云端评审（外部核查）。本文件是**决策的唯一落地记录**，与 [OPT-REPORT](OPT-REPORT.md) 的实测数据配合阅读。
> 基线：`git HEAD 3acdf71` + 本轮工作树改动（D1 已接线、默认关闭）。
> 记录人：主执行（Orchestrator）。**本文件不代表任何一项已完成**，状态列见 §4。

## 1. 决策要点（已采纳）

| # | 决策 | 理由 |
|---|---|---|
| R1 | **保留 Typlet MathML 为 D1 实验功能，默认关闭；暂缓 D2/D3** | 保真度门禁未过、真机未验；默认切换没有证据支撑 |
| R2 | **研发重点转向**：Typst 原生排版管线精简 + 字体按需加载 | 字体占首传 77.8%（23.75 MB）且**零渲染风险**；精简 WASM 保留语义一致性 |
| R3 | **否决**「生产同版本 Typst 原生 → MathML」 | Typst 0.13.x 无稳定数学 MathML 导出；0.15.x 才正式引入，且仍需完整编译器 + 浏览器 MathML 排版差异 |
| R4 | **重点研究** Typlet 原生 Layout → SVG（C2） | 当前用的是 `mathml` 通道（浏览器排版），**未评价** Typlet 自己的排版引擎；上游已把 `svg` 列入计划 |
| R5 | **重点研究** 原生 Typst + `typst-svg` 最小 WASM（C1） | 语义一致性最强的路线；2 MB brotli 是**探索目标**，不是承诺 |
| R6 | 字体按需加载**立即实施**；持久化渲染缓存推荐实施 | 收益确定性最高 |
| R7 | 架构方向：**Single Semantic Authority + Pluggable Rendering Backend** | 完整编译器持最终语义解释权；轻量后端只在受控子集 + 版本一致 + 排版门禁通过时才可独立输出 |
| R8 | Temml / MiTeX 维持原裁决（不接线 / 不采用） | 不变 |

## 2. 对决策依据的独立核验（主执行，2026-12-07）

| 待核验项 | 结果 | 证据 |
|---|---|---|
| `typst-svg` 在 v0.13.1 是否提供 `svg_frame(&Frame)` | ✅ **成立** | `curl https://raw.githubusercontent.com/typst/typst/v0.13.1/crates/typst-svg/src/lib.rs` → `pub fn svg_frame(frame: &Frame) -> String`（另见 `pub fn svg(page: &Page)`） |
| Typlet 是否计划 SVG / 公开 layout | ✅ **成立（Planned，未发布）** | 上游 `docs/DESIGN.md §2.4 "Planned: svg"`：每个公式一个独立 SVG，字形转轮廓路径，无需字体/CSS，`fill="currentColor"`，带 `role="img"` 与 `<title>`；当前 npm 0.2.0 的导出**没有** `layout()`（实测 `typlet` 主入口导出：`parse/KindName/SyntaxNode/...`，无 `layout`） |
| `typlet/mathml` 是否剔除了排版引擎 | ⚠️ **部分成立** | `dist/mathml.js` 240,049 B vs `dist/index.js` 446,841 B（约一半），且 `mathml` 入口**只允许 `output:"mathml"`**（实测报错 `renders only output: 'mathml'`）；是否物理剔除布局代码未逐符号确认 |
| Typlet 上游的保真度自测口径 | ✅ 存在，且与我们的口径不同 | `DESIGN.md`：把 Typlet HTML 与 Typst SVG 在 Chromium/Firefox/WebKit 按 **32 px per em** 比对 **ink**（"at most a small share of either's ink lacks a match within a pixel"）；我们上一轮用的是 **bbox 相对差 + 未对齐 em 基准** |
| Rust/WASM PoC 可行性 | ✅ 工具链就绪、⚠️ 目标缺失 | `cargo 1.100.1` / `rustc 1.100.1` 可用；crates.io 可达（`typst-svg-0.13.1.crate` HTTP 200）；**`wasm32-unknown-unknown` 未安装**、无 `wasm-opt`/`twiggy` |

## 3. 对我方上一轮报告的**更正**（评审指出的问题，已确认属实的部分）

### 3.1 「跳过 WASM 初始化」被过度表述 → 改为文档级指标

上一轮 §0/§10.5 用"轻量公式 0 次 WASM 初始化（`workerFactory` spy 0 次）"表述收益，这是**单公式口径**。评审给出的文档级模型是对的：

- 设单公式命中轻量路径概率 `p`（我们实测 p ≈ 71/85 ≈ 0.835），`N` 条公式的笔记**完全避免**初始化的概率为 `P(N) = p^N`。
- `N=20` → **2.7%**；`N=50` → 0.02%。即：**绝大多数真实笔记仍会初始化完整编译器**。
- 因此 Typlet 的主要价值应重新表述为：**更快呈现部分公式 + 提高批量吞吐 + 降低热路径延迟**，"省掉 WASM 初始化"只在小文档成立。
- ⚠️ 该模型假设公式独立；真实笔记里公式类型高度相关（一篇全简单 / 一篇全复杂），实际 `P(N)` 会高于独立假设。**必须用真实笔记测**（新增指标：`document-level fallback rate`、`session-level fallback rate`）。

### 3.2 内存数字两种口径未区分

- `~490 MiB`：`OPT-B01` 的 **rss 峰值**（批量/内存套件运行期间的峰值采样）。
- `~202 MB`：`OPT-B02` 的 **引擎就绪后** rss（fast path 冷进程 127–133 MB 的对照臂）。
两者都真实但**不可互换引用**；后续报告必须带"何时采样"的标签。

### 3.3 保真度 8/8 的**量法**存在疑点（复核中）

评审指出"MathML 通道 ≠ Typlet 排版通道"这一点成立。进一步地，我方发现上一轮 A/B 很可能**没有对齐 em 基准**：

- `typlet.css` 的 `.typlet { font: normal 1em … }`、`.typlet-display { margin: 1em 0 }` → Typlet HTML 尺寸**完全跟随继承的 font-size**；
- 生产 SVG 由 13pt 模板排版（1em = 13pt = 17.333 CSS px），而 A/B 页面默认 ~16px/em；
- 上游自测用的是 **32 px per em + ink 比对**，不是 bbox 相对差。

→ `OPT-FID-02` 已出结果，**上一轮 8/8 作为"排版不达标"的证据不成立**：

| 夹具（非 CJK 块级） | 受控 32px/em 下 HTML vs SVG 缩放 | 判定 |
|---|---|---|
| frac | 宽 0.86% · 高 0.42% | ✅ |
| matrix3 | 宽 2.55% · 高 1.13% | ✅ |
| cases | 宽 0.19% · 高 2.50% | ✅ |
| integral | 宽 1.14% · 高 1.71% | ✅ |
| advanced（根式/大运算符） | 宽 1.98% · 高 1.53% | ✅ |

- **五个非 CJK 块级类别全部 <5%**（受控 32px/em；`previous8of8WasMeasurementArtifact = true`）。上一轮 18–40% 的差几乎全部来自量法：SVG 的 1 unit = 1pt 且按 **1 unit = 1 CSS px** 呈现（实际 13px/em），而我们拿 16px/em 的页面去比。
- **MathML 通道确实更差**：同基准下仅 2/8 过阈（matrix 宽 +26.5%、cases +20.2%，对齐 CSS 无效）→ 印证评审"MathML 舍弃了排版引擎"的判断，`MathML` 不应作为布局通道。
- **CJK 仍不达标**：`"酉空间"` 高 +23.1%、`x_"阈值"` 高 +9.7%（宽几乎为 0 差），维持"含中文强制完整编译器"。
- **inline 夹具量法不可比**（SVG 侧 inline 模板 units/em = 33.8，与块级 13 不同），需用生产 inline 产物重测，当前不算证据。
- **生产口径陷阱（已修）**：若把轻量容器设成 13pt，会比同位置 SVG 整体大约 33%（1.333×）。已把 `lightMathFontSize` 从 `13pt` 改为 **`13px`** 并用测试钉死（`tests/renderer/light-math-presentation.test.mjs`）。

### 3.4 WP-05 可行性实测（最小 WASM 体积上界）

按 `typst = "=0.13.1"`（`default-features = false`）+ `typst-svg = "=0.13.1"` 建 cdylib（`opt-level="z"`、LTO、strip、`panic="abort"`、**不含字体**、World 为链接探针）：

| 产物 | raw | gzip-9 | brotli-9 | brotli-11 | 对比生产 compiler WASM（21,678,478 B） |
|---|---:|---:|---:|---:|---:|
| `typst_math_min.wasm` | **10,177,216** | 3,466,753 | 2,822,441 | **2,565,477** | **46.9%** |

结论：**「2 MB brotli」不是天方夜谭**——朴素构建已是 **2.57 MB brotli-11**，距目标约 28%；且依赖图里仍拉着 `typst-html`、`image`、`fontdb`（0.13 的硬依赖），再叠加 `wasm-opt -Oz`（本机未装）与裁剪，目标可达性属"**需 PoC 验证但方向正确**"，不能当作工程承诺。⚠️ 该探针 World **无字体**，只证明链接体积，不证明可运行。

### 3.5 WP-03a 结果：inline **未通过**门禁，且是正确的 em 锚定值已确定

用**生产 inline 产物**（`prepareMathSource({display:"inline"})` + pin/measure 基线查询 + 生产 `apply_inline_svg_size` 呈现：`width/height = data/11 em`、`vertical-align = -(height−baselinePt)/11 em`）做 like-for-like：

- **正确 em 锚定**：`13/11 × 宿主字号` = **1.1818em**（16px 宿主 → 18.909px）。扫参得到的 1.35 是**补偿水平间距缺口**的错误解，不得当锚定值。
- **门禁**：布局 `<5%` 仅 **1/6**（根式 3.85%/0%）；基线 `<0.5px` 仅 **1/6**（纯符号 0.44px）；分式 7.41%/11.11% 近但不过；纯符号链宽 **+48.75%**、长公式宽 **+50.25%**。
- **关键归因**：扫参无法补救（最佳 ratio 下仍窄 41–43%），说明是**真实水平间距差**（Typlet 未复现 Typst 的运算符间距），不是锚定错。**因此 inline 不能按类别放行**。
- **CJK inline**：宽 7.1–15.3%、高 11.1–22.2%、基线 3.5–4.4px，字体来自浏览器 fallback（Typlet 无 CJK 字体）→ 维持强制完整编译器。
- **分层结论**：`布局一致 ≠ 像素一致`。所有 inline 臂的 ink 不匹配 35–95%，**不得宣称像素级一致**。

→ 若 D1 将来启用 inline，字号取 **1.1818em**；但按本轮判据，**inline 应继续走完整编译器**，只保留块级非 CJK 作为候选放行面。

### 3.6 WP-02 结果：**字体按需加载是最高性价比项**，但 ≤5 MB 不可能

实测（Node v26.14.0，brotli-9，逐文件 size+sha256 复核；[FONT-LOADING-ANALYSIS](bench/FONT-LOADING-ANALYSIS.md)）：

| 策略 | 文件数 | raw | brotli-9 | vs 现状 |
|---|---:|---:|---:|---:|
| a 现状全量 | 25 | 56,614,470 | **30,571,958** | — |
| b1 整字体按需（无 CJK） | 24 | 32,071,390 | **12,247,997** | **−59.9%** |
| b1″ 数学最小集（7 字体 + 2 wasm） | 9 | 26,446,742 | **9,083,121** | **−70.3%** |
| c1 子集数学集 + wasm | 9 | 25,212,510 | **8,342,385** | −72.7% |
| 理论地板（字体全不传） | 2 | 22,659,606 | 6,782,644 | — |

- **≤10 MB 可达**（b1″/c1），但**单纯"整字体按需"只有 12.25 MB，不够**；**≤5 MB 在本架构不可能**（两个 WASM 的 brotli 单独 6.78 MB）。
- **子集化性价比为负**：CJK 子集化只省 35.5% 且单次 313 s；`NewCMMath-*` 因 MATH 表闭包只到 ~80%；只再多省 0.74 MB 却要背"逐字形金标 + 构建期 + 缺字面收窄"。建议**从 P0 降级**，只保留"删 CJK 常驻"档（零字形风险）。
- **三条实施前置（缺一不可，均已定位到代码）**：
  1. `runtime-assets.ts` 的 `fontDigest` 现在是"全部 23 项字体的摘要" → 按需加载后不同字体集会**同摘要** → 编译缓存键相同 → **可能复用用错字体渲染的旧 SVG**。必须改为"本次实际装入集合"的摘要。
  2. `worker-protocol.ts` 的 `initialize` **不可重入**，`extraFonts` 只挂在 initialize → 字体晚到**必须新增协议字段/消息**（属 Worker ABI 变更，需独立验收）。
  3. `check_missing_glyphs` 以"字体栈"而非"已加载字体"为判据 → 按需加载后会从偶发误报**退化为系统性漏报**，必须同批修正。
- 另发现：`font-coverage.json` 每个家族只用排序首个文件（多为 Bold）代表整族，生成脚本只打印 NOTE、产物无字段——子集/覆盖若要用，需先修此缺陷。

### 3.7 WP-05 结果：C1 路线**可运行且更快**，但体积目标必须重定

PoC 已跑通（无 wasm-bindgen、零 import、裸 C ABI；`typst 0.13.1` + `typst-svg`，内嵌 `NewCMMath-Book.otf` + `NewCM10-Regular.otf`；[WP05-MINIMAL-WASM-POC](bench/WP05-MINIMAL-WASM-POC.md)）：

| 指标 | C1 PoC | 生产 typst.ts | 结论 |
|---|---:|---:|---|
| 体积（含 2 字体，brotli-11） | **5,257,779 B（5.01 MiB）** | 编译器 6.48 MB + 渲染器 0.30 MB（brotli，不含字体） | C1 更小，且**去掉向量 IR + 独立渲染器** |
| 冷启动到首个 SVG | **60.2 ms** | 引擎初始化 307.5 ms | ≈5× |
| 单条公式 | **1.06 ms**（p50） | 5.14–11.82 ms | ≈5× |
| 几何一致性（4 夹具，同源模板） | **4/4 < 2.9%** | — | 残差 −2.7% 高来自字体栈差异（23 vs 2 字体） |

- **上轮 10.18 MB 是下界不是上界**：当时 `source()` 恒 `Err`，LTO 把 compile+SVG 路径 devirtualize 删掉了（wasm 里搜不到 `typst-doc` 字符串，0 命中 vs 本轮 1 命中）。本轮实测 raw 15,858,999 B。
- **feature 裁剪空间 = 0**：`typst`/`typst-library` 0.13.1 **没有 `[features]` 段、0 个 optional 依赖**，`default-features=false` 是 no-op；`typst-html`/`image`/`fontdb`/`icu_*`/`syntect` 全是硬依赖。要压体积只能 **fork typst**。
- **`wasm-opt -Oz` 不值得**：raw −10.3%，但 **brotli-11 +0.3%（反而变大）**，SVG 逐字节不变。
- ⚠️ **CJK 静默失败**：`$ "酉空间" $` → `status=0 成功`、`viewBox 0 0 0 0`、201 B 空 `<g/>`，**既不报 error 也不报 warning**。生产同条 39×10 靠的是 24.5 MB 的 Noto CJK。→ **必须加"输出尺寸自检"**，否则任何字体缺失都会变成静默空白。

**决策含义**：C1 应定位为**延迟收益**（60 ms / 1 ms/式），不是"裁到 2 MB"（在 0.13.1 依赖图下没有出口）。体积上它比现有 typst.ts 编译器+渲染器（6.78 MB brotli）更小，但**仍大于"字体按需 + 现有编译器"的 9.08 MB 方案里 C1 自身可替代的部分**——两者要在 WP-08 用同一判据比较。

### 3.8 WP-04 结果：C2（Typlet 自排版 → SVG）**结构上成立**

源码级 PoC（tag `v0.2.0` / commit `c3ebcac2…`，tarball sha256 `e1fddb1f…`）：

- 给 Typlet 加 `layout()` 导出（约 60–80 行）后，用其 frame 树的字形基线 + **仓库自带字体的轮廓路径**，产出 **5/5 完全自包含 SVG**：无 CSS、无 web font、`fill="currentColor"`、`role="img"` + `<title>`、**0 个缺字形**。
- 判据：**box 3/5 过**（非 CJK 1.67–4.10%）、baseline 2/3。
- **ink 已完成基标定（同一次运行，双基）**：32 px/em 下 1.38–20.75%；**生产原生 13 px/em 下 12.83 / 1.38 / 13.35 / 3.21 / 14.29%**。六个单字形探针中 **4 个在 13 px/em 下 0.00%（像素级重合）**，同批在 32 px/em 升到 4–12% → **ink 主要是分辨率/±1px 容差的量法假象**，与之前推翻的 8/8 同源。
- **仍为真实字形差（已定位，未修）**：① `+` 轮廓/笔画差 12.50%；② `(` 的 ink bbox 宽比 **1.25×** —— 生产用真拉伸变体，PoC 用 bbox 拟合近似（`stretched delimiter / ssty`）；③ CJK 高度 +15.27% / +30.00% 来自浏览器回退字体的 em 盒。
- **viewBox 可直接 1:1 比，但必须先 ×13/11**：自产 path 坐标是 pt、1em = 13 units；Typlet 原生布局帧是 **11 units/em**（`DEFAULT_FONT_SIZE = absPt(11)`），直接拿原始帧比会系统性小 84.6%。另生产 viewBox 取整到整数 → **<1.5% 的 Δ 不作为布局结论**。
- 体积：自产 SVG = 生产 SVG 的 **0.55–0.74×**（生产逐字形 `<defs>`+`<use>`，自产内联 `<path>`）。
- **不需要 CSS/字体** → 与"无字体"目标不冲突；CJK 用仓库 `NotoSerifCJKsc-Regular.otf` 取轮廓同样自包含。
- 上游 PR：**值得提，但真正成本不在 `layout()`，而在变体字形轮廓**（stretched delimiter / ssty）：Typlet 的 gid 来自它自己的 subset 字体，与全量 OTF 对不上（实测 `(` = 6600 vs OTF 9）。

### 3.9 WP-08 定稿：**C1 为主、C2 为轻量备选**（2026-12-07，待用户签收）

两项收尾标定都已完成，结论明确：

**C1（原生 Typst + typst-svg）**
- **同字体栈对齐后，几何与生产完全一致**：9 字体构建下 8/8 尺寸分量满足 `生产 == ceil(PoC)`（误差 <1e-9）；上一轮的 −2.7% 系统性"高度误差"是**生产侧把 bbox 向上取整到整 pt 的度量假象**。
- 体积：2 字体 **5,257,779 B br11** → 生产同栈 9 字体 **6,951,745 B br11**（+1.69 MB）。**内嵌 CJK 一票否决**：+24.5 MB raw / **+16.7 MB br11**（23.66 MB 总计、冷启 +66 ms）→ **必须走运行期字体注入**。
- 延迟：冷启 67.3 ms（9 字体）、未见公式 p50 **1.05 ms**、命中 0.41 ms。
- 静默失败：已发现**两种**形态——① 2 字体时 `$"酉空间"$` → `0×0`、201 B、零诊断；② **9 字体时同一输入 `19.5×8.554` 非零**（引号有字、汉字无字）→ 尺寸门禁失效，只有 `missing_glyph_count=3`（首缺 `U+9149`）能抓到。落地方案：**渲染前覆盖门禁（主）+ 渲染后 status/viewBox 门禁（兜底）**，ABI 增 `status=3`（空输出）、`missing_glyph_count/first`。

**C2（Typlet Layout → SVG）**
- 结构成立、自包含（无 CSS/字体）；SVG 体积是生产的 0.55–0.74×。
- 基标定后 ink 从 21.9–39.5% 降到 **13 px/em 下 12.83 / 1.38 / 13.35 / 3.21 / 14.29%**；单字形 4/6 为 **0.00%** → 主要仍是量法假象。
- **真实缺口两处**：`+` 轮廓差 12.5%；`(` 的 bbox 宽比 **1.25×**（生产用真拉伸变体，PoC 用近似）→ 上游 PR 的硬成本。
- CJK 可用（仓库 Noto 取轮廓），但高度 +15.3%/+30.0%。

| 维度 | **C1** | **C2** |
|---|---|---|
| 分发增量 | +0.17 MB br11（6.95 vs 现 6.78，含渲染器） | **+0.7 MB 量级**（126 KB JS + 字体子集） |
| 冷启动 | 67 ms | 未测（模块 import ≈140 ms 旧值） |
| 单式 | **1.05 ms** | 未测 |
| 几何/语义 | **与生产 ceil-精确一致** | box 3/5；ink 1.38–14.29%；2 处真字形差 |
| CJK | **需运行期注入（未实现）** | 可用 |
| 导出/PDF | 仍需 typst.ts（**双 WASM**） | 仍需 typst.ts（同理） |
| 维护 | 自维护薄 binding，随 typst 版本 | 依赖上游 PR（变体字形）+ 版本偏斜治理 |

**裁决（待签收）**

1. **公式渲染走 C1**：它是唯一能做到"与生产编译器逐 pt 一致 + 5× 延迟"的路线，体积代价几乎为零（+0.17 MB）；CJK 通过**运行期字体注入**解决（ABI 设计已出，未实现）。
2. **C2 保留为轻量备选**：若"7 MB wasm 不可接受"或"C1 的字体注入实现风险过高"，C2 以 0.7 MB 量级提供 3/5 的块级几何精度；**进入默认前必须**先做上游 PR 拿到真变体字形轮廓，并解决 CJK 高度。
3. **两条路线都不替换导出链**：PDF/PNG/文档继续用 typst.ts，按需懒加载；因此"双 WASM 常驻"必须由加载策略避免（公式路径只加载 C1）。
4. **共同前置门禁**（任一不满足不得接线）：
   - **CJK 门禁**：含中文公式要么正确渲染，要么显式回退——绝不允许静默空白（C1 已实测两种静默形态）。
   - **输出自检**：`status=0` 不再等于成功；必须有覆盖门禁 + 尺寸门禁。
   - **字体身份**：缓存键按"本次实际装入集合"取摘要（WP-02 已定位现有缺陷）。
   - **版本偏斜**：Typlet 侧继续由 `SYMBOL-SKEW` 自动审计；C1 侧随 typst 版本 pin 走。

## 4. 工作包与状态（本轮及后续）

| WP | 任务 | 优先级 | 建议 effort | 状态 |
|---|---|---|---|---|
| WP-01 | 思源真机验收，修复 F-05…F-10 | P0 | high | **阻塞**：本环境无 SiYuan 宿主 |
| WP-02 | 原字体按需加载及缓存 | P0 | high | 未开始 |
| WP-03 | 统一 Frame / 像素级保真度测试平台 | P0 | high | 未开始（`OPT-FID-02` 是其前哨） |
| WP-04 | Typlet Layout → SVG PoC，评估上游 PR | P1 | max | 未开始（依赖 WP-03 判据） |
| WP-05 | 原生 Typst + `typst-svg` 最小 WASM PoC | P1 | max | 未开始（工具链就绪，缺 wasm32 target） |
| WP-06 | 符号表/语法/诊断版本偏斜自动审计 | P1 | high | 未开始（现有手写规则 + `TYPST-0131-SYNTAX-GATE` 为起点） |
| WP-07 | 基于真实笔记的端到端性能评估 | P1 | high | 未开始（需真实笔记样本，涉隐私） |
| WP-08 | 根据实测最终引擎选型 | P2 | max | 未开始 |

**验收门禁（评审给定，采纳）**：语义零错误接受、视觉宽高差 <5% 且 inline 基线 <0.5 px、≥200 条真实语料、保持 CSP/净化/预算、冷启动 p95 改善 ≥30%、轻量路径传输 <500 KB brotli、精简 WASM 以 2 MB brotli 为探索目标、屏幕与导出一致性在子集内通过。

## 5. 本轮立即执行的项（不涉新引擎）

1. `OPT-FID-02`：受控 em 基准的保真度复测（决定 C2 的起点是否成立）。
2. 在报告中补齐 §3.1/§3.2 的更正与口径标签。
3. 不推进 D2、不改默认值、不动 `src/index.ts` 的接线形态。

## 6. 已冻结 / 不可回退

- 已落地的 D1 接线（默认关闭、含中文强制完整编译器、失败 fail-closed）保持不动。
- `assets-lock` / ABI / Worker 协议 / 持久化格式仍不改；新增依赖仍须同步 CREDITS/SBOM/许可/`check-release` 五件套。
