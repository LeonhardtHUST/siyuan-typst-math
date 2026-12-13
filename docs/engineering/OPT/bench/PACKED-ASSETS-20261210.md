# 离线资源瘦身：gzip 传输层（P0）

- 状态：**已实现并本地验证**（未发布、未改版本、未提交）
- 基线：`098a051`（v0.1.7）+ 本轮工作树改动
- 决策依据：独立审核报告《siyuan-typst-math 离线资源瘦身研究》P0 路线
- 实测数据：[packed-assets-measure.json](../../evidence/OPT-PACKED-20261210/packed-assets-measure.json)
- 独立归档复核：[packed-candidate-verification.json](../../evidence/OPT-PACKED-20261210/packed-candidate-verification.json)

---

## 0. 一句话

生产构建把 25 个锁定资源（56,614,470 B）以 **gzip 传输层**存放，运行期用原生
`DecompressionStream("gzip")` 还原成与 `scripts/assets-lock.json` **逐字节相同**的原始
字体/WASM 再交给 Worker：

- 安装体积 **62.47 MB → 40.93 MB（−34.5%，−21.55 MB）**
- 集市下载包 **36.05 MB → 36.00 MB（基本不变，−0.14%）**
- 冷启动一次性解码实测 **+0.57 s**（Chromium，顺序 25 项；Node 0.88 s）
- 逻辑资产、Worker 协议、Typst SDK/WASM 配对、字体覆盖：**零改动**

资源身份（`assets-lock.json`）仍是唯一信任锚；`asset-storage.json` 只是传输声明，
每个条目同时绑定原始身份与压缩字节摘要，任一层不符即 fail-closed。

---

## 1. 为什么是 gzip，不是 Brotli

对**真实锁定文件**的实测（[measure JSON](../../evidence/OPT-PACKED-20261210/packed-assets-measure.json)）：

| 方案 | 资源传输字节 | 相对原始 |
|---|---:|---:|
| 原始（现状） | 56,614,470 | — |
| gzip-9（已实现，Node zlib） | 35,058,177 | −38.1% |
| Brotli-11（Python brotli 1.1.0） | 27,697,945 | −51.1% |

Brotli 还能再省 7.36 MB（安装体积约 33.57 MB、下载包约 28.6 MB），但 Chromium 的
`DecompressionStream` **不支持 brotli**，必须随插件再带一个第三方 WASM/JS 解码器
（约 0.2–0.3 MB）并新增依赖、许可、SBOM 与 CSP 面。P0 先交付零新依赖、全平台原生可用的
gzip；Brotli 作为 P1（见 §8）保留数据与代码位（`codec` 字段已预留）。

---

## 2. 设计

### 2.1 包内布局

```
dist/
  index.js                   # __TYPST_ASSET_STORAGE__ = "packed"（Vite define）
  typst-worker.mjs
  asset-storage.json         # schema v1：逻辑路径 → gzip 传输
  packed-assets/
    fonts--NotoSerifCJKsc-Regular.otf.<transportSha16>.gz.bin
    wasm--typst_ts_web_compiler_bg.wasm.<transportSha16>.gz.bin
    ...（25 项，一一对应锁资产）
  # fonts/**、wasm/** 不再存在
```

- **不含明文副本**：发布树里没有 `fonts/`/`wasm/`，不会出现两份字节。
- **内容寻址文件名**：`<transportSha 前 16 位>` 进入文件名，插件升级换字体后不会命中旧 HTTP 缓存。
- **manifest 是构建产物**，随包分发；运行期从**取资产同一个 base** 拉取
  （direct 或 jsDelivr 各自取自己的树），因此本地安装与 CDN 包布局一致。

### 2.2 清单 schema（`src/typst/asset-storage.ts`）

```jsonc
{
  "schema": 1,
  "assets": [
    {
      "path": "fonts/NotoSerifCJKsc-Regular.otf",
      "rawSize": 24543080,
      "rawSha256": "2a2e…",
      "transport": {
        "path": "packed-assets/fonts--NotoSerifCJKsc-Regular.otf.…gz.bin",
        "codec": "gzip",
        "size": 20122206,
        "sha256": "…"
      }
    }
  ]
}
```

校验（构建、门禁、运行时共用同一实现）：schema/字段集合严格、逻辑路径必须属于锁、
`rawSize/rawSha256` 必须等于锁、transport 路径必须匹配
`^packed-assets/[A-Za-z0-9._-]+\.gz\.bin$`、codec 白名单、`0 < size < rawSize`、
摘要 64 位小写 hex、路径去重、总预算上限。允许**部分打包**（不可压缩资产保持原始）。

### 2.3 运行期

`src/typst/asset-transport.ts`：

1. packed 模式按 base 拉 `asset-storage.json?v=<pluginVersion>`（`force-cache`），
   一次校验后缓存；**raw 模式完全不发这个请求**。
2. 每个资产：有 manifest 条目 → 取 transport；校验 transport 长度+SHA-256 →
   `DecompressionStream("gzip")` 流式写入**按 rawSize 预分配**的缓冲区（硬上限，超限即拒绝）→
   校验解码长度与原始 SHA-256；无条目 → 走原路径。
3. 传输/解码错误一律上抛；direct 失败保持原“初始化失败”语义，CDN 失败仍按 ADR-012
   回退 direct（manifest 拉取失败也算一次失败）。
4. Worker bootstrap（未随消息传字节时的回退路径）使用同一套 manifest/解码逻辑。
5. 编译期常量 `__TYPST_ASSET_STORAGE__` 由 Vite `define` 注入；源码/测试默认 `raw`，
   生产包为 `packed`。**packed 包中 manifest 缺失/损坏 = 明确失败**，不会静默退回明文。

### 2.4 构建

- `scripts/build-asset-storage.mjs`：先 `verifyAssets(dist)` 确认 dist 里就是锁定的明文，
  再逐项 gzip-9（`mtime=0`，确定性）、回放校验、写 manifest、**删除明文**；
  最后从最终树再跑一次 `verifyAssetStorage`（回放 + 无重复明文）。
- 接线点在 `vite.config.ts` 的 `deterministicReleaseZip(...).prepare`：**先布局、再打 ZIP**，
  因此 `dist` 与 `package.zip` 仍然逐成员一致（既有门禁不变量不变）。
- 默认生产构建 = packed；`TYPST_ASSET_STORAGE=raw` 可一键回到原布局（对照/回滚）。
- 开发构建（`NODE_ENV=development`）始终 raw，避免每次热构建压缩 56 MB。

### 2.5 门禁与发布链

| 位置 | 变化 |
|---|---|
| `scripts/verify-assets.mjs` | 新增 `readAssetStorage` / `verifyAssetStorage`：逐项 gunzip 回放、比对原始 SHA、检测“明文+压缩”重复、扫描 `packed-assets/` 与 `fonts|wasm/` 的未声明文件 |
| `scripts/check-release.mjs` | 检测到 `asset-storage.json` 时走 packed 校验并报告 `storage: "packed"`；ZIP=dist 的逐成员比较不变 |
| `scripts/publication/npm-stage.mjs` | 支持并强制校验 packed 布局（npm/CDN 与本地树同构） |
| `scripts/publication/reconcile-build-evidence.mjs` | `reconcileWithAssetLock` 增加可选 manifest 参数：逐资产核对“原始成员或 transport 成员”，manifest 必须进入归档且摘要一致；未传参时行为不变 |
| `scripts/verify-cdn-assets.mjs` | 优先按 manifest 校验 jsDelivr 上的 packed 树；404 时回退旧的明文校验 |
| `scripts/test/engine-capability-gate.mjs` | 从 packed dist 回放 pinned 字节 |
| `scripts/test/local-verify.mjs` | 把 dist 的 `asset-storage.json` 字节传给 reconcile，并在回执记录模式 |

> 门禁没有“放宽”：25 个逻辑资产的**原始字节**仍逐项被重建和校验；新增的是传输层格式支持。

---

## 3. 实测结果（同一工作树、同一 `vite build`）

| 指标 | 原始布局 | packed 布局 | 变化 |
|---|---:|---:|---:|
| ZIP 成员数 | 73 | 74 | +1（manifest） |
| 集市下载包 | 36,053,514 B | 36,001,573 B | −51,941 B（−0.14%） |
| 安装体积（ZIP 未压缩和） | 62,475,383 B | 40,929,722 B | **−21,545,661 B（−34.49%）** |
| 25 项锁定资源 | 56,614,470 B | 35,058,177 B | −21,556,293 B（−38.08%） |
| 构建期打包耗时 | — | 2.2–3.2 s | — |

- 下载包几乎不变符合预期：ZIP 本身是 DEFLATE-9，对 gzip 数据二次压缩没有收益；
  **收益体现在安装后的磁盘占用**。
- 25/25 个原始资产从候选 ZIP 回放后 SHA-256 全等（独立脚本，不复用仓库门禁代码）。
- 候选 ZIP 无 `fonts/`、`wasm/` 成员，`packed-assets/` 成员集合与 manifest 完全一致。

### 3.1 冷启动解码成本（一次性）

| 环境 | 路径 | 总耗时 | 纯解码 | 备注 |
|---|---|---:|---:|---|
| Chromium（本机 localhost） | 顺序 fetch + 解码 + SHA 校验 | 1,171 ms | 567 ms | CJK 285 ms、compiler WASM 149 ms；传输读取 505 ms，SHA ~99 ms |
| Node 26（`DecompressionStream`） | 仅解码 25 项 | 884 ms | 884 ms | 用于跨实现对照 |

结论：**每次页面/Worker 初始化多约 0.5–0.6 s 解码**，换来 21.5 MB 安装体积。
`byteCache` 仍按 client 复用已解码字节；同一页面的多个 client 目前各自解码一次
（既有架构本来也各自持有一份 56 MB 字节），后续可用“按摘要共享解码缓存 + 并行解码”
把这段成本压到 ~0.3 s（§8 P2）。

---

## 4. 已执行的验证

| 验证 | 结果 |
|---|---|
| `tsc --noEmit` / `tsc -p tsconfig.strict.json` | 通过 |
| **全量测试** `node --test "tests/**/*.test.mjs"` | **2820 tests / 2808 pass / 0 fail / 12 skipped**（12 项为仅浏览器可验的 DOM 用例） |
| `tests/publication/**` + `tests/build/**` | 483 / 483 通过（含 npm stage、reconcile、check-release 的 packed 正负例） |
| 新增 `tests/typst/asset-storage.test.mjs`、`asset-transport.test.mjs` | 23 项通过（schema、篡改、截断、溢出/不足、清单拉取失败） |
| `tests/typst/worker-client.test.mjs` | 59 项通过（含 4 项 packed：正常解码、manifest 缺失/损坏、transport 篡改、CDN→direct） |
| `tests/typst/worker-runtime.test.mjs` | 60 项通过（含 packed bootstrap 正/负例） |
| `tests/build/build-asset-storage.test.mjs` | 6 项通过（回放、确定性、部分打包、raw 回滚、拒绝缺资产） |
| `tests/build/check-release.test.mjs` | 44 项通过（含 4 项 packed 门禁负例：重复明文、transport 篡改、缺失） |
| 真实 `vite build`（packed / raw 两种） | 各一次成功；packed 打印 `25/25 assets … saved 21556293` |
| `scripts/test/local-verify.mjs --skip-tests`（fresh packed 构建） | `pass: true`：gate `ok`（packed，25/25）、npm stage 74 files packed、reconcile `ok`、smoke 6/6；归档 SHA `757f7143…` |
| `check-release` 对 packed 候选 | `ok: true`，`assets.storage: "packed"`、25/25、ZIP 74 成员 |
| `engine-capability-gate.mjs`（`unshare -n`，packed dist） | **pass: true**，8/8：语法、宏+query、CJK 混排、离线包、精确包、多页拒绝、PDF、摘要拒绝 |
| 独立 ZIP 回放脚本（不复用仓库门禁代码） | `ok: true`，25/25 重建、无明文成员；ZIP 与 dist 成员逐一相同 |
| 独立验收（另一 agent，自行写脚本） | **PASS**；对抗性：transport 篡改、删 manifest 留 packed、重复明文、未声明 transport、manifest raw 身份改动均被拒 |
| 独立安全复核（另一 agent，只读） | 未发现 fail-open/静默用错字节；已修：manifest 请求可随会话取消、transport 文件名强制内容寻址、`packed-assets/` 符号链接拒绝、custom assets 恒 raw；残留风险见 §5 |
| Chromium `DecompressionStream` 实测 | 25/25 回放成功（§3.1） |
| CDN 校验器（本地静态服务器） | packed 25/25、manifest 404 回退 raw 25/25、manifest 500/非法 schema 均 exit 1 |

独立验收发现并已修复的两个门禁缺口：
1. 非法 `asset-storage.json`（如 raw 身份被改）会抛未捕获的 `AssetStorageError`（仍 fail-closed，但 exit 2 且无结构化报告）→ 现在统一包成 `ManifestError`；
2. raw 布局下若残留未声明的 `packed-assets/`（无 manifest），门禁原先会放行 → 现在直接报错。

后续已补做：真实思源宿主（临时 Docker 实例）安装/冷启动/渲染/升级回滚已通过，见
[BROTLI-20261210](BROTLI-20261210.md) §2.4；`ci-p0.mjs` 全流程已通过；Brotli P1 已实现。
仍未执行：移动端/旧 Safari、真实 jsDelivr 发布后的 CDN 校验。

---

## 5. 兼容性与限制

- **必需 API**：`DecompressionStream("gzip")`（Chromium 80+、Safari 16.4+、Firefox 113+）。
  当前 `plugin.json` 只声明 `desktop`/`browser-desktop` 且后端为 `linux`/`docker`；
  SiYuan 桌面 = 内置 Electron（Chromium），满足要求。旧 Safari（<16.4）会明确报错而不是渲染错误。
- **首载延迟**：多约 0.5–0.6 s（见 §3.1）；没有改变编译/渲染路径。
- **内存**：解码后缓冲与既有 `byteCache` 同量级；压缩字节是瞬态。Worker 初始化消息校验仍会
  复制一份（既有行为）。
- **CDN**：npm 包与本地包采用同一 packed 布局；jsDelivr 校验脚本同步支持。若 jsDelivr 对
  `asset-storage.json` 返回 404（旧版本），脚本回退旧的明文校验。
- **未做**：Brotli、WOFF2、字体分片、WASM `-Oz` 重编译、删除任何字体。CJK 覆盖与 Typst SDK/
  WASM 配对完全不变。
- **残留风险（已知并记录）**：
  1. 门禁不校验 bundle 的编译期模式与 dist 布局是否一致（例如手工把 raw 编译产物放进 packed dist）；
     单次 `vite build` 不可能产生该组合，但混装产物会到运行期才失败。属加固项，未在本轮引入额外标记机制。
  2. 门禁用 `gunzipSync` 回放，运行期用 `DecompressionStream`；对“尾随填充/多 member”的极端手工
     输入，门禁可能比运行时宽松（运行时仍 fail-closed）。
  3. gzip 头包含 zlib 的宿主 OS 字节，跨操作系统构建的 transport 字节不保证逐字节一致（同一 OS 内确定）。
  4. manifest 的 `?v=` 只带插件版本：同版本号重建后若命中旧的 HTTP 缓存，会以完整性错误 fail-closed，
     不会误用旧字节；正式发版应换版本号。
  5. 尚未在真实思源宿主/移动端/旧 Safari 验证 `DecompressionStream` 与静态文件服务对 `.bin` 的行为。
- **许可**：随包字体/WASM 的字节与许可文本不变；gzip 只是存储编码，解压后逐字节相同。

---

## 6. 回滚

```sh
TYPST_ASSET_STORAGE=raw npm run build:offline   # 旧布局（明文 fonts/ + wasm/）
npm run build:offline                           # 默认 packed
```

旧客户端无法读取 packed 包、新客户端可读 raw 包：**回滚只需用 raw 重建**，不存在数据迁移。

---

## 7. 复现

```sh
node --test tests/typst/asset-storage.test.mjs tests/typst/asset-transport.test.mjs \
  tests/typst/worker-client.test.mjs tests/typst/worker-runtime.test.mjs \
  tests/build/build-asset-storage.test.mjs tests/build/check-release.test.mjs
TYPST_OUTPUT_DIR=$PWD/tmp/packed/dist NODE_ENV=production npx vite build
node -e "import('./scripts/check-release.mjs').then(async m=>{const r=await m.validateRelease({root:'tmp/packed/dist',sourceRoot:process.cwd(),archivePath:'tmp/packed/package.zip'});console.log(r.ok,r.assets)})"
python3 tmp/verify-packed.py . tmp/packed/package.zip tmp/verify.json
```

`measure`/独立复核脚本只读资源与归档，不联网、不修改仓库。

---

## 8. 后续（P1/P2）

1. **Brotli P1：已实现**，见 [BROTLI-20261210](BROTLI-20261210.md)。实际安装 33,816,520 B、
   下载 28,790,366 B（相对 raw −28.70 MB / −45.9%），随包 208 KB WASM 解码器；解码比 gzip
   多约 0.23 s（Chromium）。
2. **P2 冷启动**：共享解码缓存（按 rawSha 一次解码，多 client 复用）+ 受限并发解码，
   目标把 +0.57 s 压到 ~0.3 s，并降低多 Worker 场景的峰值内存。
3. **WASM `-Oz` 对照**：必须先保持 wasm-bindgen 胶水配对与 ABI/诊断/渲染门禁；历史 WP05
   数据表明压缩后收益可能被 Brotli/ZIP 抵消，需实测而不外推。
