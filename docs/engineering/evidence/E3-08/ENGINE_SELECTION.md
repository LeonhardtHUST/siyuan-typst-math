# E3-08：冻结引擎能力与保留决定

**保留当前配对套件。** `typst.ts 0.6.1-rc3` 是 SDK 的标识，不是 Typst 编译器版本。编译器和渲染器以锁定 WASM 的 SHA-256 辨认，字体以按序清单摘要辨认；不比较这些不同组件的版本号，也不只凭版本号决定升级。

[实测矩阵](measured-engine-gate-r219.json)由[离线 P0](../../../../scripts/test/ci-p0.mjs)调用[能力门禁](../../../../scripts/test/engine-capability-gate.mjs)产生。门禁读取构建目录里的冻结资源，运行生产 Worker runtime 的真实 SDK 工厂、资产摘要校验、编译和协议结果校验，不替换引擎。另用精确 ZIP 跑独立 Chromium 严格 CSP 冒烟。两条证据的范围不能互换。

| 需求 | 当前实测结果 | 限制 |
| --- | --- | --- |
| 固定公式语法和预设宏 | 积分、分式、预设函数；行内基线来自真实 `query` | 不是任意新语法的兼容承诺 |
| 包 | 同一精确 `@preview` 名称/版本：无注册明确缺包，有注册输出 51×9 SVG | 合成锁定包验证本地解析；官方 CeTZ、Oxifmt 的原版 Linux 在线与冷启在[另一个原生门禁](../E3-04/stock-native-universe-https-r215.json) |
| 字体 | 实际 Latin/CJK/数学混排，`Aé酉阈`，SVG 轮廓存在 | 导入、切栈、移除的原生 Linux 链路见[单独证据](../E3-05/stock-native-font-lifecycle-r212.json) |
| 多页 SVG | 锁定 `renderSvg` 没有页选择器，但同一冻结 WASM 把全部页按顺序纵排进一个 SVG，并与渲染会话的页数、尺寸和偏移逐项对上 | 只对独立文档成立，公式 SVG 仍单页；不导出 SVG 页段；几何门禁上限 32 页/8 MiB，实际 33 页文档被拒绝 |
| PDF | Worker 编译返回可打开的两页 PDF：144×96 pt，页序与文字正对照 | Worker `pageCount` 为未知；固定 WASM ABI 没有页段入口，不因此提供页段或分页预览 |
| 不一致资产 | 篡改编译器 WASM 一个字节，真实初始化拒绝 | 未执行候选引擎升级或回滚演练 |

矩阵里的 `multipage-svg-fails-closed` 与 `selection.multipageSvg.ok=false` 保持原样，只作 r219 那次离线门禁的历史记录：旧 Worker 夹具是**故意**要求足两页文档失败关闭，其范围止于该夹具路径，不能据此断言锁定 `renderSvg` 不支持多页。门禁之后对同一锁定 WASM 的原始探针见 [r247 纵排多页 SVG](../E5-02/stock-native-stacked-svg-r247.json)：两页 128×72 pt 与 180×96 pt 按序纵排，viewBox 180×168，含内嵌 PNG，并与独立 Chromium 截图对照；[r246](../E5-02/stock-native-single-svg-r246.json) 记录的旧路径多页拒绝同样保留，并由 r247 澄清：那是该导出路径的断言，不是引擎限制。r247 的原版侧复核是 stock SiYuan 3.8.12 / Electron 44.11.5 隔离 Linux 上的真实下载、下载前几何核对与 33 页拒绝，属 E5-02 的局部父证据（`promoted`、`published` 均为 false），不改变上表的引擎范围，也不构成 E3-08 或 E5-02 的签收。

PDF 的其余进展与 WASM 页段是两件事：原版 Linux 的完整文档 PDF 下载 9681 字节，并由独立渲染器读回两页（[r239](../E5-02/stock-native-full-document-pdf-r239.json)）；同版本原生页段原型输出第 2–3 页，保留混合页尺寸、中文与矢量/位图，12 个拒绝用例（越界、逆序、端点异常与嵌入附件等）均无输出失败（[原型与复核](../E5-02/native-pdf-range-prototype-20261203/REVIEW.md)、[XMP 页数复验](../E5-02/native-pdf-range-xmp-20261203/REPORT.md)）。两者是产品路径与隔离原型的进展。另有[离线构建并独立复验的 WASM/ESM 候选](../E5-02/wasm-range-abi-20261203/README.md)，本地 Node 验证了真实页段 API、编译警告及回归对照；它不是当前部署的固定 WASM。候选尚未通过浏览器严格 CSP、生产 Worker、真实宿主和配套回退验证，不构成父项验收。

[同一渲染器的新旧编译器对照](compiler-parity-20261203/REPORT.md)在合成样本中得到相同的可观察输出，原始矢量字节不同。[独立审查](compiler-parity-20261203/VECTOR-REVIEW.md)未发现矢量跨进程协议或持久化依赖，生产直接 canvas PNG 与配对回退仍全开。[离线 Universe 配对对照](universe-pair-regression-20261203/REPORT.md)补齐既有 CeTZ/Fletcher/Lilaq 样本：七对 SVG 字节和几何相同，等长 CSV 更改、还原及缺包后恢复均通过；记录注册表回调差异，不替代插件的包注册和原生宿主门禁。

[12 个本地 Node 进程的配对计时](node-pair-timing-20261203/REPORT.md)发现候选的首份整篇 PDF（一次公式后）6/6 较慢，配对中位差 +17.01 ms；暖态无一致回退信号。测的是引擎局部，不是 Worker UI、移动端或稳态批准。

选择发生在验证阶段：已实测特性能完全满足时选择冻结套件；整篇文档多页 SVG 现由当前套件覆盖，但要求 SVG 页段或 PDF 页段的需求不能声称当前套件已满足。运行时仍只有这一个后端，没有引入只存在于设计中的路由。升级需先准备配套的 SDK、编译器及渲染器 WASM、字体清单、可恢复的上一套工件，再在候选上重跑 P0、旧公式黄金集和双宿主。E3-04/E3-05 前置任务和独立签收仍开，不能据此签收 E3-08。
