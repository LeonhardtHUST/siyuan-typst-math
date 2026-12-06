# OBL-14/task-114：页段原始候选的 CSL 静态字节对照

**本地准备证据，不是最终分发复核。** task-17 是独立 WASM+ESM，未装进插件包；[E2-01 冻结根包](../../../../package.zip)是另一个工件（SHA-256 `930a54f0bd07e80bdab1fe076fee3a831762c07d2d966538fac5ae66fae1729c`）。

| 工件 | 精确 SHA-256 | 完整样式／locale 的逐字节匹配 |
|---|---|---|
| [task-17 优化后的编译器](../../../../tmp/e502-wasm-range-resume/artifact/pipeline/pkg/typst_ts_web_compiler_bg.wasm)（[ABI 收据](../E5-02/wasm-range-abi-20261203/README.md)） | `050b787fae0ee1212b83298cea284bad008a99e4fb39f91dd9f0214da937159f` | 81/81，56/56；各出现 1 次 |
| [冻结根 ZIP 编译器成员](../E6-02-root-archive-members.json#L342-L344) | `4c99d98b4dbee8b924811c0ee6acc8dc9e1199881d412c2890eb7fa2ab8b2295` | 81/81，56/56；各出现 1 次 |
| [冻结根 ZIP 渲染器成员](../E6-02-root-archive-members.json#L337-L339) | `7b0ec2183bb6a68d830b169d71febf8c501c320d5a4d90944211b309ec224aa2` | 0/81，0/56；作为完整 CBOR 查找的负对照 |

- 审查者对照 `hayagriva 0.8.1` 固定 vendor 数据的 137 个相对条目与 `include_bytes!`，两编译器均在同一数据段内逐项找到完整 CBOR；各含 136 条 CC BY-SA 权利字符串，`alphanumeric` 是 MIT 或 Apache-2.0 例外。队长另用标准库对照 [署名清单](../../../../public/licenses/wasm-third-party/csl-attribution/SOURCE.json) 路径和摘要、vendor 校验、目录完整性（1,830,162 B）以及三份 WASM 原始字节的出现次数，得到同一矩阵。这里不推断 renderer 的法律义务，也不因另一个 WASM 文件未知表示而给通过。
- 冻结根包中， [SOURCE.json](../../../../public/licenses/wasm-third-party/csl-attribution/SOURCE.json) `d9e952a39c7c7bb4de040789f34b44cd3d3fcfae56079e6e032e9f2537b3f0d0`、[ATTRIBUTION.md](../../../../public/licenses/wasm-third-party/csl-attribution/ATTRIBUTION.md) `d91a1f04fa644bb0523e92990cb73b5074d7e8f507f6df404588d4d1d04daedb`、[WASM 许可汇总](../../../../public/licenses/wasm-third-party/THIRD-PARTY-LICENSES.txt) `25413c5c7f405511d3713fc97de3cbde16e87d1f85215864b8e05297b324849a` 与当前源码对应文件逐字节相同；不是 task-17 已随附这些材料的证据。

没有运行 WASM、提取归档到磁盘、重建、重新打包或公开发布。最终精确 ZIP 仍须重新核查随附文本、许可和对应源码；**OBL-14/15 均保持开放**。
