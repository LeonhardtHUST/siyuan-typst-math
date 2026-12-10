# SiYuan Typst Math

[English](./README.en.md)

思源笔记实验性 Typst 数学公式渲染插件

- 插件包名：`siyuan-typst-math`
- 集市显示名称：**Typst Math**

## 快速开始

### 集市安装（条目可见时）

在集市中搜索 Typst Math。若未找到该插件，或集市尚未同步最新版本，请按下面的步骤从 GitHub Release 手动安装。

### 手动安装（获取最新版本）

**环境要求：** 思源 **3.8.10 或更新版本**，后端为 **Windows 桌面版**、**Linux 桌面版**或 **Docker**，前端为**桌面端**或**桌面浏览器**。macOS、移动端及其它后端未声明，思源会拒绝加载。Windows 已在 Microsoft Store 版思源 3.8.12（x64）桌面端实测（见下）。

1. **下载**：[最新发布](https://github.com/LeonhardtHUST/siyuan-typst-math/releases/latest) 中的 `package.zip`
2. （可选）校验：下载插件包对应的 `SHA256SUMS`，在下载目录执行 `sha256sum -c SHA256SUMS` 应输出 `package.zip: OK`.
3. **解压**到 `{工作空间}/data/plugins/siyuan-typst-math/`，让 `plugin.json` 与 `index.js` 直接位于该目录下，不要再套一层文件夹。
4. **重启思源**，打开**设置 → 集市 → 已下载**，启用 **Typst Math**。新建工作区首次打开集市会要求信任第三方插件，必须接受：`bazaar.trust` 为 false 时内核不加载任何插件，该列表会一直为空。
5. **试着渲染**：在笔记里写行内 `$\t{a^2 + b^2 = c^2}$`，或在数学块中写 `\t{...}`。显式 `\t{}` 按 Typst 渲染，不受文档默认引擎影响；要让所有公式都走 Typst，把顶栏按钮切到 `typst-first`。

升级：先在插件「预设」设置中导出预设备份。退出思源后替换插件安装目录，再重启并确认插件已启用；插件私有设置不在安装目录内。若要回滚，先备份当前设置，尽量避免在验证新版本前改动预设，再按相同方式安装旧包。卸载：停用插件并删除 `data/plugins/siyuan-typst-math/`。

启用前请先停用 `clouder0/siyuan-typst-plugin` 及其他数学公式渲染控制插件，多个同类插件不能同时渲染同一文档，否则会产生冲突。出于浏览器安全策略原因，浏览器访问需要安全上下文（`https://` 或 `http://localhost`），以 `http://<内网IP>` 打开时会退回 KaTeX 并给出说明。

## 0.1.1

- **两个渲染档位**：通过顶栏按钮或 `window.__typstNextRenderMode.set("typst-first")` 切换。默认 `katex-first`；`custom-typstmath=1` 让文档使用 Typst，`custom-katexmath=1` 让文档回到 KaTeX。显式 `\t{}` / `\traw{}` 的原有语义保持不变；继续兼容旧的 `<!-- typst-math -->` 标记。
- **块公式布局**：当实际墨迹超出原视口时扩展 SVG 视口；只对已测量的数学块解除多余最小高度。raw Typst 的有意裁剪与行内基线分别处理。
- **公式内中文**：自托管数学/文本字体和全量 Noto Serif CJK SC；这些随包资源在运行时不依赖 CDN。
- **渲染可靠性**：编译、query、SVG 渲染持有串行租约；临时源统一 `finally` 清理；成功缓存同时限制条目与 UTF-8 字节；拒绝过期结果，诊断以有界纯文本显示。
- **静态 SVG 预览**：仅请求 body/defs，不生成 SDK JavaScript/CSS；在 XML 解析前拒绝事件属性，按窄允许集重建 SVG 并隔离 ID，以验证后的节点导入替代 SVG HTML 赋值；坏几何不能替换上次成功预览。这不是通用 SVG 支持，自定义样式表、文本选择/交互层、链接及内嵌/外部图片不在当前预览支持范围。

## 迁移与发布状态

Next 使用独立插件目录和设置命名空间。已有 `\t{}` / `\traw{}` 公式和文档属性无需重写；不会自动复制、重命名或删除旧插件设置。

清单只声明实测到的范围：`minAppVersion` 3.8.10、`backends` 为 Windows、Linux 与 Docker、`frontends` 为桌面与浏览器桌面版。这不是全平台承诺。已验证三条宿主路径：原版思源 3.8.12 Linux Electron（DOM 接管）、Microsoft Store 版思源 3.8.12（x64）Windows Electron（同为 DOM 接管；插件加载与行内/块级公式渲染实测），以及锁定的思源 3.8.10 补丁版桌面 Web（数学渲染器注册表）。打包 Worker 在允许 `wasm-unsafe-eval`、禁止 JavaScript `unsafe-eval` 时已实测编译成功；不能据此推断禁止 WebAssembly 的策略、其它代理/浏览器或移动端也可用。[旧版 CSP 记录](https://github.com/LeonhardtHUST/siyuan-typst-math/blob/main/docs/compatibility/legacy-sdk-csp.md)仅描述历史行为。不要在敏感工作空间处理不可信 Typst 输入。

**思源自带的 PDF / HTML (SiYuan)：** 正常使用文档菜单「导出 → PDF」或「导出 → HTML (SiYuan)」。插件把能匹配并编译成功的 Typst 公式嵌为 SVG 图片，保留思源的预览、导出选项和保存流程，无需修改思源。请先保存文档；匹配不到、编译失败或超出预算的公式维持原生处理。在插件「导出」设置中可关闭此功能（默认开启，切换后需重载插件或重启思源）。Windows Store 与 Linux 桌面版思源 3.8.12 均已验证 PDF 与 HTML 成品保存和读回；桌面浏览器验证了宿主生成的 HTML ZIP，未确认自动保存。详细覆盖范围见 [E5-09 实测记录](https://github.com/LeonhardtHUST/siyuan-typst-math/blob/main/docs/engineering/evidence/E5-09/REPORT.md)。不承诺 HTML (Markdown)、Word 或移动端 PDF；Markdown .zip 不受接管影响，保留公式源码。实时文档打印是另一条路径，[E5-08](https://github.com/LeonhardtHUST/siyuan-typst-math/blob/main/docs/engineering/evidence/E5-08/REPORT.md) 记录了 Windows 上的成功结果和接管前的对照。

**浏览器访问需要安全上下文。** Typst 的 Worker 资源用 WebCrypto 校验，而浏览器只在 `https://` 或 `http://localhost` 下提供它。把 Docker/内网部署以 `http://<内网IP>:6806` 打开属于非安全上下文：插件会退回 KaTeX 并给出说明。请改用 `https://`、通过 SSH 隧道访问 `localhost`，或使用桌面客户端。

**公式 PNG 编号（可选）：** 公式 PNG 选项对话框可把公式编号一并渲染进导出图。默认关闭，仅当该公式在当前视图有唯一编号时可勾选；每次复制/下载/插图前都会重新读取大纲，若编号自打开对话框后已变化则取消本次导出，而不是画上旧编号。屏幕预览与缓存 SVG 不受影响。已在一套补丁版桌面 Web 宿主验证编号选项与下载。

**预设备份与恢复：** 设置 → 预设 提供「导出预设备份」与「从备份恢复…」。备份文件就是本插件的 `presets.json`，因此恢复会整体替换所有预设层，含按文档与按公式的作用域层。只有宿主确认保存**且**回读后的规范化内容与备份一致时才会提示成功；否则当前渲染不受影响。符号库由预设派生，不另存备份。已在真实内核验证读写及作用域，未据此宣称设置页所有操作都已验收。

**文档离线导出：**文档标题菜单 - 插件 - Typst 公式文档导出。便携 HTML 可单独打开；紧凑 ZIP 须先完整解压再打开 `index.html`，保留资源相对路径。两者导出已保存的文档快照，不修改笔记，并列出失败公式和不支持的内容。这与思源自带的导出、PDF／打印及移动端路径不同。

## 使用

> 完整使用说明（渲染档位、编辑器快捷键、转换、预设、排障）见[使用文档](https://github.com/LeonhardtHUST/siyuan-typst-math/blob/main/docs/USAGE.md)。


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
- 导入 Typst 包的功能尚未经过测试，可能无法正常工作。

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
