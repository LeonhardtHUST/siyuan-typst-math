# E6-02 / task-112：本地候选 JS 构建溯源准备规格

**采集器已实现（默认关闭），尚无获准的发布候选。** 2026-12-05 新增 [`scripts/publication/capture-build-evidence.mjs`](../../scripts/publication/capture-build-evidence.mjs)：仅当 `TYPST_CAPTURE_BUILD_EVIDENCE` 指定输出路径时启用，在 Worker 子构建与主构建之间共享同一记录，产出严格五字段收据（`schema/bunLock/assetLock/outputs/assetsBefore`）；关闭时重建产物与改动前**逐文件摘要相同**且不写任何文件。同一次构建另写 `<capture>.modules.json`（[`module-ledger.mjs`](../../scripts/publication/module-ledger.mjs)，只含包名/版本/锁摘要/渲染字节），并可由 [`sbom.mjs`](../../scripts/publication/sbom.mjs) 生成 SPDX 形状清单。已用该采集器对一次本地离线构建完成真实对账（`reconcile` 与 `reconcileWithAssetLock` 均为 ok，归档 SHA `dec3bf19…`），见 [对账收据](evidence/E6-02/real-reconcile-20261205.json) 与 [模块账本](evidence/E6-02/module-ledger-20261205.json)。**这不等于发布了候选**：该构建是本机临时目录产物，未获授权、未推送、未获批准，SBOM 与 OBL-14/15 仍未关闭。

目标是在一次获准的离线候选构建内，把实际 main／Worker 输出图绑定到本次输入和同一个 ZIP。默认关闭；未来只允许在 [P0 已有的新建私有输出目录](../../scripts/test/ci-p0.mjs#L11-L23)显式启用，收据放在 `dist` 与 ZIP 之外。现有 P0 要求 Node ≥24、私有网络命名空间内仅回环；保留硬门禁，不绕过、不在本任务运行。只观察，不改插件代码、构建产物、sourcemap 设置、复制/清理顺序或确定性 ZIP；不引入证明服务、签名/上传流程或生产审批。

## 在哪采集，按什么顺序

| 阶段 | 实际调用链与拟采集点 |
|---|---|
| Worker | [Worker URL 导入](../../src/typst/worker-url.ts#L1-L3)用 `?worker&url` 触发子构建；[配置](../../vite.config.ts#L63-L72)每次从 `worker.plugins()` 建实例，ES、`inlineDynamicImports`、`typst-worker.mjs`。[CSP `enforce: pre` 的 `transform`](../../scripts/typst-worker-csp-plugin.ts#L31-L68)先做精确替换（胶水调用、字体/浏览器 shim 的 Node fallback）；渲染后先执行[现有 `generateBundle` 检查](../../scripts/typst-worker-csp-plugin.ts#L69-L80)，再在同一 factory 的只读观察插件以 `generateBundle: {order: 'post', handler}` 采 Worker `OutputChunk`。这是 [Vite 子构建的 `bundle.generate()`](../../node_modules/vite/dist/node/chunks/dep-D_zLpgQd.js#L47609-L47666)，**没有 Worker `writeBundle`**。Vite [缓存生成的 Worker 代码](../../node_modules/vite/dist/node/chunks/dep-D_zLpgQd.js#L47692-L47705)，再于 [main `generateBundle` 发成 `OutputAsset`](../../node_modules/vite/dist/node/chunks/dep-D_zLpgQd.js#L47909-L47929)；此时从 main 已拿不到 Worker 的模块图。 |
| Main | 在 [Vite 顶层 `plugins`](../../vite.config.ts#L31-L56)门控注册独立观察实例。[CJS 库配置](../../vite.config.ts#L74-L126)从 `src/index.ts` 产 `index.js`，`inlineDynamicImports`；`renderChunk`（含 Worker URL 改写）后，在晚序 `generateBundle` 读 main chunks 与已发的 Worker asset，不调用 `emitFile`。主输出中该 asset 的字节散列须等于子构建 chunk 散列。 |
| 落盘及归档 | Vite [准备 outDir 时复制 `public`，再 `bundle.write()`](../../node_modules/vite/dist/node/chunks/dep-D_zLpgQd.js#L65706-L65764)；落盘之后，静态复制的[普通 `writeBundle`](../../node_modules/vite-plugin-static-copy/dist/index.js#L1074-L1101)先完成；[生产配置顺序](../../vite.config.ts#L104-L111)随后是[清理](../../vite.config.ts#L137-L178)及 [ZIP](../../scripts/deterministic-release-zip.ts#L63-L66)的 `order: 'post', sequential: true`。不插手归档：P0 在 [offline build/ABI 和测试之后](../../scripts/test/ci-p0.mjs#L35-L50)已调用 `validateRelease({root:dist, sourceRoot:repo, archivePath})`，在现有摘要之后、`report.pass=true` 之前对账；任一捕获缺失/不符，启用模式不出通过收据。 |

## 记录什么，绑定到哪些字节

- **实际模块与包。** 两个 `generateBundle` 分别读 `OutputChunk.fileName/isEntry/modules/imports/dynamicImports`，以 `getModuleInfo` 的已解析静态/动态边及 `isExternal` 补图。按 `chunk.modules` 的 `renderedLength` 记录渲染贡献（零贡献/仅解析单列，不把数值当压缩后字节归因，也不把插件注入都算作包源码）。`siyuan`／`process` 以实际 external 引用单列，前者由宿主提供；锁中有声明不等于入包。Vite Worker URL 包装、CommonJS 代理等生成模块单列，已知的真实来源另连边，不能仅凭虚拟 ID 里的路径算作包代码。复制的 WASM、字体、许可及其他静态文件按成员记账，不算 JS 模块；Worker 在 main 中虽为 asset，仍用子图归因。
- **解析身份。** 构建内保留真实解析 ID、importer 边及包根（含实际文件与 manifest）用于消歧；按 Bun workspace／依赖边与实装解析结果定位唯一的 `packages[lockKey]`，保留精确 `(lockKey,id,integrity)` 与完整锁项，不按同名同版、路径后缀或历史 SBOM 回填。无法唯一对应的实际渲染包记未验，不给通过。开构建前哈希 [Bun 锁](../../bun.lock#L35-L42)原始字节（字节数 + SHA-256），并核对结束未漂移；[历史基线](evidence/E6-02-distribution-baseline.md#L9-L10)中 307 个包标识相同而锁字节不同，不能证明解析边或完整性相同。实际文件/manifest 的原始字节哈希证明本地安装身份；锁内 SRI 是原始包归档期望值，只有对原始归档字节验证才能声称 SRI 通过。不能用已解包、已打补丁的文件替代。
- **变换与资产。** 开构建前记录实际使用的[锁定补丁](../../package.json#L57-L65)、Vite 配置、CSP 插件及其静态 policy 文件的原始字节大小/哈希，结束复核；补丁声明不证明已应用，实际装入的胶水文件另测。于 CSP 两条成功返回路径记录准确 `transform` 输入与返回 `code` 的 UTF-8 字节摘要（这是该步前/后，不等于磁盘原文或最终 chunk；policy import 里的绝对路径可使原始后像摘要随机器变化）。[离线脚本](../../package.json#L16-L19)先验证已就绪的 `public`，不开缺失资产的下载；构建前记录[资产锁](../../scripts/assets-lock.json)原始字节及各锁定资产的实测 `(path,size,sha256)`，完成后与 dist 和同名 ZIP 成员逐项相等，特别是编译器/渲染器 WASM。不把复制的编译器资产当成 npm 胶水补丁或从源码重编的证明。
- **同一候选的交叉绑定。** 晚序输出回调哈希两个 chunk 的实际 `code`（UTF-8）及 main Worker asset 的实际 `source`；随后比对同路径的 dist 原始字节和解压成员的大小/SHA-256。任务 [task-111](DELIVERY-PLAN.md#L142-L144) 的[冻结根包收据](evidence/E6-02-root-archive-members.json#L1-L14)仅作格式基线（67 文件、15 显式目录），绝不用作候选输入。[`inventoryReleaseArchive(bytes)`／`archiveEvidence`](../../scripts/check-release.mjs#L619-L653)从同一缓冲区给原始 ZIP 的 SHA-256 和解压文件成员表；[验证器的 `release.archive`](../../scripts/check-release.mjs#L1181-L1227)直接复用这份结果并校验完整 dist 对照。要求其 ZIP 摘要等于 P0 的 `artifact.archive`，成员摘要等于各输出和 P0 的 `artifact.entry/worker`，锁摘要等于 `inputs.bunLock/assetLock`；同一私有目录若读取中发生漂移即失败。ZIP 摘要不是成员摘要相加。

收据只导出允许的仓库相对逻辑路径、包内相对路径、锁标识、输出/成员名、可公开的虚拟标签和摘要；禁止原始解析 ID、绝对路径、私有目录/符号链接拓扑、原始查询字符串、sourcemap、日志与本机配置。无法安全标识则记缺证，不把私有路径散列成公开 ID。原始观测留在本地。

## 准备切片：纯收据对账（合成已验）

[task-113 实现](../../scripts/publication/reconcile-build-evidence.mjs#L144-L206)和[合成用例](../../tests/publication/reconcile-build-evidence.test.mjs)已通过；2026-12-05 起已对一次本地离线构建接入真实字节并返回 ok（见[对账收据](evidence/E6-02/real-reconcile-20261205.json)），但仍未接入**获准的发布候选**或 P0 流程。

```ts
type Sha256 = string; // 64 位小写十六进制
type Member = { path: string; size: number; sha256: Sha256 };
type Capture = {
  schema: 1; bunLock: Sha256; assetLock: Sha256;
  outputs: (Member & { stage: 'main-chunk' | 'worker-chunk' | 'main-worker-asset' })[];
  assetsBefore: Member[];
};
type Ci = { pass: boolean; artifact: { archive: Sha256; entry: Sha256; worker: Sha256 };
            inputs: { bunLock: Sha256; assetLock: Sha256 } };
type Release = { ok: boolean; archive: { sha256: Sha256; fileMembers: Member[] } };
type Result = { ok: true; archiveSha256: Sha256 }
            | { ok: false; code: 'invalid' | 'missing' | 'duplicate' | 'unpassed' | 'drift' };
```

实现 `reconcile(capture, ci, release): Result`，只比较已归一化收据，无 I/O；本切片读取的是**已完成**的 P0 通过报告，未来内联时不得用尚未写成的 `pass` 自证，而应复用字段对账并以此前步骤成功为前置。校验版本、摘要格式、安全规范相对路径、非负安全整数大小、非空资产表；仅允许三条输出行且各阶段恰一行，预期路径依次为 `index.js`、`typst-worker.mjs`、`typst-worker.mjs`。成员/资产表中同一路径（含大小写/NFC 碰撞）不可重复；Worker 跨阶段两行不算重复。要求 `ci.pass && release.ok`，校验两个锁摘要、原始 ZIP 摘要、三条输出与成员的大小/摘要、P0 entry/worker 摘要，以及每条前置资产与同名成员；允许成员表中有其他合法文件。夹具验收：全匹配才给 `ok: true`；非法字段或阶段配错路径 → `invalid`，缺阶段／成员／前置资产表为空 → `missing`，重复阶段／路径 → `duplicate`，P0 或验证器未通过 → `unpassed`，锁、输出、资产或 ZIP 任一摘要/大小不符 → `drift`（分别测包 ID 不变而锁漂移、成员相同而 ZIP 漂移）。错误不返回已绑定摘要。纯切片不接 Vite、不跑 P0、不读真包；PASS 仅表示已提交的行对账，不认证收据来源，不证明资产表完整（采集时另与锁项全集核对）、图、解析、补丁或实际运行。下一步才在一次获准的隔离构建采集这些缺失证据，复用严格 ZIP 读取器供离线复算；不为旧包追造归因。

### 字节绑定变体 `reconcileWithAssetLock(capture, ci, release, assetLockBytes): Result`

返回与 `reconcile` 同形的 `Result`：基础拒绝原样返回、不读取锁字节；基础通过后另需所供字节的 SHA-256 恰等于 `capture.assetLock`／`ci.inputs.assetLock`，且锁内声明与 `capture.assetsBefore` 完全相符。

- **入参**：仅 `Uint8Array`／`Buffer`，1 字节至 1 MiB（含），严格 UTF-8 JSON（含 BOM 即拒），不得由 `SharedArrayBuffer` 承载；语义等价的重序列化不被接受——必须提交确切字节，尾随空格或行序变化都会改变摘要。
- **拒绝优先级**（以实现为准）：非法字节／结构或验证器拒收的路径 → `invalid`；仅 NFC 归一化后才碰撞的别名 → `duplicate`；原始字节摘要不符 → `drift`；声明路径不在 `capture.assetsBefore` → `missing`（按字面路径匹配，单个非 NFC 拼写亦落 `missing`）；`missing` 先于采集侧多余行或同路径大小／摘要漂移，后者为 `drift`。
- **非声明**：只绑定提交的字节，不证明字节来源、不证明声明对分发包穷尽、不获取文件，也不构成法律或发布放行；仍是纯切片，未接 Vite/P0，仅由合成夹具驱动，[10 项钉住用例](../../tests/publication/reconcile-build-evidence.test.mjs)固定上述行为。

**仍缺独立许可复核。** [idb 来源](../../public/licenses/idb/SOURCE.json#L3-L22)是历史 ISC 正文/版权记录，并非本候选的模块观测；[SDK 来源](../../public/licenses/typst-sdk/SOURCE.json#L22-L79)区分原始许可正文与 renderer/compiler 仅 manifest 声明。对确切候选另核许可/NOTICE 成员及变更披露、OBL-13、OBL-14/15、对应源码可重取性；模块命中与成员存在均不关闭这些义务，也不构成发布批准。
