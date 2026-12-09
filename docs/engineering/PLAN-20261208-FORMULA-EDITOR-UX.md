# 实施计划：公式编辑体验优化（行内布局 / 符号快捷建式 / 缩进与对齐线）

- 状态：**执行中**（方案先行；本文件随实现进度更新证据链接）
- 基线：`main` @ `b4bc5c3`；`npm run typecheck` exit 0；`npm test` 2487 pass / 0 fail / 12 skip
- 目标版本：`0.1.5` 候选（是否发版由用户另行决定，本计划不含发布动作）
- 范围：本仓库内可完成的插件侧改动。**未在本轮验证真实 SiYuan 宿主**（本机无宿主二进制），
  真机门禁作为独立的后续验收项列出，不用单测冒充。

---

## 0. 一句话

把「行内公式偶尔被块级诊断撑成整行」修掉（inline-safe 诊断），把连续输入的 `$$` / `￥￥`
变成可撤销的行内公式（失败即回退到符号），并给公式编辑界面加上可配置缩进与缩进对齐线；
所有新行为都在插件设置里可开关，默认值保持保守（不改变现有用户的关键习惯）。

---

## 1. 现状与根因（可复核）

### 1.1 行内公式偶发占整行

**根因（已验证）**：行内公式的 shadow root 里，警告/错误面板是 `<div>`（块级）。
`span[data-type~="inline-math"]` 是 `display:inline`，块级子节点会让 inline 盒子被拆成
匿名块：公式容器宽度被撑到整段宽（740px），其后的正文被挤到下一行。没有诊断时同一段
只有一行（容器宽 80px）。

| 证据 | 数值 |
|---|---|
| Chrome 158 探针（`tmp/r1-inline-line-probe/probe2.html`） | `svg-only`：段落 1 行、host 宽 **80px**；`svg-blockdiag`：段落 3 行、host 宽 **740px**、后文 top 86→140 |
| 代码位置 | 行内成功分支 `presentCompileWarnings`（[index.ts:3886](../../src/index.ts#L3886)）、失败分支 `presentCompileDiagnostic`（[index.ts:3858](../../src/index.ts#L3858)）、基础设施错误（[index.ts:3902](../../src/index.ts#L3902)） |
| 面板构造 | `makePanel` 固定 `createElement("div")`（[diagnostic-view.ts:126](../../src/renderer/diagnostic-view.ts#L126)） |

警告来源现实存在：字体栈含未随包字体时 Typst 会产生 `unknown font family` 警告；本插件
E1-05 已把 warning 与 SVG 同次返回，因此「公式平时正常、改过字体或某些公式就换行」可复现。

### 1.2 `$$` / `￥￥` 与公式编辑界面的现状

| 事实 | 位置 |
|---|---|
| 宿主把段首的 `￥￥` 归一化成 `$$$$`（空数学块），`$$` 在正文中间保持字面量 | 宿主源码 `tmp/siyuan-src/app/src/protyle/wysiwyg/input.ts:372` |
| 宿主数学编辑器 textarea 的 `Tab` 固定 `execCommand("insertText", false, "\t")` | 宿主源码 `app/src/protyle/toolbar/index.ts:1845` |
| 插件增强该 textarea：`<pre>` 覆盖层做语法高亮，`tab-size` 固定 4 | [native-math-editor.ts:428](../../src/editor/native-math-editor.ts#L428) |
| 插件自己的草稿对话框用镜像层高亮，`wrap=off`、`white-space:pre` | [highlight.ts:29](../../src/features/formula-editor/highlight.ts#L29) |
| 插件没有输入规则，也不创建公式元素 | 全仓 grep 无 `setInlineMark` / input rule |
| 宿主内部可用接口（非公开） | `protyle.toolbar.setInlineMark(protyle,"inline-math","range",{type:"inline-math"})`、`protyle.toolbar.showRender`、`protyle.undo.undo(protyle)`（`app/src/protyle/toolbar/index.ts:461`、`app/src/protyle/undo/index.ts:41`） |

结论：行内建式必须借用宿主自身的 inline-mark 事务（否则既不能持久化也没有撤销），
并按「能力探测 + 失败即不动」处理；**不得**用 `document.execCommand` 或内核 `updateBlock`
另造一条写回路径。

---

## 2. 设计

### 2.1 R1 行内公式不再被诊断撑成整行

- `presentCompileDiagnostic(target, outcome, options?: {display?: "block"|"inline"})`：
  - `block`（默认）：行为不变，仍用块级面板；
  - `inline`：保留 last-good SVG（若有），并追加一个**行内**标记
    `<span data-typst-diagnostic="inline-error" role="img" aria-label="…" title="…">⚠</span>`，
    样式只用行内属性：`display:inline; font-size:.85em; line-height:1; vertical-align:baseline; cursor:help;`
    文本有界（最多 2 条、≤ 500 字符，放进 title/aria-label，不进视觉行）。不改变行高与折行。
  - 无 last-good SVG 时同样只留标记；完整诊断仍可在双击打开的草稿对话框里看。
- `presentCompileWarnings(target, diagnostics, options?)`：`inline` 时同理只加行内标记，
  不再追加 `<div>`；`block` 不变。
- 3 个行内调用点传入 `display`；块级调用点保持默认。
- 验收：单测断言 inline 输出无块级元素且 title 有界；Chrome 探针复跑后
  `svg-blockdiag` 等价用例保持 1 行、host 宽 < 200px。

### 2.2 R2 连续输入 `$$` / `￥￥` 直接建立行内公式

触发（全部满足才做）：

1. 设置 `editor.autoInlineMath` 为开（默认开）；
2. `input` 事件（document 捕获阶段）`inputType` 为插入文本、非 IME 组合；
3. 光标前同一文本节点结尾恰好是 `$$` 或 `￥￥`（允许最后一次插入就是这两个字符之一）；
4. 光标在可编辑正文（段落/标题/列表项/表格单元格），**不在**代码块、行内代码、既有
   inline-math 内，只读/发布态不做；
5. 该块**还有其它正文**（`$$`/`￥￥` 不是整块唯一内容）→ 建行内公式；
   若整块只有这两个符号，则**不拦截**，交回宿主原生行为（`￥￥` 会建空块公式），
   只为它登记 §2.3 的回退会话。

创建路径：

- 删除刚输入的两个符号（Range 删除，保留同一文本节点；空文本节点允许），
  把 `protyle.toolbar.range` 设为同一位置的折叠 Range；
- 调用宿主 `toolbar.setInlineMark(protyle,"inline-math","range",{type:"inline-math"})`：
  宿主自己生成 `<span data-type="inline-math" data-subtype="math">`、打开数学编辑面板、
  并压入可撤销事务；
- 插件随后在 `open-noneditableblock` 事件里拿到 `renderElement`，绑定一个「刚创建」会话；
- 若拿不到 `protyle`（插件加载前已打开的页签等）或宿主没有该 API：**不做任何改动**，
  符号保持字面量，并在控制台留一次说明。绝不手写 DOM 冒充创建。

`￥￥` 与 `$$` 等价；混写（`$￥`）不处理，保持字面量。

### 2.3 R3 撤回修改回到原本输入的符号

「刚创建会话」= `{element, kind: "inline"|"block", symbols: "$$"|"￥￥", origin: "shortcut"|"host", createdAt}`。
会话仅在以下条件下视为有效：元素仍连接、`data-content` 为空、用户还没有在数学编辑面板输入
过内容、距创建 < 15s、所在文档仍是可编辑态。

| 用户动作 | 行为 |
|---|---|
| 在刚建公式的数学面板（空 textarea、光标 0）按 `Backspace` | 关闭面板 → 撤销创建（优先宿主 undo）→ 恢复字面 `$$`/`￥￥` |
| 在刚建公式处按 `Ctrl/Cmd+Z` | 同上 |
| 光标紧贴刚建行内公式之后按 `Backspace`（不在 textarea 内） | 同上（先拦截，避免宿主直接删元素丢符号） |
| 用户已在面板里输入任意内容 / 元素获得 `data-content` | 会话作废，按键交还宿主 |
| 会话过期、页面切换、元素被移走 | 会话作废，不做任何改写 |
| 设置 `editor.restoreSymbols` 为关（默认开） | 不拦截 Backspace/Ctrl+Z；同时不登记会话 |

撤销实现（按优先级，全部有前置校验）：

1. **宿主 undo**：`protyle.undo.undo(protyle)`。前提：宿主提供该方法、会话仍有效、
   关闭面板用合成 `Escape`（宿主 `closeRender` 只收面板，不提交空值）；
   撤销是宿主自己的事务，会把 `$$`/`￥￥` 原样恢复，并保留单步撤销语义。
2. **插件 DOM 回退**（仅当宿主 undo 不可用、且元素仍为空的 inline 公式）：
   移除元素 → 在父可编辑节点原位插入符号文本节点 → 光标放到符号之后 →
   向 `.protyle-wysiwyg` 派发合成 `InputEvent("input", {bubbles:true})`，
   让宿主自己持久化并记一次事务。**块公式不做这条回退**（块级替换没有安全入口），
   宁可不拦截也不破坏文档。

块公式（宿主由 `￥￥` 创建的空 NodeMathBlock）同样登记会话：`origin:"host"`。
它的撤销只走宿主 undo；Backspace/Ctrl+Z 在空面板内被拦截时，先关面板再 undo，
从而恢复 `￥￥` 而不是留下空块或丢符号。

### 2.4 设置项（R2–R6 的开关；`settings.json` 的 `editor` 对象）

| 键 | 类型 / 取值 | 默认 | 说明 |
|---|---|---|---|
| `editor.autoInlineMath` | boolean | `true` | 连续 `$$`/`￥￥` 建行内公式 |
| `editor.restoreSymbols` | boolean | `true` | Backspace / Ctrl+Z 恢复符号 |
| `editor.indentMode` | `"tab"` \| `"spaces"` | `"tab"` | 公式编辑面板 Tab 的缩进方式（保持现状为默认） |
| `editor.indentWidth` | 1–8 整数 | `4` | 空格数量 / 制表符显示宽度（`tab-size`） |
| `editor.indentGuides` | boolean | `true` | 缩进对齐线 |

解析规则：未知或非法值逐字段回落默认并 `console.warn` 一次；宽度夹到 1–8；
写入仍走既有 `write_settings_patch` 合并写（不覆盖 `mode`/`fonts` 等其它字段），
回读不在面板内重复实现，保存失败要在面板内可见提示。

### 2.5 R5 缩进设定（宿主原生公式编辑器）

- 拦截 **wrap 层 keydown 捕获**（早于宿主 textarea 的 `Tab` 处理）：
  - 候选列表打开时 `Tab` 仍用于确认候选（现有语义不变）；
  - 无候选项、无 Ctrl/Alt/Meta 时：
    - `Tab`：按设置插入 `\t` 或 N 个空格；有选区时对选中的每一行加一级缩进；
    - `Shift+Tab`：把当前行/选中行减少一级缩进（对齐到上一缩进停靠点）；
  - 改为写入 `textarea.value` + 设置选区 + 派发合成 `input` 事件（让高亮层与宿主同步）；
  - IME 组合期不拦截。
- 覆盖层与 textarea 的 `tab-size` 都用 `editor.indentWidth`（tracked style，dispose 时恢复）。
- 插件自己的草稿对话框**不把 Tab 改成缩进**：那里 Tab 承担候选确认 / 片段占位符 / 键盘移焦，
  改成缩进会破坏无鼠标操作；对齐线仍然显示（只读视觉辅助）。

### 2.6 R6 缩进对齐线（两处编辑界面）

- 纯逻辑：`computeIndentGuides(source, {mode,width})` → 每行每个缩进层级的
  `{line, column, offset}`（tab 按 tab stop 展开；跳过纯空行；上限 200 行 / 400 条）。
- 渲染：在镜像层（原生编辑器 `<pre>` 覆盖层、草稿对话框 `__ink`）内加一层
  `aria-hidden` 的绝对定位辅助层；用 DOM `Range` 量取目标字符的 `getBoundingClientRect()`，
  把 1px 竖线放在该字符左缘、高度取该视觉行高（因此软换行、CJK、比例字体都不靠猜字宽）。
- 刷新时机：输入、resize；滚动不需要重算（辅助层随覆盖层滚动）。
- 设置关：整层不渲染；`forced-colors` 下隐藏；不进入复制/导出内容（辅助层不参与文本）。
- 上限：单文件 > 16k 字符或 > 200 行时只画前 200 行，避免输入卡顿。
- 已知限制（写进文档）：原生 textarea 的软换行由浏览器决定，对齐线按实际字符矩形定位，
  因此折行后仅在缩进字符所在的视觉行上出现；不做 VS Code 的跨折行延伸。

---

## 3. 模块边界与文件所有权（互斥写范围）

| 工作包 | 新/改文件 | 所有权 |
|---|---|---|
| WP-A R1 诊断 | `src/renderer/diagnostic-view.ts`；`tests/renderer/diagnostic-inline.test.mjs`（新）；`scripts/test/inline-diagnostic-layout-probe.mjs`（新） | builder |
| WP-B 缩进/对齐线 | `src/features/editor-indent/*`（新）；`src/editor/native-math-editor.ts`；`src/features/formula-editor/highlight.ts`；`src/features/formula-editor/dialog.ts`；`tests/features/editor-indent*.test.mjs`（新）；必要时 `tests/editor/native-math-editor.test.mjs`、`tests/features/formula-editor-highlight.test.mjs` | builder |
| WP-C 输入规则/回退 | `src/features/editor-input/*`（新）；`tests/features/editor-input*.test.mjs`（新） | builder |
| WP-D 设置 | `src/features/settings/editor-settings.ts`（新）；`tests/features/editor-settings.test.mjs`（新） | builder |
| WP-E 接线 | `src/index.ts`（唯一写者） | 队长 |
| WP-F 独立复核 | 只读；`docs/engineering/evidence/UX-20261208/independent-review.md` | reviewer |
| WP-G 文档 | `docs/USAGE.md`、`RELEASE_NOTES.md`、README 中英相关段 | repository-specialist |

模块间只通过 WP-E 适配：WP-B/WP-C 不 import WP-D，避免并行写冲突；选项以最小结构体注入。

### 3.1 冻结接口（并行开发依据）

```ts
// WP-D → WP-E
type EditorSettings = {
  autoInlineMath: boolean; restoreSymbols: boolean;
  indentMode: "tab"|"spaces"; indentWidth: number; indentGuides: boolean;
};
type EditorSettingsStore = {
  get(): EditorSettings;
  update(patch: Partial<EditorSettings>): Promise<{ok:true; value:EditorSettings}|{ok:false; reason:string}>;
};
buildEditorSettingsItems(document, store): {title:string; description:string; element:HTMLElement}[];

// WP-B → WP-E（原生命名空间）
createNativeMathEditorEnhancer({ resolveDialect, onNotice, indent?: {
  options: () => {mode:"tab"|"spaces"; width:number};
  guides: () => boolean;
}});
installDraftHighlight(wrapper, input, { tokenize?, matchBrackets?, indent?: {options, guides} });

// WP-C → WP-E
installEditorInput(doc, {
  settings: () => {autoInlineMath:boolean; restoreSymbols:boolean};
  protyleOf: (root:Element) => unknown | null;
  // 宿主 eventBus 的 open-noneditableblock 由 index.ts 转发；installer 不自己找 eventBus。
  hostEvents?: { onEditorOpen?: (listener:(detail:unknown)=>void) => (() => void) };
}): {dispose():void};
```

---

## 4. Subagent 分工与 reasoning effort

| # | 工作包 | 角色 | 路由（provider/model/effort） | 为什么给这个档位 | 依赖 |
|---|---|---|---|---|---|
| A | R1 诊断 inline 安全 | builder | `dsh-opencode-go/deepseek-v4.1-flash/high` | 改动面小但用户可见、需区分块/行内语义；高 effort 足够 | 无 |
| B | R5/R6 缩进 + 对齐线 | builder | `dsh-opencode-go/glm-5.4/high` | 跨两个编辑界面、DOM 测量与事件顺序有细节，但不是不可逆数据风险 | 无（接口已冻结） |
| C | R2/R3 输入规则 + 符号回退 | builder | `dsh-opencode-go/glm-5.4/max` | 唯一直接动宿主编辑器/撤销栈的工作包，失败会丢用户内容；给最高档并强制 fail-closed | 无（接口已冻结） |
| D | 设置模块 + 面板 | builder | `dsh-opencode-go/deepseek-v4.1-flash/high` | 机械但涉及持久化与默认值；契约明确 | 无 |
| E | index.ts 接线 + 集成 | 队长 | —（队长本体） | 单文件唯一写者，协调 A/B/C/D 的落地顺序 | 等 A/B/C/D 的模块文件 |
| F | 独立复核 | reviewer | `dsh-opencode-go/glm-5.4/max` | 复核者需要独立推演宿主风险、跑全量测试与变异检查 | E 完成后 |
| G | 文档/交付说明 | repository-specialist | `dsh-opencode-go/deepseek-v4.1-flash/low` | 纯文档整理，不产生代码 | F 通过后 |

并行策略：A、B、C、D 同时开工（写范围互斥）；队长在等待期间写 WP-E 的接线骨架
（只读现有代码 + 不改他人文件），模块落地后立即合并接线。F 在 E 的自测通过后启动；
G 最后更新文档。任一路由被 Host 拒绝时报告阻塞，不降级绕过。

---

## 5. 验证与证据

| 层级 | 内容 |
|---|---|
| 单元 | 新增 5 组测试；既有 `formula-editor-*`、`native-math-editor`、`diagnostic*` 回归；`node --test` 定向 |
| 类型 | `npm run typecheck`（基线 0） |
| 全量 | `npm test`（基线 2487 pass / 12 skip，目标 fail 0） |
| 布局证据 | Chrome 158 无头探针：R1 前后同一 HTML（行数、host 宽度）；R6 对齐线 rect 与缩进列一致 |
| 事件/会话证据 | WP-C 用宿主替身断言：会话有效性、无效化、拦截边界、无宿主时不改 DOM |
| 真机 | **本轮不做**；单列为后续门禁：stock Linux / patched Web 上的创建、撤销、缩进、对齐线四项 |

证据落盘：`docs/engineering/evidence/UX-20261208/`（探针 JSON、测试输出摘要、复核报告）。

---

## 6. 风险与回退

| 风险 | 控制 |
|---|---|
| 宿主内部 API 变更/不存在导致创建失败 | 能力探测；失败不动 DOM；符号保持字面量；设置默认可关 |
| 撤销误伤其它编辑 | 只回退「空、刚创建、15s 内」的会话；优先宿主 undo；块公式无安全回退时不动 |
| 输入拦截抢走 IME / 其它插件 | 组合期一律放行；只认 `$$`/`￥￥` 且块内有其它正文；代码块/公式内不拦 |
| 对齐线拖慢输入 | 纯逻辑上限（200 行/400 条）、rAF 合并、测量失败静默降级为不画 |
| 新增设置破坏旧配置 | 逐字段解析回落；合并写；默认值保持现状（tab、4） |
| 行内错误不再显示全文 | 标记带 title/aria-label；完整诊断仍在草稿对话框；文档写明 |

回退：`editor.*` 全关即可让 R2/R3/R5/R6 回到改动前行为；R1 由调用点传 `display` 控制，
若真机发现异常可直接改回块级面板。

---

## 7. 交付物

1. 代码：上述模块 + `src/index.ts` 接线。
2. 测试与证据：新增测试、Chrome 探针、复核报告。
3. 文档：`docs/USAGE.md` 新设置与行为说明、`RELEASE_NOTES.md` 0.1.5 段、README 相关段。
4. 本计划随实现更新状态与证据链接。

---

## 8. 追加需求 A：退出公式块后公式块消失/空白

用户报告：输入公式、退出公式块准备继续输入普通正文时，公式块可能消失不见。

**现状证据边界**：本机没有 SiYuan 宿主二进制，无法复现真实点击序列；因此本轮按
「可判定的宿主行为 + 插件侧自愈」处理，并明确不宣称已复现真机根因。

已核对的可疑路径（按可能性排序）：

1. **宿主编辑提交后重建公式节点**：`toolbar.showRender` 的 `commit()` 会
   `data-content=…; removeAttribute("data-render"); processRender(...)`；宿主
   `mathRender`/`genRenderFrame` 会**替换公式节点的子节点**，插件挂在
   `span/div[data-typst-preview]` 上的 shadow 预览随之丢失。插件的
   `shouldSkipBlockPresentation` 只看 `data-render-typst` 与 shadow 首元素；
   若重建恰好留下标记但预览被替换，节点会停在「已认领但无输出」的状态 →
   视觉上公式消失/空白。
2. **克隆/增量路径**：`cloneNode` 复制 `data-render` 但不复制 shadow（R4 G3），
   宿主可能把节点当已渲染跳过。
3. **空块删除**是宿主自身行为（`NodeMathBlock` 内容为空时离开块可能被移除）；
   插件无法安全阻止，也不应猜写文档。

**修复（fail-safe，不改宿主数据）**：

- 新增 `restore_missing_claimed_previews(root)`：在每个 mutation 批次后，对本插件已
  认领（`data-render-typst`）且**预览输出缺失**的节点：清掉宿主 `data-render`
  孤儿标记，走与切页签相同的重放/重渲染路径；只处理仍 connected、同 root、没有
  在途请求、不是原生预览的节点。
- `process_mutations` 对 `data-content` 变化、`childList` 重建、`data-render`
  被移除三种情况都安排上述自愈；同一节点 3 秒内最多一次，避免环路。
- 自愈失败只记录 `typst_render_errors` 并在控制台说明，**不写内核**。
- 新增回归测试：模拟宿主动作（删预览容器 + 置 `data-render=true` + 改
  `data-content`），断言同一 root 内重新出现 SVG/诊断且 `data-render` 已清；
  另加负对照（未认领节点、已移除节点、reduced-motion 无关）。
- 真机验收单列：需要在 stock 3.8.12 上记录「输入公式 → Esc → 点击块后正文」的
  节点/`.sy` 快照；本轮单测不能替代。

## 9. 追加需求 B：公式历史记录（检查点 + 恢复 + 文档浏览）

### 9.1 存储边界（按用户要求，先定死不越界）

插件沙箱**没有 SQLite/数据库 API**（插件只能通过宿主 `saveData/loadData` 与
`/api/file/getFile` 访问自己的私有目录），因此采用「**分片有界 JSON + gzip + 完整性校验**」，
不引入原生依赖，也不把历史塞进单个大文件。

| 文件 | 上限 | 内容 |
|---|---|---|
| `formula-history/index.json` | 64 KiB | 版本、策略快照、文档摘要（docId、标题、检查点数、压缩字节数、更新时间）、总量统计；**不含任何公式源** |
| `formula-history/doc-<sha16>.json` | **1 MiB**（压缩后 base64 前的字节上限 768 KiB） | 单文档检查点分片；按文档隔离，读取时只加载一个 |
| 总量 | **16 MiB** 压缩字节 | 超出先按「最久未更新文档」整片淘汰，再按每公式最旧检查点淘汰 |

- 编码：`MAGIC("TYH1") + version + payloadLen + sha256(payload) + gzip(UTF-8 JSON)`，
  base64 后放进宿主 JSON；解压前校验长度与摘要，任何不符/超限一律拒绝该分片并标记
  `corrupt`，不猜测、不部分恢复。
- 压缩：优先 `CompressionStream("gzip")`；不可用时退化为纯 UTF-8（仍受上限约束）。
- 解析预算：单分片解压后 ≤ 4 MiB、检查点 ≤ 2048 条；超出即拒绝（防解压炸弹）。
- 每次写入都做「写前读回 + 写后回读摘要」；索引最后写，索引与分片不一致时以分片为准
  并修复索引。
- 启动不加载任何分片；只在打开历史 UI 时按需加载 1 个分片，LRU 缓存 1 个解压结果。
- 写入去抖：同一文档 ≥ 10 秒合并一次；页面 `visibilitychange`/卸载时最多再等 2 秒，
  超时放弃（宁可不写，不阻塞退出）。

### 9.2 检查点模型

每条：`{id, capturedAt, docId, blockId, display, slot, source, mode, context:{title, headingPath,
before, after, blockText}}`。`context` 在捕获时从 DOM 读取并**冻结**（标题/上级标题路径/
前后相邻块摘要/公式所在块文本摘要，均有长度上限），恢复时即使上下文已变也能看清原貌。
- 去重：`source` + `contextDigest` 相同 → 不新增；只更新时间。
- 触发：公式编辑器（草稿对话框/宿主原生面板）打开且 dirty 时按用户设定间隔（默认 30s）
  捕获；关闭/失焦/页面隐藏时补一次；IME 组合期不捕获。
- 采集绝不阻塞输入：捕获 → 内存队列 → 单飞 flush。

### 9.3 恢复（显式、可核对、非原子）

- 只由用户点击「恢复」并二次确认；界面同时展示当前源与检查点源。
- 块公式：`getBlockKramdown` → 校验是块公式 → `updateBlock` 写回 `$$\n<source>\n$$`
  → 读回校验；结构不符/块已删除/并发变化都明确失败，不覆盖。
- 行内公式：父块 kramdown → 现有 `findInlineMathSpans` 定位第 N 条 → 槽位数量或类型
  不符即拒绝 → 替换后写回 → 读回校验。
- 恢复不改动画面的档位/属性；完成后刷新该节点渲染。**不自动恢复、不批量恢复、不写历史**。

### 9.4 UI

1. **公式编辑器右上角**：标题行右侧「历史记录 · History」按钮；面板列出该公式检查点
   （时间、源摘要、上下文摘要），操作：复制 / 恢复（走 §9.3 安全路径）。
2. **插件设置**：历史设置（开关、捕获间隔、每公式保留条数、保留天数、单文档预算、
   总预算）+「公式历史记录」浏览器：文档列表（来自索引，含标题/条数/占用）→
   公式列表（上下文）→ 检查点（时间/源）→ 复制/恢复；显示当前占用并可「清空历史」。
3. 所有 UI 在无宿主时 fail-closed；历史面板只读索引，加载失败显示原因不抛错。

### 9.5 性能与可观测

- 预算常量集中导出，测试可直接断言；历史模块只读/写自己的文件，不碰 settings/预设。
- 暴露 `__typstFormulaHistory.stats()`（文档数、检查点数、压缩字节、最近错误）供排查。
- 单元测试覆盖：编码/解码往返、摘要不符、超限拒绝、解压炸弹拒绝、保留策略（条数/天/
  字节/总量）、LRU 文档淘汰、去重、捕获节流、索引与分片不一致修复、恢复的拒绝分支。

### 9.6 分工（追加）

| 工作包 | 角色 | 路由 | 写范围 |
|---|---|---|---|
| WP-I1 历史存储内核（codec/store/retention/types） | builder | `glm-5.4/max` | `src/features/formula-history/{types,codec,store,retention}.ts` + tests |
| WP-I2 历史 UI（对话框面板 + 设置浏览器） | builder | `deepseek-v4.1-flash/high` | `src/features/formula-history/ui.ts` + tests |
| WP-I3 捕获/恢复/接线 | 队长 | — | `src/features/formula-history/{capture,restore}.ts`、`src/index.ts` |
| WP-C 重派（输入快捷建式） | builder | `deepseek-v4.1-flash/high` | `src/features/editor-input/*` + tests |
| 独立复核（全部改动） | reviewer | `glm-5.4/max` | 只读 + 复核报告 |

WP-C/WP-I1 并行开工；WP-I2 等 WP-I1 的接口落地后开工；WP-I3 与 WP-I2 并行（队长写
capture/restore，UI 通过注入回调，不改 index 之外的文件）。

---

## 10. 执行结果（2026-12-09）

- 状态：**代码已实现并通过单测/类型/无头 Chrome 布局证据；未做真实宿主门禁**。
- 基线：2609 pass / 0 fail / 12 skip；`npm run typecheck` exit 0。
- 证据：[summary.json](evidence/UX-20261208/summary.json)、
  [inline-diagnostic-layout.json](evidence/UX-20261208/inline-diagnostic-layout.json)、
  [indent-guides.json](evidence/UX-20261208/indent-guides.json)。

交付范围：

| 项 | 状态 | 证据/位置 |
|---|---|---|
| R1 行内诊断不再撑整行 | 完成 | `diagnostic-view.ts` inline 分支 + Chrome 探针（3 行/740px → 1 行/92.2px） |
| R2 `$$`/`￥￥` 建行内公式 | 完成（fail-closed） | `features/editor-input/*` + `index.ts` 接线；无宿主 API 时零 DOM 改动 |
| R3 Backspace/Ctrl+Z 恢复符号 | 完成（空公式、15s 会话） | `features/editor-input/*`；优先宿主 undo，inline 才有 DOM 兜底 |
| R4 设置开关 | 完成 | `settings/editor-settings.ts` + 设置面板 |
| R5 缩进设定 | 完成 | `features/editor-indent/*` + 原生公式面板 |
| R6 缩进对齐线 | 完成 | 原生覆盖层 + 草稿镜像层；Chrome 41/41 断言 |
| R7 公式块消失防御修复 | 完成（防御性，非根因证明） | `render-preview.ts` 自有移除一次性登记 + `index.ts` 有界自愈 |
| R8 历史记录 | 完成（单测/存储内核/UI/恢复） | `features/formula-history/*` + `settings/history-settings.ts` + 对话框右上角/设置浏览器 |

未完成/待验证：

1. **真实宿主门禁**：stock Linux Electron 与 patched desktop Web 上的输入建式、撤销、缩进、对齐线、历史恢复均未跑；单测不能替代。
2. R7 的根因没有被原生复现锁定；当前只是去掉"宿主重建被误判为自有 mutation"的缺陷并加有界自愈。需要宿主侧节点/`.sy` 快照才能确认用户报告的消失路径。
3. 历史恢复不是原子 CAS；并发编辑仍可能竞争。
4. 独立复核未完成：本会话委派的实现子代理多次失败（无产物），WP-C 与历史存储内核由队长收尾；没有把自评冒充独立review。

分工现实：WP-A（行内诊断）由子代理完成；WP-B（缩进/对齐线）由子代理留下实现、队长修复探针；WP-C（输入建式）两次委派失败后由队长完成；WP-D/历史捕获/恢复/UI/接线由队长完成；历史存储内核（codec/store/retention）子代理留下大部分实现、队长修复类型与测试。后续应另行安排独立复核与真实宿主机门禁。
