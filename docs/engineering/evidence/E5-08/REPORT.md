# E5-08：Windows 原生 PDF／打印／导出实测（接管前）

> 本收据是**接管前**的基线；接管后的 PDF / HTML (SiYuan) 结果见 [E5-09](../E5-09/REPORT.md)。Word 成品未实测。
>
> 2026-12-10。宿主与 E5-07 相同：Microsoft Store 思源 3.8.12.0 x64 Electron 44.11.5，
> Windows 11 10.0.26300。一次性临时工作区，插件 0.1.9。机读收据见
> [windows-native-pdf-print-export-20261210.json](windows-native-pdf-print-export-20261210.json)。

## 结论先说

| 路径 | 结果 |
|---|---|
| **实时文档打印 / `webContents.printToPDF`** | ✅ **Typst 公式正确进入 PDF**（4/4，含中文、矩阵、积分） |
| **原生「导出 → PDF」** | ❌ 预览页显示 `KaTeX parse error: Undefined control sequence: \t`（4/4） |
| **原生「导出 → HTML」** | ❌ 内核导出的 HTML 只有空的数学占位节点，渲染时同样交给 KaTeX |
| **原生「导出 → Markdown」** | ✅ `\t{...}` 源码原样保留（不渲染，可回写） |

根因：原生 PDF/HTML 使用**内核生成的导出 HTML**，再在独立的页面渲染；该页面不加载本插件，接管前
`\t{...}` 只能交给宿主的 KaTeX。Word 走独立的内核接口，不以此推断其成品。实时打印走的是已加载插件的
桌面渲染器，shadow root 里的 Typst SVG 会被打印引擎一并输出。

## 原生打印证据

`webContents.printToPDF`（与原生打印/PDF 同一 Electron 引擎）在实时文档窗口生成 1 页 A4（309,369 B，Skia/PDF m152），`pdftotext` 中 **0 处 KaTeX 错误**。四条行内/块级公式（含 `速度 = v / t`、矩阵、积分）均为 Typst 矢量结果。这次直接打印了整个窗口，侧栏和界面也进入成品，因此原始窗口图和 PDF 不随公开收据发布；可看 [E5-09](../E5-09/REPORT.md) 中只含合成内容的原生导出样例。

## 原生 PDF 导出失败证据

菜单「导出 → PDF」打开独立临时预览页。该页：

- 4 个数学节点，0 个 Typst 容器；
- 正文文本包含 `KaTeX parse error: Undefined control sequence: \t`（行内 2 条）；
- 块级 `NodeMathBlock` 的 `innerHTML` 同样是 `ft__error` 的 KaTeX 解析错误。

预览页由内核导出 HTML + 思源导出脚本渲染，插件不在这个页面里，因此**不是 Windows
特有故障，而是原生导出路径的设计边界**。

## 原生 HTML / Markdown 导出

`POST /api/export/exportHTML` 返回 1,690 B：4 处 `\t{...}` 原文，0 处 `typst`/`katex`，
数学节点是空的 `render-node`/`spin` 占位。接管前，思源自带的 HTML 和 PDF 预览最终由宿主渲染数学占位；Word 不在此推断范围。

`POST /api/export/exportMd` 产出 Markdown ZIP（内含 175 B 的合成文档）；摘要保存在机读收据中。4 处 `\t{...}` 原样保留——这是可回写的正确行为，
但不是渲染。

## 对用户的意义

- 在本对照构建中，思源自带的 PDF/HTML 尚未接管。后续实现与成品验证见 [E5-09](../E5-09/REPORT.md)。
- **打印实时文档**与插件自己的「Typst 公式文档导出」是独立路径。
- 本收据只记录事实，不包含修复；未测试真实打印机、保存对话框选路、Word 成品和 macOS/移动端。
