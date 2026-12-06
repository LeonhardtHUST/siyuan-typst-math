# Worker 运行时 v1 接线约定

状态：2026-11-16 Round 6 实施约定，尚非真实宿主或 E1-04 验收结论。基础消息规范见[编译服务契约](compiler-service-contract.md)。

## 线程与职责

- 主线程只保留源模板合成、UI、完整上下文键、诊断呈现、资源下载/摘要及消息会话；不得静默回退为主线程 Typst 编译。
- 独立 ESM Worker 承载匹配的 `0.6.1-rc3` SDK/WASM、字体注册、单实例串行 compile/query/render，以及临时源清理。CJS 仍是 SiYuan 插件入口格式。
- Worker 中没有 DOM/getBBox。它只返回 SVG/PDF 产物、实际元数据和原始诊断；主线程对 SVG 继续执行 static-v2 净化、几何提交前校验与隔离呈现。
- `worker-protocol.ts` 的成功校验只说明消息结构和预算有效，不说明摘要已认证、资源获授权、线程已运行或输入已安全编译。

## 最小执行上下文

- 初始桥接使用 `mode="document"`、`templateVersion="prepared-v1"`：`source` 是调用方已经合成、将交给 compiler 的完整 Typst 程序，逐字符串原值传输；Worker 不再重复套数学模板。
- UI 的 math/raw/display、原始公式、CJK 规则与模板版本继续参与主线程等价键。桥接不通过改变 Typst 语法实现迁移，既有 13pt/11em 与 raw 裁剪策略单独保留。
- `inputs` 每个任务明确传入，即使为空。额外预设、包或用户附件不因有了 `resources` 字段就自动获支持；最小后端对未支持的上下文明确报错。
- SVG 固定使用 `data_selection={body:true,defs:true,css:false,js:false}`。旧 SDK 的默认交互输出可能不是合法 XML，不允许 HTML 解析回退、逐 part 拼接绕过整体净化，或依赖 CSP 来兜底。
- SVG 页元数据必须来自真实产物/SDK，不能伪造 Worker 的墨迹测量；未知 inkBounds 为 null。最小预览不支持的多页结果需明确拒绝，后续 E5 再落地逐页。

## 锁资产与引导副本

- 两端使用 `runtime-assets.ts` 中相同的编译时锁清单；资源锁/字体集合身份惰性计算，不触发 SDK 初始化或网络。
- initialize 可携带 `assets` 引导清单：虚拟路径 `/project/.typst-assets/<锁内路径>`，23 字体与2 WASM 正好对应锁清单。它不是用户项目 VFS 授权。
- 主线程下载后验证 size/SHA-256 并持有原始字节缓存；每次创建 Worker 用协议归一化产生独占副本后转移，不 detach 主缓存。正常换 Worker 不应重发 HTTP 请求。
- Worker 在使用之前再次验证引导字节的身份、数量、实际大小及 SHA-256，再以 buffer 初始化 WASM 和字体；缺资源/篡改/额外资源不得 ready。
- 直接 URL 读取若作为降级引导，只能访问可信同源插件目录中编译锁明确列举的资源；不能沿消息中的任意路径隐式读取宿主或远程文件。
- 当前摘要实现依赖 WebCrypto SHA-256；不支持的上下文应明确报错。此约定不宣称所有非安全 HTTP、移动端或反向代理环境已经验证。

## 会话、取消和代数

- workerInstanceId、generation、jobId 独立；jobId 在客户端生命周期内单调不复用。新 Worker 创建/重建必须切换实例及代数，旧实例事件不能清除新实例状态。
- ready 以前不发 compile；初始化降额预算必须由会话保存并用于所有后续消息。结果格式必须与实际请求对应，不能仅凭 result 的自报格式结算。
- progress 不是完成事件，不延长硬超时。初始化与任务超时分开，任何错误、取消和 dispose 都应结算有关 promise、清理计时器与监听。
- `cancel.deadlineMs` 表示绝对 epoch 毫秒截止点；本地主线程计时器使用独立、有限的 grace 时长，不把 epoch 值直接传入 setTimeout。
- Worker 消息不能抢占正在同步执行的 WASM。协作取消不够时，由拥有该 Worker 的主线程会话硬终止；不得借此调用先前被拒绝的插件卸载操作。
- 400 次操作后的换池先等当前任务完成，再终止空闲旧 Worker、按需新建；同配置输出等价并不意味着可接收旧代回包。

## 主线程组合根（worker-service.ts）

- `src/index.ts` 只通过 `createTypstCompileService` 编译，主线程不再导入 SDK，也没有任何主线程回退。块、行内模板原文作为 `prepared-v1` 的 `source` 逐字节传输。
- Worker URL 由调用方注入：index 用 `getTypstWorkerUrl("/plugins/<name>/")` 求出 `workerUrl` 交给 service。service 不直接导入 `worker-url.ts`，因为该模块的 `?worker&url` 是 Vite 虚拟导入，Node 单测无法加载。index 仍静态导入它，Vite 照常产出 `typst-worker.mjs`（落在插件根目录，与 base 一致）。
- 站点相对 base 按 `location.origin` 解析为绝对 URL 后再交给 client；它必须与 Worker 用 `new URL(".", location.href)` 求得的目录逐字相等，否则 initialize 被拒，属于显式失败。
- 行内基线：Worker 返回 `inlineBaselineEm = pt / 11`，index 乘回 `blockPresentationUnitsPerEm`（11）还原为 pt，再交给原有的尺寸计算；与主线程版本数学等价，只有 ULP 级差异。
- 结果映射：compile-error 映射为 renderer `CompileOutcome`，`result` 恒为 `null`；诊断以 `[truncated]` 结尾时 `messageTruncated=true`，`messageLength` 是收到文本的长度（Worker 只传截断后的文本）。Worker 的 `infrastructure-error/missing-result`（只在编译返回空结果且没有 error 诊断时产生）映射回诊断面板的 missing-result，与主线程时代的展示一致；协议不携带此情形的 warning 诊断，所以面板里看不到它们。块节点标记 invalid，行内节点移除 `data-render-typst`，下一次扫描时会重试。其余 infrastructure 错误抛 `TypstCompileServiceError`，交给原有的 `presentInfrastructureFailure`；只有 registry 模式会在 3s 后自动重试，observer 模式等下一次扫描。cancelled 静默。
- 取消：`RenderRequestGate` 为每个请求提供 `signal`。同一块被不同内容取代或被 invalidate 时 abort 旧请求，排队中的过期编译直接出队、结算为 cancelled，不再占用 Worker。正在执行的编译无法打断同步 WASM：client 发送协作 cancel，Worker 跑完后结果被丢弃。service 把取消宽限期设为 10s（client 默认 500ms），避免每次打断长一点的编译都硬杀热 Worker，导致新会话重传全部锁资产并重新注册 WASM 和字体；超过 10s 仍未结束的编译照旧硬终止。若只是内容指纹变化而没有新的请求，仍只靠 `isCurrent()` 丢弃结果。
- 超时：service 把初始化超时设为 180s。首次要拉取并校验 25 项锁内资产（56,668,895 字节，约 54MiB），client 默认的 30s 在慢网络下必然失败。这个值对每个会话都生效，包括 400 次后的换池和失败后的重建，所以 Worker 初始化卡死时，用户最长约 180s 才看到失败。单任务超时仍是 client 默认 30s；主线程版本没有这一上限。显式传入 `undefined` 时也会落到 service 的默认值。
- 相对主线程版本的其他行为变化：source 256KiB、SVG 8MiB、诊断 1000 条 / 单条 4096 UTF-8 字节 / 总量 4MiB 的协议预算；中文诊断按字节截断后比 Round5（按 4096 个 UTF-16 码元）短；超出条数或总量预算时报基础设施错误。

## 构建与验收

- Worker URL 从显式插件 base URL 拼接，保留可信部署前缀，不依赖 CJS 的 import.meta.url 或任意 blob/eval 引导。
- Worker 产物必须在 ZIP 内；ABI 检查定位实际持有 wasm-bindgen 胶水的 Worker 文件，不能为了旧检查保留主线程 SDK 依赖。
- 本地夹具只新增已构建 Worker 的明确路由，仍限回环 GET/HEAD、锁资产和既有状态端点，不暴露源码树。
- 默认严格 CSP 不放宽。之前授权的 legacy SDK 兼容选项只适用于本地固定测试，不能变成生产安全配置。
- 独立 fakeWorker/engine 测试之后，仍需实际浏览器 Worker/WASM、延迟输入/超时/重建、反代路径与空 KaTeX 文档归因检查；这些结果未出现之前不得标线程迁移或 E1-04 完成。
