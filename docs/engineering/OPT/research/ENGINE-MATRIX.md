# ENGINE-MATRIX — 多引擎候选证据矩阵（OPT-R01）

- 角色：SA-01 Engine Researcher（只读研究者），2026-12-06。
- 目标仓库：`siyuan-typst-plugin`（`siyuan-typst-math`），git HEAD `3acdf71`，工作树 clean。
- 环境：Node v26.13.1 / npm 11.20.0 / Linux x64；registry `https://registry.npmjs.org` 可达；GitHub REST API 返回 **403 rate limit**（已实测，见下），改用 raw.githubusercontent.com、github.com HTML 页与 `commits/*.atom` feed。
- 本文所有字节数、压缩后字节数、语法通过率均来自 `tmp/opt-research/` 下的实测产物（`npm pack` + 解包 + Node `zlib`），未安装任何依赖到仓库、未改 `package.json` / `bun.lock` / `src/**` / `scripts/**` / `tests/**`。
- 机器可读版本：`docs/engineering/OPT/research/engine-matrix.json`；原始证据目录：`tmp/opt-research/evidence/`。

---

## 0. 结论先行

### 0.1 值得进入 benchmark（3 个）

| 候选 | 进入理由 |
|---|---|
| **Typlet 0.2.0** | 唯一「零 WASM、纯 JS、同步 API、直接吃 Typst 数学语法」的完整候选；自带 Typst 移植的数学 layout + HTML 输出 + MathML 无障碍输出；40/40 冒烟用例通过，39/40 由自绘 HTML 出图；字体本地 545 KB（19 个 woff2 子集），无 CDN。Brotli 后整包（含字体与 CSS）约 700 KB 量级，对比基线 56.6 MB 是两个数量级。主要代价：输出种类从 SVG 变成 HTML+MathML（与现有 SVG 管线契约不同）、CJK 文字按「一字一 em」近似并告警、无 Typst 文档引擎能力。 |
| **mmtypst 0.3.1** | 尺寸下限对照组：59,392 B JS（gzip 14,641 / brotli 12,472），无字体无 CSS，MathML 输出；可用来验证「纯 MathML + 浏览器排版」在思源宿主里的视觉下限。语法目标同为 Typst 0.15.1，但**明确不支持任何 `#` 嵌入式代码**、不支持 `set`/`show`、不支持 `mat(augment:)`——冒烟 35/40。 |
| **@myriaddreamin/typst.ts 0.7.0（编译器 + renderer）** | 必须作为「编译器升级对照臂」进 benchmark：它是唯一能覆盖现有全部能力（含 `src/features/typst-document` 的 PDF/PNG/文档 SVG、raw Typst 内容）的路线。但其编译器 WASM 从 21,732,903 B 涨到 28,325,178 B（+30.3%），且核心 Typst 从 0.13.0 跳到 0.14.2，属高风险升级，必须实测而不是拍板。 |

### 0.2 直接排除（3 个）

| 候选 | 排除理由（证据见对应章节） |
|---|---|
| **Temml 0.14.0** | TeX→MathML，**不接受 Typst 语法**。它是 KaTeX 的 MathML-only 分叉（保留 parser / macro expander / MathML，删掉 HTML 部分），语法目标是 LaTeX。对本插件（输入是 Typst 数学）不构成渲染引擎候选，只能作为「TeX 兼容入口」的备选，而本仓库的输入契约不是 TeX。 |
| **@webc.site/math 0.1.41** | 定位是「TeX 子集→MathML」，同样不接受 Typst 语法；且**许可证不可核验**：registry 声明 `MulanPSL-2.0`，但 tarball 8 个文件内无任何 LICENSE，仓库 `main`/`master` 的 `LICENSE` 均 404（已实测）。GPL-3.0-only 项目引入许可不可核验的依赖，合规上不可接受。 |
| **MiTeX（npm 实名 `mitex-wasm` 0.2.5）** | 它**不是渲染引擎**，是 TeX→Typst **源码转换器**（`convert_math(input, spec) -> string`，输出 Typst 源码字符串）。要出图必须再接一个 Typst 编译器（WASM 21.7 MB 起），形成「TeX→Typst 文本→编译器」链路，对「Typst 输入→图」的主路由没有体积或性能收益。它唯一可能的用途是独立的「TeX 粘贴导入」功能，属另一个任务，不进入本 benchmark。 |

### 0.3 一句话结论

> 若要压缩 56.6 MB 资源：**Typlet 是唯一在语法、许可、体积、CSP 四个维度同时成立的完整替代候选**；mmtypst 是尺寸/复杂度下界参考；typst.ts 0.7.0 只作为升级对照臂。Temml / @webc.site/math / MiTeX 均不解决「Typst 数学渲染」这一核心问题。

---

## 1. 基线（本仓库当前锁定资源，实测）

`scripts/assets-lock.json`（`sourceObservation: local-snapshot`）：

| 分区 | 字节 | 说明 |
|---|---:|---|
| 合计 | **56,614,470** | 与任务书一致 |
| `fonts/**` | 33,954,864 | 23 个文件；其中 `fonts/NotoSerifCJKsc-Regular.otf` = **24,543,080** |
| `wasm/**` | 22,659,606 | `typst_ts_web_compiler_bg.wasm` 21,678,478 + `typst_ts_renderer_bg.wasm` 981,128 |

**关键基线事实（影响任何升级/替换方案）**：仓库发出的编译器 WASM **不是** npm `@myriaddreamin/typst-ts-web-compiler@0.6.1-rc3` 的原始 payload。

- npm tarball 内 `pkg/typst_ts_web_compiler_bg.wasm` = 21,732,903 B，sha256 `5343822b…f8017a`（实测，`tmp/opt-research/unpacked/…`）。
- 仓库实际分发 `public/wasm/typst_ts_web_compiler_bg.wasm` = 21,678,478 B，sha256 `4c99d98b…8b2295`（实测），来源是 `vendor/typst-compiler-rc3-warning/` 的**本地重建（warning backport）**，其 README 明确写「is the rebuilt compiler, not the upstream npm binary」，并绑定 `patches/typst-ts-web-compiler-0.6.1-rc3-success-warnings.patch` 与 `patches/…-wasm-bindgen.patch`。
- 另：`scripts/typst-worker-csp-plugin.ts` 把 wasm-bindgen glue 中 3 处 `new Function(...)` 精确替换为审计过的静态函数，并在字符串不匹配时**让构建失败**（"Pinned Typst wasm-bindgen code changed; review its CSP Function binding"）。且 `src/typst/worker-runtime.ts` 以 `@myriaddreamin/typst.ts/dist/esm/compiler.mjs`、`renderer.mjs`、`options.init.mjs` 的深层路径直接 import。

> 推论：**「升级 typst.ts 到 0.7.0」不是改版本号**，而是「重新做一次 warning backport 重建 + 重钉 wasm-bindgen 替换点 + 复核 CSP 插件 + 重新验证 assets-lock」。这条成本必须计入 0.7.0 对照臂。

---

## 2. 测量方法与可复现命令

```bash
# 全部在仓库内允许写入的 tmp/opt-research 下进行，不安装依赖
cd tmp/opt-research
npm pack typlet@0.2.0 --pack-destination packs   # 其余候选同理（含 0.6.1-rc3 三个包作对照）
tar -xzf packs/<tarball>.tgz -C unpacked/<id>
node measure.mjs        # 产出 evidence/measure.json：tarball/unpacked/js/wasm/fonts/入口压缩
node compat-test.mjs    # 产出 evidence/compat-results.json：40 例语法冒烟 + 热态耗时
node wasmsec.mjs <wasm> # wasm 段落分解（解释 0.7.0 体积增长来自 code+data，不是调试段）
```

压缩口径：
- JS 入口：`gzip -9` 等价（`zlib.gzipSync(buf,{level:9})`）与 **brotli q11**（`BROTLI_PARAM_QUALITY=11`）。
- WASM：`gzip -9` 与 **brotli q9**。原因：q11 对 28 MB WASM 单文件耗时 >10 分钟，q9 在实测中 23 s 完成；**WASM 的 brotli 数字标注为 q9，不可与 JS 入口的 q11 直接横向比**。
- 所有 tarball sha256 见 `tmp/opt-research/evidence/tarball-sha256.txt`；registry `dist.integrity` 见各 `registry-*.json`。

GitHub REST API 失败记录（如实）：

```
GET https://api.github.com/repos/dbccccccc/Typlet   -> HTTP 403
{"message":"API rate limit exceeded for 13.230.95.89. ...","documentation_url":".../rate-limiting"}
GET https://api.github.com/repos/ronkok/Temml        -> HTTP 403
```

替代取证：`https://github.com/<owner>/<repo>/commits/main.atom`（HTTP 200），`raw.githubusercontent.com`（HTTP 200），仓库 HTML 页。

---

## 3. 逐候选证据

字段口径：`tarball` = npm 包字节；`unpacked` = 解包后总字节；`JS` = 全部 `.js/.mjs/.cjs`（不含 `.map`）之和；`fonts` = `.ttf/.otf/.woff/.woff2` 之和；`gzip/brotli` = 指定入口文件单文件压缩。

### 3.1 Typlet 0.2.0

| 项 | 值（实测） |
|---|---|
| 版本 / 发布 | `0.2.0`，`2026-10-21T16:45:43Z`（registry `time`），维护中：仓库 main 最后提交 `2026-12-01T15:21:36Z`（atom feed） |
| 许可 | registry `MIT`；**包内 `LICENSE` 原文**「MIT License / Copyright (c) 2026 dbcccc」（1,063 B，21 行）；另有 `LICENSES/Apache-2.0.txt`、`LICENSES/W3C-2023.txt`、`fonts/GUST-FONT-LICENSE.txt`、`THIRD_PARTY_NOTICES.md`（声明移植自 Typst 0.15.1 @ `9dfd3a0`、codex 0.3.0） |
| tarball / unpacked | 3,089,843 B / 9,458,954 B（248 files；其中 sourcemap 6,554,937 B，可丢弃） |
| JS | 1,855,557 B（15 个 `.js/.mjs/.cjs`，含 ESM 模块 + CJS + min 三份重复） |
| WASM | **0**（无 WASM，无 `WebAssembly.compile`） |
| 字体 | 545,348 B / 19 个 `.woff2`（Typlet NewCM Math 子集）+ `fonts/typlet.css` 13,959 B（gzip 4,565 / brotli 3,203），19 个 `@font-face`，`unicode-range` 分片，`url()` 全为同目录相对路径，CSS 内 **0 个外链** |
| 入口体积 | `dist/index.js` 446,841 B → gzip **153,208** / brotli **125,919**；`dist/mathml.js` 240,049 B → gzip **84,163** / brotli **70,427**；`dist/typlet.min.js` 447,329 B → gzip 153,463 / brotli 126,089 |
| 运行依赖 | `dependencies` / `peerDependencies` / `optionalDependencies` 全空（`{}`），零传递依赖 |
| 静态扫描（dist） | `eval(` = 0，`new Function` = 0，`blob:` = 0，`WebAssembly.compile` = 0，动态 `import(` = 0，外部 `http(s)://` = 0。DOM 接触面仅 `innerHTML`（6 处，渲染写入宿主元素） |
| 输出 | `htmlAndMathml`（默认）/ `html` / `mathml`；`typlet/mathml` 入口只出 MathML（体积约一半）。HTML 由 Typst 数学 layout 移植驱动，MathML 对齐 Typst 的 HTML 导出 |
| CSS / 字体策略 | **需要** `typlet.css`；字体随包本地提供，按 `unicode-range` 分片加载（作者称 73 式基准页实测加载 202–214 KB，**未实测**，链接：https://dbccccccc.github.io/Typlet/ ）。CJK：NewCM 无 CJK 字形，回退浏览器字体、**一字一 em 近似**并给 `approximation` 告警（实测 3 条告警） |
| 语法目标 | 包内 `dist/version.d.ts`：`typstVersion = "0.15.1"`；`docs/supported.md`（raw 已取，13,944 B）列出 `math` 模块全部 47 个函数、334 个 `sym` 符号 / 1206 变体、嵌入式代码（`#let`/函数/`if`/set rules/preamble）与明确的 **Not supported** 清单（loops、`context`/counter/文件访问、多数 show rules、类型构造器等） |
| CSP 风险 | 无 eval/new Function/blob/WASM → 不需要 `'unsafe-eval'`/`'wasm-unsafe-eval'`；但 HTML 输出**大量内联 `style` 属性**（`style="left:…;top:…"`，实测样本见 `evidence/output-samples.json`）→ 宿主若用严格 `style-src` 需 `'unsafe-inline'` 或哈希；`link()` 只在该 `trust` 选项放行时出链接 |
| worker | 不需要（同步 API，纯 JS） |
| 集成成本 | 中高：输出契约从 SVG 变为 HTML/MathML。仓库 146 个 `src/**/*.ts` 中 21 个文件、335 处引用 `svg`（`src/renderer/svg-*.ts`、`src/renderer/block-presentation.ts`、`src/features/formula-export/**` 等）；`src/features/typst-document`（PDF/PNG/文档 SVG）**必须保留真编译器**。可行形态是「数学快路径用 Typlet + 文档与回退用 typst.ts」双引擎，而不是替换 |
| 实测冒烟（Node 26，无 DOM） | 40 例 Typst 语法：**40/40 通过**；`drawnAs` = html 39 / mathml 1（emoji 回退）；热态 **2.102 ms/式**（full）/ **1.244 ms/式**（mathml 入口）；CJK 文本 3 例 `approximation` 告警、emoji 1 例 `fallback` 告警 |

作者自报性能：「once its code is warm, about as fast as KaTeX」——**未实测**（仅在 Node 无 DOM 环境测得上表毫秒数，浏览器排版成本未测），链接 https://dbccccccc.github.io/Typlet/ 。

### 3.2 mmtypst 0.3.1

| 项 | 值（实测） |
|---|---|
| 版本 / 发布 | `0.3.1`，`2026-10-27T04:20:11Z`；仓库 main 最后提交 `2026-11-25T12:03:41Z` |
| 许可 | registry `MIT`；**包内 `LICENSE` 原文**「MIT License / Copyright (c) 2026 shiguri」（1,064 B） |
| tarball / unpacked | 19,776 B / 73,186 B（5 files，无 sourcemap） |
| JS / WASM / 字体 | 59,392 B / 0 / 0 |
| 入口压缩 | `dist/index.mjs` 59,392 B → gzip **14,641** / brotli **12,472** |
| 运行依赖 | 全空 |
| 静态扫描 | eval/new Function/`WebAssembly.compile`/blob/动态 import 全 0；`http(s)://` 仅 1 处（README 里的 STIX 字体建议链接，非代码请求） |
| 输出 | MathML 字符串（`renderMathML` / `renderMathMLBody` / `extractTypstMath`；`throwOnError` 时抛错，否则 `<merror>`） |
| CSS / 字体 | 不需要；不打包字体，依赖浏览器 math font（作者建议自行 `@font-face` STIX Two Math） |
| 语法目标 | README「targets standalone math syntax from Typst 0.15.1」；**不支持**：任何 `#` 嵌入式代码、变量定义/imports/set/show、`mat(augment:)`（实测报 "Unsupported named argument for mat: augment"） |
| CSP 风险 | 无（纯字符串输出，无 DOM API、无 eval/WASM） |
| worker | 不需要 |
| 集成成本 | 低（依赖面），但能力缺口最大：无代码求值、无 CJK 特殊处理、MathML 由浏览器排版（视觉与 Typst 有差异） |
| 实测冒烟 | **35/40**；失败 5 例：`embed-h`、`embed-let`、`box`、`color`（均 "Embedded Typst code (#) is not supported"）与 `matrix-aug`；热态 **0.386 ms/式** |

### 3.3 Temml 0.14.0（排除）

| 项 | 值（实测） |
|---|---|
| 版本 / 发布 | `0.14.0`，`2026-10-08T01:52:04Z`；仓库 main 最后提交 `2026-12-04T22:27:09Z`（维护活跃） |
| 许可 | registry `MIT`；**包内 `LICENSE` 原文**「The MIT License (MIT) / Copyright (c) 2020 Ron Kok」（1,074 B） |
| tarball / unpacked | 532,769 B / 2,165,141 B（119 files） |
| JS / WASM / 字体 | 2,090,376 B（103 个文件，含 `src/` 与 dist 多份）/ 0 / 9,404 B（`dist/Temml.woff2`） |
| 入口压缩 | `dist/temml.mjs` 478,952 B → gzip **115,418** / brotli **93,250**；`dist/temml.min.js` 167,881 B → gzip 49,850 / brotli 41,416；`dist/Temml-Latin-Modern.css` 9,288 B |
| 运行依赖 | 全空 |
| 静态扫描 | eval/new Function/blob/WASM 全 0；`http(s)://` 110 处（多为文档/注释字符串，来源 `src/` 与注释），无运行时网络请求 |
| 输出 | **MathML only**（无 HTML 输出，`\html`/`\includegraphics` 一类 KaTeX HTML 扩展没有） |
| CSS / 字体 | 可选：`Temml-*.css` 6 套字体方案 + 9.4 KB 的 `Temml.woff2`，或使用系统字体（作者称最小安装 10 KB 字体；**未实测**） |
| 语法目标 | **LaTeX**。README：由 KaTeX fork 而来，「Deleting half the code, removing the HTML parts and keeping the parser, the macro expander, and the MathML parts」；相对 KaTeX 的差异（作者文档 https://temml.org/docs/en/comparison.html ）：Temml 支持 `\def` 宏、`\label`/`\ref`、`\tag`、`\cancel`、`\fbox` 等，KaTeX 0.16.27 在对比页标注为 Not supported；作者称覆盖度「与 MathJax 相当、略好于 KaTeX 0.16.0」（**自报，未实测**） |
| 排除理由 | 输入语法不匹配（TeX ≠ Typst）。若未来做 TeX 兼容入口，它是比 MathJax 更轻的选择，但与本任务（Typst 引擎）无关 |

### 3.4 @webc.site/math 0.1.41（排除）

| 项 | 值（实测） |
|---|---|
| 版本 / 发布 | `0.1.41`，`2026-09-16T03:20:23Z`；仓库 main 最后提交 `2026-09-30T10:32:01Z` |
| 许可 | registry 声明 `MulanPSL-2.0`；**tarball 内 8 个文件无任何 LICENSE**；仓库 `LICENSE`：`main` 404、`master` 404（实测，14 B 的 404 文本）。→ 许可不可核验（`licenseFile: null`，`licenseVerified: false`） |
| tarball / unpacked | 22,744 B / 64,902 B |
| JS / WASM / 字体 | 9,658 B（`mathml.js` 9,161 + `md.js` 497）/ 0 / 0 |
| 入口压缩 | `mathml.js` 9,161 B → gzip **4,727** / brotli **4,127**（作者自称 4.62 KB gzip，实测吻合） |
| 运行依赖 | 全空 |
| 静态扫描 | eval/new Function/blob/WASM/动态 import 全 0；1 处 `http(s)://` 为 README 链接 |
| 输出 | MathML（TeX 子集解析，`mathml(tex, display)`） |
| CSS / 字体 | 不需要；作者建议 CDN 引入 math 字体（文档建议，代码不请求） |
| 语法目标 | **LaTeX/TeX 子集**，非 Typst。README 自称「300,000 ops/s，3× KaTeX、40× MathJax」——**自报，未实测**，链接 https://github.com/webc-site/math |
| 排除理由 | ① 不接受 Typst 语法；② 许可不可核验（GPL-3.0-only 项目不可引入）；③ 单文件 9 KB 解析器必然只覆盖很小的 TeX 子集 |

### 3.5 MiTeX（npm 实名 `mitex-wasm` 0.2.5）（排除为引擎）

| 项 | 值（实测） |
|---|---|
| 版本 / 发布 | `0.2.5`（唯一版本），`2025-04-05T13:27:35Z`；仓库 `mitex-rs/mitex` main 最后提交 `2026-10-11T13:10:55Z` |
| 许可 | registry `Apache-2.0`；**tarball 内无 LICENSE 文件**（5 个文件）；仓库根 `LICENSE`（raw 已取，9,722 B）为 Apache License 2.0 全文 |
| tarball / unpacked | 90,067 B / 238,140 B |
| JS / WASM / 字体 | 6,082 B（`mitex_wasm.js` 157 B 入口 + `mitex_wasm_bg.js` 5,925 B）/ 230,735 B / 0 |
| 压缩 | WASM 230,735 B → gzip **88,107** / brotli q9 **79,745** |
| 运行依赖 | 全空（wasm-bindgen web target） |
| 输出 | **Typst 源码字符串**：`convert_math(input, spec: Uint8Array): string`、`convert_text(...)`（`mitex_wasm.d.ts` 原文）；`spec` 需 rkyv 命令规格二进制 |
| 排除理由 | 不是渲染引擎；方向是 TeX→Typst，对「Typst→图」主路由无收益；且仍需再接 21.7 MB 级 Typst 编译器。可作为未来「TeX 粘贴导入」的独立能力评估项 |

### 3.6 @myriaddreamin/typst.ts 0.7.0（编译器升级对照臂）

| 项 | 0.6.1-rc3（当前基线） | 0.7.0（候选） |
|---|---|---|
| 发布 | `2025-08-24T21:02:39Z` | `2026-06-01T19:17:52Z` |
| 许可 | Apache-2.0；`typst.ts` 包内 `LICENSE` 11,548 B 原文「Apache License / Version 2.0, January 2004」；**web-compiler / renderer 的 tarball 内无 LICENSE 文件**（项目同一 LICENSE） | 同左（`typst.ts` 包内 LICENSE 11,348 B；其余同样缺失） |
| 包内核心 Typst 版本 | **0.13.0**（`Cargo.toml` @ tag `v0.6.1-rc3`：`typst = "0.13.0"` … `typst-assets = "0.13.0"`） | **0.14.2**（`Cargo.toml` @ tag `v0.7.0`：`typst/typst-eval/…/typst-html = "0.14.2"`、`typst-assets = "0.14.2"`；release notes 原文「Bumped typst to v0.14.2 in #796, #811, and #814」） |
| typst.ts 包 tarball / unpacked / JS | 315,573 / 1,368,502 / 1,225,085 | 336,256 / 1,414,268 / 1,258,457 |
| web-compiler tarball / unpacked | 8,443,901 / 21,796,138 | **10,855,680 / 28,404,270** |
| 编译器 WASM | 21,732,903 B（gzip 8,438,607 / brotli q9 6,480,256） | **28,325,178 B**（gzip **10,839,742** / brotli q9 **8,145,949**，+30.3% / +28.7% / +25.7%） |
| JS glue | `typst_ts_web_compiler.mjs` 47,666 B（gzip 7,727 / brotli 6,771） | 59,874 B（gzip 8,890 / brotli 7,762） |
| renderer | wasm 981,128（gzip 352,867 / q9 300,563）+ glue 94,823 | wasm 972,425（gzip 356,810 / q9 304,176）+ glue 96,576 |
| 体积增长归因 | — | WASM 段落分解：code 段 14,712,523 → **19,098,528**、data 段 6,974,139 → **9,152,613**；custom 段仅 `producers` 72 B，**无 DWARF/调试段**，**未检出内嵌字体二进制**（`strings` 仅命中字体名字符串）。即真实代码+数据增长，不能靠剥离调试信息回收 |
| 运行依赖 | `dependencies: {idb: ^7.1.1}`；`peerDependencies`: `typst-ts-renderer`、`typst-ts-web-compiler` | 同（peer 为 `^0.7.0`） |
| 导出差异（静态比对 d.ts） | — | web-compiler：**+`TypstCompileWorld`、+`TypstFontResolver`、+`TypstFontResolverBuilder`**；renderer：导出名集合不变；`typst.ts` 主包：**+`LazyFont`、`SweetLazyFont`、`TypstFontBuilder`、`TypstFontBuilderDriver`、`TypstFontInfo`、`TypstFontResolver`、`TypstWorld`、`createTypstFontBuilder`、`loadFontSync`、`loadFonts`；−`createTypstSvgRenderer`**（release notes 亦有 "(Change) Removing createTypstSvgRenderer in #779"） |
| 本插件实际用到的符号 | `createTypstCompiler`、`withAccessModel`、`createTypstRenderer`、`compiler.compile`、`renderer.renderSvg`（`src/typst/worker-runtime.ts`） | 上述符号 0.7.0 **仍全部存在**（`createTypstSvgRenderer` 被删的是旧版 SVG 渲染器，本仓库未用）→ API 层近似 drop-in，风险在 glue/CSP 钉点与体积 |
| CSP 风险 | wasm-bindgen glue 内 `new Function` 2 处 | **3 处**（`__wbg_new_no_args` / `__wbg_new_with_args`），必须重做替换点；仓库 CSP 插件按**精确字符串 + 出现次数**校验并 fail build |
| blob / CDN | `URL.createObjectURL` 0.7.0 `typst.ts` dist 内 4 处（字体/资源加载路径）；jsdelivr 默认资源 `typst-assets@v0.13.1`、`typst-dev-assets@v0.13.1`（`typst.ts` 包版本升级后 URL 仍写 v0.13.1，属包内默认值）；`fonts.gstatic.com` Roboto；`packages.typst.org/preview/...`（包下载）。仓库已用本地字体 + `preloadFontAssets` 覆盖，但**默认回退会联网** |
| worker | 建议（仓库现有 Worker 架构；主线程加载 21–28 MB WASM 会阻塞） |
| 集成成本 | **高**：需重建 warning backport → 重新生成 `vendor/typst-compiler-*-warning` → 重钉 `patches/*wasm-bindgen.patch` 与 `scripts/typst-worker-csp-plugin.ts` 的 3 处字符串 → 更新 `scripts/assets-lock.json`（+6.6 MB）→ 复核 Typst 0.13.0→0.14.2 语法/诊断变化 → 全量回归（本任务不跑全量测试） |

---

## 4. 体积对照（同一口径，实测）

单位 B；`+fonts` 表示该方案实际必须分发的字体（含 CSS）。

| 方案 | 主 JS（brotli q11） | WASM（brotli q9） | 字体 | 合计（brotli 估算） | 相对基线 56.6 MB |
|---|---:|---:|---:|---:|---:|
| 基线 typst.ts 0.6.1-rc3（锁定） | glue ~10 KB | 22,659,606（→ 6,780,819 *） | 33,954,864（CJK 24,543,080） | ≈ 40.7 MB | 1.00× |
| typst.ts 0.7.0 | glue ~10 KB | 29,297,603（→ 8,450,125） | 33,954,864 | ≈ 42.4 MB | **+1.7 MB** |
| Typlet（HTML 全量） | 447,329（→ 126,089） | 0 | 545,348 + CSS 13,959（字体已压缩，gzip 后约同量级） | **≈ 0.71 MB** | **≈ 1/80** |
| Typlet（mathml 入口） | 240,049（→ 70,427） | 0 | 545,348（可只用 CSS，或省字体） | ≈ 0.62 MB | ≈ 1/90 |
| mmtypst | 59,392（→ 12,472） | 0 | 0 | **≈ 0.06 MB** | ≈ 1/900 |
| Temml（仅参考） | 478,952（→ 93,250） | 0 | 9,404 + CSS 9,288 | ≈ 0.12 MB | — |
| @webc.site/math（仅参考） | 9,161（→ 4,127） | 0 | 0 | ≈ 0.004 MB | — |
| MiTeX（仅参考，不含编译器） | 6,082 | 230,735（→ 79,745） | 0 | ≈ 0.09 MB | — |

> 注：Typlet 字体是 19 个按 `unicode-range` 分片的 woff2，浏览器只下载命中的子集（作者称 202–214 KB/页，**未实测**）；上表按整包计，是保守上界。
>
> \* 基线 WASM 的 brotli 数字由 **npm payload**（21,732,903 B）测得；仓库实际分发的是 warning backport 重建版（21,678,478 B，差 −54,425 B），未单独复测压缩后字节，故该行标注为估算起点。0.7.0 的 brotli q9 数字是实测。

---

## 5. 与现有集成面的冲突（决定 benchmark 设计）

1. **输出契约**：当前全链路以 SVG 为核心（`src/renderer/svg-sanitizer.ts`、`svg-layout.ts`、`svg-geometry.ts`、`svg-presentation.ts`、`block-presentation.ts`，以及 `src/features/formula-export/**`）。Typlet/mmtypst 输出 HTML/MathML，**不能直接喂进现有 SVG 净化与呈现管线**，需要新增一条输出分支与相应导出/打印处理。
2. **文档引擎能力**：`src/features/typst-document` 需要 PDF/PNG/文档 SVG（`compilePdf` / `compilePng` / `compileDocumentSvg`），Typlet/mmtypst 无此能力；`raw` Typst 内容（含注释、多行 markup）也不是 Typlet 的输入范围。**因此任何纯 JS 引擎都只能是「数学公式速路径 + 回退」，不能整体替换 typst.ts**，除非砍掉文档模式。
3. **CJK**：基线自带 24.54 MB `NotoSerifCJKsc-Regular.otf` 并通过 `#set text(font: (...))` 指定 CJK 字体，字形由编译器真实排版。Typlet 对 CJK 只能「一字一 em」近似 + `approximation` 告警；mmtypst 交给浏览器 math font 回退。这是**基线体积的最大单项换来的保真度**，benchmark 必须把 CJK 公式（`"酉空间与酉变换"`、`x_"阈值"`）作为硬性视觉对照项。
4. **CSP**：现有 Worker 构建强制「chunk 内不得存在动态 Function」（`scripts/typst-worker-csp-plugin.ts` 的 `hasDirectDynamicFunction` + `generateBundle` 断言）。Typlet **天然满足**该约束（0 处 new Function/eval），但引入内联 `style` 属性，需要宿主 CSP 允许 `style-src 'unsafe-inline'`（思源宿主现状需在 benchmark 中实测确认）。
5. **ABI/补丁钉点**：0.7.0 的 wasm-bindgen glue 文本与 0.6.1-rc3 不同（`new Function` 2→3 处），`patches/typst-ts-web-compiler-0.6.1-rc3-wasm-bindgen.patch` 必然失效。

---

## 6. 版本体系澄清（必须写进任何路由决策）

- **npm 包版本 ≠ Typst 核心版本**：`@myriaddreamin/typst.ts` 的 `0.7.0` 对应核心 **Typst 0.14.2**；当前 `0.6.1-rc3` 对应核心 **Typst 0.13.0**（依据各自 tag 的 `Cargo.toml`，见 `evidence/Cargo-v0.7.0.toml` / `Cargo-v0.6.1-rc3.toml`）。
- **Typlet / mmtypst 声明以 Typst 0.15.1 为语法目标**（Typlet：包内 `version.d.ts` 的 `typstVersion = "0.15.1"`；mmtypst：README 明示）。也就是说：**纯 JS 候选的语法目标比 typst.ts 0.7.0 的编译器还新**（0.15.1 > 0.14.2），但它们是**重实现**，不是编译器，行为一致性只能靠冒烟/回归验证，不能由版本号推断。
- **生产路由的语法必须以「实际启用编译器」为准**：如果生产仍走 typst.ts 0.6.1-rc3，则可用语法是 Typst **0.13.0**；切到 0.7.0 则是 **0.14.2**；Typlet 速路径则是它以 fixtures 对齐的 **0.15.1**。三条路由的语法集合**不一致**，文档与错误提示必须按路由分别声明，禁止用 Typlet 的 `supported.md` 去承诺 typst.ts 路由的行为。

---

## 7. 未知项 / 未取证（不得用推测填充）

1. 作者自报性能数字全部**未实测**：Typlet「as fast as KaTeX」（https://dbccccccc.github.io/Typlet/ ）、@webc.site/math「300k ops/s / 3× KaTeX / 40× MathJax」（https://github.com/webc-site/math ）、Temml「覆盖度略好于 KaTeX 0.16.0」（https://temml.org/docs/en/comparison.html ）。本文档中的毫秒数只是本机 Node 26 无 DOM 的字符串生成耗时，**不代表浏览器排版性能**。
2. Typlet 浏览器首屏字体加载量（作者称 202–214 KB/页）未实测；MathML 输出在多浏览器下的排版一致性未实测。
3. 0.7.0 与本仓库 warning backport 的可重建性未验证（本任务不构建、不安装）；`typst-shim` 依赖从 `0.13.24-rc1` 变为 tinymist git rev 也意味着 backport 基座需要重新评估。
4. `@webc.site/math` 的许可证只有 registry 字段，包内与仓库均无 LICENSE 文本 → 视为不可核验，未进一步推断。
5. `mitex-wasm` 的 `spec`（rkyv 命令规格）如何生成未验证；未评估其转换正确率。
6. GitHub stars / issue 活动量未取证（REST API 403）；仅用 `commits/*.atom` 的最后提交时间作为维护状态证据。

---

## 8. 建议的 benchmark 设计（下一步，不在本任务执行）

| 组 | 引擎 | 判定指标 |
|---|---|---|
| A（体积/语法） | Typlet `typlet`（full + `typlet/mathml` 两入口） | 首屏下载字节（含字体子集）、40+ 真实公式视觉 diff vs 基线 SVG、CJK 公式保真度、`unsupported`/`approximation` 告警率 |
| B（尺寸下界） | mmtypst | 同上；重点看「MathML 交给浏览器」在思源 WebView 内的排版差异与可接受的公式比例 |
| C（编译器对照） | typst.ts 0.7.0 | 重建 backport 后的 WASM 体积、Typst 0.13→0.14 的诊断/语法回归、CSP 钉点重做成本、冷启动时间 |
| D（排除项复核） | Temml / @webc.site/math / mitex-wasm | 仅在「是否新增 TeX 兼容入口」议题下复核，不占用 Typst 渲染 benchmark 资源 |

---

## 9. 证据索引

| 证据 | 路径 / URL |
|---|---|
| 各包字节测量（tarball/unpacked/js/wasm/fonts/入口压缩） | `tmp/opt-research/evidence/measure.json` |
| 压缩补充测量（Temml min、CSS、typlet CSS/mathml） | `tmp/opt-research/evidence/extra-sizes.json` |
| 40 例跨引擎冒烟结果与热态耗时 | `tmp/opt-research/evidence/compat-results.json` |
| 真实输出样本（含 CJK、内联 style） | `tmp/opt-research/evidence/output-samples.json` |
| wasm 段落分解（0.7.0 vs 0.6.1-rc3） | `tmp/opt-research/evidence/wasm-sections-0.7.0.json`、`…-0.6.1-rc3.json` |
| tarball sha256 | `tmp/opt-research/evidence/tarball-sha256.txt` |
| registry 元数据（版本/时间/依赖/integrity） | `tmp/opt-research/evidence/registry-*.json` |
| Typlet 支持表原文 | `tmp/opt-research/evidence/Typlet-supported.md`（https://raw.githubusercontent.com/dbccccccc/Typlet/main/docs/supported.md ，HTTP 200） |
| typst.ts 0.7.0 核心版本 | `tmp/opt-research/evidence/Cargo-v0.7.0.toml`（https://raw.githubusercontent.com/Myriad-Dreamin/typst.ts/v0.7.0/Cargo.toml ，HTTP 200） |
| typst.ts 0.7.0 release notes | `tmp/opt-research/evidence/typst-ts-release-0.7.0.html`（https://github.com/Myriad-Dreamin/typst.ts/releases/tag/v0.7.0 ，HTTP 200） |
| Temml vs KaTeX 覆盖对比 | `tmp/opt-research/evidence/temml-comparison.html`（https://temml.org/docs/en/comparison.html ，HTTP 200） |
| MiTeX 仓库 LICENSE | `tmp/opt-research/evidence/LICENSE-mitex.txt`（https://raw.githubusercontent.com/mitex-rs/mitex/main/LICENSE ，HTTP 200） |
| @webc.site/math LICENSE 缺失 | `tmp/opt-research/evidence/LICENSE-webc-main.txt`/`-master.txt`（均 HTTP 404） |
| 维护状态（最后提交） | `tmp/opt-research/evidence/atom-*.xml`（https://github.com/<owner>/<repo>/commits/main.atom ，均 HTTP 200） |
| GitHub API 403 | 本文 §2 命令输出（`api.github.com` 返回 rate limit JSON） |
| 基线锁定清单 | `scripts/assets-lock.json`（56,614,470 B）、`vendor/typst-compiler-rc3-warning/README.md`、`scripts/typst-worker-csp-plugin.ts`、`scripts/asset-sources.mjs` |
