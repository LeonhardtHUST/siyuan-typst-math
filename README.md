# SiYuan Typst Math

[English](./README.en.md)

思源笔记实验性 Typst 数学公式渲染插件

- 插件包名：`siyuan-typst-math`
- 集市显示名称：**Typst Math**

## 快速开始

### 集市安装（条目可见时）

在集市中搜索 Typst Math。若未找到该插件，或集市尚未同步最新版本，请按下面的步骤从 GitHub Release 手动安装。

### 手动安装（获取最新版本）

**环境要求：** 思源 **3.8.10 或更新版本**。已实测范围为 Windows Store、Linux 桌面及 Linux/Docker 上的桌面 Web 路径（各功能见下）。**macOS、Android 和 iOS（含 iPadOS）为实验支持，开发时未做真机测试**；移动浏览器也按实验前端开放。未声明鸿蒙独立内核或桌面独立文档窗口。

1. **下载**：[最新发布](https://github.com/LeonhardtHUST/siyuan-typst-math/releases/latest) 中的 `package.zip`
2. （可选）校验：下载插件包对应的 `SHA256SUMS`，在下载目录执行 `sha256sum -c SHA256SUMS` 应输出 `package.zip: OK`.
3. **解压**到 `{工作空间}/data/plugins/siyuan-typst-math/`，让 `plugin.json` 与 `index.js` 直接位于该目录下，不要再套一层文件夹。
4. **重启思源**，打开**设置 → 集市 → 已下载**，启用 **Typst Math**。新建工作区首次打开集市会要求信任第三方插件，必须接受：`bazaar.trust` 为 false 时内核不加载任何插件，该列表会一直为空。
5. **试着渲染**：在笔记里写行内 `$\t{a^2 + b^2 = c^2}$`，或在数学块中写 `\t{...}`。显式 `\t{}` 按 Typst 渲染，不受文档默认引擎影响。把顶栏按钮切到 `typst-first` 后，未显式指定渲染器的公式默认使用 Typst。公式块和文档的设置仍然优先。

升级：先在插件「预设」设置中导出预设备份。退出思源后替换插件安装目录，再重启并确认插件已启用；插件私有设置不在安装目录内。若要回滚，先备份当前设置，尽量避免在验证新版本前改动预设，再按相同方式安装旧包。卸载：停用插件并删除 `data/plugins/siyuan-typst-math/`。

启用前请先停用 `clouder0/siyuan-typst-plugin` 及其他数学公式渲染控制插件，多个同类插件不能同时渲染同一文档，否则会产生冲突。出于浏览器安全策略原因，浏览器访问需要安全上下文（`https://` 或 `http://localhost`），以 `http://<内网IP>` 打开时会退回 KaTeX 并给出说明。

## 桌面公式编辑

选中 `a+b` 后键入全角 `（`，插件会包成 `(a+b)`。再按一次可恢复全角。双引号里的中文标点保留原样。输入 `inf` 试试补全，悬停在波浪线上看报错，右键点击美化按钮选择排版规则。

按住 `Ctrl` 悬停关键词可打开「文档速览」（Mac 也可用 `⌘`），查看用法、说明和按 Typst / KaTeX 语法渲染的公式示例。卡片中的「文档」链接没有下划线；可操作时鼠标显示为手形。默认按住 `Ctrl` 单击关键词查看文档，卡片提示会随插件设置中的触发方式同步更新。已有的普通悬停设置会保留。

在插件设置的「编辑器外观」中，可以预览字号、行高、内边距和缩进线位置。顶部搜索框可查找所有分类中的设置。窗口较窄时，分类目录会变成搜索框下方的下拉菜单。

在插件设置里可以调整「输入辅助」，也可以扫描笔记，选择 `oo` 或 `infinity` 等惯用写法。批量替换前，请关闭相关文档、暂停同步，逐项核对预览。每个工作空间只能保留一批本机备份（上限 16 MiB），核对结果前请保留它。恢复仅处理有写入回执且内容仍匹配的块。详见[统一公式写法、备份与恢复](https://github.com/LeonhardtHUST/siyuan-typst-math/blob/v0.1.20/docs/USAGE.md#2d-统一公式写法)。

## 0.1.13 公式历史与导出

从草稿或设置中恢复行内公式时，请先核对替换前后的源码。若同一段落里的公式增删或换了顺序，插件可能无法确认原来的位置。遇到这种情况，或使用缺少定位信息的旧记录时，请点「复制源」，核对后手动粘贴。思源原生面板里，点击可用的历史记录会直接替换输入框内容，可按 `Ctrl/Cmd + Z` 撤销。详见[公式历史记录](https://github.com/LeonhardtHUST/siyuan-typst-math/blob/v0.1.20/docs/USAGE.md#3d-公式历史记录检查点)。

启用实验性的「轻量数学渲染」后，简单公式可用 MathML 预览。导出 SVG、PNG 或 WebP 时，插件会用完整的 Typst 编译器重新排版，图片与预览可能有差异。空公式的占位符和编译失败后保留的旧图无法导出。

## 0.1.1

- **两个渲染档位**：通过顶栏按钮或 `window.__typstNextRenderMode.set("typst-first")` 切换。默认 `katex-first`；`custom-typstmath=1` 让文档使用 Typst，`custom-katexmath=1` 让文档回到 KaTeX。显式 `\t{}` / `\traw{}` 的原有语义保持不变；继续兼容旧的 `<!-- typst-math -->` 标记。
- **块公式布局**：当实际墨迹超出原视口时扩展 SVG 视口；只对已测量的数学块解除多余最小高度。raw Typst 的有意裁剪与行内基线分别处理。
- **公式内中文**：自托管数学/文本字体和全量 Noto Serif CJK SC；这些随包资源在运行时不依赖 CDN。
- **渲染可靠性**：编译、query、SVG 渲染持有串行租约；临时源统一 `finally` 清理；成功缓存同时限制条目与 UTF-8 字节；拒绝过期结果，诊断以有界纯文本显示。
- **静态 SVG 预览**：仅请求 body/defs，不生成 SDK JavaScript/CSS；在 XML 解析前拒绝事件属性，按窄允许集重建 SVG 并隔离 ID，以验证后的节点导入替代 SVG HTML 赋值；坏几何不能替换上次成功预览。这不是通用 SVG 支持，自定义样式表、文本选择/交互层、链接及内嵌/外部图片不在当前预览支持范围。

## 迁移与发布状态

Next 使用独立插件目录和设置命名空间。已有 `\t{}` / `\traw{}` 公式和文档属性无需重写；不会自动复制、重命名或删除旧插件设置。

声明、源码依据与各路径验证级别见[平台兼容说明](https://github.com/LeonhardtHUST/siyuan-typst-math/blob/v0.1.20/docs/engineering/PLATFORM-PLAN-MACOS-MOBILE.md)。移动端请用思源的公式工具栏新建、点按公式编辑并由思源保存；不接管移动键盘输入、标记选区复制或桌面编辑增强。若 WebView 不满足安全上下文、WebCrypto 或 module Worker/WASM 条件，保留 KaTeX 路径。不要在敏感工作空间处理不可信 Typst 输入。

**思源自带的 PDF / HTML (SiYuan)：** 正常使用文档菜单「导出 → PDF」或「导出 → HTML (SiYuan)」。插件把能匹配并编译成功的 Typst 公式嵌为 SVG 图片，保留思源的预览、导出选项和保存流程，无需修改思源。请先保存文档；匹配不到、编译失败或超出预算的公式维持原生处理。在插件「导出」设置中可关闭此功能（默认开启，切换后需重载插件或重启思源）。Windows Store 与 Linux 桌面版思源 3.8.12 均已验证 PDF 与 HTML 成品保存和读回；桌面浏览器验证了宿主生成的 HTML ZIP，未确认自动保存。详细覆盖范围见 [E5-09 实测记录](https://github.com/LeonhardtHUST/siyuan-typst-math/blob/v0.1.20/docs/engineering/evidence/E5-09/REPORT.md)。Android/iOS 应用的「打印」也会在交给系统之前替换可用公式；没有真机打印/PDF 成品证据，手机浏览器没有这个原生打印入口。macOS 桌面复用 Electron 导出路径，未做真机测试。HTML (Markdown) 未验收，Word 和 Markdown .zip 不接管，后者保留源码。实时文档打印是另一条路径，[E5-08](https://github.com/LeonhardtHUST/siyuan-typst-math/blob/v0.1.20/docs/engineering/evidence/E5-08/REPORT.md) 记录了 Windows 上的成功结果和接管前的对照。

**浏览器访问需要安全上下文。** Typst 的 Worker 资源用 WebCrypto 校验，而浏览器只在 `https://` 或 `http://localhost` 下提供它。把 Docker/内网部署以 `http://<内网IP>:6806` 打开属于非安全上下文：插件会退回 KaTeX 并给出说明。请改用 `https://`、通过 SSH 隧道访问 `localhost`，或使用桌面客户端。

**公式 PNG 编号（可选）：** 公式 PNG 选项对话框可把公式编号一并渲染进导出图。默认关闭，仅当该公式在当前视图有唯一编号时可勾选；每次复制/下载/插图前都会重新读取大纲，若编号自打开对话框后已变化则取消本次导出，而不是画上旧编号。屏幕预览与缓存 SVG 不受影响。已在一套补丁版桌面 Web 宿主验证编号选项与下载。

**预设备份与恢复：** 设置 → 预设 提供「导出预设备份」与「从备份恢复…」。备份文件就是本插件的 `presets.json`，因此恢复会整体替换所有预设层，含按文档与按公式的作用域层。只有宿主确认保存**且**回读后的规范化内容与备份一致时才会提示成功；否则当前渲染不受影响。符号库由预设派生，不另存备份。已在真实内核验证读写及作用域，未据此宣称设置页所有操作都已验收。

**文档离线导出：** 保存笔记后，在文档标题菜单的「插件」下找带有 `(Typst)` 的「便携 HTML」或「紧凑 ZIP」；桌面 Web 上它们位于「文档导出 (Typst)」子菜单。便携 HTML 可单独打开；紧凑 ZIP 须先完整解压再打开 `index.html`，保留资源相对路径。两者读取已保存的笔记，不写回，并报告失败公式和不支持的内容。

**桌面 Web PDF（0.1.10 起）：** 在同一个「文档导出 (Typst)」子菜单选择「导出 PDF（浏览器打印）」并由浏览器「另存为 PDF」，或选择「直接下载 PDF（固定排版）」与「下载」。两条路径只处理单篇已保存内容，不调用外部 PDF 服务。直接下载不复刻思源主题；更在意布局时优先用浏览器打印。思源原生「导出」保留不变，菜单后缀用于区分其他插件的同类入口。详见[使用说明](https://github.com/LeonhardtHUST/siyuan-typst-math/blob/v0.1.20/docs/USAGE.md)。

## 使用

> 完整使用说明（渲染档位、编辑器快捷键、转换、预设、排障）见[使用文档](https://github.com/LeonhardtHUST/siyuan-typst-math/blob/v0.1.20/docs/USAGE.md)。


使用正常的数学公式块，将 Typst 内容包裹在 `\t{typst content}` 中，例如：

```
Some inline $\t{"typst content" a + b / c}$, and some display block:

$$ \t{
mat(a,b,c;d,e,f;) + mat(1,2,3;4,5,6) \
integral _1 ^n 1 / x "d" x  = ln n
} $$
```

效果如下：

![原项目示例 - Clouder0](./asset/typst_showcase.png)

可以使用 `\traw{raw typst content}` 编写数学环境之外的 Typst 文本/几何内容。raw 的有意裁剪保持不变，但仍受静态 SVG 预览范围限制，不承诺所有 Typst 资源、图形或交互特性。

例如：

```
\traw{
#let my_math = $ cases(
(a + (sqrt(c/(1 + b) + x))/(c + d + 1 + f) = 2)/(d) \
(a + (sqrt(c/(1 + b) + x))/(c + d + 1 + f) = 2)/(d)) $

#show math.frac: f => math.display(f)

#my_math
}
```

函数、变量或任何你喜欢的东西！

该功能主要为块级数学公式设计，虽然也能用于行内数学公式，但可能会出现对齐问题。

## Current Limitations

- 插件的离线文档导出与上文的原生导出接管是两条独立路径；两者都不保证保留交互内容。
- [离线导入测试](https://github.com/LeonhardtHUST/siyuan-typst-math/blob/v0.1.20/docs/engineering/evidence/E3-07/locked-universe-examples-r222.json)核验了 6 个 Typst Universe 包归档，7 个用例通过。测试覆盖 CeTZ 0.3.4、Fletcher 0.5.8 和 Lilaq 0.3.0 等指定版本。其他包或版本可能与内置编译器不兼容。

## Caveats

Typst 为行内公式使用 Inline Style，复杂的公式会显得太小。

你可以使用 `display()` 来渲染复杂公式。

例如：

```
Some sum $\t{sum _(i=0) ^n 1  / i}$ and display sum $\t{display(sum _(i=0) ^n 1  / i)}$, and matrix $\t{display(mat(1,2,3;4,5,6))}$
```

Versus KaTeX:

```
Some sum $\sum _{i=0} ^n \frac{1}{i}$ and display sum $\displaystyle \sum _{i=0}^n \frac{1}{i}$, and matrix $\begin{pmatrix} 1 & 2 & 3 \\ 4 & 5 & 6 \end{pmatrix}$and display matrix $\displaystyle \begin{pmatrix} 1 & 2 & 3 \\ 4 & 5 & 6 \end{pmatrix}$
```

![原项目 display-style 示例 - Clouder0](./asset/display-style.png)
