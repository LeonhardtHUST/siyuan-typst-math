# E6-02：冻结工件与 JS 依赖清单的证据边界

**仅本地准备；本页不是最终 SBOM、许可复核或发布批准。** 对应 task-108/109。未解包到磁盘、执行包内内容、重建、替换或发布。

| 证据 | 确认 | 不覆盖 |
|---|---|---|
| [冻结根包](../../../package.zip) | 35,644,852 B；SHA-256 `930a54f0bd07e80bdab1fe076fee3a831762c07d2d966538fac5ae66fae1729c`。82 个唯一成员（67 文件、15 目录），标准库 CRC 全数通过；外部[资产锁](../../../scripts/assets-lock.json)内 25 个路径的长度与 SHA-256 均匹配。入口 `85f01c5b3e7b3e2258c099cf30a96bfce6485e4f217def2e7fcf4c3f6267c8ea`，Worker `39a424cff4ab83e2142c87f4033c773fee92c9009ab41edaf91e986bbe047e9f`；绑定 [E2-01 记录](E2-01/final-native-document-mode-gates.json#L7-L29)。 | ZIP 和成员数都不是当前源码的构建复现，不是 r248 或未来候选。 |
| 归档内法律/来源文本 | 包根有 LICENSE、CREDITS；26 个 license/provenance 文件包括分支 NOTICE，根无 NOTICE。WASM 聚合文本 3,663,367 B / `25413c5c7f405511d3713fc97de3cbde16e87d1f85215864b8e05297b324849a`，与[来源记录](../../../public/licenses/wasm-third-party/SOURCE.json#L4-L14)一致；冻包 CREDITS 错列未补录生成基线 3,661,072 B / `d4217ea6…`，保留既有包，源码修正另行验证。CSL 两份声明存在；检视不验证 CBOR 或关闭 OBL-14。 | 无归档内 JS SBOM、crate 清单、完整原始资产锁文件或对应源码补充包。归档有[重建索引](../../../public/licenses/typst-sdk/COMPILER-REBUILD.json#L19-L25)但不能证明外部源码可取、与确切产物配对或 OBL-15 已闭。 |
| [历史 JS SBOM](../../licenses/sbom.json#L1-L43) | task-108 对比：4 生产/18 开发声明及 307 个锁项标识相符。当前 [Bun 锁](../../../bun.lock) 71,149 B / `7514b45258c8ba82a335b2d620458bfcc4ecfef636ccfdf2d214cefeb85a6636`，旧 SBOM 记录 71,128 B / `593b119a…`，不相同。 | 同名同版不证明完整依赖边、integrity 或安装字节一致；历史安装日志和[构建归因](E0-04/bundle-composition.json#L614-L707)不可移植为当前根包或未来配对。`siyuan` 是由宿主提供的 external；构建工具和锁上的 dev/prod 分类不等于实际发行字节。 |
| [当前 JS 胶水补丁](../../../patches/typst-ts-web-compiler-0.6.1-rc3-wasm-bindgen.patch) | 由[清单](../../../package.json#L63-L65)及[Bun 锁](../../../bun.lock#L38-L40)选中，498 B / `d3dc4b27199f6c5b4dc30e27704656a368462cc1972b7da76a83277642030993`，取证时未跟踪；[Worker CSP 变换](../../../scripts/typst-worker-csp-plugin.ts)是独立构建输入。 | 不能从声明推断任一实际产物是否使用这些字节；不追认更改、提交或发布。 |

[冻结根包的有序成员清单](E6-02-root-archive-members.json)由[现有 ZIP 检查辅助函数](../../../scripts/check-release.mjs#L645-L653)生成，另用 Python 标准库复核实际 67 份成员路径、大小与 SHA-256；不是对当前 dist 或发布义务执行通过。

**将来同一候选需要：** 按 ZIP SHA 锁定成员路径、类型、大小、摘要及其中实际 JS/Worker/编译渲染资产；用确切构建的归因与证据将真实 JS 模块关联到本次锁的 `(lockKey, id, integrity)`、SDK 补丁和变换摘要，单独列宿主 external 与构建工具。列包内文件、外部证据及未提供材料；另核 NOTICE、CSL、MPL 与对应源码是否确切和可重取。任一来源无绑定就记未验，不拿其他 ZIP/锁或源码草案填补。[公开策略](../PUBLICATION_POLICY.json#L5-L21)仍为准备态，E6-02 待办。
