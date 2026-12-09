# 2026-12-09 公式编辑体验补漏与“公式块消失”硬化

## 背景

- 远端现有 `siyuan` 容器原先运行 **0.1.4**；该 tag 不含 `src/features/settings/editor-settings.ts` 等本轮
  编辑体验模块，因此用户在旧页面看到的是“设置界面没有按要求改”。0.1.5 已覆盖安装到该容器，
  但浏览器需要重新加载页面才会加载新 `index.js`。
- 用户提供了 patched v3.8.12-p8 的实际控制台：`TypstCompileServiceError: renderer page info must expose
  finite positive point sizes` → 宿主回退 KaTeX → 节点留下 `data-render-typst` / `data-render` /
  `data-editing="true"` 但 `katex-display` 为空，块“消失”。这是 registry 路径必须硬化的真实证据。

## 目标

1. 0.1.5 设置面板确实展示原提示词的 6 项：自动建式、符号回退、Tab/空格缩进、缩进宽度、
   缩进对齐线、公式历史；保留 Ctrl/Cmd+S。
2. registry 路径遇到 `invalid-page-info` / 空输出时，**绝不再回退到空 KaTeX**；优先保留 last-good，
   否则呈现占位/诊断，并清掉陈旧的 `data-editing` 冻结。
3. 行内公式不因诊断/错误变成整行；给出可回归的断言。
4. 历史记录维持有界分片、压缩、五维淘汰；不引入大文件/一次性全量读取。

## Subagent 边界与 reasoning effort

| 工作 | 负责人 | 文件边界 | reasoning effort |
|---|---|---|---|
| WP-A registry 空输出/`data-editing` 硬化 | captain | `src/index.ts`, `src/renderer/empty-formula-view.ts`, `tests/renderer/**` | high |
| WP-B 设置面板与六项需求审计 | executor | `src/features/settings/**`, `src/i18n/**`, `tests/features/*settings*`；**不改 index.ts** | medium |
| WP-C 根因独立分析 | architect | 只读；不改文件；输出候选假设与最小验证 | high |
| WP-D 行内整行/历史边界复核 | executor（第二个） | 只读 + 测试；不改 index.ts；需要改时只写报告 | medium |
| WP-E 独立复核 | reviewer | 只读；不改被审代码 | high |

## 顺序

1. 并行：WP-C 读控制台/代码给出根因候选；WP-B 审计设置项；WP-D 审计行内与历史。
2. captain 按 WP-C 结论修 WP-A，并补回归。
3. WP-B 修复缺口（若有）并补测试。
4. WP-E 独立复核；captain 跑全量测试后提交。
