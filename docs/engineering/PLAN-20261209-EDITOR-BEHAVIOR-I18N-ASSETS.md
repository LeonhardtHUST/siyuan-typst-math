# 实施计划：公式编辑焦点/渲染稳定性、Enter 语义、空公式与失败模式、导出菜单、设置 UI、i18n 与静态资产源

- 状态：**提案 + 执行中**（本轮先完成 Phase 1；后续阶段按边界推进）
- 基线：上一轮 UX 工作已实现（2609+ 测试、typecheck 0、离线构建通过）；本计划针对用户在实际使用中提出的 10 项问题
- 范围：仓库内可完成的工作。**未在真实 SiYuan 宿主验收**；CDN/CORS/Worker 跨源等宿主外行为单列门禁。

---

## 0. 根因/现状（已核对）

| # | 现象 | 已核对的代码事实 | 根因判断 |
|---|---|---|---|
| 1 | 建公式后焦点不在输入框；`$f(x)$` 包裹后整段被选中，一点就清空 | 宿主 `showRender` 先 `textElement.select()`（[toolbar/index.ts:2036](../../tmp/siyuan-src/app/src/protyle/toolbar/index.ts#L2036)），再 emit `open-noneditableblock`；插件 `createEditor` 随后把 textarea `insertBefore/appendChild` 搬进 wrapper（[native-math-editor.ts:1060](../../src/editor/native-math-editor.ts#L1060)），移动焦点元素会导致失焦；selection 仍是全选 | **插件包装破坏焦点 + 未处理全选**。修复：记录移动前 `activeElement` 与 selection；包装后恢复焦点；若 selection 覆盖整个 value，折叠到末尾（新公式/包裹公式都适用） |
| 2 | 输入时渲染视图上下抖动 | 宿主公式编辑器默认开启 refresh（`block__icon--active`），输入会更新 `data-content`（[toolbar/index.ts:1795](../../tmp/siyuan-src/app/src/protyle/toolbar/index.ts#L1795)）；插件观察 `data-content` 变化即重渲染（[index.ts process_mutations](../../src/index.ts)），SVG 高度随半成品变化 | **编辑期间不应重渲染**。修复：native editor 暴露 `onEditingChange(open, element)`；index 维护 editing 集合，编辑期间跳过扫描/自愈/重渲染，只做历史捕获；关闭后只重渲染一次 |
| 3 | Enter 不能“输入完毕”，Shift+Enter 不能稳定换行 | 宿主 textarea 的 keydown 只处理 Esc/⌘↩/Tab/候选；Enter 走浏览器默认换行 | 插件在捕获阶段接管，按设置执行 finish/newline；finish 用宿主 Escape 提交，再按目标移动焦点 |
| 4 | 失败行为不可选 | 目前显式 Typst 编译失败直接呈现诊断；全局默认可静默回退 KaTeX | 新增三态：`fallback` / `ghost`（编辑期间保留上次成功 SVG 置灰，退出后才显示报错）/ `immediate` |
| 5 | 空公式直接报基础设施错误 | 空源仍走 Typst 模板编译，`renderer page info must expose finite positive point sizes` | 空/纯空白源在进入编译前短路为占位符，不创建 Worker 任务 |
| 6 | “刷新”措辞 | 宿主面板 header 的 `[data-type="refresh"]` 文案来自宿主语言 | 插件增强时重命名该按钮为“自动刷新 / Auto refresh” |
| 7 | 导出为图片不可选格式 | 宿主面板 header 的 `[data-type="export"]` 调宿主图片导出；插件已有 SVG/PNG 导出模块，无 WebP | 接管该按钮：设置里选可用格式（SVG/PNG/WebP，至少 1）；>1 种弹菜单，=1 种直接导出并同步按钮文案 |
| 8 | 设置界面布局混乱 | 设置项 `actionElement` 混用原生 input/button，宽度不受控、按钮并排溢出（附件 image.png） | 统一用 `b3-*` 组件 + 响应式两列/堆叠布局 + 统一间距；文件选择等原生控件加统一容器与说明 |
| 9 | 中英混杂、报错冗长 | 现有文案大量 `中文 · English` 拼接；`describeOutcome` 前缀“Typst 编译基础设施错误：” | 引入 i18n 字典（zh_CN/en_US）+ `t()`；所有用户可见字符串单语；错误只保留原始 `TypstCompileServiceError: ...`/诊断行，去掉中文前缀与双语拼接 |
| 10 | 静态资产只能同源 | `resolveTypstPluginAssetBase` 只接受站点相对前缀；worker/wasm/fonts 全走 `/plugins/` | 新增 `assets.source: direct | jsdelivr`；CDN 只用于**静态数据资产**，worker 引导与完整性链需架构确认（见 §4） |

---

## 1. 目标与默认值

| 设置键 | 类型/取值 | 默认 | 说明 |
|---|---|---|---|
| `editor.enterAction` | `"newline" \| "finish"` | `"newline"`（保持现状） | Enter 的默认动作；配合 `editor.swapEnterShiftEnter` 交换 |
| `editor.swapEnterShiftEnter` | boolean | `false` | true 时 Enter=换行、Shift+Enter=完成 |
| `editor.enterTarget` | `"nextLineStart" \| "nextLineEnd" \| "newLine"` | `"nextLineEnd"` | 完成后的焦点去向 |
| `editor.renderFailure` | `"immediate" \| "ghost" \| "fallback"` | `"immediate"`（与当前行为一致） | 编译失败行为 |
| `export.formats` | 至少 1 项，子集 `["svg","png","webp"]` | `["png"]` | 面板导出按钮可用格式 |
| `assets.source` | `"direct" \| "jsdelivr"` | `"direct"` | 静态资产来源；切换后需重载页面 |
| `editor.emptyPlaceholder` | 不开放 | 总是 | 空公式占位符（灰色圆角方块 `f_x` + 提示“输入公式 / Type Formula”） |

所有设置仍走 `write_settings_patch` 合并写；非法值逐字段回落；设置页 i18n 化后不再显示 `中文 · English` 双拼。

---

## 2. 设计（按问题）

### 2.1 焦点与选择（#1）

- `createEditor` 在搬动 textarea 前记录：`activeElement === textarea`、`selectionStart/End`。
- 包装完成后：若原本聚焦，`textarea.focus({preventScroll:true})`；
  - 若 `selectionStart === 0 && selectionEnd === value.length && value.length > 0` → 折叠到末尾（避免“一点清空”）；
  - 否则保留原 selection。
- 宿主 `showRender` 的 `select()` 仍会发生，但被上述逻辑纠正；对新创建的空公式也保证焦点在输入框。
- 验收：fake DOM 断言「全选→末尾」「失焦→恢复」；真机门禁另列。

### 2.2 编辑期间冻结渲染（#2）

- native editor 新增 `onEditingChange?: (open: boolean, element: HTMLElement) => void`，在 enhance 成功/ dispose 时调用。
- index 维护 `editing_formula_elements = new WeakSet/Map`，并提供 `is_editing(element)`：
  - `process_mutations`：编辑中的公式仍捕获历史，但跳过 `enqueue_scan`/`heal`；
  - `render_gate`/`ensureRenderPreview` 入口：编辑中且已有输出→直接返回 committed；无输出→允许一次占位/上次结果，不重编译；
  - 编辑器关闭：清标记 + 对该元素 `enqueue_scan` 一次（提交后的最终源）。
- 效果：输入过程中公式 SVG 不重挂、不改变高度；关闭编辑器后才按最终结果更新。

### 2.3 Enter/Shift+Enter（#3）

- 在 native editor 的 keydown 捕获（候选处理之后、其他快捷键之前）执行：
  - 解析 `finish` 与 `newline`：`swapEnterShiftEnter` 决定 Enter/Shift+Enter 哪个是 finish；
  - finish：`preventDefault + stopImmediatePropagation` → 向 textarea 派发合成 `Escape` 让宿主走 closeRender/commit（只提交一次）→ 微任务后按 `enterTarget` 移动焦点：
    - `nextLineStart/nextLineEnd`：找公式块的下一个块；有可编辑内容则设置 Range 到首/尾；没有则回退为 `newLine`；
    - `newLine`：向当前 editable 派发合成 Enter（宿主自己的段落创建），失败则不猜 DOM、保留宿主默认焦点；
  - newline：`preventDefault + stopImmediatePropagation` → 在选区插入 `\n`（写 value + selection + 合成 input），不触发宿主“关闭”。
- IME 组合期一律放行；只读/禁用不接管；候选列表打开时 Enter 仍确认候选（现有优先级最高）。
- 设置页提供“交换 Enter 与 Shift+Enter”开关；默认保持现状（Enter 换行）。

### 2.4 失败行为（#4）

- 在 `render_block_request` / `render_inline_request` 的 compile-error 分支按 `editor.renderFailure`：
  - `immediate`：现状（诊断面板/标记）。
  - `ghost`：若 shadow 已有上次成功 SVG：保留它，加 `data-typst-ghost="1"`（CSS：灰度/半透明），不挂错误面板；编辑期间即使新编译失败也保持；编辑器关闭时清 ghost 并重扫 → 以 `immediate` 呈现最终错误。没有 last-good 时退化为 `immediate` 的行内标记。
  - `fallback`：走现有 KaTeX 回退路径（`request_katex_fallback` / `mark_katex_fallback`），显式 Typst 也允许回退；回退后不再重试直到源变化；状态提示一次。
- 历史捕获不受影响；失败结果不进 SVG 缓存。
- 测试：三种设置 × 有/无 last-good × 编辑中/关闭后。

### 2.5 空公式占位符（#5）

- 新增 `renderer/empty-formula-view.ts`：`presentEmptyFormula(element/display)`：
  - shadow 内渲染 `span.typst-empty`：灰色圆角方块（宽度约 1.6em，高约 1.6em，`border:1px dashed` 或浅底）内含 `f_x`，右侧 `span` 提示“输入公式 / Type Formula”；
  - 行内保持 `display:inline`，块级用块居中；`aria-label`；不进入复制文本；
  - 元素标记 `data-typst-empty="1"`，不写 `data-render-typst`（避免与真实渲染混淆）。
- 渲染入口：`resolved.content.trim()===""` 且 math 模式（非 raw）→ 直接 presentEmptyFormula，返回 committed，不排队编译、不创建 Worker；`data-content` 变为非空后正常渲染并清标记。
- 空块/空行内都可双击打开编辑器；占位符本身不产生诊断。
- 测试：无 Worker job、占位符结构/尺寸、非空替换、导出时跳过占位符（或明确拒绝）。

### 2.6 刷新按钮重命名（#6）

- 在 native editor enhance 中查找面板 header `[data-type="refresh"]`：更新 `aria-label`、`title` 与 tooltips 文案为 i18n 的“自动刷新 / Auto refresh”；不改变宿主刷新行为。
- 恢复时（dispose）还原原标题。

### 2.7 导出菜单（#7）

- 接管面板 header `[data-type="export"]` 的点击：
  - 读取 `export.formats`；若 1 项：直接执行对应导出（SVG 复制/下载？按现有语义：导出文件），按钮 `title/aria-label` 显示“导出为 PNG / Export as PNG”；
  - 多选：弹出插件自建菜单（非原生 select），逐项“导出为 SVG/PNG/WebP”；
  - 格式：SVG 用现有序列化；PNG 用现有 3× 光栅；**WebP** 扩展 `rasterizePng` 的 mime 参数（`image/webp`，浏览器支持时；不支持则菜单项禁用并说明）。
- 设置项：3 个 checkbox，至少保留 1 项（取消最后一项时回滚并提示）。
- 不改宿主原生“导出图片”的代码路径；只接管按钮。
- 测试：单格式直出、多格式菜单、最少一项约束、WebP 不支持分支、按钮文案。

### 2.8 设置界面（#8）

- 新增 `src/features/settings/settings-layout.ts` + CSS（注入到既有 style 元素）：
  - `.typst-settings-row`：两列（说明 + 控件），窄屏 `<720px` 自动堆叠；
  - `.typst-settings-control`：统一 `display:flex; flex-wrap:wrap; gap:8px; align-items:center;`，控件最大宽度 100%；按钮 `b3-button`，输入 `b3-text-field`，下拉 `b3-select`；
  - 文件选择等原生控件放入 `.typst-settings-native`（边框/内边距与 b3 一致）；
  - 所有条目使用统一 `title/description/actionElement` 包裹，消除并排溢出。
- 迁移现有全部设置项（渲染档位、轻量、预设、字体、包、编辑器、历史、资产源、导出格式）；不改功能语义。
- 验收：Chrome 探针/截图（宽 900/600/360）无横向溢出、按钮不重叠、文本不截断；单元测 DOM 结构。

### 2.9 i18n 与错误文案（#9）

- 新增 `src/i18n/{index,zh_CN,en_US}.ts`：扁平 key、`t(key, params)`、`currentLocale()`（`window.siyuan.config.lang` → `navigator.language` → `zh_CN`）；缺 key 回退 en_US 并只 warn 一次。
- 迁移范围（用户可见）：设置页全部文案、公式编辑器对话框、原生面板提示/按钮、块菜单/文档菜单、历史面板、导入导出提示、错误/确认消息；开发者日志保持原文。
- 错误：删除 `Typst 编译基础设施错误：`、`Typst 编译失败：N 个错误` 等中文/双语前缀；基础设施错误原样显示 `error.name: error.message`（如 `TypstCompileServiceError: ...`）；编译诊断行保留 `[error] <位置>: 消息`。
- 设置页语言随宿主 `lang`；不提供插件语言下拉（避免与宿主冲突）。
- 测试：字典 key 完整性（zh/en 同集合）、`t()` 插值、错误格式化去前缀、抽样 UI 文案单语。

### 2.10 静态资产源（#10）

- **先由 architect 出只读设计**（§4 WP-E1），关键未决：worker 跨源引导、完整性信任锚、CSP/CORS、版本钉住、失败回退。
- 方向（待架构确认）：
  - `assets.source=direct`：现状；
  - `assets.source=jsdelivr`：从 npm 包版本（非 GitHub 仓库，因 `public/` 资产不入库）按精确版本取资产；
  - 编译内置 `assets-lock.json` 作为 SHA-256 信任锚（不信任 CDN 返回的清单）；fetch 禁止重定向、HTTPS、固定允许源；
  - worker 仍从同源引导，或 blob wrapper 动态 import CDN worker（需验证 CSP/CORS）；失败自动回退 direct 并在设置页显示原因；
  - 切换后提示“重新加载页面生效”。
- 未验证前该设置默认 direct，且不宣称 CDN 已在宿主可用。

---

## 3. 模块边界与文件所有权

| 工作包 | 文件 | 所有者 |
|---|---|---|
| WP-A 原生编辑器交互（#1/#2 hook/#3/#6） | `src/editor/native-math-editor.ts`；`tests/editor/native-math-editor.test.mjs` | builder |
| WP-B 渲染行为（#4/#5） | 新增 `src/renderer/empty-formula-view.ts`、`src/renderer/failure-policy.ts`（纯逻辑）；`src/renderer/diagnostic-view.ts`；相关 tests；**不改 index.ts** | builder |
| WP-C i18n 基础 + 迁移 | 新增 `src/i18n/*`；设置面板/对话框/历史 UI/菜单的文案文件；**不改 index.ts 结构**（由 WP-F 接线） | builder |
| WP-D 设置布局 | 新增 `src/features/settings/settings-layout.ts` + CSS；迁移设置项（由 lead 合并到 index） | builder |
| WP-E1 资产源架构 | 只读：`docs/engineering/ADR-012-ASSET-SOURCE-CDN.md` | architect |
| WP-E2 资产源实现 | `src/typst/asset-source.ts`、`plugin-asset-base.ts`、worker 引导、设置模块；由 lead 接线 | builder |
| WP-F 导出菜单/按钮文案 | `src/features/formula-export/*`、`native-math-editor.ts`（在 WP-A 之后） | builder |
| WP-G index 接线 + 共享设置 schema | `src/index.ts`、`src/features/settings/editor-settings.ts`、样式注入 | **lead** |
| WP-H 独立复核 | 只读 + 复核报告 | reviewer |

冲突规则：同一时间只允许一个所有者写 `native-math-editor.ts`、`index.ts`、`editor-settings.ts`；子代理不得改他人工作包文件，不得 git 提交。

---

## 4. Subagent 分派（角色/模型/effort/边界）

会话可用路由（Host allowlist）：`dsh-opencode-go/deepseek-v4.1-flash`(low/high/max)、`glm-5.4`(low/high/max)、`glm-5.3-flash`、`minimax-m4`。并发槽位 2。

| 阶段 | 工作包 | 角色 | 路由 | 理由 | 写范围 | 依赖 |
|---|---|---|---|---|---|---|
| P1 | WP-A 焦点/Enter/编辑冻结 hook/刷新改名 | builder | `glm-5.4/max` | 直接操作宿主编辑器事件与焦点，错了会丢用户输入，给最高档 | `native-math-editor.ts` + 其测试 | 无 |
| P1 | WP-E1 资产源架构 | architect | `glm-5.4/max` | 跨源 worker/CSP/完整性信任锚是架构决策，需要独立推演 | 只读 + ADR 文档 | 无 |
| P2 | WP-B 空公式 + 失败模式 | builder | `glm-5.4/high` | 渲染分支多、需要与现有缓存/诊断兼容，但不直接改宿主 | `renderer/empty-formula-view.ts`、`failure-policy.ts`、`diagnostic-view.ts`、tests | P1 不需要，但 index 接线等 lead |
| P2 | WP-D 设置布局 | builder | `glm-5.4/high` | 视觉/结构重排，需看截图与现有设置项；可独立成模块 | `settings-layout.ts` + CSS + 设置项迁移测试 | 无 |
| P3 | WP-C i18n 基础+迁移 | builder | `glm-5.4/max` | 跨文件文案迁移、key 完整性要求高；错误格式涉及测试 | `src/i18n/*` + 指定文案文件 | 需 WP-D 的 key 定的布局结构 |
| P3 | WP-F 导出菜单/格式 | builder | `deepseek-v4.1-flash/high` | 机械扩展 + 菜单状态，风险中等 | `formula-export/*`、WP-A 完成后的 `native-math-editor.ts` | WP-A 完成 |
| P4 | WP-E2 资产实现 | builder | `glm-5.4/high` | 按 ADR 实现 URL/完整性/回退；需谨慎但设计已定 | `typst/asset-source.ts`、`plugin-asset-base.ts`、worker 引导、测试 | WP-E1 ADR + lead 设置接线 |
| P4 | WP-H 复核 | reviewer | `glm-5.4/max` | 独立检查焦点/输入不丢、冻结、失败策略、i18n key、资产安全 | 只读 + 复核报告 | 全部实现 |
| 全程 | WP-G 接线/schema/集成/验证 | **lead** | — | 单写 index.ts 与共享设置；避免多写冲突 | `index.ts`、`editor-settings.ts`、样式、集成测试 | 各阶段交付 |

Reasoning effort 说明：
- **max** 只给两类：直接改宿主输入路径（WP-A）、跨源资产信任链（WP-E1/E2 与复核）、大范围 i18n 迁移（WP-C）。
- **high** 给渲染分支/UI 布局/导出实现：有明确边界但需要细节。
- 不给 low：本轮任务均会直接触达用户可见行为或安全边界。
- 同一阶段最多 2 个子代理；P1 先跑，避免 `native-math-editor.ts` 冲突；P2/P3 再流水并行。

---

## 5. 验证计划

| 层级 | 内容 |
|---|---|
| 单元 | WP-A 焦点/selection/Enter/冻结回调；WP-B 空源不建 job、三态失败、ghost 生命周期；WP-C 字典 key 完整性与错误格式；WP-D 布局 DOM；WP-F 格式菜单/最少一项；WP-E2 URL/完整性/回退 |
| 类型/构建 | `npm run typecheck`、`npm run build:offline` |
| 全量 | `npm test` 基线 2611/0/12，目标 0 fail |
| 无头 Chrome | 设置页宽 900/600/360 的布局截图与溢出断言；空公式占位符尺寸；导出菜单交互 |
| 真机（后续） | stock Linux / patched Web：建式焦点、输入不抖动、Enter 三去向、失败三态、空公式、导出菜单、设置布局、语言、CDN 资产（CORS/CSP/Worker） |
| 证据 | `docs/engineering/evidence/UX-20261209/`（每包 JSON/截图），汇总 summary |

---

## 6. 风险与回退

| 风险 | 控制 |
|---|---|
| 焦点/selection 修复与宿主 select 竞争 | 仅在一次包装后纠正；保留非全选 selection；IME 期间不干预 |
| 编辑冻结导致用户看不到最新公式 | 关闭编辑器立即重扫；冻结只覆盖“编辑中”且已有输出 |
| Enter 完成误提交/重复提交 | 合成 Escape 只派发一次；标志位防重入；失败不改 DOM |
| ghost 模式隐藏错误造成误解 | 只在编辑期间；退出立即显示错误；设置页说明 |
| 空公式占位符与宿主空块删除 | 不改 `data-content`；占位符只在插件 shadow 内；宿主行为不变 |
| i18n key 缺失/回退错语言 | zh/en key 集合测试；缺 key 回退 en 并 warn；宿主 lang 优先 |
| 设置 UI 重排破坏现有功能 | 只改包裹/布局与文案，不改行为；逐项迁移 + 结构测试 |
| CDN 供应链/CORS/Worker | 默认 direct；HTTPS+固定源+内置摘要锚；失败显式回退；真机验证前不宣称可用 |
| 子代理并发写冲突 | 文件所有权表；index.ts 仅 lead；每阶段最多 2 个 |

---

## 7. 交付顺序（本轮）

1. 本计划（本文件）。
2. P1：WP-A + WP-E1 并行；lead 同时扩展 `editor-settings.ts` schema（enter/renderFailure/export/assets 键）与冻结/占位的 index 接线骨架。
3. P2：WP-B、WP-D；lead 合并。
4. P3：WP-C、WP-F；lead 合并。
5. P4：WP-E2 + 复核；lead 全量验证与证据。

> 说明：本轮先完成 P1 并报告；后续阶段按实际子代理产出推进。所有“真机未验证”项目在最终报告里单独列出。


---

## 8. 实机证据更新：“公式块消失”根因（2026-12-09）

用户提供了 Chrome DevTools 快照与控制台，关键事实：

- 失效块仍有 `data-render-typst`、`data-render="true"`、`data-typst-layout="measured"`、`data-editing="true"`，但子节点只剩 `div.katex-display > span + span.protyle-cursor`（**插件预览容器已被移除，宿主空容器留下**）。
- 控制台反复出现：
  `[typst] 注册表渲染失败，回退 KaTeX: TypstCompileServiceError: renderer page info must expose finite positive point sizes`，
  以及 `mutation render rejected` / `scan render rejected` 同错误；宿主侧重复 `Math renderer failed, fallback to KaTeX: Error: renderer declined`。
- 另一条 `块公式视口测量未完成，保留原始尺寸: unmeasured getBBox returned no positive-area ink`，说明渲染产物本身是空/零尺寸。

结论（可区分假设）：

1. **编辑期间宿主把 `data-content` 更新为半成品源**（公式编辑器默认开启 refresh），插件观察器立即重渲染；若此时得到 `invalid-page-info`（空页面/零尺寸），旧代码把它当基础设施错误 → 移除预览/回退 KaTeX → 宿主写入空 `.katex-display` → 节点留下旧认领标记但视觉消失。
2. 重试链（mutation/scan）对同一源反复尝试，每次都触发同样的空输出，表现为反复 `renderer declined`。
3. 部分情况下源是未闭合 `\t{`，`resolve_typst` 返回 null，旧代码直接清理认领并暴露 KaTeX —— 编辑中同样会擦除公式。

本轮已落地的修复（含测试）：

- 新增 `renderer/render-failure.ts`：把 `invalid-page-info` / `missing-result` / 零尺寸消息归类为 **empty-output**，不是基础设施错误。
- 新增 `renderer/empty-formula-view.ts`：空源/空输出显示 `f_x` + “输入公式 / Type Formula”占位（#5），不创建 Worker；占位算作已呈现，挡住同键无限重试。
- `index.ts`：
  - 编辑中（`data-editing="true"`）**冻结渲染**（扫描入口 + render 入口 + 自愈），关闭后 `data-editing` 移除触发一次最终渲染；
  - empty-output 捕获分支保留上次成功/占位、保留认领、清除 `data-typst-katex-fallback` 风险，不回退空 KaTeX；
  - 同键已完成 empty-output 不再重复编译；
  - 编辑中 `resolve_typst` 为 null（半成品 `\t{`）不清认领、不暴露 KaTeX；
  - 观察器新增 `data-editing` 监听。
- 焦点/选择（#1）：native editor 在包装 textarea 前记录焦点/选区；包装后恢复焦点，全选折叠到末尾；Ctrl/Cmd+S 被拦截并交宿主保存回调（新增 `onSaveShortcut`）。
- 新增测试：空源占位、invalid-page-info 不回退/不重试/换源重试、编辑冻结与关闭后重渲、焦点/全选、Ctrl+S。

仍未完成：其余 7 项（Enter 语义、失败三态、导出菜单、设置 UI、i18n、资产源、刷新改名）在 §2–§4 计划中；本轮未动。

### Subagent 路由约束更新

用户要求“subagents 只能用 `deepseek-account/deepseek-v4.1-flash`”。本 Session 实测仍被 Host 拒绝：
`route "deepseek-account/deepseek-v4.1-flash" is not in the Host model-selection allowlist` /
`LLM provider "deepseek-account" is not allowed for this Session`。
按策略没有改用其它模型替代；需要**重启/新建一个包含该 provider 的 Session** 后再按 §4 分派。
在此之前由队长直接实现，不把自评当独立复核。

---

## 9. 执行结果（2026-12-09，本会话）

状态：**#3–#10 已实现并附验证；未在真实 SiYuan 宿主验收，也未 git commit/push。**

| # | 交付 | 关键文件 | 验证 |
|---|---|---|---|
| 1 | 焦点/全选修复（上一轮） | `src/editor/native-math-editor.ts` | fake DOM + 真机待验 |
| 2 | 编辑期冻结渲染（上一轮） | `src/index.ts`、`render-failure.ts` | 集成测试；真机待验 |
| 3 | Enter / Shift+Enter 语义 + 完成后焦点 | `native-math-editor.ts`（`enter` 选项、单次合成 Escape、newline 插入）、`index.ts`（`resolve`、`move_after_formula_finish`） | 67 项 native 测试 + 集成；真机待验（合成 Escape、宿主异步提交、insert-after 按钮） |
| 4 | 失败三态 immediate / ghost / fallback | `renderer/failure-policy.ts`、`index.ts` block/inline 分支、样式 | 三态集成测试（有/无 last-good、编辑中/关闭后、显式 Typst fallback） |
| 5 | 空公式占位（上一轮） | `renderer/empty-formula-view.ts` | 空源不建 job、零尺寸保留占位 |
| 6 | “刷新”→“自动刷新” | `native-math-editor.ts` 的 `labels` + `index.ts` | title/aria-label 改名与 dispose 恢复测试 |
| 7 | 导出菜单 SVG/PNG/WebP | `features/formula-export/export-menu.ts`、`export-actions.ts`（mime）、`index.ts`（面板接管、下载适配） | 17 项菜单测试 + 27 项 raster 测试；真机菜单定位/WebP 待验 |
| 8 | 设置 UI 思源化 | `features/settings/settings-layout.ts` + `index.ts` 全部条目归一 | 单测 + Chrome 探针 900/600/360 无溢出/无重叠；真机设置窗口待验 |
| 9 | i18n 与错误精简 | `src/i18n/{index,zh_CN,en_US}.ts`、全部 UI 模块、`diagnostic-view.ts` | 606/606 key 对齐、507 个引用 0 缺失、无双语文案；编译错误保留 `[error] <位置>: 消息`，基础设施错误 `name: message` |
| 10 | 静态资产源 direct/jsDelivr | `typst/asset-source.ts`、`worker-client.ts` 回退、`worker-service.ts`、`index.ts`、`runtime-assets.ts`、`scripts/verify-cdn-assets.mjs`、ADR-012 | 25/25 CDN 资产与内置锁逐字节一致；CDN 失败回退 direct 测试；默认 direct；真机 CSP/CORS 待验 |
| 11 | Ctrl/Cmd+S（上一轮） | `native-math-editor.ts` + `index.ts` | 拦截测试；宿主保存待验 |

### 验证（真实执行）

- `npm run typecheck` → exit 0
- `npm test` → **2696 pass / 0 fail / 12 skipped**（基线 2616）
- `npm run build:offline` → exit 0（ABI 自检通过）
- Chrome 探针：inline 诊断 1 行/92.2px、块级 3 行/740px；缩进对齐线 41/41；设置布局 900/600/360 全过
- `node scripts/verify-cdn-assets.mjs` → 0.1.4 的 **25/25** 资产 size+SHA-256 与锁一致

### 架构决策（ADR-012 落地）

- CDN 只服务内置锁里的 25 个静态资产；Worker 脚本、协议 `assetBaseUrl`、同源校验不变。
- 只允许 `https://cdn.jsdelivr.net/npm/siyuan-typst-math@<精确 X.Y.Z>/`；版本来自 `plugin.json`；拒绝 latest/范围/预发布。
- 主线程逐文件 size+SHA-256 校验后下发，Worker 复验；任一 CDN 失败本会话回退 direct，复用已校验字节，不重建 Worker、不降级 KaTeX。
- 已知事实：0.1.4/0.1.1 的 npm 包含 wasm/fonts/worker；0.1.0 不含运行时资产（旧打包），只会回退 direct。
- **未通过真机门禁前不得对外宣称 CDN 可用**（宿主 CSP、jsDelivr 可达性、Electron/移动差异均未验）。

### 真机待验清单（未验证，不得当通过）

1. 建公式/包裹公式后的焦点与全选折叠；输入过程无上下抖动。
2. Enter/Shift+Enter 三去向（下一行开头/末尾/新建）与交换设置；合成 Escape 是否在宿主同步提交；insert-after 按钮在真实面板可用。
3. 三态失败：ghost 置灰、关闭后显示错误；fallback 对显式 Typst 生效；移动端无 `data-editing` 的路径。
4. 面板导出按钮：单格式直出、菜单定位/焦点、WebP 编码/降级。
5. 设置面板 900/600/360 实际窗口、主题与缩放。
6. 宿主语言切换后的所有界面；错误行格式。
7. CDN：真实宿主 CSP/网络可达性、CORS、回退后仍渲染 Typst（不是 KaTeX）、无 cookie/无跳转。
8. Ctrl+S 宿主保存与撤销行为、历史恢复并发。

证据：`docs/engineering/evidence/UX-20261209/summary.json`、`asset-source-cdn.json`、`settings-layout.json`、`ADR-012-ASSET-SOURCE-CDN.md`。

---

## 10. 真实宿主复核（2026-12-09，stock SiYuan 3.8.10 / browser-desktop）

环境：远端临时 Docker `typst-verify-20261209`（镜像 `ghcr.io/leonhardthust/siyuan:v3.8.10`，stock），
本地 Chromium 158 经同源代理 + SSH 隧道访问；插件静态资产由同源代理从**同一构建产物**提供
（大文件经 SSH 隧道过慢的补偿，不改变插件逻辑；未注入宿主 CSP）。工作区/容器验证后已删除。
证据：[real-host-20261209.json](evidence/UX-20261209/real-host-20261209.json) 与四张截图。

### 10.1 通过项

- 块/行内公式渲染：行内 viewBox `0 0 29 22`，块级 `0 0 69 14`，无 KaTeX 回退。
- 空公式：行内占位 `f_x 输入公式`（zh）/ `f_x Type Formula`（en），`data-typst-empty-formula=1`，不建 Worker 任务。
- 焦点/全选：宿主 textarea 聚焦，selection 在末尾（19–19），不是全选。
- Enter：Shift+Enter 在框内插入换行且面板保持；Enter 关闭面板并把焦点放到下一块（NodeMathBlock），
  保存的 `\t{...}\n` 仍能渲染（修复了尾部换行导致包装识别失效的问题）。
- “自动刷新”：按钮 title/aria-label 均为“自动刷新”，标记 `data-typst-auto-refresh-label=1`。
- 导出：单格式按钮“导出为 PNG”，点击不开菜单并提示“已导出 PNG 文件”；多格式按钮“导出”，
  菜单三项（SVG/PNG/WebP），点击 SVG 提示“已导出 SVG 文件”；Chromium 下 WebP 项可用。
- 设置布局：21 个插件行，900/600/360 宽均无横向溢出/按钮重叠/0 宽控件；≤720 纵向堆叠；截图见证据。
- i18n：宿主 en 时空公式提示为 `f_x Type Formula`，设置项为英文（Math render mode / Export formats / Static asset source）；
  宿主 zh 时恢复中文；编译错误只显示 `[error] <1:1-1:8>: ...`，无中文前缀。
- 失败模式：immediate 下显式 Typst 错误显示诊断；fallback 下显式 Typst 仍显示诊断（不再被 KaTeX 解析错误掩盖），
  非显式 LaTeX（typst-first 文档里的 `\frac{1}{2}`）回退到宿主 KaTeX 并成功渲染。
- 编辑稳定性：在宿主 textarea 输入后，宿主把节点重绘为 KaTeX，插件用 last-good SVG 恢复预览；
  编辑期间无 KaTeX 错误、容器高度保持 20.359px。
- 陈旧 `data-editing`：stock 3.8.10 关闭面板后可能残留 `data-editing="true"`；显式生命周期
  （`onEditingChange`）让插件不再永久冻结，关闭后预览恢复、无 KaTeX 错误。
- Ctrl/Cmd+S：被消费，提示“思源会自动保存笔记；公式内容在关闭编辑面板时写入。”，面板保持打开。
- 资产源：`direct` 时 0 个 CDN 请求、28 个同源插件请求、2 个 wasm；`jsdelivr` 时观察到 11 个 CDN 请求
  后因 `network-or-blocked` 回退，提示“静态资产 CDN 不可用（network-or-blocked），已自动回退服务器；本次会话不再尝试 CDN。”，
  回退后仍成功渲染。

### 10.2 本轮真实宿主发现并修复的问题

1. **编辑中输入会触发宿主重绘为 KaTeX**：仅“冻结渲染”会让 KaTeX 错误在编辑期间可见。
   修复：`render-preview.ensureEditingPreview` + 索引 `restore_editing_preview`，编辑中只恢复 last-good SVG/空占位，不编译。
2. **关闭后 `data-editing` 可能残留**：DOM 属性不再是唯一判据。
   修复：native editor 新增 `onEditingChange`；索引维护显式状态，关闭后清余辉并重扫。
3. **Shift+Enter 尾部换行使 `\t{...}` 包装识别失败**：关闭后公式变 KaTeX。
   修复：`resolve_typst` / `resolveEngine` / `resolveEditorTypstDraft` 识别包装时忽略尾部空白。
4. **fallback 对显式 Typst 无意义**：回退 KaTeX 只会得到 KaTeX 解析错误。
   修复：fallback 只用于非显式来源；显式 Typst 仍呈现自身诊断。

### 10.3 仍未覆盖（继续列为真机门禁）

- 移动端、IME 组合输入、Electron 桌面壳。
- ghost 模式（stock 桌面宿主会设 `data-editing`，无法复现“无该属性”的关闭路径）。
- CDN 全部 25 个资产在浏览器内成功（本网络部分请求 `network-or-blocked`；发布门禁仍为 25/25）。
- 导出文件的二进制内容（已触发下载并收到成功提示，未逐字节检查 ZIP/PNG）。
