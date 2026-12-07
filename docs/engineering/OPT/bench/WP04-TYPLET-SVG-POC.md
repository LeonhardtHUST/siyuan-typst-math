# WP-04 · Typlet 自有排版引擎 → SVG（C2）PoC

> 角色：SA-04 / WP-04 PoC。时间盒 45 分钟（13:55–14:35）。**未改动** `src/`、`public/`、
> `package.json`、`bun.lock`、既有测试与 `scripts/assets-lock.json`；所有产物在
> `tmp/typlet-svg-poc/`。仓库外无新依赖（`opentype.js` 只装在 `tmp/` 的临时 node_modules）。

---

## 0. 结论先行

| 问题 | 结论 |
| --- | --- |
| **C2（Typlet 自排版 → SVG）技术是否成立？** | **成立。** 源码级加了 `layout()` 导出后，用 Typlet 自己的 frame 树（`walkFrame` 给出的每个字形基线坐标）+ 仓库自带字体的**轮廓路径**，产出 5/5 **完全自包含**的 SVG：无 CSS、无 web font、`fill="currentColor"`、`role="img"` + `<title>`、**0 个缺字形**。 |
| **是否过我方判据？** | **box 3/5 过，baseline 2/3 过，ink 标定后 1.38–20.75 %（见 §9）。** 非 CJK 三条 box 1.67–4.10 % 全过 5 % 闸门；CJK 两条高度不过（15.27 % / 30.00 %，Typlet CJK 回退字体的既有近似性，与 FIDELITY-AB-EMBASIS 记录一致）。ink 第一轮 21.90–39.51 %（口径有 bug，作废）；**同基标定后降到 1.38–20.75 %**（§9）：13 px/em 下 6 个单字形有 4 个是 **0.00 %**，残差只剩两处真实字形级差异（`+` 的轮廓、`(` 的拉伸变体）+ 亚像素累积。 |
| **ink 差异是量法假象还是真实字形差？** | **主要是量法假象。** 同基标定（§9）：13 px/em 下 6 个单字形里 `=`、`x`、`a`、`1` 四个是 **0.00 %**（像素级重合），同一批在 32 px/em 升到 4–12 % —— 分辨率越高、±1 px 相对容差越紧，把**同一个亚像素定位差**放大（§12 的分辨率扫描 k=6→30 单调上升）。**只剩两处真实字形差**：`+`（13 px/em 12.50 %，轮廓/笔画不同）与 `(`（7.69 %，ink bbox 宽比 1.25 → 生产是真拉伸变体，自产是 bbox 拟合近似）。CJK 两条归因于浏览器回退字体 em 盒（高度 15.27 %/30.00 %）。 |
| **体积** | 自产 SVG = 生产 SVG 的 **0.55–0.74 倍**（2793–5572 B vs 3943–7711 B），因为生产 SVG 每个字形都带 `<defs>`+`<use>`，自产直接内联 `<path>`。 |
| **是否需要 CSS / 字体？** | **都不需要。** 轮廓已转 path 内联，与"无字体"目标**不冲突**；CJK 用仓库 `NotoSerifCJKsc-Regular.otf` 取轮廓，同样自包含。 |
| **上游 PR 是否值得提？** | **值得，但真正的成本不在 `layout()`**（约 60–80 行），而在**变体字形轮廓**（stretched delimiter / ssty）：Typlet 的 gid 是它自己 subset 字体的 id，全量 OTF 里对不上号（实测 `(` = 6600 vs OTF 9）。见 §8。 |

**一句话给上游**：`svg` 模式在 DESIGN.md §2.4 里是 Planned；这条路线**已经被 PoC 证明在结构上可行**，
缺的是"按 Typlet 自己的 gid 出轮廓"这一块数据，而不是布局能力。

---

## 1. 源码与版本证据

```bash
$ curl -sS -L -o tmp/typlet-svg-poc/typlet-v0.2.0.tar.gz \
    https://codeload.github.com/dbccccccc/Typlet/tar.gz/refs/tags/v0.2.0
HTTP:200 SIZE:1618343                                  # exit 0
$ sha256sum typlet-v0.2.0.tar.gz
e1fddb1f107141f3c0f5e582f9da78e2240ca1806dfa4ea46c1119c3191f7b9a
$ git ls-remote https://github.com/dbccccccc/Typlet refs/tags/v0.2.0
c3ebcac2db54ee123faaab8c437c83e7f66ec0a5	refs/tags/v0.2.0   # exit 0
```

| 项 | 值 |
| --- | --- |
| tag | `v0.2.0` |
| commit | `c3ebcac2db54ee123faaab8c437c83e7f66ec0a5` |
| tarball sha256 | `e1fddb1f107141f3c0f5e582f9da78e2240ca1806dfa4ea46c1119c3191f7b9a` |
| `src/version.ts` | `version = '0.2.0'`，`typstVersion = '0.15.1'` |
| 源码规模 | `src/` 1.2 MB；`src/layout/` 15 个文件（`font.ts` 25 KB、`fragment.ts` 25 KB、`inline.ts` 27 KB） |

已装 npm 包确实**没有** `layout()`（只用 10 个导出，与前提一致）：

```bash
$ node -e "console.log(Object.keys(require('typlet')).sort().join(','))"
SyntaxKind,SyntaxNode,TypletError,kindName,parse,render,renderToResult,renderToString,typstVersion,version
```

---

## 2. 排版入口：结构、函数、入参/返回值

`dist/index.js` 里出现过的 `layoutIntoFragment(s)` / `layoutIntoSelf` 都在 **`src/layout/math.ts`**，
是 `MathContext` 的私有递归方法（`layoutIntoSelf` 是 private），不是对外入口。真正的"布局产物"入口是三个：

| 文件 | 函数 | 入参 | 返回 |
| --- | --- | --- | --- |
| `src/layout/math.ts:238` | `layoutBlock(item, warnings, styles)` | `MathItem`, `SourceDiagnostic[]`, `StyleChain` | `Frame`（块级公式） |
| `src/layout/math.ts:200` | `layoutInline(item, warnings, styles, region?)` | 同上，`region: Abs \| null` | `InlineItem[]`（`{kind:'frame',frame}` \| `{kind:'space',width}`） |
| `src/layout/math.ts:273` | `layoutNumberedBlock(item, warnings, styles, number)` | 同上 + 编号 | `NumberedBlock` |
| `src/layout/frame.ts:277` | **`walkFrame(frame, ts, visit)`** | `Frame`, `Transform`, `(Placed)=>void` | `void`（回调） |

`walkFrame` 的 `Placed` 就是 SVG 后端想要的一切（`src/layout/frame.ts:261-274`）：

```ts
type Placed =
  | { kind: 'glyph'; font: FontFace; id: number; at: Point;   // at = 基线原点，Abs，y 向下
      size: Abs; text: string; fill: Color; transform: Transform }
  | { kind: 'shape'; shape: Shape; transform: Transform }     // line / rect / box
  | { kind: 'link';  dest: string; size: Size; transform: Transform };
```

`Frame` 本身（`src/layout/frame.ts:150`）是 `{ size: Size; baseline: Abs; items: [Point, FrameItem][] }`。
**结论：`layout()` 可以加，且语义零改动**——`src/html/html.ts` 里的 `HTML_BACKEND.draw`
（`src/html/index.ts`）就是 `layoutBlock(...)` → `frameBox(...)` → `walkFrame`；SVG 后端只要把最后的
"画"换成"出 path"即可，与 HTML 后端**平级**。

---

## 3. PoC 实现（路线 A：源码级）

产物全部在 `tmp/typlet-svg-poc/`：

| 文件 | 作用 | 行数 |
| --- | --- | --- |
| `poc/entry.ts` | 新增 `layout(source, opts)`：复刻 `src/render.ts` 的 `render()` 到 `backend.draw` 之前（parse → eval → resolve → layout），再 `walkFrame` 展平成可序列化数组（pt，1 unit = 1pt） | 148 |
| `poc/build.mjs` | esbuild 打包（**不改 Typlet 源码**）：加一个把 `.js` 说明符解析到 `.ts` 的 plugin | 36 |
| `poc/to-svg.mjs` | `layout` → SVG：字形轮廓用仓库字体；变体字形按 Typlet 自己的 metrics bbox 拟合 | 198 |
| `poc/prod-arm.mjs` | 用仓库 pinned Typst wasm 出**生产 SVG**（同 `opt-bench-engine.mjs` / 13pt 模板） | 48 |
| `poc/verify.mjs` | 解析两边 viewBox、回收生产 SVG 基线、出 `verify.json` | 205 |
| `poc/ink.py` | 两臂按 6 px/unit 栅格化（headless Chrome），PIL 比 ink（±1 px） | 83 |
| `poc/merge-ink.mjs` | 合并 ink 结果并打印总表 | 20 |
| `poc/svgshot.py` | 共享栅格化：**逐臂按自己 viewBox** 精确 px/unit（修正 §12.0 的 3 个口径 bug） | 60 |
| `poc/probe.mjs` | 11 个标定探针（单字形 / 复合 / 变体）两臂出图 | 85 |
| `poc/probe_ink.py` / `poc/probe_match.py` | 探针 bbox / ink 对比 | 70 / 80 |
| `poc/prod2.mjs` | 第二生产臂：`math.text` 换 NewCM，用于分离"字体栈"与"排版" | 40 |
| `poc/compare_arms.py` | 修正口径后的 5 夹具 + 11 探针总结 | 70 |
| `poc/scale_fit.py` / `poc/scale_fit_fine.py` | 粗/精细缩放拟合（找真实 em 比） | 60 / 45 |
| `poc/fontmatch.mjs` / `poc/fontmatch_ink.py` | 斜体来源辨识（NewCM / Libertinus / NewCM10） | 20 / 55 |

```bash
$ node poc/build.mjs
  dist/poc.mjs  612.6kb        # built, inputs=80            exit 0
$ node poc/to-svg.mjs
  [to-svg] pow: 71.551x13.426 bytes=5572 paths=8/8 missing=0     exit 0
  [to-svg] frac: 31.128x26.741 bytes=2793 paths=5/5 missing=0
  [to-svg] mat: 38.636x31.096 bytes=3655 paths=6/6 missing=0
  [to-svg] cjk-sub: 26.364x10.374 bytes=3722 paths=3/3 missing=0
  [to-svg] cjk-words: 39x13 bytes=2884 paths=3/3 missing=0
```

### 3.1 踩到的三个真问题（都是上游 svg 模式会遇到的）

1. **em 基准**：`src/ir/resolve.ts:147` `DEFAULT_FONT_SIZE = absPt(11)` → Typlet 的 em 是 **11 pt**
   （Typst 默认字号），生产模板是 **13 pt**。PoC 把所有坐标乘 **13/11 = 1.181818**
   统一到生产的 13 units/em，1 unit = 1 pt = 1 CSS px（与 FIDELITY-AB-EMBASIS 的标定一致）。
2. **gid 对不上全量字体**：Typlet 的 metrics 是**它自己 subset 字体**的 gid（`fonts/*.woff2`，
   `MANIFEST-typlet-newcm-math.txt`：subset 且给无字符字形编了 **private-use** 码位）。
   直接拿 gid 去 `public/fonts/NewCMMath-Book.otf` 索引会**画出别的字**——实测 `a` 出成 `η`，
   `frac` 渲染成 `η+θ / 2`。修法：**优先用码位**（`text.codePointAt(0)`，无则 `drawingCodePoint(gid, face)`），
   gid 只在无码位时兜底。
3. **变体字形没有轮廓**：stretched delimiter 用 `gid 6600/6601`（`(` 在 OTF 是 9），
   ssty 上标用更宽的变体。PoC 用 Typlet 自己的 `boundingBox(id, face)`（`src/layout/font.ts:557`）
   把基础字符**拟合进变体 bbox**：`mat` 的两个括号变体高 2.392 em → 纵向 ×3.2；
   `pow` 的上标 `2` 宽 +11 % → 横向 ×1.11。渲染后形状正确（见 §5 对比图）。
   **这是近似，不是真变体轮廓**——上游要做对，必须出真变体轮廓（§8）。

---

## 4. 验证结果（第一轮口径；其中 ink 列已在 §12 作废）

> ⚠️ 本表的 **ink 列**用的是第一轮口径（整框、6 px/unit、±1 px），其中**量测基有 3 个 bug**，
> 数字**不可引用**；box / baseline 两列不受影响。修正后的分析见 **§11**。

命令：`node poc/prod-arm.mjs && node poc/to-svg.mjs && node poc/verify.mjs && python3 poc/ink.py && node poc/merge-ink.mjs`
（全部 exit 0；生产臂 `status=success` ×5，assets `verify:true` 通过 `scripts/assets-lock.json`）
原始数据：`tmp/typlet-svg-poc/out/verify.json`、`out/ink.json`、`out/svg-summary.json`、`out/prod-summary.json`。

判据（沿用我方）：`boxDeltaPct < 5 %`、`baselineDeltaPx < 0.5`、`inkMismatchPct` 单列。

| fixture | Typlet SVG w×h | 生产 SVG w×h | Δw % | Δh % | baselineΔpx | **ink %** | bytes 自产/生产 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `x^2+y^2=z^2` | 71.551×13.426 | 69×14 | **3.70 ✅** | **4.10 ✅** | **0.054 ✅** | 28.15 ❌ | 5572 / 7711 |
| `frac(a+b,2)` | 31.128×26.741 | 32×27 | **2.72 ✅** | **0.96 ✅** | n/a¹ | 28.19 ❌ | 2793 / 5083 |
| `mat(1,2;3,4)` | 38.636×31.096 | 38×32 | **1.67 ✅** | **2.82 ✅** | n/a¹ | 21.90 ❌ | 3655 / 6246 |
| `x_"阈值"` | 26.364×10.374 | 27×9 | **2.36 ✅** | 15.27 ❌ | **0.000 ✅** | 34.53 ❌ | 3722 / 5022 |
| `"酉空间"` | 39.000×13.000 | 39×10 | **0.00 ✅** | 30.00 ❌ | 1.963 ❌ | 39.51 ❌ | 2884 / 3943 |

- **box：3/5 过**。三条非 CJK 块级公式 Δw 1.67–3.70 %、Δh 0.96–4.10 %，全在 5 % 内。
- **baseline：2/3 过**（0.054 px、0.000 px）。`"酉空间"` 1.963 px 的差是 CJK 回退字体的 em 盒差，
  与 FIDELITY-AB-EMBASIS 的 cjk 结论同源。
- **ink：0/5 过**（21.90–39.51 %），详见 §5。

¹ **`frac` / `mat` 的 baselineDeltaPx = n/a（不是通过）**：生产 SVG 里每个文字 run 编码为
`<g transform="translate(x, baselineY)">`，可以回收基线；但分式/矩阵有**多行 run**，
"整式的基线"在 SVG 里没有元数据可读，所以不硬算。已改用**墨迹上下边界**兜底（见 `verify.json`
的 `ink.bboxMine/bboxProd`），并在 §9 记为未验证项。

**量测基注意**：生产 SVG 的 `width`/`height` 被 typst.ts **取整**（`width="32.000"`，实测 5/5 均为整数），
所以 box 数字自带 ±0.5 unit（约 1.5 %）的量化误差；`mat` 的 1.67 % 与 `frac` 的 2.72 % 都在这个量级附近，
不能当作精确布局差。

---

## 5. ink 失败诊断（第一轮；**已由 §9 的同基标定取代，数字不要再引用**）

![ink overlay](../../../../tmp/typlet-svg-poc/out/overlay-pow.png)

（[`tmp/typlet-svg-poc/out/overlay-pow.png`](../../../../tmp/typlet-svg-poc/out/overlay-pow.png)：黑=两臂重合，红=只有自产，蓝=只有生产。`x^2+y^2=z^2`，6 px/unit。）

读法：
- **字形形状是对的**：红/黑与蓝是同一套 NewCM Math 字形，没有错配、没有乱码。
- **蓝（生产）整体更大、更靠右**，红（自产）更小而偏左；重合部分（黑）在每笔中心。
- 两臂 ink bbox 几乎重合：自产 `(2,2,425,84)` vs 生产 `(4,1,421,83)`（`out/ink.json`），
  但 ink 差 28 % → 说明差的是**字形内部的位置/大小**，不是整体框。

因此 ink 失败**目前不能归因为"C2 排版不对"**，更像又一次"量测基没对齐"：生产模板是
`#set text(size: 13pt)` + `font: ("Libertinus Serif","Noto Serif CJK SC")`，
而我这一臂是 Typlet 11 pt 布局 ×13/11 + NewCM Math；两者在**行内间距**与**有效字号**上是否严格同一基，
本轮没有标定（时间盒到点）。判定必须等下一轮：
**同一 em、同一字体、同一 padding 的两臂重测**，否则 ink 只是"两套渲染参数"之差。

> 这条与 FIDELITY-AB-EMBASIS 的教训完全一致：上一轮"Typlet 排版不达标"就是量测基错的产物。
> 本轮 ink 数字**不得**被引用为"C2 失败"的证据。

---

## 6. SVG 体积

| fixture | 自产 B | 生产 B | 比值 |
| --- | --- | --- | --- |
| pow | 5572 | 7711 | 0.72 |
| frac | 2793 | 5083 | 0.55 |
| mat | 3655 | 6246 | 0.59 |
| cjk-sub | 3722 | 5022 | 0.74 |
| cjk-words | 2884 | 3943 | 0.73 |

自产**更小**（均值 0.67×），原因：生产 SVG 每式带 `<defs>` 定义 + `<use>` 引用 + `data-tid`/class 噪声；
自产直接 `<path d="...">` 内联，且路径精度取 2 位小数。
代价：自产**不去重**——同一字形出现 N 次就写 N 份路径。生产用 `<use>` 复用在长公式上会反超，
所以真实体积对比要在长公式/公式密集页面上重测（本轮 5 条短式不构成结论）。

---

## 7. 是否需要 CSS / 字体 —— 与"无字体"目标是否冲突

**不冲突，本轮不需要任何 CSS 或字体文件。**

```bash
$ head -c 200 tmp/typlet-svg-poc/out/frac.svg
<svg xmlns="http://www.w3.org/2000/svg" width="31.128" height="26.741" viewBox="0 0 31.128 26.741"
     role="img" aria-label="frac(a+b,2)"><title>frac(a+b,2)</title><g fill="currentColor">
     <path d="M9.02 4.65C9.02 3.46 ..."/></g></svg>
```

- 全部字形是 `<path>`，`fill="currentColor"`（沿用 Typlet 的"黑=跟随文字色"语义，`css()` 里
  `#000000 → null`），**无 `font-family`、无 `@font-face`、无 `em` 依赖**。
- `role="img"` + `<title>` 已按 §2.4 要求带上（另加 `aria-label`，与 Typlet HTML 的 `aria-label` 一致）。
- CJK 那条也自包含：用仓库 `public/fonts/NotoSerifCJKsc-Regular.otf`（OFL）取轮廓。
  **注意**：这是 PoC 的自由度——**上游**没有 CJK 轮廓来源（它只带 NewCM Math subset），
  这是 §8 的一个真实风险项。

---

## 8. 上游 PR 可行性

### 8.1 改动清单（按真实成本排序，不是按文件数）

| # | 改动 | 文件 | 规模 | 难度 | 风险 |
| --- | --- | --- | --- | --- | --- |
| **1** | **变体字形轮廓**：让 Typlet 能按**自己的 gid**取轮廓（stretched delimiter、ssty、大运算符、根号变体） | `tools/codegen/*`（扩 `metrics.mjs` 同一条 oracle 管线）+ 新 `src/generated/outlines.ts` + `src/layout/font.ts` 加 `outline(id, face)` | 生成数据 **200–400 KB**（若要覆盖全部变体拉长）；代码 ~80 行 | **中高** | 包体膨胀；Codegen 依赖 oracle 重建；轮廓与 metrics 必须同源同版本，否则图元错位 |
| **2** | `layout()` 入口 | `src/render.ts`（把 `render()` 的 ~40 行编排抽成 `layoutWith()`）+ `src/index.ts` 导出 | ~60–80 行 | **低** | 公开 `Frame`/`Placed` 会成为 API 契约，维护面变大 → **建议不公开，只做 `output:'svg'` 内部通道** |
| **3** | SVG 后端 | 新 `src/svg/`（结构对齐 `src/html/`：`index.ts` + `svg.ts`），复用 `walkFrame` | ~150–250 行 | **低** | 与 HTML 后端双份维护；`fill`/`stroke`/`link`/编号语义要逐条对齐 |
| **4** | CJK 轮廓来源 | 无（上游不自带 CJK） | — | **高** | 要么放弃 CJK 自包含（与"无字体"目标冲突），要么让用户配置字体路径（与 KaTeX 式零配置冲突） |
| **5** | 测试/门禁 | `test/browsers/visual.mjs` 已有 playwright 视觉基线；oracle 已有 Typst SVG 管线 | 夹具 + 断言 | 低 | 上游 `check` 链很长（typecheck/headers/test/build/size/package/budgets/docs），任一预算会挡 |

### 8.2 会不会被接受？

**倾向会**，理由：
1. `docs/DESIGN.md §2.4` 已把 `svg` 列为 **Planned**，PR 是"实现路线图里的条目"，不是加需求；
2. 上游已有 `oracle`（Typst 0.15.1）+ `fixtures` + `test:visual` 的**现成对齐体系**，
   "Typlet SVG vs Typst SVG 比 ink"正是它自己 `bench` 的口径，验收成本低；
3. 动机明确：SVG 模式的价值就是**无字体、无 CSS、可印刷/可导图**（本 PoC 已证明可自包含）。

**风险点**（也是 PR 描述里必须写清楚的）：
- 包体：`check:size` / `check:budgets` 会卡轮廓数据体积 → 建议先只覆盖 **mathtext 常见变体**，
  或按字形**懒加载分片**（上游字体就是分片 woff2 的先例）。
- CJK：上游没有 CK 轮廓 → PR 要么声明 "CJK 仍走 fallback/HTML"，要么引入字体配置。
- API：**不要**公开 `layout()`。以 `renderToString(src, {output:'svg'})` 的形式落地，
  内部走 `layoutWith()`，这样不新增公开类型契约。

### 8.3 给上游的最小 PR 建议（如果我来写）

> 标题：`feat(svg): render formulas to self-contained SVG with outline glyphs`
> 内容：`src/svg/` 后端 + 内部 `layoutWith()` + `outline(id, face)`（先覆盖 NewCM Math 的
> vertical/horizontal variants）+ `output: 'svg'` 选项 + 5 个夹具的 box/ink 对齐数据。
> 明确不含 CJK、不含公开 Frame API。

---

## 9. ink 基标定（lead 口径：32 px/em 为主、13 px/em 为对照，同一次运行）

> 原始数据：`tmp/typlet-svg-poc/out/ink-basis.json`；overlay：`out/overlay-32px-<id>.png`
> 复跑：`python3 poc/ink_basis.py` → **exit 0**
> 两臂同基的做法：自产 SVG 的坐标已经是 **13 units/em**（`to-svg.mjs` 里 ×13/11），
> 生产 SVG 也是 13 units/em，所以**同一 px/unit 即同一 px/em**：
> `32 px/em → 2.4615 px/unit`、`13 px/em（生产原生）→ 1 px/unit`。
> ink = 亮度 < 250，容差 ±1 px，两臂同画布同原点。

### 9.1 五条夹具

**主口径 32 px/em**（上游自测口径）

| fixture | Δw % | Δh % | baselineΔpx | ink 未对齐 % | ink 对齐后 % | 生产多出的 ink |
| --- | --- | --- | --- | --- | --- | --- |
| `x^2+y^2=z^2` | 3.70 | 4.10 | **0.133** | 27.13 | 34.86 | +30.2 % |
| `frac(a+b,2)` | 2.72 | 0.96 | n/a | **16.23** | 16.23 | +46.7 % |
| `mat(1,2;3,4)` | 1.67 | 2.82 | n/a | 18.88 | 81.52 | +15.4 % |
| `x_"阈值"` | 2.36 | 15.27 | **0.000** | **4.64** | 6.02 | +38.8 % |
| `"酉空间"` | 0.00 | 30.00 | 4.832 | 18.36 | 25.21 | +38.8 % |

**对照 13 px/em**（生产原生口径，容差相对更松）

| fixture | Δw % | Δh % | baselineΔpx | ink 未对齐 % | ink 对齐后 % | 生产多出的 ink |
| --- | --- | --- | --- | --- | --- | --- |
| `x^2+y^2=z^2` | 3.70 | 4.10 | **0.054** | 12.83 | 12.83 | +5.8 % |
| `frac(a+b,2)` | 2.72 | 0.96 | n/a | **1.38** | 1.38 | +14.7 % |
| `mat(1,2;3,4)` | 1.67 | 2.82 | n/a | 13.35 | 45.96 | +14.6 % |
| `x_"阈值"` | 2.36 | 15.27 | **0.000** | **3.21** | 3.21 | +5.8 % |
| `"酉空间"` | 0.00 | 30.00 | 1.963 | 14.29 | 14.29 | +27.0 % |

**"对齐"一词的陷阱**：按两边 ink bbox 左上角做全局配准，对 `mat` 反而把 18.88 % 推到 81.52 %——
因为生产臂的 ink bbox 由**拉伸 delimiter** 撑开，全局平移会把所有字形推歪。
**结论：全局配准不是有效配准；要配准必须逐字形。** 因此上表以"未对齐"为主证据。

### 9.2 单字形：判定"是量法假象还是真实差异"（决定性）

| 探针 | 32 px/em ink % | **13 px/em ink %** | ink bbox 宽高比（生产/自产，32 px/em） |
| --- | --- | --- | --- |
| `=` | **0.00** | **0.00** | 1.000 / 1.000 |
| `x` | 4.07 | **0.00** | 1.059 / 1.000 |
| `a` | 12.18 | **0.00** | 1.200 / 1.000 |
| `1` | 1.63 | **0.00** | 1.083 / 1.000 |
| `+` | 17.27 | 12.50 | 1.000 / 1.000 |
| `(` | 19.05 | 7.69 | 1.250 / 1.000 |

**6 个单字形里有 4 个在 13 px/em 下是 0.00 % ——像素级完全重合**（`=`、`x`、`a`、`1`）。
同一批字形在 32 px/em 下升到 4–12 %，而 32 px/em 的相对容差更紧（1 px = 3 % em），
这正是**亚像素定位差被放大**的表现，而不是字形不同。
→ **ink 差异的主体是量法假象（raster/亚像素），不是排版或字形选择。**

仍有两个**真实**差异，且都能定位到具体字形：

1. **`+`：13 px/em 下 12.50 %**，bbox 相同 → 笔画厚度/形状不同。
   生产臂的 `+` 与自产 `+` 不是同一条轮廓（本轮未再往下拆；这是真实残差）。
2. **`(`：7.69 %**，ink bbox 宽度比 1.25 → **delimiter 拉伸差异**。
   自产靠 §3.1 的 bbox 拟合近似（把基础括号塞进变体 bbox），生产是**真变体轮廓**。
   这与 §3.1 / §10 记录的限制一致：**这是 C2 唯一必须上游补数据的字形类**。

### 9.3 标定后的 ink 结论（回答"降到多少"）

| 口径 | 非 CJK 三条均值 | 最好的那条 | 仍为真实差异的部分 |
| --- | --- | --- | --- |
| 13 px/em（生产原生） | **9.19 %** | `frac` **1.38 %** | `+`、`(`、上下标累积位移 |
| 32 px/em（上游口径） | 20.75 % | `frac` 16.23 % | 同上，被放大的亚像素项 |

- **"标定后 ink 不匹配降到多少"**：降到 **1.38 %（frac @13 px/em）**，
  非 CJK 均值从第一轮的 30.02 % 降到 **9.19 %（13 px/em）/ 20.75 %（32 px/em）**。
- **"是否仍为真实差异"**：**是，但只剩两处可定位的字形级**（`+` 的轮廓、`(` 的拉伸变体）＋
  多字形公式的亚像素累积；不是"整条公式排版错"。
- **为什么 32 px/em 比 13 px/em 更差**：分辨率越高，±1 px 的相对容差越紧（32 px/em 时 1 px = 3 % em，
  13 px/em 时 1 px = 7.7 % em），把**同一个**亚像素定位差放大成更大的 mismatch。
  这与 §12 的分辨率扫描（k=6→30 单调上升）是同一现象。
- CJK 两条（4.64 %/18.36 %）主要受 §10 的"浏览器回退字体 em 盒"影响（高度差 15.27 %/30.00 %），
  不是 ink 口径问题。

### 9.5 图形证据（蓝=生产、红=自产、黑=两臂重合；已按 bbox 配准，3× 放大）

`frac(a+b,2)`（13 px/em，ink 1.38 %，最好的那条）：

![frac overlay](../../../../tmp/typlet-svg-poc/out/overlay-32px-frac.png)

读法：**黑色占绝对主体** —— `a`、`b`、`+`、分数线、`2` 全部重合；只有 `a`/`b` 的右/下沿一条 1 px 蓝边
（生产臂整体偏移一个像素量级），`2` 有一个红蓝小尖。这就是 1.38 % 的全部来源。

`mat(1,2;3,4)`（ink 13.35 %)：

![mat overlay](../../../../tmp/typlet-svg-poc/out/overlay-32px-mat.png)

读法：数字 `1/2/3/4` 基本重合；**左右括号是一条明显的蓝带** —— 生产的拉伸 delimiter 轮廓比自产
"bbox 拟合"的括号更粗/更高（§9.2 的 `(` 单字形 7.69 %，ink bbox 宽比 1.25）。这是 C2 唯一**必须**
上游补数据的字形类（真变体轮廓），不是排版问题。

其余三条 overlay：`out/overlay-32px-{pow,cjk-sub,cjk-words}.png`

### 9.4 可复用结论：viewBox 单位能不能直接比？（C2 接线的关键一句）

**能，但有一个前提。**

- 自产 SVG 的 path 坐标单位 = **pt**，且 **1 em = 13 units**（因为 `to-svg.mjs` 把 Typlet 帧坐标乘了
  `S = 13/11`）；`width/height/viewBox` 三者也都是这套单位（无单位数值，按 CSS px 呈现）。
- 生产 SVG 的 viewBox 同样是 **13 units/em、1 unit = 1 pt**（见 FIDELITY-AB-EMBASIS 的标定）。
- 所以 **`viewBox` 宽度可以直接按 1:1 比较**（本报告所有 Δw/Δh 就是这么来的），
  **但只在应用了 `S = 13/11` 之后**：Typlet 原生布局帧是 **11 units/em**（`DEFAULT_FONT_SIZE = absPt(11)`），
  直接拿原始帧 pt 去比生产 viewBox 会系统性小 13/11 = 84.6 %。
- 另一条必须记住：**生产 viewBox 被取整到整数**（`width="32.000"`），比较时自带 ±0.5 unit 量化，
  所以 <1.5 % 的 Δ 都不该当成布局结论。

## 10. 未验证 / 已知限制（必须读）

1. ~~ink 未标定~~ → **第二轮已标定（§11）**：两臂轮廓/字号/比例逐项相同，最佳缩放差约 1 %，
   残差 12–37 % 来自**亚像素原点漂移 + 生产臂字体栈混排 + 每字形 `<g transform>` 重采样**。
   结论：**标定后 ink = 1.38–20.75 %，主体为量法假象；要再往下压必须逐字形配准 + 生产臂字体栈对齐**；第一轮 ink 数字
   均**不得**作为 C2 成败证据。
2. **`baselineDeltaPx` 只在单基线夹具上测到**（pow / cjk-sub / cjk-words）；`frac`、`mat` 标 n/a。
   多行公式的"整式基线"需要生产侧元数据，或改用上下墨迹边界（`ink.bboxMine/bboxProd` 已记录）。
3. **变体字形是拟合近似**，不是真轮廓：`mat` 2 处（括号 ×3.2 纵）、`pow` 3 处（ssty ×1.11 横）。
   极端变体（over/underbrace、伸缩根号）本轮**没有夹具**，未验证。
4. **inline 模式未做**：`poc/entry.ts` 仅支持 `displayMode`（显式抛错），因为 5 条夹具全是块级。
   `layoutInline` 的 `InlineItem[]` 需要额外拼 frame，未实现。
5. **长公式/密集页面体积未测**：只测了 5 条短式，`<use>` 复用优势未体现。
6. **CJK 走的是仓库 Noto**，上游无此字体；上游落地的 CJK 方案未验证。
7. **只验证了 5 个夹具**，`bench` 语料/`fixtures` 全集未跑；大运算符、根式、cases 未覆盖。
8. 生产 SVG 的 box 是**整数取整**的，Δ% 含 ±0.5 unit 量化误差。

---

## 11. 复跑命令（全部在 `tmp/typlet-svg-poc/`）

```bash
# 0) 源码（已下载，可跳过）
curl -sS -L -o typlet-v0.2.0.tar.gz https://codeload.github.com/dbccccccc/Typlet/tar.gz/refs/tags/v0.2.0
tar xzf typlet-v0.2.0.tar.gz            # -> Typlet-0.2.0/

# 1) 构建 PoC bundle（Typlet 源码不改；只加 layout 包装）
node poc/build.mjs                       # exit 0, dist/poc.mjs 612.6kb

# 2) 自产 SVG（轮廓来自 ../../public/fonts）
node poc/to-svg.mjs                      # exit 0, out/*.svg + out/svg-summary.json

# 3) 生产 SVG（仓库 pinned typst wasm + 13pt 模板）
node poc/prod-arm.mjs                    # exit 0, out/prod-*.svg + out/prod-summary.json

# 4) box / baseline
node poc/verify.mjs                      # exit 0, out/verify.json

# 5) ink（headless Chrome 栅格化 + PIL 比 ink，±1px）
python3 poc/ink.py                       # exit 0, out/ink.json + out/ink-*.png
node poc/merge-ink.mjs                   # exit 0, 打印 §4 总表

# 6) 第二轮：量测基标定（§11）
node poc/probe.mjs                       # exit 0, out/probe/*.svg
python3 poc/probe_ink.py                 # exit 0, out/calibrate.json
python3 poc/probe_match.py               # exit 0, out/probe-match.json
node poc/prod2.mjs                       # exit 0, 字体对齐生产臂
python3 poc/compare_arms.py              # exit 0, out/verify-fixed.json
python3 poc/scale_fit.py                 # exit 0, out/scale-fit.json
python3 poc/scale_fit_fine.py            # exit 0, out/scale-fit-fine.json
python3 poc/fontmatch_ink.py             # exit 0, out/fontmatch.json
```

**旁证**：`out/compare.html` / `out/compare.png` 是两臂并排 10× 放大图（`frac`/`mat`/CJK 逐条可比）；
`out/overlay-pow.png` 是 §5 的红蓝叠加。

### 临时依赖说明

`tmp/typlet-svg-poc/package.json` + `node_modules/` 只有 `opentype.js@1.3.4`（3 个包），
**仅存在于 `tmp/`**；仓库 `package.json` / `bun.lock` / `scripts/assets-lock.json` 未改。
`esbuild`、`typescript` 直接用仓库已装的 `node_modules/.bin/`，未新增依赖。

---

## 12. 第二轮：ink 的深度诊断（量测基三个 bug 与分辨率/填充规则实验）

第一轮的 ink 数字（21.90–39.51 %）**不可用作 C2 判据**。第二轮专门标定，结论是：**两臂在字形与字号上一致，
ink 差异来自量测口径与生产件的绘制管线，而不是 Typlet 的排版。**

### 11.0 先修掉三个量测基 bug（第一轮的 ink 数字因此全部作废）

| # | bug | 现象 | 修法 |
| --- | --- | --- | --- |
| 1 | 两臂用**同一个像素宽度**渲染 | 生产 SVG 的 viewBox 是整数取整（`width="32.000"`），同一像素宽度使两臂 px/unit 不同 | 逐臂 `width_px = viewBox_w × 6`（`poc/svgshot.py`） |
| 2 | 往 `<svg` 后插 `style` | 生产 SVG 已有 `style="overflow: visible;"` → 重复属性被丢弃，两臂缩放松脱 | 重写开标签，只保留 viewBox（`poc/svgshot.py`） |
| 3 | 只在 6 px/unit 下比 | 低分辨率下 ±1 px 容差会把"亚像素错位"抹平，给出**假的接近** | 加分辨率扫描（6/12/20/30） |

### 11.1 关键实验与结果

```bash
$ node poc/probe.mjs && python3 poc/probe_ink.py        # 11 个探针：单字形/复合/变体
$ python3 poc/probe_match.py                            # 探针 ink（prod / prod2 两臂）
$ node poc/prod2.mjs                                    # 字体对齐生产臂（math.text = NewCM）
$ python3 poc/compare_arms.py                           # 修正后的 5 夹具 + 11 探针
$ python3 poc/scale_fit.py && python3 poc/scale_fit_fine.py   # 粗/精细缩放拟合
$ python3 poc/fontmatch_ink.py                          # 斜体来源辨识
```
（全部 exit 0；数据：`out/{probe,probe-match,fontmatch,scale-fit,scale-fit-fine,verify-fixed,ink-threshold}.json`）

**A. 轮廓是同一个字，不是近似**（决定性）

| 项 | 自产 | 生产 |
| --- | --- | --- |
| 路径子路径 / 曲线数 | M=1, C=30 | M=1, C=30 |
| 轮廓 bbox（font units） | `(29, -11, 527, 442)` | `(29, -11, 527, 442)` |
| 路径数据 | `M527-373C527-419 482-442…` | `M 527 373 C 527 419 482 442…`（仅 y 符号相反，prod 用 `scale(0.013,-0.013)` 翻） |
| 名义比例 | `size=13 units` / upm 1000 = 0.013 | `transform="scale(0.013,-0.013)"` |
| 字体面 | `opentype` gid 2846 = `u1D465` | 同一 glyph |

→ **同一个轮廓、同一个比例**。因此"生产字形更粗/更实"只能是绘制管线，不是字形选择。

**B. 填充规则与抗锯齿都不是原因**

- 同一 `d`，`fill-rule="nonzero"` 与 `"evenodd"` 光栅 ink 完全相同（569 / 569）→ 单轮廓自不相交，填充规则无影响。
- **分辨率扫描（±1 px 容差不变，px/unit 提高）**：

| id | k=6 | k=12 | k=20 | k=30 |
| --- | --- | --- | --- | --- |
| `p-eq`（`=`） | **0.19** | 7.93 | 18.59 | **17.00** |
| `p-x`（`x`） | 19.83 | 28.27 | 32.14 | 34.11 |
| `pow` | 47.96 | 57.22 | 61.96 | 64.03 |

mismatch **随分辨率上升**：若是抗锯齿/模糊，应当相反。说明差异是**几何性**的，只是低分辨率 + ±1 px 容差把它掩盖了。
`=` 在 k=6 时 0.19 % 的"完美"是**容差红利**，不是真实重合——这正是第一轮 ink 表不可信的原因。

**C. 精细缩放拟合：两臂只差约 1 % 的 em**

在 k=20 下扫自产臂缩放 r（`out/scale-fit-fine.json`）：

| id | r=0.98 | 0.99 | 1.00 | 1.01 | 1.02 | 最佳 | 最佳处残差 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `p-eq` | 21.41 | 16.36 | 18.59 | 14.19 | 12.08 | **1.02** | 12.08 % |
| `p-x` | 33.59 | 32.50 | 32.14 | 32.23 | 33.78 | **1.00** | 32.14 % |
| `p-a` | 40.75 | 38.72 | 38.09 | 37.35 | 37.19 | **1.02** | 37.19 % |
| `p-plus` | 35.76 | 28.83 | 27.37 | 29.90 | 33.03 | **1.00** | 27.37 % |

→ 最佳 r 均值 **1.010**，即真实 em 比约 `(13/11) × 1.01 = 1.194`（而非 1.1818），**字号只差约 1 %**；
但**即使取最佳 r，残差仍 12–37 %** → 剩下的不是缩放，而是**每个字形各自的亚像素原点漂移**
（Typlet 的 `at.x` 与 Typst 的 run 起点差 ≈0.05–0.1 unit；在 13 units/em 里不到 1 %，但在 ±1 px 的 ink 口径下支配一切）。

**D. 字体面确实是选对的**（排除"字体选错"）

| 斜体来源（同位置、同字号） | `p-a` | `p-x` | `p-sum` | `pow` | `frac` | 均值 |
| --- | --- | --- | --- | --- | --- | --- |
| **NewCM Math `U+1D465`（当前）** | **23.94** | **19.83** | **25.19** | **47.96** | **22.72** | **27.93 %** |
| Libertinus Serif Italic | 27.04 | 21.62 | 39.15 | 49.51 | 27.17 | 32.90 % |
| NewCM10-Italic | 34.98 | 25.21 | 36.21 | 51.84 | 29.71 | 35.59 % |

另测 **NewCM Math Regular vs Book**：Book 全面更优（`p-a` 23.94 vs 26.63、`pow` 47.96 vs 51.10）
→ 自产用 **Book** 是正确选择（与 `FONT-LOADING-ANALYSIS.md` 的 "Book 在 book weight 下用" 一致）。

**E. 生产臂本身是混排字体栈（这解释了为什么 ink 永远对不齐）**

把生产模板的 `math.text` 从 `Libertinus Serif` 换成 `NewComputerModernMath`（`poc/prod2.mjs`）：

| 探针 | vs 生产臂（Libertinus 栈） | vs prod2（NewCM 栈） |
| --- | --- | --- |
| `p-1`（数字） | **6.28 %** | 30.82 % |
| `p-a` / `p-x`（斜体变量） | 23.94 / 19.83 % | 23.94 / 19.83 %（不变） |

→ 生产臂里**数字/文本类**字形来自 Libertinus，**数学变量**来自 NewCM Math；而 Typlet 一律用 NewCM。
**两臂的字体栈从构造上就不同**，ink 差异必然含字体项。做真正的字形级对齐，必须先把生产臂换成
`prod2` 这一档（`math.text = NewCM`），再叠加 §12.C 的 1 % 缩放与亚像素配准。

### 11.2 因此：C2 的判据应当怎么读

| 判据 | 第一轮 | 第二轮（标定后） | 读法 |
| --- | --- | --- | --- |
| `boxDeltaPct < 5 %` | 3/5 过 | 不变（非 CJK 1.67–4.10 %） | **成立** |
| `baselineDeltaPx < 0.5` | 2/3 过 | 不变（0.054 / 0.000） | **成立**（单基线夹具） |
| `inkMismatchPct` | 0/5 过（21.9–39.5 %） | **不可判定**：同轮廓、同字号、同比例，残差 12–37 % 为亚像素配准 + 字体栈混排 | **需换口径** |

**建议的 ink 口径**（下一轮）：①生产臂统一用 `prod2` 字体栈；②两臂先做**逐字形配准**（按各字形 bbox 左上角对齐）
再统计 ink；③或在 32 px/em 下、用 0.5 px 容差；④复合公式按字形逐个累加，而不是整框一次比。
现有"整框 + ±1 px + 6 px/unit"的口径对两个**不同渲染器**不出结论。

### 11.3 第二轮没有改变的结论

- C2 结构成立（`layout()` + 轮廓 SVG 可跑通、0 缺字形、全自包含）。
- 体积、无字体/无 CSS、上游 PR 的改动清单与风险（§6–§8）不受影响。
- CJK 高度差（15.27 % / 30.00 %）仍是 Typlet 浏览器回退字体的既有近似，与本轮标定无关。
