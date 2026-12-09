# SiYuan Typst Math

[English](./README.en.md)

为思源笔记提供实验性 Typst 数学公式渲染，由 [LeonhardtHUST](https://github.com/LeonhardtHUST) 维护。

- 插件包名：`siyuan-typst-math`；集市显示名称：**Typst Math**。
- 仓库：[LeonhardtHUST/siyuan-typst-math](https://github.com/LeonhardtHUST/siyuan-typst-math)。
- 派生自 [Clouder0/siyuan-typst-plugin](https://github.com/Clouder0/siyuan-typst-plugin)。原作者及第三方归属保留在 [CREDITS](./CREDITS.md)，项目继续采用 [GPL-3.0-only](./LICENSE)。

**这是实验性后续维护版本，不是思源或 Typst 官方插件。当前正在准备新增集市条目，本地候选不等于已经上架或完成所有平台验证。请备份数据，并先在一次性测试工作空间验证。**

## 快速开始

插件**尚未上架思源集市**，在集市里直接搜索不到。请手动安装发布包：

**环境要求：** 思源 **3.8.10 或更新版本**，后端为 **Linux 桌面版**或 **Docker**，前端为**桌面端**或**桌面浏览器**。Windows、macOS、移动端及其它后端未声明，思源会拒绝加载。

1. **下载**：[最新发布](https://github.com/LeonhardtHUST/siyuan-typst-math/releases/latest) 中的 `package.zip`。同一发布附有 `SHA256SUMS`，在下载目录执行 `sha256sum -c SHA256SUMS` 应输出 `package.zip: OK`。
2. **解压**到 `{工作空间}/data/plugins/siyuan-typst-math/`，让 `plugin.json` 与 `index.js` 直接位于该目录下，不要再套一层文件夹。
3. **重启思源**，打开**设置 → 集市 → 已下载**，启用 **Typst Math**。新建工作区首次打开集市会要求信任第三方插件，必须接受：`bazaar.trust` 为 false 时内核不加载任何插件，该列表会一直为空。
4. **试着渲染**：在笔记里写行内 `$\t{a^2 + b^2 = c^2}$`，或在数学块中写 `\t{...}`。显式 `\t{}` 按 Typst 渲染，不受文档默认引擎影响；要让所有公式都走 Typst，把顶栏按钮切到 `typst-first`。

升级：退出思源，用新版 `package.zip` 覆盖同一目录后重新启用；插件设置存放在它自己的私有存储中，替换目录不会清除。卸载：停用插件并删除 `data/plugins/siyuan-typst-math/`。

启用前请先停用原版 `clouder0/siyuan-typst-plugin`：两个包可以并存，但不能同时渲染同一文档。浏览器访问需要安全上下文（`https://` 或 `http://localhost`），以 `http://<内网IP>` 打开时会退回 KaTeX 并给出说明。

## 0.1.1

- **两个渲染档位**：通过顶栏按钮或 `window.__typstNextRenderMode.set("typst-first")` 切换。默认 `katex-first`；`custom-typstmath=1` 让文档使用 Typst，`custom-katexmath=1` 让文档回到 KaTeX。显式 `\t{}` / `\traw{}` 的原有语义保持不变；继续兼容旧的 `<!-- typst-math -->` 标记。
- **块公式布局**：当实际墨迹超出原视口时扩展 SVG 视口；只对已测量的数学块解除多余最小高度。raw Typst 的有意裁剪与行内基线分别处理。
- **公式内中文**：自托管数学/文本字体和全量 Noto Serif CJK SC；这些随包资源在运行时不依赖 CDN。
- **渲染可靠性**：编译、query、SVG 渲染持有串行租约；临时源统一 `finally` 清理；成功缓存同时限制条目与 UTF-8 字节；拒绝过期结果，诊断以有界纯文本显示。
- **静态 SVG 预览**：仅请求 body/defs，不生成 SDK JavaScript/CSS；在 XML 解析前拒绝事件属性，按窄允许集重建 SVG 并隔离 ID，以验证后的节点导入替代 SVG HTML 赋值；坏几何不能替换上次成功预览。这不是通用 SVG 支持，自定义样式表、文本选择/交互层、链接及内嵌/外部图片不在当前预览支持范围。
- **可选 patched 宿主**：[siyuan-patch](https://github.com/LeonhardtHUST/siyuan-patch) 可提供数学渲染器注册表，官方版思源走 DOM 接管。未经验证的宿主、混合文档、回退分支和第三方插件场景不承诺 KaTeX 零加载。

## 迁移与发布状态

Next 使用独立插件目录和设置命名空间。已有 `\t{}` / `\traw{}` 公式和文档属性无需重写；不会自动复制、重命名或删除旧插件设置。

本地构建仍是候选：应先构建并校验，再按[快速开始](#快速开始)的手动步骤放入一次性测试工作空间。在新增集市条目审核通过之前，不应称为“已在集市上架”。开发者提交步骤与待办门禁见 [MARKETPLACE](./MARKETPLACE.md)。

清单只声明实测到的范围：`minAppVersion` 3.8.10、`backends` 为 Linux 与 Docker、`frontends` 为桌面与浏览器桌面版。这不是全平台承诺。已验证两条宿主路径：原版思源 3.8.12 Linux Electron（DOM 接管），以及锁定的思源 3.8.10 补丁版桌面 Web（数学渲染器注册表）。打包 Worker 在允许 `wasm-unsafe-eval`、禁止 JavaScript `unsafe-eval` 时已实测编译成功；不能据此推断禁止 WebAssembly 的策略、其它代理/浏览器或移动端也可用。[旧版 CSP 记录](https://github.com/LeonhardtHUST/siyuan-typst-math/blob/main/docs/compatibility/legacy-sdk-csp.md)仅描述历史行为。不要在敏感工作空间处理不可信 Typst 输入。

**浏览器访问需要安全上下文。** Typst 的 Worker 资源用 WebCrypto 校验，而浏览器只在 `https://` 或 `http://localhost` 下提供它。把 Docker/内网部署以 `http://<内网IP>:6806` 打开属于非安全上下文：插件会退回 KaTeX 并给出说明。请改用 `https://`、通过 SSH 隧道访问 `localhost`，或使用桌面客户端。

**公式 PNG 编号（可选）：** 公式 PNG 选项对话框可把公式编号一并渲染进导出图。默认关闭，仅当该公式在当前视图有唯一编号时可勾选；每次复制/下载/插图前都会重新读取大纲，若编号自打开对话框后已变化则取消本次导出，而不是画上旧编号。屏幕预览与缓存 SVG 不受影响。尚未在真实宿主验证。

**预设备份与恢复：** 设置 → 预设 提供「导出预设备份」与「从备份恢复…」。备份文件就是本插件的 `presets.json`，因此恢复会整体替换所有预设层，含按文档与按公式的作用域层。只有宿主确认保存**且**重新读取的内容与备份字节完全一致时才会提示成功；否则当前渲染不受影响。符号库由这些预设派生，因此同一份备份即可覆盖，不存在单独的符号库存储。尚未在真实宿主验证。

**文档离线导出：**文档标题菜单 - 插件 - Typst 公式文档导出。便携 HTML 可单独打开；紧凑 ZIP 须先完整解压再打开 `index.html`，保留资源相对路径。两者导出已保存的文档快照，不修改笔记，并列出失败公式和不支持的内容。这与思源自带的导出、PDF／打印及移动端路径不同。

## 使用

> 完整使用说明（渲染档位、编辑器快捷键、转换、预设、排障）见 [docs/USAGE.md](docs/USAGE.md)。


使用正常的数学公式块，将 Typst 内容包裹在 `\t{typst content}` 中，例如：

```
Some inline $\t{"typst content" a + b / c}$, and some display block:

$$ \t{
mat(a,b,c;d,e,f;) + mat(1,2,3;4,5,6) \
integral _1 ^n 1 / x "d" x  = ln n
} $$
```

效果如下：

![原项目示例](./asset/typst_showcase.png)

以上为 Clouder0 原项目的说明图片，保留其归属，不作为 Next 的验收截图。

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

- 离线文档导出只指插件自己的入口，不涵盖宿主原生 PDF／打印、移动端或任意交互内容。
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

![原项目 display-style 示例](./asset/display-style.png)

原项目说明图片，归属详见 [CREDITS](./CREDITS.md)。
