# 编译服务与宿主契约（E0-02）

> **性质**：契约与设计文档，**不含任何实现**。本轮未运行 SiYuan、未构建、未联网；Context7 未连接，
> 因此**未**核对外部在线文档，只读已安装 `typst.ts@0.6.1-rc3` 的 `.d.mts` 与本仓入口源码。
> 等级沿用 E0-01：`observed_source`（直读源码/类型定义）、`source_inferred`（按代码语义推断，未运行）、
> `design`（本文件新提契约，**当前代码中不存在**，含所有新字段/消息/数值）、`unknown`（无证据）。
> 基线：[engineering-baseline-2026-11-15.md](../compatibility/engineering-baseline-2026-11-15.md)；插件 HEAD `7082c6c`。

## 1. 已核验 API 事实（`typst.ts` 0.6.1-rc3，`observed_source`）

| 事实 | 内容 | 证据 |
| --- | --- | --- |
| `CompileFormat` | `'vector' \| 'pdf'` | `compiler.d.mts:7` |
| `DiagnosticsFormat` | `'none' \| 'unix' \| 'full'`；`full` 额外含 trace | `compiler.d.mts:34` |
| `DiagnosticMessage` | `{package, path, severity, range, message}`；**`range` 是字符串**（如 `2:9-3:15`），无结构化行/列/字节 | `compiler.d.mts:11-17` |
| `CompileResult` | `{ result: Uint8Array, diagnostics?: DiagnosticsData[D][] }`——d.ts 声明为**数组** | `compiler.d.mts:117-120` |
| `compile()` | 必填 `mainFilePath`；可选 `format`/`diagnostics`/`inputs` | `compiler.d.mts:40-55,148-150` |
| `inputs` | `Record<string,string>`；d.ts 明写「并发使用编译器时必须显式传 `inputs`」，`undefined` 会**复用上次值** | `compiler.d.mts:45-54` |
| `addSource(path, source)` | 同步，源码仅 `string`，无二进制 | `compiler.d.mts:168` |
| `mapShadow(path, Uint8Array)` | 二进制 VFS 映射（字体/附件/包桥接的唯一现成入口候选） | `compiler.d.mts:175` |
| `unmapShadow(path)` / `reset()` / `getAst()` | 同步清理 / 异步重置 / AST 字符串 | `compiler.d.mts:180,107,141,161` |
| `query(QueryOptions)` | 继承 `CompileOptionsCommon`，返回 `Promise<any>`，**结果无类型** | `compiler.d.mts:89,204,242` |
| `renderSvg({renderSession})` | `Promise<string>` | `renderer.d.mts:82,188` |
| `manipulateData(opts)` | **同步 `void`**，`action:'reset'` 装载 vector | `renderer.d.mts:94,241` |
| `runWithSession(fn)` | 会话作用域封装（无自动重试语义） | `renderer.d.mts:301-302` |
| `retrievePagesInfoFromSession` | `PageInfo[] = {width,height}`，**单位 pt** | `renderer.d.mts:151`；`internal.types.d.mts:5-11` |

## 2. 现存实现事实与风险（`observed_source` / `source_inferred`）

| 事实 | 证据 | 风险 |
| --- | --- | --- |
| 单一共享 `context.{compiler,renderer}`，所有渲染共用 | `src/index.ts:52-55` | shadow map / `inputs` / session 被并发共享 |
| 每次渲染 `dest=/tmp/<rand>.typ`：`addSource→compile→(query)→runWithSession+manipulateData+renderSvg→unmapShadow` | `src/index.ts:466-470,489-502,589-593` | 无租约；错误分支手工 `unmapShadow`（`:486,:649`），中途抛出即泄漏临时 source |
| `scan_element` 对全部行内+块一次性 `Promise.allSettled` | `src/index.ts:676-687,768-772` | **无背压**，整篇数百公式并发打同一实例 |
| 换池 `SWAP_THRESHOLD=400` + `swap_in_flight` 串行 | `src/index.ts:166-195` | 只串行换池本身，不保证在途任务持有旧实例租约 |
| 行内基线：`query('<label>')` 后 `value.slice(0,-2)` 再用 `defaultEm=11` 换算 | `src/index.ts:637-647` | 字符串裁剪、无单位；模板 `text(size:13pt)`（`:455-461`）与 11 不一致 → 高度/基线偏差候选 |
| 块级仅用 SVG `data-width/data-height` | `src/index.ts:506-517` | 与 `PageInfo`（pt）无交叉校验 |
| 缓存 `QuickLRU` 仅 1024 **条**，值为整段 SVG 字符串 | `src/index.ts:50,487,518` | **无字节上限**，大 SVG 可挤爆内存 |
| 内容键 `SimpleHash.djb2` 32 位，十进制 `.toString().slice(0,16)` 不增加熵，只覆盖源码字符串 | `src/index.ts:536-538`；`src/hash.ts:26-49` | **弱哈希**且不含预设/字号/输出选项，不可独立证明等价 |
| DOM 完成标记 `data-render-typst` = 该哈希 | `src/index.ts:435-438,545` | 失败/旧任务可能残留“已渲染”标记 |
| 编译失败把诊断拼字符串写 `innerHTML`，并**写入成功 LRU** | `src/index.ts:475-488,598-608` | 失败污染成功缓存；字符串拼 HTML |
| registry 适配：`canRender` 同步、`render` 返回 boolean、失败 `removeAttribute` + 3s 重试 | `src/index.ts:807-852` | 契约来自补丁文本，无运行验证 |
| 未接管节点 CSS `color: transparent` | `src/index.ts:916-923` | 失败时公式不可见 |
| 打包 `formats:['cjs']` + `inlineDynamicImports:true`，external `siyuan`,`process` | `vite.config.ts:63-104` | 当前**无**独立 ESM Worker 产物 |
| 宿主写回 API 存在：`updateBlock`/`getBlockKramdown`/`setBlockAttrs` | `src/api.ts:213,265,300` | 仅证明 API 存在，**不证明**条件更新/CAS |

## 3. 有版本消息协议（`design`）

`protocolVersion: 1`，全部消息为 discriminated union；未知 `kind`/版本必须回 `infrastructure-error(code="protocol-mismatch")` 并拒绝执行。

```ts
type MsgMainToWorker =
  | { protocolVersion: 1; kind: "initialize"; workerInstanceId: string; engine: EngineIdentity; budgets: Budgets }
  | { protocolVersion: 1; kind: "compile"; job: CompileJob }
  | { protocolVersion: 1; kind: "cancel"; jobId: JobId; deadlineMs: number }
  | { protocolVersion: 1; kind: "dispose"; workerInstanceId: string };

type MsgWorkerToMain =
  | { protocolVersion: 1; kind: "ready"; workerInstanceId: string; engine: EngineIdentity }
  | { protocolVersion: 1; kind: "result"; jobId: JobId; outcome: Outcome }
  | { protocolVersion: 1; kind: "progress"; jobId: JobId; phase: "queued"|"compiling"|"rendering" };

type Artifact =
  | { format: "svg"; pages: SvgPage[] }
  | { format: "pdf"; mediaType: "application/pdf"; bytes: Uint8Array; pageCount: number | null };
type Outcome =
  | { type: "success"; artifact: Artifact; diagnostics: Diag[]; timings: Timings; cache: CacheInfo }
  | { type: "compile-error"; diagnostics: Diag[]; lastGood?: Artifact }
  | { type: "infrastructure-error"; code: InfraCode; detail: string }
  | { type: "cancelled"; reason: "consumer"|"superseded"|"worker-restart"; settledBy: string }
  | { type: "superseded"; byRevision: number };
```

四种身份**彼此独立、不得互代**：`jobId`（每次执行/重试新 id）、`consumerId`（视图/导出会话）、
`revision`（同一 consumer 单调递增）、`generation`（执行实例/引擎/配置代数，重建即 +1）。
`CompileJob` 仅含执行身份 `jobId,generation` 与下列完整 context；主线程另存订阅记录
`{consumerId,revision,nodeKey,jobId,generation}`。订阅身份不进等价键，worker 不按单个订阅者决定共享 job 的有效性。

| 组 | 完整编译上下文（全部为新设计字段） |
| --- | --- |
| 源码 | 原始 JS 字符串 `source`，`inputs: Record<string,string>` 必填（无输入为 `{}`）；`mode: "raw"\|"math"\|"document", display: "inline"\|"block"` |
| 合成 | `templateId, templateVersion, preambleDigest, presetDigest, fontDigest, dependencyDigest` |
| 资源 | `resources: ResourceManifestEntry[]`，所有虚拟路径、内容摘要及字体安装集合均纳入等价键 |
| 输出 | `format: "svg"\|"pdf", textSize, displayScale, colorMode, baselinePolicy` |
| 宿主 | `maxWidth, hostPostProcessVersion` |

`SvgPage` 包含 `pageIndex,svg,viewBox:{x,y,width,height},naturalSizePt:{width,height},inkBounds:null|Rect,inlineBaselineEm?`。
`inkBounds` 与 viewBox 同一用户坐标；引擎不能提供时为 null，由主线程隔离呈现后测量，不能伪称 worker 有 DOM/getBBox。
SVG 请求映射 `compile(format:"vector") → renderSvg`；PDF 请求映射 `compile(format:"pdf") → PDF bytes`，不要求 SVG，页数未知为 null。
**不得只回 HTML 字符串**；诊断、尺寸、资源依赖清单与缓存信息必须一并返回。

`ResourceManifestEntry` 定义为 `{virtualPath,role:"source"|"asset"|"package"|"font",sizeBytes,sha256,payload}`；
`payload` 是 `{type:"text",text}`、`{type:"bytes",bytes:ArrayBuffer}` 或 `{type:"bundled-url",url}` 的判别联合。
路径必须位于获准 VFS 根；bundled URL 仅允许校验过的同源插件资源白名单，禁止隐式远程/宿主文件读取。
worker 在使用前校验实际字节数与 SHA-256，摘要覆盖正文而非仅文件名；缺正文/缺资源返回结构化错误。
文本用 `addSource`，附件/包用经验证的 `mapShadow` 适配；字体须走 font loader 安装，不假称映射文件等于注册字体。
字体集合改变需要新编译实例/代数。接入 API 的运行可行性仍属 C-03，不能把此设计当现成功能。
转移 ArrayBuffer 时只能转移独占副本，不 detach 主线程共享缓存；worker 可按内容摘要复用已验证的资源字节。

## 4. 资源所有权、串行与租约（`design`）

- 默认**一个 Worker 内一个编译实例全程串行**：`map/addSource → compile → query → render → finally unmap`。
  Worker 存活时，成功映射的每条 job 临时 source/VFS 资源在 finally 中恰好释放一次；排队取消未分配则无需 unmap。
- `terminate()` 不会执行 finally：强杀以废弃整实例、作废旧 generation、结算受影响请求并新建实例为回收边界，
  不断言旧实例的 unmap 计数相等或内存立即归零；新实例计数从零开始，旧结果不得被接纳。
- 临时路径与资源映射由 worker 分配、登记并回收；同 job `inputs` 必须显式传，禁止依赖 `undefined` 复用。
- 并行度 >1 需**独立编译实例**及内存证据；不先删除现有懒初始化（`src/index.ts:120-130`）、字体字节去重与换池。
- 正常换池采用实例租约：活跃 job 持有旧实例，租约归零才释放；换池失败保留旧实例服务。
- 正常 `dispose` 停止接单并等待租约清零、确认映射释放；超出关闭预算走上述强杀路径，不能等待租约而永久卡死。

## 5. 调度、去重、取消与背压（`design`）

- 优先级（高→低）：**编辑 > 可视 > 预载 > 导出**；每级 `agingMs`（proposed 5000）提升等待超时项，防导出饿死。
- 有限队列：`maxQueuedJobs`、`maxSourceBytes`、`maxOutputBytes`（proposed 见 §11）；超出即背压（拒绝入队 + `infrastructure-error(code="queue-full")`），
  批量扫描必须分批，改掉 `src/index.ts:676-687` 的无限并发。
- 在途去重键 = **完整编译 context 的 canonical digest**（§7，不含 job/订阅身份），命中则共享执行 job。
  主线程维护每个 job 的 `{consumerId,revision}` 订阅表与引用计数，分别转发结果、取消或结算 superseded。
- 一个 consumer 取消仅移除并结算自己的订阅；**最后一个订阅者离开时**主线程才向 worker 发送 job 级 `cancel`。
  排队中的无订阅 job 可释放；仍有有效订阅时不发送 cancel，也不能因其他 consumer 的失效 revision 取消共享 job。
- job 级 `cancel` 只是协作取消请求，**不宣称抢占同步 WASM**。若 job 超时或无订阅任务超出 grace，
  主线程终止并重建 Worker，递增 generation，受影响 job 的剩余订阅结算 `cancelled(reason:"worker-restart")`。
- 执行 job 与每条订阅都必须得到终态；`superseded` 可由主线程接纳检查生成，不要求 worker 感知 UI revision。

## 6. 宿主接纳与 DOM 回写（`design`）

- 回写前校验四元组：`revision`（与 consumer 当前值相等）、`generation`（与活实例相等）、
  源码/配置摘要（与当前 DOM 源一致）、`element.isConnected`（节点仍在文档中）。任一不符 → **不写**，丢弃或仅入缓存。
- 完成标记只在产物真正落位后写入，并携带 `{revision, generation, digest}`；失败/取消必须清除，避免“假已渲染”。
- 宿主条件更新**未被证实**：`updateBlock`/`setBlockAttrs` 只证明 API 存在（`src/api.ts:213,300`）。
  故 read-compare-write **不视为原子**；无法确认无并发冲突时 **fail closed**（拒绝自动写回，保留工作副本并报冲突）。
- 行内身份 = **块 id + 语法结构位置 + 源版本**；偏移/序号不可当作永久稳定身份，重排后需重定位或报歧义。
- 诊断用 `textContent`/安全 DOM 渲染；编译器输出 SVG 视为不可信（审计 script/事件属性/外链/URL）。

## 7. 缓存等价与分层（`design`）

- canonical 键 = 版本化结构序列化（字段顺序固定、缺省显式）后取**可靠摘要**；原始 `source` 与 `inputs` 按原值参与编译，
  仅键的表示可规范化对象字段顺序，不能做 Unicode NFC/NFD 或换行变换后再编译。原始源码保留给 userRange 映射。
  弱哈希（`djb2`，`src/hash.ts:26-49`）**不得独立证明相等**，命中后仍需完整键校验或 SHA-256 级摘要。
- 分层：`compileCache`（vector 字节，依赖源码+inputs+模板/preamble+包/字体正文）与 `presentCache`（SVG+几何，额外依赖
  displayScale、主题、后处理版本、ink/viewBox 测量）。`textSize`/模板若写入 Typst 源码则两层都失效；只有纯呈现
  `displayScale` 改变才可仅失效 presentCache。主题仅在不改编译输入且不改 SVG 颜色的情况下两层命中。
  raw/math、inline/block、模板版本、宿主后处理版本**不得跨层共享**。
- 成功与错误**分开存放**：`success` 可入两层缓存；`compile-error` 只入短期负缓存（TTL proposed 1500ms），
  一旦成功立即清除负项（修 `src/index.ts:487,607` 把失败写进成功缓存）。
- LRU 同时限制**条目数与字节**（proposed 16MiB/实例，移动端独立预算），大 SVG 按字节淘汰。

## 8. 诊断与源位置（`design`）

- 保留 `severity` 原值并映射 `error|warning|info`；`warning` **不丢弃**可用产物（success + warnings）。
- `DiagnosticMessage.range` 是字符串（`compiler.d.mts:15`），解析为起止位置并保留 raw；列计量单位/索引起点在运行校准前为 unknown，
  不能猜测 UTF-8 字节或 UTF-16 单位；解析/映射失败降级 `{raw,mapping:"unknown"}`。
- 模板/前导代码的偏移须映射为 `userRange` 与 `origin:"user"|"template"|"package"`；映射依据原始源码，
  覆盖 Unicode、CRLF、中文、raw/math、导入包错误，不以源码归一掩盖偏移。
- 数组本来就支持 `.values()`，故类型声明与现有迭代**没有数组/Map 冲突**。真正待验证的是空诊断数组、仅 warning
  与无 result 等组合：空数组为真值，不能用 `if (diagnostics)` 判断编译失败，必须检查 severity 与有效产物。

## 9. 引擎选择与预设优先级（`design`）

- 预设合成：**内置 < 全局 < 笔记本 < 文档 < 公式**，只合并允许覆盖的字段；`presetDigest` 进缓存键，配置变更传播失效。
- 引擎优先级：**显式单公式意图 > 文档显式属性 > 兼容旧头部标记 > 全局档位**（保留两属性同开时 KaTeX 优先的现有读取行为）。
- registry 契约（依补丁文本，`unknown` 未运行）：`canRender(context)` 同步且不得触发编译；
  `render(context)` 返回 `Promise<boolean>`，`false`/抛错即宿主回退；`applyInlineMathBoundaries` 由渲染器补齐。
- 失败必须显式请求目标引擎重渲染（清除完成标记 + 自愈重试，参考 `src/index.ts:828-848`），不是清空 DOM。

## 10. 文档导出上下文（`design`，现 API 未提供）

- 导出/独立 realm 需要**不可变快照**：文档级 preset、字体摘要、跨公式依赖、`generation` 与模板版本；
  不得从克隆 DOM 的 `closest('.protyle-wysiwyg')` 猜配置。
- 现状事实：插件未调用任何导出桥；`bakeMathInHtml`/`window.__siyuanBakeMathForExport` 属宿主侧
  （E0-01 §2.3，`observed_source`+`declared`）。因此**本文件不声称**导出快照上下文已存在或已验证。

## 11. Worker 打包候选与未测预算（`design`/`unknown`）

- 现状：CJS 单文件 + `inlineDynamicImports`（`vite.config.ts:63-104`），无法从插件主包拆出 ESM Worker。
- 首选候选：**独立 ESM side build**，产物置于受信同源 plugin asset base（如 `/plugins/<name>/dist/worker.mjs`），
  显式 `worker-src` 与 `script-src` 校验；**不依赖 Comlink**（最小自研协议），
  **不得**在 CJS 产物里直接塞 `new URL('...', import.meta.url)`（CJS 无 `import.meta`）。
  路径、MIME、CSP、反向代理前缀**必须由 E1-04 实验验证**，本轮 `unknown`。
- 所有数值均为 **proposed**（未测）：`maxQueuedJobs=64`、`maxSourceBytes=256KiB`、`maxOutputBytes=8MiB/job`、
  `jobTimeoutMs=15000`、`cancelGraceMs=500`、`agingMs=5000`、`presentCacheBytes=16MiB`、`compileCacheBytes=32MiB`、
  `negativeCacheTtlMs=1500`。首次基准若证明不合理，须以测量证据在 E0/ADR 中改写。

## 12. 高度问题 BUG-HEIGHT-001：测量契约（`design`，报告未复现）

- `PageInfo`（pt）描述自然页面，`viewBox:{x,y,width,height}` 与 ink 边界使用 SVG 用户坐标；与 CSS px/em 比较前必须经实际变换换算，
  不直接将页面高度当作墨迹高度。采样块的 `viewBox 0 0 138 13`、ink `y≈-0.729,height≈13.729` 是已授权只读几何观察。
- 自然尺寸/基线与呈现后 ink 度量进 presentCache；字体/模板/字号或显示缩放改变时更新对应几何，无法测量时保留 unknown。
- 数学块视口应包含原页面与实际墨迹，保留留白，不盲改字号/overflow；raw 文档的有意裁剪不自动取消。
  `maxWidth` 须保持纵横比和同一缩放比例，需要收窄时等比缩放或明确横向滚动，不独立压缩宽高。
- 截图中的特定公式尚未复现；几何助手/单测不等于渲染入口已修复，需隔离 DOM/烘焙/真实宿主回归。

## 13. 未来测试断言（每项须在 E1 实现并留存证据）

| ID | 断言 |
| --- | --- |
| T-01 | `protocolVersion` 非 1 或未知 `kind` → 拒绝执行并回 `infrastructure-error(protocol-mismatch)` |
| T-02 | 同 consumer 乱序 `revision` → 仅接纳最大者，低者 `superseded`，不写 DOM |
| T-03 | consumer A 取消后，同 context 的 consumer B 仍拿到 `success` |
| T-04 | `compile` 同步执行期间 `cancel` 不被视为已抢占；超时后 Worker 重建，旧 generation 订阅结算 `worker-restart` |
| T-05 | worker 存活时 compile 抛错/软取消 → 每条已分配 source/VFS 映射恰有一次 unmap；强杀路径改断言旧 generation 废弃/新实例从零，不要求旧 finally |
| T-06 | 构造 `djb2` 碰撞的不同源码 → 不得命中同一结果（或必须被完整键校验拦下） |
| T-07 | 改写入源码的 textSize → 两层失效；只改 displayScale → 只失效呈现层；主题改变按实际编译/SVG 输入分别判定，不能固定两层命中 |
| T-08 | 插入超预算大 SVG → 按字节淘汰，条目数与字节均不超限 |
| T-09 | CRLF/中文/raw/math/包错误 → `userRange` 行号正确，`origin` 分类正确，解析失败降级 `unknown` |
| T-10 | 先语法错后改正 → 第二次重新编译成功，负缓存被清除 |
| T-11 | 错 revision/generation/源码/配置或 `isConnected=false` → 不回写，保留 last-good |
| T-12 | registry `render` 抛错 → 清除完成标记 + 返回 `false`，无残留“已渲染” |
| T-13 | 模拟 get 后源码变更（无 CAS）→ 拒绝写回并报 conflict，不产生部分写入 |
| T-14 | 预设五层（含内置）与引擎四档优先级逐条断言；GUI 写入清除对立属性并读回 |
| T-15 | 包含负原点的 viewBox 覆盖原页面/实测 ink；统一变换后无裁切，基线误差 ≤0.5px；页面与墨迹不强制同高 |
| T-16 | 仅 inputs 不同的任务不得合并/串缓存；取消一个订阅不发 job cancel，最后订阅离开才发送 |
| T-17 | 缺资源字节/摘要不符/越权 URL 或路径 → 拒绝编译；资源副本转移不 detach 主缓存；PDF success 不依赖 SVG |

**验收映射**：§3→E0-02「有版本消息」；§4/§5→M1「无串用/陈旧覆盖」与计划 §3.2；§6/§9→M1「双宿主回归」；
§7→计划 §3.3；§10→跨仓库风险表「导出上下文」；§11→E1-04（CSP/Worker）；§12→E1-06（BUG-HEIGHT-001）；
§1/§8 的 `unknown` 需在 E1-01 以运行证据关闭。

## 14. 未决与未知

| ID | 未知 | 需要的证据 |
| --- | --- | --- |
| C-01 | `diagnostics` 空数组/仅 warning/缺 result 的运行组合，以及实际 severity 规则 | E1 单测读取实际形状与产物 |
| C-02 | Worker（ESM side build）在 SiYuan CSP / 反代前缀下能否加载 | E1-04 实验 |
| C-03 | `mapShadow` 作为字体/附件桥的实际行为与内存开销 | E1 运行测 |
| C-04 | 宿主是否存在条件更新/CAS 能力 | 补丁源码 + 运行验证 |
| C-05 | registry `render` 返回值/异常的宿主回退细节 | patched 宿主实测 |
| C-06 | `PageInfo` 与 SVG `viewBox` 的数值一致性、13pt vs 11 换算的真实偏差 | 运行期度量（E1-06） |
| C-07 | 并发 >1 独立实例的内存上限 | 基准测 |

## 15. 证据索引

- 源码：`src/index.ts`、`src/hash.ts`、`src/api.ts`、`vite.config.ts`、`package.json`
- 类型：`node_modules/@myriaddreamin/typst.ts/dist/esm/{compiler,renderer,internal.types,options.init}.d.mts`
- 基线：`docs/compatibility/engineering-baseline-2026-11-15.md`、`docs/engineering/evidence/E0-01/baseline.json`
- 计划：`docs/ENGINEERING_MASTER_PLAN.md` §3.2–§3.5、§5.3
