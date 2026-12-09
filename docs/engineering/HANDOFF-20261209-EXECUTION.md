# 执行交接：编辑器行为、i18n 与静态资产源（2026-12-09）

本文件接替 `HANDOFF-20261209-EDITOR-BEHAVIOR-I18N-ASSETS.md`。上一轮交接的 10 项需求已在
本工作区实现；**没有 git commit/push**，也**没有真实 SiYuan 宿主验收**。新会话请先读
[计划 §9](PLAN-20261209-EDITOR-BEHAVIOR-I18N-ASSETS.md) 与 [证据 summary](evidence/UX-20261209/summary.json)。

## 0. 仓库与基线

- 工作目录：`/root/Projects/GitHub/siyuan-typst-plugin`；版本 0.1.4。
- 基线：`npm run typecheck` exit 0；`npm test` **2696 pass / 0 fail / 12 skip**；
  `npm run build:offline` exit 0（ABI 自检通过）；三个 Chrome 探针通过；
  `node scripts/verify-cdn-assets.mjs` **25/25** 资产与内置锁一致。
- 工作区包含本会话与上一会话的未提交改动；**不要 revert/checkout/stash**。未 commit/push。

## 1. 已实现（不要再重做，除非发现回归）

| # | 能力 | 入口文件 |
|---|---|---|
| 1 | 建式/包裹后焦点进输入框；全选折叠到末尾 | `src/editor/native-math-editor.ts` |
| 2 | 编辑期冻结渲染，关闭后只重渲一次；空输出保留占位/last-good | `src/index.ts`、`src/renderer/render-failure.ts` |
| 3 | Enter/Shift+Enter：finish/newline 可交换；完成后到下一行首/尾或新建行 | `native-math-editor.ts`（`enter`）、`index.ts`（`move_after_formula_finish`） |
| 4 | 失败三态 immediate/ghost/fallback；ghost 仅编辑中且有 last-good | `src/renderer/failure-policy.ts`、`index.ts` |
| 5 | 空公式占位（不建 Worker、不报基础设施错误、不回退 KaTeX） | `src/renderer/empty-formula-view.ts` |
| 6 | 面板“刷新”改为“自动刷新”（title/aria-label，不改行为） | `native-math-editor.ts`（`labels`）+ i18n |
| 7 | 面板“导出”接管：单格式直出、多格式菜单、WebP 不支持禁用 | `features/formula-export/export-menu.ts`、`export-actions.ts`、`index.ts` |
| 8 | 设置面板统一 b3 控件/布局/窄屏堆叠 | `features/settings/settings-layout.ts` + `index.ts` |
| 9 | i18n（zh/en 606/606，507 引用 0 缺失，无双语拼接）+ 错误去前缀 | `src/i18n/*`、全部 UI 模块、`renderer/diagnostic-view.ts` |
| 10 | 静态资产源 direct/jsDelivr：精确版本、内置锁、失败回退 direct、默认 direct | `typst/asset-source.ts`、`worker-client.ts`、`worker-service.ts`、`index.ts`、`scripts/verify-cdn-assets.mjs`、ADR-012 |
| 11 | Ctrl/Cmd+S 被消费，交宿主保存并提示 | `native-math-editor.ts` + `index.ts` |

## 2. 关键约束（改动前必读）

- `src/index.ts` 是单写者文件；本轮已接入 enter、失败三态、导出按钮、资产源、全部设置项与 i18n。
  修改后必须跑 `tests/renderer/render-preview.test.mjs`（VM require map 需登记新模块）与
  `tests/typst/index-entry.test.mjs`（源码形状断言）。
- i18n：用户可见文案只走 `t(key, params)`；zh/en key 集合必须一致；**禁止** `中文 · English`。
  `t()` 在缺 key 时回退 en_US 再回显 key；Node 测试无宿主时默认 zh_CN。
- 导出：`rasterizePng` 请求 WebP 后必须校验 `blob.type`；不匹配返回 null，不得把 PNG 当 WebP。
  菜单点击用 capture + `stopImmediatePropagation`，否则会触发宿主原生图片导出。
- 资产源：CDN 只服务 `scripts/assets-lock.json` 的 25 个资产；Worker 脚本/协议 `assetBaseUrl`/
  同源校验不动。任何 CDN 失败回退 direct；默认 direct；未过真机门禁不得宣称 CDN 可用。
- 历史存储硬上限不可放宽；公式编辑期冻结依赖 `data-editing="true"`（移动端没有该属性）。

## 3. 真实宿主复核（stock SiYuan 3.8.10 / browser-desktop）

已在远端临时 Docker（stock 3.8.10）+ 本地 Chromium 完成一轮复核，证据见
[real-host-20261209.json](evidence/UX-20261209/real-host-20261209.json) 与 `real-host-*.png`。已通过：
块/行内渲染、空公式占位（zh/en）、焦点与全选折叠、Shift+Enter 换行、Enter 完成并跳到下一块、
自动刷新改名、单/多格式导出菜单与 SVG/PNG 下载提示、设置布局 900/600/360、zh/en 界面、
immediate/fallback、编辑中输入不闪 KaTeX、陈旧 `data-editing` 恢复、Ctrl+S、CDN 失败回退 direct。

本轮真机发现并修复：编辑中宿主重绘为 KaTeX（last-good 恢复）、关闭后 `data-editing` 残留
（`onEditingChange` 显式状态）、`\t{...}` 尾部换行（包装识别 trimEnd）、fallback 掩盖显式
Typst 诊断（只服务非显式来源）。

**仍未覆盖，继续作为门禁**：移动端、IME 组合输入、Electron 桌面壳；ghost 模式；
CDN 全部 25 个资产在浏览器内成功（本网络部分 `network-or-blocked`，发布门禁 25/25 字节已过）；
导出文件二进制内容逐字节检查。

## 4. 验证命令

```bash
cd /root/Projects/GitHub/siyuan-typst-plugin
npm run typecheck
npm test
npm run build:offline
node scripts/test/inline-diagnostic-layout-probe.mjs
node scripts/test/indent-guides-probe.mjs
node scripts/test/settings-layout-probe.mjs
node scripts/verify-cdn-assets.mjs
```

## 5. 本会话新增/修改的主要文件

- 新增：`src/i18n/{index,zh_CN,en_US}.ts`、`src/renderer/failure-policy.ts`、
  `src/features/settings/{settings-layout,export-settings,asset-settings}.ts`、
  `src/features/formula-export/export-menu.ts`、`src/typst/asset-source.ts`、
  `scripts/verify-cdn-assets.mjs`、`scripts/test/settings-layout-probe.mjs`、
  `docs/engineering/ADR-012-ASSET-SOURCE-CDN.md`、`docs/engineering/evidence/UX-20261209/*`
- 修改：`src/index.ts`、`src/editor/native-math-editor.ts`、`src/renderer/diagnostic-view.ts`、
  `src/typst/{worker-client,worker-service,runtime-assets}.ts`、大量 UI 模块与测试、`docs/USAGE.md`。
- 未提交：`git status` 可见；不要清理。

## 6. 后续建议

1. 先按 §3 做真实宿主门禁，再把 CDN 从“实验”提升为可用。
2. Enter 焦点移动在真机确认后，可把 `move_after_formula_finish` 抽成独立模块并补宿主级测试。
3. 若宿主语言可运行中切换，`currentLocale()` 已按调用时读取，无需重载。
