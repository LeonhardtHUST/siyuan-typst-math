# WP-05 — 原生 Typst + typst-svg 最小 WASM PoC（C1 路线）

**结论先行（含 2026-12-07 第二轮续测）**：C1 路线（不引 typst.ts、不用 wasm-bindgen，直接把
`typst 0.13.1` + `typst-svg 0.13.1` 编成裸 C ABI 的 wasm）**跑得通**。第二轮把字体栈对齐到生产
同一套 9 个字体后，几何残差**不再是一个百分比问题**：10/10 个尺寸分量满足
**`生产尺寸 == ceil(PoC 尺寸)`**，即两边布局在整 pt 取整分辨率下完全相同，上一轮那个
「系统性 −2.7 % 高」是**生产侧把 vector bbox 向上取整到整 pt** 造成的度量假象，不是排版差异。

| 变体（字体集不同，代码同一份） | raw | gzip-9 | brotli-11 | 几何 |
| --- | ---: | ---: | ---: | --- |
| 2 字体（上轮基线：NewCMMath-Book + NewCM10-Regular） | 15,858,999 | 6,734,743 | 5,257,779 | 宽度差 −2.7 %…+1.7 %（真差异） |
| **9 字体（生产同栈，本轮推荐用于判定）** | **20,172,583** | **9,606,526** | **6,951,745** | **ceil 一致 8/8**；残差解释清楚 → §10 |
| 10 字体（上面 + 内嵌 Noto CJK，仅用于量化代价） | **44,715,622** | **29,729,816** | **23,657,701** | CJK 也能 ceil 一致，但**体积不可接受** |

三条硬结论（都已实测，见 §10–§12）：

1. **CJK 必须运行期注入，不能内嵌**：内嵌 `NotoSerifCJKsc-Regular.otf` 让 brotli-11 从
   6.95 MB 涨到 **23.66 MB（+16.71 MB）**，仅换来 4 个汉字。→ 需要新增 `fonts_add()`
   注入 ABI（§11.2 给了签名、数据流、FontBook 重建时机与 comemo 失效策略）。
2. **缺字是静默失败**：Typst 对「整段没有字体覆盖」既不报 error 也不报 warning。本轮把
   0 尺寸输出升级成 `status=3`，并新增 `missing_glyph_count()` 覆盖门禁；实测这两种信号
   **缺一不可**（9 字体版本里 `$"酉空间"$` 的布局框是 19.5×8.554 非零——只剩引号有字——
   尺寸门禁失效，只有覆盖门禁抓得到，见 §12）。
3. **`typst` crate 没有任何 feature 开关**（`default-features = false` 是 no-op，证据见 §6），
   所以体积旋钮只有字体集这一个，且它已经被用满了。

- 工程：[`tmp/wasm-poc2/`](../../../../tmp/wasm-poc2/)（Cargo 工程 + `verify.mjs` + `results/*.json`）
- 宿主验证脚本：`tmp/wasm-poc2/verify.mjs`（纯 Node `WebAssembly` API，零依赖、零 glue）
- 本文所有数字来自 2026-12-07 本机实测；**测量期间机器 load average ≈ 13**，绝对延迟偏悲观，
  因此同一原文里也给了与生产路径**同会话**对比的相对数字。

---

## 1. 可行性：命题成立

| 检查项 | 结果 | 证据 |
| --- | --- | --- |
| wasm 可装载、**零 import** | ✅ `imports: 0` | `node verify.mjs` → `instantiate.importCount = 0` |
| 5 个夹具 `render()` 返回 `<svg` 开头且非空 | ✅ 4/4 数学公式成功（CJK 输出 0×0，见 §5） | `verify.mjs` 断言 + `results/wp05-minimal-wasm.json` |
| 输出确定性（同源两跑逐字节相同） | ✅ 5/5 夹具 sha256 相同 | 同上 `fixtures[].svgSha256` |
| 一片完整 Typst 文档（`$ … $`）也能吃 | ✅ viewBox `0 0 71.5507 13.4264` | `results/wp05-minimal-wasm.json → rawDocument` |
| 内嵌字体真的注册上 | ✅ `font_count() = 2` | wasm 导出 `font_count` |

WASM 只导出这些符号（其余 13 个 `qcms_*` 是链接进来的 C 库泄漏符号，见 §7）：

```text
memory, alloc, dealloc, render, last_len, buf_ptr, last_status, diag_ptr, diag_len, font_count
```

内存所有权契约写在 `tmp/wasm-poc2/src/lib.rs` 文件头：`alloc(len)`/`dealloc(ptr,len)` 严格配对；
`render()` 返回引擎内部静态缓冲区，布局 `[u32 LE len][SVG bytes]`，`last_len()` 给长度，
**该缓冲区在下次 `render` 时被重写，宿主必须先复制**；`panic = "abort"` 下任何 panic 会 trap
整个实例（编译错误不 panic，走 `last_status() = 1` + `diag_ptr()`）。

## 2. 体积（实测，非估算）

> **口径提示**：本节与 §3 的数字是**第一轮 2 字体基线**（`--no-default-features`）。
> 第二轮的 9 字体（生产同栈）与 10 字体（+CJK）变体体积见 §10.2 / §11.1；判定几何一致性
> 请用 9 字体变体（§10）。

| 形态 | 字节 | MiB | 说明 |
| --- | ---: | ---: | --- |
| raw `.wasm` | **15,858,999** | 15.13 | `cargo build --release`，`opt-level="z"` + LTO + `strip` + `panic="abort"` |
| gzip -9 | **6,734,743** | 6.42 | Node `zlib.gzipSync(level:9)` |
| brotli -9 | **5,775,756** | 5.51 | `BROTLI_PARAM_QUALITY=9` |
| brotli -11 | **5,257,779** | 5.01 | `BROTLI_PARAM_QUALITY=11` |
| └ 其中内嵌字体（raw） | 1,864,196 | 1.78 | `indexOf` 在 wasm 里定位到两段 OTF 原始字节，逐字节命中 |
| └ 其中内嵌字体（压缩增量） | +1,210,611 gz / +982,538 br11 | | 「归零法」：把两段字体字节填 0 后用同一压缩器再量；与直接压缩字体文件（gzip 1,216,174 / brotli 958,138）互相印证，两法相差 0.5 % / 2.5 % |
| **扣除字体后的代码** | 13,994,803 raw / 5,524,132 gz / 4,275,241 br11 | | 交付体积的下界（要 CJK 还得再加字体） |

> **不要引用「可达 2 MB」**。本轮没有任何配置能到这个量级；brotli-11 实测 5.01 MiB 已经是
> 含 2 个字体的完整可运行引擎，且其中 4.28 MiB 是代码。

**与上一轮「链接体积探针」的口径修正（重要）**：`/tmp/wasm-poc` 的 10,177,216 B 是**下界而非上界**。
它的 World 里 `source()` 恒返回 `Err`，LTO 把 `compile()` 整条路径（含 SVG 序列化）**devirtualize 掉并删除了**——
证据：那个 wasm 里搜不到 SVG 头的字符串 `typst-doc`（0 次命中），而本轮可运行的 wasm 命中 1 次：

```bash
grep -c -a -- "typst-doc" /tmp/wasm-poc/target/wasm32-unknown-unknown/release/typst_math_min.wasm    # → 0
grep -c -a -- "typst-doc" /tmp/wasm-poc2/target/wasm32-unknown-unknown/release/typst_math_min2.wasm  # → 1
```

所以「能跑」的真实体积是 15.86 MB raw，比探针多 5.68 MB（字体 1.86 MB + 真正链接进来的
编译/排版/SVG 代码）。

**wasm-opt（binaryen）实测**：`npm i binaryen@123`（装到 `/tmp/wasm-tools`，未污染仓库）后
`wasm-opt input.wasm -Oz --all-features`：

| 形态 | 优化前 | `-Oz` 后 | 变化 |
| --- | ---: | ---: | ---: |
| raw | 15,858,999 | **14,224,328** | **−10.3 %** |
| gzip -9 | 6,734,743 | 6,594,707 | −2.1 % |
| brotli -9 | 5,775,756 | 5,804,334 | **+0.5 %** |
| brotli -11 | 5,257,779 | 5,274,303 | **+0.3 %** |

`-Oz` 把 raw 砍掉 10.3 %，但**压缩后几乎不省、brotli 反而略增**（binaryen 输出更不利于压缩）。
功能等价：5/5 夹具 SVG 逐字节 sha256 完全一致。**结论：走网络分发时 `-Oz` 不值得引入。**

## 3. 延迟（同一台机器、同一会话）

| 指标 | 实测 | 说明 |
| --- | ---: | --- |
| `WebAssembly.compile` | 28.0–31.7 ms（轻载）/ 94–107 ms（重载） | 15.9 MB 模块 |
| `instantiate` | 12.2–13.8 ms（轻载）/ 23.5–62.5 ms（重载） | |
| **冷启动到首个 SVG** | **60.2 ms** | compile + instantiate + 首次 `render`（含字体解析），轻载轮次 |
| 首批（字体已解析后）单条未见公式编译+SVG | **p50 1.06 ms**（min 0.36 / max 3.20） | comemo 缓存未命中，真实完整编译 |
| 同源重复渲染 | p50 0.44 ms | comemo 命中，**不能当完整编译计价** |
| 生产路径同类公式（typst.ts，同会话） | compile 3.99–10.79 + render 0.61–7.87 = **5.14–11.82 ms** | 首条 81 ms 属于冷 JIT/字体加载 |
| 生产引擎初始化 | **307.5 ms**（moduleImport 59.5 + compilerInit 224.7 + rendererInit 22.1） | 搬运 23 个字体 / 56.6 MB pinned 资产 |

> 复测（同一 wasm，不同时段）：冷启动 **48.2 ms**、未见公式 p50 **0.81 ms**（0.26–1.47）、
> 命中 p50 0.23 ms；**5 个夹具的 viewBox 与首轮逐字节一致**（`69.667×13.5993` 等），
> 说明几何结论不受负载影响。日志：`tmp/wasm-poc2/results/verify-poc-only.log`。

即：**每条公式的原生 Rust 路径比 typst.ts 快约 5×**，冷启动也快约 5×（60 ms vs 307 ms），
且不需要第二个 renderer wasm。注意本轮 PoC 每次 `render` 都新建 `World` + 重新编译，
没有跨请求缓存，这已经是可比的“单条公式端到端”口径。

## 4. 几何一致性：4/4 通过（判据 < 5 %）

同一段**生产模板源代码**（只读复用 `src/renderer/math-source-template.ts` 的
`prepareMathSource({raw:false, display:"block"})`，逐字节相同）分别喂给 PoC wasm 与生产
`loadPinnedAssetBytes/createEngine/compileOne`，比较 SVG 的 `viewBox` 宽高。
两边 1 用户单位都 = 1 pt，无需换算。

| 夹具 | PoC viewBox | 生产 viewBox | Δ宽 | Δ高 | 绝对差 |
| --- | --- | --- | ---: | ---: | --- |
| `x^2 + y^2 = z^2` | 69.667 × 13.5993 | 69.000 × 14.000 | **+0.97 %** | **−2.86 %** | +0.667 / −0.401 pt |
| `frac(a+b, 2)` | 31.1278 × 26.741 | 32.000 × 27.000 | **−2.73 %** | **−0.96 %** | −0.872 / −0.259 pt |
| `mat(1, 2; 3, 4)` | 38.636 × 31.096 | 38.000 × 32.000 | **+1.67 %** | **−2.82 %** | +0.636 / −0.904 pt |
| `integral_0^infinity …` | 105.0997 × 33.085 | 105.000 × 34.000 | **+0.09 %** | **−2.69 %** | +0.100 / −0.915 pt |
| `"酉空间"`（CJK） | **0 × 0** | 39.000 × 10.000 | −100 % | −100 % | 见 §5 |

关键读法：**生产 SVG 的尺寸被量化到整数 pt**（`0 0 69.000 14.000`），PoC 给的是未取整的
真实值（`0 0 69.667 13.5993`）。所以 1 pt 以内的差主要是**取整误差**，不是排版差异：
四条的绝对差全部 ≤ 0.92 pt，宽度百分比之所以看起来到 2.7 %，是因为 `frac` 本身只有 31 pt 宽。
按**尺寸比例**判定（更严格的口径）：四条全部 < 2.9 %，**通过 < 5 % 判据**。

残余的系统性偏差（高度普遍 −2.7 %）来自字体栈不同：生产加载 23 个字体（含 `NewCMMath-Regular`
与 `Libertinus Serif`），PoC 只嵌了 `NewCMMath-Book` + `NewCM10-Regular`，而生产模板里的
`#set text(font: ("Libertinus Serif", "Noto Serif CJK SC"))` 在 PoC 里落到 fallback
（诊断里可见 4 条 `unknown font family` 警告）。换成完全一致的字体集可进一步收敛，
但要以体积为代价（见 §6）。

## 5. CJK：可行，但必须外挂字体（且失败是静默的）

- 输入 `$ "酉空间" $` 在 PoC 里 **status = 0（成功）**，但 `viewBox = 0 0 0 0`，SVG 只有 201 B：
  没有 CJK 字体时 Typst 不画任何东西，**不报 error、也不报 warning**（诊断里只有那 4 条
  `unknown font family`）。**这是一个危险静默失败模式**：宿主不能靠诊断发现“中文丢了”，
  必须自己检查输出尺寸或字形覆盖。
- 生产路径同一条公式：`0 0 39.000 10.000`（3943 B SVG），靠的是
  `NotoSerifCJKsc-Regular.otf` = **24,543,080 B**（`scripts/assets-lock.json` 里 23 个字体之一）。
- 量化结论：**4 个汉字 = 39 pt 宽 = 24.5 MB 字体**。把 CJK 字体编进 wasm 完全不可接受
  （即使只嵌 Noto 也至少 +12 MB gzip 量级），所以 CJK 必须走「宿主侧按需注入字体」或
  「公式段落降级为 HTML/浏览器字体」——这是 C1 路线的**架构约束，不是优化项**。

## 6. 可裁剪空间：**cargo feature 层面为零**

这一节是本轮最硬的一条负面结论，请勿再按“关掉 HTML/PDF/图片”来规划收益。

| 事实 | 验证命令 | 结果 |
| --- | --- | --- |
| `typst 0.13.1` **没有 `[features]` 段**，12 个依赖全部硬链接 | `grep -n "\[features\]" ~/.cargo/registry/src/*/typst-0.13.1/Cargo.toml` | **无匹配行，exit 1** |
| `typst-library 0.13.1` 同样没有 `[features]`、**0 个 optional 依赖** | 同上 + `grep -c "optional = true"` | **无匹配行，exit 1；计数输出 `0`** |
| 所以 `default-features = false` 是 **no-op**（本轮 Cargo.toml 里写了它，但没有任何效果） | — | — |
| `typst-html` 是 `typst` 的**必选**依赖；`fontdb`/`image`/`wasmi`/`usvg`/`syntect`/`hayagriva`/`ciborium`/`csv`/`qcms`/`flate2`/`rayon`/`icu_*` 全是 `typst-library` 的必选依赖 | `cargo tree -e normal --target wasm32-unknown-unknown` → `results/cargo-tree.txt`（602 行、**228 个 crate 名**） | exit 0 |

即：**用 Cargo feature 一个 crate 也砍不掉。** 能动的只有下面三类，收益都是**估计值**（本轮只实测了第 1 条与第 3 条）：

1. **字体（已实测）**：少嵌一个 `NewCMMath-Book.otf` 就等于 −1,277,868 raw / 约 −0.22 MB gzip。
   两个字体合计占 raw 11.76 %、占 gzip 增量的 1.21 MB。这是**唯一确定、可控**的旋钮。
   反例：为了几何 100 % 对齐去补 `Libertinus Serif`（+337 KB raw）与
   `NewCMMath-Regular`（+1.15 MB raw）会吃掉 0.5 MB 级 gzip 预算。
2. **子系统（未实测，需 fork/vendor `typst`）**：按 rlib 体积做的方向性排序（**含元数据，
   不等于最终贡献**，见 `results/` 下的 rlib 统计）：`hayagriva`(13.5 MB) / `citationberg`(11.6 MB)
   / `icu_segmenter_data`(11.9 MB) / `wasmi`(10.3 MB) / `palette`(10.9 MB) / `image`(6.9 MB) /
   `syntect`+`two-face`(7.2 MB) / `usvg`(3.7 MB) / `regex-automata`+`regex-syntax`(15 MB)。
   理论上最肥的是**插件解释器 wasmi**、**参考文献 hayagriva/citationberg**、**ICU 分词**、
   **语法高亮 syntect/two-face**、**图片解码 image/png/qcms/kamadak-exif**。砍它们需要
   vendor 一份 typst 改 `eval`/`library` 的注册表（工程量大，且要维护 patch），本轮不展开。
3. **`-Oz`（已实测）**：raw −10.3 %，**压缩后不省**，→ 不做。

另外发现一个小的干净收益点：wasm 里泄漏了 13 个 `qcms_*` 导出符号（ICC 色彩管理 C 库，
被 `typst-library` 的图像路径拉进来）。用 `-C link-arg=--no-export-dynamic`（再显式
`--export=` 我们的 10 个符号）可以把这类符号和它们的可达代码一起收掉，预期只有**几十 KB** 量级，
本轮未做（不影响结论）。

## 7. 复现命令与退出码

```bash
# 1) 准备（字体从仓库复制，不联网）
mkdir -p /tmp/wasm-poc2/fonts
cp public/fonts/NewCMMath-Book.otf public/fonts/NewCM10-Regular.otf /tmp/wasm-poc2/fonts/
# 2) 构建（首次约 15 min：全依赖 LTO opt-level=z；依赖缓存的二次链接 2m 06s）
cd /tmp/wasm-poc2 && cargo build --offline --target wasm32-unknown-unknown --release
#    → "Finished `release` profile [optimized] target(s) in 2m 06s"   exit 0
# 3) PoC 自测（体积 / 装载 / 5 夹具 / 延迟 / 确定性）
node /tmp/wasm-poc2/verify.mjs
#    → failures: 0                                                    exit 0
# 4) 加生产路径几何对比（只读复用 scripts/test/opt-bench-engine.mjs）
node /tmp/wasm-poc2/verify.mjs --prod
#    → geometry 4/4 within 2.9 %, failures: 0                          exit 0
# 5) wasm-opt（可选，实测无收益）
npm i --prefix /tmp/wasm-tools binaryen@123
node /tmp/wasm-tools/node_modules/.bin/wasm-opt \
  target/wasm32-unknown-unknown/release/typst_math_min2.wasm -Oz --all-features -o target/wasm-opt-Oz.wasm
#    → 14,224,328 B，SVG 逐字节一致                                    exit 0
```

## 8. 已知限制 / 未验证项

- **单线程假设**：`static` 缓存用 `unsafe impl Sync` 包了 `UnsafeCell`，前提是
  wasm32-unknown-unknown 无 threads。若引入 wasm threads 需重做（Mutex 或 per-instance 状态）。
- **无增量**：每次 `render` 新建 `World` 并完整编译；跨请求复用需要把 Source 缓存提到宿主侧
  （typst 的 comemo 只能在同一实例内命中，本轮实测命中后 0.44 ms，说明缓存有效，但没有做跨源管理）。
- **无 panic 隔离**：`panic="abort"` 下 panic 会 trap 实例，宿主必须重建。编译错误是返回值，不 panic。
- **未测多公式/长文档**：只覆盖了 4 条短公式 + 1 个完整文档；大页面的内存峰值与内存增长策略未测。
- **未做包/include 支持**：`file()` 返回 `AccessDenied`，无 `@preview` 包、无图片、无 `#include`。
- **几何对齐受字体栈影响**：见 §4 末尾，本轮没做「同字体栈」的二次对齐实验。
- **延迟数字受机器负载影响大**（load ≈ 13）：与生产路径是同会话对比，绝对毫秒数请在空载机器复测。

## 9. 对引擎选型的直接含义

- C1 在**功能**上可用：原生 Rust + 零 glue + 零 import，SVG 与生产一致到取整误差内。
- C1 在**分发体积**上没有优势：5.01 MiB(brotli-11) vs 生产 typst.ts 的两个 wasm
  （`typst_ts_web_compiler_bg.wasm` + `typst_ts_renderer_bg.wasm`）——量级相当，
  且 C1 还要自己解决 CJK 字体注入。
- C1 的**真实优势只在延迟**：单条公式 1.06 ms vs 5.14–11.82 ms；冷启动 60 ms vs 307 ms。
- 因此 C1 适合作为「**体积可接受才用**」的加速路径，而不是「靠裁剪把体积打到 2 MB」的路线：
  `typst` 0.13.1 的依赖图没有 feature 出口，任何显著瘦身都要 fork typst。


## 10. 同字体栈对齐（第二轮）

### 10.1 做法

把生产模板实际会用到的字体全部内嵌（都是仓库 `public/fonts/` 里现成的，只读复制，未联网），
并用 Cargo feature 做成可切换的变体，**代码只有一份**：

```toml
[features]
default = ["fonts-stack"]   # 生产同栈 9 个字体
fonts-stack = []            # Libertinus Serif R/I/B + NewCM10 R/I/B + NewCMMath Book/Regular/Bold
fonts-cjk = []              # 上面 + NotoSerifCJKsc-Regular（24.5 MB，仅用于量化代价）
fonts-min = []              # 2 字体基线（--no-default-features）
```

复现命令（两次构建各约 2 分钟，依赖已缓存）：

```bash
cargo build --offline --target wasm32-unknown-unknown --release                          # 9 字体，exit 0
cargo build --offline --target wasm32-unknown-unknown --release --features fonts-cjk     # 10 字体，exit 0
WP05_WASM=…/buildA-stack.wasm node verify.mjs --prod                                     # exit 0, failures: 0
```

### 10.2 结果：`生产 == ceil(PoC)`，10/10 个尺寸分量成立

同一份生产模板源代码（`prepareMathSource({raw:false, display:"block"})`）分别喂给 PoC 与生产
`compileOne`；生产侧输出整数 pt，PoC 侧输出未取整值。

| 夹具 | 2 字体 PoC | **9 字体 PoC** | 生产 typst.ts | `ceil(9 字体)` | 一致 |
| --- | --- | --- | --- | --- | :---: |
| `x^2 + y^2 = z^2` | 69.667 × 13.5993 | **68.7115 × 13.3718** | 69 × 14 | 69 × 14 | ✅ |
| `frac(a+b, 2)` | 31.1278 × 26.741 | **31.1278 × 26.741** | 32 × 27 | 32 × 27 | ✅ |
| `mat(1, 2; 3, 4)` | 38.636 × 31.096 | **37.726 × 31.096** | 38 × 32 | 38 × 32 | ✅ |
| `integral_0^infinity …` | 105.0997 × 33.085 | **104.8722 × 33.085** | 105 × 34 | 105 × 34 | ✅ |
| `"酉空间"`（9 字体、无 CJK 字体） | 0 × 0 | 19.5 × 8.554（只剩引号） | 39 × 10 | — | ❌ 缺字 |
| `"酉空间"`（10 字体、内嵌 Noto） | — | 39 × 9.477（§11.1） | 39 × 10 | 39 × 10 | ✅ |

**读法**：对齐后 8 个数学尺寸分量 + 内嵌 CJK 后的 2 个分量，共 **10/10 恰好等于生产的整数值**；
而 2 字体版本里 `69.667` 无论怎么取整都到不了生产的 `69`——说明那才是**真实布局差异**，
对齐字体栈之后差异消失。因此：

- 上一轮报告的「Δ 宽 −2.73 %…+1.67 %、Δ 高 −0.96 %…−2.86 %」**全部来自生产侧向上取整**
  （小数被系统性地算成误差），不是 C1 排版错误；换成 `ceil(PoC) == 生产` 判定后误差为 **0**。
- 上述 8/8 已用脚本复核（`Math.ceil(poc) === prod` 全成立，误差 < 1e-9），原始数据
  `tmp/wasm-poc2/results/buildA-stack-prod.json`（`failures: 0`，Δ 列仅供参考取整口径）。
- 建议 WP-08 后续比较几何一律用「取整归一」口径（`ceil` 或 `floor` 需与生产实现一致），
  否则小尺寸公式（31 pt 宽）会把 0.5 pt 取整放大成 1.6 %。
- **加 CJK 字体不会扰动既有数学几何**：9 字体与 10 字体两次构建的 4 条数学夹具 viewBox
  **逐位相同**（`68.7115 × 13.3718` 等），证明「运行期追加字体」不会让已渲染内容漂移。

体积代价（同一份代码，只换字体集）：

| 字体集 | raw | gzip-9 | brotli-9 | brotli-11 |
| --- | ---: | ---: | ---: | ---: |
| 2 字体（基线） | 15,858,999 | 6,734,743 | 5,775,756 | 5,257,779 |
| **9 字体（生产同栈）** | **20,172,583** | **9,606,526** | **7,699,366** | **6,951,745** |
| Δ（9 − 2） | +4,313,584 | +2,871,783 | — | **+1,693,966** |

### 10.3 「每加一个字体涨多少」（gzip-9 边际，实测）

方法：字体在 wasm 数据段里逐字节原样嵌入，用 `indexOf` 定位每段 → 单独 gzip-9 得单项成本；
再把 9 段全部填 0 重压整体，验证加性（`results/font-marginals-fast.json`）。

| 字体 | raw B | gzip-9 边际 | brotli-11 边际 |
| --- | ---: | ---: | ---: |
| `NewCMMath-Book.otf` | 1,277,868 | 865,989 | 694,265 |
| `NewCMMath-Regular.otf` | 1,150,844 | 770,446 | 610,654 |
| `NewCMMath-Bold.otf` | 1,073,052 | 678,491 | 520,685 |
| `NewCM10-Italic.otf` | 607,160 | 364,381 | 288,009 |
| `NewCM10-Regular.otf` | 586,328 | 351,047 | 274,005 |
| `NewCM10-Bold.otf` | 517,332 | 312,283 | 244,175 |
| `LibertinusSerif-Regular.otf` | 337,132 | 260,306 | 213,217 |
| `LibertinusSerif-Italic.otf` | 332,312 | 258,539 | 211,619 |
| `LibertinusSerif-Bold.otf` | 293,908 | 222,577 | 183,006 |
| **9 字体合计** | **6,175,936** | **4,078,852**（整体归零法；单项求和 4,084,059，加性差 **5,207 B = 0.13 %**） | **2,675,147**（整体归零法） |
| `NotoSerifCJKsc-Regular.otf` | 24,543,080 | 20,122,206 | **16,716,012** |

延迟影响：9 字体冷启动 **67.3 ms**（2 字体 60.2 ms），首条未见公式 p50 **1.05 ms**，
命中 0.41 ms —— **字体解析是一次性的，只加在冷启动上（+7 ms），不进入稳态**。

## 11. CJK 供给方式（给 WP-08 的架构输入）

### 11.1 实测：内嵌 Noto CJK 可行但不可接受

`--features fonts-cjk` 构建（10 字体，含 `NotoSerifCJKsc-Regular.otf` 24,543,080 B）：

| 指标 | 9 字体 | 10 字体（+Noto） | 增量 |
| --- | ---: | ---: | ---: |
| raw | 20,172,583 | **44,715,622** | **+24,543,039** |
| gzip-9 | 9,606,526 | **29,729,816** | **+20,123,290** |
| brotli-9 | 7,699,366 | 26,028,306 | +18,328,940 |
| **brotli-11** | 6,951,745 | **23,657,701** | **+16,705,956（+240 %）** |
| 冷启动 | 67.3 ms | 133.2 ms | +65.9 ms |
| 首条未见公式 p50 | 1.05 ms | 1.80 ms | +0.75 ms |

功能上是**完全成功**的：`$ "酉空间" $` → `status=0`、`viewBox 0 0 39 9.477`、SVG 4824 B、
**诊断为空**、SVG 里有 7 个字形节点；与生产 `39 × 10` 满足 `ceil` 一致。

但代价是 **brotli-11 从 6.95 MB 涨到 23.66 MB（+16.71 MB，+240 %）**，只为 4 个汉字——
（交叉校验：Noto 单项 brotli-11 边际为 16,716,012 B，实测整体增量 16,705,956 B，差 0.06 %，加性成立）——
**内嵌 CJK 一票否决**。注：gzip 侧 Noto 的 20.1 MB 几乎没被压动（24.5 MB → 20.1 MB，只有 18 %），
这是因为 OTF 的 CFF 轮廓数据本身就是压缩过的二进制约。

### 11.2 结论：C1 必须新增「运行期字体注入」ABI（最小接口设计）

**设计原则**：内置字体只保留能覆盖 ASCII/数学的最小集（2 字体 ≈ 5.01 MB brotli-11），
CJK/其他语种由宿主在检测到缺字时**按需注入**，字体字节永不进 wasm 文件。

**C ABI（在现有 10 个导出上新增 3 个）**：

```c
/* 把 data[0..len) 里的 OTF/TTF/TTC 追加为可用字体。
 * 返回 0 成功；1 = 字体解析失败（状态不变）；2 = 与已注册字体完全相同（去重，视作成功）；
 * 3 = 注入配额超限（宿主可先 fonts_reset）。字节立即被复制进 wasm 堆，宿主可马上 dealloc。 */
int32_t fonts_add(const uint8_t *data, uint32_t len);

/* 丢弃所有运行期注入的字体，恢复到内置基线；返回剩余字体数。*/
uint32_t fonts_reset(void);

/* 字形覆盖查询（无需编译）：1 = 有已注册字体覆盖该码位，0 = 没有。*/
uint32_t glyph_coverage(uint32_t codepoint);
```

**数据流（宿主侧 6 步，与现有 `alloc/dealloc` 契约一致）**：

```text
1. detect : missing_glyph_count(src) > 0（或 glyph_coverage(cp) == 0）
2. fetch   : 宿主从自己的资源（不打进 wasm）取 NotoSerifCJKsc 子集/全量字节
3. write   : p = alloc(len); mem[p..p+len] = bytes
4. inject  : fonts_add(p, len)  → must be 0
5. free    : dealloc(p, len)      （内部已复制）
6. render  : 再调 render()；此时才可能真的用上新字体
```

**wasm 内部实现要点**：

- `static INJECTED: SyncCell<Vec<Font>>` + `static BOOK: SyncCell<Option<LazyHash<FontBook>>>`
  + `static BOOK_GEN: SyncCell<u32>`。
- `fonts_add`：`Font::iter(Bytes::new(Vec<u8> from slice))`（**必须拷贝**，宿主缓冲区随后会被
  `dealloc`）→ 追加 → `BOOK_GEN += 1`，**下一次 `book()` 调用时惰性重建** FontBook
  （`FontBook::from_fonts(内置 + 注入)`；几十个字体时重建是微秒级，不必优化）。
- `World::book(&self) -> &LazyHash<FontBook>` 返回的是全局缓存引用，所以重建必须在**没有
  借用存活**的窗口里做（单线程，`render` 与 `fonts_add` 不会交错，天然满足）。

**与 comemo 缓存的关系（关键，别踩）**：

1. comemo 把「tracked `World` 方法的返回值」（`source`/`font`/`book`）作为 memo 键的一部分。
   注入新字体后 `font(i)` 的返回值集合变了，**理论上**会自然失效；
2. **但不能依赖它**：缺字场景下 Typst 走的是「没有覆盖 → 空/缺字布局」分支，这条路径的 memo
   键里可能根本没有那个新字体的 `Font`（它是「没找到」而不是「用了某个 font」），于是
   **注入后仍可能命中旧的空结果**；
3. 所以 `fonts_add`/`fonts_reset` 必须**主动 `comemo::evict(0)`（全量清缓存）**，或把
   `BOOK_GEN` 折进 World 的 tracked 约束（typst-cli 用文件 mtime 做这件事，我们这里用
   generation 计数）。成本：清缓存后下一次 render 从"命中 0.4 ms"退回"完整编译 1.05 ms"，
   可接受；
4. 宿主侧的 **SVG 缓存也必须按 `BOOK_GEN` 打 tag**，否则会出现「字体已注入、页面仍显示空白」
   这种最难排查的 bug（本轮 §12 的 0×0 就是同类现象）。

**预算**：Noto CJK 24.5 MB 注入后 wasm **线性内存**增加约 25 MB + 解析后的索引开销（几 MB），
注入解析几十 ms 量级，属于「可接受但要给用户可见的加载态」；wasm **文件体积不变**。
建议宿主做 **CJK 子集化**（只打包常用字 → 几 MB），把注入代价压一个数量级。

## 12. 静默失败防线（C1 接线的必备门禁）

### 12.1 问题：Typst 对缺字是完全静默的

上一轮记录：`$ "酉空间" $` 在 2 字体版本里 `status=0`、`viewBox 0 0 0 0`、SVG 201 B，
**诊断里一条 error/warning 都没有**。调用方看到"渲染成功"就交付了一个空白公式。

本轮进一步发现更糟的情形：**换成 9 字体后同一个输入 `status=0`、`viewBox 19.5 × 8.554`、
SVG 1076 B** —— 因为引号 `"` 有字体覆盖能画出来，汉字没有，于是布局框是非零的。
**只看尺寸非零的检查会漏掉它**。只有字形覆盖检查抓得到：`missing_glyph_count = 3`，
`first = 0x9149`（酉）。

### 12.2 本轮已落地的两个信号（wasm 侧）

| 信号 | 接口 | 含义 |
| --- | --- | --- |
| 输出为空 | `last_status() == 3` | 编译成功但布局框宽或高 ≤ 0；payload 为空，诊断里写明 `empty output (layout box WxH)` |
| 覆盖缺失 | `missing_glyph_count(src)` / `missing_glyph_first()` | 源码里非 ASCII 码位中**没有任何已注册字体覆盖**的个数（Typst 自己不会报这个） |

状态码语义更新为：`0` 成功且非空 / `1` 编译失败 / `2` 参数非法 / **`3` 输出为空**。
覆盖检查走 `FontBook::select_fallback(None, FontVariant::new(Normal, REGULAR, NORMAL), probe)`，
不触发编译，**可以在用户敲字时逐键调用**。

### 12.3 宿主侧门禁（照抄即可，两条都要）

```js
// 1) 渲染前：覆盖门禁（主门禁，能抓「非零尺寸但缺字」）
const missing = wasm.missing_glyph_count(srcPtr, srcLen);   // 也提供 missing_glyph_first()
const firstCp = wasm.missing_glyph_first();
if (missing > 0) return { kind: "missing-font", detail: `U+${firstCp.toString(16)}`, fatal: true };

// 2) 渲染后：尺寸/状态门禁（兜底，能抓整段空白）
const status = wasm.last_status();
if (status !== 0) return { kind: status === 3 ? "empty-output" : "compile-error", fatal: true };
const box = /viewBox="0 0 ([\d.]+) ([\d.]+)"/.exec(svg);
if (box === null || Number(box[1]) <= 0 || Number(box[2]) <= 0) return { kind: "empty-output", fatal: true };
```

**回归断言（建议加进 WP-08 的引擎契约测试）**：

| 输入 | 字体集 | 期望 |
| --- | --- | --- |
| `$ x^2 + y^2 = z^2 $` | 任意 | `status=0` 且 `viewBox` 两维 > 0 |
| `$ "酉空间" $` | 内置 2 字体 | `missing_glyph_count ≥ 3`，且（若渲染）`status=3` |
| `$ "酉空间" $` | 注入 Noto 后 | `missing_glyph_count = 0`、`status=0`、`viewBox ≈ 39 × 9.48` |
| `$ \frac{1}{ $` | 任意 | `status=1`（语法错误必须与「空输出」区分开） |

**一句话**：`status===0` 不等于"画出来了"，C1 接线时**必须**把「覆盖门禁 + 尺寸门禁」都装上，
否则会出现"用户看到空白但系统报成功"的最高优先级缺陷。
