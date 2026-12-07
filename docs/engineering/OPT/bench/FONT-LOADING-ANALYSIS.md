# 字体按需加载：收益与代价（OPT-FONT-01 / WP-02）

Status: **度量完成，结论已定；生产代码零改动。** 本文件是分析与实测报告，不是实施方案。

- 仓库：`/root/Projects/GitHub/siyuan-typst-plugin`
- 实测时 git HEAD：**`679660a`**（任务书写的是 `3acdf71`，**两者不一致**；本报告所有数字绑定 `679660a` 的工作树，
  `git status --porcelain` 在本任务写入 `docs/`、`tmp/`、`scripts/test/opt-font-*` 之前为空）。
  任务进行中 HEAD 被**并发工作流**推进到 `a8f133e`，且 `scripts/test/opt-font-measure.mjs` 被那次提交顺手带进去了
  （见 §5 限制 9）——本报告的数字不受影响（只读 `public/` 与本机工具链），但交付状态需要按实际 git 状态说明。
- Node：`v26.14.0`（任务书写 v26.13.1；`BENCH-BASELINE.md` 的 v26.13.1 是本机升级前的记录，见 §6 口径差异）
- 新增脚本：`scripts/test/opt-font-measure.mjs`、`scripts/test/opt-font-subsets.mjs`
- 机器可读产物：[`tmp/opt-bench/font-loading.json`](../../../../tmp/opt-bench/font-loading.json)、
  [`tmp/opt-bench/font-subsets.json`](../../../../tmp/opt-bench/font-subsets.json)

**一句话结论**：把 24.5 MB 的 Noto CJK 变成"中文首次出现时才加载"，首传 brotli 从 **30.57 MB 降到 12.25 MB**
（−59.9%），但**达不到 ≤10 MB**；只有同时把非 CJK 字体收窄到"数学最小集"才到 **9.08 MB（≤10 MB ✓）**；
**≤5 MB 在这个架构里不可能**——仅 web-compiler 一个 wasm 的 brotli 就是 **6.48 MB**。

---

## 0. 度量方法与可复现命令

| 步骤 | 命令 | 退出码 | 耗时 |
| --- | --- | --- | --- |
| 字节/压缩全量实测（25 项资产，逐文件 size+sha256 复核） | `node scripts/test/opt-font-measure.mjs --skip-subsets --out tmp/opt-bench/font-loading.json` | **0** | 4m30s（brotli q9 卡在 24.5 MB CJK + 21.7 MB wasm） |
| 真实子集实测（pyftsubset） | `node scripts/test/opt-font-subsets.mjs --cjk-timeout-ms 600000` | 见 §2.3 | 见 §2.3 |
| 一次失败的尝试（记录在案，不是"没试"） | `node scripts/test/opt-font-measure.mjs`（内置子集，`--layout-features=*` 打 CJK） | **1**（子集步骤 SIGTERM） | — |

失败原因已定位：对 `NotoSerifCJKsc-Regular.otf` 用 `--layout-features=*` 会让 pyftsubset 做全量 GSUB 闭包，
在本机 **>300 s 未完成被杀**。因此把子集阶段拆成独立脚本、每步单独超时、**逐步落盘**，
并去掉 CJK 的 `--layout-features=*`（数学字体仍然保留该参数，因为数学排版依赖 MATH/GPOS）。

压缩口径（脚本内写死，可复算）：

```text
gzip   = node:zlib gzipSync({ level: 9 })
brotli = node:zlib brotliCompressSync({
           params: { BROTLI_PARAM_QUALITY: 9, BROTLI_PARAM_MODE: BROTLI_MODE_GENERIC,
                     BROTLI_PARAM_SIZE_HINT: 1 << 24 } })
```

> ⚠️ 本报告比 `BENCH-BASELINE.md` 的 brotli 数略高：全量 **30,571,958** vs 基线 **30,533,009**（+0.13%）。
> 差异来自 `BROTLI_PARAM_SIZE_HINT`（基线脚本未设置）。两者都是本机实测，**不要混用**；
> 本文所有"降幅"都是同一次运行内同一口径的前后对比。

---

## 1. 现状画像：Worker 初始化到底拿了哪些字节

### 1.1 调用链（谁在请求字体）

| 环节 | 位置 | 行为 |
| --- | --- | --- |
| 资源清单来源 | [`src/typst/runtime-assets.ts`](../../../../src/typst/runtime-assets.ts) `runtimeAssets` | 直接 `import scripts/assets-lock.json`，**25 项**，不区分"必需/可选" |
| 主线程取字节 | [`src/typst/worker-client.ts:427`](../../../../src/typst/worker-client.ts#L427-L455) `initialize()` | 对 `this.assets` **顺序逐个 `fetch`**，校验 `size` + `sha256`，塞进 `byteCache` |
| 下发 | 同上 `:456` | 25 条 `ResourceManifestEntry` 全部内联进 `initialize.assets`，`postMessage` 给 Worker |
| Worker 校验 | [`src/typst/worker-runtime.ts:315`](../../../../src/typst/worker-runtime.ts#L315-L356) `verifyPinnedBootstrapAssets` | 要求**集合完全相等**：`assets.length !== expectedAssets.length` → `assets-mismatch`；每项 size+sha256 必须一致 |
| 注册进 Typst | [`src/typst/worker-runtime.ts:375`](../../../../src/typst/worker-runtime.ts#L375-L382) `createSdkEngine` | `beforeBuild: [preloadRemoteFonts([...request.fonts], { assets: false }), disableDefaultFontAssets(), ...]` |

关键事实：
1. **没有任何字体是"可选"的**。今天的 Worker 初始化 = 25 个文件全部到齐、全部校验通过，否则 `initialize` 直接失败。
2. 字体不是 URL，是**字节**（`preloadRemoteFonts` 收 `ArrayBuffer[]`）。所以"按需"只能在**取字节之前**决定，
   一旦进了 `initialize` 消息，24.5 MB 的 CJK 字节已经通过 `postMessage` 拷贝进 Worker 了。
3. `byteCache` 是**同一个页面实例内**的缓存，所以同一会话内重建 Worker 不会重复走网络，但**内存里常驻 34 MB 字体**。

### 1.2 逐文件实测（raw / gzip-9 / brotli-9，单位 B）

| # | 文件 | 用途类 | raw | gzip-9 | brotli-9 | 占首传 |
| --- | --- | --- | ---: | ---: | ---: | ---: |
| 1 | `NotoSerifCJKsc-Regular.otf` | **cjk** | 24,543,080 | 20,122,206 | **18,323,961** | **59.9%** |
| 2 | `NewCM10-Italic.otf` | math-variant | 607,160 | 318,318 | 316,728 | 1.04% |
| 3 | `NewCM10-Regular.otf` | math-variant | 586,328 | 304,443 | 303,163 | 0.99% |
| 4 | `NewCMMath-Regular.otf` | **math-essential** | 1,150,844 | 681,817 | 678,450 | 2.22% |
| 5 | `NewCMMath-Book.otf` | math-essential | 1,277,868 | 774,354 | 770,269 | 2.52% |
| 6 | `NewCMMath-Bold.otf` | **math-essential** | 1,073,052 | 584,582 | 586,150 | 1.92% |
| 7 | `NewCM10-Bold.otf` | math-variant | 517,332 | 270,549 | 269,786 | 0.88% |
| 8 | `NewCM10-BoldItalic.otf` | math-variant | 465,316 | 261,830 | 260,361 | 0.85% |
| 9 | `LibertinusSerif-SemiboldItalic.otf` | text-variant | 343,148 | 243,161 | 241,695 | 0.79% |
| 10 | `LibertinusSerif-Regular.otf` | **text-essential** | 337,132 | 236,879 | 235,658 | 0.77% |
| 11 | `LibertinusSerif-Italic.otf` | **text-essential** | 332,312 | 235,913 | 234,844 | 0.77% |
| 12 | `LibertinusSerif-Semibold.otf` | text-variant | 291,640 | 204,927 | 203,702 | 0.67% |
| 13 | `LibertinusSerif-Bold.otf` | **text-essential** | 293,908 | 202,413 | 201,285 | 0.66% |
| 14 | `DejaVuSansMono.ttf` | **raw-essential** | 340,712 | 203,112 | 184,950 | 0.61% |
| 15 | `DejaVuSansMono-Bold.ttf` | raw-essential | 331,992 | 201,891 | 183,196 | 0.60% |
| 16 | `LibertinusSerif-BoldItalic.otf` | **text-essential** | 259,176 | 184,206 | 179,140 | 0.59% |
| 17 | `Roboto-Regular.ttf` | unreferenced | 305,608 | 166,163 | 165,757 | 0.54% |
| 18 | `DejaVuSansMono-BoldOblique.ttf` | raw-essential | 253,580 | 153,436 | 139,446 | 0.46% |
| 19 | `DejaVuSansMono-Oblique.ttf` | raw-essential | 251,932 | 152,271 | 137,954 | 0.45% |
| 20 | `InriaSerif-Italic.ttf` | unreferenced | 100,352 | 46,905 | 45,264 | 0.15% |
| 21 | `InriaSerif-BoldItalic.ttf` | unreferenced | 98,104 | 45,595 | 43,560 | 0.14% |
| 22 | `InriaSerif-Regular.ttf` | unreferenced | 98,456 | 45,646 | 43,509 | 0.14% |
| 23 | `InriaSerif-Bold.ttf` | unreferenced | 95,832 | 44,671 | 40,486 | 0.13% |
| 24 | `typst_ts_web_compiler_bg.wasm` | wasm | 21,678,478 | 8,613,420 | **6,479,505** | 21.2% |
| 25 | `typst_ts_renderer_bg.wasm` | wasm | 981,128 | 168,876 | 303,139 | 0.99% |
| | **合计（现状首传）** | | **56,614,470** | **35,058,177** | **30,571,958** | 100% |

> 注：`typst_ts_renderer_bg.wasm` 的 brotli（303,139）**比 gzip（168,876）还大**——这个文件本身结构不利于
> brotli 的静态字典，属真实测量结果。按"选较小者"的工程常识，renderer 走 gzip 更省；本报告不替它选，
> 只在 §2/§4 给两种口径都省钱的部分。

### 1.3 按用途分类（这是本报告最关键的一张分类表）

| 类别 | 文件数 | raw | brotli-9 | 纯数学无中文的公式**是否需要** |
| --- | ---: | ---: | ---: | --- |
| `math-essential` — `NewCMMath-{Regular,Bold,Book}` | 3 | 3,501,764 | 2,034,869 | **需要**（Typst 默认 `math.font` = New Computer Modern Math；Book 只在 book weight 下用，可降级） |
| `text-essential` — `LibertinusSerif-{Regular,Italic,Bold,BoldItalic}` | 4 | 1,222,528 | 850,927 | **需要**（`defaultFontFamilies[0]`；数学里的 `math.text` 与 `\text{}` 走它） |
| `raw-essential` — `DejaVuSansMono*` | 4 | 1,178,216 | 645,546 | **需要**（raw/code 块默认等宽；公式里的 `\traw{}` 走它） |
| `math-variant` — `NewCM10-*` | 4 | 2,176,136 | 1,150,038 | **不需要**（只有用户把字体栈设成 `New Computer Modern` 才用） |
| `text-variant` — `LibertinusSerif-Semibold{,Italic}` | 2 | 634,788 | 445,397 | **不需要**（weight 600 才用；公式默认 weight 400/700） |
| `unreferenced` — `Inria Serif`×4、`Roboto` | 5 | 698,352 | 338,576 | **不需要**，且源码里**没有任何引用点**（仅存在于许可清单与"用户可导入/可设栈"路径） |
| `cjk` — `NotoSerifCJKsc-Regular` | 1 | 24,543,080 | **18,323,961** | **完全无用**（一条中文都没有时，18.3 MB 纯属陪跑） |

**"纯数学、无中文"的公式完全用不到的字节**（按 brotli-9）：

```text
Noto CJK           18,323,961
NewCM10 ×4          1,150,038
Libertinus Semi ×2    445,397
Inria ×4 + Roboto     338,576
                    ----------
合计               20,257,972 B  = 现状首传的 66.3%
```

保守口径（只砍"确定无用"的 CJK + 源码零引用的 Inria/Roboto）= **18,662,537 B / 61.1%**。
`NewCM10` 与 `Libertinus Semibold` 是否算"无用"取决于我们是否承诺"用户可把字体栈设成这些家族"——
这一点必须在实现前定死（见 §4 代价）。

### 1.4 `font-manifest.json` 与实际文件的对应关系

| 问题 | 实测答案 |
| --- | --- |
| manifest 与真实文件一致吗 | **一致**：`count=23`，`totalBytes=33,954,864`，逐条 `sizeBytes`/`sha256` 与
| | `scripts/assets-lock.json` 的 23 条字体项**完全相同**（脚本 `checks.manifestMatchesLock.match = true`） |
| manifest 覆盖 WASM 吗 | **不覆盖**。manifest 只有 fonts；WASM 的体积/摘要只在 `assets-lock.json` 里 |
| manifest 是"运行时"还是"展示用" | **展示用**。`src/index.ts:2426` 与 `:4432` 只取它渲染设置面板的"许可与资源预算"，
| | 真正的加载清单来自 `assets-lock.json`（`runtime-assets.ts`） |
| `font-coverage.json` 与 manifest 的差别 | coverage 是**家族级**（9 个家族），manifest 是**文件级**（23 个文件） |

**一个必须写下来的隐患**：`font-coverage.json` 每个家族只保留**排序后第一个文件**做代表，
而排序是文件名升序，于是：

```text
"Libertinus Serif"        → LibertinusSerif-Bold.otf   （不是 Regular！）
"NewComputerModernMath"   → NewCMMath-Bold.otf         （不是 Regular！）
"DejaVu Sans Mono"        → DejaVuSansMono-Bold.ttf    （不是 Regular！）
"NewComputerModern10"     → NewCM10-Bold.otf
"Inria Serif"             → InriaSerif-Bold.ttf
```

生成脚本 `scripts/build-font-coverage.mjs` 对此有注释"同名家族只保留首个并标注"，
但它**只打印 `NOTE`**、产物里没有任何 `note` 字段。于是运行时 `check_missing_glyphs` 的
"某家族是否覆盖某字"实际是**用粗体字面代答整族**——同族各字面的 cmap 通常一致，但这是近似而非保证。
若要做"缺字→按需加载"的决策，这个近似必须收紧（见 §3.2）。

---

## 2. 三种策略的首传字节（全部实测）

### 2.1 (a) 现状全量

| 分组 | 文件数 | raw | gzip-9 | brotli-9 |
| --- | ---: | ---: | ---: | ---: |
| 字体 | 23 | 33,954,864 | 26,275,881 | 23,789,314 |
| WASM | 2 | 22,659,606 | 8,782,296 | 6,782,644 |
| **合计（首传）** | **25** | **56,614,470** | **35,058,177** | **30,571,958** |

### 2.2 (b) 整字体按需：数学必需集常驻 + CJK 首次出现时再加载

两条线，不是一条：

| 行 | 文件数 | raw | brotli-9 | 相对现状 |
| --- | ---: | ---: | ---: | ---: |
| **b1 无 CJK 公式的首传**（22 字体 + 2 wasm） | 24 | 32,071,390 | **12,247,997** | −18,323,961（**−59.9%**） |
| **b2 首个中文公式到达后**（+ Noto CJK 一次追加） | 25 | 56,614,470 | **30,571,958** | 0（累计仍等于现状） |
| b1′ 在 b1 基础上再砍源码零引用字体（Inria 4 + Roboto） | 19 | 31,373,038 | **11,909,421** | −61.0% |
| **b1″ 数学最小集**（7 字体 + 2 wasm，无 NewCM10/Semibold/Inria/Roboto/CJK） | 9 | 26,446,742 | **9,083,121** | **−70.3%** |

拆开 b2 的追加量（这就是"代价"）：

```text
CJK 追加一次请求：raw 24,543,080 / gzip-9 20,122,206 / brotli-9 18,323,961
```

读法：
- 只做"整字体按需"（23 个字体原样留着）= **12.25 MB**，**仍然 >10 MB**。因为 wasm 6.78 MB + 非 CJK 字体 5.47 MB 已经 12.25 MB。
- 要进 ≤10 MB，必须同时做 **b1″**（把非 CJK 字体收窄到 7 个）：**9.08 MB**，达标但只余 0.9 MB 余量。
- b1″ 的 7 个字体选择依据：`src/renderer/math-source-template.ts` 的
  `defaultFontFamilies = ["Libertinus Serif", "Noto Serif CJK SC"]` + Typst 数学默认 `New Computer Modern Math` + raw 默认等宽。

### 2.3 (c) 子集化：真实 pyftsubset 实测

本机有 `fontTools 4.46.0` + `brotli 1.1.0`（`python3 -m fontTools.subset`），所以**不是 unexplored**，是真测。

**数学最小集这 7 个字体**，按"数学字符集"（ASCII + 拉丁 + 希腊 + 标点/箭头/运算符/数学字母数字，
共 26 个 Unicode 区间，参数见脚本 `MATH_UNICODE_RANGES`）做真实子集：

| 文件 | 全量 raw | 子集 raw | 比例 | 子集 gzip-9 | 子集 brotli-9 | 子集 woff2 | 子集耗时 |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `NewCMMath-Regular.otf` | 1,150,844 | 938,048 | **81.5%** | 641,070 | 560,725 | 509,544 | 3.48 s |
| `NewCMMath-Bold.otf` | 1,073,052 | 852,956 | **79.5%** | 547,169 | 468,516 | 421,460 | 1.98 s |
| `LibertinusSerif-Regular.otf` | 337,132 | 146,684 | 43.5% | 116,752 | 107,305 | 98,952 | 0.71 s |
| `LibertinusSerif-Italic.otf` | 332,312 | 162,712 | 49.0% | 129,360 | 118,086 | 109,044 | 1.09 s |
| `LibertinusSerif-Bold.otf` | 293,908 | 139,788 | 47.6% | 108,860 | 100,464 | 93,168 | 1.10 s |
| `LibertinusSerif-BoldItalic.otf` | 259,176 | 152,528 | 58.9% | 115,002 | 110,273 | 101,860 | 1.14 s |
| `DejaVuSansMono.ttf` | 340,712 | 160,188 | 47.0% | 115,702 | 94,372 | 75,148 | 0.42 s |
| **合计** | **3,787,136** | **2,552,904** | **67.4%** | **1,773,915** | **1,559,741** | **1,409,176** | 9.9 s |

**这张表最重要的读法（和直觉相反）**：

- **数学字体几乎切不动**：`NewCMMath-*` 只降到 81.5% / 79.5%。原因是 MATH 表的
  `MathVariants`/装配件与大号 delimiter 变体会把绝大部分字形拉进闭包，即使字符集窄了也必须保留。
  我用 `--passthrough-tables=MATH` 显式保住了 MATH 表（已验证子集字体仍有 `MATH` 表 + 3,517 个字形），
  所以这是"保正确性"后的真实体积，不是漏掉 MATH 的假瘦身。
- **能切的是文本/等宽字体**：Libertinus 43–59%、DejaVu 47%，因为它们没有 MATH 闭包。
- 子集后再压缩的边际收益变小（brotli 从 2,300,477 → 1,559,741，只省 **740,736 B / 32.2%**）。

**场景 c 的首传字节**：

| 行 | 组成 | raw | brotli-9 | 相对现状 |
| --- | --- | ---: | ---: | ---: |
| **c1 子集数学集 + 2 wasm**（无 CJK） | 7 子集字体 + wasm | 25,212,510 | **8,342,385** | **−72.7%** |
| c1-woff2（不可直接用，见下） | 7 个 .woff2 + wasm | — | 8,191,820 | −73.2% |
| **c2 + CJK** | c1 + CJK | — | 见 §2.3.1 | — |

**woff2 为什么"不能直接用"**：`preloadRemoteFonts` 收的是字体文件的**字节**，由 Typst（Rust）自己解析；
woff2 是独立容器格式，Typst 侧不认，必须在主线程先解压再送进去——
那等于给首传路径新增一个 woff2 解码器（或多一个 wasm），把省下的 150 KB 又还回去。
所以 c1-woff2 这一行只是"上界参考"，**不是可选方案**。

#### 2.3.1 CJK 子集：**测出来了，但收益远低于预期，且耗时 5 分钟**

先说代价：`pyftsubset` 对 6.5 万字形 CFF 字体做子集化，**单次 313 s（5m13s）**。
前两次尝试（带 `--layout-features=*` 的 >300 s、去掉后 `timeout 120` 被杀）都失败，
最终在 600 s 预算内跑完。子集范围 = `U+3000-303F` + `U+FF00-FFEF` + `U+4E00-9FFF`
（CJK 基本信息区全量 20,992 字 + 全角标点/半角形），即"覆盖全部常用简体汉字"的宽子集：

| 行 | raw | gzip-9 | brotli-9 | woff2 | 相对全量 |
| --- | ---: | ---: | ---: | ---: | ---: |
| 全量 `NotoSerifCJKsc-Regular.otf` | 24,543,080 | 20,122,206 | 18,323,961 | — | 100% |
| **CJK 子集（U+4E00-9FFF 全量 + 宽度区）** | **15,839,136** | 13,363,206 | **12,333,715** | 11,308,596 | **64.5% / brotli 67.3%** |

**读法**：把 CJK 字体切到"全部常用汉字"只省 **35.5%**（brotli 省 5.99 MB）。
想再往下切，必须按**真实使用频次**选字（例如只保留文本里出现的几百个字），
那就变成"每篇文档都要现切字体"——在本架构里不可能（字体必须在编译前就位，见 §3.1）。

**场景 c2（全子集 + CJK）的首传**：

```text
c1（7 个子集数学/文本字体 + 2 wasm）      8,342,385 B  brotli-9
+ CJK 子集（中文首次出现时追加）         12,333,715 B  brotli-9
                                          -----------
c2 累计                                  20,676,100 B  （63% of 现状 30,571,958）

对比 b2（整字体 + CJK，31.57 MB…）：整字体按需的累计值是 30,571,958
```

注意 c2 的两行要**分开看**：无中文的首传是 **8.34 MB**（比 b1″ 的 9.08 MB 少 0.74 MB），
而中文用户的总代价是 20.68 MB 而不是 30.57 MB——**这 9.9 MB 才是 CJK 子集的全部价值**，
换来的是"构建期 5 分钟/字体 + 每个字形必须金标验证 + 缺字范围从 44,777 码点缩到 21k"。

> 产物状态：`tmp/opt-bench/font-subsets.json` 里每一步都有 `status/ms`；
> 全部 8 步 `status="ok"`，脚本 exit 0。若某步不是 `"ok"`，本文就**不给**该步的数字。

---

## 3. 正确性风险

### 3.1 硬约束：Typst 的字体是"编译前就位"，晚到必须重编译

| 事实 | 证据 |
| --- | --- |
| 字体在 `compiler.init()` 时通过 `beforeBuild` 闭包注入 | [`worker-runtime.ts:378`](../../../../src/typst/worker-runtime.ts#L378-L381) `preloadRemoteFonts([...request.fonts], { assets: false })` |
| `initialize` **不可重入** | [`worker-runtime.ts:474`](../../../../src/typst/worker-runtime.ts#L474-L478)：`worker runtime cannot be re-initialized`（`runtimeState !== "new"` 即报错） |
| 协议 v1 只有 4 种主线程消息 | [`worker-protocol.ts:1174`](../../../../src/typst/worker-protocol.ts#L1174-L1188)：`initialize / compile / cancel / dispose`，其它一律 `protocol-mismatch` |
| 已有一个"额外字体"通道，但**只挂在 initialize 上** | [`worker-protocol.ts:58`](../../../../src/typst/worker-protocol.ts#L58) `extraFonts?`，且 `:819` 强制 `role === "font"` + 必须带 bytes |

**结论**：今天**没有任何"编译后追加字体"的路径**。要让 CJK 晚到，只有两条路：

1. **销毁并重建整个 Worker session**（新 `initialize` 带全量字体）→ 所有已渲染公式必须重编译；
2. **新增协议消息**（如 `addFonts`）→ 但 `beforeBuild` 的闭包在 `compiler.init()` 时就固定了，
   要么重建 compiler（等于方案 1），要么让 `request.fonts` 变成一个可变引用（在 SDK 层做，风险更高）。

### 3.2 `check_missing_glyphs` 现有能力与缺口

现能力（[`src/features/fonts/coverage-index.ts`](../../../../src/features/fonts/coverage-index.ts) +
[`src/index.ts:1358`](../../../../src/index.ts#L1358-L1369)）：

- 懒加载 `font-coverage.json`（实测 47,060 B，`cache:"force-cache"`），失败只 `console.warn`，**不阻断渲染**；
- `findMissingGlyphs` 按字符类别（latin/cjk/symbol/space）跳过空白，返回码点 + 行:码点列；
- 按**码点签名**去重，避免同一条公式弹多次；文案只列前 8 个；
- `missingGlyphsWithImported` 把**导入字体**的实际 cmap 也纳入判定（E3-05 修过的真机 bug）。

缺口（对"按需加载"是致命的）：

| # | 缺口 | 影响 |
| --- | --- | --- |
| 1 | 只用 9 个家族的**代表字面**（多为 Bold），不是实际加载的每个文件的 cmap | 决策可能误判（§1.4） |
| 2 | 只**弹提示**，没有任何回调/返回值可以触发"去加载那个字体" | 无法当触发器，必须新增链路 |
| 3 | 判定基准是**完整字体栈**（含未加载的 Noto），而不是"本次实际加载的字体" | 按需场景下会**漏报**：它认为"栈里有 Noto 就不缺"，而实际 Noto 没加载 → 静默豆腐块 |
| 4 | 只对 `typst_content` 调用（`index.ts:3582`、`:3784`），看不到包（`#import`）内部文本 | 包内中文不会被检测 |
| 5 | 不知道字重/字形变体差异（Bold 有而 Regular 无的码点） | 粗体公式可能缺字但无提示 |

**第 3 条是本次分析最重要的发现**：按需加载后，`check_missing_glyphs` 的语义必须从
"字体栈里的字体是否覆盖"改成"**本次实际装入 Worker 的字体是否覆盖**"。否则"缺字提示"会从
"少见的误报"退化成"系统性的漏报"。改动很小（把 `font_families` 换成 `loaded_families`），
但必须与按需加载**同批**上线。

### 3.3 CJK 字形与现有 SVG 轮廓的一致性如何验证

三个层次，从强到弱：

1. **字节锁定（最强，且已经实现）**：`assets-lock.json` 的 `sha256` 逐字节比对，
   Typst 的 `Font::new` 只按字节解析。**只要 Noto 的字节不变，字形轮廓必然逐字节相同**。
   所以"按需加载"（不改字体字节）**没有任何字形风险**——这是它比"子集化"优越的地方。
2. **渲染金标比对（针对子集化，必须做）**：同一段语料分别用全量字体与子集字体编译，
   比较输出 SVG 的字节/哈希。可复用 [`scripts/font-probe.mjs`](../../../../scripts/font-probe.mjs) 的
   `file://` fetch shim + `preloadFontAssets` 模式：

   ```bash
   # 语料必须覆盖：CJK（酉/阈/中文）、拉丁混排（A酉）、数学符号、raw 块
   node tmp/font-verify-svg.mjs --fonts public/fonts/*.otf --out /tmp/svg-full.json   # 全量
   node tmp/font-verify-svg.mjs --fonts /tmp/sub/*.otf  --out /tmp/svg-sub.json       # 子集
   # 判据：同一 source 的 svg 字节哈希逐个相等；不等则打印首个差异字符的 outline 摘要
   ```

   本任务**没有**执行这一步（时间/授权范围内只做度量），它是子集化路线的**上线前置门禁**，不是可选项。
3. **缺字测试（针对按需加载的时序）**：在"只有数学字体、没有 CJK"的 World 里编译含中文公式，
   应当拿到 Typst 的 `missing glyph` 警告 → 触发 CJK 加载 → 重编译 → 警告消失且 SVG 与"一开始就有 CJK"逐字节相同。
   这是 §3.1 方案 1 的验收用例。

### 3.4 缺字回退策略（建议，未实施）

| 情形 | 现状 | 按需加载后应该 |
| --- | --- | --- |
| 纯数学公式 | 正常 | 正常（数学字体已就位） |
| 首个中文公式 | 正常（CJK 已在内存） | 编译得 missing-glyph 诊断 → 加载 CJK → **重编译一次**；用户看到的是"稍慢"，不是豆腐块 |
| CJK 加载失败（网络/校验失败） | — | 保留当前 KaTeX 回退路径，**不静默降级**成豆腐块 |
| 字体确实缺字 | 弹 snackbar 提示 | 同左（语义改为"已加载字体缺字"） |
| 重编译次数 | — | **必须有上界**（建议 ≤2 轮），否则"每次发现新字就重编译"会变成抖动源 |

---

## 4. 结论

### 4.1 能不能降到 ≤10 MB / ≤5 MB

先把所有策略放进一张表（同一口径，全部 brotli-9 实测，源：`tmp/opt-bench/font-loading.json`.scenarios）：

| 策略 | 文件数 | raw | **brotli-9** | 相对现状 |
| --- | ---: | ---: | ---: | ---: |
| a 现状全量 | 25 | 56,614,470 | **30,571,958** | — |
| b1 整字体按需（无 CJK） | 24 | 32,071,390 | **12,247,997** | −59.9% |
| b1′ b1 再砍源码零引用字体 | 19 | 31,373,038 | **11,909,421** | −61.0% |
| b1″ 数学最小集（7 字体 + wasm） | 9 | 26,446,742 | **9,083,121** | −70.3% |
| b2 = b1 + CJK 晚到（累计） | 25 | 56,614,470 | 30,571,958 | 0 |
| c1 子集数学集 + wasm | 9 | 25,212,510 | **8,342,385** | −72.7% |
| c2 = c1 + CJK 子集（累计） | — | — | 20,676,100 | −32.4% |
| 理论地板（字体全部不传，只留 wasm） | 2 | 22,659,606 | **6,782,644** | −77.8% |

| 目标 | 结论 | 实测依据 |
| --- | --- | --- |
| **≤10 MB** | **能，三条路都行，但代价不同** | b1 整字体按需 = **12,247,997 B（12.25 MB）✗ 不达标**；b1″ 数学最小集 = **9,083,121 B ✓**；c1 子集数学集 = **8,342,385 B ✓** |
| **≤5 MB** | **不能（本架构内）** | 仅 2 个 WASM 的 brotli 就是 **6,782,644 B（6.78 MB）**，已经单独超过 5 MB；字体怎么按需/子集都无解 |

≤5 MB 只有一条出路：**不加载 wasm 的轻量渲染路径**（另一工作流 OPT-LIGHT/`WP-01`，
报告里的 Typlet/MathML 通道约 70 KB）。所以本项与轻量路径是**互补而非替代**。

### 4.2 实施代价（按"要不要动锁/协议"分档）

#### 档 1：只做"整字体按需"（CJK 懒加载），**不改字体字节**

| 要改的地方 | 说明 |
| --- | --- |
| `src/typst/worker-runtime.ts` | `verifyPinnedBootstrapAssets` 的"集合必须相等"改成"已声明子集 + 每项仍校验 sha256"；`expectedAssets` 变成必需集/可选集两段 |
| `src/typst/worker-client.ts` | `initialize()` 的 fetch 循环按需取；`byteCache` 已能复用，追加字体时不必重下 |
| `src/typst/worker-protocol.ts` | **需要新协议字段或新消息**：可选集不在 `initialize.assets` 里，必须新增 `addFonts`（或允许第二次 `initialize` 换 session）；`extraFonts` 语义可复用但要解绑"仅 initialize" |
| `src/typst/runtime-assets.ts` | `fontDigest = sha256(JSON.stringify(全部 23 项字体))` → **必须改成按"本次实际装入集合"取摘要**，否则不同字体集合算出同一个 `fontDigest` → 编译缓存键相同 → **可能返回用错字体渲染的旧 SVG**（这是我在代码里找到的、最容易踩的坑） |
| `src/typst/worker-service.ts` / `src/index.ts` | 编译缓存键含 `fontDigest`（`worker-protocol.ts:40`）→ 摘要语义一变，缓存键就变，需评估旧缓存失效 |
| `src/index.ts` `check_missing_glyphs` | 判定基准从"字体栈"改成"已加载字体"（§3.2 缺口 3），并把它变成**触发器** |
| `scripts/assets-lock.json` | **不需要改**（字节不变、仍是 25 项） |
| `public/font-manifest.json` / `font-coverage.json` | **不需要改**（`--check` 仍通过） |
| `scripts/check-release.mjs` / `verify-assets.mjs` | 不需要改（锁定集合没变） |
| 测试 | 需要新增：时序用例（无 CJK → 有 CJK 两次编译）、缓存键用例、失败回退用例 |

#### 档 2：再做"字体最小集"（砍掉 NewCM10 / Inria / Roboto / Semibold）

| 要改的地方 | 说明 |
| --- | --- |
| `scripts/assets-lock.json` | 23 → 15 或更少；`totalBytes` 变 |
| `public/font-manifest.json`、`font-coverage.json` | 两个 `--check` 会失败，必须重新生成 |
| `scripts/verify-assets.mjs`、`scripts/check-release.mjs` | 按锁校验，自动跟随；但 `release` 归档哈希会变 |
| `tests/publication/shipped-count-claims.test.mjs` | **会红**：它把 `RELEASE_NOTES.md` 的 "23 fonts" 与 `MARKETPLACE.md` 的 "25 个"硬编码断言绑到锁上 → 必须同步改文档数字 |
| `CREDITS.md` / `public/licenses/SOURCES.json` / `docs/security/threat-model.md` | 都写着"23 个字体"，属发行声明，必须同步 |
| `public/fonts/` 文件本身 | 删除文件 = **改变了随包许可范围**，需要许可复核（OFL/GUST 的分发声明） |
| 用户可见行为 | 字体栈里若设了 `New Computer Modern` / `Inria Serif` / `Roboto`，会从"能渲染"变成"回退到 Libertinus"→ **行为回归**，需要显式决策 |

#### 档 3：子集化字体

额外代价：**必须**跑 §3.3 的金标比对；`fontDigest` 全变（缓存全失效）；子集后的字体缺字范围变窄，
`font-coverage.json` 必须由**子集文件**重新生成（现在的脚本按 `public/fonts` 全量扫，逻辑可复用）；
`maxResourceBytes`/体积预算不变但 `describeFontBudget` 的展示数字全变。**收益见 §2.3 实测——低于预期。**

### 4.3 我的建议（按性价比排序）

1. **先做档 1 的"删 CJK 常驻"**：零字体字节风险（§3.3 第 1 条）、首传 −59.9%、唯一硬门槛是协议与
   `fontDigest` 语义。若同时接受"只保留数学最小集"，首传落到 **9.08 MB**。
2. **不要为了 10 MB 去做子集化**：`NewCMMath-*` 只切到 81.5%/79.5%（MATH 表闭包），
   全部 7 个字体加起来只再省 **740,736 B**（9.08 MB → 8.34 MB），而代价是"每个字形轮廓都要金标验证"（§3.3）。
   省下的 0.74 MB 换不来这条风险。**子集化的性价比在本项里是负的。**
3. **`check_missing_glyphs` 的语义修正是档 1 的**前置**，不是后续优化**——不修就是系统性漏报。
4. **≤5 MB 不要在本项里承诺**，它属于轻量路径的 KPI。

---

## 5. 已知限制（这些数字不能拿去对外宣传）

1. **本机 zlib ≠ HTTP 传输**。实测的是本地压缩字节：不含响应头、TLS、HTTP/2 帧开销，也不保证
   服务端/反向代理真的按 `Accept-Encoding: br` 回 brotli。真实首传只会**更大**，不会更小。
2. **25 次顺序请求的固定开销没算**。`worker-client.ts` 是 `for (const asset of this.assets)` **串行** fetch，
   每次一个 RTT。按需加载会**增加**一次请求（CJK 追加），但省掉的是 18.3 MB 本体。
3. **`postMessage` 拷贝成本没算**。25 项资产按字节内联进 `initialize`，Worker 侧还要逐项 `sha256`（基线实测 42.9 ms）。
4. **缓存口径不同**：Worker 兜底路径 `cache:"no-store"`，主线程 fetch 未设 cache；`byteCache` 只在同一页面实例内有效。
   换个页面实例就重下。
5. **没有浏览器实测**。`BENCH-BASELINE.md` §11 的 headless Chrome 只是布局代理，本报告的字节数完全不涉及 DOM/渲染。
6. **子集只量体积，没验轮廓**（§3.3 第 2 条）。**在跑完金标比对之前，任何子集数字都只是"体积上界"，不能当"可用方案"。**
7. **HEAD 不一致**：任务书 `3acdf71` vs 实测 `679660a`；`BENCH-BASELINE.md` 的 Node v26.13.1 vs 本次 v26.14.0。
   数字都绑定到本文件开头写的那套环境。
8. 本报告**没有**改 `src/**`、`public/**`、`scripts/assets-lock.json`、`package.json`、`bun.lock`、既有测试，
   也没有跑 `bun run build` 或联网下载字体（`git diff --stat -- src public scripts/assets-lock.json package.json bun.lock` 为空）。
9. **并发写入导致的交付状态异常**：`scripts/test/opt-font-measure.mjs`（本任务新建）在任务进行中被**另一个工作流**的
   提交 `a8f133e`（"ci: 发布校验作业也先取锁定资产"）一起提交了；`scripts/test/opt-font-subsets.mjs` 仍是未跟踪文件。
   `docs/engineering/OPT/DECISION-20261207-ENGINE-ROADMAP.md`、`scripts/test/opt-bench-fidelity-inline.mjs`、
   `scripts/test/opt-symbol-skew.mjs` 的改动**不是本任务的**，我没有碰。提交时请把这几个文件与我的产物分开处理。
10. 度量脚本本身没有单测（只做过真实运行 + 25/25 完整性复核）；`--skip-subsets` 分支外的子集代码路径
    由第二次运行覆盖。`merge-font-scenarios.mjs` 放在 `tmp/`（不进版本库）。

---

## 6. 复现（含退出码）

```bash
# 1) 字节 + 压缩全量实测（exit 0，4m30s；输出 25 项逐文件 raw/gzip9/brotli9）
node scripts/test/opt-font-measure.mjs --skip-subsets --out tmp/opt-bench/font-loading.json
# exit 0  → "assets: 25 files, 56,614,470 B raw / 35,058,177 gzip9 / 30,571,958 brotli9"

# 2) 真实子集实测（exit 0，8 步全 ok；CJK 单步 313 s）
node scripts/test/opt-font-subsets.mjs --cjk-timeout-ms 600000
# exit 0  → "steps ok 8/8 → tmp/opt-bench/font-subsets.json"

# 3) 合并成交付用的机器可读总产物（exit 0）
node tmp/opt-bench/merge-font-scenarios.mjs
# exit 0  → tmp/opt-bench/font-loading.json 里出现 subsets.measured 与 scenarios.*

# 4) 交叉核对：清单与真实文件是否仍然一致（只读，exit 0）
node scripts/build-font-manifest.mjs --check
node scripts/build-font-coverage.mjs --check
```

`font-loading.json` 的结构（关键字段）：

```text
files[]           逐文件 {path, kind, family, familyClass, size, gzip9, brotli9}
groups.full       25 项全量        groups.noCjk    去掉 CJK
groups.mathCore   数学最小集 7 字体 groups.wasmOnly  2 个 wasm
groups.cjkOnly    仅 CJK           groups.unreferenced Inria+Roboto
groups.cjkFirstTransfer.{withoutCjk,withCjk,lateCjkDelta}  ← §2.2 的两行
checks.integrity  25 项 size/sha256 复核
method            压缩参数原文（防止以后换口径时误比）
```
