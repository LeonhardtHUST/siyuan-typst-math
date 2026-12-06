# r248：当前候选的许可包内容与对应源码复核

2026-12-03（Asia/Shanghai），E6-02 发布准备子证据；**OBL-14、OBL-15 仍开放**。未触发发布或修改发布策略。

独立复核目标为本地 r248 ZIP `ecd62b726b46743a586e7dd9d5df5600b0a9ae7b581da68393d03e78bea3300e`，67 个不同成员通过 CRC，25 个资源与[资产锁](../../../../scripts/assets-lock.json#L121-L130)中的尺寸与 SHA-256 一致。编译器 Wasm `4c99d98b4dbee8b924811c0ee6acc8dc9e1199881d412c2890eb7fa2ab8b2295`，渲染器 Wasm `7b0ec2183bb6a68d830b169d71febf8c501c320d5a4d90944211b309ec224aa2`。

- **OBL-14：**ZIP 中 CSL 署名和来源与工作树相同。归档内 81 样式、56 locale 的原 CBOR 数据均与署名哈希一致，且逐字节在候选编译器 Wasm 中核到；未在渲染器中发现。只证明本地候选随附，不替代最终发布物复核。
- **OBL-15：**核了 29 份许可/告知，候选发布说明含 5 个固定版本 MPL 源码链接，点验固定基准源码归档 139 份 vendored 文件与 Cargo 锁及 crate 清单一致；未验证公开 URL 可达或对外提供状态。候选内[编译器来源记录](../../../../public/licenses/typst-sdk/COMPILER-REBUILD.json#L19-L25)与工作树清单相同，但其引用的补充包 `e105-rc3-warning-source.tar.gz`（SHA-256 `beef6323699ed6b5a0cdb7a9bcbb5c64a20d2fc62c77436b00c0ea277782294b`）在原记录位置不可读。固定 base 归档和散落的源文件不能当作该精确工件。[r171 旧报告](r171-local-source-offer-pair.json)使用不同 ZIP，不是 r248 完整配对通过证据。

如果未来构建新的页段 Wasm，需把最终采用的警告、页段、诊断/时钟与单独的 Typst XMP 补丁层、有效锁与 vendor 源、离线工具配方与摘要、匹配 glue 与 ABI/CSP 证据一起绑定到新候选；对最终 ZIP 再逐项验证。仅在本地查证，无发布、无公开分发结论。
