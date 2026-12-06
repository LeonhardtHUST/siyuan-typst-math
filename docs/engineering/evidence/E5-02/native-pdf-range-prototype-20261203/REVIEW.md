# E5-02：固定版本原生 PDF 页段原型复核

**原生范围原型 PASS；新 wasm32 ABI、插件集成、跨端与发布 HOLD。** 2026-12-03（Asia/Shanghai）。固定 typst.ts `6b489ea8c8f11e7cceb61386365a5c9d3b4cd699`、Typst `f238f4e52ae25b195868dc64b344b95b85a63a41`。无生产变更。

- [原型补丁](compile-pdf-range.patch)定义单独闭合页段入口；成功时按源文档版式写物理页，不重写源、不走位图或 PDF 字节后处理。旧整篇入口不变；新 WASM 中的整篇回归仍未跑。
- [独立复核样本](outputs/range-2-3.pdf) 11,220 B，SHA-256 `f2b820a12cbcd931274c3bf5acbd1cfb3f39b07db063294e137a8367991481aa`。复核者从内容流及 ToUnicode 独立读出 360×440 pt「中文第二頁」、420×340 pt「中文第三頁」及 `P-III`；与整篇的物理 2–3 页匹配。[阅读器记录](reader.json)还核对矢量、内嵌图像、链接和页标签。18 个原生用例、12 个拒绝无输出，见[测试日志](native-tests.log)。
- [WASM 失败日志](check-wasm.log)为缺少 wasm32 target std 的 `E0463`，尚未到新绑定编译。当前需补齐 Rust 1.88.0 + host/wasm32 std、wasm-bindgen 0.2.100、Binaryen 123 等精确输入；不能沿用旧 JS glue，不用旧 WASM 证明新 ABI。[历史工具准备脚本](../../../../../scripts/test/stage-typst-rc3-build-tools.py)仅作版本与来源参考。独立复核未认为这是工具策略拒绝，也未下载或安装。
- 已复核页树和 XMP 不一致（子集 2 对 3，单页 1 对 3）；范围输出不等于脱敏。全局附件在无防护的负对照里会从省略页进入输出，原型范围路径完整拒绝含 `pdf.embed` 的文档。全局元数据仍保留，省略目标可能留下无动作链接矩形。输出 UI 或发布前还需审查诊断/时间戳语义、ABI/性能预算和对应源码。
- [原始实验报告](REPORT.md)按实际运行路径原样保存，其中临时目录和工具位置不是归档运行入口。归档保留 36 个文件（不含 bulky target/cache 与完整 vendor）。在此目录以 `sha256sum --quiet -c SHA256SUMS` 复算[轻量清单](SHA256SUMS)，其 SHA-256 `1c76cc5219ba90c7db43d1c401c48fa57874b38ec010bbd627d77427de85c6ff`。此前在完整临时目录复核 6,702 条均通过。本归档没有提交或上传。
