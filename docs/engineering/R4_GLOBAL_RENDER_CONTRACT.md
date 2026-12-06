# R4 全局默认公式渲染接管契约

状态：proposed。本文只定义接管范围、上下文语义、回退与生命周期规则，不代表任何一项已实现或已验收。固定源码为只读核对对象，补丁、插件适配与合成宿主验收分三条线分别签收。

范围来自 [新增需求 R4](REQUESTS-20261117.md#L14)：接管经过思源默认公式渲染链路的全局公式，覆盖编辑器之外的默认调用、预览/浮窗/表格/AI 内容、跨 root/realm、错误回退与禁用清理。只挂 protyle 的观察器不算全局接管。

## 基线与已核事实

- 宿主源码：`tmp/r1-math-menu-patch/verify2/app/src`，对应 SiYuan v3.8.10，已应用旧补丁 [math-renderer-registry.patch](<D:/Projects/GitHub/siyuan-patch/patches/siyuan/math-renderer-registry.patch>)。该补丁新增 [mathRendererRegistry.ts](<../../tmp/r1-math-menu-patch/verify2/app/src/protyle/render/mathRendererRegistry.ts#L15>)、改造 [mathRender.ts](<../../tmp/r1-math-menu-patch/verify2/app/src/protyle/render/mathRender.ts#L29>) 并加入导出烘焙 `bakeMathInHtml`。
- 插件侧：[src/index.ts:974-1032](<../../src/index.ts#L974-L1032>) 为现有 registry 适配，[src/index.ts:1148-1156](<../../src/index.ts#L1148-L1156>) 为卸载反注册，预览容器由 [src/renderer/render-preview.ts](<../../src/renderer/render-preview.ts#L17>) 创建（shadow DOM）。
- registry 是模块级数组，每个 JS realm 一份（[mathRendererRegistry.ts:38](<../../tmp/r1-math-menu-patch/verify2/app/src/protyle/render/mathRendererRegistry.ts#L38>)）。插件按窗口实例加载（[loader.ts:152](<../../tmp/r1-math-menu-patch/verify2/app/src/plugin/loader.ts#L152>)），导出预览窗口是独立 HTML 页面，只加载 `stage/protyle` 脚本，不加载插件。
- 默认 KaTeX 实际版本 0.19.0（[mathRender.ts:68-70](<../../tmp/r1-math-menu-patch/verify2/app/src/protyle/render/mathRender.ts#L68-L70>)、[window.tpl:25](<../../tmp/r1-math-menu-patch/verify2/app/src/assets/template/app/window.tpl#L25>)）。窗口模板预加载 `katex.min.css`，所以“零 KaTeX”只能指 `mathRender` 内的动态 JS/CSS 加载和已认领节点，不能指窗口从未引用 KaTeX。
- 用户已选定沿用 `katex-first` / `typst-first` 全局档位并保留文档/公式覆盖；[ADR-006](DECISIONS.md#L54-L61) 的引擎优先级为：单公式显式意图 > 文档属性 > 旧标记 > 全局档位。该选择不表示 LaTeX 源可以当 Typst 编译，也不允许自动改写笔记源。

## 调用面清单

`mathRender` 是唯一集中入口（[mathRender.ts:29](<../../tmp/r1-math-menu-patch/verify2/app/src/protyle/render/mathRender.ts#L29>)），公开为插件 API（[ProtyleMethod.ts:22](<../../tmp/r1-math-menu-patch/verify2/app/src/plugin/ProtyleMethod.ts#L22>)）。表中“连接”指调用时元素是否在活文档中，“rootID”指能否从当前位置拿到文档根。

### 编辑器与编辑操作

| 位置 | 上下文 | surface | 连接 | rootID | 备注 |
|---|---|---|---|---|---|
| [processCode.ts:83-112](<../../tmp/r1-math-menu-patch/verify2/app/src/protyle/util/processCode.ts#L83-L112>) | 块渲染总分发，`RENDER_MAP.math` 与兜底循环都调到 | 随宿主元素 | 是 | 是 | 嵌入块、迁移、页签、折叠等大多经此进入 |
| [processCode.ts:92-95](<../../tmp/r1-math-menu-patch/verify2/app/src/protyle/util/processCode.ts#L92-L95>) | `data-protyle-lite-render="safe"` 时只渲染公式 | 随宿主 | 是 | 是 | Lite 编辑器限制图表/HTML |
| [block/util.ts:141](<../../tmp/r1-math-menu-patch/verify2/app/src/block/util.ts#L141>) | 超级块拆散后整块重扫 | editor | 是 | 是 | `protyle.wysiwyg.element` |
| [input.ts:255](<../../tmp/r1-math-menu-patch/verify2/app/src/protyle/wysiwyg/input.ts#L255>) | callout/tab 标题规范化后重渲染 | editor | 是 | 是 | |
| [input.ts:562](<../../tmp/r1-math-menu-patch/verify2/app/src/protyle/wysiwyg/input.ts#L562>) | 公式块输入后 | editor | 是 | 是 | |
| [input.ts:582](<../../tmp/r1-math-menu-patch/verify2/app/src/protyle/wysiwyg/input.ts#L582>) | 普通块输入后 | editor | 是 | 是 | |
| [enter.ts:410](<../../tmp/r1-math-menu-patch/verify2/app/src/protyle/wysiwyg/enter.ts#L410>) / [434](<../../tmp/r1-math-menu-patch/verify2/app/src/protyle/wysiwyg/enter.ts#L434>) / [448](<../../tmp/r1-math-menu-patch/verify2/app/src/protyle/wysiwyg/enter.ts#L448>) | 回车拆分块、callout 重解析 | editor | 是 | 是 | |
| [enter.ts:624](<../../tmp/r1-math-menu-patch/verify2/app/src/protyle/wysiwyg/enter.ts#L624>) / [710](<../../tmp/r1-math-menu-patch/verify2/app/src/protyle/wysiwyg/enter.ts#L710>) / [717](<../../tmp/r1-math-menu-patch/verify2/app/src/protyle/wysiwyg/enter.ts#L717>) | 列表项拆分 | editor | 是 | 是 | |
| [remove.ts:1812](<../../tmp/r1-math-menu-patch/verify2/app/src/protyle/wysiwyg/remove.ts#L1812>) | 删除后合并到上一块 | editor | 是 | 是 | |
| [index.ts:3598](<../../tmp/r1-math-menu-patch/verify2/app/src/protyle/wysiwyg/index.ts#L3598>) | 表格剪切后重排 | editor | 是 | 是 | |
| [toolbar/index.ts:1468](<../../tmp/r1-math-menu-patch/verify2/app/src/protyle/toolbar/index.ts#L1468>) | 行内公式标记应用后 | editor | 是 | 是 | 随后 [showRender](<../../tmp/r1-math-menu-patch/verify2/app/src/protyle/toolbar/index.ts#L1498>) 打开源码浮层 |
| [menus/protyle.ts:1357](<../../tmp/r1-math-menu-patch/verify2/app/src/menus/protyle.ts#L1357>) | 图片标题编辑实时预览 | editor | 是 | 是 | 元素是标题文本节点容器 |
| [gutter/index.ts:3063](<../../tmp/r1-math-menu-patch/verify2/app/src/protyle/gutter/index.ts#L3063>)、[3073](<../../tmp/r1-math-menu-patch/verify2/app/src/protyle/gutter/index.ts#L3073>) | `applyHeadingLevelUpdates(..., mathRender)` | editor | 是 | 是 | 间接调用 |
| [Outline.ts:1485](<../../tmp/r1-math-menu-patch/verify2/app/src/layout/dock/Outline.ts#L1485>)、[1495](<../../tmp/r1-math-menu-patch/verify2/app/src/layout/dock/Outline.ts#L1495>) | 大纲改标题级别 | editor | 是 | 是 | 间接调用 |
| [MobileOutline.ts:1380](<../../tmp/r1-math-menu-patch/verify2/app/src/mobile/dock/MobileOutline.ts#L1380>) | 移动端大纲改标题级别 | editor | 是 | 是 | |

### 只读、预览、浮窗、表格、AI

| 位置 | 上下文 | surface | 连接 | rootID | 备注 |
|---|---|---|---|---|---|
| [preview/index.ts:288](<../../tmp/r1-math-menu-patch/verify2/app/src/protyle/preview/index.ts#L288>) / [291](<../../tmp/r1-math-menu-patch/verify2/app/src/protyle/preview/index.ts#L291>) | 文档预览面板 `processRender`，页签预览再分发 | preview | 是 | 是（面板 protyle） | 只读 |
| [Panel.ts:630-648](<../../tmp/r1-math-menu-patch/verify2/app/src/block/Panel.ts#L630-L648>) | 引用浮窗创建 Protyle 预览编辑器；反链 Panel 传 `surface: "popover"` | popover | 是 | 是 | 浮窗 protyle 独立实例 |
| [renderBacklink.ts:93](<../../tmp/r1-math-menu-patch/verify2/app/src/protyle/wysiwyg/renderBacklink.ts#L93>) / [254](<../../tmp/r1-math-menu-patch/verify2/app/src/protyle/wysiwyg/renderBacklink.ts#L254>) | 反链列表渲染后 `processRender` | preview/backlink | 是 | 是 | 列表内公式随正文 |
| [tableCellRich.ts:38](<../../tmp/r1-math-menu-patch/verify2/app/src/protyle/render/tableCellRich.ts#L38>) | 表格富文本单元格只读预览 | table-cell | 是 | 否（克隆内容无文档属性） | 预览由内核源码重建 |
| [tableCellRichEditor.ts:266](<../../tmp/r1-math-menu-patch/verify2/app/src/protyle/render/tableCellRichEditor.ts#L266>) | 单元格编辑面板 `afterSetContent` | table-cell | 是 | 否（mount 后才赋值） | |
| [tableCellRichEditor.ts:371](<../../tmp/r1-math-menu-patch/verify2/app/src/protyle/render/tableCellRichEditor.ts#L371>) | 编辑结束回写后 | table-cell | 是 | 否 | 提交后再渲染 |
| [documentTitlePreview.ts:17](<../../tmp/r1-math-menu-patch/verify2/app/src/protyle/header/documentTitlePreview.ts#L17>) / [65](<../../tmp/r1-math-menu-patch/verify2/app/src/protyle/header/documentTitlePreview.ts#L65>) | 页签标题预览复制与补渲染 | doc-title | 是 | 否 | 标记 `protyle-lite-render=safe` |
| [documentTitleEditor.ts:111](<../../tmp/r1-math-menu-patch/verify2/app/src/protyle/header/documentTitleEditor.ts#L111>) | 标题编辑器内容装载 | doc-title | 是 | 否（mount 后才赋值） | 无文档自定义属性 |
| [documentTitleEditor.ts:419](<../../tmp/r1-math-menu-patch/verify2/app/src/protyle/header/documentTitleEditor.ts#L419>) | 标题冲突弹窗预览 | doc-title | 是 | 否（弹窗内 plain div） | |
| [documentTitleDOM.ts:100-113](<../../tmp/r1-math-menu-patch/verify2/app/src/protyle/header/documentTitleDOM.ts#L100-L113>) | 标题增量更新时按 `data-content` 复用已渲染节点并 clone 子节点 | doc-title | 是 | 否 | clone 不带 shadow，见缺口 G3 |
| [listMindmap/view.ts:1093](<../../tmp/r1-math-menu-patch/verify2/app/src/protyle/render/listMindmap/view.ts#L1093>) | 脑图/列表视图副本重新渲染 | mindmap | 是 | 否 | 来源是 [cloneNode](<../../tmp/r1-math-menu-patch/verify2/app/src/protyle/render/listMindmap/view.ts#L980>) |
| [richText.ts:523](<../../tmp/r1-math-menu-patch/verify2/app/src/protyle/render/av/richText.ts#L523>) | 数据库富文本只读渲染 | table-cell/av | 是 | 否 | |
| [richTextEditor.ts:168](<../../tmp/r1-math-menu-patch/verify2/app/src/protyle/render/av/richTextEditor.ts#L168>) | 数据库富文本编辑面板 | table-cell/av | 是 | 否（mount 后才赋值） | |
| [AgentMessageRenderer.ts:243](<../../tmp/r1-math-menu-patch/verify2/app/src/layout/dock/agent/AgentMessageRenderer.ts#L243>) | Agent/AI 消息容器 | ai-message | 是 | 否 | 用户消息是只读 protyle，assistant 是 `b3-typography` |

搜索、反链结果文本、文件树等只显示纯文本摘要，未渲染公式；不作为公式渲染面。

### 导出、烘焙与跨 realm

| 位置 | 上下文 | surface | 连接 | rootID | 备注 |
|---|---|---|---|---|---|
| [mathRender.ts:174-207](<../../tmp/r1-math-menu-patch/verify2/app/src/protyle/render/mathRender.ts#L174-L207>) | `bakeMathInHtml` 在临时 `.protyle-wysiwyg` 容器内 `await mathRender(container, cdn, true)` | export-bake | 否（detached） | 否 | 展平 shadow 后写回；有 `window.__siyuanBakeMathForExport` 诊断钩子 |
| [export/index.ts:238-261](<../../tmp/r1-math-menu-patch/verify2/app/src/protyle/export/index.ts#L238-L261>) | Electron PDF 预览：主窗口预取内容并烘焙 | export-bake | 否 | 否 | 预览窗口是独立进程 |
| [export/index.ts:663-674](<../../tmp/r1-math-menu-patch/verify2/app/src/protyle/export/index.ts#L663-L674>) | 预览页 `fixBlockWidth` 里 `Protyle.mathRender(..., true)` | export-window | 是 | 否 | 有 svg 的节点保留 `data-render` 以免被 KaTeX 覆盖 |
| [export/index.ts:1263-1266](<../../tmp/r1-math-menu-patch/verify2/app/src/protyle/export/index.ts#L1263-L1266>) | `onExport` 对 HTML 产物烘焙 | export-bake | 否 | 否 | |
| [export/index.ts:1315](<../../tmp/r1-math-menu-patch/verify2/app/src/protyle/export/index.ts#L1315>) | 导出 HTML 内嵌脚本调用 `Protyle.mathRender` | export-window | 是 | 否 | 该 realm 无插件、无 registry |
| [export/util.ts:359](<../../tmp/r1-math-menu-patch/verify2/app/src/protyle/export/util.ts#L359>) | 导出图片对话框 `processRender` | export-image | 是 | 否 | 只有 HTML 片段 |

### 不经 `mathRender` 的私有渲染器

| 位置 | 行为 | 是否在接管范围 |
|---|---|---|
| [richClipboard.ts:255-306](<../../tmp/r1-math-menu-patch/verify2/app/src/protyle/util/richClipboard.ts#L255-L306>) | 直接 `window.katex.renderToString(..., {output: "mathml"})` 生成外发剪贴板 MathML | 否 |
| [wechatMath.ts:4-66](<../../tmp/r1-math-menu-patch/verify2/app/src/protyle/preview/wechatMath.ts#L4-L66>) | 加载 MathJax，`tex2svgPromise` 后直接写 `innerHTML` | 否 |
| Copilot 2.8.22 聊天面板 | 插件自行调用私有 KaTeX 实例（不在本源码树） | 否 |

### 克隆与序列化路径

| 位置 | 行为 | 风险 |
|---|---|---|
| [fragmentEditor.ts:153-157](<../../tmp/r1-math-menu-patch/verify2/app/src/protyle/lite/fragmentEditor.ts#L153-L157>) | `getBlockHTML/getMarkdown/getPlainText` 用 `wysiwyg.cloneNode(true)` | clone 不带 shadow；`data-render` 被留下 |
| [documentTitleDOM.ts:74-85](<../../tmp/r1-math-menu-patch/verify2/app/src/protyle/header/documentTitleDOM.ts#L74-L85>) | 标题 DOM 预处理删除 `data-render` 并清空公式子节点 | 已注意状态清理，但增量路径又 clone 回染 |
| [listMindmap/view.ts:980-1039](<../../tmp/r1-math-menu-patch/verify2/app/src/protyle/render/listMindmap/view.ts#L980-L1039>) | 视图副本 clone 源块，移除编辑属性，未移除 `data-render`/`data-render-typst` | 见 G3 |
| [render/util.ts:29-45](<../../tmp/r1-math-menu-patch/verify2/app/src/protyle/render/util.ts#L29-L45>) | `genRenderFrame` 构造块级公式内部结构（`spin > span + protyle-cursor`） | 插件 `replaceChildren` 会移除光标占位 |

## 现状缺口

G1. 未提交也返回 true。插件 `render` 在 `await render_block_once/render_inline_once` 后直接 `return true`（[index.ts:990-997](<../../src/index.ts#L990-L997>)）。而 `render_block_request` 在 `ensureRenderPreview` 返回 null 时静默返回（[index.ts:576-579](<../../src/index.ts#L576-L579>)），`ensureRenderPreview` 要求 `element.isConnected` 且 `closest(".protyle-wysiwyg")` 已连接（[render-preview.ts:33-42](<../../src/renderer/render-preview.ts#L33-L42>)）。节点已脱离、导出临时容器、请求被取代、`shouldSkipBlockPresentation` 均可能走到这里，结果是“认领成功、内容为空”。

G2. canRender 依赖活 DOM 的 protyle-wysiwyg。`resolve_typst` 用 `element.closest(".protyle-wysiwyg")` 判文档档位（[index.ts:374-389](<../../src/index.ts#L374-L389>)）。烘焙容器的 class 恰好是 `protyle-wysiwyg`（[mathRender.ts:180](<../../tmp/r1-math-menu-patch/verify2/app/src/protyle/render/mathRender.ts#L180>)），`typst-first` 下会被认领，却因未连接而无法提交，形成 G1 的空白。Lite/浮窗/表格/标题表面虽然有 protyle-wysiwyg，但这些 Protyle 实例是否带文档自定义属性，本次只读核对没有逐一证明；若缺失，文档覆盖在这些表面失效。

G3. `data-render` 随 clone 传播，shadow 不传播。预览容器是 `attachShadow` 创建（[render-preview.ts:56](<../../src/renderer/render-preview.ts#L56>)）。`cloneNode` 不复制 shadow root，却复制 `data-render="true"`；此后 `mathRender` 直接跳过该节点（[mathRender.ts:42-44](<../../tmp/r1-math-menu-patch/verify2/app/src/protyle/render/mathRender.ts#L42-L44>)）。脑图视图 clone（[view.ts:980](<../../tmp/r1-math-menu-patch/verify2/app/src/protyle/render/listMindmap/view.ts#L980>)）与标题增量复用（[documentTitleDOM.ts:105-113](<../../tmp/r1-math-menu-patch/verify2/app/src/protyle/header/documentTitleDOM.ts#L105-L113>)）都会得到空白公式。`fragmentEditor.cloneContent` 还会把空预览容器序列化进 `getBlockHTML()`。

G4. 档位切换不释放认领。`set_render_mode` 重扫已打开文档（[index.ts:285-313](<../../src/index.ts#L285-L313>)）。从 `typst-first` 切到 `katex-first` 后，`resolve_typst` 返回 null，`render_block_once` 清掉 `data-render-typst` 与预览子树（[index.ts:661-673](<../../src/index.ts#L661-L673>)），但 registry 设置的 `data-render` 仍在，`mathRender` 不会重新处理，节点永久空白。

G5. 卸载只反注册。`onunload` 调用 `unregisterMathRenderer`（[index.ts:1148-1156](<../../src/index.ts#L1148-L1156>)），不清理已认领节点，也不触发 KaTeX 重渲染。已渲染节点保留 `data-render`、`data-render-typst` 和 shadow 内容。

G6. 没有取消信号。`IMathRenderer.render` 只收 context（[mathRendererRegistry.ts:31-36](<../../tmp/r1-math-menu-patch/verify2/app/src/protyle/render/mathRendererRegistry.ts#L31-L36>)），host 无法在元素被新调用取代、文档销毁、插件注销时取消。插件靠自己的 `RenderRequestGate`（[render-requests.ts:77](<../../src/renderer/render-requests.ts#L77>)）判断 `isCurrent`，编译请求仍会跑完。

G7. maxWidth 只是字段。context 有 `maxWidth`（[mathRendererRegistry.ts:22-23](<../../tmp/r1-math-menu-patch/verify2/app/src/protyle/render/mathRendererRegistry.ts#L22-L23>)），插件忽略它。KaTeX 的 `fitMathWidth`（[mathRender.ts:13-27](<../../tmp/r1-math-menu-patch/verify2/app/src/protyle/render/mathRender.ts#L13-L27>)）只匹配 `.katex-display`，对 SVG 无效。

G8. 边界字符注入没有表面区分。registry 路径让渲染器自行调用 `applyInlineMathBoundaries`（[index.ts:994-995](<../../src/index.ts#L994-L995>)），只读、烘焙、克隆表面同样会插入 ZWSP/FEFF；KaTeX 路径在烘焙 HTML 时也注入（[mathRender.ts:125](<../../tmp/r1-math-menu-patch/verify2/app/src/protyle/render/mathRender.ts#L125>)）。导出 HTML 因此可能夹带边界字符。

G9. 烘焙部分失败留空白。`bakeMathInHtml` 只在 `baked === 0` 时返回原 HTML（[mathRender.ts:199-201](<../../tmp/r1-math-menu-patch/verify2/app/src/protyle/render/mathRender.ts#L199-L201>)）。只要有一个节点烘焙成功，其余失败节点就以 `data-render="true"` 空容器写回；导出页的判断“有 svg 就保留 data-render”（[export/index.ts:663-667](<../../tmp/r1-math-menu-patch/verify2/app/src/protyle/export/index.ts#L663-L667>)）无法区分失败节点。

G10. 私有渲染器不在范围。剪贴板、微信预览、Copilot 面板均绕过 registry，见上表。微信预览还会直接覆盖已认领节点的 `innerHTML`。

G11. 没有冲突规则。`findMathRenderer` 取第一个认领者（[mathRendererRegistry.ts:59-69](<../../tmp/r1-math-menu-patch/verify2/app/src/protyle/render/mathRendererRegistry.ts#L59-L69>)），host 不比较优先级；插件 id 已按插件名命名空间化（见 [math-renderer-registry.patch](<D:/Projects/GitHub/siyuan-patch/patches/siyuan/math-renderer-registry.patch>) 中的 `registerMathRenderer`/`unregisterMathRenderer` 包装），但没有 schema 校验或单插件禁用开关。

G12. 没有只读与表面信息。context 不含 readonly/surface，渲染器无法判断能否插入光标边界或交互元素。

## registry context 契约

在保留 `element`、`mathContent`、`isBlock`、`maxWidth`、`applyInlineMathBoundaries` 的基础上增加下列字段。字段只由 host 填充，渲染器只读，不得回写属性。

| 字段 | 类型 | 来源 | 语义 |
|---|---|---|---|
| `element` | `HTMLElement` | 待渲染节点 | 块级 `div[data-subtype="math"]`，行内 `span[data-subtype="math"]`；允许 detached |
| `source` | `string` | `data-content` 原值 | 逐字节原样，不 trim、不反转义、不规范化。KaTeX 路径在调用时才 `Lute.UnEscapeHTMLStr`；渲染器若要同样处理必须自己调用，不能假设 `source` 已解码 |
| `mathContent` | `string` | 同上 | 兼容旧字段，语义等同 `source`，标为 deprecated |
| `isBlock` | `boolean` | `tagName === "DIV"` | 块级/行内 |
| `surface` | 枚举 | 调用点显式传入，缺省由 host 推断 | `editor`、`editor-readonly`、`doc-title`、`table-cell`、`ai-message`、`popover`、`preview`、`mindmap`、`export-bake`、`export-image`、`export-window`、`unknown` |
| `rootID` | `string \| null` | 调用点传入或 `closest(".protyle")[data-node-id]`（[syncRootAttributes.ts:22-27](<../../tmp/r1-math-menu-patch/verify2/app/src/protyle/util/syncRootAttributes.ts#L22-L27>)） | 文档根；detached 与导出容器为 null |
| `docMode` | `"editable" \| "readonly" \| "preview" \| "detached"` | `protyle.options.readonly`、`wysiwyg[data-readonly]`（[onGet.ts:648](<../../tmp/r1-math-menu-patch/verify2/app/src/protyle/util/onGet.ts#L648>)）、`isConnected` | 决定能否注入边界字符、能否挂交互元素 |
| `docAttributes` | `Readonly<Record<string,string>>` | 文档 IAL 的 `custom-*` 快照 | 供 detached/克隆表面还原文档覆盖；无文档时为 `{}` |
| `signal` | `AbortSignal` | host 按元素维护 | 下列情况 abort：同元素被新 `mathRender` 调用取代、`unregisterMathRenderer`、`destroy-protyle`、插件卸载 |
| `maxWidth` | `boolean` | `mathRender` 第三参 | 提示渲染器自行完成宽度适配；不承诺与 KaTeX 的 `fitMathWidth` 等价 |
| `isConnected` | `boolean` | `element.isConnected` | 区分“可以渲染”与“能提交到活 DOM” |
| `applyInlineMathBoundaries` | `() => void` | host | 仅在提交成功后，且 `docMode === "editable"`、`surface` 属于可编辑表面时调用；`export-bake`、只读、克隆表面不得调用 |

`surface` 的推断规则（仅在调用点未显式传入时使用）：祖先含 `.block__popover`/`.block__panel` → `popover`；`.document-title-*` → `doc-title`；`.table__cell-rich` 或 `td[data-table-cell-rich]` → `table-cell`；`.agent-chat` → `ai-message`；`.mindmap-view` → `mindmap`；元素未连接 → `export-bake`；“元素就是 `.protyle-wysiwyg` 或其后代，且 `data-readonly="true"`” → `editor-readonly`；其余 `.protyle` → `editor`。

Lite 片段（标题、表格单元格、数据库富文本）在 `mountProtyleLiteFragment` 之后才给 `protyle.block.rootID` 赋值（[documentTitleEditor.ts:118](<../../tmp/r1-math-menu-patch/verify2/app/src/protyle/header/documentTitleEditor.ts#L118>)、[tableCellRichEditor.ts:290](<../../tmp/r1-math-menu-patch/verify2/app/src/protyle/render/tableCellRichEditor.ts#L290>)），而 `mathRender` 在挂载过程中的 `afterSetContent` 就会执行。host 必须在这类调用点显式传 `rootID` 与 `docAttributes`，不能等 DOM 属性。

渲染器接口增加两个可选方法：

```ts
export interface IMathRenderer {
  canRender(context: IMathRenderContext): boolean;
  render(context: IMathRenderContext): Promise<boolean>;
  /** host 判断 data-render 是否仍然有效；未提供时退化为存在非空可视输出 */
  isRendered?(element: HTMLElement, context: IMathRenderContext): boolean;
  /** 撤销接管：移除渲染输出与自身标记，供 host 重渲染 */
  release?(element: HTMLElement, context: IMathRenderContext): void;
}
```

## 渲染与提交语义

1. 认领仍同步完成，早于 KaTeX 的 CSS/JS 加载（[mathRender.ts:37-59](<../../tmp/r1-math-menu-patch/verify2/app/src/protyle/render/mathRender.ts#L37-L59>) 保持）。认领只表示“由该渲染器处理”，不表示已渲染。
2. `render` 返回 `true` 的条件：渲染输出已提交到 `element` 的可视子树（块级 `element.firstElementChild` 下、行内 `element` 下），且渲染器标记存在。下列情况必须返回 `false`：编译失败且按“语法与引擎判定”的失败策略应回退、请求被取代、`ensureRenderPreview` 返回 null、提交前元素被移除。
3. host 在 `render` resolve 后复核：`signal.aborted` 为假、`renderer.isRendered(element, context)` 为真（未实现时检查可视子树非空）。复核失败按 `false` 处理。
4. `false` 或抛错时，host 在同一次 `mathRender` 调用内：`release?(element)`、移除 `data-render`、把元素并入 KaTeX 批次。KaTeX 资源按 id 复用（[addScript.ts:45-56](<../../tmp/r1-math-menu-patch/verify2/app/src/protyle/util/addScript.ts#L45-L56>)）；一次调用里最多出现两个批次（未认领批次与失败回退批次），两批都为空时不加载资源。
5. 禁止空白认领：`data-render="true"` 不能作为“已渲染”的唯一证据。host 在处理克隆、序列化、导入的 DOM 时先调用 `isRendered`，不通过就按未渲染处理。
6. 边界字符由 host 只暴露不自动调用。KaTeX 回退路径由 host 自己调用一次，避免渲染器与 KaTeX 各注入一遍。
7. `maxWidth` 为提示。块级导出宽度由渲染器自行适配（SVG 尺寸或 `max-width:100%`），host 不对 SVG 做 KaTeX 式缩放。
8. 幂等：同一元素同源重复调用不得重复编译，由渲染器去重（插件已有 `data-render-typst` 渲染键与 gate）。
9. 多渲染器按注册顺序取第一个认领者，host 不仲裁优先级；插件 id 必须命名空间化，重复注册覆盖旧实现。
10. `Protyle.mathRender` 的第三参之后新增可选 options，保持向后兼容：

```ts
mathRender(element, cdn?, maxWidth?, options?: {
  surface?: TMathRenderSurface;
  rootID?: string | null;
  docMode?: TMathRenderDocMode;
  docAttributes?: Readonly<Record<string, string>>;
  signal?: AbortSignal;
})
```

## 禁用、卸载与档位切换

1. `unregisterMathRenderer(id)`：从列表移除；abort 该渲染器全部在途 `signal`；对仍连接且由它认领的节点依次 `release?(element)`、移除 `data-render`、调用 `mathRender` 重渲染（交给 KaTeX 或下一个渲染器）。
2. 插件 `onunload` / `disable` 必须走到第 1 条。仅反注册不够，已认领节点会停在 Typst 输出或被清空。
3. `destroy-protyle` 只 abort 该 protyle 范围内元素的 signal，不反注册渲染器。
4. 档位切换（`katex-first` ⇄ `typst-first`）与文档覆盖变更后，插件先释放自己认领的节点（移除 `data-render`、`data-render-typst`、预览子树），再由 host 重渲染，避免 G4 的永久空白。
5. 重新启用插件后允许再次接管；不得残留 shadow 容器、`data-render-typst`、定时器或事件订阅。
6. 兼容性：宿主无 registry API 时插件退回 DOM 观察器路径（[index.ts:974-978](<../../src/index.ts#L974-L978>)），该路径不纳入本契约的“全局接管”表述。

## 语法与引擎判定

| 优先级 | 条件 | 引擎 | 依据位置 |
|---|---|---|---|
| 1 | 源以 `\traw{...}` 包裹 | Typst 原始源码（不套 `$...$`） | [index.ts:378-380](<../../src/index.ts#L378-L380>)、[math-source-template.ts:25-31](<../../src/renderer/math-source-template.ts#L25-L31>) |
| 2 | 源以 `\t{...}` 包裹 | Typst 数学模式（包在 `$...$`） | [index.ts:381-383](<../../src/index.ts#L381-L383>) |
| 3 | 文档属性 `custom-katexmath=1` | KaTeX | [index.ts:239-241](<../../src/index.ts#L239-L241>) |
| 4 | 文档属性 `custom-typstmath=1` | Typst | [index.ts:242-244](<../../src/index.ts#L242-L244>) |
| 5 | 文档头部 `<!-- typst-math -->` | Typst | [index.ts:249-252](<../../src/index.ts#L249-L252>) |
| 6 | 全局 `typst-first` | Typst（默认路径） | [index.ts:247-252](<../../src/index.ts#L247-L252>) |
| 7 | 其余（`katex-first` 且无覆盖） | KaTeX | 同上 |

补充规则：

- 属性并存时保持现有读取顺序（先判 `custom-katexmath`），GUI 写入时主动清理对立项；不得为了“一致”静默删除用户属性。
- 不假设 LaTeX 能当 Typst 编译：不做 LaTeX→Typst 转换，不剥 `$`、不替换宏、不补 `#`、不 trim。渲染器提交给 Typst 的源必须等于 `source`（`\t{}`/`\traw{}` 仅去掉包装前缀）。
- 失败可见性按认领来源区分：
  - 第 1、2、4、5 级（用户或文档显式要求 Typst）：`compile-error` 时返回 `true`，展示 Typst 诊断，不回退 KaTeX，不修改源。
  - 第 6 级（仅全局默认）：`compile-error` 时返回 `false`，同次调用回退 KaTeX，并提示一次“该公式按 KaTeX 渲染”，避免每次刷新重复提示。
  - 基础设施错误（Worker/资源/超时）：先按现有自愈路径重试（[index.ts:1003-1026](<../../src/index.ts#L1003-L1026>)），仍失败返回 `false` 回退，并记录文档级诊断，不得静默空白。
- 引擎判定结果进入渲染键（插件现有 `createRenderKey` 含 `raw` 与 `content`，需补文档决策来源），同一源不得在刷新间反复切换引擎。
- 同一文档可以不同公式使用不同引擎；不要求整篇统一。

## 私有渲染器与诚实边界

以下内容不在接管范围，文档与验收不得写成已接管：

- `richClipboard` 直接生成 MathML 供外部剪贴板使用（[richClipboard.ts:255](<../../tmp/r1-math-menu-patch/verify2/app/src/protyle/util/richClipboard.ts#L255>)）。Typst 公式复制到外部仍按 KaTeX 投影；`\t{}` 源通常无法被 KaTeX 解析，代码会捕获异常并保留原节点，源不丢。
- 微信预览用 MathJax 直接重写公式容器（[wechatMath.ts:4](<../../tmp/r1-math-menu-patch/verify2/app/src/protyle/preview/wechatMath.ts#L4>)）。已认领节点会被覆盖 `innerHTML`，`data-render`/`data-render-typst` 残留。该表面的 Typst 保真属于未解决分歧。
- Copilot 2.8.22 聊天面板直接调用私有 KaTeX（外部插件，不在本源码树）。默认 hook 覆盖不到，不得据 `mathRender` 有 hook 就声称接管。
- 第三方插件调用 `Protyle.mathRender`（[ProtyleMethod.ts:22](<../../tmp/r1-math-menu-patch/verify2/app/src/plugin/ProtyleMethod.ts#L22>)）属于覆盖范围；插件自行写 KaTeX HTML 或插入后不调用 `mathRender`，则不在范围内。
- 搜索摘要、反链列表文本、文件树只显示纯文本，不存在公式渲染面。
- 导出 HTML 被外部浏览器打开时没有任何插件与 registry，只有烘焙结果；Markdown/Word 导出不渲染公式，也不烘焙。
- 移动端、Web、发布静态页的 registry 行为未在本文核对；发布链路公式来源需要单独证据，不能拿桌面 patched 结果代替。

可选检测手段（只用于诊断，不算接管）：

1. 开发模式下包装 `window.katex.renderToString`，统计调用次数与来源堆栈摘要。必须默认关闭，不改变渲染结果。
2. 用 `MutationObserver` 监测没有 `data-render` 认领记录却出现 `.katex` 子树的节点，输出计数与路径。
3. 在验收报告中单列“私有渲染器用例”，记录实际渲染引擎与截图，与默认链路分开。

## 实现拆分

### A. siyuan-patch（新补丁，建议命名 `math-render-surface-context.patch`）

1. 扩展 `IMathRenderContext`/`IMathRenderer`（上文字段与可选方法），context 构造保持同步、廉价。
2. 认领所有权表：`WeakMap<element, {id, context, controller}>` 与按 id 的已认领集合；新增 `releaseClaim(id)` 与 abort 逻辑，供 `unregisterMathRenderer` 使用。
3. `mathRender`：render 后复核再判定成功；失败时先 `release` 再并入 KaTeX；不自动调用边界函数；把 `options` 透传给每个调用点的 surface/rootID/docMode/docAttributes。
4. 调用点标注：`processRender` 透传；[export/index.ts:674](<../../tmp/r1-math-menu-patch/verify2/app/src/protyle/export/index.ts#L674>)、[export/index.ts:1315](<../../tmp/r1-math-menu-patch/verify2/app/src/protyle/export/index.ts#L1315>)、[export/util.ts:359](<../../tmp/r1-math-menu-patch/verify2/app/src/protyle/export/util.ts#L359>)、标题预览/编辑/冲突、表格单元格、Agent、脑图、AV、`documentTitleDOM` 增量路径、`fragmentEditor` 序列化路径。
5. 烘焙：支持 detached 与 `docMode: "detached"`；逐节点失败回退 KaTeX 并在主窗口烘焙，混合场景不允许写回 `data-render="true"` 空容器；烘焙时不注入边界字符；返回成功/失败计数供诊断。
6. 克隆/序列化复位助手 `resetMathRenderState(element)`，在脑图 clone、标题增量 clone、`fragmentEditor.cloneContent` 使用（移除 `data-render`、`data-render-typst`、预览容器与阴影宿主）。
7. 补丁需绑定 v3.8.10 与 revision，`git apply --check` 通过；旧补丁与新补丁的叠加顺序在文件头写明，不允许静默替换旧补丁。

### B. 插件适配（`src/index.ts`、`src/renderer/*`）

1. `canRender` 改用 context 的 `surface`/`docMode`/`rootID`/`docAttributes`；不再要求 `closest(".protyle-wysiwyg")` 已连接。
2. `render` 接入 `context.signal`；所有提前返回路径（取消、取代、`ensureRenderPreview === null`、跳过重复提交）改为 `false`，并调用自身清理。
3. 新增 detached 渲染路径：`ensureRenderPreview` 在 `surface === "export-bake"` 时允许未连接容器；其余表面保持连接检查。
4. 只有提交成功后调用 `applyInlineMathBoundaries`，且限定可编辑表面；导出/只读/克隆表面跳过。
5. `maxWidth`：块级导出按容器宽度限制 SVG 宽度。
6. 按“语法与引擎判定”的失败策略区分显式 Typst 与全局默认；不修改源，不做 LaTeX→Typst。
7. 档位切换前释放认领；`onunload` 走 host 的 `releaseClaim` 或自行清理已知根节点。
8. 克隆安全：`isRendered` 检查 shadow 内 svg 是否仍存在；克隆节点判定为未渲染，交给 host 重渲染。若 host 不实现 `resetMathRenderState`，插件需要自带清理入口供宿主调用。
9. Agent 的 `b3-typography` 容器不认领；不伪造可见性。

### C. 合成宿主验收

1. 使用 patched 构建与隔离工作区，不写真实笔记；脚本化打开文档、预览、浮窗、导出，采集 DOM 快照、认领/回退计数和 console。
2. 每个用例输出 JSON（表面、rootID、docMode、引擎、`data-render` 状态、可视输出是否存在、失败原因），路径固定可复现。
3. 空白审计：页面内所有 `data-render="true"` 节点必须存在渲染器输出，否则判 FAIL，不按“视觉上没报错”放过。
4. 跨窗口用例需要两个窗口各自注册 registry；导出预览窗口用例必须验证无插件时仍能显示烘焙结果。

## 测试矩阵

| ID | 表面 | 前置 | 操作 | 通过判据 |
|---|---|---|---|---|
| T1 | 编辑器 | `katex-first`，无标记 | 打开含 `\frac{1}{2}` 的文档 | 走 KaTeX，不加载 Typst Worker，无空白 |
| T2 | 编辑器 | `typst-first`，无标记 | 打开仅含 LaTeX 语法的公式 | 同次调用回退 KaTeX，`data-content` 不变，无空白，提示仅一次 |
| T3 | 编辑器 | `typst-first` | 打开合法 Typst 公式 | Typst 渲染，存在 svg，`mathRender` 不动态加载 katex JS/CSS |
| T4 | 编辑器 | `katex-first` + `custom-typstmath=1` | 打开文档 | Typst；反之 `custom-katexmath=1` 在 `typst-first` 下走 KaTeX |
| T5 | 编辑器 | 任意档位 | 输入 `\t{x^2}` 与 `\traw{...}` | 均 Typst；raw 不套 `$...$`；源不被改写 |
| T6 | 导出 HTML | `typst-first` | `onExport` 导出 HTML | 产物在无插件浏览器打开仍显示公式；无 `data-render` 空容器 |
| T7 | PDF 预览 | 一个可编译 + 一个不可编译公式 | 打开导出预览并打印 | 成功节点 Typst SVG，失败节点 KaTeX，无空白、无溢出 |
| T8 | 浮窗/反链 Panel | 被引块含 Typst 公式 | 悬停打开浮窗 | `surface=popover`，公式渲染正常；只读表面不新增 ZWSP/FEFF 文本节点 |
| T9 | 表格单元格 | 含行内公式的富文本单元格 | 打开编辑、提交、再次打开 | 提交后与重开都显示公式，`getBlockHTML` 不写入空预览容器 |
| T10 | 文档标题 | 标题含行内公式 | 编辑标题、触发增量更新、打开冲突预览 | 三处都不空白，`data-render` 不被克隆后误用 |
| T11 | AI/Agent | 对话含公式 | 渲染用户消息与 assistant 消息 | 用户消息可 Typst，assistant 维持 KaTeX，报告与实际一致 |
| T12 | 脑图/列表视图 | 源块含 Typst 公式 | 打开视图副本 | 副本公式不空白（clone 复位或重渲染生效） |
| T13 | 跨窗口 | 两个窗口都加载插件 | 各自打开同一文档 | 两窗口都渲染；卸载其中一个窗口的插件不影响另一个 |
| T14 | 导出预览窗口 | 已烘焙产物 | 在无插件 realm 打开 | 只显示烘焙结果，不依赖 registry |
| T15 | 禁用/卸载 | 已有认领节点 | 禁用插件 | 节点恢复 KaTeX，`data-render`/`data-render-typst`/shadow 清除，无定时器残留 |
| T16 | 档位切换 | 两种档位往返 | 来回切换并刷新 | 所有节点重渲染，无 `data-render="true"` 空节点 |
| T17 | 竞态 | 渲染中修改内容、关闭文档、注销渲染器 | 触发 abort | 不提交旧结果、不留认领、`mathRender` 返回不挂起 |
| T18 | 宽度 | 宽公式 | PDF 导出 | 按页面宽度适配，不裁切、不溢出 |
| T19 | 私有渲染器 | Copilot 面板、微信预览、外部复制 | 逐一执行 | 记录实际引擎；文档不写“已接管”；源不丢 |
| T20 | 空白审计 | 上述全部用例跑完后 | 扫描页面 | 无“`data-render=true` 且无输出”的节点 |

验收证据至少包含每个用例的 DOM 快照、认领/回退计数、引擎分布和失败原因；证据文件不得包含真实笔记内容或凭据。

## 未决事项

- `surface` 推断规则的边界（例如嵌入块中的浮窗、移动端底部反链）需要在实现时补测，本文给的是初版映射。
- 是否把预览容器从 shadow DOM 改为 light DOM 以彻底消除 clone 风险，需要单独评估样式隔离代价；在决定前依赖 `resetMathRenderState` + `isRendered` 兜底。
- 文档自定义属性在 Lite/克隆表面的传递方式（`docAttributes` 快照 vs 复制属性）尚未选定。
- 微信预览与剪贴板的 Typst 保真是独立需求，不在 R4 默认链路内。
