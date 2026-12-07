# 版本偏斜自动审计（WP-06 / OPT-SKEW-01）

- 目的：Typlet 自述目标 **Typst 0.15.1**，生产完整编译器是 **0.13.x**（pin `typst.ts 0.6.1-rc3`）。手写规则会漏，本审计把 Typlet **官方支持表**里的每条构造**用生产编译器逐条实测**，产出机器可读的偏斜清单。
- 复跑：`node scripts/test/opt-symbol-skew.mjs`（`--json` 只输出 JSON，`--offline` 只用缓存）
- 原始数据：`tmp/opt-skew/symbol-skew.json` · 支持表缓存：`tmp/opt-skew/typlet-supported.md`
- 引擎：`public/wasm/typst_ts_web_compiler_bg.wasm`（21,678,478 B，生产实际加载的重建版）+ 23 个随包字体，经 `scripts/test/opt-bench-engine.mjs` 的 `createEngine` 初始化。

## 结果

| 指标 | 值 |
|---|---:|
| 支持表构造数（Math 47 + Embedded code 9） | **56** |
| 生产编译器接受 | **55** |
| 生产编译器拒绝（Typlet 声明支持） | **1** |

**唯一的偏斜项**：`scr(L)` → `unknown variable: scr, hints: … try adding spaces … or place in quotes`。

## 结论与用法

1. 官方支持表覆盖面上，**Typlet 与 0.13.x 只差 `scr` 这一项**；这与 `docs/engineering/OPT/bench/TYPST-0131-SYNTAX-GATE.md` 的手工逐符号门禁一致，说明 `src/renderer/fastpath/classify.ts` 把 `scr(` 判 `uncertain` 是必要且充分的（就该覆盖面而言）。
2. `cal(`/`frak(`/`sect(` 在 0.13.x **可用**（此前的"编译失败"表述已由独立审查 F-02 纠正）；它们保留 `uncertain` 的理由是**语义/排版对齐风险**，不是编译器拒绝。
3. **覆盖缺口**（不得当成已覆盖）：本审计只覆盖支持表列出的函数名；`#sym.*` 符号库（数千项）没有被枚举，仍需 `uncertain` 兜底。若要关闭该缺口，需要 0.13.x 的符号表快照（可从编译器产物提取）再跑一轮同类审计。
4. `scr` 类偏斜的正确处置不是"补规则"，而是**保持 fail-closed**：一旦 Typlet 升级到新的 Typst 目标，必须重跑本审计，而不是假设规则仍然成立。
