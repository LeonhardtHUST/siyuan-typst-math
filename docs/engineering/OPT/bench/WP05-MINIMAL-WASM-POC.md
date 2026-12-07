# WP-05 — 原生 Typst + typst-svg 最小 WASM PoC（C1 路线）

**结论先行**：C1 路线（不引 typst.ts、不用 wasm-bindgen，直接把 `typst 0.13.1` + `typst-svg 0.13.1`
编成裸 C ABI 的 wasm）**跑得通**，4 条纯数学公式的 SVG 几何与生产 typst.ts 路径的差值全部
**< 2.9 %**（判据 < 5 %）。代价是体积：**raw 15.86 MB / gzip-9 6.42 MB / brotli-11 5.01 MB**，
其中 **1.21 MB(gzip) 是内嵌字体**。两个必须记住的硬约束：**CJK 必须外挂字体**（内嵌 24.5 MB 的
Noto CJK 不可接受，且缺字时 Typst **不报诊断**，只输出 0×0），以及 **`typst` crate 没有任何
feature 开关可以裁剪子系统**（`default-features = false` 是 no-op，实测证据见下）。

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
