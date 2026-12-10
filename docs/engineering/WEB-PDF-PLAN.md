# 思源 Web 端整篇文档 PDF：复用方案

**状态：调研完成，已决定分开发版。** 0.1.9 先完成平台兼容；Web PDF 后续按 A、B 两条路径分别实现和验收。目标是从思源网页中的文档菜单导出整篇已保存的笔记，让 Typst 行内和块公式进入 PDF。不是 Typst 工作台的 `.typ` PDF、HTML ZIP 或 Electron 原生 PDF 的改名。

## 已核实的实现

从[思源官方集市固定索引](https://github.com/siyuan-note/bazaar/blob/c3b74120233c32d559ea8773869870429b5c9dac/stage/plugins.json)筛查，核对下列版本源码；对应发布包摘要与该索引一致。没有找到足以证明同时支持整篇普通笔记、纯 Web、无服务、直接下载和高质量排版的集市插件。

| 候选 | 实际实现及结论 |
| --- | --- |
| [JeffeyChou / PDF 导出 v0.1.0](https://github.com/JeffeyChou/siyuan-print-pdf/releases/tag/v0.1.0) | **推荐参考**。固定提交 `07e6203fd064ec0433e14dd70762b64d1fbfd987`；[取宿主全文并处理图片/目录标记](https://github.com/JeffeyChou/siyuan-print-pdf/blob/07e6203fd064ec0433e14dd70762b64d1fbfd987/src/index.ts#L411-L434)，[纸张、表格及分页 CSS](https://github.com/JeffeyChou/siyuan-print-pdf/blob/07e6203fd064ec0433e14dd70762b64d1fbfd987/src/index.ts#L445-L457)，[独立页面调用打印](https://github.com/JeffeyChou/siyuan-print-pdf/blob/07e6203fd064ec0433e14dd70762b64d1fbfd987/src/index.ts#L581-L611)。[MIT，© 2026 JeffeyChou](https://github.com/JeffeyChou/siyuan-print-pdf/blob/07e6203fd064ec0433e14dd70762b64d1fbfd987/LICENSE)。没有 Electron 或额外 PDF 引擎，但要在浏览器对话框中选择「另存为 PDF」。 |
| [JackyMao1999 / Docker 端工具集 v1.2.0](https://github.com/JackyMao1999/siyuan-plugin-docker-tools/releases/tag/v1.2.0) | [Markdown → Lute → iframe 打印；或克隆活动编辑器 DOM](https://github.com/JackyMao1999/siyuan-plugin-docker-tools/blob/e2d08b1ef13c50b7c169aa06909c4d4d4582a3ac/src/libs/export-utils.ts#L219-L317)，不能确认后一种覆盖懒加载长文；还是打印，不直接下载。MIT。 |
| [verygoodwu / 云文档套件 v2.3.10](https://github.com/verygoodwu/siyuan-cloud-document-suite/releases/tag/v2.3.10) | [支持的云文档走 Electron IPC 或 Web 打印](https://github.com/verygoodwu/siyuan-cloud-document-suite/blob/87f1adcfc6bf0a8b63ca7c74ad62823ab81b4771/src/document-export-menu.ts#L340-L409)；直接下载是已有 PDF 附件，不是把普通笔记转成 PDF。MIT。 |
| [symmetriae / Typst 笔记 v0.6.9](https://github.com/symmetriae/siyuan-typst-notes/releases/tag/v0.6.9) | [浏览器中的 WASM 直接生成 PDF 字节](https://github.com/symmetriae/siyuan-typst-notes/blob/b7fc68cfad4a4ada60c726b0a988a8560c7c8cd0/src/index.ts#L445-L472)，只接受 Typst 源。本仓已有独立 `.typ` 编译下载，不引入第二套 Typst WASM。插件 MIT，随包 WASM/字体另有条款。 |

原版思源浏览器的[文档导出](https://github.com/siyuan-note/siyuan/blob/be17ed1e0510bb6371cb8a162e16898a697fa118/app/src/protyle/export/index.ts#L54-L89)走宿主 HTML ZIP；Electron 的 [`printToPDF`](https://github.com/siyuan-note/siyuan/blob/be17ed1e0510bb6371cb8a162e16898a697fa118/app/electron/ipc/windowCommands.ts#L61-L68)和对磁盘现有 PDF 做后处理的 [`processPDF`](https://github.com/siyuan-note/siyuan/blob/be17ed1e0510bb6371cb8a162e16898a697fa118/kernel/api/export.go#L639-L665)不是 Web 端转换 API。标准 [`window.print()`](https://developer.mozilla.org/en-US/docs/Web/API/Window/print)不向网页返回 PDF 字节或保存回执。

## A · 推荐：把 JeffeyChou 的打印流程接入插件

1. 只在 `browser-desktop` 文档菜单加「导出 PDF（浏览器打印）」。进入可取消的准备/预览，完成后由一次明确的点击打开打印对话框；提示目标选「另存为 PDF」，不报“已保存”。首版单篇文档，默认 A4、标准边距，宽表/代码优先换行；不改 Electron 原生 PDF、移动打印和现有 HTML/ZIP 菜单。不以 `window.print()` 被调用作为保存通过。
2. 借用固定提交的全文取数、纸张样式和独立打印容器，不移植整套设置 UI、任意片段/插件 CSS 或图表脚本。取 `exportPreviewHTML` 的 saved 内容和选项（`pdf:true`；首版不合并子文档、不执行嵌入脚本）。以同一快照的原生占位和属性作为公式输入，或对视图内容重新比对，需要避免 [bake](../../src/features/formula-export/document-export-pipeline.ts#L37-L59) 单独读取另一份快照后按偶然相同源码错配。Typst 分支复用 `createPlan`、runner 和 [SVG map/替换规则](../../src/features/native-export/export-math-transform.ts)；在宿主/KaTeX 有机会处理前替换，以归属块、源码、行内/块级为键，不允许同源跨块借图。KaTeX 走既有 `trust:false` 的 [MathML](../../src/features/formula-export/native-katex-export.ts) 输出。出错保留可见源码及失败数；不静默遗漏或把未替换的 Typst 源交给 KaTeX。不要为此放宽原生 `fetch` hook。
3. **不执行导出 HTML。** 宿主预览的片段不是净化结果；先用惰性模板解析，从窄元素/属性集合重建。保证打印容器可达并禁止脚本、表单与网络副作用，不复制 `protyle-html`、JS 嵌入、主题内联脚本或任意 CSS。图片仅接受能核实归属和同源的有界位图与内生安全 SVG，沿用现有路径、尺寸与响应校验；对不能验证的 `?box`/`?dataPath` 路径不要剥参数后猜资源，外链、嵌入与动态块显式降级。不能假定 opaque sandbox 的 `contentWindow.print()` 可访问：先在隔离 stock 浏览器验证无脚本打印容器；如访问、弹窗或 CSP 阻止，提供可打印的惰性预览，不放宽宿主 CSP。
4. 等页面布局、字体和已许可图片可用后才开放打印按钮；给准备设置截止条件、避免重入、卸载和取消时清理。仅使用固定 CSS、核对 URL 及已部署宿主样式；标题和其他用户文本通过 DOM 写入，避免注入到模板、CSS 或脚本。长文可分页、行内图片保基线、块公式保宽度；纸面颜色与宿主屏幕主题不必逐像素相同。
5. 实际改编的 MIT 部分：在源文件保留 `Copyright (c) 2026 JeffeyChou`、固定源码链接和改动范围；在 [CREDITS](../../CREDITS.md) 记录复用和未复用范围，在发行 ZIP 放完整 MIT 许可与来源摘要；检查模块/资产账本和 SBOM。不要把 AGPL 思源模板复制进 MIT 文件；调用宿主提供的接口和静态资源不等于把宿主代码打包。**目前只做了调研，没有移植代码或加入运行依赖。**

## B · 后续直接下载，不经过打印对话框

纯浏览器没有通用的 HTML → 高质量 PDF 字节 API。可以在已有 Typst WASM 上做结构化笔记 → Typst 排版：按已验证的块类型转换文本、标题、列表、表格、图片和已烘焙公式，隔离 VFS，再按现有 PDF 字节/取消/保存流程下载。需要独立模板和块型验收，不复刻原有主题，对嵌入、图表、链接、引用和复杂块要披露差异。另一选项是明确授权的自托管 Chromium 排版服务，但要把内容传给服务，涉及部署、隔离、安全审批；默认不采用。不用截图式 HTML→PDF 替代可搜索文字和矢量公式。

## 验收与发布

- 在未修改的 stock 3.8.12 桌面 Web 上用真实文档菜单、没有 Electron 和移动桥；至少覆盖 Linux Chromium 和 HTTPS，轮测浏览器及 3.8.10 兼容下限。使用已保存长文，首尾标记验证完整性；行内及块 Typst（含引号、中文、矩阵/积分）、普通 KaTeX、文内本地图片、表格、跨页代码和一处明确分页。测试用户取消、挂起字体/图片、不可用资源、并发/卸载、恶意片段不执行；验证笔记未被改写。
- 独立读回 `%PDF-`、页数、首尾以及中英文提取，核对矢量公式和预期的栅格图片；确认不是整页截图，其中部分 SVG 本身也可能含栅格。可用自动化 Chromium 打印验证排版，但要单独验证用户可从真实打印界面保存文件，不能把前者冒充后者。没有实测的前端不贴“通过”。
- 按用户决定，A（浏览器打印、不经服务）和 B（直接下载、另验版式）分别推进，均不纳入 0.1.9。先给 0.1.9 兼容改动冻结独立候选并完成其升级／回滚门；本计划不替代任何发布验收。
