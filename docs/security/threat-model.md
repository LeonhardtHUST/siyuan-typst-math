# 威胁模型（E0-04.b）：siyuan-typst-plugin 运行时与供应链

> 状态快照：2026-11-15T17:27+08:00，HEAD `7082c6c`，插件 0.1.0（GPL-3.0-only）。本文件是 task-14 的产物，只做只读观察与记录。
> 证据等级：`implemented` = 在本次快照源码/脚本中已观察到的行为；`planned` = 计划中的控制，**不得当作已实现**。任务 ID 取自 `docs/ENGINEERING_MASTER_PLAN.md`；E0-04 尚未整体完成。
> 行号漂移：读取时 `src/index.ts` 仍由 task-29 编辑；task-29 已实现接线、task-36 独立 review PASS，但**无新 dist/部署**。函数名稳定、精确行号可能漂移。
> 修订（task-40）：定点修正锁文件口径（仅 `bun.lock` v1 被跟踪；`package-lock.json` 为被 `.gitignore` 忽略的本地残留、非权威；`quick-lru` 锁 7.2.0 / 实装 7.3.0 漂移）、宿主 CSP 与恶意事件执行未测声明、task-29/task-36 状态，以及 8 个 `dependencies` 含 2 个构建插件。其余内容未改。

## Worker 迁移后的控制变更（2026-11-16 晚，优先于下面两节）

证据：[worker-wiring-candidate.json](../engineering/evidence/WORKER-20261116/worker-wiring-candidate.json)，接口约定见 [worker-runtime-v1.md](../architecture/worker-runtime-v1.md)。

- **TM-03 渲染器 SVG 输出信任：部分缓解。** 生产路径固定 `renderSvg` 为 `body:true, defs:true, css:false, js:false`，主线程用 `svg-sanitizer.ts` 按窄静态策略重建后再挂载：解析前拒绝 `on*`、DTD 和 PI，丢弃 script、foreignObject、image、输入样式表，并做 ID 映射，新编译与缓存命中走同一条路径。严格 CSP（无 `unsafe-eval`）的回环 mock 烟测中，8 个节点的 shadow 内 script、foreignObject、image、on* 均为 0。这只证明窄静态几何策略生效，不是通用 SVG 或资源安全认证，也没有在真实 SiYuan 宿主中验证。
- **TM-06 VFS 路径：缓解范围扩大。** 编译在 Worker 内进行，每个任务的源写入 `/project/.jobs/job-N.typ`，并在 finally 中释放。非空用户 `resources` 一律报 unsupported，Worker 不提供宿主文件系统，也不允许包读取或字体下载。项目 VFS（E3-03）实现后需要重新评估。
- **TM-07 超时、终止与卡顿：大部分缓解。** 主线程已不再运行 Typst SDK。client 是 FIFO 单飞：初始化超时 180s，单任务超时 30s，取消宽限 10s，超时后硬终止 Worker；400 次后换池；队列上限 4096 条或 16MiB；过期请求经 AbortSignal 出队。浏览器内的硬超时、重建和换池尚未实测，内存预算也没有实现。
- **TM-09 私密源码进入日志：部分缓解，仍 open。** 诊断条数不超过 1000，单条不超过 4096 UTF-8 字节，总量不超过 4MiB，位置字段超长时拒绝而不截断。控制台仍会打印基础设施错误的 reason（`index.ts` 的 scan/registry 分支），日志脱敏和隐私开关留给 E1-05。
- **新增 TM-11 主线程与 Worker 消息边界：已实现控制。** 威胁是伪造或越界的协议消息、错误部署前缀，以及旧代 Worker 的迟到回包。两端都用 `worker-protocol.ts` 做严格 union 校验，检查实例、代数和 jobId，并执行 UTF-8、字节和资源预算。Worker URL、可信前缀和 bundled URL 三道闸口在 `worker-url.ts`、`worker-protocol.ts`、`worker-runtime.ts` 中保持一致：拒绝 `?`/`#`（包括空的）、凭据、编码、重复斜杠和点段。出站失败时以有界方式回退，fatal 只通知一次。这些都经过独立复审（任务板 task-1/3/6/9），但 Worker 与宿主之间的真实 CSP 尚未验证。

### 供应链（2026-11-17，E0-04）

- **TM-04 字体与 WASM 供应链：上游身份已核对。** 25 项锁内资产都与声明的上游逐字节一致：23 个字体用解析后的 commit（`typst-assets@ad8080d4…`、`typst-dev-assets@9879589f…`、`noto-cjk@f8d15753…`）下载比对；2 个 WASM 通过 npm tarball 的 `dist.integrity` 和 registry 发布签名校验。证据见 [upstream-identity.json](../engineering/evidence/E0-04/upstream-identity.json)。残余风险：v0.13.1 是可变的轻量 tag，不能证明历史上从未被移动；WASM 未从 Rust 源码复现构建；本地文件系统的 TOCTOU 仍然存在。
- **TM-05 包依赖与构建链：部分缓解。** 四个无引用的依赖已删除，quick-lru 锁与实装的漂移消失；`bun install --frozen-lockfile` 通过且锁文件不变；[sbom.json](../licenses/sbom.json) 列出全部 307 个锁条目；按 sourcemap 分析，实际进包的第三方 JS 只有 typst.ts 家族三个包和 `idb`，许可文本都已随附（`idb` 的 ISC 声明是这次补上的）。WASM 内编入的 Rust crate 已按 `cargo tree --locked` 清点（[wasm-crates.json](../licenses/wasm-crates.json)），Typst NOTICE 与各 crate 许可原文已随附。仍 open：没有 npm provenance 校验；unit CI 不安装依赖；WASM 未从源码复现构建；GitHub Actions 使用可变的大版本 tag（`@v4` 等），release job 有 `contents: write`；release 流程的 Bun 版本（1.3.2）与本地验证 frozen-lockfile 用的版本（1.4.4）不同。兼容性逐组件分析见 [compatibility-analysis.md](../licenses/compatibility-analysis.md)。

### 隐私与网络边界（当前产物）

- 主线程产物 `index.js` 发出的请求只有三类，全部同源：① 以 `new Worker(…, {type:"module"})` 加载 `/plugins/<name>/typst-worker.mjs`（`worker-service.ts`）；② `TypstWorkerClient` 从插件目录拉取 25 项锁内资产，每项校验 size 和 SHA-256；③ 宿主 API `loadData`/`saveData` 读写插件自己的 `settings.json`，经由思源内核的本地 HTTP 接口。没有遥测，没有远程上报，也不请求第三方域名。`src/api.ts` 中的 `fetch` 没有被任何模块导入，产物里不存在。
- Worker 只接收主线程转来的已验证资产副本；降级路径只能读取可信同源插件目录中锁清单列出的文件。SDK 胶水中的字体下载和 Node 加载器路径在运行时关闭（`assets:false`），严格 CSP 烟测中也没有触发。
- 插件只通过 `saveData("settings.json")` 写入自己的渲染档位，不写笔记内容。

### 资源体积预算

- 运行时资产锁：25 项，共 56,668,895 字节；`verify-assets.mjs` 限制单项不超过 64MiB、合计不超过 512MiB，下载时按声明总量流式限额。
- 候选产物（按锁对齐的 node_modules 构建）：`index.js` 97,490 B，`typst-worker.mjs` 208,096 B。ZIP 大小随随附法律文本变化，以 [E0-04 签收证据](../engineering/evidence/E0-04/) 中记录的最终候选为准。
- 发布检查的归档上限：压缩后不超过 64MiB，解压后不超过 128MiB（`scripts/check-release.mjs`）。
- 协议预算：source 256KiB、SVG 8MiB、PDF 32MiB、资源 512 项、单项 64MiB、合计 128MiB，见 `protocolLimits`。

## 当前控制变更（2026-11-16，覆盖下列历史快照中的已过期陈述）

下方 TM-01～TM-10 保留最初观察与攻击条件，不将其旧行号或“未实现”直接当作当前源码状态。以下变更已经实现并经任务板独立复审，证据见[离线候选检查点](../engineering/evidence/LAYOUT-20261116/offline-candidate.json)：

- **TM-01 / TM-02**：task-54/56 已将诊断改为有界安全文本 DOM、仅成功结果写 LRU、保留旧 SVG 时显式标记过期；诊断 HTML 注入与错误缓存这一具体路径已缓解。成功 SVG 仍未完整净化，不能把 UI 文本修复当作 TM-03 关闭。
- **TM-04**：task-59/64 已使用统一 SHA-256/size 锁、下载先校验后唯一临时文件+原子替换、流式限额与超时；Noto 使用固定 commit 且删除默认第三方代理。版本 tag 与本地快照仍不能证明所有上游来源；本地文件系统并发替换的 TOCTOU、验证器的非对抗边界仍保留。
- **TM-05**：task-62 的 build/build:offline 在 Vite 前强制资产验证及类型检查；候选构建与 ABI 实际通过。Bun 依赖锁重现及传递依赖清单未闭环，unit-only CI 仍不安装依赖或抓资产。
- **TM-06**：task-54/56 的 withTemporarySource 把 compile/render/query 与失败返回都纳入 finally 清理。此变更不证明 VFS 按文档隔离或恶意跨源读取已被阻止。
- **TM-07**：task-60/64 已有每节点请求去重、旧源码结果拒收与异常后重试；task-65/66/68 的字节缓存/串行租约已接线，并经 task-67/69/71 独立复审与本地真实候选渲染验证。完整订阅优先级、Worker、硬超时与真正进程销毁尚未交付，不能提前关闭风险。
- **TM-09**：诊断 UI 有条数和文本预算，位置字段超长拒绝；控制台异常日志脱敏与隐私开关仍未完成。
- **TM-10**：task-55/56 的根 GPL、Noto 通用 OFL 正文+实际版权，以及 task-58/61 的可取得 SDK Apache 原文已随附；候选 ZIP 的 8 份法律文本与源树 SHA-256 一致。SDK 原文的 CRLF 已用 `-text` 保护。两包仅 manifest 声明、传递 NOTICE/SBOM/完整发行合规仍不作通过声明。
- **类型基线**：task-53 已让字体缓存保留 fetch 的 ArrayBuffer，23 字体 Response 回读字节相等，全仓 tsc 退出码 0；下方历史 TS2345 记录不再表示当前错误。

## 0. 对旧 task-14 描述的纠正（历史观察）

原 task-14 描述称"字体许可文本未取证、标 unknown"，该表述对应 task-17/task-21 之前的状态，现纠正为：

- **22 个字体**（Libertinus 6 + NewCM 7 + DejaVu 4 + Inria 4 + Roboto 1）的许可声明已随包：`public/licenses/typst-assets/NOTICE`（OFL-1.1 第 4 行起、GUST-1.0 第 99 行起、Bitstream/Arev 第 136 行起）与 `public/licenses/typst-dev-assets/NOTICE`（OFL-1.1 第 54 行起含 Inria 第 72 行、Apache-2.0 第 165 行起含 Roboto）。这是**声明级**证据，不是法律结论。
- **Noto 1 个**：上游固定 commit `f8d157532fbfaeda587e826d4cd5b21a49186f7c` 的 `_manifest/spdx_2.2/manifest.spdx.json` 声明 OFL-1.1，SHA256 `2a2eae2628df83556c54018c41e20fa532c1b862c5256ae8b3f23feb918d12ca`，与本地 `fonts/NotoSerifCJKsc-Regular.otf` 完全一致（task-21）。
- 但 **Noto 全文随附仍 open**；且「包内字体来源完整性」≠「法律合规」。25 个资产中 24 个未上游认证（详见 `docs/licenses/third-party-inventory.json`）。

## 1. 资产与信任边界

| # | 资产 | 信任边界 | 备注 |
|---|---|---|---|
| A1 | 用户/笔记中的公式源码 | 不可信输入 → 插件 | 可经粘贴、同步、导入到达 |
| A2 | 文档头部标记与 `custom-*` 属性 | 宿主 DOM → 插件 | 决定是否接管渲染 |
| A3 | `src/index.ts` 渲染/缓存/VFS 代码 | 本仓代码 → 宿主主窗口 | 本轮只读快照 |
| A4 | 23 字体 + 2 WASM（`scripts/assets-lock.json`） | 构建期供应链 → 插件包 | 25/25 本地哈希通过 |
| A5 | 4 份许可文本 + `SOURCES.json` | 上游声明 → 随包文本 | 已按字节随附 |
| A6 | `scripts/fetch-assets.mjs` 下载链 | 构建机 → CDN/raw/代理 | 22 字体无哈希 |
| A7 | 宿主 DOM / `registerMathRenderer` / 事件总线 | 插件 ↔ 宿主（同源） | 跨 realm/权限见 E0-01 |
| A8 | SiYuan 内核写接口（未来 Agent） | 插件 → 工作区数据 | 当前未接线 |
| A9 | tsc/CI/构建与打包 | 构建机 → 发布包 | dist 仍为旧构建（task-29/36 后无新 dist/部署） |
| A10 | 控制台日志与诊断展示 | 插件 → devtools/日志 | 可能含源码片段 |

## 2. 威胁登记

**TM-01 诊断文本写入 `innerHTML`（注入）**
- 资产/边界：A1 → 诊断 → A7（同源主窗口）。
- 攻击条件：受害者在启用 Typst 的文档打开/粘贴构造过、且编译失败的公式（如含 `<img onerror=…>` 的源码），诊断 message 被原样拼接。
- 现有控制：`implemented`：错误串拼接后整体赋给 `shadowRoot.innerHTML`（`render_inline_once` / `render_block_once` 诊断分支，读取时约 `src/index.ts:650` / `542`）；源码观察未见转义、sanitizer 或插件自设 CSP。
- 残余风险：若宿主未拦截，同源事件处理器可能执行（可读工作区/调内核 API）；`innerHTML` 插入的 `<script>` 本身不执行，但 `onerror`/`onload` 等事件属性在真实宿主中是否执行**未实测**（本轮未运行构建/浏览器实验）；插件无自设 CSP 不等于宿主无 CSP/meta。
- 缓解：`planned` **E1-05**（诊断只经 `textContent`/安全 DOM）+ **E1-02**（错误不污染缓存），未实现。状态：open。

**TM-02 错误缓存污染与缓存身份**
- 资产/边界：A1 → LRU 渲染缓存（`quick-lru`，maxSize 1024，跨文档共享）。
- 攻击条件：瞬时失败（字体加载/换池）后错误 HTML 仍写入缓存（读取时 `lru_cache.set(render_key, …)`，块/行内约 `546`/`651`），修复后同源仍显示错误；缓存键在旧实现为 `djb2` 截断 16 字符（可构造碰撞），当前已改用含模式/版本/完整源码的 JSON tuple（`createRenderKey`，约 `58-72`、`476`/`582`）；task-29 已实现该接线、task-36 独立 review PASS，但**未产生新 dist/部署**、未在真实宿主运行，E1-02 整体仍 open。
- 现有控制：`implemented`：键含完整源码与渲染版本；**未实现**：错误/成功缓存分离、缓存长度/内存上限、按错误类型失效。
- 残余风险：陈旧错误长期驻留（本次快照可确认）；入口接线已复审，但完整上下文缓存/碰撞防护未验收。
- 缓解：`planned` **E1-02**（错误不污染成功缓存、碰撞防护，整体 open；task-29/36 仅覆盖入口接线）、**E1-05**，未实现。状态：open。

**TM-03 渲染器 SVG 输出信任**
- 资产/边界：A3 渲染器输出 → A7（`shadowRoot.innerHTML`）。
- 攻击条件：用户内容影响渲染器输出（未来预设/Universe 包/模板可产生 `image href`、`style`、事件属性），或渲染器/WASM 被供应链替换。
- 现有控制：`implemented`：SVG 直接 innerHTML（读取时约 `562`/`666` 行），仅对首个子元素 `style` 做字符串替换；源码观察未见 script/事件属性/外链/URL 审计、sanitizer 或插件自设 CSP；宿主 CSP/meta 是否存在、事件属性是否实际执行**未实测**。
- 残余风险：事件属性/远程引用在宿主未拦截时可能触发（未在真实宿主验证）；未来包能力放大攻击面。
- 缓解：`planned` **E1-05**（编译器 SVG 视为不可信）、**E1-04**（CSP/Worker 隔离），未实现。状态：open。

**TM-04 字体与 WASM 供应链**
- 资产/边界：A6 → A4 → 插件包。
- 攻击条件：22 字体无期望 size/hash（`scripts/fetch-assets.mjs:52-84,102-107`）；Noto 走可变 `main` 分支 + 第三方代理 `gh-proxy.com` 回退（`:87-95`）；3 个固定文件仅 MD5（`:36,42,93`）；先 `writeFile` 后 `verify`（`:148,151`）；tag `v0.13.1`→commit 未绑定（`SOURCES.json` unknown）。
- 现有控制：`implemented`：`scripts/verify-assets.mjs` 本地 SHA-256+size+路径/root/symlink 校验（本轮 `node scripts/verify-assets.mjs --json` exit 0，25/25）；预算 64 MiB/资产、512 MiB/合计为 **declared/pre-read**，无流式增长上限；Noto 有上游 SPDX 哈希匹配（仅此 1 个）。**未实现**：上游认证、签名、构建期强制校验（`package.json` build 不跑 `verify:assets`）。
- 残余风险：CDN/代理/上游分支被篡改即进入发布包；本地锁是"与本地快照一致"检查，**不是对抗性沙盒**，已知低危（TOCTOU、NTFS ADS 等）未修。
- 缓解：`planned` 建议 E0-04.x（固定 commit + 全量 SHA-256、先下临时再校验再落盘、去掉或门控代理）、**E3-08**，未实现。状态：open。

**TM-05 包依赖与构建/解压链**
- 资产/边界：npm registry → `node_modules` → `dist/index.js` → `package.zip`。
- 攻击条件：唯一被跟踪锁是 `bun.lock`（lockfileVersion 1），其中 `quick-lru@7.2.0`，而本地实装 7.3.0（caret 允许但偏离 committed lock）；`package-lock.json` 被 `.gitignore` 忽略、只是本地残留，**不是权威**；`dependencies` 8 项含 2 个构建插件（`vite-plugin-node-polyfills`、`vite-plugin-node-stdlib-browser`），非 8 个运行依赖；构建期执行 `fetch-assets`/`check-abi`；无 SBOM、无 npm provenance/签名校验；打包内容取决构建时 `public/` 状态。
- 现有控制：`implemented`：被跟踪的 `bun.lock` 固定解析 + `trustedDependencies` 限 `@parcel/watcher` + build 末 `check-abi`；**未实现**：SBOM、签名校验、build/CI 期 `verify:assets`；CI unit 不安装依赖（仅 `node --test`），依赖可复现性**未证明**。
- 残余风险：传递依赖投毒/许可缺失进入发布包；观察到的 `dist/`（旧构建）无 `licenses/`、不含根 GPL 文本，未重建验证。
- 缓解：`planned` **E6-02**（SBOM/NOTICE、许可随分发）、E0-04.x，未实现。状态：open。

**TM-06 VFS 路径与跨公式读取**
- 资产/边界：A1 → 编译器内存 VFS `/tmp/<name>.typ`。
- 攻击条件：文件名 `Math.random().toString(36)`（非加密随机）；`addSource` 后块路径/成功路径 `unmapShadow`，行内诊断分支（读取时约 `642-653`）直接 `return` 未 unmap；若 Typst `#read`/`#include` 可达同 VFS 其它临时源，一条公式可读另一条（跨文档）源码。
- 现有控制：`implemented`：随机名 + 无宿主文件系统/网络 provider（未配置 Universe）；**未实现**：VFS 白名单、按文档隔离、失败点统一释放。`#read` 是否可用**未验证**（本轮不执行编译）。
- 残余风险：同会话跨文档源码泄露（需预测临时名，概率低但未排除）；VFS 随错误累积。
- 缓解：`planned` E0-02 资源所有权/finally、**E1-05**（各失败点释放）、E3-03/E3-04（VFS/包），未实现。状态：open。

**TM-07 Worker OOM / 超时 / 终止**
- 资产/边界：A3 → WASM 编译/渲染，当前**无 Worker 产物**（vite 仅 CJS 单文件）。
- 攻击条件：超大/递归/病态源码或大批并发公式令同步编译长时间占用主线程；无 job 超时、无取消、无 generation；OOM/实例化失败仅 `ensure_wasm` catch 后重试；换池阈值 400。
- 现有控制：`implemented`：`Promise.allSettled` 隔离单节点失败、按需初始化（普通文档不下载 WASM）、换池串行化；**未实现**：Worker、超时/取消、背压、内存预算。
- 残余风险：界面卡死/内存膨胀（尚无数据丢失证据）；编辑/导出被饿死。
- 缓解：`planned` **E0-02** 契约（`jobTimeoutMs`、终止重建、generation）、**E1-03** 队列、**E1-04** Worker，未实现。状态：open。

**TM-08 Agent 确认写回与 CAS 未知**
- 资产/边界：未来 Agent API（A8）→ 宿主块写回；当前插件只改 DOM/属性，未见内核写调用（`fetch` 仅用于字体）。
- 攻击条件：一旦允许 Agent/自动化按 blockId+source 写回，而宿主条件更新/CAS 未证实，外部并发编辑可被静默覆盖；同源脚本也可经 `window.__typstRenderMode` 改档位并 `saveData`。
- 现有控制：`implemented`：当前无 Agent 写回 API、无网络写调用；`planned`：E0-02 要求 CAS 未证实必须 fail closed；**E4-05** 确认前零写入、源版本核对、读回验证。
- 残余风险：宿主 CAS 能力未知（契约 C-04）；一旦接线易覆盖/部分写入。
- 缓解：`planned` **E4-04**（只读 Agent API）、**E4-05**（确认写回+CAS），未实现。状态：open（前瞻）。

**TM-09 私密源码进入日志/诊断展示**
- 资产/边界：A1 → 诊断串 → A7 + A10。
- 攻击条件：错误消息可能含源码片段/路径；`console.log`/`warn` 打印 rejected reason；日志可落盘或经 devtools/远程诊断暴露；红字诊断对旁观者可见。
- 现有控制：`implemented`：错误主要写 DOM，未见源码写盘/网络上报；**未实现**：日志脱敏、诊断裁剪、隐私开关。
- 残余风险：私有笔记内容经错误文本/控制台泄漏。
- 缓解：`planned` **E1-05**（安全诊断与源位置，避免回显敏感内容），未实现。状态：open。

**TM-10 许可与归属随分发不足**
- 资产/边界：A4/A5 → 发布包。
- 攻击条件：Noto 全文未随附；24/25 资产未上游认证；观察到的 `dist/` 无 `licenses/` 且不含根 GPL 文本；dev/transitive 未枚举。
- 现有控制：`implemented`：4 份官方文本按字节随附并由 `tests/build/licenses.test.mjs` 断言；`SOURCES.json` 记录来源与未知；**未实现**：Noto 全文、WASM/依赖 NOTICE、SBOM、构建期校验。
- 残余风险：发布包缺少必需声明；不得宣称合规。
- 缓解：`planned` **E6-02**、E0-04 跟进（Noto 全文）；法律兼容性不在此下结论、也不要求无依据的律师签字。状态：open。

## 3. 已执行的只读验证（本任务）

| 命令 | exit | 结果 |
|---|---|---|
| `node -e "<hash 4 legal texts vs SOURCES.json>"` | 0 | 4 份文本 bytes/SHA-256 全部一致 |
| `node scripts/verify-assets.mjs --json` | 0 | checked 25 / passed 25 / failed 0，declaredTotal 56668895 |
| `node -e "<MD5 check of 3 pinned fetch targets>"` | 0 | 2 WASM + Noto 的 MD5 与 `fetch-assets.mjs` 钉值一致 |
| `node -e "<8 direct deps license metadata>"` | 0 | 8/8 manifest SPDX + 文本哈希已记录；2 个 @myriaddreamin 包无 LICENSE 文件 |
| `node -e "<package-lock counts>"` | 0 | 被忽略的本地残留 `package-lock.json` v3 共 420 条（264 dev / 156 prod）；仅本地观察，非权威 |
| `Select-String bun.lock 'quick-lru'` | 0 | 唯一被跟踪锁 `bun.lock` v1 钉 `quick-lru@7.2.0`；实装 7.3.0，偏离 committed lock |

## 4. 未决边界与复核条件

- **Noto 全文**、24 资产上游认证、`fetch-assets` 硬化、build 期校验、SBOM/许可随分发、Typst Mate 归属核对均为 open（见 inventory `remainingObligations`）。E0-04 不能因本文件完成而标记 completed。
- `verify-assets.mjs` 的读取预算/TOCTOU/ADS 等独立 review 低危问题**未修**；不得据此宣称对抗性沙盒或上游认证。
- 整仓 tsc 既有基线错误（`src/index.ts` TS2345，task-21 记录约 75 行；task-29 已实现、task-36 review PASS 但未构建部署）仍在，不属本任务修复范围。
- 本快照未执行编译/ABI/构建/安装/联网，因此 `#read` 可用性、真实 SVG 输出形态、重建后 dist 内容均未验证。
- 复核触发：`src/index.ts` 合并后行号/行为可能变化；E1-02/E1-05 落地后需重测 TM-01/02/03/09；资产脚本或 `public/licenses/` 变更后需重跑本文件 §3 与 inventory 校验。
