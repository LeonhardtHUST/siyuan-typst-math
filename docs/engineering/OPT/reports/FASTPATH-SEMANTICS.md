# OPT-FP-01 · 轻量 Typst fast path 的语义边界（FASTPATH-SEMANTICS）

| 项 | 值 |
| --- | --- |
| 任务 | `OPT-FP-01` · SA-03 Lightweight Typst Implementer |
| 仓库基线 | `siyuan-typst-plugin` @ `3acdf71`（`main`） |
| 日期 | 2026-12-07（Asia/Shanghai） |
| 写范围 | **仅** `src/renderer/fastpath/**`、`tests/renderer/fastpath/**`、本报告 |
| 契约来源 | [ARCHITECTURE-FREEZE](../ARCHITECTURE-FREEZE.md) §5（契约 A）、§7（契约 C）、§10（状态机）；[HOST-SECURITY-AUDIT](../audit/HOST-SECURITY-AUDIT.md) NM-01…NM-16 / INV-01…INV-12 |
| 是否接线 | **未接线**（见 §11）。`src/index.ts`、`src/renderer/{scheduler,cache,compile-scheduler-adapter,svg-sanitizer,render-preview}.ts`、`src/features/engine/matrix.ts`、`package.json`、`bun.lock`、既有测试**一行未改** |

---

## 1. 交付物

| 文件 | 内容 | 契约锚点 |
| --- | --- | --- |
| `src/renderer/fastpath/types.ts` | `MathFastPathId` / `MathOutputKind` / `MathFastPathWarning` / `MathFastPathDiagnostic` / `MathFastPathOutcome` / `RenderQuickMathOptions` / `LightMathBackend` | §5 逐字段一致 |
| `src/renderer/fastpath/classify.ts` | `classifySource()`：静态预筛（plain / uncertain / unsupported），跳过注释、字符串、raw 文本 | F-3 第一段、AC-22 |
| `src/renderer/fastpath/typlet-backend.ts` | `createTypletBackend()`：同步、不抛、异常收敛、warnings 保留、依赖注入 | F-1/F-2/F-6、§10 |
| `src/renderer/fastpath/mathml-sanitizer.ts` | `sanitizeMathMlFragment()` + `assertMathMlSafeText()` + `MathMlSanitizeError` + 白名单/预算常量 | §7、NM-01…NM-16（13/14/15/16 属挂载/导出路径，见 §9.3） |
| `src/renderer/fastpath/index.ts` | 统一导出、`createLightMathBackend()`、`describeFastPathIdentity()` | §5 工厂、§9 键身份 |
| `tests/renderer/fastpath/classify.test.mjs` | 17 例：三类判定 + 注释/字符串/raw 不误判 + 版本偏斜钉死 | — |
| `tests/renderer/fastpath/typlet-backend.test.mjs` | 27 例：stub 段 17 例（四分类映射 / warnings / load 失败 / 不抛）+ conformance 段 10 例（真实模块） | — |
| `tests/renderer/fastpath/mathml-sanitizer.test.mjs` | 27 例：无 DOM 16 例 + DOM 段 11 例（Node 无 `document` 时 skip 并打印原因） | NM-01…NM-12 |
| `tests/renderer/fastpath/mathml-sanitizer.browser-verify.mjs` | 真 headless Chromium 验证脚本（非 `node --test` 用例），把 skip 掉的 DOM 段变成真机证据 | NM-01…NM-13 + MathML 排版测量 |
| 本报告 | 语义边界 / 四分类判据 / 版本偏斜清单 / 失败边界 / 未接线声明 | — |
| `docs/engineering/OPT/reports/FASTPATH-VERIFY-BROWSER.log` | 真 headless Chromium 验证的原始输出（含退出码） | — |

---

## 2. 本轮新增实测证据（可复跑）

命令与产物：

```text
# 真实模块 conformance（唯一允许读取 tmp 的地方，只读）
TYPST_FASTPATH_TYPLET=tmp/opt-research/unpacked/typlet-0.2.0/package \
  node --test "tests/renderer/fastpath/**/*.test.mjs"

# 真浏览器验证（esbuild 打包 + headless Chromium 158）
TYPST_FASTPATH_TYPLET=tmp/opt-research/unpacked/typlet-0.2.0/package \
  node tests/renderer/fastpath/mathml-sanitizer.browser-verify.mjs
```

### 2.1 Typlet 0.2.0 的真实输出形状

- 输出**总是**包一层 HTML：inline `<span class="typlet">…</span>`，display `<span class="typlet-display"><span class="typlet">…</span></span>`；
- `<math>` 元素**不带** `xmlns` 声明（如 `<math><semantics>…`），命名空间由浏览器 HTML 解析器的 foreign-content 规则给出；
- 元素闭集（实测 27 个表达式）：`annotation math menclose mfrac mi mn mo mover mroot mrow mspace msqrt msubsup msup mtable mtd mtext mtr munder semantics` + 包装 `span`；
- 属性闭集：`accent accentunder class encoding form linethickness lspace mathvariant notation rspace stretchy style width`。
  → 除包装 `span`/`class` 与 `style`（实测仅 `overbrace`）外，全部落在 §7 白名单内，净化**不会**静默丢内容（conformance 用例钉死）。

### 2.2 转义行为（安全相关）

| 位置 | `<` | `>` | `&` | `"` |
| --- | --- | --- | --- | --- |
| 文本节点 | `&lt;` | **不转义** | `&amp;` | **不转义** |
| 属性值 | 转义 | 转义 | 转义 | 转义 |

结论：原始 `<` 不可能出现在文本里（因此 `assertMathMlSafeText` 的标记扫描不会漏判），但 `>`/`"` 会以原文出现在**文本节点**中。净化器不依赖解析器的转义行为：输出全部由白名单重建并统一转义 `<>&"'`。

### 2.3 报警/告警的真实样本

| 源文 | Typlet 结果 | 分类（本实现） |
| --- | --- | --- |
| `#for i in range(3) [#i]` | `TypletError(kind:"unsupported", "does not support loops", span 1–23)` | `needs-full-compiler/unsupported` |
| `x^` | `TypletError(kind:"syntax", "expected expression")` | `needs-full-compiler/invalid` |
| `#set text(size: 1em)` | `TypletError(kind:"eval", "set is only allowed directly in code and content blocks")` | `needs-full-compiler/uncertain`（通常被静态预筛成 `unsupported` 提前拦掉） |
| `#link("https://example.com")[a]` | 渲染成功 + `warning{kind:"other", "Typlet left out a link to …"}` | `rendered` + 告警 `kind:"mathml-fallback"`（原始 kind 保留在 message） |
| `overbrace(x)` | 渲染成功，但输出含 `<mi style="math-shift: normal">` | `rendered`，**但净化 profile 拒绝 `style`** → 该构造必须走完整编译器（见 §8.1） |
| `underbrace(x)` | 渲染成功，输出为 `<munder accentunder="true">`，**不含** `style` | `rendered`，可通过 profile |
| `scr(L)` / `cal(L)` / `frak(g)` | 渲染成功（无告警） | `uncertain`（版本偏斜，见 §6） |
| `sect(x)` | `TypletError(kind:"eval", "unknown variable: sect")` | `uncertain`（无法确认目标版本语义） |

### 2.4 性能（本实现封装后的实测，Node v26.13.1，函数级）

200 次/式，模块已加载：

| 式子 | ms/op | MathML 字节 |
| --- | ---: | ---: |
| `scr(L)` | 0.098 | 141 |
| `mat(1,2,3;4,5,6;7,8,9)` | 0.275 | 414 |
| `sum_(i=1)^n i` | 0.342 | 288 |
| `mat(1,2;3,4)` | 0.404 | 288 |
| `(a+b)/2` | 0.497 | 227 |
| `x^2` | 0.608 | 159 |
| `integral_0^infinity e^(-x^2) dif x = sqrt(pi)/2` | 0.611 | 485 |

与架构冻结 §3.2 的 0.31–2.61 ms 同量级（本次数字更低是因为机器状态与样本不同）；封装层（outcome 构造 + warnings 映射）没有可测量开销。这是**函数级**数字，不是宿主端到端（G3 仍为 unsuitable）。

---

## 3. 可正确实现的 Typst 语义（轻量路径可承接）

判据：Typlet 自述支持面 + 本轮实测 + 不能落在 0.13.1↔0.15.1 版本偏斜里。

| 语义类 | 例（全部实测 `rendered`、无告警） |
| --- | --- |
| 基本算术与关系 | `x^2 + y^2 = z^2`、`x^2`、`(a+b)/2` |
| 上下标 / 上下叠 | `x_i^2`、`sum_(i=1)^n i`、`lim_(x -> oo)` 类 |
| 分式 / 根式 | `(a+b)/2`、`sqrt(x)`、`root(3, y)` |
| 矩阵 / 分段 | `mat(1,2;3,4)`、`mat(1,2,3;4,5,6;7,8,9)`、`cases(...)` |
| 大型算子 | `integral_0^infinity e^(-x^2) dif x = sqrt(pi)/2`、`product`、`union` 等 |
| 重音 / 上划线 | `hat(x)`、`dot(x)`、`tilde(x)`、`overline(x)`、`underline(x)`（MathML 侧走 `mover/munder/menclose`，**不产生告警**） |
| 文本与样式 | `text("hi")`、`upright(A)`、`italic(A)`、`bold(A)`、`u("x")` |
| 定界符 | `lr(( a + b ))`、`abs(x)`、`norm(x)`、`floor(x)`、`ceil(x)`、`round(x)` |
| 组合 | `binom(n,k)`、`vec(1,2,3)`、`cancel(x)`、`overline(x)` |
| 白名单内 `#` 插值 | `#text(...)`、`#frac(...)`、`#mat(...)`、`#sqrt(...)`（`classifySource` 判 `plain`） |
| CJK | `text("中文")` 可渲染（MathML 路径**不**产生 `approximation` 告警；HTML 路径才有） |

> 注意：所有「可承接」的结论都只在 **fast path 自己的输出**上成立。同一 `.typ` 源文在完整 Worker（Typst 0.13.1 + 模板 + 字体栈）下的排版结果**未做等价性验证**（G2 的 typst 侧不在本任务范围）。

---

## 4. 必须交给完整编译器（确定性 unsupported）

`classifySource` 的第一组规则，理由逐条可查（`classify.ts` 的 `unsupportedRules`）：

| 构造 | 判定理由（实测依据） |
| --- | --- |
| `#for` / `#while` | Typlet 自述不支持循环：`TypletError(kind:"unsupported", "does not support loops")` |
| `#show` | 规则改写内容流；Typlet 在公式内报 `eval` |
| `#set` | 需要文档级样式链；Typlet 在公式内报 `eval` |
| `#let` | 契约 F-3 明确列为本段 unsupported；定义改变后续语义 |
| `#context` / `context(` | Typlet 报 `does not support context expressions` |
| `#import` / `#include` | Typlet 报 `does not support imports and includes` |
| `counter(` / `state(` | 文档状态，Typlet 报 `does not support counter/state` |
| `read(` / `image(` | IO / 外部资源，Typlet 明确拒绝 |
| `query(` / `regex(` / `cbor(` / `plugin(` / `sys.` / `here()` | Typlet 明确拒绝（逐个实测） |

---

## 5. 四分类判据（§10 状态机的落地实现）

### 5.1 outcome 的产生条件

| outcome | 产生条件 | 调用方动作 |
| --- | --- | --- |
| `rendered`（`warnings` 为空） | 静态预筛 `plain` 且后端成功且无告警 | 唯一的「干净成功」；可进成功缓存（接线后按 INV-06） |
| `rendered`（`warnings` 非空） | 后端成功但 Typlet 报了告警（如链接被丢弃、CJK approximation、符号改名） | **独立输出类别**，不得与无告警结果共用缓存键（F-2 / W-3） |
| `needs-full-compiler/unsupported` | 静态预筛 `unsupported`，或后端抛 `kind:"unsupported"`，或 `kind:"limit"`（Typlet 自身预算上限） | 走完整 Worker（预期路径） |
| `needs-full-compiler/invalid` | 后端抛 `kind:"syntax"`，或源文不是字符串 | 走完整 Worker，由它产出**权威**诊断 |
| `needs-full-compiler/uncertain` | 静态预筛 `uncertain`，或后端抛 `kind:"eval"` | 走完整 Worker（Typlet 可能只是语义缺口，不能替它判 invalid） |
| `needs-full-compiler/unavailable` | `preload()` 尚未完成 / 加载失败 / 模块无渲染入口 | 走完整 Worker（F-6） |
| `failed/runtime` | 非 Typlet 异常、非对象/空 markup、`AbortSignal` 已中止 | 走完整 Worker **并单独计数**（轻量后端缺陷信号） |

### 5.2 静态预筛 → 后端 的两段式组合方式（供接线任务照抄）

```ts
const classification = classifySource(source);
if (classification.kind !== "plain") {
  // unsupported / uncertain 一律不调用轻量后端（F-3）
  return fullCompiler(classification.kind, classification.reason);
}
const outcome = backend.render(source, { displayMode });
// outcome 若是 needs-full-compiler / failed，再走完整编译器；rendered 走 MathML 提交
```

### 5.3 `strict:false` 与 warnings 的获取方式（实测澄清）

- `RenderOptions` **没有** `warnings` 字段；`renderToString` 只能返回 markup，warnings 只在 `renderToResult(...).warnings`。
- 因此后端优先调 `renderToResult`，并已实测 `renderToResult(...).markup === renderToString(...)`（conformance 用例逐字节断言）。
- `strict:false` 不是 `Strictness`（`"ignore"|"warn"|"error"`）的合法值，但 Typlet 内部是 `const mode = options.strict ?? "warn"`，`false` 既不 `throw` 也不 `console.warn`，效果等同 `"ignore"` —— 这是「保留 warnings 且不污染宿主 console」的唯一稳妥写法。

---

## 6. 版本偏斜清单（uncertain 的判定依据）

**事实（逐符号门禁，见 [TYPST-0131-SYNTAX-GATE](../bench/TYPST-0131-SYNTAX-GATE.md)）**：生产完整编译器的 Typst 核心是 **0.13.1**；Typlet 0.2.0 自述 reproduces **Typst 0.15.1**。12 例单符号实测结果：**只有 `scr(L)` 被 0.13.1 拒绝**（`unknown variable: scr`），`cal(L)`、`frak(g)`、`bb(R)`、`sect`、`angle.l`、`dot`、`arrow(v)`、`mat`、`cases`、`#let`、`#for` **均被接受**；而 Typlet 对这些全部渲染成功。

> 纠正（独立审查 F-02）：先前把 `cal(`/`frak(` 也写成"0.13.1 编译失败"是**错的**——那三个符号一起测时整条式子因 `scr` 失败，不能外推到其它符号。只有 `scr` 属于"Typlet 接受 / 编译器拒绝"的危险方向。

`classifySource` 因此把下列构造判为 `uncertain`（绝不 `rendered` 抢先成功）：

| 构造 | 判定 | 理由 |
| --- | --- | --- |
| `scr(` | uncertain | **实测 Typlet 成功 / 0.13.1 拒绝**（唯一确认的危险方向） |
| `cal(` `frak(` `sect(` | uncertain | 0.13.1 **接受**；保留 uncertain 的理由是**语义/排版对齐风险**（字形与尺寸未逐符号对齐），不是编译器会拒绝 |
| `#sym.` 及任何 `#<标识符>` 不在稳定白名单 | uncertain | 符号库在两个版本间有增删，无法逐符号确认；`#sym.arrow.r` 因此落到完整编译器 |
| `#(` / `#[` / `#{` | uncertain | 任意代码/内容块插值，静态不可判定 |
| `ref(` `cite(` `label(` `outline(` `bibliography(` `footnote(` | uncertain | 文档级能力，依赖整篇文档 |

> 设计取舍：白名单只放**结构型数学函数**（`text/frac/sqrt/mat/vec/binom/abs/...`），其余 `#` 插值一律升级。代价是覆盖率（常见写法 `#sym.arrow.r` 会回退），收益是「绝不抢先呈现成功」。是否放宽由 Lead 决定 —— 放宽前需要 0.13.1 的符号表快照做逐符号比对。
>
> 反向风险（**残余、未关闭**）：Typlet 的宽容度也可能高于 0.13.1 却不落在上面清单里。实测样本：`sum_(i=1`（未闭合定界符）在 Typlet 里**成功产出 markup**；0.13.1 侧是否同样接受**未验证**。这类「静默差异」只能靠 OPT-B01 的失败语料逐个对齐，静态规则无法穷举。

---

## 7. 失败边界（实测）

| 输入 | 结果 | 说明 |
| --- | --- | --- |
| `x^` | `needs-full-compiler/invalid` | Typlet `syntax`，完整编译器出权威诊断 |
| `#for i in range(3) [#i]` | `unsupported` | 不调用后端（预筛先拦） |
| `a + "` | `invalid` | `unclosed string` |
| `sum_(i=1` | **`rendered`** | ⚠ 未闭合定界符被 Typlet 接受；0.13.1 侧未验证（见 §6 反向风险） |
| `#link("…")[a]` | `rendered` + 1 条告警 | 链接被丢弃，正文保留；告警 `mathml-fallback`（原始 kind `other`） |
| 空串 | `rendered`，markup 为 `<math><semantics><mrow></mrow><annotation …></annotation></semantics></math>` | 语义上等于空公式，由调用方决定是否接受（建议接线时按空公式直接拒绝，避免空 MathML 进缓存） |
| `overbrace(x)` | `rendered`，但 **profile 拒绝**其 `style` 输出 | 该类必须走完整编译器，不做「清洗后显示」 |

---

## 8. 净化 profile（契约 C）落地

### 8.1 白名单与拒绝面

- 元素闭集 23 个（与 §7 逐项一致，`mathMlAllowedElements`）；属性闭集 36 个 presentation 属性（`mathMlAllowedAttributes`），**不含** `style`/`id`/`name`/`class`/`href`/`xlink:*`/`on*`；`encoding` 仅在 `annotation` 上、仅 `application/x-typst` 与 `application/x-tex`。
- 预检（无 DOM）整份拒绝：`<!DOCTYPE`/`<!ENTITY`/CDATA/`<?`、`<script`/`<style`/`<iframe`/`<object`/`<embed`/`<foreignObject`/`<annotation-xml`/`<maction`/`<svg`/`<template` 等、`on\w+=`、`href=`/`xlink:*`/`src=`/`style=`/`id=`/`name=`、`javascript:`、属性值里的 `url(`/`var(`。
- 预算：输入 256,000 字符 / 10,000 节点 / 深度 80 / 单元素 32 属性 / 属性值 256 字符 / 输出 1,048,576 字符，超限 `MathMlSanitizeError`（`code` 稳定，测试按 `code` 断言）。
- 输出为**重建**结果：元素名来自闭集、属性名来自闭集、文本与值统一转义；序列化后再解析复检（NM-12）。
- `annotation` 只允许纯文本；含元素则整棵丢弃并计数（NM-07）。`semantics` 只保留第一个 presentation 子节点 + 允许的 annotation（NM-08）。
- 独立、版本化的信任标记常量：`data-typst-mathml-sanitize` + `fastpath-mathml-v1`（NM-14），**未**复用 SVG 的 `data-typst-sanitized`。

### 8.2 与审计 NM-06（必须 XML 解析）的**有意偏离**

审计 §3.3 要求新 profile「必须用 XML 解析 + createElementNS 重建」。本实现用**惰性 `template`（HTML 解析）**，理由：

1. Typlet 输出带 HTML 外层包装，且 `<math>` 无 `xmlns` → 纯 XML 解析会把 `math` 放进 null 命名空间，导致 NM-01 直接误杀（不是安全失败，是功能失败）；
2. 安全性质不依赖解析器类型：输出是**重建**的（白名单闭集 + 全转义）+ 序列化后再解析复检（NM-12）—— 比「依赖 XML 解析器」更强；
3. NM-06 的具体断言（`<math><mtext><style>` 不产生 HTML `<style>` 残留）在预检阶段就整份拒绝，已落测。

**残余风险**：HTML 解析器在 foreign content 里遇到 HTML breakout 元素（`<b>`/`<i>`/`<custom>` 等）会**提前结束 math 子树**，其后内容被丢弃且**不计数**（已用 headless Chromium 实测确认：输出仍是单 `math` 根、含 `<b>` 的兄弟内容不出现）。方向是 fail-closed，但属于「部分渲染」。合法 Typlet 输出不含这类元素，故只在「畸形上游输出」时出现。

### 8.3 验证边界（诚实标注）

| 项 | 状态 |
| --- | --- |
| 无 DOM 预检（`assertMathMlSafeText` 正/负例、错误码、预算） | **Node 单测通过**（16 例） |
| DOM 段（NM-01/02/03/06/07/08/11/12 + 文本转义） | `node --test` 里 **skip 并打印原因**（无 `document`，不伪造 DOM） |
| 真浏览器复验 | **已做**：`mathml-sanitizer.browser-verify.mjs` → esbuild 打包 + headless Chromium **158.0.8127.88**，19 个浏览器内用例 + 排版断言 **PASS** |
| MathML 在本机 Chromium 的排版 | **已测（仅本机版本）**：`<math>` 被识别为原生 `MathMLElement`，命名空间正确；inline 样本 `hostHeight=18px`、`miWidth=9.15625px`、`miHeight=7px`；经 `importNode` 挂载（NM-13）后测量 |
| SiYuan 宿主（Electron 3.8.12 / patched Web 3.8.10）内的 MathML 排版 | **未测**（SA-06 U-05/U-06 仍未关闭；本机只有 Chromium 158，非目标地板版本） |
| shadow root 内排版与几何 | **未测**（属挂载路径，本任务不接线） |

---

## 9. 已知限制

1. **覆盖率取舍**：`#sym.*`、任何白名单外的 `#ident` 插值都判 `uncertain` → 回退完整编译器。好处是绝不抢先成功，代价是 fast path 命中率下降。
2. **静默语义差异**：Typlet 可能接受 0.13.1 拒绝/不同解释的构造（`sum_(i=1`、`#let a = 1` 都能渲染）。静态预筛无法穷举，只能靠 B01 失败语料对齐。
3. **HTML breakout 元素导致静默截断**（§8.2 残余风险）。
4. **`overbrace` 无法走 fast path**：实测 Typlet 输出含内联 `style`（`math-shift`），profile 拒绝 → 必须完整编译器；`underbrace` 实测走 `munder accentunder`，不受影响。
5. **净化未接线**：`sanitizeMathMlFragment` 的返回值（`{ markup, stats }`）目前没有挂载消费者；`importNode` 挂载、shadow root、信任标记、克隆复位（NM-13/14/15）都属 W-5/W-6 的后续任务。
6. **未引入 Typlet 依赖**：`package.json` / `bun.lock` 未改（属公共契约变更，需用户确认；架构冻结 §12 未决项 1）。默认 loader 走运行期 `import("typlet/mathml")`，模块不存在时只收敛为 `unavailable`；conformance 段用 `TYPST_FASTPATH_TYPLET` 注入解包副本。
7. **`RenderQuickMathOptions.macros`** 未使用（契约里本就是「保留位」，Typst 无 TeX 宏语义）。
8. **告警 kind 是三值封闭集**：Typlet 的 `deprecation` 映射到 `unsupported-symbol`、`other/未知` 映射到 `mathml-fallback`，原始 kind 一律保留在 message 前缀 `[typlet:<kind>]`，信息不丢但类型上无法 1:1。
9. **`AbortSignal` 中止** → `failed/runtime`（契约未规定该分支；选择「不产出结果、不伪装成功」）。

---

## 10. 验收命令与结果（真实运行）

```text
$ node --test "tests/renderer/fastpath/**/*.test.mjs"
ℹ tests 71
ℹ pass 50
ℹ fail 0
ℹ skipped 21        # 10 conformance（真实模块未 vendored，已打印原因）+ 11 DOM（仅浏览器可验，已打印原因）
EXIT 0
```

```text
$ TYPST_FASTPATH_TYPLET=tmp/opt-research/unpacked/typlet-0.2.0/package \
    node --test "tests/renderer/fastpath/**/*.test.mjs"
[typlet conformance] real module loaded via env:TYPST_FASTPATH_TYPLET → …/dist/mathml.js, version=0.2.0
ℹ tests 71
ℹ pass 60
ℹ fail 0
ℹ skipped 11        # 仅 DOM 段（Node 无 document）
EXIT 0
```

```text
$ TYPST_FASTPATH_TYPLET=tmp/opt-research/unpacked/typlet-0.2.0/package \
    node tests/renderer/fastpath/mathml-sanitizer.browser-verify.mjs
[browser-verify] real typlet module loaded (version 0.2.0), 3 samples
[browser-verify] UA: Mozilla/5.0 … HeadlessChrome/158.0.0.0 …
[browser-verify] MathMLElement available: true
[browser-verify] ✔ NM-01/typlet-like … ✔ NM-13/importNode-layout ✔ escape/text ✔ preflight/negative
[browser-verify] MathML layout: {"hostWidth":764,"hostHeight":18,"mathTagName":"math","mathNamespace":"http://www.w3.org/1998/Math/MathML","mathIsNativeMathMLElement":true,"miWidth":9.15625,"miHeight":7,"childElementCount":1}
[browser-verify] PASS — 19 个浏览器内用例与 layout 断言 全部通过
EXIT 0

# 无环境变量时的 baked-sample 模式：PASS — 17 个浏览器内用例与 layout 断言 全部通过，EXIT 0
# 原始输出留档：docs/engineering/OPT/reports/FASTPATH-VERIFY-BROWSER.log
```

```text
$ npx tsc --noEmit -p tsconfig.json
EXIT 0

$ node --test "tests/**/*.test.mjs"      # 全仓回归（含 71 条新增）
ℹ tests 2478
ℹ pass 2456
ℹ fail 0
ℹ skipped 22
EXIT 0
```

> 口径说明：任务书给的既有用例基线是 2376；本次全仓实际收集 2478，其中 71 条为本任务新增，即既有 2407 条 —— 与 2376 的差异来自任务书基线后的仓库演进或计数口径，**不是**本任务造成（本任务只新增文件，未改既有测试）。

---

## 11. 「本模块未接线」的明确声明

本交付是**纯模块 + 纯函数**，用户可见行为**没有任何变化**：

- `src/index.ts` 的 `RenderMode` / `resolve_typst` / `createRenderKey` / `TypstCompileResult` 一行未改（D5、§4）；
- 没有新增 `backend`/`output` 键维度，没有 bump `compileContextKeyVersion`（AC-02/AC-03 仍待做）；
- 没有新提交函数，没有 `importNode` 挂载，没有 shadow root 变更（AC-07、W-5 待做）；
- 未加显式开关，`katex-first` + 完整 Worker 仍是默认（W-6）；
- 没有对外暴露任何开关、没有改动 CSS 可见性判定。

接线前必须先完成：`AC-01`…`AC-05`（backend identity 贯通、结果 tagged union、键版本 bump、净化 profile 落测已在本次完成一部分）、`W-1`…`W-6`；以及本报告的 §6 反向风险与 §8.2 偏离的 Lead 裁定。

---

## 12. 与冻结契约的偏离 / 需要 Lead 记录的澄清

| # | 契约原文 | 实现实际 | 性质 |
| --- | --- | --- | --- |
| D-1 | 「输出 markup 为 `renderToString(source, {displayMode, output, strict:false, warnings})`」 | `warnings` 不是 `RenderOptions` 的字段；改用 `renderToResult(...).markup`（**已实测与 `renderToString` 逐字节相等**）并取 `.warnings` | 接口事实纠正，语义等价 |
| D-2 | 审计 NM-06「必须 XML 解析」 | 用惰性 `template`（HTML 解析）+ 重建 + 序列化后复检 | **有意偏离**，理由与残余风险见 §8.2，请裁定 |
| D-3 | `MathFastPathWarning.kind` 三值封闭 | Typlet 四个 kind（+ 未知）；映射表见 §9.8，原始 kind 保留在 message | 契约优先，信息不丢 |
| D-4 | §7 未固定净化函数返回类型 | `sanitizeMathMlFragment` 返回 `{ markup, profileVersion, elements, textNodes, removedElements, removedAttributes, maxDepth }` | 契约未定义，属实现选择 |
| D-5 | §7「拒绝 style」 | 预检整份拒绝含 `style` 的输入 → 实测 `overbrace(x)` 的 Typlet 输出无法通过（`underbrace(x)` 不含 style，可通过） | 契约执行后果，需在接线时判「回退」是否可接受 |
| D-6 | §10 未规定 `AbortSignal` 中止语义 | 中止 → `failed/runtime` | 实现选择 |
| D-7 | §10 只写「otherwise → 完整 Worker + runtime」 | 细化为 `limit → unsupported`、`eval → uncertain`（`syntax → invalid`），只有非 Typlet 异常才 `failed/runtime` | 更精确的记账，语义方向一致 |

---

## 13. 下一步（不属于本任务）

1. Lead 裁定 D-2（HTML 解析偏离）与 D-5（`style` 构造回退）。
2. 用 0.13.1 的符号表/失败语料快照校准 `#sym.*` 白名单，回收 fast path 覆盖率（并验证 `sum_(i=1` 这类宽容差异）。
3. `OPT-INT-01`：按 §9 W-1…W-6 接线；接线时把 `rendered+warnings` 做成独立缓存维度（F-2/W-3），并在提交前校验 `isCurrent()` / `generation`（INV-07/INV-02）。
4. 真机（Electron 3.8.12 / patched Web 3.8.10）跑 MathML 排版与 shadow root 几何探针，关闭 SA-06 U-05/U-06。
5. 依赖决策：是否把 `typlet@0.2.0` 纳入 `package.json` + `bun.lock` + `sbom.json` + `CREDITS` + `check-release` 许可数组（AC-17…AC-20）。
