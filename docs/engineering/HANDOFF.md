# 暂停冻结与状态转移报告

> 冻结日期：2026-11-16，Asia/Shanghai。用户先要求“停止所有 subagents，暂停工作”，随后仅授权冻结进度、撰写报告并交给无上下文 agent。**读取本报告不构成恢复实施授权。**

## 1. 接手者首先必须知道

1. **保持暂停。** goal 当前 `paused / disarmed`；全部子代理 inactive，后台 job 列表为空。不要因为任务 ready、自动续轮或本报告中的后续步骤而运行代码、启动子代理、测试或构建。
2. 只有用户再次明确要求恢复后，才读取实时 goal，用它的实时 revision 执行 `update_goal(action="resume")`。不要使用本文旧 revision 强行更新，也不要新建一个缩小范围的 goal。
3. 总目标是总计划中的 **43 项必需任务**。现已独立签收 **3/43：E0-01、E0-02、E0-03**。E0-04 未签，M0 总体不完整；E1～E6 不能按辅助模块或任务板 completed 数量折算完成。
4. 这是有大量**未提交和未跟踪文件**的真实工作树。不要 reset/clean/checkout、重新克隆覆盖、只拷 tracked diff，或删除看似临时的源码。`.workbuddy/` 是原有用户内容，禁止读取、改动或清理。
5. **主线程迁移尚未接线。** 当前 `src/index.ts` 仍 import `createTypstCompiler/createTypstRenderer`，并调用 `SerialContextExecutor`。新 Worker 文件存在不代表正在后台线程执行编译。
6. 最直接的续工断点是 **task-114：Worker 出站修复的独立复审被用户中止，无最终结论**。task-110 组合根接线尚未开始。不得将 task-113 自测通过当作 task-114 PASS。

## 2. 本次冻结保存了什么

- 本报告：从零建立上下文、边界、实现断点和恢复顺序。
- [goal-and-todo.json](handoff/2026-11-16-paused/goal-and-todo.json)：完整 goal 原文、暂停状态、原 TODO 及 task-105～114 的任务板检查点。原任务和成员记录保留，不删除、不冒充完成。
- [freeze-manifest.json](handoff/2026-11-16-paused/freeze-manifest.json)：冻结时指定源码、测试、脚本、文档和配置的字节长度/SHA-256；旧开发产物和冻结候选的实际位置及身份。**它是指纹清单，不是源码内容备份或可自动回滚归档。**
- [执行台账](EXECUTION_STATE.md)：仍是阶段完成状态的唯一账本，已加暂停入口。
- [工作日志](WORK_LOG.md)：保留先前实施/失败/修复历史，并追加本次暂停冻结事件。

本次交接准备只做了状态读取、路径/源码指纹检查和文档写入；**没有执行测试、构建、安装、SDK/WASM、浏览器操作、git 提交或新子代理**。旧测试数字均带原范围，不能视作本次重新验证。

## 3. 环境、仓库和权限

| 项目 | 冻结时状态 |
|---|---|
| 工作目录 | `D:\Projects\GitHub\siyuan-typst-plugin`；物理目录未随插件改名移动 |
| 分支 / HEAD | `main` / `7082c6cbba3b751c5c8dd1cd01e9f9a69b01051f` |
| HEAD tree | `bbf4ace3638d767344cdc0d4f0c7bec52068cbd0`；仅祖先提交身份，不含未提交实现 |
| origin | `https://github.com/LeonhardtHUST/siyuan-typst-plugin-next.git` |
| upstream | `https://github.com/Clouder0/siyuan-typst-plugin.git` |
| 当前文件策略 | `workspace-write`，审批 `ask`；具体操作仍需工具/宿主原生授权 |
| Node | 已使用 `C:\Users\Leon\.vite-plus\bin\node.exe`，历史版本 `v26.13.1`；CI 目标 Node 24 尚未实跑 |
| TypeScript / Vite | 安装快照 `5.9.3` / `5.4.21`，恢复后按当前磁盘核实 |
| SDK/WASM | 四个 `@myriaddreamin/*` 包锁定 `0.6.1-rc3`，胶水/WASM 必须匹配 |
| 插件身份 | `siyuan-typst-plugin-next` / Typst Next / LeonhardtHUST / `0.1.0` / GPL-3.0-only |

### goal（不要重建或完成它）

- ID：`goal-3835341a-cfaa-4a1d-b29c-82f631e1188e`
- 实时读回 revision：`11`；phase：`paused`；activation：`disarmed`。
- roundsStarted：`6`；maxGoalRounds：`256`。完整目标见 goal JSON，而不是用“改名完成”替代全部43项。

### 仍有效的安全/授权边界

- 暂停优先于历史实现授权；当前不得启动任何新 subagent 或实施任务。
- 未授权创建远程仓库、commit、branch、tag、push、公开 Release、集市 PR、生产部署或真实笔记写入。
- 外部 `D:\Projects\GitHub\siyuan-patch` 仅曾获只读权限；不要修改。
- 禁止读取先前受限的旧临时 SVG/height 结果或通过别的工具/路径绕过。尤其不能因为目录名含 `authorized` 就推定本次授权。
- Round5 两名实现者曾越界取旧 SVG 样本，该部分样本断言已撤回，不作为验收。root 的有效真实 SVG 证据来自当轮**新内存编译**，无需补读那些旧文件。
- 浏览器中的旧 CSS 高度结果读取和插件 unload 调用曾被安全复核拒绝。没有重试或改接口绕过，**卸载/完整 dispose 仍未验收**。停止自有服务器不等于浏览器插件卸载通过。
- 生产/默认 CSP 不放宽。曾明确许可的 `--legacy-sdk-eval` 只限本地回环固定夹具，不得扩成远程或全局安全设置。
- 未来即使使用 Team，也最多3名并发 Worker，分离写作用域；研究/复审只读；复审 FAIL 必须保留历史。

## 4. 已落地并具名验证的 Round5 基线

最近完整**具名源码＋构建＋浏览器候选**证据是 Round5，**不是当前新增 Worker 工作树整体验收**：

- [最终验证快照](evidence/SECURITY-20261116/final-verification.json)：602/602，0 fail/skip，项目 tsc、离线构建、ABI、release archive check 均 exit0；89项选择性文件指纹。
- JS：164122B，SHA-256 `12092be900a66492945476b510c9cab665847527221cca3a30dcb2156addcdd1`。
- 开发 ZIP：35201308B，SHA-256 `f84722f3fce1fa0d972b5f13a15c714de41f98266a20246e0525caf8d8edb3fa`；目前已迁到 C: 保全，见第7节。
- [实际本地候选](evidence/SECURITY-20261116/production-fixture.json)：mock host 7例/8节点，成功 SVG 全 `static-v2`，无 script/foreignObject；5个数学块上下各8px；坏几何注入不换旧图、重试恢复、旧图重新净化后编译错误仍有可见 B3 填色。
- [原生策略演进](evidence/SECURITY-20261116/native-static-svg.json)：保留原 FAIL，后续窄静态策略15/15；不是通用 SVG/任意图片/资源安全证明，也不是实际 SiYuan 或跨平台签收。
- [M0 性能契约](evidence/LAYOUT-20261116/performance-contract.json)：冻结目标和同环境口径，不代表所有未来指标已达到。unique3200×5=16000成功；repeat3000×5=15000成功、500编译、14500命中。原统计失败报告仍保留；新静态输出 profile 不能不经重测直接套旧默认JS输出的吞吐或大小。

### 关键实现不变量

- `src/renderer/cache.ts`：完整上下文键、UTF-8 key+value 字节预算 LRU（1024条/16MiB）。两层依赖缓存未全落地。
- `src/typst/serial-context.ts`：当前入口仍用单实例 FIFO 租约、400次安全换池、队列上界。
- `src/renderer/scheduler.ts`：共享订阅、优先级 aging、取消、revision/generation、背压等纯模块；39项自测/独立复审。**尚未接主入口**。
- `src/renderer/svg-sanitizer.ts`：解析前拒 `on*`、DTD/PI；窄元素重建；移除输入 styles/script/foreignObject/image 等；fresh scoped 可信字形样式和实际存活 ID/引用映射。
- `svg-presentation.ts` / `block-presentation.ts`：`static-v2`、节点 import/replaceChildren、提交前几何验证、XMLSerializer缓存、invalid block 回滚、不污染成功缓存、旧图主题恢复。
- 所有生产 `renderSvg` 维持 `body:true,defs:true,css:false,js:false`。默认 SDK 的交互脚本含未XML转义的 `&`，不能改用 HTML parser 容忍它。
- 公式 `\t{}` / `\traw{}`、文档 `custom-typstmath/custom-katexmath` 等持久语义保留。raw裁剪与数学块紧凑布局分别处理，13pt/11em既有策略未一并重写。

## 5. Round6：实现了哪些 Worker 基础件，哪些没有

| 任务 | 板状态 / 复核结论 | 核心文件 / 接手意义 |
|---|---|---|
| 105 | completed，仅实现；108初审FAIL | `worker-runtime.ts`、`worker-entry.ts`、runtime tests；后续113已改 |
| 106 | completed；109独立PASS | `worker-client.ts`、协议 optional initialize.assets/可信前缀；fake Worker 模块通过 |
| 107 | completed；111 prepared PASS | Vite ESM侧构建、Worker URL、ABI定位、fixture白名单；**未真正 build** |
| 108 | completed，**FAIL必须保留** | 长UTF-8诊断/输出预算会静默丢终态；single-file strict nullable header错误 |
| 109 | completed，PASS纯会话模块 | 85定向 tests＋5独立 fakeWorker probe；不是真实线程 |
| 110 | **pending，未开始** | 组合根服务和 `index.ts` 移出主线程 SDK；等待114 |
| 111 | completed，prepared PASS | 36默认环境定向tests；产物emit路径/ZIP/真实加载仍未验 |
| 112 | completed，root窄修；未单独增量复审 | URL拒相对/绝对dot段、编码路径、重复slash；17项合并定向tests0 |
| 113 | completed，仅实现者自测 | 出站UTF8预算、bounded fallback/fatal、strict修复；报告47/47和strict0 |
| 114 | **in_progress、已被中止**，revision2 | owner `worker-runtime-review` inactive；无closing report、无最终PASS；这是最近断点 |

任务板 completed 只表示该任务阶段结束，**不自动等于 PASS**。被中止的114保持原进度，没有冒充完成。若在同一团队板恢复，应先读取最新任务值，再按权限释放/重新分派 owner；不要让旧停止 agent 或多个新 agent 同时继续写同文件。

### 5.1 Worker 资产公共契约

`src/typst/runtime-assets.ts` 由锁清单生成25项资产（56668895B：23字体+2WASM），惰性 WebCrypto 身份摘要。两端使用相同虚拟根 `/project/.typst-assets/`。根曾用 Node 内存探针核对9项，无网络/WASM运行。

- compiler SHA：`5343822b1753af265f2311fef3cc088f65b40ac708f0b4d1c8492f50d4f8017a`
- renderer SHA：`7b0ec2183bb6a68d830b169d71febf8c501c320d5a4d90944211b309ec224aa2`
- fontDigest：`3904ca202be78e6cfa9aa76a84a1a6a378de9f13ac49ca77ad70917a3564a2c9`
- resourceLockDigest：`110cd1b6e972c429d568c1f776296b572b424b9a5ae84ea7f3f62e02702dfbc8`

这些是锁定本地字节身份，不是上游真实性/许可认证。完整资源清单在 `scripts/assets-lock.json`；法律原文不得改写或格式化。

### 5.2 客户端与运行时接口

- `TypstWorkerClient({workerFactory, assetBaseUrl, ...})`：`execute(context, signal?)` 返回协议 `CompileOutcome`，`dispose()`，`snapshot()`。不导入 SDK；惰性建 Worker/取资产，FIFO单飞，初始化/任务超时分开，取消 grace 与硬 deadline 并存，400次后换池，原资产缓存跨换池保留、只转移副本。
- `createTypstWorkerRuntime({postMessage,trustedOrigin,assetBaseUrl?,pluginName?,engineFactory?,...})`：`receive` / `dispose` / counts；113又新增 state/fatal 和 `onFatalTransportError`。entry从 `worker.location.href` 目录锚定部署 base。
- `worker-protocol.ts`：v1严格 union，显式inputs、身份/代数/格式、UTF8/字节/资源预算；`Diagnostic.range` 为原文 string|null，不能猜 offset单位；WeakSet 仅允许模块拥有的独占buffer进入transfer list。
- initialize 可选 `assets`，生产拟始终传锁内25项；Worker使用前复核compiled身份/数量/role/path/size/实际SHA。缺省fallback只取锁内可信同源资源。
- 最小后端只支持 `mode="document"` / `templateVersion="prepared-v1"`，source为调用方已合成完整程序；非空用户 `resources` 明确unsupported，未实现项目VFS；单页SVG／独立PDF，inkBounds=null，固定 `<label>` baseline查询。
- SDK工厂使用已验证WASM buffer、字体注册 `assets:false`，关闭默认字体下载、未知FS和包读取；真实CSP/WASM/线程行为仍未验证。
- 只有 Worker硬终止能抢占同步WASM；协议 cancel 只是协作消息。Worker实例/代数/job ID匹配和会话预算继承不能省。

### 5.3 108 FAIL 与113修复：复审时必须重新确认

原反例：3000个中文字 warning 的UTF16长度通过分类器、UTF8却超过协议4096B；出站guard失败直接return，已先结算内部job，主客户端只能超时。超限SVG和postMessage抛错同类问题。另strict存在 nullable header。

113实现者报告：

- message按codepoint裁到4096 UTF8字节以内并附 `[truncated]`；package/path/range原文超限不切片，转明确infra；总诊断4MiB/数量1000约束。
- SVG/PDF检查初始化预算和hardcap；post校验失败／投递失败转同header/job的bounded fallback。
- fallback再次失败，runtime置failed，fatal回调只一次；entry异步throw触发main Worker error；没有递归send。
- 只有终态投递成功才记计数；strict nullable修复。
- 原39＋8项回归共47 tests、single-file strict自报0。**114未完成，不能据此写独立PASS。**

最近 root 的客户端＋运行时内存端口联调（在113之前）验证过SVG/PDF、原source/inputs、0.5em基线、临时源finally和原始buffer未detach；使用fake引擎，没有真实Worker/WASM。113之后未重新做完整联合回归。

## 6. 验证证据分层：切勿套旧数字

| 记录 | 实际范围 | 不能声称 |
|---|---|---|
| Round5 602/602＋构建/ABI/本地浏览器 | 具名Round5 static-v2源与旧开发产物 | 当前Round6 Worker树全绿或Worker已迁移 |
| 107报告704/704＋项目tsc0 | 当时实施者跑的Round6中间树，在113之前 | 最新整体源码/113后全量验收 |
| 106/109 85/85 | client40＋protocol45，以及独立fake会话探针 | 真浏览器线程/CSP/真实WASM |
| 105原39＋108审查 | 初版后端；108结论FAIL | 通过后端独立验收 |
| 113报告47/47＋strict0 | 实现者的修复自测 | 114复验PASS |
| root17定向tests0、128定向dot0 | URL/构建纯测试、初版client/runtime/protocol组合；113前 | 当前修复后全仓数值 |
| 环境变量测试重试 | Node两个测试文件都在spawn阶段EPERM，`ENV_TEST_EXIT=1` | 测试逻辑执行过或TYPST_OUTPUT_DIR已验证 |
| 原样升权重试 | 工具返回 `tool call aborted` | 获得原生放行、实际build或测试通过 |

本次冻结**不补跑**任何验证。恢复后应先完成114，再在正确审批/空间条件下重跑新具名全仓检查；失败先定位，禁止只沿用旧602/704/47的叙述。

## 7. 磁盘满与产物位置：不要找错包或误清文件

D: 曾只剩约90KB，builder写入遇ENOSPC。root暂停写者，确认既有开发ZIP身份和48个dist文件后，逐文件hash备份到C:独占目录，再仅删除D:可复现generated dist/开发ZIP，释放92552001B。**这不是源码回退或冻结候选删除。**

- [空间恢复记录](evidence/WORKER-20261116/storage-recovery.json)保留发生时事实；其中审批 `never` 是当时状态，现已 `ask/workspace-write`，最终升权重试被中止。
- 原Round5开发包：`C:\Users\Leon\AppData\Local\Temp\typst-next-round6-build-backup-PSVyns\package.zip`，SHA `f84722f3fce1fa0d972b5f13a15c714de41f98266a20246e0525caf8d8edb3fa`。
- 原Round5dist：同目录 `dist\`；备份清单 `backup-manifest.json`。
- 已交付改名冻结包仍在 `tmp/release-candidates/siyuan-typst-plugin-next-0.1.0-20261116/package.zip`，35193721B、SHA `039b58bac2343fb8496fdbb2fbad13b7fdedcd817e49530d9fe4b8abd4d436ee`。这是412测试的更早候选，不含后续static-v2/Worker。
- 冻结只读检查确认：工作区根 `dist/`、`package.zip` **不存在**；计划C:目录 `...\worker-build\dist` **也不存在**，因为真实新构建未执行。
- 根 `SHA256SUMS` 仍声明旧开发ZIP的 f847…，不能拿它去校验不存在的根包或改名冻结包。后者有自身校验文件。
- `TYPST_OUTPUT_DIR` 已准备为可选absolute构建目录；ZIP置在其parent，ABI/fixture已配套支持。新产物尚未验证，不能认为仅设置目录就已经构建。
- 不应自动清理C:备份、D:证据/public锁资产/冻结候选或其他程序文件。后续可用空间必须实读；磁盘问题不授权危险清理。

## 8. 审批与工具拒绝的准确断点

曾被阻止的原命令：

```powershell
$env:TYPST_OUTPUT_DIR='C:\nonexistent-typst-output'; node --test --test-reporter=dot tests/build/worker-build.test.mjs tests/fixtures/plugin-fixture-server.test.mjs; echo "ENV_TEST_EXIT=$LASTEXITCODE"; Remove-Item Env:TYPST_OUTPUT_DIR
```

1. 最初审批 `never`，宿主拒绝并要求原生ask，不允许换命令绕过。
2. 用户明确切换为ask后，root原样执行。Node测试运行器spawn管道被Windows workspace-write限制为EPERM；两个测试文件均未运行，打印 `ENV_TEST_EXIT=1`。因为命令末尾清环境可返回成功外层状态，**应以打印测试退出码和EPERM为准，不误报成功**。
3. 按工具规范为这条**原命令**请求一次性 `danger-full-access`，工具返回 `tool call aborted`；随后用户要求停止所有代理/暂停。该次没有完成授权执行证据。
4. 不把“聊天说可以”当原生审批通过。恢复后如需重试，仍应遵守实时工具策略和用户新指令，不改入口/路径绕过原拒绝。
5. 先前浏览器unload拒绝是**另一条独立边界**，没有因为ask或文件权限变化而自动变成通过。不可借Worker dispose/关闭页等方式绕过原被拒动作。

## 9. 干净接手顺序（仅在真人明确恢复后执行）

1. 读本报告、goal JSON、`EXECUTION_STATE.md`、总计划；读实时goal确认暂停状态和revision。用户要求恢复后才resume，保留43项范围。
2. 检查cwd/HEAD/status、适用AGENTS、磁盘可用空间及freeze-manifest中关键文件摘要。若有用户后续改动，先对比而非覆盖。保留所有未跟踪实现与.workbuddy。
3. 先完成task114独立复审。旧agent已停止，可用当前板revision重新分派干净reviewer；原108 FAIL和113自测必须分开。并补112 URL窄修的独立增量核验。
4. 再做task110：新Worker service facade，`index.ts`移除主线程SDK/SerialContext编译调用，完整原模板source交prepared-v1；诊断视图接真正结果，**不伪造resultbytes**，不主线程fallback。
5. 真正验证Vite emitted Worker的**包内实际路径**。当前worker-url只取文件名，fixture可把assets/归一化，可能掩盖真实SiYuan404；必须核ZIP内路径与URL一致。检查ABI读取Worker胶水、主CJS不再带SDK编译胶水。
6. 按原生审批和磁盘限制，在C:独占输出目录实际构建。`check-release`若根不在仓库dist，显式提供API `root/sourceRoot/archivePath/manifestPath/packagePath/assetsManifestPath/creditsSourcePath`，否则它默认将dist.parent当sourceRoot，易找错清单；不要用错误路径结果推断新产物坏。
7. 真实浏览器Worker/WASM烟测：single-active、CJK/math/raw/inlinebaseline/PDF、空KaTeX文档0初始化、asset25/摘要、重建零额外HTTP、硬timeout/旧代结果隔离、部署prefix/CSP。不拿fake Worker端口或Node默认SDK当线程外执行证明。
8. 再接优先级/共享订阅scheduler与真实消费者生命周期，保留static-v2原子呈现。两宿主/卸载/多窗口/移动端/内存稳态另按计划硬门禁，不用本地mock代替。
9. 写新的具名源码与产物证据，更新台账而不覆盖历史FAIL/旧快照；独立验收前不把E1-04/其他父任务标completed。公开发版和任何提交/推送仍需另获明确授权。

## 10. 阅读地图：按需读取，不重放全部旧历史

- 范围/验收：`docs/ENGINEERING_MASTER_PLAN.md`（TYM-2026-11 rev1.1）。
- 阶段/暂停：`docs/engineering/EXECUTION_STATE.md`。
- 编译/身份/所有权：`docs/architecture/compiler-service-contract.md`。
- 本轮接口：`docs/architecture/worker-runtime-v1.md`。
- 入口事实：`src/index.ts`；不要相信“Worker已接线”的文字猜测。
- Worker代码：`src/typst/runtime-assets.ts`、`worker-protocol.ts`、`worker-client.ts`、`worker-runtime.ts`、`worker-entry.ts`、`worker-url.ts`。
- 待创建：`src/typst/worker-service.ts`，task110未开始。
- 安全/呈现：`src/renderer/svg-sanitizer.ts`、`svg-presentation.ts`、`block-presentation.ts`、`diagnostic-view.ts`。
- 测试：`tests/typst/worker-*.test.mjs`、`tests/build/worker-*.test.mjs`、renderer与fixtures测试。发现命令始终用 `node --test "tests/**/*.test.mjs"`，不要裸 `node --test`。
- 打包：`vite.config.ts`、`scripts/check-abi.mjs`、`scripts/check-release.mjs`、`scripts/test/plugin-fixture-server.mjs`。
- 发布/归属：`CREDITS.md`、`MARKETPLACE.md`、`RELEASE_NOTES.md`、双语README；GPL及第三方法律文本字节不可改。

## 11. 非功能性备注与停止条件

- Round6使用flash完成后端/构建与复审，客户端会话状态机升级1名sol（理由：取消/超时/迟到消息/初始化副本跨模块竞态）。实际费用/token不可观测，不伪造计费数字。
- 文件指纹是冻结身份，不是性能或正确性证明；新agent如修改源，旧hash和旧测试不再代表新树。
- 当前handoff用户只要文档和保留状态。**不要在这份报告的结尾自动执行下一步。** 等真人明确恢复后再开始。
