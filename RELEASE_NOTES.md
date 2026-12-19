# 0.3.3 公式调试、引用检查与行内报错

- 行内公式渲染失败时，正文直接显示简短原因，如 `✕ unknown variable: nT`。悬停可查看详细提示，警告仍用 `⚠`。
- Copilot 新增 `formula_create` 和 `formula_debug`。可在文末追加块公式，也可以在目标文档中调试 Typst 和 KaTeX 公式。读取、新建和修改时自动检查语法，重复检查可复用缓存。
- Typst 写作指南补充了乘法空格、上下标和 LaTeX 命令误用等示例。表示采样时刻时，写 `t = n T_s`，避免把 `nT` 读成一个变量。
- Copilot 在起草和修改推导时会收到公式引用指引。预览可查看本篇引用数和标签变化，方便在保存前查反链、保存后复查来源。
- 插件的下拉选项沿用公式类型菜单的样式和键盘操作。
- 新增离线编辑技能，支持在没有连接思源时编辑 Typst 与 KaTeX 混排笔记，核对逐行编号和引用。

# 0.3.2 公式浮窗快捷键与类型菜单

- 修复在公式编辑器或查找框中按 Ctrl+R 导致页面刷新的问题。插件快捷键优先，其他命令按思源的快捷键设置执行。
- 公式类型菜单跟随思源的亮暗主题。选项文字左对齐，右侧对勾标记当前类型。可用方向键选择、Enter 确认、Esc 关闭。

# 0.3.1 修复公式替换后的撤销

- 替换后无需点回公式编辑框，直接按 Ctrl+Z（macOS 用 ⌘Z）即可撤销。一次「全部替换」可一步撤销。继续修改查找词或替换词时，快捷键仍可撤销输入框里的修改。

# 0.3.0 公式类型转换与编辑历史

- 点击编辑器左上角的公式类型，在行内公式与公式块之间转换。选中公式后可用键盘插入换行或删除公式，选中列表中的公式块还可用 Tab 和 Shift+Tab 调整层级。
- 同一次会话中重新打开公式后可继续撤销和重做。在设置中可调整历史记录容量。
- 可见行都无法折叠时，行号栏自动收窄。缩小 Copilot 工具栏的引擎图标。
- 开发和升级验证目标同步到原版思源 3.9.0，最低兼容版本仍为 3.8.10。

# 0.2.4 公式编辑器交互优化

- 隐藏行号左侧常驻的灰线。空行、续行和其他行的行号现在都有一致的悬停提示，已编号的公式仍保留标记。
- 长公式首次打开时即可滚动。拖动编辑器边框时，滚动条会实时更新。
- 调整 VS Code Light+ 和 Dark+ 的语法配色，减少长公式中反复出现的亮色。
- 浮窗标题垂直居中。打开和关闭工具浮窗时，编辑器平滑让位和复位。切换「编号」和「引用」时，浮窗不再上下跳动。
- 发版只跟踪 GitHub Release 工作流，创建发行版和 npm 发布均成功后即结束。

# 0.2.3 快速插入公式引用

- 在正文输入 `((=` 打开公式选择器，按 Enter 插入引用。也可以输入 `/eqref`，在思源快捷菜单中选择「插入公式引用」。
- 「引用位置」改名为「引用」。在「编号与引用」中复制引用，直接粘贴到正文即可。一个公式块有多个编号时，可选择要引用的子式。公式重排后，引用中的编号会自动更新。
- 从引用列表跳到正文后，点击「返回公式」即可回到原处。按钮会自动消失。
- 长公式会先利用编号左侧的空余宽度，仍然放不下时才显示横向滚动条。调浅了 VS Code Light+ 配色下的焦点行背景。
- 发布流程在 GitHub Release 创建和 npm 发布成功后结束。需要核验 npm 同步情况时，可手动运行只读检查。

# 0.2.2 工具栏图标更新

- Copilot 顶部的公式切换按钮显示当前引擎的标志。Typst 使用 t，KaTeX 使用 TeX。切换时按钮宽度保持不变，Typst 模式下不再常亮。
- 「返回引用」改用思源原生返回图标，跟随所选图标包。
- 修复浏览器测试偶尔在文件读取或标签预览完成前就判定失败的问题。

# 0.2.1 跨文档公式引用

- 在段落块菜单中选择「插入公式引用」，即可在当前文档、当前笔记本或全部笔记本中搜索已编号的公式。支持按公式、标签、路径、编号和符号查找。
- 同一文档中显示「式 (1)」，跨文档显示「向量 › 式 (1)」，跨笔记本显示「数学 › 向量 › 式 (1)」。三种格式可单独设置。公式顺序改变后，引用跟随目标文档重新编号。
- 悬停可预览公式和完整路径，单击跳转后可逐级返回。右键单击失效引用可重新关联。改进「引用位置」中的公式预览和路径显示，修复部分摘要显示为 Typst 的问题。
- 改进 Markdown、HTML 和 PDF 导出中的引用显示。Copilot 新增六个工具，可查找公式、解析引用、查看反链、检查引用、插入引用和修复引用。

# 0.2.0 数理写作与 AI 协同

在已有的结构标签、公式编号和文档符号追踪基础上，本版改进了助手编辑公式和跨应用复制的体验。

- Copilot 查询 Typst 公式时，`formula_context` 会随结果返回编辑指引。混合文档按当前页的公式语言提供指引，纯 KaTeX 页面不附加。无需启用新工具。
- `formula_check` 和 `formula_edit` 预览会提示括号可能被排进上下标的位置。例如，若要在 0 处求值，可将 `W_T(0)` 写成 `W_T (0)`。插件不会自动修改原式。
- 在正文选中一条完整公式，或在公式编辑框中全选后复制，纯文本会带上 Markdown 定界符。行内公式使用 `$…$`，块公式的首尾各有一行 `$$`。局部复制和「复制源码」保持原样。

# 0.1.28

- 新增「结构标签」。选中一段文字和几条公式，就能把它们编为一组，标成定理、证明或例题。从文档标题菜单可查找标签、跳回原文或调整分组。修复强制刷新后部分标签未能自动恢复的问题。
- 内置 93 个基本标签。可编辑英文全称、英文简称、中文名和备注，也可增删自定义标签、导入或导出词表。Typst 和 KaTeX 分别保存显示模板，可选常规或粗体字重，按标题层级显示「定理 1.2.3」等多级编号。
- 导出 Markdown 时，结构标签和公式编号会列入可跳转的目录。直接下载的 Typst PDF 包含书签，浏览器打印版提供页内目录。
- 按住 Ctrl 悬停在公式符号上，可追踪当前文档中函数和变量的定义、调用和引用。Copilot 也可查询这些位置、检查语法、提供补全建议和查看符号用法。内核工具增至 17 个。
- SiYuan Copilot 对话顶部新增 KaTeX 和 Typst 切换按钮。切换后会更新已有消息和新回复。修改全局公式引擎时，对话会同步切换。

# 0.1.27

- 修复在公式引用前按回车或粘贴引用时，原文与编号短暂重叠、后文跟着移动的问题。旧引用也会生效，无需修改笔记。
- 公式编辑器和设置预览共用工具栏分隔线样式，修复部分缩放比例下线条粗细不一的问题。
- 「高亮当前源码行」默认开启，自动换行的部分也会显示底色。已保存的开关状态保持不变。可在「公式 → 编辑器配色」中关闭。
- 合并重复的单元测试，改用浏览器和真实 Typst 编译器验证更多渲染、公式转换和错误定位流程。

# 0.1.26

- 在「公式 → 编辑器配色」中，可为思源的浅色和深色模式分别选择 VS Code Light+、Dark+ 或 IntelliJ IDEA Classic Light、Darcula。默认跟随思源，使用 Light+ 和 Dark+。关闭跟随后可固定使用一套配色。正文中的公式配色保持不变。
- 新增「高亮当前源码行」，默认关闭。开启后，自动换行产生的多行文字共用一层底色，随光标即时切换。
- 拖动标题栏后可继续在原光标或选区处输入。尚未定位光标时从源码末尾开始。悬停在底栏「语法检查」上可分别查看错误数和警告数。
- 打开编辑器时，空间充足就完整显示工具栏。手动缩窄后仍可横向滚动。修复部分分隔线只在悬停时出现、代码区底部多余圆角和折叠后行号误亮的问题。
- 调整折叠箭头与边框的间距。箭头、编号色条和工具按钮的过渡遵循动效时长设置及系统的减少动态效果偏好。
- 将重复的界面单测合并为浏览器操作流程。常规检查和发布前检查都会运行浏览器与真实 Typst 编译测试。

升级前可导出预设。回退前请备份插件设置，旧版不支持新增的编辑器配色选项。

# 0.1.25

- 「公式编号」升级为「编号与引用」。点公式右侧的引用计数，查看引用段落并跳回原文。修复编辑段落时引用短暂显示为 Typst 的问题。
- 单击行号选中整行源码。右键单击行号管理编号与引用，触屏上请长按。语法检查移到底栏，右侧显示光标位置、行数和字符数。
- 工具栏按用途分组。自动换行默认开启，关闭后可水平滚动。拖动编辑器单边时，另一边保持原尺寸。
- 只折叠跨行括号或内部至少 24 个字符的单行括号。同一行的并列组可以一起收起。点占位符单独展开一组，光标随之移入括号。折叠视图保留等宽字体。
- 修复多行公式组分高亮被遮挡、预览重绘后高亮消失，以及连续编辑时旧渲染请求误触发 KaTeX 回退的问题。
- 调整行号、下拉框和滚动条样式。在「编辑器外观」中可将动画时长调整为 0× 到 2×，默认 1×，0× 关闭动画。

升级前建议导出预设。已有工具栏布局会将原「语法检查」按钮替换为「自动换行」。回退前请备份当前设置。

# 0.1.24

- 修复历史记录中公式的转义问题。预览、复制、填入和恢复时，原公式里的 `&`、引号和尖括号会正常显示。已有记录也会在读取时修正。
- 一个 Typst 公式块可以只给选中的行编号。点行号或左侧色条就能添加、修改或移除编号。每行可以单独引用。Copilot 也能按行标签查编号和反链。
- 编辑器高亮当前行，用简短提示显示编号标签。点行号旁的彩色箭头可以折叠嵌套表达式，折叠后能看到收起的行数。
- 整块编号对齐最后一行，默认从右边缘内缩 2em。可在「公式引用」设置中调整。
- 公式编号改用紧凑表单，缩短提示。历史记录的「复制」「填入」移到时间旁，引用格式、公式预览、查找和单条转换浮窗也更紧凑。
- 电脑和平板缩窄窗口时保留鼠标尺寸的按钮。仅在窄屏触控手机上加大按钮。

升级前建议导出预设。分行编号以 Typst 注释保存在公式里，旧版仍可渲染公式，但无法显示分行编号。回退前请备份当前设置。

# 0.1.23

- 新增公式编号默认按全文从 (1) 连续计数。可按章或按节分级，也可选大小写罗马数字、带圈数字和字母。已有标签保留原计数方式。
- 中文引用默认显示为「式 (1)」。可在插件设置中修改默认模板，也可在悬停卡片里只改当前引用。支持一键插入字段、实时预览和恢复跟随设置。
- 修复编辑引用时宿主重复渲染导致公式下方出现 KaTeX 错误的问题。仅修改引用格式时不再提示切换了公式语言。
- 旧引用保留原来的跳转和反链。公式编号和导出图片使用 New Computer Modern Math 字形。
- 悬停引用时直接预览公式，可固定或跳转。桌面编辑器的标题和工具栏更紧凑。
- 折叠或隐藏的公式恢复显示后自动测量，等待期间不再反复输出视口警告。
- Copilot 工具增至 11 个。可查找数学符号、预览公式转换和代码美化、查询公式引用、检查重复标签及失效引用。工具标题去掉了插件名前缀。
- Copilot 可导出源码和 Markdown，也可通过在线的思源窗口将 Typst 公式保存为 SVG、PNG 或 WebP，将 KaTeX 公式保存为 MathML。
- Copilot 可修改默认语言、符号偏好、轻量渲染和资源来源，也可单独设置文档或块公式的语言。保存前可预览变更。
- 插件通知末尾显示包名和版本号。补全、选区编辑、导出和保存失败时会说明操作受阻的原因和处理办法。jsDelivr 加载失败时显示具体错误和临时文件来源。
- 发布后单独核验 npm 上的版本和文件，最多等待 30 分钟，减少同步延迟引起的误报。

# 0.1.22

- SiYuan Copilot 可通过思源内置 MCP 查询已保存的公式、编辑单条公式、管理五种编号。工具读取当前语言和符号偏好，遵循文档和公式的单独设置。编辑和编号默认只预览。详见[联动指南](https://github.com/LeonhardtHUST/siyuan-typst-math/blob/v0.1.22/docs/COPILOT.md)。
- 公式编号和历史记录浮窗支持拖动，开关动效和其他编辑器工具保持一致。历史记录分开展示公式前后的文字，点击条目不会改动源码，用「复制」或「填入」选择操作。
- 中英文 README 按安装、编写、编号、导出和维护整理，历史版本说明集中在本页。

# 0.1.21

## 公式编辑

- 按住 Ctrl（macOS 也可用 ⌘）悬停在公式中的自定义标识符上，查看同一文档内此前出现的位置，单击跳到第一处。文档速览和追踪卡片打开时，Ctrl + 滚轮滚动卡片并避免浏览器缩放。
- 修复补全列表可能被公式输入框遮挡的问题。当前候选不可见时，Tab 和 Enter 不再接受该项。
- 公式面板、查找、历史和补全随分屏、旋转和可视区域变化调整位置。触控设备上的增强工具栏新增「更多编辑操作」，常用按钮扩大点击区域。
- 长公式可在正文内独立横向滚动。窄屏下公式编号移至下一行，转换对比改为上下排列。
- 选中完整的符号对及内容，按 `Ctrl+Shift+左侧符号键` 可去掉一层包装并保留内部选区。例如选中 `(x+1)` 后按 `Ctrl+Shift+9` 得到 `x+1`。macOS 使用 `⌘+Shift`。
- 修复思源自动保存公式时短暂切走焦点，导致补全候选列表提前关闭的问题。保存后继续保留当前候选和选中项。
- 查找和替换按钮支持再次点击关闭，高亮状态随浮窗开关同步。浮窗沿用公式编辑器的进出动效，并遵循系统的减少动态效果设置。
- 「美化公式」更名为「代码美化」。右键菜单可分别开关源码间距与换行规则，切换时菜单保持打开。

# 0.1.20

## 公式编辑

- 块公式编辑器的快捷工具栏新增「公式编号」按钮。点击 **#**，可设置标签、切换编号体系或清空标签取消编号。
- 在桌面端公式面板使用 `Ctrl+F` 查找、`Ctrl+H` 替换，macOS 使用 `⌘F` 和 `⌥⌘F`。可在「编辑与快捷键」中修改。支持区分大小写、全词匹配和正则表达式。
- 在「快捷工具栏」设置页添加、隐藏或拖动按钮，预览布局后保存。面板过窄时可横向滚动，关闭按钮固定在右侧。

## 预览与设置

- 悬停高亮现在显示在公式字形下方，滚动时随正文裁剪，不再遮住顶部工具栏。
- 选中公式时高亮渲染结果。单击块公式可放置光标，避免误选整个公式。
- 修正数字、单字符及多行文本附近的数学间距。
- 插件设置按类别分组，支持跨分类搜索。

升级前请导出预设备份。回滚前请另存当前设置。

# 0.1.19

## 公式预览

- 修复了桌面端用方向键进入块公式时，公式预览可能消失的问题。若打开编辑面板时公式块只剩空白占位，插件会尝试恢复预览，保留原有光标和公式源码。
升级前请导出预设备份。回滚前请另存当前设置。


# 0.1.18

## 公式编辑与复制

- 公式面板和草稿换行时会沿用当前行的缩进。在左括号后换行会多缩进一级，在一对空括号中间换行时，右括号会另起一行并与原行对齐。
- 在思源正文中选中文字和公式一起复制时，纯文本会保留行内公式和块公式的 Typst 源码。
- 修复了思源原位重建公式块后，编辑框仍能输入却无法保存的问题。确认是同一块的完整副本时，可直接继续编辑。若源码或块属性已变化，请按提示先复制草稿，再重新打开公式核对。

## 公式编号与引用

- 在块公式菜单中选择「公式编号…」，可按节、按章、全文数字、大写字母或罗马数字编号。编号依据已保存的全文顺序，滚动或折叠文档不会重置计数。
- 在段落菜单中选择「引用 Typst 公式…」并保存，点击编号即可跳转到尚未加载的公式。同一段要引用多条公式时，可在各公式块的菜单中选择「复制 Typst 公式 Markdown 引用」，再用思源的 Markdown 粘贴功能插入。

升级前请导出预设备份。回滚前请另存当前设置。

# 0.1.17

## 公式编辑器

- 修复了点击「下方插入块」时鼠标轻微移动，导致新段落的输入、粘贴或退格被公式框截获的问题。未钉住的面板会随插块关闭，拖动标题栏时保留公式输入焦点。
- 修复了部分分子、分母和紧邻括号的表达式只能高亮源码的问题。悬停在 `space` 上时，预览会标出相邻字形之间的空白。

# 0.1.16

## 公式编辑器

- 修复了在长笔记中编辑多行公式时，自动保存或按 Ctrl/Cmd+S 可能让正文跳动、公式移出视野的问题。保存时保留公式预览，继续输入时可以看到原来正在编辑的部分。

# 0.1.15

## 公式编辑器

- 悬停在 `I_2` 的任一字符上，源码和预览只高亮当前的 `I_2`。积分、求和和微分算符会连同操作数一起高亮。修复多行对齐公式跨行误选、预览未同步高亮的问题。
- 修复了在文档末尾编辑多行公式时，自动保存或手动保存可能让正文突然跳回前面段落的问题。
- 输入时，公式预览已经可见就不再强制居中。分屏或编辑浮窗遮挡预览时，只滚动当前窗格。编辑超过一屏的长公式时，保留当前正在查看的部分。
- 在独立草稿窗口中输入时，背后的正文不再跟着滚动。

# 0.1.14

## 文档速览与公式编辑

- 文档速览默认用 Ctrl + 悬停触发（Mac 也可用 ⌘），已有的普通悬停偏好继续保留。卡片分区显示说明、多个用法和对应 Typst / KaTeX 公式预览，文档链接不再加下划线。
- 查看文档支持单击或配合 Ctrl、Alt、Shift、Meta，卡片提示随设置同步；可操作时显示手形光标。
- 文档速览沿用公式编辑器的淡入、位移与离开动画，支持系统的「减少动态效果」。快速切换关键词或关闭卡片会取消旧预览。
- Ctrl/Cmd+S 立即保存公式并保持编辑面板打开；自动保存不再显示重复提示。改进括号配对、选区包裹和 Typst 子表达式联动高亮。
- 修复恢复标签页和嵌套块时公式预览可能丢失的问题。

升级前请导出预设备份。回滚前另存当前设置，尽量避免在旧版中编辑预设。

# 0.1.13

## 公式历史

- 修复了在段落中增删或移动行内公式后，恢复历史可能改错公式的问题。在草稿或设置里恢复行内公式时，先核对替换前后的源码，再确认写回。**缺少定位信息的旧行内记录只供复制**。请点「复制源」，核对目标后手动粘贴。
- 修复了多个窗口的历史记录互相覆盖、清空后旧记录重新出现，以及关闭草稿时漏存最后一次修改的问题。支持 Web Locks 的同源窗口会排队保存历史。跨设备编辑仍可能冲突，恢复前请先保存并关闭其他窗口中的相关编辑。
- 分屏时，历史记录会显示公式所属文档的标题。找不到标题时显示文档 ID。

## 预览与导出

- 切换文档后，空公式不再显示上一份文档的预览。插件在启动时被停用，也会停止加载并清理监听器。
- 实验性的轻量渲染会将使用预设代码、宏或处理器的公式交给完整的 Typst 编译器。MathML 预览可导出为 SVG、PNG 或 WebP，图片排版可能与预览不同。
- 修复了导出图片时主题色丢失、空公式导出占位图标的问题。思源自带的 PDF 和 HTML 导出会在嵌入公式前再次核对文档、资源和渲染设置。

升级前请导出预设备份。回滚前请另存当前设置，尽量避免在旧版中编辑预设。

# 0.1.12

## 公式编辑器

- 选中公式后输入全角括号，会按半角括号包裹选区。紧接着再按一次就能保留全角。引号里的文字和文本内容保持原样。
- 输入时可查看语法提示和问题列表。补全会参考光标附近的表达式，悬停在关键词上可查看用法和文档链接。
- 新增彩色括号、折叠、右键菜单和公式美化。右击美化按钮可以分别选择空格和换行规则。
- 设置页支持分类和搜索。在「编辑器外观」中可预览字号、行高、内边距和缩进线位置。修复了面板打开时缩进线偏移的问题。

## 惯用写法与升级

在「输入辅助与写法」里选择 `oo`、`infinity` 等写法，也可以扫描已打开的笔记本来统计偏好。批量替换前请关闭相关文档、暂停同步、备份笔记并核对预览。插件仅保留最近一次批量操作的恢复记录。

升级前请导出预设备份。回滚前先备份当前设置，尽量避免在旧版中编辑预设。

# 0.1.11

## 公式编辑器

- 修复快速切换公式时，旧面板的延迟关闭操作可能误关新编辑框的问题。
- 在支持保留焦点移动的浏览器中，打开公式时保持输入框焦点。

# 0.1.10

## 桌面 Web 导出 PDF

保存笔记后，从「文档标题菜单 → 插件 → 文档导出 (Provided by Typst Math)」选择：

- **导出 PDF（浏览器打印）**：打开浏览器打印对话框，选「另存为 PDF」。纸面使用静态笔记快照，保留已烘焙的 Typst SVG 和普通 KaTeX MathML。
- **直接下载 PDF（固定排版）**：在浏览器内使用已有的 Typst Worker 生成文件，不打开打印对话框。不复刻思源主题；较宽表格、受限的图片格式和复杂 KaTeX 等可能降级，请看导出报告。
- 同菜单并列提供**便携 HTML**与**紧凑 ZIP**。各项带 **(Provided by Typst Math)**，并使用本插件独立 ID；不插入或替换思源原生「导出」，也不接管其他插件菜单。

两种 PDF 均处理单篇已保存笔记，不写回，不向外部 PDF 服务发送内容。原生桌面导出和移动 App 打印入口不变。测试范围和 Firefox 的宿主提示等限制见 [Web PDF 验收](https://github.com/LeonhardtHUST/siyuan-typst-math/blob/master/docs/engineering/evidence/WEB-PDF/REPORT.md)。浏览器打印适配 JeffeyChou 的 `siyuan-print-pdf`，原 MIT 许可随包。

**升级前**请先导出预设备份。回滚时先备份当前设置，再退出思源、换回旧插件目录并重启。

## Desktop Web PDF

From the note title menu, open **Plugins → Document export (Provided by Typst Math)**. Choose **Export PDF (browser print)** to save through the browser, or **Download PDF (fixed layout)** for a locally generated Typst PDF. Portable HTML and Compact ZIP are in the same submenu. These commands read one saved note and leave SiYuan's native menu and other plugins' commands unchanged. The fixed layout is not a copy of the editor theme. Back up presets before upgrading.

# 0.1.9

本版新增 **Windows 桌面版**加载支持，以及 **macOS、Android 和 iOS 实验支持**，并接管思源自带 PDF / HTML (SiYuan) 导出中的 Typst 公式。

## Windows 桌面兼容

- **清单**：`plugin.json` 的 `backends` 增加 `"windows"`。此前 Windows 内核按 `runtime.GOOS == "windows"` 判定插件不兼容，`/api/petal/loadPetals` 返回空数组，思源不加载插件——这不是运行期崩溃，而是清单门槛。
- **真机实测**：在用户机器的 **Microsoft Store 版思源 3.8.12.0**（x64 Electron，`frontend=desktop`、`os=windows`）隔离工作区完成 A/B：未声明 `windows` 时列表为空；同一构建只加入 `"windows"` 后插件加载，2 条行内 + 1 条块级公式均渲染为 Typst SVG，零 KaTeX 回退、零诊断。
- **无需 Windows 专属分支**：插件主线程与 Worker 均为 JS/WASM，资源按插件 URL 加载。加载验证见 [E5-07](https://github.com/LeonhardtHUST/siyuan-typst-math/blob/master/docs/engineering/evidence/E5-07/REPORT.md)。
- **未覆盖**：Windows 便携版/其它思源版本、真实 IME、物理打印机。

## 原生导出

- 思源菜单的 PDF 与 HTML (SiYuan) 导出可嵌入 Typst SVG，包括带引号的中文公式；KaTeX 和未匹配的公式继续走原生路径。保留思源原有菜单、预览选项和保存流程。插件「导出」设置可关闭接管，重载后生效。
- Windows Store 与 Linux 桌面版思源 3.8.12 均通过原生菜单保存了 PDF 和 HTML (SiYuan)，两种成品各读回 4/4 条公式。桌面 Chrome 验证了宿主生成的 HTML ZIP；未确认浏览器自动保存。详见 [E5-09](https://github.com/LeonhardtHUST/siyuan-typst-math/blob/master/docs/engineering/evidence/E5-09/REPORT.md)。Word 与 Markdown ZIP 不接管。
- macOS 复用桌面 Electron 导出。Android/iOS 使用原生公式编辑；打印在宿主交给系统前嵌入公式 SVG，HTML (SiYuan) 仍由宿主打包。移动浏览器可走宿主 HTML，不能调用 App 打印桥。macOS、Android 和 iOS 均为实验支持，开发时未做真机测试。

**升级前**请在插件「预设」设置中导出备份。若要回滚，先备份当前设置；建议在验证新版之前少改预设，再退出思源、替换为旧版插件目录并重启。

# 0.1.8

本版包含 v0.1.7 之后的公式编辑体验、设置页与 UI 修复，以及离线资源压缩传输层。
以下按 `v0.1.7..v0.1.8` 提交历史逐项复核（15 个功能/修复提交 + 发布记录）。

## 公式编辑器与渲染

- **历史记录浮窗**：历史按钮改为 toggle；独立浮窗贴近按钮、避开公式输入框，带打开/关闭动画与 `aria-*` 状态；条目点击直接应用到编辑器，应用后可用 Ctrl/Cmd+Z 撤回这次应用；头部改为紧凑 `×` 图标，源码使用 mono 字体。
- **输入接管**：拖拽公式面板后继续敲键盘，字符会定向写回 textarea 并恢复拖拽前光标位置，不再落进正文；失焦关闭沿用既有设置，本次修复面板首次打开 250ms 内被 outside pointer 误关、以及面板可见时恢复预览导致闪退的路径。
- **预览稳定性**：从下一块按方向上键进入公式块、或宿主重绘后，按 last-good 缓存恢复预览；缓存绑定源码，源已变化时显示诊断而不是用旧图覆盖。
- **语法高亮**：宿主摘除 overlay/`pre` 后自动重新挂载并补齐 token，透明 textarea 不再失去高亮；标识符使用独立颜色，`A x_i = lambda_i x_i` 一类公式不再看起来“没有高亮”。
- **关闭动画**：关闭时保持 opacity 终态到宿主真正隐藏，避免尾帧闪回/卡顿；为后台/无头标签页增加 220ms 兜底收尾。
- **首次点击**：刷新后第一次打开公式编辑器，面板重排期间不再恢复预览或响应 outside pointer，修复闪退。
- **余辉（ghost）**：余辉失败不再静默回退 KaTeX，关闭编辑器后呈现编译错误；余辉字形统一使用灰色 `--glyph_fill` 变量。
- **错误提示**：块级诊断增加红色 **Math Rendering Error** 标题；hover/aria 文本以 `[typst]` 标明渲染器，便于区分宿主/KaTeX 错误。

## 设置与导出

- **保存语义**：编辑、导出、资源、配色、历史设置改为草稿，只有宿主“保存”才落盘；“取消”恢复打开前的值，保存失败回滚控件快照并提示。
- **字体与排版**：新增插件界面字体、代码/编辑字体设置（`--typst-math-ui-font`/`--typst-math-mono`）；移除“字体现状/资源预算”设置项；清理设置页与历史视图的宋体残留。
- **导出**：导出格式复选框对齐；多格式时可选择快捷键打开格式菜单或直接导出首选格式，并保留导出成功后复制到剪贴板的选项。
- **设置细节**：快捷键清除按钮改用思源内置 `#iconClose` 灰色图标；压缩 section 尾部留白并统一条目间距。
- **文档**：同步英文 README 的结构与措辞，删除过时/冗长内容。

## 离线资源压缩传输

- **安装体积 62.5 MB → 33.8 MB（−45.9%），集市下载包 36.1 MB → 28.8 MB（−20.2%）**：25 个锁定字体/WASM 以 gzip/Brotli 择优压缩存放，运行期按原始 SHA-256 逐字节校验后解码；仍完全离线、无 CDN 依赖。
- **Brotli 解码器随包**：Chromium 无原生 Brotli 解压，插件附带 208 KB WASM 解码器（`brotli-dec-wasm` 2.3.2，MIT OR Apache-2.0），支持分块有界解码。
- **冷启动优化**：按内容摘要共享解码缓存（同页多个 Worker 不重复解码）+ 最多 4 路并发加载；真实 SiYuan 3.8.12 宿主实测首个 Typst SVG 比 gzip 布局快 8.6%。
- **发布链与门禁**：`check-release`、npm 暂存、证据对账、能力矩阵与 CDN 校验均支持 gzip/Brotli 两种传输；原始字节、MPL 对应源码与许可文本仍逐项校验。
- **真机验证**：在全新临时 Docker 思源实例完成安装、块级/行内公式渲染、冷启动对比与 0.1.7→0.1.8→0.1.7 升级/回滚，0 错误；未触碰既有实例。
- **升级提示**：升级前请先导出预设备份（预设文件会随新版本升级为 v4，旧版本将拒绝读取更高版本）；回滚需重建旧版并先备份。

<details>
<summary>本版提交对照（v0.1.7..v0.1.8，用于发布后复核）</summary>

| 提交 | 用户可见结果 |
|---|---|
| `4d86683` | 历史浮窗 toggle、检查点应用/撤销、编辑器动画与 aria 状态 |
| `15f4e4a` | 余辉错误呈现、导出快捷键模式/首选格式、英文 README 重写、移除字体现状设置 |
| `74fa02f` | 余辉静音使用灰色字形变量 |
| `f996d23` | 焦点切换/方向上键进入公式块后的预览恢复；拖拽后输入接管 |
| `8d44571` | 宿主重绘后恢复语法高亮 |
| `da62f0e` | 关闭动画保持终态并增加兜底计时 |
| `9bcb685` | 历史浮窗排版重做、界面/等宽字体设置 |
| `bf290ff` | 错误悬停标明 `[typst]`、强化错误标题 |
| `4315bfd` | 快捷键清除按钮使用思源关闭图标 |
| `45514a6` | 设置改为保存时提交、清除图标居中 |
| `362c228` | 压缩设置间距、恢复被宿主摘除的高亮层 |
| `098a051` | 紧凑设置间距、标识符独立着色 |
| `4f578b0` | 首次点击公式编辑器不再闪退 |
| `8dbab2a` | gzip 传输层与原始字节校验 |
| `f35e973` | Brotli 传输层、WASM 解码器、共享解码缓存与并发加载 |
| `32a9a5d` / `cd20d7a` | 0.1.8 版本、候选收据/SBOM/演练与发布记录 |

</details>

已知限制：旧 Safari/WebView、移动端与真实 jsDelivr 发布后校验未覆盖；Brotli 解码为同步 WASM（按 4 MiB 分块让出事件循环），单资产最坏约 0.4 s。本文件在 0.1.8 发布后按提交历史复核补全；npm 包内随附的 `RELEASE_NOTES.md` 是发布时快照，GitHub Release 说明已同步为本文。

# 0.1.7

本版修复公式在暗色/主题切换下的显示与编辑器稳定性问题，并补齐集市发布自动化。

- 修复缓存/余辉恢复的 SVG 未映射 `--glyph_fill` 导致公式消失；文字与形状回退到 `--typst-math-fill`/`--typst-math-stroke`。
- 主题切换通过 MutationObserver 与主题签名轮询即时刷新公式颜色，不再需要先失焦。
- 历史记录抽屉改为全宽无边框分割线；展开时保持 loading 帧，数据到达后平滑续接，收起不再中途断层；原生浮窗会随历史区增高。
- 新增自动保存按钮（自动刷新左侧），输入停顿后调用宿主提交；存盘图标使用思源自带 `#iconSave`。
- 新增“导出成功时同时复制到剪贴板”设置：SVG 复制文本，PNG/WebP 通过 Clipboard API 复制。
- 静态文件 URL 带插件版本查询串；CDN 缺少当前版本资产时回退服务器。
- 历史记录、快捷键、失焦关闭、行内公式复制等编辑器增强加入。

# 0.1.6

修复 0.1.5 的编辑体验回归与真机“公式块消失”路径：

- **恢复编辑中的实时渲染**：0.1.5 一度在编辑期间冻结渲染；现在每次输入都继续编译，成功立即替换，
  不再等到关闭面板才更新。
- **余辉失败策略成为默认**：编译失败时保留上次成功 SVG 并置灰（`ghost`），成功后立即清除灰色；
  仍可切换“立即显示错误”或“回退 KaTeX”。这解决输入/渲染抖动时公式消失的问题。
- **registry 空输出/多页/无效 SVG 元数据不再回退空 KaTeX**：保留认领与 last-good，必要时显示占位/诊断；
  未闭合的 `\t{` 在编辑中保持上次结果，不再清空。
- **修复 ghost 与宿主持有 key 的竞态**：宿主重绘期间用 last-good key 恢复，不用在途新 key 查缓存；
  空输出不会把旧 SVG 误锁成 negative cache，关闭编辑器后会再次按最终源呈现。
- **设置面板**：缩进宽度改为完整 1–8；状态行位置与保存竞态修复；默认失败策略显示为“余辉”。
- **行内/历史边界**：优先使用宿主 `isBlock` 与 `data-type` 判定行内/块级；历史支持“0 天=永不淘汰”、
  单文档总条数硬上限、非有限字节测量保护与读取上限。

**仍未覆盖：** 真实 IME、移动端、Electron 桌面壳；ghost 与设置面板的浏览器视觉仍需重载后复核。

# 0.1.5

本次更新聚焦公式编辑体验、失败恢复、导出、设置布局、国际化与静态资产源。已在 stock SiYuan 3.8.10
（browser-desktop，远端临时 Docker）上完成一轮真机复核；移动端、真实 IME 与 Electron 桌面壳仍未覆盖。

- **编辑焦点与 Enter 语义**：打开公式面板后焦点进入源码框、全选折叠到末尾；`Shift+Enter` 插入换行，
  `Enter` 完成并跳到下一行末尾（可设置为换行），`swapEnterShiftEnter` 可交换两者。
- **编辑中不闪 KaTeX**：宿主在输入时重绘公式子树，插件用上次成功的 SVG 恢复预览而不重新编译；
  关闭面板后再按最终源码重渲。宿主关闭后残留 `data-editing` 也不再永久冻结。
- **失败策略**：`immediate` 显示诊断、`fallback` 回退 KaTeX、`ghost` 保留上次成功预览；
  显式 Typst 始终保留自身诊断，只有非显式来源才回退 KaTeX。空公式显示本地化占位。
- **导出菜单**：面板导出按钮在单格式时直接导出（如“导出为 PNG”），多格式时打开菜单；
  WebP 按运行环境能力启用/禁用，支持导出后的成功/失败提示。
- **设置面板**：按 SiYuan 设置行布局重做，900/600/360 宽无溢出、无按钮重叠，窄屏自动堆叠；
  按钮/标签/下拉不再互相挤压。
- **i18n**：中英文键对齐（606 个键），设置页、编辑面板、导出、诊断、通知均随宿主语言；
  编译错误只显示 `[error] <位置>: message`，不再带双语标题。
- **静态资产源**：默认同源 `direct`；实验性 `jsdelivr` 只拉取 25 个锁定资产并逐字节校验，
  任一失败自动回退 direct 且本会话不再重试，Worker 脚本与协议始终同源。
- **可靠性**：`\t{...}` 尾部空白不再导致包装识别失败；公式历史、预设备份、文档导出与
  符号快捷建式继续保留并随包发布。

**已知限制：** 未在移动端、真实中文 IME、Electron 桌面壳和 macOS/Windows 原生宿主验收；
`ghost` 模式缺少桌面真机路径；jsDelivr 在本网络部分请求 `network-or-blocked`，已验证回退路径，
未复现浏览器内 25/25 全量成功（发布门禁的 25/25 字节校验通过）。请先在一次性工作空间备份验证。

# 0.1.4

修复发布工作流里 `--verify npm-stage` 一行多出的引号（导致 publish 步骤 shell 解析失败）。功能与 0.1.3 相同。

# 0.1.3

修正发布管道：暂存树文件权限在写入时归一化为 0644，避免 GitHub Actions 工件上传/下载丢弃权限位后导致 `stageDigest` 在 publish 阶段不匹配。功能与 0.1.2 相同。

# 0.1.2

首个通过 CI 可信发布（OIDC provenance）的版本：与 0.1.1 功能相同，仅版本号前移以触发自动化发布链，并为后续版本固定 `latest` 语义。

# 0.1.1

纠正 0.1.0 的发布内容：0.1.0 在 npm 上发布的是源码树而不是插件包（缺 `index.js`、`typst-worker.mjs`、`fonts/`、`wasm/`）。
本版从 `npm-stage` 暂存树发布，内容为 67 个文件的插件包；同时新增 `prepublishOnly` 守卫，在仓库根执行 `npm publish` 会被直接拒绝。

# Typst Math 0.1.0 · Release candidate notes

**Status: local release preparation, not a published GitHub Release or an accepted SiYuan marketplace listing.**

## Identity and attribution

- New plugin/package/repository name: `siyuan-typst-math`.
- Current maintainer: LeonhardtHUST; target repository: https://github.com/LeonhardtHUST/siyuan-typst-math.
- Derived from Clouder0/siyuan-typst-plugin. GPL-3.0-only is unchanged; original source headers, illustrations and third-party terms are retained. See [CREDITS](./CREDITS.md) and [LICENSE](./LICENSE).
- Next is a new marketplace package, not a replacement of the original listing. No download statistics are automatically transferred.

## Changes included in this candidate

- Isolate the Next style element, renderer registration and `window.__typstNextRenderMode` from the old plugin's runtime identifiers.
- Keep the existing math content syntax and document attributes; no automatic note or old-setting migration.
- Preserve mathematical SVG ink extending beyond the original viewport and remove excess minimum block height after successful measurement.
- Serialize compiler/query/render operations and clean temporary sources in `finally`; guard against stale results and allow retry after infrastructure failures.
- Bound successful render caching by entries and UTF-8 bytes; separate inline/block/raw context identities.
- Show bounded diagnostic text without interpreting diagnostic HTML. Retain an explicitly stale last-good preview after failure.
- Verify all 23 fonts and two WASM binaries against the local SHA-256/size lock before downloaded bytes are placed on disk; provide a download-free offline build path.
- Accompany the package with credits, root GPL and available font/SDK legal texts; add local candidate consistency checks and an explicit release workflow.

## WASM source notices

The compiler and renderer include MPL-2.0 components. The links below identify the exact upstream crate versions used in this candidate, not the crates' latest versions. The [bundled third-party notices](./licenses/wasm-third-party/THIRD-PARTY-LICENSES.txt) identify the applicable terms.

| Component | Exact upstream source distribution |
|---|---|
| `resvg` 0.43.0 | [Crates.io source](https://crates.io/api/v1/crates/resvg/0.43.0/download) |
| `usvg` 0.43.0 | [Crates.io source](https://crates.io/api/v1/crates/usvg/0.43.0/download) |
| `rpds` 1.1.1 | [Crates.io source](https://crates.io/api/v1/crates/rpds/1.1.1/download) |
| `archery` 1.2.1 | [Crates.io source](https://crates.io/api/v1/crates/archery/1.2.1/download) |
| `option-ext` 0.2.0 | [Crates.io source](https://crates.io/api/v1/crates/option-ext/0.2.0/download) |

The exact WASM corresponding-source bundle, including local build changes, is a separate distribution requirement. A verified public download for that bundle is required before publishing this candidate; this local document is not a source offer for the complete WASM build.

## Migration

Disable the old plugin before enabling Next for the same documents. The installation directory and private settings namespace change with the package name. Existing `\t{}` / `\traw{}` formulas and custom document attributes remain readable; old settings are neither copied nor deleted. Back up your workspace and validate in a disposable workspace first.

## Verification scope

Earlier worktree snapshots passed 386 Node tests, full TypeScript checking, offline construction and JS/WASM ABI checks. The real pre-rename candidate rendered fixed formulas in an isolated Chrome mock host: the single-line block was about 34.9 CSS px with about 8 px of space above and below, and the Riemann/Lebesgue example's ink was inside its expanded viewBox. These historical results do not validate a new identity build until its own checks have run.

Large synthetic fixed-template tests compiled 3200 unique formulas across five runs and 3000 repeated positions across five runs. These are compiler baselines, not host editing latency, mobile memory or completed platform acceptance.

## Known release gates

- Successful SVG script/event/URL sanitization is not complete. Do not treat diagnostic text safety as a complete SVG security boundary or run untrusted Typst in a sensitive workspace.
- The legacy SDK uses JavaScript dynamic evaluation. A strict-CSP browser fixture failed safely; an explicitly authorized local compatibility fixture does not establish a safe global production CSP configuration.
- Worker execution, hard timeouts, priority/subscriber-aware scheduling, complete resource dependency invalidation and the planned editing/resource workflows are not all implemented.
- Stock/patched SiYuan, exports/printing, mobile and the minimum application version still need the published support matrix's actual host checks. Metadata selectors are not an all-platform certification.
- Clean frozen-lock dependency installation and remaining transitive/source/notice obligations require release review.
- The public target repository was not confirmed accessible on 2026-11-16. No repository creation, commit, tag, push, public Release, Bazaar PR or production deployment is part of this preparation.

See [MARKETPLACE](./MARKETPLACE.md) for the approval boundaries and submission checklist. Do not label this candidate as marketplace-ready until its outstanding security, compatibility and redistribution gates have been explicitly reviewed.
