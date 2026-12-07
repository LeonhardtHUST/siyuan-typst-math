# 架构：单一语义权威 + 可插拔渲染后端（Single Semantic Authority + Pluggable Rendering Backend）

> 状态：**草案**（随 WP-08 定稿一起冻结）。来源：[DECISION-20261207](DECISION-20261207-ENGINE-ROADMAP.md) R7。
> 目的：把"C1 原生 Typst WASM / C2 Typlet Layout→SVG / 现有 typst.ts / D1 的 Typlet MathML"收敛到**一套**可替换、可验证的后端契约，避免每来一个引擎就长出一套并行管线。

## 1. 语义权威（唯一）

**只有完整 Typst 编译器拥有最终语义解释权。** 具体含义：

1. 存储与编辑永远用用户源文（原生公式节点、不改写、不补 preamble）。
2. 后端只能**拒绝**（ escalate）或**呈现**，不能改写语义；任何"看起来能渲染"都不等于"语义正确"。
3. 三个判定输入必须由权威侧给出，不得由后端自证：
   - **语法接受性**：后端接受的构造必须也在生产编译器上被接受（否则 `scr` 类偏斜 → 静默差异）。当前实现：`classifySource` + `TYPST-0131-SYNTAX-GATE` + `SYMBOL-SKEW` 自动审计。
   - **字体覆盖**：输出的字形必须来自本次实际装入的字体集合（否则缺字但"成功"）。
   - **版本一致性**：后端的目标 Typst 版本与生产 pin 的偏斜必须可机器校验（`opt-symbol-skew.mjs`），Typlet 升级后必须重跑。
4. **失败必须可见**：空输出 / 0×0 viewBox / 空 `<g/>` 一律视为失败（C1 的 PoC 已实测会静默返回 `status=0` + 0×0 空 SVG）。渲染后必须做**输出尺寸自检**，不允许把"没有内容"当成"渲染成功"。

## 2. 后端契约（最小集合）

一个后端要实现/声明：

| 项 | 说明 |
|---|---|
| `id` / `version` | 进缓存键身份（现有约定：`engineVersion` + `output`） |
| `outputKind` | `svg` \| `mathml`；**SVG 优先**，因为能与现有净化/布局/导出管线复用 |
| `capabilities` | 能正确解释的构造集合（`math` 子集 / `#` 代码 / 文档级 / 包） |
| `render(source, opts)` | **同步、绝不抛**；错误收敛为三态（`rendered` / `needs-authority` / `failed`） |
| `identity()` | 纯数据，用于缓存键；不得读运行时状态 |
| `warmup()` | 可选，按需加载 WASM/模块 |

**硬规则**
- 后端**不碰 DOM**、不写全局、不改宿主 KaTeX、不用 `blob:`/`eval`。
- 后端失败**不写成功缓存**；`rendered`+警告与干净成功分属不同键维度。
- 一切提交前必须复核 `request.isCurrent()` 与调度代际（沿用现有 gate 语义）。

## 3. 三条候选后端如何插进来

| 后端 | 输出 | 可复用现有管线？ | 语义权威关系 | 现状 |
|---|---|---|---|---|
| 现有 typst.ts（完整 Worker） | SVG | ✅ 全部 | **本身是权威** | 生产默认 |
| **C1 原生 Typst + typst-svg** | SVG | ✅ 全部（同一 `svg-sanitizer`/`lru_cache`/`block-presentation`） | 同 crate 版本 → **天然一致**；需版本对齐检查 | PoC 可运行（5.26 MB br11 / 60 ms / 1.06 ms） |
| **C2 Typlet Layout→SVG** | SVG（自包含 path） | ✅ 全部 | 移植实现 → 需符号/几何门禁 | PoC 结构成立（box 3/5、ink 待基标定） |
| D1 Typlet MathML（已接线，默认关） | MathML | ❌ 需独立净化/呈现/几何路径 | 同上，且**代价更高** | 保留为实验 |

**关键结构性结论**：**C1 与 C2 都输出 SVG**，因此它们可以走与今天完全相同的 `sanitizeSvg → lru_cache → mountSanitizedSvg → presentBlockMath` 通路——这是它们相对 MathML 通道的根本优势，也是为什么 D1（MathML）应停在实验档：它不是"更弱的引擎"，而是**接错了管线**。

## 4. 选择与回退状态机

```text
数学节点
  ├─ 既有引擎意图决议（不改）
  ├─ intent = tex → 宿主 KaTeX
  └─ intent = typst
       ├─ 权威前置：classify（unsupported/uncertain → 完整 Worker）
       ├─ 后端选择（按能力 + 成本，见 §5）
       ├─ 后端 render
       │    ├─ rendered + 通过输出尺寸自检 + 通过 SVG 净化 → 提交
       │    ├─ needs-authority（不支持/非法/不确定）→ 完整 Worker
       │    └─ failed（后端缺陷）→ 完整 Worker + 计数
       └─ 完整 Worker 也失败 → 诊断面板（权威诊断）
```

## 5. 选择策略（待 WP-08 定稿）

候选排序建议按"成本—一致性"权衡，而非单一指标：

1. **C2**：体积最小、无字体依赖、与 SVG 管线零摩擦 → 适合**绝大多数普通公式**（需要先过 CJK 与 ink 门禁）。
2. **C1**：语义最准、延迟最低、体积 5.26 MB br11 → 适合作为**权威的快速通道**，或 C2 判定为不支持时的降级目标。
3. **现有 typst.ts**：保留为**导出/PDF/文档级**与最终回退；按需懒加载。

> 注意不要"双 WASM 常驻"：C1 + typst.ts 同时加载会让首传回到 12 MB 量级。若采用 C1，必须让 typst.ts 只在导出/复杂文档时加载。

## 6. 缓存与身份

- 键维度沿用：`engineVersion`（含后端 id@version）、`output`、`assets`、`preset`、`theme`、`surface`。
- **字体身份必须按"本次实际装入集合"取摘要**（WP-02 已定位：现有 `fontDigest` 取全量 23 项，按需加载后会错误复用旧 SVG）。
- 失败与带警告成功不写成功缓存。

## 7. 门禁（任何后端进默认前必须全绿）

| 门禁 | 通过线 | 现有工具 |
|---|---|---|
| 语义 | 语料内零错误接受、零静默警告丢失 | `opt-bench-fidelity*`、`SYMBOL-SKEW` |
| 几何 | 宽高差 <5%、inline 基线 <0.5px | `opt-bench-fidelity-embasis` / `-inline` |
| 像素（可选升级） | ink 不匹配 <X%（口径待定，**当前不宣称**） | 同上（ink 列） |
| CJK | 含中文公式必须正确或明确回退 | `classify` + CJK 门禁 |
| 安全 | 现有 CSP/净化/预算不变 | `svg-sanitizer` 既有测试 |
| 性能 | 冷启动 p95 改善 ≥30%；轻量路径传输 <500 KB br | `opt-benchmark` / `opt-bench-fastpath` |
| 维护 | 版本偏斜可机器校验 | `opt-symbol-skew.mjs` |

## 8. 未决

1. C2 的 ink 基标定结果（进行中）——决定"像素级"是否可达。
2. C1 的同字体栈残差与 CJK 字体注入 ABI（进行中）——决定 C1 是否需改协议。
3. 是否允许"双后端并存"（C2 日常 + C1 兜底）带来的总字节上升。
