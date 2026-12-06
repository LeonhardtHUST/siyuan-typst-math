# E5-02 原生页段 PDF：日期与诊断候选复核

**原生证据通过；WASM、插件和发布未验收。** 2026-12-03（Asia/Shanghai），固定 typst.ts `6b489ea8c8f11e7cceb61386365a5c9d3b4cd699`、Typst `f238f4e52ae25b195868dc64b344b95a63a41`。无生产改动。

- [原始报告与补丁顺序](REPORT.md#L10-L21)：typst.ts 先固定警告回补，再页段原型，最后诊断/UTC 增量；Typst 的 XMP 计数补丁另行应用。[原生 XMP 源码说明](../native-pdf-range-xmp-20261203/CORRESPONDING-SOURCE.md#L17-L23)所记 override 没有新增修改。独立复核在内存重放，1550 份固定源文件匹配；保留警告回补后的整篇及增量路径。
- [新候选补丁](patches/compile-pdf-range-diagnostics-clock.patch) SHA-256 `ac6d40c3fce8b4acc759d7afd4f0fcdf5b612b3cdf960bf912731428b3321f10`。范围路径使用与整篇相同的默认 UTC 转换，仍保留物理页范围及附件拒绝；XMP 页数和页树一致，不是脱敏。[读回记录](reader.json)覆盖 17 份 PDF。独立复核了自动、显式和无日期的两个 Info 和两个 XMP 字段；队长归档后再次比对三个固定日期条件下的全范围与整篇 PDF，均逐字节相同。
- [原生用例](native-tests.log)记录 29 项通过、12 项拒绝无输出；原生探针单次编译产生 PDF 和一条引擎警告，但它绕过 JS wrapper。主机侧 Rust 类型检查仅证明类型通过，不能证明 wasm32、匹配 glue、JS 诊断 envelope、数值参数编组或浏览器插件行为。
- [40 项证据校验](SHA256SUMS)复算通过，清单 SHA-256 `1f53c1aec6e42862dceb03bc73f1070366867c7f27c4428c391a099a183a2382`。[Cargo 来源配置记录](cargo-home/config.toml)另验 SHA-256 `4f77e3d8f095d3e8e3a4a235a79563934fba13a68b6b6afecd98bdedec1901ef`，只作原样证据；在全新构建目录需先另行定位并核对同一完整 vendor，不能沿用旧绝对路径或放松 `--locked --offline`。不归档编译缓存、程序、临时备份和命名不准确的中间快照。如进入分发，必须按最终匹配产物审查完整对应源码、许可、配对与回退。
