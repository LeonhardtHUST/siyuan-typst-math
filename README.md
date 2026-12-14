# SiYuan Typst Math

[English](./README.en.md)

在思源笔记的数学公式里写 Typst。可以只给一条公式用 Typst，也可以整篇笔记切换，其他笔记继续用 KaTeX。

[使用手册](https://github.com/LeonhardtHUST/siyuan-typst-math/blob/v0.1.24/docs/USAGE.md) · [Copilot 联动](https://github.com/LeonhardtHUST/siyuan-typst-math/blob/v0.1.24/docs/COPILOT.md) · [更新日志](./RELEASE_NOTES.md) · [致谢](./CREDITS.md)

## 快速开始

需要思源 **3.8.10 或更新版本**。先停用 `clouder0/siyuan-typst-plugin` 等会接管公式渲染的插件，避免冲突。

1. 在思源集市搜索并启用 **Typst Math**。如果找不到，请按下文手动安装。
2. 在笔记中输入 `$\t{a^2 + b^2 = c^2}$`。如果已经打开公式编辑器，只需输入 `\t{a^2 + b^2 = c^2}`。
3. 经常写 Typst？在文档标题菜单的「数学渲染」中选「本文件强制 Typst」，之后在这篇笔记的公式里直接写 `a^2 + b^2 = c^2` 即可。

### 手动安装

从 [GitHub 最新发布](https://github.com/LeonhardtHUST/siyuan-typst-math/releases/latest) 下载 `package.zip`。如需校验，一并下载 `SHA256SUMS`，在下载目录运行 `sha256sum -c SHA256SUMS`，确认显示 `package.zip: OK`。

解压到 `{工作空间}/data/plugins/siyuan-typst-math/`，确保该目录下直接放着 `plugin.json` 和 `index.js`。重启思源，在「设置 → 集市 → 已下载」启用插件。新工作空间需要先在集市确认信任第三方插件。

## 在同一篇笔记里混用两种语言

默认优先使用 KaTeX。需要改变默认语言时，在插件设置中选「Typst 优先」。单篇文档可以覆盖全局设置，单个公式块也可以通过块菜单覆盖文档设置。显式写出的 `\t{…}` 和 `\traw{…}` 始终使用 Typst。

下面的例子可以直接放进笔记。

```markdown
行内公式 $\t{"typst content" a + b / c}$

$$
\t{
mat(a,b,c;d,e,f;) + mat(1,2,3;4,5,6) \
integral _1 ^n 1 / x "d" x = ln n
}
$$
```

![行内公式、矩阵与积分，示例来自 Clouder0](./asset/typst_showcase.png)

行内求和或矩阵太小，可以写成 `\t{display(sum _(i=1)^n 1/i)}`。要在数学环境外定义变量或排版内容，建议在块公式里用 `\traw{#let x = 2; $x^2$}`。

![行内样式与 display 样式对照，示例来自 Clouder0](./asset/display-style.png)

## 编辑、编号和引用

- **桌面编辑器**里输入 `inf` 试试补全。按住 Ctrl（Mac 也可用 ⌘）悬停查看关键词说明，单击自定义标识符跳到第一次出现的位置。右键点击「代码美化」可选排版规则。
- **历史记录**里点「复制」取出源码，点「填入」才会替换编辑框内容。两者都会还原公式中的转义字符。按 Ctrl/Cmd + Z 可撤销。若同一段里的公式换过顺序，请先核对前后文。
- **给公式编号**时，点块公式编辑器的 **#** 并保存标签。默认按全文顺序从 (1) 开始，也可按章、节编号，或用罗马数字、带圈数字和字母。清空标签后保存可取消编号。
- **只给部分行编号**时，点行号或左侧色条，选好编号方式后保存。标签可以自动生成。点彩色箭头可折叠括号内的内容。整块编号自动对齐末行。可在「公式引用」设置中调整右侧留白。
- **在同一段引用多条公式**时，分别在公式块菜单中选「复制 Typst 公式 Markdown 引用」，用思源的 Markdown 粘贴插入。中文引用默认显示为「式 (1)」。单击可跳回公式，悬停可预览并选择「编辑引用格式」。要统一修改默认模板，请打开插件设置。
- **使用 SiYuan Copilot** 时，可以查找符号、检查失效引用、导出公式，也可以预览并修改公式或插件设置。需要含内核工具的构建，详见[配置与权限](https://github.com/LeonhardtHUST/siyuan-typst-math/blob/v0.1.24/docs/COPILOT.md)。

## 导出

| 想要的结果 | 操作 |
| --- | --- |
| 一张公式图片 | 导出 SVG、PNG 或 WebP。PNG 可选带上唯一编号。轻量预览会用完整编译器重新排版，成图可能略有不同。 |
| 思源原生 PDF 或 HTML | 先保存，再用「导出 → PDF」或「HTML (SiYuan)」。成功匹配并编译的公式以 SVG 嵌入，其他公式由思源处理。 |
| 可离线打开的笔记 | 文档标题菜单 → 插件 → 便携 HTML 或紧凑 ZIP。ZIP 完整解压后打开 `index.html`。 |
| 桌面浏览器中的 PDF | 在「文档导出 (Typst)」中选择浏览器打印或直接下载。直接下载使用固定排版。 |

## 兼容性与维护

已在 Windows Store、Linux 桌面及 Linux/Docker 桌面 Web 环境测试部分功能。**macOS、Android 和 iOS（含 iPadOS）为实验支持，未做真机测试。** 移动端请用思源公式工具栏新建公式，点按编辑。移动浏览器也属实验支持。

浏览器请用 `https://` 或 `http://localhost` 访问。通过普通 HTTP 内网地址访问时，浏览器无法校验编译资源，插件会退回 KaTeX。字体随包提供，包含中文字体。静态 SVG 预览不支持交互和外部图片，部分 Typst 包可能不兼容。请勿在敏感工作空间运行不可信的 Typst 源码。

升级或回滚前，在「设置 → 预设」导出备份。退出思源后替换插件目录，再重启并确认已启用。恢复预设会整体替换现有预设，包括文档和公式的单独设置。旧插件的设置不会自动迁移。卸载时停用插件并删除插件目录即可。

批量统一 `oo`、`infinity` 等写法前，请关闭相关文档、暂停同步并核对预览。每个工作空间只保留最近一批本机备份，详见[统一公式写法与恢复](https://github.com/LeonhardtHUST/siyuan-typst-math/blob/v0.1.24/docs/USAGE.md#2d-统一公式写法)。
