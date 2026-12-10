# macOS 与移动端：实验性兼容说明

**适用候选：Typst Math 0.1.9。macOS、Android、iOS/iPadOS 为实验支持，开发时未做这些平台的真机测试。** 兼容结论来自思源源码核对、自动化回归和 Linux 上的移动前端逻辑验收。清单允许加载并不意味着所有系统、浏览器、后端组合与功能都验收通过。

## 清单与证据范围

最低思源版本保持 3.8.10。思源分别检查后端和前端，因此不是一组一组地匹配“操作系统 + 客户端”。具体分层见[平台声明](PLATFORM-CLAIMS.json)，与[插件清单](../../plugin.json)由[回归测试](../../tests/build/identity-sources.test.mjs)对照。

| 实际入口 | 判定与状态 | 文档导出 |
| --- | --- | --- |
| Windows Store、Linux 桌面 | 已在原版思源 3.8.12 验证指定路径 | 原生 PDF、HTML (SiYuan) 都保存成品并读回各 4/4 条公式，详见 [E5-09](evidence/E5-09/REPORT.md) |
| 桌面 Web、Docker | 有既有宿主证据，非所有部署组合 | 桌面 Chrome 确认宿主生成的 HTML ZIP；不把插件独立 PDF 下载当成思源文档的浏览器 PDF |
| macOS 桌面 | `darwin` + `desktop`，实验性；不含 `desktop-window` | 复用 Electron 的同源导出响应和独立预览流程；未验实际保存 |
| Android/iOS 应用 | `android` / `ios` + `mobile`，实验性；两种打印桥没有真机验收 | HTML (SiYuan) 由宿主打包；有原生打印桥时，插件在打印前将可用公式转为静态 SVG，系统是否保存为 PDF 由宿主与系统决定 |
| 移动版网页 | 声明 `browser-mobile`，实验性；不根据浏览器所在设备推断内核平台 | 可接管宿主 HTML 的数学内容，不调用应用原生打印桥；未确认浏览器自动保存 |

未声明 `harmony` 或 `desktop-window`。iPad 等设备可能使用不同前端布局；打印能力依赖实际桥与内核容器，不依赖 UA 或视口。没有增加 Linux/Windows 专属运行时依赖。

## 已实现的适配

- **移动公式编辑优先交给思源。** 点按公式打开宿主面板，用其公式工具栏新建，由原生编辑确认保存。保留宿主光标边界；移动端不启用依赖桌面浮窗的双击/硬件快捷键、快捷建式、符号回退和复制改写。在 [Linux 移动版试构建收据](evidence/E5-10/stock-linux-mobile-preview.json) 中：2 条行内、2 条块级都生成了可见 SVG；实际点按首条行内公式，经宿主确认修改，内核和落盘均读回新源码，相邻中文公式未变。宿主 HTML ZIP 的 `index.html` 有同样 4 个 SVG、无遗留数学占位。不是 iOS/Android WebView 实测；测试只覆盖该收据记载的候选摘要。
- **移动打印只接管内容。** 同源 `exportPreviewHTML`、请求带 `pdf: true`、内核容器与原生打印桥匹配时，改写成功的 `data.content`，不直接调用任何打印桥，不向系统打印 WebView 注入脚本。Android 和 iOS 壳仍接收完整 HTML 并负责打印。无法替换的内容维持原生路径，KaTeX 不保证理解 Typst 源码。
- **取消信号兼容。** 使用局部作用域组合、超时和收尾，避免把旧 WebKit 没有的 `AbortSignal.any`、`timeout` 或 `throwIfAborted` 当作必要条件；不修改宿主全局。安全上下文、WebCrypto、module Worker 和 WASM 仍是渲染条件。此举不证明旧系统的全部 Web API、字体、IME 或内存行为。
- **macOS 键盘。** 草稿编辑器对带 Option 的非 ASCII 字符识别对应物理键，限既有 Alt 快捷操作，不干涉 IME 或其他修饰键。macOS 与 Windows/Linux 共享 Electron 导出接管，没有新增 IPC。

## 上游源码依据（用于逻辑兼容，不属于产品实测）

- 思源 [`v3.8.10`](https://github.com/siyuan-note/siyuan/tree/be17ed1e0510bb6371cb8a162e16898a697fa118) 与 [`v3.8.12`](https://github.com/siyuan-note/siyuan/tree/c901a60323f3ad22867145f16ace0cface627b5a)：[后端与前端选择器](https://github.com/siyuan-note/siyuan/blob/c901a60323f3ad22867145f16ace0cface627b5a/kernel/bazaar/plugin.go#L53-L106)、[前端识别](https://github.com/siyuan-note/siyuan/blob/c901a60323f3ad22867145f16ace0cface627b5a/app/src/util/functions.ts#L3-L50)、[移动原生编辑](https://github.com/siyuan-note/siyuan/blob/c901a60323f3ad22867145f16ace0cface627b5a/app/src/protyle/toolbar/index.ts#L1987-L2046)、[移动打印菜单](https://github.com/siyuan-note/siyuan/blob/c901a60323f3ad22867145f16ace0cface627b5a/app/src/menus/commonMenuItem.ts#L1003-L1053) 和 [桌面预览窗口](https://github.com/siyuan-note/siyuan/blob/c901a60323f3ad22867145f16ace0cface627b5a/app/electron/ipc/exportPreview.ts)。
- [Android 打印 WebView](https://github.com/siyuan-note/siyuan-android/blob/af1e64d084e76d89213c588992abf0596434e9b8/app/src/main/java/org/b3log/siyuan/Utils.java#L100-L130) 和 [iOS 打印 WKWebView](https://github.com/siyuan-note/siyuan-ios/blob/5c4ad2c59528874765854a0a90f4eb806746427a/siyuan-ios/ViewController.swift#L1471-L1477)。打印窗口与活动的公式编辑窗口不同。

**仍未验收：** macOS 安装、系统字体、打印机和成品；Android/iOS 的应用安装、实际 WebView、输入法、触摸硬件、内存、原生打印/保存以及设备矩阵；浏览器的自动下载；HTML (Markdown) 成品、Word。遇到问题时保留合成复现并报告思源版本、操作系统和前端类型；可重启思源使「原生导出接管」停用设置生效。
