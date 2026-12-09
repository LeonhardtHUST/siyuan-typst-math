# 状态转移提示词（新会话首条消息可直接粘贴）

你是本仓库的工程队长/实现者。工作目录：`/root/Projects/GitHub/siyuan-typst-plugin`（Svelte/Solid? 不，TypeScript + Vite 的思源插件）。请先读本文件，再按“立即要做的事”推进；不要重新全量调研。

## 0. 项目与当前状态

- 这是 **Typst Math** 思源插件（`siyuan-typst-math`），当前 `package.json`/`plugin.json` 版本 **0.1.4**；本轮不要求发版、不 push、不 git commit（除非用户明确要求）。
- 最近两轮已完成大量改动但**尚未提交**；工作区本来就有别人的未提交修改（README/CREDITS/MARKETPLACE/plugin.json 等），**不要 revert/checkout/stash 任何文件**。
- 本机**没有真实思源宿主**可跑；验证只有 Node 单测、`tsc`、`vite build --offline` 和无头 Chrome 探针。任何“真机通过”都不能宣称。
- 最近一次验证基线（2026-12-09）：`npm run typecheck` exit 0；`npm test` **2616 pass / 0 fail / 12 skip**；`npm run build:offline` exit 0；两个 Chrome 探针通过。
- 计划与证据：
  - 本轮 10 项需求计划：[PLAN-20261209-EDITOR-BEHAVIOR-I18N-ASSETS.md](PLAN-20261209-EDITOR-BEHAVIOR-I18N-ASSETS.md)
  - 上一轮公式编辑体验计划：[PLAN-20261208-FORMULA-EDITOR-UX.md](PLAN-20261208-FORMULA-EDITOR-UX.md)
  - 证据目录：`docs/engineering/evidence/UX-20261208/`、`docs/engineering/evidence/UX-20261209/`（含“公式块消失”的真实 DevTools 根因）
  - 用户文档：`docs/USAGE.md`；发布说明候选：`RELEASE_NOTES.md`

## 1. 已完成（不要重做，除非发现回归）

### A. 公式编辑体验（上一轮）
- 行内公式诊断不再用块级 `<div>`（避免行内公式被撑成整行）；完整诊断在 `title`/`aria-label` 与草稿对话框。
- `$$`/`￥￥` 输入快捷建式（借宿主 `protyle.toolbar.setInlineMark`，失败 fail-closed）；空公式 Backspace/Ctrl+Z 回退符号（宿主 undo 优先）；设置开关 `editor.autoInlineMath` / `editor.restoreSymbols`。
- 公式编辑器缩进（宿主面板 Tab/Shift+Tab，tab/spaces、宽度、多行缩进/反缩进）与缩进对齐线（原生覆盖层 + 草稿镜像层）；设置 `editor.indentMode`/`indentWidth`/`indentGuides`。
- 有界公式历史：`src/features/formula-history/*`（codec/store/retention/capture/capture-context/restore/host-store/ui），`src/features/settings/history-settings.ts`；索引 ≤64 KiB、单文档 ≤720 KiB 默认（硬 768 KiB 负载/base64 ≤1 MiB）、总量 ≤16 MiB、≤100 文档、gzip+SHA-256；公式编辑器右上角历史入口 + 设置里的文档浏览器/清空；恢复为显式二次确认的“读—改—写—读回”，保留块 IAL。
- 防御性修复：`render-preview.ts` 只有 `clearRenderPreview` 自己的移除才算自有 mutation；`index.ts` 已认领但无输出节点最多自愈 3 次并清孤立 `data-render`。

### B. 本会话（2026-12-09）已落地
1. **“公式块消失”根因已从用户 DevTools 快照锁定**（详见证据 JSON）：
   - 编辑中宿主默认 refresh 更新 `data-content` 为半成品；插件立即重渲染 → `TypstCompileServiceError: renderer page info must expose finite positive point sizes`（`invalid-page-info`，零尺寸/空页面）→ 旧代码当基础设施错误，移除预览并回退 KaTeX → 宿主写入空 `.katex-display`，但旧 `data-render-typst`/`data-render` 仍在 → 公式视觉消失。
   - 另：半成品 `\t{` 未闭合时 `resolve_typst` 返回 null，旧代码清理认领并暴露 KaTeX。
2. 已修复：
   - `src/renderer/render-failure.ts`：`invalid-page-info`/`missing-result`/零尺寸消息归类 **empty-output**，不是 infrastructure。
   - `src/renderer/empty-formula-view.ts`：空源/空输出显示灰色圆角 `f_x` + “输入公式 / Type Formula”占位；不编译、不建 Worker；占位算已呈现（阻止同键无限重试）。
   - `index.ts`：编辑中（`data-editing="true"`）**冻结渲染**（enqueue/render/heal 全部跳过；关闭后 data-editing 移除触发一次最终渲染）；empty-output 保留上次成功/占位、保留认领、不回退空 KaTeX、同键不重试；编辑中 resolve null 不清认领；观察器监听 `data-editing`。
   - `native-math-editor.ts`：包装 textarea 前记录焦点/选区；包装后恢复焦点，并把宿主 `select()` 的全选折叠到末尾（修复“$f(x)$ 后一点就清空”）；**Ctrl/Cmd+S** 被消费并调用 `onSaveShortcut`（index 里调用宿主 `wysiwyg.flushPendingInput()` + 提示，不再弹浏览器保存页）。
   - 测试：空源占位（不编译）、invalid-page-info 不回退/不重试/换源重试、编辑冻结/关闭重渲、焦点/全选、Ctrl+S。

## 2. 用户的最新要求（新会话要实现；共 11 项）

1. **焦点/选择**：按 `$$` 建公式后焦点必须进输入框；`$f(x)$` 包裹后不能全选（一点就清空），光标应在 wrapped content 末尾。
2. **输入时渲染稳定**：公式编辑器输入过程中，公式元素的渲染视图不得上下抖动（编辑中冻结，关闭后一次更新）。
3. **Enter 语义**：Enter=完成（退出输入框并到：下一行开头 / 下一行末尾 / 新建一行；无下一行则新建），Shift+Enter=在框内换行；两者可在设置中交换。
4. **失败行为可选**：主语言（如 Typst）失败时：fallback 备选语言（KaTeX）/ 余辉（保留上次成功渲染、字体变灰；退出输入框后才显示编译错误）/ 不处理（立即呈现编译器结果）。
5. **空公式占位符**：灰色圆角方块 `f_x` + 约一个 space 后灰色提示“输入公式”（英文环境“Type Formula”）；不能报 `renderer page info ...` 基础设施错误。
6. **“刷新”改名**：公式块快捷操作中的“刷新”改为“自动刷新”（宿主面板 `[data-type="refresh"]`）。
7. **导出菜单**：公式块快捷操作“导出为图片”改为“导出”；点击弹 drop menu 选择 SVG/PNG/WebP；设置里可配可用格式，至少一项；只选一项时直接导出并同步按钮文案（如“导出为 PNG”）。WebP 不支持时该项禁用/说明。
8. **设置 UI**：统一思源风格组件（`b3-button`/`b3-select`/`b3-text-field`），修掉原生控件混用、按钮挤压、溢出、间距问题；响应式 900/600/360 宽可用。
9. **i18n**：不再中英拼接（禁止“中文 · English”）；用 `zh_CN`/`en_US` 字典 + `t()`，按 `window.siyuan.config.lang` 选择；报错去掉“Typst 编译基础设施错误：”等前缀，基础设施错误只显示 `error.name: error.message`（如 `TypstCompileServiceError: ...`），编译诊断保留 `[error] <位置>: 消息`。
10. **静态资产源**：设置项 `assets.source`：`direct`（服务器，现状）或 `jsDelivr CDN`（显示名）。CDN 只信任固定源+精确版本+内置 SHA-256 锁；worker/跨源/CSP/CORS 需先架构决策。未真机验证前默认 direct，不宣称 CDN 可用。
11. **Ctrl+S**（已实现，需真机复核）：焦点在公式输入框时 Ctrl/Cmd+S 不触发浏览器保存，而是交思源保存（当前实现：阻止默认 + `wysiwyg.flushPendingInput()` + 提示自动保存；若新会话决定改成提交公式，请评估宿主事务/撤销风险）。

## 3. 规划与子代理分派（新会话可用模型）

**用户约束：子代理只用 `deepseek-account/deepseek-v4.1-flash`**（旧 Session 的 allowlist 未生效；新会话应可用）。可用 reasoning effort：low/high/max。建议按复杂度分配：

| 工作包 | 角色 | effort | 写范围（互斥） | 说明 |
|---|---|---|---|---|
| WP-A 原生编辑器交互（#1/#2 hook/#3/#6/#11 复核） | builder | **max** | `src/editor/native-math-editor.ts` + 其测试 | 直接动宿主输入/焦点/保存，错了丢用户输入；优先级最高 |
| WP-B 渲染行为（#4/#5 三态、ghost、空占位） | builder | **high** | `src/renderer/empty-formula-view.ts`、`failure-policy.ts`、`diagnostic-view.ts`、tests；不改 index | 渲染分支多，需与现有缓存/诊断兼容 |
| WP-C i18n 基础 + 迁移 | builder | **max** | `src/i18n/*`、指定文案文件 | 跨文件 key 完整性与错误格式；工作量大 |
| WP-D 设置 UI 重排 | builder | **high** | `src/features/settings/settings-layout.ts` + CSS + 设置项迁移测试 | 只改包裹/布局/样式，不改行为 |
| WP-E1 资产源架构 | architect | **max** | 只读 + `docs/engineering/ADR-012-ASSET-SOURCE-CDN.md` | 跨源 worker/CSP/CORS/完整性信任锚 |
| WP-E2 资产源实现 | builder | **high** | `src/typst/asset-source.ts`、`plugin-asset-base.ts`、worker 引导、设置模块 | 按 ADR 实施；默认 direct，失败回退 |
| WP-F 导出菜单/格式 | builder | **high** | `src/features/formula-export/*`、WP-A 完成后的 `native-math-editor.ts` | 单/多格式菜单、WebP、最少一项 |
| WP-G index 接线 + 共享 schema | **队长（lead）** | — | `src/index.ts`、`src/features/settings/editor-settings.ts`、样式注入 | 单写者，避免冲突 |
| WP-H 独立复核 | reviewer | **max** | 只读 + 复核报告 | 输入不丢、冻结、失败三态、i18n、资产安全、设置布局 |

并发：观测到最多 2 个活动子代理槽位。顺序建议：
1. P1：WP-A + WP-E1（并行；文件不冲突）
2. P2：WP-B + WP-D（并行；index 由 lead 接）
3. P3：WP-C + WP-F（需 WP-D/WP-A 完成）
4. P4：WP-E2 + WP-H；lead 集成/全量验证。

子代理任务模板要求：仓库路径、必读文件、写范围、验收命令、不得 git commit、不得跑全量（reviewer/lead 跑）、失败 fail-closed。共享任务板写入 write scopes。

## 4. 关键文件与接口（不要踩的雷）

- `src/index.ts` 是 3k+ 行单文件，**只允许一个写者**；当前已接入：设置、诊断、输入规则、历史、编辑冻结、空输出/占位。改动后必须跑 `tests/renderer/render-preview.test.mjs`（VM 宿主 require map 需要登记新模块，缺模块会报 unexpected module）与 `tests/typst/index-entry.test.mjs`（源码形状断言，新增 ensureRenderPreview 计数已改 7）。
- `src/editor/native-math-editor.ts`：已有 indent/guide/onSourceChange/onSaveShortcut；**没有** Enter 语义、刷新改名、导出菜单接管——WP-A 负责。
- 渲染失败策略入口：`src/renderer/render-failure.ts` 当前只有 empty-output/infrastructure 分类；#4 三态要扩展这里与 index 的 compile-error 分支。
- 空公式入口：`render_block_request`/`render_inline_request` 已有空源短路与 empty-output catch；不要绕过 `data-typst-empty-output` 同键负缓存，否则会重现空白循环。
- 历史存储已实现且用户强调**绝对不能堆大文件/撑爆内存**：不要放宽 `defaultHistoryLimits`，不要引入“把所有历史读进内存”的路径；改设置默认要先读 `history-settings.ts` 与 `history/types.ts`。
- 设置面板当前是 index 内联构建；WP-D 应先抽 `settings-layout.ts`，再逐项迁移；保持 `write_settings_patch` 合并写与失败提示。
- 资产现状：`src/typst/plugin-asset-base.ts` 只接受站点相对前缀；`public/fonts|wasm` 在 gitignore，GitHub 仓库没有这些资产——jsDelivr 到底服务 npm 包还是 GitHub，必须按 ADR 核对，不要猜。
- i18n 不要用一个按钮写多语言；`t(key)` + 字典；缺 key 回退 en_US 并只 warn 一次。
- 宿主 `showRender` 在 emit 前 `textElement.select()`；插件包装会移焦点，必须保留“全选折叠到末尾”的逻辑。
- 编辑期冻结依赖宿主 `data-editing="true"`：不要把它当永久状态；关闭后必须触发一次扫描。
- 真机未验证：所有 CDN/Worker/CORS/CSP、Ctrl+S 宿主保存、Enter 焦点移动、失败三态、历史恢复并发，最终都要列真机门禁。

## 5. 验证命令

```bash
cd /root/Projects/GitHub/siyuan-typst-plugin
npm run typecheck
npm test                       # 基线 2616 pass / 0 fail / 12 skip，目标 0 fail
npm run build:offline          # 离线构建 + ABI 自检
node scripts/test/inline-diagnostic-layout-probe.mjs
node scripts/test/indent-guides-probe.mjs
```

改动后至少跑相关定向测试；集成/全量由 lead 或 reviewer 跑。真机没有二进制，不要编造。

## 6. 立即要做的事（建议）

1. 重新确认新会话子代理路由：`team_routes` 的 `deepseek-account/deepseek-v4.1-flash` 应可用；不可用则报告 Host allowlist，不要换模型绕过。
2. 先跑基线（typecheck/test）确认 2616/0/12 未被环境破坏。
3. 按 P1 派 WP-A + WP-E1；lead 同时把 #4/#5 的 settings schema 与 index 接线准备好（`editor.renderFailure`、`editor.enterAction`、`editor.swapEnterShiftEnter`、`editor.enterTarget`、`export.formats`、`assets.source`）。
4. WP-A 回来后 lead 接 index（Enter 行为需要 setter/callback；刷新改名需要 labels；Ctrl+S 已接）。WP-E1 ADR 回来后派 WP-E2。
5. 再 P2/P3/P4，最后 reviewer 独立复核 + `npm test`/build + 证据更新；真实宿主门禁单独列出。
