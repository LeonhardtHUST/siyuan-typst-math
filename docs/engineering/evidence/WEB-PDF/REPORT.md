# 桌面 Web PDF：原版思源开发候选验收

本记录针对 Web PDF **开发候选**，不是 0.1.9 发布件，也不是 0.1.10 最终候选的成品回执。下列测试使用调整菜单之前的开发包：两项 Web PDF 只在 `browser-desktop` 文档标题菜单的「插件」下显示；0.1.10 把它们与便携 HTML 归入本插件的「文档导出」子菜单。原生桌面 PDF、移动 App 打印和宿主 HTML 导出的入口没有被替换。

## 同一个开发包的结果

[脱敏成品回执](stock-browser-combined-development.json)逐项绑定试包与落盘 PDF 摘要，含打印、直接下载、关闭负例及无插件的下载对照。

- 开发包 SHA-256：`cdc056384c014c7b52938c8b7961d4d4fdcd330fd7db933d23e78da2e069b7e9`；入口 JS `404ba8015d4e4b11c005dc32630caa5ae0ccca6afbb803793a466579fafd1ebf`；Typst Worker `3b66beefeb0d20b613f098a676b18796f41e6c4e2905573a64602ac0e3e9d005`。
- 原版思源 **3.8.12** Linux 内核、Chrome **158**、Xvfb；本机回环地址，用独立的 Chrome 配置、临时合成笔记和隔离的网络／进程命名空间。没有访问用户工作区，没有发送笔记到第三方。
- **浏览器打印 A**：英文从真实菜单打开打印框，经 `chrome://print/` 和原生保存对话框保存，非 kiosk 或 CDP `printToPDF`。实存 8 页 A4，Typst 行内、中文带引号和块级矩阵保留，普通 KaTeX 分数也可见。表格、长代码、笔记首尾、唯一原图均检查通过。较早、同样包含基线修复的 A 开发包还用中文菜单保存并读回相同内容，见[独立的中英文打印收据](stock-browser-print-development.json)。
- **直接下载 B**：英文、中文均从真实菜单准备 PDF，再由可信用户点击让浏览器完成同源 Blob 下载。两份都是 5 页 A4、47,412 B。没有创建打印 iframe、触发打印事件或打开打印预览。两份均检查了笔记首尾、75 段内容、两条 Typst 行内式与块级矩阵、KaTeX 分数、中文、引号、字体嵌入和长代码的完整提取。PDF 中唯一位图与 173×97 PNG 原图逐像素一致。11 列表格按行线性排版，22 项文字有序保留；界面明确报告固定版式差异。另实测在 PDF 就绪后关闭：没有下载事件或文件，不打开打印。
- **兼容回归**：同包运行原版思源移动前端，4/4 公式渲染，通过触摸打开宿主编辑、确认后回读已改源码；宿主生成的 HTML ZIP 含 4/4 SVG 且无数学占位。这里使用 Linux Chrome 的移动前端、没有 Android/iOS 原生桥，不证明系统打印。测试另外检查了两项 Web PDF 菜单不出现在 `desktop`、`desktop-window`、`mobile` 和 `browser-mobile`。
- **工程检查**：离线生产构建与候选包检查、严格类型、全量测试（2,882 通过、12 跳过、0 失败）与差异空白检查通过。编译器和 PDF 启动协议未变；直接下载不放宽普通 `.typ` 工作副本的文件依赖条件。打印 CSS 和容器复用及原始 MIT 清单见 [CREDITS](../../../../CREDITS.md)。

## 补测矩阵

补测固定同一个开发包，不升级编译器或修改插件字节。按三个变量分别验证：原版 3.8.12 的 HTTPS 反向代理、原版 3.8.12 的 Firefox，以及 Chromium 上的原版 3.8.10。三项独立结果不代表测试过所有变量组合。浏览器打印以原生打印界面实际保存的文件为证；直接下载以浏览器下载和成品回读为证。仅看到菜单、预览、打印事件或 `%PDF-` 文件头不算整条链路通过。

### 原版思源 3.8.10

使用[思源官方 v3.8.10 Linux amd64 安装包](https://github.com/siyuan-note/siyuan/releases/tag/v3.8.10)，校验 `.deb` 的 SHA-256 `525165ad07e8e71c2ee5c6bab3968a76cc20d700f43cfe61cd840d56e66dc5bc`，从解包的未修改资源启动。内核 API 回报 `3.8.10`（内核 SHA-256 `70bbf945545866848d8aa8d23128c6fcfc54d6dfddd96f6ca36d982cf1fa6327`）。在 Linux Chrome 158 中，中英文菜单 A、B 共四次：A 经原生打印预览和保存对话框实存 8 页 A4（51,584 B）；B 经可信点击完成 Blob 下载，5 页 A4（47,412 B），未创建打印 iframe 或触发打印。四份成品均核对首尾、中文与引号、Typst 和 KaTeX、长代码及 173×97 原图像素。宽表线性化是 B 已报告的固定排版差异。见 [3.8.10 脱敏回执](stock-3.8.10-development.json)。

### HTTPS 反向代理

原版思源 3.8.12、Linux Chrome 158。反代以 TLS 1.3 对浏览器提供 HTTPS，向独立思源内核转发 HTTP 和 WebSocket。仅在临时 Chrome 环境信任实验 CA，不忽略证书错误；核对浏览器安全状态、代理标识和实际证书指纹。从原版登录页登录后，中英文菜单共四次通过：A 经原生预览和保存对话框实存 8 页 A4（51,584 B）；B 经同源 HTTPS Blob 下载 5 页 A4（47,412 B），未触发打印。四份均经 Poppler 读回，核对了正文、公式和唯一原图；宽表线性化后全部 22 项保序。结论限于前置 HTTPS、后端 HTTP/WS 的回环环境，不覆盖公网反代、路径前缀或 HTTPS 下的取消。见 [HTTPS 脱敏回执](stock-https-proxy-development.json)。

### Firefox

以 [Mozilla 官方 Linux Firefox 162.0](https://archive.mozilla.org/pub/firefox/releases/162.0/) 配合原版思源 3.8.12；Firefox 发行包与官方签名校验清单一致。思源显示「仅支持 Chrome」的兼容性提示，测试使用真实点击关闭提示，不改宿主或插件。本轮 Firefox 用英文菜单，两条路径均通过：

- **A 浏览器打印**：从真实文档菜单进入 Firefox 原生打印面板，选择 `Save to PDF`，经 GTK `Save As` 实存 8 页 A4（123,633 B），未用 kiosk 或打印自动化 API。实存页眉页脚含 `about:srcdoc`、页码和时间，是本次 Firefox 默认打印设置造成的版式差异。
- **B 直接下载**：可信点击触发同源 Blob，Firefox 原生下载列表回报完成，实存 5 页 A4（47,412 B）；没有打印 iframe、打印事件或打印对话框。
- 两份成品均经 Poppler 与首页目视核对：Typst 行内和块级、KaTeX 分数、中文与引号、首尾、代码及唯一原图像素完整。见 [Firefox 脱敏回执](stock-firefox-development.json)。单项通过不改变思源对 Firefox 的支持声明。

## 0.1.10 候选：新菜单与同行插件共存

候选 ZIP SHA-256 `5ddbc783f1ca9505bf47ba028341fdf60259b8813d09cb5502c4f163be4fb966`。在隔离的 Chrome 158／原版思源 [3.8.12 英文](../releases/0.1.10/browser-menu-3.8.12-en.json)、[3.8.12 简中](../releases/0.1.10/browser-menu-3.8.12-zh-CN.json)、[3.8.10 英文](../releases/0.1.10/browser-menu-3.8.10-en.json) 中，从真实文档菜单核对了两级子菜单、归属后缀、包名开头的 ID 和按钮点击。便携 HTML 与两个 PDF 同组；原生「导出」树及 HTML 顺序与无插件对照一致。原生 HTML (SiYuan) 仍实际保存宿主 ZIP；已有数学增强会多发一次 `/api/export/preview`。

同装的**合成同行插件**故意复用直接下载的完整标签，但有自己的 ID、子菜单、回调和 1 页标记 PDF。两方各自产出，不串路；未运行任一同行插件的正式发行件。三种条件均实际另存并读回 8 页打印 PDF、实际下载和读回 5 页固定版式 PDF，并检查正文、公式、宽表、长代码及原图像素。此前的 HTTPS 与 Firefox 回执绑定上方的旧开发候选，不用于证明新菜单在那些环境中的交互。

## 验收边界

这不是任意 HTML/CSS 的 PDF 渲染。两种模式仅导出一篇已保存笔记，不合并子文档。打印使用安全静态快照，外部／活动内容不执行；直接下载采用固定 A4、有限块类型和图像格式、有限 KaTeX MathML，复杂表格、样式和公式有可见降级。用[用户说明](../../../USAGE.md#桌面-web-直接下载-pdf0110-起)查看具体选择。测试只证明本记录所述的 Linux 宿主、具体浏览器、代理配置和合成内容。未覆盖 Firefox 下的 HTTPS 反代或与 3.8.10 的组合、Firefox 中文菜单、其他浏览器，以及 macOS／Android／iOS 原生 PDF；不能从上述结果推断为通过。
