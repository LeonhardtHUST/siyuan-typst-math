# SA-07 · OPT-VER-01 独立集成审查报告（INDEPENDENT-REVIEW）

| 项 | 值 |
|---|---|
| 任务 | `OPT-VER-01` · SA-07 Independent Integration Reviewer（独立集成审查） |
| 仓库 | `siyuan-typst-plugin` · `/root/Projects/GitHub/siyuan-typst-plugin` |
| 候选基线 | HEAD `3acdf71c4da63e0a830a38610bef6c6aeacda4a8`（`main`）+ 工作树改动（见 §2） |
| 冻结哈希复验 | `src/features/engine/matrix.ts` = `08a25be2…137079` ✅、`tests/typst/worker-service.test.mjs` = `ed1e43ac…1898ca` ✅（与候选清单逐字符一致） |
| 审查窗口 | 2026-12-07 00:47:36 → 01:0x（Asia/Shanghai） |
| 审查性质 | **只读**。未修改生产代码/测试/既有文档；唯一写盘为本文件 + `tmp/opt-audit/`（`tmp` 已在 `.gitignore:13`） |
| 判断标准来源 | `ARCHITECTURE-FREEZE.md`（D1–D5、§5/§6/§7、§9 W-1…W-6、§10、§11、§12）、`HOST-SECURITY-AUDIT.md`（NM-01…NM-16、INV-01…INV-12、AC-01…AC-24）、`BENCH-BASELINE.md`、`TYPST-0131-SYNTAX-GATE.md`、`ENGINE-MATRIX.md`、`FASTPATH-SEMANTICS.md`、`TEMML-EVALUATION.md` |
| 证据等级 | 每条结论附 `file:line` 或实际命令/退出码。未复跑的一律标「未独立复跑」，不做推测性通过 |

---

## 0. 结论

**总判定：PASS（条件性 / 模块级）** —— 冻结范围内的**源码与测试**未发现阻断性缺陷：契约类型逐字段一致、不变量在源文级敌意输入下成立、净化 profile 在真实 Chromium 中独立复验为 fail-closed、未接线与零依赖改动为真、决策层无第二套系统。

三处必须前置处理（不阻断「未接线模块」交付，但阻断 `OPT-INT-01` 接线）：

1. **F-01** `render()` 在「后端抛出带 getter 陷阱/Proxy 的值」时**真的会抛**（F-1 字面违反，已复现）；
2. **F-02** `cal(`/`frak(` 的 `uncertain` **理由文本与项目自己的门禁数据矛盾**（门禁实测两者编译**成功**）；
3. **F-03** 契约 F-3 的后半句（「预筛不确定但后端成功，仍记 warnings」）**未实现**，且该偏离**未登记**进 `FASTPATH-SEMANTICS.md §12` 偏离表。

**审查期间候选已不再冻结（D-01）**：`scripts/test/opt-benchmark.mjs` 被改写、`docs/engineering/OPT/` 新增 2 个文件、`scripts/test/opt-bench-fastpath.mjs` 新增、`docs/engineering/EXECUTION_STATE.md` 被改写（共 5 处，均非本审查者所为，时间戳均在我建立基线之后）。因此**文档/harness 子集**无法作为「冻结产物」签收（标 `BLOCKED-SCOPE`）；**源码与测试子集**哈希前后一致（`SRC+TESTS IDENTICAL`），本判定对其有效。

### 逐门禁判定

| 门禁 | 内容（冻结 §11） | 判定 | 依据摘要 |
|---|---|---|---|
| **G1** Architecture | 模块职责/接口/fallback/缓存键/兼容规则明确 | **PASS** | §5/§6 类型逐字段一致（§4.1）；§8 规则 M-1…M-4 全部满足且无第二套决策（§4.5）；偏离 D-1…D-7 已登记 |
| **G2** Correctness | 语法/持久化/预览/导出/Worker 测试通过；`scr(L)` 双端签收 | **PASS（条件性）** | 全仓 2478/2456 pass/0 fail、`tsc` 0（§7）；`scr` 被正确升级（§4.2 F-3/M）；**条件项**：F-01（F-1 字面违反）、F-03（F-3 偏离未登记）；宿主/发布双端 `scr` 仍未签收（与 §11 自述一致） |
| **G3** Performance | 与实测宿主 HTML-only 基线比较的可重复数据 | **PASS（方法学）/ 宿主端到端 unsuitable** | `BENCH-BASELINE.md §3` 冷热定义自洽、函数级与端到端**未混表**（§4.6）；语法门禁独立复跑 `exit 0` 且数字逐项吻合；**未独立复跑** `opt-benchmark.mjs`（见 §8） |
| **G4** Security & Integration | CSP/净化/宿主生命周期/依赖许可/回归 | **PASS（条件性）** | 净化 8 组自建对抗构造全部 fail-closed（§4.3）；`tex-backends/**` 零 `window.katex` 写入/零 DOM/零全局（§4.3）；未接线/未引依赖为真（§4.4）；**条件项**：AC-05 的 NM-15 无测试、DOM 段在 `node --test` 中 skip（§4.3.4），真机仅 Chromium 158 非 Electron 地板（文档已如实标注） |

---

## 1. 一句话判定

> 这是一次**诚实度高于平均**的交付：未接线、未引依赖、把偏离与未测项都写在明面上，且净化器经我用**它自己测试里没有的**构造独立攻击后仍然 fail-closed。可签收为「模块级」，但**不得**据此宣称任何用户可见收益、不得跳过 F-01/F-02/F-03 直接接线。

---

## 2. 基线冻结与漂移

### 2.1 冻结哈希（审查开始，`00:47`）

```text
$ sha256sum src/features/engine/matrix.ts tests/typst/worker-service.test.mjs
08a25be278a995b2365f81065041be094e597c57752b3759ed31330332137079  src/features/engine/matrix.ts
ed1e43ac92c55759cd34b0e37de51cc67676f080298e1784886b12c3cd1898ca  tests/typst/worker-service.test.mjs
```

与候选清单 `08a25be2…`、`ed1e43ac…` 一致 ✅。`git status --porcelain` 起始 = 候选清单所列 14 项，逐项吻合。

### 2.2 D-01 审查期间的工作树漂移（**非本审查者行为**）

以「tracked + untracked」1358 文件 sha256 清单在 `00:47` 与 `01:04` 各取一次，`diff` 结果：

```text
> dac8c861…  docs/engineering/OPT/OPT-REPORT.md          (mtime 00:52:32, 新增)
> 3c65f93f…  docs/engineering/OPT/bench/BENCH-AFTER.md    (mtime 01:02:57, 新增)
> 7b7c9ae2…  scripts/test/opt-bench-fastpath.mjs          (mtime 01:01:14, 新增)
< 4d072425…  scripts/test/opt-benchmark.mjs               (mtime 00:50:37, ★被改写)
> c03d12a6…  scripts/test/opt-benchmark.mjs
```

**报告成稿后（`01:06:22`）又出现第 5 处漂移**（本文件成稿时补记）：

```text
 M docs/engineering/EXECUTION_STATE.md   (mtime 01:06:22, 已跟踪文件被改写, +20 行)
```

该改动是主执行把本轮 OPT 台账写入 `EXECUTION_STATE.md §0`（含 `OPT-VER-01 独立验收 ⏳ 进行中 → OPT/audit/INDEPENDENT-REVIEW.md`），并记录了 OPT-B02 的新数字与一条**重要自曝**：「显示保真度 A/B 为 **5/5 mismatch**（尺寸差 15%–36%、inline 基线不同、240px 窄列溢出），故**不进入默认路由**」。→ 该新增内容**不在**我的冻结审查范围内（我未独立复跑 `opt-bench-fastpath.mjs`），但它**与我本报告的结论方向一致**（未接线、不得宣称用户可见收益），且属正面诚实信号。

- **源码与测试零变化**：清单差异中**没有**任何 `src/**` 或 `tests/**` 条目；两个冻结哈希在审查结束时仍逐字节相同。→ 本报告对 `src/renderer/fastpath/**`、`src/renderer/tex-backends/**`、`src/features/engine/matrix.ts`、`tests/**` 的判定**不受漂移影响**。
- **文档/harness 子集变化**：`docs/engineering/OPT/**` 与 `scripts/test/opt-bench*` 属候选清单内产物，却在审查窗口内被第三方写入。→ 该子集**无法作为冻结产物签收**（`BLOCKED-SCOPE`）。其中 `OPT-REPORT.md` / `BENCH-AFTER.md` **不在本审查的冻结清单内**，本报告不对其结论负责（仅记录：`OPT-REPORT.md` 明确写「fast path ✅ 模块完成、**未接线**」，未见夸大，属正面信号）。
- 影响面：`docs/engineering/OPT/ARCHITECTURE-FREEZE.md`、`BENCH-BASELINE.md`、`TYPST-0131-SYNTAX-GATE.md`、`FASTPATH-SEMANTICS.md`、`TEMML-EVALUATION.md` 均**未**出现在差异中 → 本审查所依据的标准与证据文档确实被冻结 ✅。

---

## 3. 关键正面结论（先给结论，证据在下文）

1. `MathFastPathOutcome` 与 `TexBackendOutcome` **与冻结契约逐字段一致**，字面量集合完全封闭（§4.1）。
2. 真实 Typlet 0.2.0 下，**11 类敌意/畸形源文**（1MB、300KB、孤立代理项、NUL、未闭合定界符、空串、深嵌套、超大重复、bidi、emoji、abort）**全部收敛为 outcome，零抛出**（§4.2.1）。
3. 净化 profile 用「重建 + 序列化后复检」，我用 **8 组其测试未覆盖的构造**（实体编码 `url(`、实体编码 `javascript:`、重复属性、嵌套 `<math>`、HTML breakout、非根 `xmlns`、32 属性预算、`<mtext><div>`）独立攻击：**无一逃逸**（§4.3.2）。
4. `window.katex`/`globalThis.katex` 在 `tex-backends/**` **零写入**、DOM 写入面 **零命中**、无 `new Worker`/`blob:`/`eval`/`new Function`（§4.3.3）。
5. 未接线为**真**：`src/` 内除自身目录外**零引用**（`grep` 退出码 1）；`package.json`/`bun.lock` 相对 HEAD **零改动**（§4.4）。
6. 语法门禁**独立复跑**通过且与文档逐项吻合（12 例 / 11 接受 / 1 拒绝），`scr` 被 `unsafe`/`uncertain` 正确拦下，fast path **不会抢答 `scr`**（§4.6.2）。
7. 浏览器 DOM 段**独立复跑通过**：真实 HeadlessChrome/158 + 真实 Typlet 0.2.0，19 用例 + layout 断言 PASS，`exit 0`（§4.3.4）。

---

## 4. 逐条核验

### 4.1 契约一致性（审查项 1）

#### 4.1.1 `MathFastPathOutcome` 三态封闭

对照 `ARCHITECTURE-FREEZE.md:99-106` 与 `src/renderer/fastpath/types.ts:38-53`：

| 契约字段 | 实现 | 判定 |
|---|---|---|
| `rendered{backend,version,outputKind,markup,warnings}` | `types.ts:39-46` 同字段同 `readonly` | ✅ |
| `needs-full-compiler{reason,detail,diagnostics}` | `types.ts:47-52`；`reason` = `"unsupported"\|"invalid"\|"uncertain"\|"unavailable"` | ✅ 四值一致 |
| `failed{reason:"runtime",detail}` | `types.ts:53` 仅 `"runtime"` | ✅ 单值封闭 |
| `MathFastPathWarning.kind` | `types.ts:22` `"approximation"\|"mathml-fallback"\|"unsupported-symbol"` | ✅ |
| `MathFastPathDiagnostic.range` | `types.ts:30` `{start,end}\|null`，注释「不得编造」 | ✅ 且实现只从 Typlet `span` 取（`typlet-backend.ts:157-172`） |

**运行时事实上也封闭**：全仓新模块的 `kind:` 字面量统计 = `failed`×1 / `invalid`×4 / `needs-full-compiler`×1 / `rendered`×3 / `unavailable`×12 / `loaded`×6，**无越界字面量**；`reason:` 只出现 `runtime`、`unsupported` 与参数化 helper（`typlet-backend.ts:214-224`）。

#### 4.1.2 `TexBackendOutcome` 三态

`ARCHITECTURE-FREEZE.md:136-143` vs `src/renderer/tex-backends/types.ts:33-43`：`rendered{backend,version,output:"html"|"mathml",markup,diagnostics}` / `unavailable{backend,detail}` / `invalid{detail,diagnostics}` —— **逐字段一致** ✅。三态互斥且有强测试钉死（`tests/renderer/tex-backends/tex-backend-contract.test.mjs:63-81`：断言 `unavailable` 上**不存在** `markup`/`version`/`diagnostics` 键）。

#### 4.1.3 契约外的**必要**增补（不构成偏离）

`TexRenderOptions`、`TexBackend`、`TexBackendLoadState`、`TexMhchemSupport`、`TexBackendIdentity`（`tex-backends/types.ts:58-121`）在 §6 中**未冻结**，属实现选择，且 `TexDiagnostic = MathFastPathDiagnostic` 复用契约 A 形状 —— 与 §6「`diagnostics: readonly MathFastPathDiagnostic[]`」一致 ✅。

#### 4.1.4 契约 D（§8）一致性

`src/features/engine/matrix.ts:118-231` 新增 `selectMathBackend`：

| 规则 | 实现 | 判定 |
|---|---|---|
| M-1 只在同 family 内选择 | `matrix.ts:188` `backends.filter(family === intent)`；无同族即 `no-backend`（`:190-192`） | ✅（测试 `engine-math-backend.test.mjs:46-62` 含「只有另一族 → `no-backend`」） |
| M-2 按声明顺序取第一个完全覆盖 | `:193-203` 顺序遍历、`missing.length===0` 立即返回 | ✅（测试 `:64-71` 用反序数组证明顺序敏感） |
| M-3 light 不得覆盖 advanced/document | `:184-186` + `:194-197` **不信任描述符自称**，直接跳过 light | ✅（测试 `:73-93` 用「自称支持 advanced 的 light」验证 fail-closed） |
| M-4 不比较版本 | `version` 仅被 `describeMathBackendMatrix` 原样输出（`:225-231`） | ✅（测试 `:107-113` 用 0.0.1 旧后端击败 9.9.9 新后端） |

**偏离 F-04（P3）**：§5 冻结 `MathOutputKind = "mathml"`（`ARCHITECTURE-FREEZE.md:83`），而 `matrix.ts:148` 另行声明 `MathOutputKind = "html" | "mathml" | "svg"`。同名类型两种定义、跨模块共存（因 `matrix.ts` 未 import fastpath，TS 不报错），属**契约类型漂移**；另 §8 的 `unavailable` 成员（`matrix.ts:172`）在函数体内**永不可达**（签名无可用性输入）。详见 F-04。

### 4.2 不变量（审查项 2）

#### 4.2.1 F-1 `render()` 不抛异常 —— 源文级成立，**模块级有两个反例**

**对真实 Typlet 0.2.0（`preload` 成功，`version=0.2.0`、`typstVersion=0.15.1`）**：

```text
preload: {"ok":true,"version":"0.2.0","typstVersion":"0.15.1"}
1MB source       | RETURNED needs-full-compiler/uncertain  (unknown variable)
300KB source     | RETURNED needs-full-compiler/uncertain
lone surrogate   | RETURNED rendered warnings=0
NUL              | RETURNED rendered warnings=0
unclosed delim   | RETURNED rendered warnings=0            # 即文档 §6 反向风险，属已知
empty string     | RETURNED rendered warnings=0
deep nesting 500 | RETURNED needs-full-compiler/invalid   (maximum parsing depth exceeded)
huge repeat      | RETURNED needs-full-compiler/unsupported (limit: Typlet stopped after 10000 elements)
bidi/rtl         | RETURNED rendered warnings=0
astral/emoji     | RETURNED rendered warnings=0
aborted signal   | {"kind":"failed","reason":"runtime",...}
```

→ **审查项点名的四类（敌意/畸形源文、abort、`undefined` 源、超长源）全部收敛，零抛出** ✅。

**但我构造出了两个真实反例（F-01）**：

```text
thrown value w/ throwing getter | *** THREW *** | Error: getter-bomb
thrown Proxy that throws        | *** THREW *** | Error: proxy-bomb
```

根因：`typlet-backend.ts:376-378` 的 `catch (error) { return mapBackendError(error); }`，而 `mapBackendError`（`:238-260`）在**自己的 try 之外**读取抛出值的属性（`asRecord` → `record["kind"]` / `record["message"]`）。若后端抛出的值带会抛的 getter 或 Proxy，异常穿透 `render()`。**不可由源文触发**（必须注入恶意/损坏的后端模块），故定为 P2 而非安全门禁失败（见 F-01）。

其余边界（均为「已收敛」）：`render(src)` 缺 options → `failed/runtime`；`undefined`/`null`/对象源 → `needs-full-compiler/invalid`；`renderToResult` 返回 `null`/非对象/非字符串 markup → `failed/runtime`；warnings 数组含 `null`/数字/陷阱对象 → `failed/runtime`（`:367` 在 try 内）。加载失败链路：`loader` reject → `preload()` **resolve** 为 `{ok:false}`（不 reject）→ `render()` = `needs-full-compiler/unavailable` ✅（F-6）。

#### 4.2.2 F-2 warnings 不丢（含实现者自称的 `renderToResult` 偏离）

- **声称核对**：Typlet 0.2.0 的 `dist/mathml.js` 确实导出 `renderToResult`（`grep -c renderToResult` = 1）；`FASTPATH-SEMANTICS.md §5.3:162` 的说法（只有 `renderToResult().warnings` 能拿到 warnings）与实现一致。
- **实现**：`typlet-backend.ts:350-355` 优先 `renderToResult`，`:356-357` 才退 `renderToString`。
- **偏离可接受性**：`tests/renderer/fastpath/typlet-backend.test.mjs:353-365` 用**真实模块**断言 `renderToResult(...).markup === renderToString(...)` **逐字节相等** —— 因此「换入口」不改变产物，仅换取 warnings，**该偏离可接受** ✅。
- **残余（F-06，P3）**：若某模块只有 `renderToString`，`warnings` 恒为 `[]` 且**无任何降级标记**（`:349`、测试 `:258` 显式接受该行为）→ F-2 在该退化路径上是**静默失效**。

#### 4.2.3 F-3 两段式预筛（**发现未登记偏离，F-03**）

- 第一段（`unsupported` → 不调用后端）**已实现且正确**：`classify.ts:60-88` 覆盖 `#for/#while/#show/#set/#let/#context/#import/#include`、`counter(/state(/read(/include(/image(/query(/regex(/cbor(/plugin(/sys./here()`，均要求 `#` 前缀或裸调用形式，方向 fail-safe。
- 第二段（**「预筛不确定但后端成功，仍记 warnings」**，`ARCHITECTURE-FREEZE.md:127`）**未实现**：`FASTPATH-SEMANTICS.md:150-158` 给出的组合方式是「`classification.kind !== "plain"` → **一律不调用轻量后端**」，即 `uncertain` 直接短路到完整编译器，后端**从未被调用**，因此该 warnings 分支不存在。
- 该选择与 `R-09`（「全接受或全落到全量」）方向一致、**更保守**，但与 F-3 字面**相反**；且**未登记**在 `FASTPATH-SEMANTICS.md §12:317-327` 的 D-1…D-7 偏离表中（该表只登记了 abort→runtime、limit/eval 细化等）→ 见 F-03。

#### 4.2.4 F-4 / F-5 / F-6

| 项 | 核验 | 证据 |
|---|---|---|
| F-4 不做语法改写/不注入 preamble/不补 `scr` | ✅ 后端只把 `source` 原样传引擎（`typlet-backend.ts:351`），无拼接、无 preamble；`classify.ts` 只读不写 | `grep -n "source" typlet-backend.ts:351`；无 `"\\" +`/模板拼接 |
| F-5 不碰 DOM/不写 `window`/不 feature-detect | ✅ `fastpath/**` 与 `tex-backends/**` 对 `window`/`globalThis`/`document` 的写入零命中（§4.3.3）；`mathml-sanitizer` 需要 `document` 但是**注入参数**（`sanitizeMathMlFragment(documentLike, …)`），不读全局 | `grep -rn "window\.\|globalThis\." src/renderer/fastpath/ src/renderer/tex-backends/` → 仅注释 |
| F-6 依赖注入 + 加载失败 → `unavailable` | ✅ `createLightMathBackend({load})`（`fastpath/index.ts:101-103`）；未加载/加载失败 → `needs-full-compiler/unavailable`（我的探针：`loader rejects` → `unavailable`；`preload()` **不 reject**） | §4.2.1 实测 |

#### 4.2.5 T-1…T-4（契约 B）

| 项 | 核验 | 证据 |
|---|---|---|
| T-1 不覆盖 `window.katex` / 不猴补丁 / 不改第三方状态 | ✅ 零写入。`grep -rn "window\.katex\|globalThis\.katex\|renderToString\s*=" src/renderer/tex-backends/` 仅命中**局部变量** `const renderToString = pickModuleFunction(...)`（`temml-backend.ts:213`、`katex-reference.ts:172`）与禁用键常量 `"prototype"`（`support.ts:27`），**无任何全局赋值** | 退出码 0 命中即上述 6 行，已逐行判读 |
| T-2 只产出字符串/结构，不写 DOM | ✅ `grep "innerHTML\|appendChild\|replaceChildren\|createElement\|document\.\|new Worker\|createObjectURL\|eval(\|new Function" src/renderer/tex-backends/` → **退出码 1（零命中）** | §4.3.3 |
| T-3 KaTeX 后端仅对照用途 | ✅ 文件头显式声明「任何生产路径都不得调用它」，且 `katex-reference.ts` 未被 `src/` 其它文件引用（§4.4） | `katex-reference.ts:1-15` |
| T-4 `unavailable` 必须在 import 前探测 | ✅ `render()` 在 `loaded === null` 时**直接**返回 `unavailable`（`temml-backend.ts:285-294`），`load()` 内部 `try/catch` 且 `.catch` 兜底，**永不 reject**（`:244-247`）；契约测试钉死（`tex-backend-contract.test.mjs:149-171`） | — |

### 4.3 安全门禁（审查项 3）

#### 4.3.1 净化器设计定位

`mathml-sanitizer.ts` 是**重建式（rebuild-not-strip）**：元素名来自闭集 `mathMlAllowedElements`（`:69-75`）、属性名来自闭集 `mathMlAllowedAttributes`（`:83-91`）、文本与属性值统一 `escapeXmlText`（`:270-285`，转义 `& < > " '`）、输出后**再解析复检**（`verifySerializedMarkup`，`:700-750`）。因此安全性质**不依赖**上游解析器「看起来安全」——这一点在我下面用实体编码构造独立验证后成立（§4.3.2 的 X2/X8）。

#### 4.3.2 我自建的 8 组对抗构造（**其测试未覆盖**，真实 HeadlessChrome/158 实跑）

方法：esbuild 打包 `src/renderer/fastpath/mathml-sanitizer.ts` → IIFE → 内联进 HTML → `chrome --headless=new --dump-dom` 取回 JSON 结果。脚本与日志：`tmp/opt-audit/probe-sanitizer.mjs`、`tmp/opt-audit/logs/probe-sanitizer.log`（`EXIT=0`、`UA: HeadlessChrome/158.0.0.0`）。

| # | 构造（测试未覆盖） | 期望 | 实测 | 判定 |
|---|---|---|---|---|
| X1 | `<div>`×20000 + `<math>` + 闭合（深嵌套**先于**深度预算的递归遍历） | 不得栈溢出逃逸 | 返回 56 字符（Blink 把 DOM 树深压到 512 层，`collectMathRoots` 递归深度 ≈512 未爆栈；该 512 上限**经我单独测量**，见 §4.3.5） | ✅（见 §4.3.5 残余说明） |
| X2 | `mathcolor="&#117;rl(http://evil)"`（**实体编码** `url(`，绕过文本预检） | 属性被丢弃 | `removedAttr=1`，输出无该属性 | ✅ 双层防线生效（解码后再查 `url(`，`:610-613`） |
| X3 | `display="block" display="inline"`（重复属性，XML 非法） | 不得输出重复属性 | 输出仅 `display="block"`（HTML 解析器去重） | ✅ |
| X4 | `<math><mrow><math><mi>y</mi></math></mrow></math>`（嵌套根） | 不得产生第二根/逃逸 | 单根输出，内层 `math` 带 `xmlns` | ✅（语义上非标准但无安全面） |
| X5 | `<math><mi>a</mi><b>bold</b></math>`（HTML breakout） | 内容不得进入输出 | 输出 `<math><mi>a</mi></math>`，`removedEl=0` | ⚠ **fail-closed 但未计数**（与 §8.2 自述一致，见 F-07） |
| X6 | `<mi xmlns="http://evil">` / `<math xmlns="http://evil">` | 命名空间不得被上游改写 | 两种都 `removedAttr=1`，根固定输出正确 `xmlns` | ✅ |
| X7 | `<mi mathcolor="javascript&colon;alert(1)">`（**实体编码** `javascript:`） | 丢弃 | `removedAttr=1`，输出无该属性 | ✅（字符集闭集 `:104` 为最后防线） |
| X8 | `<math>` + 32 个非白名单属性 | 不崩、全丢 | `removedAttr=32`，无预算误报 | ✅ |
| X9 | `<math><mtext><div>x</div></mtext></math>` | 丢弃 HTML 元素 | `<mtext></mtext>`，`removedEl=1` | ✅ |
| X10 | `<MATH><MI mathVariant="bold">`（大小写/驼峰） | 归一后按白名单 | `<mi mathvariant="bold">` | ✅ |

**预检（无 DOM 段）补充构造**：

```text
<math><mi OnErRoR="x">y</mi></math>      → event-handler-forbidden ✅（大小写不敏感）
<math xmlns:xlink="…"><mi>x</mi></math>  → url-attribute-forbidden ✅
<math><mtext>&#115;tyle</mtext></math>   → ACCEPTED（文本内实体，无害：输出仍是文本）✅
<math><mtext>annotation-xml is a word</mtext></math> → annotation-xml-forbidden ⚠ 误杀（F-07）
<math><mtext>javascript: semantics</mtext></math>    → active-content-forbidden ⚠ 误杀（F-07）
```

**结论：未发现任何 XSS / 脚本 / 外部资源 / 事件属性 / 样式注入逃逸路径**。净化器**真的**是 fail-closed，且我特意挑的「实体编码绕过预检」两类都被**重建+解码后检查**接住，说明其安全性质不依赖预检正则。

#### 4.3.3 `tex-backends/**` 零全局副作用 / 零 DOM 写入

```text
$ grep -rn "innerHTML|appendChild|replaceChildren|createElement|document\.|new Worker|createObjectURL|eval(|new Function" src/renderer/tex-backends/
EXIT=1        ← 零命中
$ grep -rn "window\.katex|globalThis\.katex|katex\s*=|renderToString\s*=|prototype" src/renderer/tex-backends/ src/renderer/fastpath/
EXIT=0（6 行均为局部变量/注释/禁用键常量，无全局赋值）
```

模块副作用面：`createTemmlBackend` **构造即零副作用**（不加载、不探测、不 I/O，`temml-backend.ts:185-188`）；默认 loader 用 `@vite-ignore` + 变量 specifier（`:45-47`），**不会**让生产构建在解析期失败（因为 `temml` 未进依赖）。宏处理为**每次复制**到 null 原型对象并丢弃 `__proto__/prototype/constructor`（`support.ts:27,50-91`），正确规避了 Temml 就地改写与 KaTeX `\gdef` 回写污染（`:42-49` 注释与实测一致）。

#### 4.3.4 DOM 段验证边界（AC-05 与 NM 覆盖）

`node --test` 无 `document`（`tests/renderer/fastpath/mathml-sanitizer.test.mjs:209-216`）→ **11 个 DOM 用例 skip 并打印原因**，`fastpath` 套件 71 例中 60 pass / **11 skipped**（我方实测）。冻结 §7:162 **明确允许**「Node 单测用最小 DOM 替身或跳过并标注『净化仅浏览器可验』」→ **不构成违约** ✅。

**我独立复跑了浏览器验证**（不是读它的日志）：

```text
$ TYPST_FASTPATH_TYPLET=tmp/opt-research/unpacked/typlet-0.2.0/package \
    node tests/renderer/fastpath/mathml-sanitizer.browser-verify.mjs
[browser-verify] real typlet module loaded (version 0.2.0), 3 samples
[browser-verify] UA: … HeadlessChrome/158.0.0.0 …
[browser-verify] MathMLElement available: true
… 19 项 ✔（NM-01/02/03/06/07/08/11/12/13 + escape/text + preflight/negative）
[browser-verify] MathML layout: {"hostWidth":764,"hostHeight":18,"mathTagName":"math",
  "mathNamespace":"http://www.w3.org/1998/Math/MathML","mathIsNativeMathMLElement":true,
  "miWidth":9.15625,"miHeight":7,"childElementCount":1}
[browser-verify] PASS — 19 个浏览器内用例与 layout 断言 全部通过
EXIT=0
```

→ 与 `FASTPATH-VERIFY-BROWSER.log` 记录**实质一致**（我额外确认了 `exit 0` 与真实 Typlet `version 0.2.0`）✅。**但**：验证环境是 **Chromium 158.0.0.0**，非目标地板（Electron 3.8.12 / 3.8.10）；文档已在 `FASTPATH-SEMANTICS.md §8.3:231-232` 如实标注「SiYuan 宿主内排版 **未测**」、SA-06 `U-05/U-06` 仍未关闭 ✅ 诚实。

**NM 覆盖缺口（F-09，P3）**：`tests/renderer/fastpath/` 与 `tests/renderer/tex-backends/` 中 `NM-15` 出现 **0 次**、`NM-16` 仅 1 次（非断言用例）。AC-05（SA-06:306，**阻塞项**）要求「NM-01…NM-16 测试全部存在并通过」→ **按字面未满足**；实现按 §7 把 13/14/15/16 划归挂载/导出路径（本模块不接线）有其道理，但 AC-05 需 Lead **重新界定**，不能宣称已满足。

#### 4.3.5 残余风险（已定位、非逃逸）

- **breakout 元素静默截断**：`<b>/<span>` 等 HTML breakout 元素在 math 子树内会提前结束 foreign content，其后兄弟内容被丢弃**且不计入 `removedElements`**（X5 实测 `removedEl=0`）。方向 fail-closed（不注入），但属**部分渲染**。`FASTPATH-SEMANTICS.md §8.2:221` **已如实披露**该行为并说明我用 Chromium 也确认过 → 属**已登记残余风险** ✅，仅提示接线时需决定是否改为显式拒绝。
- **深度预算的递归预遍历**：`collectMathRoots`（`:544-561`）在预算前递归，理论可被 256k 输入打到栈溢出。实测因 **Blink 的 DOM 树深度上限**而未复现。为确认该上限（而非假设），我单独测量了解析结果：

  ```text
  # chrome --headless=new --dump-dom 内实测（template.innerHTML 解析后测量树深）
  {"100":{"maxTreeDepth":102, "mathAncestorDepth":101, "mathNs":"…MathML"},
   "512":{"maxTreeDepth":512, "mathAncestorDepth":512, "mathNs":"…MathML"},
   "1000":{"maxTreeDepth":512,"mathAncestorDepth":512, "mathNs":"…MathML"},
   "5000":{"maxTreeDepth":512,"mathAncestorDepth":512, "mathNs":"…MathML"}}
  ```

  → Blink 把 DOM 树深**硬压到 512 层**（n≥512 时 `math` 的祖先深度恒为 512），因此 `collectMathRoots` 的实际递归深度上界 ≈512，对默认栈安全。**对本仓目标（Chromium/Electron）不可利用**；若净化器被移植到无深度上限的 DOM 实现（如某些解析器替身），需在 `collectMathRoots` 前置显式深度检查。
- **bidi 控制符透传**：`escapeXmlText` 只转义 `& < > " '`，U+202E 等保留（X9 之外的 `P9` 探针：输出含 `‮`）。无脚本执行面，但存在视觉欺骗可能（非 NM 断言项）。

#### 4.3.6 AC-06（SVG 净化器未被修改）

`src/renderer/svg-sanitizer.ts` **不在**候选改动清单，`git status` 起始/结束均未出现该路径 ✅，且全仓单测 0 fail（含既有 78 用例）→ AC-06 满足 ✅。

### 4.4 未接线声明（审查项 4）

```text
$ grep -rn "fastpath|tex-backends" src/ --include=*.ts | grep -v "^src/renderer/fastpath|^src/renderer/tex-backends"
EXIT=1        ← 零输出 = 零引用
$ git diff --stat HEAD -- package.json bun.lock package-lock.json
EXIT=0        ← 三条依赖/锁文件相对 HEAD 零改动
```

→ **未接线为真、未引依赖为真** ✅。`fastpath/index.ts:3-9`、`tex-backends/*.ts` 头部的「未接线」声明与实测一致，且 `OPT-REPORT.md`（漂移文件，仅供参考）同样写「模块完成、未接线」。不存在「把未接线写成已生效」的情况 ✅。

补充核查（防「模块级冒充实测」）：`FASTPATH-SEMANTICS.md §2.4:90` 明确「这是**函数级**数字，不是宿主端到端（G3 仍为 unsuitable）」；`BENCH-BASELINE.md §10:238-243` 用**硬规则**声明 TeX 库计时「不得与 Typst WASM 数字同表比较」。**未见宿主级冒充** ✅。

### 4.5 决策层（审查项 5）

- `selectMathBackend` **唯一存在**于 `src/features/engine/matrix.ts:180`（与 `selectEngine` 同文件同层，符合 D4）。`src/renderer/fastpath/**`、`src/renderer/tex-backends/**` 内 `grep "select[A-Za-z]*|choose[A-Za-z]*|pickBackend|resolveBackend"` **唯一命中**是 `mathml-sanitizer.ts:123` 的字符串字面量 `"select"`（禁用元素集合中的 HTML `<select>`）→ **无第二套决策系统** ✅。
- M-1…M-4 逐条通过（§4.1.4），测试覆盖同族隔离、顺序敏感、light 越权 fail-closed、版本不参与、空需求、审计视图拷贝语义（`engine-math-backend.test.mjs:46-130`，全绿）。
- 决策层**未接线**（`src/index.ts` 一行未改），`RenderMode`/`resolve_typst`/`createRenderKey`/`TypstCompileResult` 保持原状 ✅（D5/§4）。

### 4.6 基准方法学（审查项 6）

#### 4.6.1 冷/热定义自洽性

`BENCH-BASELINE.md §3:78-90` 逐项定义且**互斥**：

| 术语 | 定义 | 是否与其它术语混用 |
|---|---|---|
| cold start | **每样本一个全新 OS 进程**，Node boot 不计入 `readyMs` 但计入 `childWallMs` | 明确与 warm 区分（`:118-120` 额外声明 warm re-init「**not** a cold number」）✅ |
| first compile | ready 后首次编译，**单独报告、从不加进 `readyMs`** | ✅ |
| single formula | warm engine，**排除**资产加载/引擎初始化，前 3 次编译丢弃 | ✅ |
| cache cold/hot | **函数级、进程内**服务模型，**无 Worker IPC**（`:166-169` 再次强调是主线程 service 级模型） | ✅ |
| edit | 每步都是 cache miss（构造使然） | ✅ |

→ **自洽**，且每个可能被误读的聚合都写了「不得相加/不得混用」（`:158`）。唯一可改进：`§4` 表格里 `ready` 与 `first compile` 并列时，仅靠表注区分，读者仍可能相加；但 `§13.1:280-281` 明确给出 `childWall + firstCompile ≈ 0.9–1.1 s` 的正确口径 → 不构成方法学错误。

#### 4.6.2 KaTeX/Temml 函数级 与 Typst 端到端**未混表**

- Typst 数字在 §4/§5/§6/§7；TeX 数字在**独立** §10，并附**硬性不可比较声明**（`:238-243`：excludes DOM insertion/layout/font/paint/host overhead；must **not** be placed in one comparable table）。
- §11 的 DOM/layout proxy 把 Typst SVG / KaTeX HTML / Temml MathML 放在同一张表，但三者**同层**（同一 headless Chrome 的 `insert + getBoundingClientRect`），且表头即写 **"not a SiYuan host baseline"**（`:245-261`），§12 再次列为 unsuitable → **可接受**。
- §13 的「light path wins first-use latency」是**推断**（基于 §9 传输字节），未被写成「已实测加速」✅。

#### 4.6.3 `scr` 结论的采纳

- 门禁实测：`scr(L)` → **error**（`unknown variable: scr`），而 `cal(L)`/`frak(g)`/`bb(R)`/`sect`/`angle.l`/`dot`/`arrow(v)`/`mat`/`cases`/`#let`/`#for` → **ok**（`TYPST-0131-SYNTAX-GATE.md:33-48`）。
- **我独立复跑**：`node scripts/test/opt-bench-syntax-gate.mjs` → `EXIT=0`，stdout 表格与我逐项比对**完全一致**，JSON `{"total":12,"accepted":11,"rejected":1,"rejectedIds":["scr"],…}` 一致（含 `cal 2298 B`、`frak 2199 B`）。
- 采纳情况：`classify.ts:99` 把 `scr(` 判 `uncertain`；按 §5.2 组合方式 `uncertain` **不调用后端** ⇒ **fast path 不会抢答 `scr`** ✅ 与门禁结论一致。
- **但**（F-02）：`classify.ts:100-101` 把 `cal(`/`frak(` 也标为「生产核心 0.13.1 **编译失败**」——**与门禁自己的数据矛盾**（两者均 ok）；`FASTPATH-SEMANTICS.md:176` 的表格行「`scr(` `cal(` `frak(` | 实测 Typlet 成功 / 0.13.1 失败」同样把 `scr` 的**独有**结论**过度外推**到 `cal/frak`。门禁文档本身（`:59-61`）才是正确表述：「`cal/frak/bb` 可用，只有 fast path 能复现同一字形变体选择时才可交给它，否则 defer」。→ **决定（defer）可辩护，理由文本是错的**。

### 4.7 证据与声明一致性（审查项 7）

| 声明 | 可复跑命令/路径 | 核验结果 |
|---|---|---|
| 全仓 2478 / pass 2456 / fail 0 / skipped 22 | `node --test "tests/**/*.test.mjs"` | ✅ **独立复跑完全一致**（§7） |
| `tsc --noEmit` 0 | `npx tsc --noEmit -p tsconfig.json` | ✅ `EXIT=0` |
| fastpath 71 例 / 60 pass / 11 skipped（有 env） | `TYPST_FASTPATH_TYPLET=… node --test "tests/renderer/fastpath/**/*.test.mjs"` | ✅ 完全一致 |
| fastpath 71 / 50 pass / 21 skipped（无 env） | 同上无 env | ⚠ **未复跑**（我直接跑全仓得到 22 skip = 21 + 1 既有，与文档口径自洽） |
| tex 22 顶层（无 env）/ 33（真实 Temml） | `TYPST_TEX_TEMML=… node --test "tests/renderer/tex-backends/**/*.test.mjs"` | ✅ 33/33/0 与 22/21/1 **两次均独立复跑一致**（与 `TEMML-EVALUATION.md:8` 声明吻合） |
| 语法门禁 12/11/1 + `exit 0` | `node scripts/test/opt-bench-syntax-gate.mjs` | ✅ 独立复跑一致 |
| 浏览器 19 用例 + layout PASS | 见 §4.3.4 | ✅ 独立复跑一致 |
| `measure.mjs`/`baseline.json`/`compression-cache.json`/`engine-matrix.json`/`tmp/opt-lead/*.mjs` | 逐一 `test -e` | ✅ **13/13 全部存在** |
| `typlet@0.2.0` MIT / `temml@0.14.0` MIT | `tmp/opt-research/unpacked/*/package/package.json` | ✅ 名称/版本/许可逐项吻合 |
| 门禁表 `cal/frak ok` vs 报告「0.13.1 失败」 | 同上门禁 | ❌ **矛盾**（F-02） |
| AC-05「NM-01…NM-16 测试全部存在并通过」 | `grep NM-15 tests/` | ❌ NM-15 零覆盖（F-09） |
| §11 G2「既有 2376 用例」vs 实测 2478 | — | ✅ 已在 `FASTPATH-SEMANTICS.md:299` 解释为基线演进/口径差异，非本任务造成（我复核：新增 71 例 → 既有 2407，与 2376 差 31，归因合理） |

**未发现**把「未接线」写成「已生效」、或把「模块级」写成「宿主级」的表述 ✅；**发现**一处把「`scr` 独有结论」写成「三符号共同结论」的过度外推（F-02）。

---

## 5. 缺陷清单（只报告，不修改）

> 严重度：P2 = 接线前必须处理；P3 = 应在同一 PR/下一 PR 修正；P4 = 文档/可追溯性问题。

### F-01（P2）`render()` 在恶意抛出值下**会抛异常**，违反 F-1 字面

- **位置**：`src/renderer/fastpath/typlet-backend.ts:376-378`（`catch`）→ `:238-260`（`mapBackendError` 在 try 外读属性）；`asRecord`/`readString` 位于 `:128-136`。
- **复现**（我实际执行）：
  ```js
  const be = createTypletBackend({ load: async () => ({ renderToResult: () => {
    const evil = {}; Object.defineProperty(evil, "kind", { get() { throw new Error("getter-bomb"); } });
    throw evil; } }) });
  await be.preload();
  be.render("x", { displayMode: false });   // → 抛 Error: getter-bomb（未收敛为 outcome）
  ```
  Proxy 版本同理（`throw new Proxy({}, { get(){ throw … } })` → `proxy-bomb`）。
- **影响**：契约 A F-1「**所有**错误收敛为 outcome」被违反；异常会穿透到宿主调用点。**不可由源文触发**（需注入恶意/损坏模块），故不判为安全门禁失败，但属契约违反。
- **通过条件**：`mapBackendError` 全路径（含属性读取）置于 try/catch 内，最坏情况回落 `{kind:"failed",reason:"runtime",detail:"<unrepresentable thrown value>"}`；并补一条「抛出带 getter 陷阱的对象」单测，断言 `render` 不抛。

### F-02（P2）`cal(`/`frak(` 的 `uncertain` 理由与本项目门禁数据**直接矛盾**

- **位置**：`src/renderer/fastpath/classify.ts:100-101`（`"…生产核心 0.13.1 编译失败"`）；`docs/engineering/OPT/reports/FASTPATH-SEMANTICS.md:170`、`:176`（表格行）；正确数据在 `docs/engineering/OPT/bench/TYPST-0131-SYNTAX-GATE.md:36-37`、`:59-61`。
- **复现**：`node scripts/test/opt-bench-syntax-gate.mjs` → `cal(L)` = **ok / 2,298 B**、`frak(g)` = **ok / 2,199 B**（`EXIT=0`）。
- **影响**：`MathFastPathClassification.reason` 是**运行期可读数据**（进日志/遥测），会把「defer 的策略选择」错误归因成「上游编译器拒绝」；并稀释 `scr` 的独有门禁结论。
- **通过条件**：把 `cal(`/`frak(`/`sect(` 的 `reason` 改为「字形变体选择/语义未与 0.13.1 逐符号对齐 → 按策略 defer」（与门禁 §Interpretation 第 2 点一致）；`FASTPATH-SEMANTICS.md:176` 拆行：`scr(` = 「Typlet 成功 / 0.13.1 拒绝」，`cal(`/`frak(` = 「两者都成功，仅按策略 defer」。

### F-03（P2）契约 F-3 后半句未实现，且偏离**未登记**

- **位置**：契约 `ARCHITECTURE-FREEZE.md:127`（「预筛不确定但后端成功，仍记 warnings」）；实现 `FASTPATH-SEMANTICS.md:150-158`（`uncertain` → **一律不调用轻量后端**）；偏离表 `FASTPATH-SEMANTICS.md:317-327`（D-1…D-7 **不含**此项）。
- **复现**：静态——`classify.ts` 只有分类能力，`typlet-backend.ts` 的 `render()` 不接收分类结果，全模块**不存在**「uncertain + 后端成功 → 追加 warning」的代码路径。
- **影响**：契约与实现语义相反（方向更保守、符合 `R-09`，但**未登记即不可审计**）。
- **通过条件**：二选一——(a) 在 `FASTPATH-SEMANTICS.md §12` 增 `D-8`（「F-3 第二段不实现：`uncertain` 一律短路到完整编译器；理由 R-09/AC-22」）并请 Lead 裁定；(b) 补齐组合函数（`uncertain` 仍调后端，成功则加 `unsupported-symbol` warning）。

### F-04（P3）`MathOutputKind` 同名异义 + `unavailable` 不可达

- **位置**：`src/features/engine/matrix.ts:148`（`"html"|"mathml"|"svg"`）vs `ARCHITECTURE-FREEZE.md:83`（`"mathml"`）；`matrix.ts:172`（`unavailable` 成员在 `:180-214` 内**无任何 return 路径**）。
- **影响**：跨模块同名类型在未来接线时易产生「把 matrix 的宽联合赋给 fastpath 的窄类型」误用；`unavailable` 是**死分支**，调用方无法得知何时该期望它。
- **通过条件**：将 matrix 侧改名为 `MathBackendOutputKind`（或让 `matrix.ts` 直接 `import type { MathOutputKind }` 并扩为超集并在冻结文档记录）；在类型注释中写明 `unavailable` 的触发条件（或从联合移除）。

### F-05（P3）`abort → failed/runtime` 会污染「后端缺陷」计数

- **位置**：`typlet-backend.ts:319-322`；语义冲突 `ARCHITECTURE-FREEZE.md:241`（`runtime` = 缺陷信号、需计数）与 `FASTPATH-SEMANTICS.md:146`（把「中止」与「非 Typlet 异常」并列计入同一类）；已登记 `:326` D-6。
- **影响**：正常用户取消会被记成后端缺陷 → 指标失真；但**契约未定义中止语义**（属契约缺口而非实现错误），且实现选择「不伪装成功」方向正确。
- **通过条件**：Lead 在冻结文档中补一条中止语义（建议 `needs-full-compiler/uncertain` 或新增第 4 类 `cancelled`）；若不改契约，至少在遥测侧单独计数。**不建议**由审查者直接改。

### F-06（P3）`renderToString`-only 回退**静默**丢 warnings（F-2 退化）

- **位置**：`typlet-backend.ts:349`（`let warnings: unknown = []`）、`:356-357`；测试 `typlet-backend.test.mjs:258`（显式接受「warnings 为空但成功」）。
- **影响**：若 Typlet 未来移除 `renderToResult`，F-2 静默失效且无信号（当前 0.2.0 有该入口，实测确认，故**当前不触发**）。
- **通过条件**：回退路径追加 `warnings:[{kind:"mathml-fallback",message:"<degraded: warnings unavailable>"}]`，或让 `preload()` 报告 `warningsAvailable:false` 供调用方拒用。

### F-07（P3）净化器误杀面 + breakout 未计数 + bidi 透传

- **位置**：`mathml-sanitizer.ts:322`（`/annotation-xml/i` 全文匹配 → 正文含该词即整份拒绝）、`:318`（`/javascript:/i` 同理）、`:544-561/620-693`（breakout 内容丢弃不计数）、`:270-285`（bidi 控制符不转义）。
- **复现**：`<math><mtext>annotation-xml is a word</mtext></math>` → `annotation-xml-forbidden`；`<math><mtext>javascript: semantics</mtext></math>` → `active-content-forbidden`（我用 `tmp/opt-audit/probe-sanitizer.mjs` 实跑）。
- **影响**：合法 Typlet 输出不可能含这些字面（其文本已转义），故**实际误杀面极窄**；方向 fail-closed。breakout 未计数已被 `FASTPATH-SEMANTICS.md §8.2` 披露。
- **通过条件**：可接受为设计取舍，但建议把两类「文本级误杀」写进 §8.1 的已知限制，并把 breakout 的 `removedElements` 计数补齐（或显式拒绝 breakout 元素）。

### F-08（P3）`tex` 后端 `render(source)` 缺 options 会抛 TypeError

- **位置**：`temml-backend.ts:278`（`renderOptions.output`）、`katex-reference.ts` 同构；与 `tex-backends/types.ts:100` 自述「同步、不抛异常」矛盾。
- **复现**：`createTemmlBackend().render("x")` → `TypeError: Cannot read properties of undefined`。
- **通过条件**：函数入口 `renderOptions ?? {}` 归一（或依赖类型强制 + 运行期守卫），使「不抛」承诺成立。

### F-09（P3）AC-05（阻塞项）按字面未满足：NM-15 零测试，DOM 段在 Node 中 skip

- **位置**：`HOST-SECURITY-AUDIT.md:306`（AC-05）；`grep NM-15 tests/renderer/` → 0 命中；`mathml-sanitizer.test.mjs:209-216`（DOM skip）。
- **说明**：冻结 §7:162 允许「跳过并标注」，且文档已如实标注；但 AC-05 是**阻塞级**且措辞是「NM-01…NM-16 全部存在并通过」，**字面未满足**。
- **通过条件**：Lead 重新界定 AC-05 范围（本轮到 NM-01…NM-14，NM-15/16 随 `OPT-INT-01` 挂载/导出任务落测），并在审计文档中更新该项状态；不得宣称 AC-05 已达成。

### F-10（P4）可追溯性声明无法在仓库内验证

- **位置**：`tex-backends/types.ts:46`「字段名由任务书 §6 冻结」、`types.ts:50-56` 同上。
- **说明**：仓库内 `ARCHITECTURE-FREEZE.md §6` **未**定义 `TexRenderOptions`（只冻结了 `TexBackendOutcome`），「任务书」不在仓库内 → 该声明**不可验证**。
- **通过条件**：改为「本模块自定（§6 未冻结）」，或把任务书 §6 原文落进 `docs/engineering/OPT/`。

---

## 6. 独立复跑记录（真实执行）

| # | 命令 | 退出码 | 结果摘要 | 日志 |
|---|---|---|---|---|
| 1 | `node --test "tests/**/*.test.mjs"` | **0** | tests 2478 / pass 2456 / fail **0** / skipped 22 / duration 80,615 ms | `tmp/opt-audit/logs/full-tests.log` |
| 2 | `npx tsc --noEmit -p tsconfig.json` | **0** | 无诊断输出 | `tmp/opt-audit/logs/tsc.log` |
| 3 | `TYPST_FASTPATH_TYPLET=tmp/opt-research/unpacked/typlet-0.2.0/package node --test "tests/renderer/fastpath/**/*.test.mjs"` | **0** | tests 71 / pass 60 / fail **0** / skipped **11**（DOM） | `tmp/opt-audit/logs/fastpath-tests.log` |
| 4 | `TYPST_TEX_TEMML=tmp/opt-research/unpacked/temml-0.14.0/package node --test "tests/renderer/tex-backends/**/*.test.mjs"` | **0** | tests 33 / pass 33 / fail **0** / skipped **0** | `tmp/opt-audit/logs/tex-backends-tests.log` |
| 5 | `node scripts/test/opt-bench-syntax-gate.mjs` | **0** | `{"total":12,"accepted":11,"rejected":1,"rejectedIds":["scr"]}`；写 `tmp/opt-bench/syntax-gate.json` | `tmp/opt-audit/logs/syntax-gate.log` |
| 6 | （附加）Tex 后端无 env | **0** | tests 22 / pass 21 / skipped 1（与 `TEMML-EVALUATION.md:8` 一致） | `tmp/opt-audit/logs/tex-backends-noenv.log` |
| 7 | （附加）浏览器 DOM 复验（真实 Typlet） | **0** | 19 用例 + layout PASS | `tmp/opt-audit/logs/browser-verify.log` |
| 8 | （附加）净化器 8 组自建对抗构造 | **0** | 全部 fail-closed，无逃逸（§4.3.2） | `tmp/opt-audit/logs/probe-sanitizer.log` |
| 9 | （附加）Typlet 11 类敌意源文探针 | 0 | 全部收敛为 outcome，零抛出（§4.2.1） | 见 §4.2.1 输出 |
| 10 | （附加）F-1 恶意抛出值探针 | 0 | **2 个抛出反例**（F-01） | 见 §4.2.1 输出 |

**未复跑（如实记录，不得视为通过）**：

- `scripts/test/opt-benchmark.mjs`（`BENCH-BASELINE.md` 全部数值）：需完整 WASM/字体 + 约 16–47 s 基准期 + DOM/压缩套件；且该文件**在审查窗口内被改写**（D-01），复跑结果将不对应冻结态 → 记 `NOT-RERUN / BLOCKED-SCOPE`。G3 判定因此限定为「**方法学审查 + 门禁复跑**」，不对其数字本身背书。
- `scripts/test/opt-bench-engine.mjs`、`opt-bench-fixtures.mjs`：未在必需列表内，未运行（文件存在 ✅）。

---

## 7. 零改动自证

审查结束时（`01:04`）与开始时（`00:47`）对比：

```text
$ git status --porcelain   # BEFORE 14 行 → AFTER：新增 1 项 + 1 项被改写 + 1 项被改写（见下）
> ?? scripts/test/opt-bench-fastpath.mjs        ← ★非本审查者写入（D-01）
>  M docs/engineering/EXECUTION_STATE.md        ← ★非本审查者写入（D-01，01:06:22）

$ git rev-parse HEAD | diff - head-BEFORE.txt
HEAD IDENTICAL                                   ← HEAD 未变

$ diff candidate-manifest-BEFORE.txt candidate-manifest-AFTER.txt
> docs/engineering/OPT/OPT-REPORT.md            ← ★非本审查者写入
> docs/engineering/OPT/bench/BENCH-AFTER.md     ← ★非本审查者写入
> scripts/test/opt-bench-fastpath.mjs           ← ★非本审查者写入
< 4d072425…  scripts/test/opt-benchmark.mjs
> c03d12a6…  scripts/test/opt-benchmark.mjs     ← ★被第三方改写
（**无任何 src/** 或 tests/** 条目变化**；末次核查 `diff` 输出 "SRC+TESTS IDENTICAL"）

$ sha256sum src/features/engine/matrix.ts tests/typst/worker-service.test.mjs
08a25be2…137079   ✅ 与冻结值一致
ed1e43ac…1898ca   ✅ 与冻结值一致
```

**声明**：本审查者**未修改**任何生产代码、测试、既有文档或候选清单内文件；写入仅两处 —— 本报告 `docs/engineering/OPT/audit/INDEPENDENT-REVIEW.md`（任务授权）与 `tmp/opt-audit/`（`tmp` 已被 `.gitignore:13` 忽略，仅承载日志/探针脚本）。上表 4 处变化**全部来自并行工作流**，时间戳（`00:50:37` / `00:52:32` / `01:01:14` / `01:02:57`）均在本审查基线建立（`00:47`）之后，且本审查者当时正在读文件/跑测试，无对应写操作。

---

## 8. 局限性与未覆盖

1. **宿主端到端未测**：无 SiYuan Electron 3.8.12 / patched Web 3.8.10 会话 → `scr(L)` 双端兼容性、MathML 在 Electron 内排版、shadow root 几何、WX-1…W-6 接线后果，**一律未验证**（与 `§11 G2/G3` 及 SA-06 `U-05/U-06` 自述一致）。
2. **DOM 净化仅在 Chromium 158 验证**：非目标地板版本；`template.innerHTML` 的解析行为跨引擎差异未测。
3. **基准数值未复跑**（见 §6），G3 不对数字背书。
4. **Typlet/Temml 均为 `tmp/` 未打包副本**（`0.2.0`/`0.14.0`，MIT 已核）：真实 npm 分发形态、bundle 后体积、`@vite-ignore` 下运行期解析在**构建产物**中的表现未验证（仓库未引依赖，属预期）。
5. **未审阅漂移新增/改写文件**：`OPT-REPORT.md`、`BENCH-AFTER.md`、`opt-bench-fastpath.mjs`、被改写的 `opt-benchmark.mjs`、`EXECUTION_STATE.md §0`（均不在冻结清单，且出现于审查开始后）。其中 `BENCH-AFTER`/`EXECUTION_STATE` 声称的「fast path 显示保真度 A/B 5/5 mismatch」「首次可见 ≈162 ms」「首次传输 70,427 B」等数字我**未独立复跑**，不作背书；但它们与「不进默认路由、未接线」的结论方向一致。
6. **AC-01…AC-04/AC-07/AC-08/AC-10…AC-24** 属接线任务，本轮按 D5 **不适用**；本报告只判断「未接线声明是否成立」，不判断其未完成项。

---

## 9. 给 Lead 的裁定清单（按优先级）

1. **F-01**：是否接受「F-1 对恶意抛出值不成立」为接线前必修项（建议：必修，成本 ~5 行 + 1 测试）。
2. **F-02**：是否要求修正 `classify.ts` 理由文本与 `FASTPATH-SEMANTICS.md:176`（建议：必修，属证据诚信问题）。
3. **F-03**：F-3 第二段——登记为 `D-8` 偏离（保守实现）还是补齐组合函数（建议：登记 + Lead 裁定）。
4. **F-09**：AC-05 是否重新界定为「NM-01…NM-14 本轮 / NM-15/16 随接线」。
5. **F-04/F-05/F-06/F-07/F-08/F-10**：P3/P4，建议在接线 PR 一并处理，不阻断本轮签收。
6. **D-01**：确认并发工作流写入是否已被授权——若是，候选冻结**必须重新声明**并给出新的哈希清单；否则 `docs/**` 与 `scripts/test/opt-bench*` 的可信度无法签收。

---

## 10. 附：审查方法（可复现）

```bash
# 1) 冻结与漂移
git rev-parse HEAD; git status --porcelain
{ git ls-files -z; git ls-files -z --others --exclude-standard; } | xargs -0 sha256sum | sort -k2

# 2) 必需复跑（§6 第 1–5 条）
node --test "tests/**/*.test.mjs"
npx tsc --noEmit -p tsconfig.json
TYPST_FASTPATH_TYPLET=tmp/opt-research/unpacked/typlet-0.2.0/package node --test "tests/renderer/fastpath/**/*.test.mjs"
TYPST_TEX_TEMML=tmp/opt-research/unpacked/temml-0.14.0/package node --test "tests/renderer/tex-backends/**/*.test.mjs"
node scripts/test/opt-bench-syntax-gate.mjs

# 3) 附加证据
TYPST_FASTPATH_TYPLET=tmp/opt-research/unpacked/typlet-0.2.0/package \
  node tests/renderer/fastpath/mathml-sanitizer.browser-verify.mjs
node tmp/opt-audit/probe-sanitizer.mjs          # 审查者自建对抗构造（scratch）

# 4) 未接线 / 零全局 / 零依赖改动
grep -rn "fastpath\|tex-backends" src/ --include=*.ts | grep -v "^src/renderer/fastpath\|^src/renderer/tex-backends"
grep -rn "window\.katex\|globalThis\.katex\|renderToString\s*=" src/renderer/tex-backends/
grep -rn "innerHTML\|createElement\|new Worker\|eval(" src/renderer/tex-backends/
git diff --stat HEAD -- package.json bun.lock
```

---

**报告结束。** 判定：**PASS（条件性 / 模块级）**；3 项 P2（F-01/F-02/F-03）与 1 项 AC 界定（F-09）需 Lead 裁定后再进入 `OPT-INT-01`；`docs/**` 与 `scripts/test/opt-bench*` 因 **D-01 漂移** 记 `BLOCKED-SCOPE`，不签收。
