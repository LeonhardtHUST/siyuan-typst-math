# ADR-012：静态资产源（`assets.source: direct | jsdelivr`）

**Status：Proposed。** 本 ADR 只做架构决策，不改代码。结论是**只允许“静态数据资产 CDN、Worker 仍同源”的最小范围**，默认 `direct`；未通过文末真机门禁前，不得对外宣称 CDN 可用。证据分级：**[代码]** = 仓库代码/配置可直接证实；**[实测]** = 2026-12-09 本机可复现观测（npm registry、jsDelivr HTTP、headless Chrome 158）；**[规范]** = WHATWG/MDN 规范或浏览器实现推断；**[未验证]** = 无证据，必须真机验证或保持默认。

## 1. Context（现状事实）

1. **资产实际由主线程 fetch，Worker 只收字节并复验。** `TypstWorkerClient.initialize()` 用 `fetch(new URL(asset.path, assetBaseUrl))` 逐项拉取 25 个锁资产，校验 size+SHA-256 后把字节放进 `initialize` 消息（[worker-client.ts:427-464](../../src/typst/worker-client.ts#L427-L464)）；Worker 侧 `verifyPinnedBootstrapAssets` 对收到的字节再次比对 size/摘要（[worker-runtime.ts:325-336](../../src/typst/worker-runtime.ts#L325-L336)）。Worker 自身的 fetch 分支只在 `assets` 缺省时启用，生产不走（[worker-runtime.ts:337-347](../../src/typst/worker-runtime.ts#L337-L347)）。**[代码]**
2. **`assetBaseUrl` 是一条同源信任链，不是可任意替换的下载前缀。** 取值链：`index.ts` 由站点相对前缀解析（[index.ts:494-505](../../src/index.ts#L494-L505)）→ `resolveDeployment`（[worker-service.ts:189-230](../../src/typst/worker-service.ts#L189-L230)）→ client trust 与 `initialize` 消息（[worker-client.ts:171-176](../../src/typst/worker-client.ts#L171-L176)、[worker-client.ts:455-463](../../src/typst/worker-client.ts#L455-L463)）→ Worker runtime 要求绝对、无凭据、origin 等于 `trustedOrigin` 且 path 以 `/plugins/<name>/` 结尾（[worker-runtime.ts:137-150](../../src/typst/worker-runtime.ts#L137-L150)）；协议还要求 `initialize.assetBaseUrl === trust.baseUrl`（[worker-protocol.ts:807-836](../../src/typst/worker-protocol.ts#L807-L836)，trustedOptions 拒绝非 same-origin 部署 URL：[worker-protocol.ts:487-516](../../src/typst/worker-protocol.ts#L487-L516)）。**[代码]**
3. **Worker 脚本必须同源。** Worker URL = `${assetBase}typst-worker.mjs`，且强制 `/plugins/<name>/` 后缀（[worker-url.ts:68-79](../../src/typst/worker-url.ts#L68-L79)）；`new Worker(workerUrl, {type:"module"})`（[worker-service.ts:177-187](../../src/typst/worker-service.ts#L177-L187)）；构建为单文件 ES module（[vite.config.ts:99-108](../../vite.config.ts#L99-L108)）。Worker 用自身脚本 URL 推导 assetBase 并要求同 origin（[worker-entry.ts:13-34](../../src/typst/worker-entry.ts#L13-L34)）。**[代码]**
4. **完整性锚已内置。** 25 个资产的 path/size/sha256 编进 bundle（[runtime-assets.ts:1-17](../../src/typst/runtime-assets.ts#L1-L17)、[assets-lock.json](../../scripts/assets-lock.json)）；主线程与 Worker 双重校验；引擎身份含 compiler/renderer/font/lock 摘要并双向比对（[runtime-assets.ts:45-68](../../src/typst/runtime-assets.ts#L45-L68)、[worker-runtime.ts:478-507](../../src/typst/worker-runtime.ts#L478-L507)、[worker-client.ts:477-479](../../src/typst/worker-client.ts#L477-L479)）。总资产 56,614,470 B，其中 Noto CJK 24.5 MB、编译器 WASM 21.7 MB。**[代码]**
5. **GitHub 仓库不含这些资产。** `public/wasm/`、`public/fonts/` 被 gitignore（[.gitignore:15-17](../../.gitignore#L15-L17)），`git ls-files public` 无字体/WASM；`public/font-manifest.json`、`font-coverage.json` 入库。**[代码]**
6. **npm 包含这些资产。** 发布 staging 白名单强制 `fonts/`、`wasm/`、`licenses/` 与根 JSON（[npm-stage.mjs:28-41](../../scripts/publication/npm-stage.mjs#L28-L41)、[npm-stage.mjs:83-84](../../scripts/publication/npm-stage.mjs#L83-L84)、[npm-stage.mjs:332-349](../../scripts/publication/npm-stage.mjs#L332-L349)）；`package.json`/`plugin.json` 版本同为 0.1.4（[package.json:2-3](../../package.json#L2-L3)）。**[代码]**
7. **构建期已经依赖 jsDelivr，但那是开发者侧。** `scripts/asset-sources.mjs` 用 jsDelivr 作为下载源（[asset-sources.mjs:43-57](../../scripts/asset-sources.mjs#L43-L57)），`fetch-assets.mjs` 禁止重定向并在写盘前校验 size/SHA-256（[fetch-assets.mjs:184-191](../../scripts/fetch-assets.mjs#L184-L191)）；这与**用户运行时**取资产是两件事。**[代码]**
8. **设置项已存在但未接线。** `assets.source` 已在设置模块解析/持久化/渲染（[asset-settings.ts:9-23](../../src/features/settings/asset-settings.ts#L9-L23)、[asset-settings.ts:95-140](../../src/features/settings/asset-settings.ts#L95-L140)、[index.ts:1478-1481](../../src/index.ts#L1478-L1481)、[index.ts:1515](../../src/index.ts#L1515)、[index.ts:2664](../../src/index.ts#L2664)）；当前对渲染**没有消费者**。**[代码]**
9. **真实宿主 CSP 未知。** 仓库只在自带 loopback 夹具上实测过严格策略（`worker-src 'self'`、`connect-src 'self'`、`font-src 'self'`）：[legacy-sdk-csp.md:85](../../docs/compatibility/legacy-sdk-csp.md#L85)、审计 [HOST-SECURITY-AUDIT.md:96-108](../../docs/engineering/OPT/audit/HOST-SECURITY-AUDIT.md#L96-L108)；证据自身标注 `notCovered` 含“真实 SiYuan 的 CSP/Electron/移动端”（[strict-csp-current-artifact.json](../../docs/engineering/evidence/E1-04/strict-csp-current-artifact.json)），审计 U-03 列为 unknown（[HOST-SECURITY-AUDIT.md:337](../../docs/engineering/OPT/audit/HOST-SECURITY-AUDIT.md#L337)、[threat-model.md:16](../../docs/security/threat-model.md#L16)）。**[未验证]**

### 1.1 jsDelivr 服务能力（本次实测，非猜测）

- 包名/版本：`siyuan-typst-math@0.1.4`；npm registry 记录发布于 2026-12-08T02:00:37Z，`fileCount=74`、`unpackedSize=62,295,070`、带 provenance attestations。**[实测]**
- URL 形态：`https://cdn.jsdelivr.net/npm/siyuan-typst-math@0.1.4/<path>`（如 `wasm/typst_ts_web_compiler_bg.wasm`、`fonts/NotoSerifCJKsc-Regular.otf`）。jsDelivr flat API 显示 74 个文件，含 `fonts/`、`wasm/`、`vendor/typlet-mathml.js`、`font-manifest.json`。**[实测]**
- 响应：`200`、`content-type: application/wasm|font/otf`、`access-control-allow-origin: *`、`cross-origin-resource-policy: cross-origin`、`cache-control: immutable`、**无重定向**。**[实测]**
- 内容一致性：25 个锁资产全部下载并计算 SHA-256，与 `assets-lock.json` **逐字节一致**（含 21.7 MB 编译器 WASM 与 24.5 MB Noto）。**[实测]**
- 版本解析：不带版本或 `@^0.1.0` 的 URL 也返回 200（`x-jsd-version: 0.1.4`），即**CDN 不会用 404/跳转帮你拒绝范围版本**，精确钉版本只能由客户端强制。**[实测]**
- jsDelivr 自述：包 >150 MB 或单文件 >20 MB（GitHub 情形）默认不支持；本次 npm 24.5 MB 单文件实际可服务。[jsDelivr README](https://raw.githubusercontent.com/jsdelivr/jsdelivr/master/README.md) **[实测+外部声明]**
- GitHub 模式不可用：`cdn.jsdelivr.net/gh/<repo>@<ver>/...` 只能服务 git 内文件，而字体/WASM 不在仓库（见 1.5）。**[代码+实测推断]**

## 2. Decision

1. **D1（范围）**：CDN 只允许服务 `scripts/assets-lock.json` 内的 25 个静态资产（字体 + 2 个 WASM）。`font-manifest.json`、`font-coverage.json`、`vendor/typlet-mathml.js`、Universe 包、用户字体**保持 direct/本地路径**，不进入本轮 CDN 范围。
2. **D2（Worker 不跨源）**：`typst-worker.mjs` 与 `assetBaseUrl` 信任链**保持同源 direct**。协议字段、`worker-url.ts`、`worker-runtime.ts` 的同源校验一律不放宽；不新增 CDN worker、blob worker、wrapper worker。
3. **D3（信任锚）**：CDN 内容一律以 bundle 内 `assets-lock.json` 的 size+SHA-256 为唯一判据；CDN 返回的清单/版本号不参与信任。主线程校验后仍把字节下发，Worker 二次校验不变。
4. **D4（固定源+精确版本）**：只允许 `https://cdn.jsdelivr.net/npm/siyuan-typst-math@<plugin.json version>/`；版本必须严格 `X.Y.Z` 且等于运行中插件版本；拒绝 `latest`、范围、空白/百分号/凭据/query/fragment/`//`/`.`/`..`、http、非 jsDelivr origin；`redirect:"error"`、`credentials:"same-origin"`（跨源不发送 cookie）、`mode:"cors"`（默认），不得用 `no-cors`（不透明响应无法校验）。**[实测：no-cors 得到 `type:"opaque"`、`status:0`]**
5. **D5（fail-closed 回退）**：CDN 任一失败（网络/CORS/CSP/HTTP/digest 不符/URL 非法）→ 本会话剩余资产立即改用 direct 重新获取；已通过摘要校验的字节可复用（内容寻址安全）；**不重建 Worker**（失败发生在 `initialize` 消息发送前）；绝不因 CDN 失败把渲染降级成 KaTeX。
6. **D6（默认与文案）**：默认 `direct`；`jsdelivr` 仅作为实验选项，设置页必须写明“未在真实宿主验证，可能被 CSP/CORS 拒绝；失败会自动回退服务器”；未过 §7 门禁前，发布说明/README 不得写“CDN 可用”。
7. **D7（发布 lockstep）**：CDN 可用性依赖 npm 先发布与插件同版本、且资产与锁一致的包；发布流程必须增加一致性门禁（建议 `scripts/verify-cdn-assets.mjs`，按 §6）。npm 版本落后/不一致时 CDN 自动不可用并回退 direct（可用性损失，不是安全问题）。

## 3. Options Considered

| 选项 | 结论 | 理由（证据） |
| --- | --- | --- |
| A. 仅静态数据资产走 CDN，Worker/协议不变，失败回退（本 ADR 采纳） | **采纳** | 25 个资产已被 `assets-lock` 逐字节钉住；CDN 内容实际匹配；只改主线程 fetch URL，不动协议/Worker；失败回退 direct 可测 |
| B. Worker 脚本直接从 CDN 加载 | **否决** | 规范/实现均禁止：Worker 脚本 URL 必须 same-origin（MDN 明确“must be same-origin…cross-origin worker 需中间 same-origin worker 或 blob”）；Chrome 158 实测 `new Worker(https://cdn.jsdelivr.net/...)`（module 与 classic）均抛 `SecurityError`；且 CSP `worker-src 'self'` 会拦 |
| C. 同源 wrapper/blob 动态 import CDN worker | **本轮否决（可作未来研究）** | 浏览器实验：同源 module worker 内 `import()` CDN 模块**可加载执行**（仅在我们的 assetBase 校验处失败），但 worker 的 `location` 变成 wrapper/blob，`deploymentAssetBase` 失效（blob 实测抛 `Invalid URL`）；要放行就得让协议信任第二个 origin（改动 [worker-protocol.ts:487-516](../../src/typst/worker-protocol.ts#L487-L516)、[worker-runtime.ts:137-150](../../src/typst/worker-runtime.ts#L137-L150)），风险与验证面远大于收益；真实宿主对 worker 响应的 CSP 也未知 |
| D. jsDelivr GitHub 模式（`/gh/`） | **否决** | 字体/WASM 被 gitignore，不在仓库；GitHub 模式无文件可取 |
| E. 第三方上游 CDN（`@myriaddreamin/*`、`typst/typst-assets`） | **否决** | 编译器 WASM 是本仓库的 warning backport 重建，不是 npm 原件（[ARCHITECTURE-FREEZE.md:26](../../docs/engineering/OPT/ARCHITECTURE-FREEZE.md#L26)、[asset-sources.mjs:43-46](../../scripts/asset-sources.mjs#L43-L46)），摘要必不匹配；引入多个第三源只增加信任面 |
| F. 继续不接线（只保留 direct / 隐藏设置） | **备选** | 若本轮不派实现，设置页应把 `jsdelivr` 标为“未实现/实验”或暂时禁用，避免用户以为已生效；这是当前代码的实际状态 |

## 4. Trust & Integrity Model

- **锚点**：编译进 bundle 的 `assets-lock.json`（size+sha256），不读取 CDN 清单。**[代码]**
- **双端校验**：主线程 size+摘要（[worker-client.ts:431-453](../../src/typst/worker-client.ts#L431-L453)）→ Worker 复验（[worker-runtime.ts:333-334](../../src/typst/worker-runtime.ts#L333-L334)）→ 引擎身份摘要比对（[runtime-assets.ts:45-68](../../src/typst/runtime-assets.ts#L45-L68)）。CDN 投毒只能造成拒绝/回退，不能造成错误字节被执行。**[代码+规范推断：SHA-256 二次原像不可行]**
- **重定向**：`redirect:"error"`，且当前 jsDelivr 精确版本 URL 实测 200 无跳转；万一将来跳转，失败回退而不是跟随到未知源。**[代码+实测]**
- **凭据/隐私**：`credentials:"same-origin"` 跨源不发送 cookie；建议再加 `referrerPolicy:"no-referrer"`（默认只发 origin）。字体/WASM 请求会暴露用户 IP、时间与“在用该插件”，不泄露笔记内容；必须在设置说明中披露，默认 direct。**[代码+规范推断]**
- **混合内容**：CDN 只允许 https；SiYuan 桌面通常是 `http://127.0.0.1`（potentially trustworthy，WebCrypto 可用），从 http 页面取 https 不是混合内容；`http://<lan-ip>` 非安全上下文时 WebCrypto 不可用，现状已回退 KaTeX（[runtime-assets.ts:19-36](../../src/typst/runtime-assets.ts#L19-L36)、[README.en.md:47](../../README.en.md#L47)），CDN 模式必须同样 fail-closed 到 direct/KaTeX，不得绕过摘要校验。**[代码+规范推断]**
- **SRI**：HTML `integrity` 属性不适用于 `fetch()` 加载路径；Fetch 的 `RequestInit.integrity` 在 Chrome 158 实测可用（正确摘要 200、错误摘要 `TypeError`），但**与内置 SHA-256 逐文件锁重复**，且跨 Electron/浏览器版本支持未验证。结论：SRI 不能替代内锁，也非必需，本轮不引入。**[实测+未验证]**

## 5. Worker / CORS / CSP Analysis

- **Worker 加载**：同源真实 URL（非 blob）；module worker；产物单文件无运行时 import（[vite.config.ts:99-108](../../vite.config.ts#L99-L108)）。**[代码]**
- **跨源 Worker（规范+实现）**：Worker 构造脚本必须 same-origin（或 `blob:`/`data:`），跨源模块仅能在 worker **内部**按 CORS import。Chrome 158 实测两种 type 均 `SecurityError`。=> 选项 B 不可行。**[规范+实测]**
- **CSP**：`fetch` 受 `connect-src` 约束；严格夹具策略下 CDN fetch 被拦，Chrome 记录 `securitypolicyviolation`（`directive: connect-src`、`disposition: enforce`、`blockedURI` 精确到资产 URL），JS 侧只看到 `TypeError: Failed to fetch`。=> 回退必须按“任何异常”触发，不能依赖错误码区分 CSP/CORS/网络；主线程可监听 violation 只为日志/UI 归类。`worker-src 'self'` 也会拦 `blob:` worker（实测 violation `worker-src / blob`）。**[实测]**
- **真实宿主 CSP 未知**：内核是否发 CSP 头、Electron 桌面壳策略、worker 响应是否带 CSP，均无证据（[HOST-SECURITY-AUDIT.md:102](../../docs/engineering/OPT/audit/HOST-SECURITY-AUDIT.md#L102)、U-03）。因此“CDN 会被宿主允许”**不能假设**，只能靠回退兜底并可观测。**[未验证]**
- **Worker 在生产中不联网**：所有资产以已验证字节下发（[threat-model.md:26](../../docs/security/threat-model.md#L26)）；CDN 改造不改变 Worker 的网络面。**[代码]**

## 6. Failure & Fallback（实现要点）

在 `TypstWorkerClient.initialize()`（[worker-client.ts:427-464](../../src/typst/worker-client.ts#L427-L464)）内部做来源选择与回退：

1. 若 `assets.source=jsdelivr` 且 `asset-source.ts` 解析出合法 CDN base：逐项从 CDN 取；每项仍按 lock 校验 size+SHA-256。
2. 任一项失败：记录一次 `{reason: network|csp-or-cors|http-status|digest|invalid-url}`（尽量从 `securitypolicyviolation` 与 HTTP 状态归类，其余归为 generic），把该会话 `activeBase` 切回 direct；已通过校验的资产复用，其余从 direct 取。已在途的字节只保留校验通过者，失败响应立即丢弃并 `cache` 不写入。
3. 全部成功后才发送 `initialize`（`assetBaseUrl` 仍是 direct 同源值）；Worker 侧不使用 CDN URL，协议不变。**无需重建 Worker**。
4. 回退后保持直连直到页面重载/新会话；设置变更要求重载（现有 UI 文案已如此，[asset-settings.ts:128-130](../../src/features/settings/asset-settings.ts#L128-L130)）。`byteCache` 只缓存放行字节（[worker-client.ts:434-448](../../src/typst/worker-client.ts#L434-L448)），天然满足“内容寻址可复用”。
5. 现状若不实现该回退：`initialize` 抛错 → `initialization-failed` → 基础设施错误 → 宿主 KaTeX 回退，等于“CDN 被 CSP 拦就失去 Typst”。这正是必须由资产层而非错误呈现层兜底的原因。**[代码]**
6. UI：设置页展示一次“已回退服务器”状态；默认 direct 下不发起任何 CDN 请求。

## 7. Host Verification Gates（真机必须验证，缺一不可）

1. 真机（stock Linux Electron + patched Web）抓文档响应头与 `securitypolicyviolation`，记录实际 `connect-src`/`worker-src`/`font-src`（或确认无 CSP）。
2. 默认 direct：确认零第三方请求；首次公式仍 25 次同源资产请求且摘要通过。
3. CDN 模式成功：25 次 jsDelivr 请求均 200、无 cookie/无跳转、摘要通过、Worker 正常 ready。
4. CSP 拦截：同 #1 策略下 CDN fetch 被拦时，**自动回退 direct 并成功渲染 Typst**（不是 KaTeX），一次提示、本会话不再重试 CDN。
5. 网络失败/代理/DNS 不可达：回退 direct 成功；断网+CDN 模式下行为可解释。
6. 摘要不符模拟（本地代理返回篡改字节）：拒绝、回退 direct、错误字节绝不进 Worker。
7. 未发布版本/404：回退 direct；开发构建不弹错误。
8. 反向代理前缀（`siyuan-typst-plugin-asset-prefix`）下：Worker/回退路径仍用带前缀的同源 base。
9. `http://<lan-ip>` 非安全上下文与桌面客户端分别取证。
10. 设置切换→重载→切回；缓存命中/失效不产生旧字节。（另：中国网络到 jsDelivr 的可达性、Electron/移动端差异均须实测，不能由本机结论外推。）

## 8. Implementation Plan（若 lead 派 WP-E2，仅此边界）

- 新增 `src/typst/asset-source.ts`：`AssetSource` 类型、`resolveAssetFetchBase(source, directBase, pluginVersion)`（严格校验见 D4）、失败原因分类；**不 import UI 模块**。
- `src/typst/runtime-assets.ts`：导出 `runtimePluginVersion = pluginManifest.version`，作为唯一版本来源。
- `src/typst/worker-client.ts`：新增 `assetSource?: "direct"|"jsdelivr"` 与可选 `onAssetSourceFallback` 选项；`initialize` 内实现 §6；协议消息与 Worker 行为不变。
- `src/typst/worker-service.ts`：透传上述选项（[worker-service.ts:474-502](../../src/typst/worker-service.ts#L474-L502)）。
- `src/index.ts`（lead 单写）：把 `asset_settings.source` 接进 `compile_options`；回退时用现有提示机制提示一次；切换仍要求重载。
- `src/features/settings/asset-settings.ts`：文案改为“未验证、失败会自动回退”；未过门禁时保持默认 direct。
- 测试：`tests/typst/asset-source.test.mjs`（URL 精确性/拒绝 latest、范围、非 jsDelivr、http、`..`、版本不符）；扩展 `tests/typst/worker-client.test.mjs`（CDN 成功、首项失败回退、digest 不符回退、单次回退事件、无 Worker 重建、初始化消息 assetBaseUrl 仍同源；现有注入点 `fetcher/digest` 已具备，[worker-client.test.mjs:388-397](../../tests/typst/worker-client.test.mjs#L388-L397)）。
- 发布门禁（建议）：`scripts/verify-cdn-assets.mjs`——输入 `plugin.json` 版本，从 jsDelivr 拉 25 个锁资产比对 size/SHA-256，失败则阻止“宣称 CDN 可用”的发布；可挂到 `scripts/publication/*` 流程。
- **不做**：不改 `worker-url.ts`/`worker-protocol.ts`/`worker-runtime.ts` 的同源校验；不改 `assetBaseUrl` 语义；不扩大 §2-D1 范围。

## 9. Consequences / Risks

- **收益**：CDN 命中时把 56.6 MB 首次资产传输从思源服务器卸载到 jsDelivr，并利用 immutable 缓存；对默认 direct 用户零行为变化。
- **可用性**：jsDelivr 在中国大陆/企业代理/离线环境可能不可达；回退保证可用，但用户看不到收益；npm 发布滞后时同样回退。
- **隐私**：opt-in 后第三方可见使用时间/IP/字体集合；已文档化 + 默认 direct + 不发送 cookie。
- **安全**：内容投毒被内置 SHA-256 阻断；新增风险主要是“放松 CSP 的诱惑”——本 ADR 明确**不要求宿主放宽 CSP**（不放宽也一样回退可用）。
- **维护**：版本/npm/锁三者需 lockstep；发布门禁与回退测试是长期成本；若将来要 CDN Worker，需另立 ADR（协议信任第二 origin + 宿主 CSP 证据）。

## 给 lead 的建议

**可以派 WP-E2，但按 §8 最小范围**：只做“25 个锁资产的主线程 CDN fetch + 内置摘要校验 + 单次 fail-closed 回退 direct”，Worker/协议/设置结构不变；默认 `direct`，UI 保留 `jsdelivr` 但标注“实验性、未在真实宿主验证、失败自动回退服务器”。**不要**派 CDN Worker/blob wrapper/wrapper worker 实现（规范直接禁止或需协议级重设计）。若本轮排期紧张，备选是按选项 F 先禁用/标注该选项，把 CDN 留到真机门禁具备后；绝不能在没有 §7 证据时宣称 CDN 可用。证据上，jsDelivr 的 0.1.4 内容已逐字节验证与内锁一致（25/25），跨源 `fetch`、失败回退、CSP 拦截在 Chrome 158 夹具上均已实证；**唯一阻塞“宣称可用”的是真实 SiYuan/Electron 宿主 CSP 与网络可达性**。
