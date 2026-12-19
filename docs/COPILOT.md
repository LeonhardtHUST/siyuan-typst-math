# 让 SiYuan Copilot 按笔记里的写法处理公式

如果你把全局设置改成了「Typst 优先」，但一篇旧笔记指定了 KaTeX，Copilot 应该在这篇笔记里用 LaTeX。遇到显式写成 `\t{…}` 的公式，它仍会按 Typst 处理。你可以先让它解释判断依据，再决定是否修改。

## 切换对话里的公式

对话顶部的按钮显示当前引擎。初次打开时跟随 Typst Math 的全局设置。点击按钮可在 KaTeX 和 Typst 之间切换，已有消息和新回复都会更新。切换只影响当前窗口的 Copilot 对话，不改笔记或消息源码。更改全局引擎后，对话立即跟随新设置。个别公式无法用 Typst 渲染时，仍显示 Copilot 原来的结果。

## 第一次使用

1. 启用带有 `kernel.js` 的 Typst Math 和 SiYuan Copilot。当前版本提供 25 个工具。已有可用的 Copilot 模型时，无需额外密钥、外部 MCP 服务或手动复制技能。
2. 在 Copilot 的 Agent 工具列表里找到 Typst Math。用 `formula_context` 试读。调试时启用 `formula_check` 和 `formula_debug`。在文档末尾新建块公式用 `formula_create`。编辑推导时启用 `formula_edit`、`formula_number`、`formula_audit`、`formula_references` 以及下文的跨文档查询工具。需要写入引用时再启用插入和修复工具。工具的显示标题已去掉插件名前缀。思源会给实际调用名加上插件标识和自动生成的后缀。较长的名字可能被截短，请使用工具列表返回的完整调用名。
3. 保存笔记，把文档或公式块的链接发给 Copilot。若助手无法识别链接，请直接提供块 ID。试着说：

   > 先查这个块里的公式。告诉我每条公式用哪种语言、为什么，以及它的编号。不要改笔记。

   > 把第二个行内公式里的上限改成无穷大，按我的符号偏好写。先给我看修改前后的源码。

   > 给这个公式块加一个按节计数的编号，标签用 eq:energy。保存后把引用发给我。

   > 把第二个行内公式转成 Typst 给我看，再按我的符号偏好检查无穷大的写法。保留笔记原文。

   > 检查这篇笔记里重复的公式标签和找不到目标的引用，列出所在块。再查一下哪些段落引用了 eq:energy。

   > 把这条 Typst 公式导出成三倍大小的透明 PNG，保留编号。保存到思源资源库，把图片链接发给我。

   > 让这篇笔记跟随全局设置。先告诉我切换后会用哪种语言，等我确认再改。

工具没出现时，先确认安装包包含 `kernel.js`，思源允许加载插件并向 MCP 提供插件工具。启用 Typst Math 后重新载入 Copilot 或重启思源。工具说明随包提供，也包含在 MCP 描述中。

## 编辑推导时的引用检查

即使没有单独要求管理引用，`formula_context` 也会通过 `referenceGuide` 提醒助手核对“由上式”等回指，优先使用能跳转的引用。每个公式块的 `localReferences` 统计本篇指向它的原生引用和已解析的段落属性引用。`localIssueCount` 统计整篇的编号和引用问题，可用 `formula_audit` 定位。两项都是本地统计，零值不能排除外部反链。

修改带编号或被引用的公式时，`formula_edit` 预览会返回 `referenceReview`。核对标签变化后，助手应先查反链并记下来源，保存后再检查这些来源文档。检查工具只识别已有的公式引用。手写的“式 (3)”需要结合正文判断，段末追加工具无法原位替换它。助手应在授权范围内预览并保存改动。

## 跨文档引用

要引用另一篇笔记里的公式，可以让 Copilot 先查找、预览，再保存。

> 在所有笔记本中查找带有 eq:energy 标签的公式。列出来源和编号，等我选择后，在指定段落末尾插入引用。先让我看预览。

| 工具 | 用法 |
| --- | --- |
| `search_equations` | 按 `query` 搜索标签、编号、源码、路径或 `@f` 这样的符号。传 `documentId` 时默认查本篇，否则查全部笔记本。带上文档 ID 并选 `scope: "notebook"` 可查同一笔记本。继续搜索时同时传回 `nextOffset` 和 `nextMatchOffset` 作为 `offset` 和 `matchOffset`。 |
| `resolve_equation_reference` | 用公式块 `blockId` 或目标 `documentId` 加 `label` 解析引用。传来源文档 `sourceDocumentId` 可以看到跨文档显示效果。子式用 `label` 区分。可传 `template` 预览自定义格式。 |
| `get_equation_backlinks` | 用公式块 `blockId` 查询直接引用它的来源段落及路径，可用 `label` 筛选子式。同段重复引用在 `slots` 中分别列出。 |
| `inspect_equation_references` | 用 `documentId` 检查该文档的传出引用。结果区分已解析、标签无效、无法读取、目标缺失、未编号和目标不唯一。暂时读不到时请先检查笔记本是否已打开。 |
| `insert_equation_reference` | 用 `documentId` 和 `blockId` 指定来源文档和段落，用 `targetBlockId` 和可选的 `label` 指定目标。把原生块引用追加到段落末尾。 |
| `repair_equation_reference` | 目标选择同上。用检查结果中的 `kind` 区分原生引用和段落属性引用。原生引用还需提供从 0 开始的 `slot`，只替换选中的一处。 |

搜索、反链和检查按页返回。空页也可能有后续结果，请查看 `nextOffset`，直到它为 null。搜索和反链返回的 `unavailable` 表示未能核实的文档数。搜索只列出可唯一定位的编号公式。

插入或修复时，先核对来源段落、目标块和预览中的编号。保存时传回相同参数、`revision` 和 `apply: true`。原生引用写入支持能核对 Markdown 和已保存引用结构的单行段落。多行段落、含 HTML 标记或转义实体等无法安全回写的内容可能被拒绝。跨文档段落属性引用使用文档 ID 和标签，移动后建议再次检查。

## 调试公式

例如，让助手检查采样时刻 `t=nT_s`。Typst 把 `nT` 当作一个名字。表示乘积时，改写成 `t = n T_s` 或 `t = n dot T_s`。如果预设里已经定义了 `nT`，保留原名。

1. 读取、新建和修改公式时，查看 `syntax` 中的错误和建议。预览转换和美化时，`targetSyntax` 检查转换后的源码。检查基于完整公式，搜索结果只显示一行时，位置仍相对整个公式块。
2. 自动检查最多展示 5 条问题。用 `formula_check` 详细检查，最多返回 100 条。`capped` 表示结果受限。`clean` 表示静态检查未发现问题，`unchecked` 表示无法完成检查。KaTeX 静态检查只覆盖花括号等结构，原始 Typst 需要实际编译。
3. 用 `formula_debug` 检查已有公式时给出 `blockId` 和 `slot`，调试修改稿时另传完整的 `source`。调试新稿时传 `documentId`、`source`、`engine` 和 `display`。打开启用插件的思源窗口后，`compilation` 会返回编译结果、问题类别和可用的源码位置。缺少前端或文档上下文时返回 `unavailable`。调试不会保存笔记或上传图片。
4. 静态检查和 KaTeX 的位置从 0 开始，按 UTF-16 计算。Typst 编译器的 `userRange` 从 1 开始，按去掉包装后的行列计算。先改第一处错误，再调试完整新稿。新建和编辑工具拒绝保存有静态错误的稿件，警告需自行判断。

静态检查按源码、语言和界面语言的 SHA-256 摘要缓存。前端编译缓存还区分行内和块公式、预设、资源、宏及引擎上下文。两种缓存都只保存在内存中，`cached` 表示复用了检查结果。普通读取不会触发批量编译。

## Typst 编辑指引

从 0.2.0 起，插件在 `formula_context` 的返回值中增加了 `typstEditing`。当前页包含 Typst 公式时，助手会收到一份编辑指引。纯 KaTeX 页面不附加。没有指定目标或正在起草空文档时，按全局或文档语言决定。原始 `\traw{…}` 和普通公式分别说明。

例如，`W_T(0)` 可以编译，但括号里的 0 也会落到下标位置。若要表示在 0 处求值，可写 `W_T (0)` 或 `W_(T)(0)`。若整个函数值都是下标，可写 `W_(T(0))`。`formula_check` 和 `formula_edit` 预览会提示这类歧义。插入位置按原始源码的 UTF-16 偏移计算，插件不会自动替你改写。

## 工具能读写什么

| 工具 | 输入和结果 |
| --- | --- |
| `formula_context` | 不传参数时查询全局语言和 Typst 符号偏好。给出 `documentId` 查已保存的整篇笔记，给出 `blockId` 查一个块。可用 `query` 匹配源码、标签或编号。每页最多 20 条，把 `nextOffset` 作为下次的 `offset`，直到它为空。 |
| `formula_convert` | 预览 Typst 与 LaTeX 之间的转换。传入 `blockId` 和从 0 开始的 `slot`，默认选第一条。按公式当前语言决定方向。遇到不支持的语法会说明原因。 |
| `formula_format` | 预览 Typst 数学源码的美化结果，定位方式同上。`spaces` 调整间距，`lines` 在显式换行符后另起一行。两项默认开启，可单次关闭。编辑器面板里的临时开关不会同步到内核。 |
| `formula_references` | 传入公式块的 `blockId`，或传 `documentId` 和 `label`。多行编号的块请同时传入标签。可先从 `formula_context` 的 `lineNumbers` 读取行标签和从 0 开始的行号。返回显示编号、可粘贴的原生引用和本文档内的引用位置。同段多次引用会分别列出。 |
| `formula_audit` | 传入 `documentId`，检查标签重名、格式错误、引用目标缺失或不唯一等问题。也会列出引用本篇未编号公式的静态 Typst 块引用。 |
| `formula_symbols` | 用 `query` 查数学符号。可指定文档或公式，返回两种语言的写法和适合当前位置的 `insert`。 |
| `formula_outline` | 用 `documentId` 列出函数、变量和参数，统计定义、调用和引用次数。可按名称片段 `query` 或类型 `kind` 筛选。 |
| `formula_trace` | 用 `documentId` 和 `name` 查所有同名位置。只想追踪某一次定义时，传 `blockId`、`slot` 和 `position`。可用 `role` 筛选定义、调用或引用。 |
| `formula_usage` | 传 `documentId` 查看符号用法统计，预览按偏好统一写法后的变化。 |
| `formula_complete` | 给出源码 `source` 和光标位置 `position`，获取编辑器补全建议。 |
| `formula_create` | 在文档末尾追加单个块公式。预览时传 `documentId`、`source` 和 `engine`，确认后带回一次性 `revision` 保存。 |
| `formula_debug` | 在目标文档的渲染环境中调试单条公式，分别返回静态检查和编译结果。 |
| `formula_check` | 对 Typst 数学源码或 KaTeX 结构做静态语法检查，返回问题和位置。也可像补全一样用 `blockId` 和 `slot` 读取已保存的公式。 |
| `formula_help` | 用 `keyword` 查编辑器中的关键词说明。可指定 `engine` 和 `lang`。 |
| `formula_export` | 给出 `blockId`、`slot` 和 `format`，返回源码、Markdown 或文件导出选项。保存文件时返回资源路径和 Markdown 链接。 |
| `formula_settings` | 无参数读取全局设置。可修改默认语言 `mode`、符号偏好 `usage`、轻量渲染 `lightMath` 和静态资源来源 `assetSource`。全局引擎保存后会同步到已连接的窗口和 Copilot 对话。其他设置请重载插件后使用。 |
| `formula_mode` | 用 `documentId` 选择整篇笔记，或用 `blockId` 选择一个公式块。省略 `mode` 可查询。传 `typst`、`katex` 或 `follow` 可指定语言或取消覆盖。切换语言会保留原有源码和显式包装。 |
| `formula_edit` | 修改一个已有公式。带回文档 ID、块 ID、从 0 开始的 `slot`、`revision` 和 `engine`。传完整的 `source`，保留原有包装，去掉最外层美元符号。支持块公式和段落、标题里的行内公式。 |
| `formula_number` | 只处理整块编号。已使用行标签的公式请在源码中修改行末标记。带回文档 ID、块 ID 和 `revision`。传 `style` 可切换按节、按章、全文数字、大小写罗马数字、圈号或字母。首次只给样式会自动生成标签。传空字符串 `label` 并省略样式可取消编号。 |

转换、美化、引用查询和编号检查都只读。预览不会改动笔记，也不保证转换前后含义一致。请先核对转换结果和目标公式语言。引用查询和编号检查支持 `offset` 与 `limit` 分页。它们识别按标签引用的段落，以及静态锚文本为 `式`、`公式`、`Eq.`、旧版 `Typst` 或有效引用模板的原生块引用。`formula_references` 和 `formula_audit` 仅处理当前文档，跨文档请用上面的工作空间工具。

起草时看文档的 `documentEngine`，修改时看每条记录的 `engine` 和 `reason`。优先级依次为显式包装、公式块属性、文档属性、文首旧标记、全局设置。同一级属性冲突时采用 KaTeX。Typst 写法参考 `typstPreferences`，例如 `infinity` 对应 `oo`。详见[渲染开关与编号](USAGE.md)。

例如，要找出某个 `f(x)` 定义的全部调用，先用 `formula_outline` 找到定义，再把它的 `blockId`、`slot` 和 `from` 传给 `formula_trace`，其中 `position` 取 `from`，`role` 取 `call`。源码偏移按 UTF-16 从 0 起算，行列从 1 起算。用 `nextOffset` 继续翻页。

追踪与编辑器的 Ctrl 悬停共用分析逻辑。它按文档顺序识别常见定义，区分形参和重新定义。各公式独立编译，复杂宏或动态生成的名称可能无法识别。若 `truncated` 为真，说明有超长公式或匹配项过多，结果不完整。

首次编号默认使用 `decimal`。还可选 `chapter`、`section`、`roman`、`roman-upper`、`circled` 和 `alphabetic`。保存后用返回的 `reference` 插入思源原生块引用，重排后编号可以更新。标签在文档内须唯一。改名或取消前请检查按标签查找的段落引用。编号工具本身不会改动正文。

## 导出单条公式

- 选 `source` 或 `markdown` 直接获取文本。Markdown 会按行内或块公式补上美元符号。这两种格式只需思源内核运行。
- Typst 公式可以导出 `svg`、`png` 和 `webp`。图片可设置 1 到 4 倍的 `scale`，背景可选 `transparent`、`white` 或十六进制颜色。已编号的块公式可传 `includeNumber: true`。KaTeX 公式可导出 `mathml` 文件。
- 先预览导出选项。保存时带回原参数、`revision` 和 `apply: true`。插件把文件存入思源资源库，正文保持原样。看到 `frontend-unavailable` 时，请打开已启用插件的思源窗口。看到 `export-unconfirmed` 时，请先检查资源库，避免重复上传。

## 确认与隐私

- 新建、编辑、编号、导出文件、修改全局设置、切换语言、插入和修复引用默认只预览。写入需要带回 `revision` 和布尔值 `apply: true`。助手可以直接传这个参数，插件不会另弹确认框。建议在 Copilot 保留写操作确认。只需要建议和检查时，可关闭这八个工具。
- 查询读取已保存的文档，不改变编辑区加载范围。渲染时根据插件设置加载资源。选择 jsDelivr 会向第三方 CDN 请求静态文件。使用云端模型时，Copilot 可能将工具返回的公式源码、标签、块 ID、笔记本名、文档路径和偏好发送给模型服务商。
- 写入前重新核对源码、所属块、语言和设置。看到 `stale` 时先重新查询。看到 `unconfirmed` 时写入可能已发生，请先检查笔记，避免重复提交。检查和保存之间仍可能有并发修改，请勿同时编辑目标块。
- 编辑工具只修改已有公式。保存后请查看渲染结果。无法唯一定位、可能破坏 Markdown 结构或超出处理上限的内容会被拒绝。单篇最多处理 2,048 条公式，超过 8,192 个 UTF-16 代码单元的单条源码只返回截断预览。

## 验证范围

在原版思源 3.9.0 的隔离工作区中，通过 Copilot 2.8.24 客户端验证了新增工具的发现、公式追加与回读、防重复提交及前端不可用时的调试结果。连接 Chrome 后，验证了 Typst 连写变量报错、修正、编译缓存命中，以及 KaTeX 的正常和错误公式。

在 Linux 隔离工作区中，使用[思源 3.8.12 内核](https://github.com/siyuan-note/siyuan/blob/v3.8.12/kernel/plugin/api_agent.go)和 [Copilot 2.8.24 的 MCP 客户端函数](https://github.com/Achuan-2/siyuan-plugin-copilot/blob/8a4336f941eff9e4d7d612be38932eb980540a37/src/tools/index.ts)验证工具发现、全局设置和语言切换、跨块定义与调用追踪、补全、语法检查、关键词帮助、符号用法、公式读写、文本导出、转换与美化预览、编号和同段多处引用。另用两个合成笔记本验证了跨文档搜索、面包屑显示、插入、反链查询、失效检查、原生引用和段落属性引用修复，以及拒绝重复提交。另在 Chrome 158 中验证了 SVG、PNG、WebP 和 MathML 文件的保存与回读。在思源中用模拟对话侧栏验证了行内和块公式渲染、两种默认引擎及切换。通过 MCP 预览全局引擎时界面保持不变，保存后对话随之切换。未调用模型，未验证真实 Copilot 对话、旧版思源或移动真机。

维护者可在支持独立网络、挂载与 PID 命名空间的 Linux 环境复测。使用官方 Linux x86_64 资源、上述提交的 Copilot 源码和可信构建目录，勿传入真实笔记工作区。

```sh
node scripts/verify-copilot-host.mjs /path/to/siyuan/resources /path/to/siyuan-plugin-copilot /path/to/dist /path/to/official-linux.tar.gz
```
