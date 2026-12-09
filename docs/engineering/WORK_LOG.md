# 工程工作日志与接续记录

> 计划：`TYM-2026-11` · 修订：`1.0` · 本日志追加写入，不能把计划内容伪装成实现证据。

## 2026-11-14 · 规划批次 `PLAN-20261114-01`

### 目标

基于用户提供的 Typst Mate/SiYuan Typst Plugin 对比与开发建议，为当前仓库制定“总体执行完毕”工程计划；计划交付后创建总体目标、暂停目标、停止执行并等待下一条指令。

### 只读基线

- 工作区：`D:\Projects\GitHub\siyuan-typst-plugin`。
- 初始 HEAD：`7082c6cbba3b751c5c8dd1cd01e9f9a69b01051f`。
- [package.json](../../package.json#L10)：插件 `0.1.0`，build 会先运行[资源脚本](../../scripts/fetch-assets.mjs)，依赖 typst.ts `0.6.1-rc3`，当前没有 test/lint 脚本。
- [plugin.json](../../plugin.json#L6)：`minAppVersion 3.0.12`、`disabledInPublish true`、frontends/backends all；声明不等于测试覆盖。
- [入口](../../src/index.ts#L22)：939 行单入口；现有全局/文档模式、按需 WASM/字体缓存、主备上下文/串行换池、registry 适配、事件扫描与卸载反注册；缓存键仅取 `DJB2(source)` 字符串前 16 个字符（[块级:416](../../src/index.ts#L416)、[行内:536](../../src/index.ts#L536)）；诊断通过 innerHTML；扫描用 Promise.allSettled，尚无 revision/Worker 协议。
- [API 封装](../../src/api.ts#L213)：已有块读写、属性读写、资产上传封装；宿主事务/CAS、写回/撤销/行内身份仍待验证。
- [历史计划](../DEVELOPMENT_PLAN.md)：历史记录包含 v0.0.9 热修与 patched registry/导出路线；前后状态和末尾“待启动”有时间线冲突，保留但不重跑。
- [中文 README](../../README.md)/[英文 README](../../README.en.md)：0.1.0 已描述 patched 零 KaTeX、HTML SVG 烘焙与浏览器打印 PDF；后部旧限制仍写导出/预览未适配，需后续按 stock/patched/插件/发布拆分。
- [Release 流水线](../../.github/workflows/release.yml)：tag 触发 bun install/build/release；本轮未运行。
- [转换管线](../../scripts/conversion/README.md)：用于 Obsidian→SiYuan 导入和离线公式校验，不是现成的双向编辑 UI；[资源脚本](../../scripts/fetch-assets.mjs)读网络写资源，不能当纯验证命令。
- `.workbuddy/`：初始未跟踪目录；本轮未读、未改、未删除。

### 本轮工具与执行结果

- 只读读取/搜索：成功；未运行构建、测试、插件、浏览器、Docker、网络下载或外部仓库命令。
- 规划写入：新增[总计划](../ENGINEERING_MASTER_PLAN.md)、[执行状态](EXECUTION_STATE.md)、[决策记录](DECISIONS.md)、本日志；未改源码、配置、历史计划或 README。
- Git：仅读取 `status`/`HEAD`；未提交、未建分支、未打标签、未推送。
- 团队：task-1/2 两项只读基线审计、task-3 规划文档、task-4 独立审查、task-5 定点补充核验均已 completed；规划任务板结案 5/5，不计入实现进度，后者仍为 0/43。
- 审计纠偏：不采纳 researcher 关于“disabledInPublish 阻止集市发布”与“目录中有 ZIP 即已入库”的推断。该字段控制发布页面运行；ZIP/dist 被忽略不等于已追踪，实际 Git 状态另查。新增资产离线校验/体积预算和元数据一致性验收。
- 模型成本：共 4 名 deepseek-flash Worker（2 名初始 researcher、1 名定点核验、1 名独立 reviewer），0 名 sol。费用和输入/输出 token 平台未提供可核对数据，记为不可观测；没有模型升级。
- 成功/返工：规划任务完成 5/5；独立正式评审首轮 PASS（1/1），无阻断返工。收束过一轮长审计，撤回 researcher 的 2 项未经验证推断，落实 reviewer 的 2 项非阻断文档口径修正。未运行功能实现，因此不宣称功能测试成功率或性能收益。

### 计划产物摘要

- [工程总计划](../ENGINEERING_MASTER_PLAN.md)：范围契约、已实现基线、模块/数据不变量、M0～M6、43 项任务 DAG、硬门禁/性能提案、跨仓库/许可/移动/Agent 风险、长上下文恢复算法、总体 DoD。
- [执行状态](EXECUTION_STATE.md)：实现 0/43、所有任务 pending、下次恢复从 E0-01 开始、暂停/权限/外部前置/任务状态定义。
- [决策记录](DECISIONS.md)：11 条 proposed ADR；无一条标记已验证，记录 Worker/CSP、缓存、写回、导出、资源安全、Agent、版本与移动路线待验证问题。

### 重要校正

- 历史导出记录 `9.2 MB → 61.8 MB` 是约 6.7 倍，不是 66 倍；2978 SVG/3211 节点是旧环境样本，不能当当前测试结果。
- 现有 registry/全局模式/自托管资产等已存在能力不重复列为从零开发；新增任务围绕上下文隔离、竞态、编辑/资源/知识库能力。
- “KaTeX 零开销”仅限 patched、完整认领且无失败回退的归因场景；不把第三方 KaTeX 请求或 DOM 计数混同核心加载证据。

### 暂停边界

总体 goal 已创建并立即暂停：`goal-3835341a-cfaa-4a1d-b29c-82f631e1188e`，revision `2`，phase `paused`，activation `disarmed`，`roundsStarted=0`，未来调度上限 `256`。该上限不缩小全计划范围，也不代表截止期限。本轮从未启动 E0-01 或任何功能实现。

两项初始审计在任务板已结算。渲染长审计收束时提出中止请求；为避免继续依赖长历史，新增只读 task-5，以四个源码短区间重新核验，已完成（revision 3）。定点证据支持上下文缓存、诊断分类/安全、finally 清理与 registry 文档上下文/生命周期风险；未经完整环境验证的漏洞利用性、导出依赖实现和性能结论仍保留为未知。独立 reviewer `plan-review` 已返回 **PASS，无阻断**，task-4 revision `6`。核对通过：43 项任务与台账一致、依赖无环/悬空、范围与可选项明确、验收可验证、stock/patched 和外部权限分离、历史数据非当前测试、无自动提交/部署/开工、总体完成口径为全计划实施。

队长落实两项非阻断修正：将 E1-08 的“3000+ 合成文档”统一成 large-unique 至少 3200 个合法公式与双窗口/页签；将状态台账中的规划任务范围补齐 task-1～task-5。reviewer 未运行构建/测试、未核源码/宿主，不能把本次 PASS 当成功能验收。规划交付已结案；总体目标继续 paused/disarmed，不恢复目标、不开始实现。

### 下一次恢复交接

1. 读取 `docs/engineering/EXECUTION_STATE.md`、本计划相关章节、`DECISIONS.md` 和本节最后记录。
2. 确认 goal 已 paused；用户明确恢复后才 resume。
3. 重查工作树/HEAD/AGENTS 与外部 patch 能力；不覆盖 `.workbuddy/` 或其他新改动。
4. 新建并只认领 E0-01，核对外部 patch revision、stock/patched 宿主、测试设备、写回/CSP/许可证据。
5. 由独立 reviewer 审查 E0-01，未通过不得推进 E0-02～E0-04。

## 本轮最终交接检查（2026-11-14 21:57:05 +08:00）

- 调度目标保持 paused / disarmed，revision 2，自动续轮 0；实现台账仍为 0/43，未恢复任何实现阶段。
- task-1～task-5 全部 completed；4 名 Worker 全部 inactive，无后台 job；无需用户终止遗留任务。
- 最终 HEAD 仍为 `7082c6cbba3b751c5c8dd1cd01e9f9a69b01051f`；`git diff --name-only` 与 `git diff --check` 对已跟踪文件均无输出。工作树仅本轮四份新规划文档及原有未跟踪目录 `.workbuddy/`，未暂存/提交。
- 43 项任务已用文本匹配对账：总计划 43 行、实现台账 43 行且全部 pending。此为文档一致性检查，不是功能测试。
- 时间：从本轮请求采样 21:24:34 到本次交接检查 21:57:05，约 32 分 31 秒，包含长文档编写、工具及队友等待，不是工程实现工期或模型纯计算时间。
- 独立审查首轮通过，无阻断返工；费用/token 不可观测，4 flash / 0 sol，纠偏与补充核验情况见本轮记录。
- **交付状态：规划完成、目标暂停、执行停止，等待用户下一步明确指令。**

## 2026-11-15 · 恢复执行批次 `BASELINE-20261115-01`

- 真人于 13:52:37 +08:00 明确要求“继续执行目标，派发subagents开工”，随后提供两张截图并补充公式块高度截断。计划/目标修订 1.1，将 `BUG-HEIGHT-001` 纳入 E0-03 复现、E1-02 缓存与 E1-06 尺寸/容器/导出回归，任务总数仍为 43。
- 读取目标时运行时已 active/armed（revision 3）；显式 resume 回执 already active and armed，无副作用；将 objective 按用户新增缺陷更新到 revision 4，未暂停或关闭总体目标。
- 仓库 HEAD 仍为 `7082c6cbba3b751c5c8dd1cd01e9f9a69b01051f`，分支 main，tracked diff 开始时为空；保留原 `.workbuddy/` 和四份未跟踪规划文件，不暂存/提交。
- 建立 task-6 插件工具链、task-7 宿主补丁、task-8 高度问题定点调查并行 DAG，均已返回；task-9 仅写新增兼容基线 Markdown/JSON，task-10 独立验收依赖 task-9。研究者/审查者只读；外部补丁只读，不以新文件策略推断写入授权。
- 补丁仓库已定位 `D:\Projects\GitHub\siyuan-patch`，HEAD `59cce8100c8c393518c521ac4d01a0a202c51a10`；math registry 基于 v3.8.8，更新版实际适用性、桌面与移动运行均未测，只有 Docker workflow 接入此 patch。
- 当前机器 Docker daemon named pipe 不可达，未启动 Docker/容器；SiYuan WindowsApps alias 不能证明实际宿主版本。以上是环境前置未知，不伪称功能已通过。
- 研究纠偏规则：文件存在不等于被跟踪；独立 CLI 与插件 WASM 不同实现；bun.lock 根清单漂移只是风险而非“必然缺包”；可直接运行 ABI 脚本不等于只可经 build；资产字节与 MB/MiB 要区分。bun shim 版本命令触发注册表解析/TLS失败，未安装，不宣称全程绝无网络尝试。
- 高度问题尚未复现；13pt/11em 比例、overflow、maxWidth 未接通、行内/块级共享缓存均为候选，不能直接据此修改字号或取消裁切。需对相同坐标制实际 SVG/容器几何测量、缓存顺序和烘焙前后数据给出证据。
- 当前实现进度 0/43，E0-01 in_progress；待 baseline 汇编与独立 reviewer 回执后推进 E0-02/E0-04，不将文档编写冒充父任务通过。
- 尚未修改功能代码、配置或外部仓库，未安装/构建/部署/修改真实笔记；本批路由为复用 2 名 flash researcher、新增 1 名 flash host researcher 与 1 名 flash 文档 implementer，费用/token 不可观测。

## 2026-11-15～16 · 高度修复与恢复批次 `LAYOUT-20261116-01`

### 恢复与工作树

- 2026-11-15 用户明确允许重试本地编辑和测试，目标恢复；随后要求提高 subagents 效率，继续 flash 并行。晚间用户要求停止/保存后马上停止新派发；2026-11-16 09:31 +08:00 再次明确恢复。运行时读回目标 revision 8、active/armed；不以旧聊天中的暂停状态覆盖当前回执。
- HEAD 仍为 `7082c6cbba3b751c5c8dd1cd01e9f9a69b01051f`；没有提交/分支/推送、外部仓库写入、真实笔记写入或生产部署。初始 `.workbuddy/` 保留且未读改。多数新增源/测试/文档仍未跟踪，交付时须保留，不能只看 tracked diff。
- E0-01 已经 task-10 独立 PASS，E0-02 契约经修正后 task-20 独立 PASS，总体仅 2/43 已验收；其余任务子项不折算父任务完成。

### 已落地产物与证据

- 资产锁/只读验证器：25 资产、56,668,895 字节，25/25 通过；锁为本地快照，只有 Noto 的本地 SHA-256 与固定官方 SPDX 清单逐字节一致，其余上游身份未闭环。
- 4 份官方 LICENSE/NOTICE、范围清单及 8 项字节/范围测试已随 `public/licenses/` 保存；Inria 遗漏和上游路径/分发路径混淆经 task-25 修复，task-28 独立复核。Noto 完整许可正文随附仍未交付，不能标 E0-04 完成。
- 固定语料含 3200 个独立源、3000 个位置/100 个编译上下文；只验数据，不宣称已全量编译。截图示例尾部逗号已恢复硬断言，许可原文行尾通过 `.gitattributes` 固定 LF。
- 数学块视口并集与固定完整上下文键已接线 `src/index.ts`，几何 helper/task-34 与入口/task-36 独立 PASS；不再跨 inline/block/raw/math 共用源码弱哈希。动态预设与资源依赖失效仍属于未交付的 E1-02。
- 合成真实 Chrome 几何实验：`tmp/layout-probe-20261115-094435.html`，11 案例/150 断言、全部通过、0 远程资源，含生产默认 11 units/em。仅证明 SVG 几何/CSS 单位策略，不代表原截图/宿主完整插件已修复。
- 真实 WASM 固定烟测：`tmp/compiler-smoke-20261115-authorized-1/report.json`，6/6（5 SVG + 1 预期语法错误），SDK 四包均 0.6.1-rc3、23 字体、25 本地 fetch、HTTP 0；清理后的探针单例输出与旧报告 SHA 相同（`tmp/compiler-smoke-20261115-43-single/`）。烟测不访问真实笔记。
- 本地离线候选 Vite 构建曾通过，`dist/index.js` 约 123 kB，新构建产物 ABI 校验满足 220 个胶水键、compiler 80/renderer 153 imports；该构建早于后续呈现/CSS修改，不冒充当前源码候选已验收。
- `package.zip` 逐字节核对四份许可 SHA 通过；缺根 GPL 文本、Noto 全文等已知发行缺口，尚非可发布包。没有安装或上传该包。

### 两类高度问题必须分层

- BUG-HEIGHT-001：只读观察到部分块 SVG viewBox `0 0 138 13` 而墨迹 y≈−0.729、height≈13.729，自身 overflow:hidden，存在真几何裁切。并集修复保存原留白与纵横比，raw 文档的意图裁剪不改。
- BUG-HEIGHT-002：用户后续截图为单行公式靠上、底部大留白。远程获准只读测量发现根 min-height62px+padding8px→70px、SVG≈18.90px、frame≈26.90px，无 inline 作者高度；紧凑样式仅匹配有 `data-render-typst` 且 `data-typst-layout=measured` 的 Typst 数学块，不匹配 raw/skipped、KaTeX、inline 或错误卡。
- task-44 已抽取呈现 helper：root SVG 筛选、主题标记幂等、隐藏节点未测可后续重测，无新增观察循环；task-45 保存紧凑 CSS。task-47 静态 PASS，测试在 worker 沙箱被拒，不能冒充完整执行验收；lead 已另跑合并门禁。

### 2026-11-16 实际验证与当前队友

- 原命令 `node --test --test-reporter=spec "tests/**/*.test.mjs"` 在 workspace-write 中因 spawn EPERM 未运行逻辑；对原命令申请一次 danger-full-access 后 **150/150、0 skip、退出码 0**。同命令后接项目 `tsc --noEmit --pretty false`，**退出码 2，仅 `src/index.ts(102,27) TS2345 Response(Uint8Array<ArrayBufferLike>)` 既有错误**；没有新增分类器缩窄错误。
- task-46 的 `diagnostics.ok === false` 修复已验证项目兼容；task-48 的审查未能运行测试而 release，静态提出实际 byteLength 与超长位置字段边界，不写成 PASS。
- 当前 task-49 生成本地垂直 CSS 浏览器夹具；task-50 已修诊断真实 TypedArray slots 长度/位置字段限额，33/33 单项测试由实现者报告，待独立复审；task-51 清理过期 measured 与非 style 首子元素风险正在实施。三者写作用域互不重叠，均为 flash。
- 最近 150 项结果早于 task-50/51 新增回归，不能沿用为新版本全量测试；待写入停止后重新执行合并门禁。没有 remote 写入权限，不会用生产笔记注入实验样式。
- 模型费用/token 未提供可核对计费，记不可观测；本批 flash 实施/审查，无 sol 升级。返工来自独立复审发现的缓存重测、协议边界、类型兼容与许可清单问题，已按任务保留，不以实现自评替代验收。

### 后续最小批次

1. 等 task-49/50/51 写入完成；lead 用本地 Chrome 执行高度 CSS 实验并保存实际 JSON。
2. 独立复审诊断分类器修复和块呈现小修，运行最新合并测试及类型检查；失败则新修复任务。
3. 如本地证据通过，重建候选并核对许可/ABI，仍不安装或部署远程。真实插件端到端/跨端/性能与供应链未闭环项保持未完成。

## 2026-11-16 · 自动续轮 4 `OFFLINE-20261116-02`

- 目标读回 revision 9、active/armed，已启动第 4 轮；范围仍为 43 项，已阶段验收仍仅 E0-01/E0-02（2/43）。未提交、未推送、未部署、未改真实笔记或外部仓库。
- task-59 锁驱动资产获取实现并由 task-64 独立 PASS：25 项来源与 SHA-256/size 锁对应、下载先验后原子写、坏流/超量/超时不写目标、离线模式零 fetch；Noto 固定已核对 commit，删除默认第三方代理。22 字体 URL 的 tag 仍可变但不再信任任意非空字节，本地快照与上游身份分开陈述。
- task-60 渲染恢复经 task-64 独立 PASS：同节点同 key 在途去重、旧结果与旧 finally 不影响新请求、异常清渲染/布局状态并安全标旧图过期；inline query 明确 pt/非负/有限检查，不因缺 query 永久卡死。尚无全局串行编译/Worker，脱离 DOM 节点仍可白做提交等边界保留。
- task-63 许可测试可移植修复：法律正文/GPL/元数据 6 项始终执行；无本地字体时仅真实字节/name 比较 3 个顶层+1 个子测试 skip，损坏字体必须失败。本地有字体全部通过；实现者另有独占临时无字体与损坏字体探针记录，独立 reviewer 本次确认代码与有字体路径。
- task-61 SDK 许可正文验证通过，但发现 CRLF 原文被通配 LF 属性转换的必修问题；已添加 `public/licenses/typst-sdk/LICENSE -text`。`git hash-object --path=...` 与原字节 Git blob 都为 `c666e8dd9d6114642b3366029020f04712b96c33`，7/7 SDK 测试通过，未改法律正文。
- task-62 新增 typecheck/build:offline，并在 build/build:offline 中强制 fetch/离线验证→verify-assets→tsc→Vite→ABI。未改 lockfile/旧 release 工作流，也未运行依赖安装。
- root 实际合并：`node --test --test-reporter=spec "tests/**/*.test.mjs"` 为 **250/250、0 fail、0 skip、exit 0**；全仓 `tsc --noEmit --pretty false` 为 exit 0；`node --run build:offline` 为 exit 0，资源全复用零下载、26 modules、220 胶水键、compiler 80/renderer 153 import 全满足。
- 新候选：`dist/index.js` 135023 B，SHA256 `233815a5d56551bb3bcd0f7c292b8c1401f8992c7a9c7f8b1066cb6911373a50`；`package.zip` 35072931 B，SHA256 `d244e9bc70c17b2dff159495ff740db3af9e42d0c05d89c6f0054b7b9b7f87f9`。ZIP 50 项，根 GPL/四上游字体文本/Noto LICENSE+COPYRIGHT/SDK LICENSE 共 8 项逐字节哈希一致。
- 完整快照见[离线候选证据](evidence/LAYOUT-20261116/offline-candidate.json)。此前无根 GPL/Noto/SDK 的旧 dist 风险不再适用于本候选，但完整发行许可合规/上游认证/锁重现仍不作通过声明。
- 首次实际抓取用户给定固定 Typst Mate 提交的 LICENSE，确认为 Apache-2.0（末尾 Copyright 2025 azyarashi）；本轮未移植该项目源码，不能把功能设计参考冒充代码移植。以后如迁入具体代码须保留对应归属/NOTICE。
- 当前仅两名 flash Worker 分别实现 task-65 字节预算缓存、task-66 串行上下文；写作用域独立，均先做纯模块不接 index，完成后由 task-67 复审。模型费用与 token 不可观测，未升级 sol；不为等待创建无关工作。
- 本地 CSS 高度浏览器实验仍 unverified：结果读取先前被安全复核阻止，不换工具重读。远程环境没有安装候选，不宣称截图已修复。

## 2026-11-16 · 自动续轮 4 收口 `SERIAL-BROWSER-20261116`

- task-65/66 纯模块分别通过 task-69/67 独立审查（50/31 tests），task-68 接入 16MiB UTF8字节 LRU、完整上下文键、懒创建单实例串行租约（rotate400、queue4096），新增13组合测试。task-71 最终 PASS：初次 stop 推理误报已被实际 gate resolver复核撤回，不修改源来迎合误报。所有旧runtime守卫使用局部stopped，卸载清缓存/observer/timer/style/ownedAPI，旧回调被拒；eventBus off/100轮内存与Worker强回收仍未验收。
- root 接线后378/378、tsc0、离线构建0/ABI0；随后仅基准/夹具工具修改，最新 **386/386、0 fail、0 skip、tsc0**。当前dist/index.js 140662B，SHA256 `241e3d9338927d21a8f7bed13d1c28218c10e2b07eecd60c4000562bb1865d40`；ZIP35074231B，SHA256 `61671f4a3a71f394484d4d4a8e1398372871932a9b51903786af710085fa97bd`。未提交/发布/远程安装。
- task-70/73 基准入口后root实际跑unique3200×5，16000/16000success，临时源16000/16000释放，HTTP0；串行同实例各轮耗时5.05/6.71/7.29/9.01/10.22s，RSS采样从约339MB init到约676MB end（非峰值、非30分钟趋势），说明需要Worker/缓存/回收而不是性能验收已完成。
- 五轮repeat旧汇总exit1：每run已正确3000success/100compile/2900hit，但总compiled500被错比全局union100，且svgMax被求和。task-75改为sum每轮独立编译分母、全局union单列/max取最大，5新回归；task-77独立PASS。原失败报告不改写，新repeat3000×5为15000success、500compile、14500hit、500/500临时源释放、HTTP0，maxSVG17794。五轮run347.71/218.10/150.68/128.38/117.01ms；不是用户编辑延迟或完整导出体积证据。
- task-72/74隔离loopback真实CJS夹具通过安全审查。strict CSP保留默认：真实候选初始化空文档0资产请求，加入固定用例后SDK compiler builder new Function被CSP拒绝，8节点均有安全基础设施诊断；实际卸载style/API/registry归零，服务停止。失败不冒称高度通过。
- 用户明确选择仅本地SDK兼容实验，允许127.0.0.1合成页显式unsafe-eval，不改远程/全局策略。task-76增加--legacy-sdk-eval与mode警告，strict不变，17tests；task-77独立PASS。
- root在compat夹具加载同一真实候选/两WASM/23字体：初始0资源；7cases/8nodes，5measured块viewBox覆盖getBBox墨迹、顶部底部各8px。a+b块34.90px、Riemann示例38.03px、矩阵63.41px，raw skipped、inline基线独立、error纯文本且无SVG。成功SVG中仍有SDK脚本元素，SVG净化列下一批，不将诊断安全当整SVG安全。
- 卸载后style=false/modeApi=false/rendererNames=[]；mock 4事件监听保留但停止守卫已审查。两次loopback服务均已unload并kill、作业输出已收集，无运行server。快速编辑/真实SiYuan/移动端/100次生命周期尚未验收。
- 最终TCP清理复查发现Windows下job_kill只停了pwsh、两个Node child仍监听。已核实PID53840/45956、命令行确为本轮plugin-fixture-server、绑定127.0.0.1后仅Stop-Process这两个owned PID，最终16927/10034端口监听为0。不能把后台job killed当作子进程已清理。
- 截图写文件因Chrome MCP workspace roots拒绝，未换工具/路径重试；没有截图文件，不伪造图像。实际度量/候选身份见[browser-candidate.json](evidence/LAYOUT-20261116/browser-candidate.json)，基准见[large-benchmark-summary.json](evidence/LAYOUT-20261116/large-benchmark-summary.json)，CSP边界见[legacy-sdk-csp.md](../compatibility/legacy-sdk-csp.md)。
- 本轮16名不同flash队友（low/high/max，部分复用续工），0名sol；费用/token不可观测。正确性返工包括一处SDK许可行尾、一处无字体CI分层及多轮统计bug，均留原证据。长文件规模债记作软风险，不以压行掩盖代码。
- 目标revision9仍active/armed、阶段签收2/43。E0性能框架/许可来源风险仍需M0独立签收；下一轮按总计划推进安全SVG/订阅调度/Worker，不新增生产/真实笔记/外仓写入权限。

## 2026-11-16 · Next 改名与集市准备 `NEXT-20261116`

- 真人要求插件改名 `siyuan-typst-plugin-next`、修改仓库作者、维护 CREDITS 并准备思源集市发布；经 ask_user 明确确认 repo/主页 `https://github.com/LeonhardtHUST/siyuan-typst-plugin-next`、维护者 LeonhardtHUST、同步本地 origin。upstream 保持 Clouder0 原仓库，物理工作目录不移动。
- task-78 只读核对官方 Bazaar/插件示例规则：新 name/repo 走新增包而非接管，原条目不删除、统计不自动继承；`disabledInPublish` 是网页发布服务开关，不影响集市登记；BCP47 标签改为 zh-CN。公开新仓库 API 返回404，仅记未确认公开，不自动创建仓库。
- root 对齐 package/plugin name、repo/homepage/bugs、author、contributors、displayName=Typst Next、关键词与icon/preview声明；GPL不变。Bun workspace name/四SDK直接声明同步且保持原解析表，未安装或虚称clean frozen-lock成功。
- task-79 创建 CREDITS，保留Clouder0/frostime模板、Typst/SDK、23字体及继承图片来源/许可，区分设计参考TypstMate与未复制其源码；root核对并修正历史Git作者日期与README本地图片表述。根GPL法律原文/第三方文本哈希未改。
- task-80 将style/windowAPI/registry身份隔离为Next，不动持久公式前缀与文档custom属性。README双语使用新身份，明确先停旧插件、设置不自动复制、实验状态与安全兼容边界。原示例图改为随包本地副本，并标原项目而非Next验收截图。
- 新MARKETPLACE/RELEASE_NOTES说明新增包提交流程、权限与分发同意、公开仓库/真实宿主/成功SVG/CSP/传递许可/frozen-lock等发布前置；未将候选归档检查通过等同正式上架安全。
- task-81 Vite加入CREDITS/MARKETPLACE/RELEASE_NOTES/asset随包，public提供空index.css；有界只读check-release检查元数据/语言/PNG预算/25asset哈希/ZIP CRC及全文件集合SHA；新增21tests。workflow改为手动默认prepare，显式publish才检查repo、既有tagvversion、同构建commit、Release不存在及checksum后创建普通Latest，不触发真实workflow。
- task-82身份归属独立PASS（60专项tests+tsc0）；task-83候选/门禁独立PASS（21tests+realarchivecheck+35独立探针）。root发现checker错误文案将disabledInPublish解释成禁止集市，已修正并新增正/负断言，21tests重跑通过。
- root最终 **412/412、0 fail、0 skip、tsc0**；`node --run build:offline`0、ABI0（compiler80/renderer153 imports）、`node scripts/check-release.mjs`0。ZIP57entries/48files/57326211B解压正文，25asset全通过；preview2120x1608为推荐尺寸warning而非失败。未运行clean Bun install或GitHub CI。
- Next候选ZIP35193721B，SHA256 `039b58bac2343fb8496fdbb2fbad13b7fdedcd817e49530d9fe4b8abd4d436ee`；distJS140717B，SHA256 `603b713c04a00036c43d78fd9d8ed2b4c2397df3be7ae7dcb3e4fbaff3c7bb5f`。新独占目录 `tmp/release-candidates/siyuan-typst-plugin-next-0.1.0-20261116/` 冻结ZIP/SHA256SUMS/三份发布文档，避免后续构建覆盖。
- 证据见[改名与集市准备](evidence/NEXT-20261116/release-preparation.json)。所有6名flash队友inactive、0名sol，费用/token不可观测；无新增后台job，未改.workbuddy。没有commit/tag/push/远程仓库创建/公开Release/BazaarPR/生产部署。
- 总目标 revision10 保持active/armed，43项总范围不变、阶段验收仍2/43。此次“改名与本地发布准备”完成不代表43项或E6完成；后续继续成功SVG安全、调度与Worker并关闭发布前置。

## 2026-11-16 · Round 5 静态 SVG、M0 框架与 Worker 协议

- goal revision10 active/armed；原43任务不缩。task89对E0-03 conditional的G1～G5已由90/91关闭，task92独立重算84/84源码哈希后PASS，E0-03签收，累计3/43；E0-04未签，M0总体仍未全完。六类固定语料已补resource-project，所有资源/VFS/多页期望明确uncompiled/not-run，合成字体不是有效字体。
- task85实现订阅/去重/优先级aging/独立取消与背压，task88 PASS；root按counterexample补95时钟失效queued不结算问题，39tests、96独立PASS。仍为纯模块，未接主流程或真实WASM抢占。
- task84净化初版46tests通过但87安全FAIL：B0 native解析事件属性已触发CSP检查；B1输入样式全局作用域与style删除后的dangling refs。93改parse前词法事件拒绝、全删输入样式、fresh scoped可信主题与短ID/实际存活引用映射；94窄profile独立PASS、60tests。原FAIL和CSP证据保留，不声称通用SVG沙箱。
- root新内存编译/新Native页：默认SDK SVG夹带未转义&的JS，不合法XML，3golden被拒不算兼容成功。验证SDK data_selection后固定body/defs=true、css/js=false，新3golden XML合法、几何前后一致/有paint，策略15/15、CSP0、外请求0。不HTML回退、不放宽生产CSP。详见[策略演进](evidence/SECURITY-20261116/native-static-svg.json)。
- task97把静态选项、4路mountSanitizedSvg(importNode/replaceChildren)、XMLSerializer缓存xmlns、旧SVG scrub、textContent主题接入；98 FAIL指出几何在提交后才验/invalid block仍cache，以及旧图重新净化缺主题。103增加precommit几何、block invalid回滚/不缓存、旧图幂等B3主题与static-v2策略隔离；104 68tests+独立probe+types PASS。两轮必修返工均留原结论。
- task99 Worker v1协议实现；root101纠正Diagnostic.range从无依据offset对象为raw string|null（含UTF8预算），102 WeakSet追踪独占副本使raw cache不能误入transfer list；100 41tests/strict/10独立probe PASS。只是协议，未Worker运行/异步SHA认证；初始化预算会话继承、请求/响应格式关联、deadline计时和可选字段undefined语义留运行时适配，不假称后台迁移完成。
- root真实开发CJS候选loopback mock：空文档资产0，7cases/8nodes后25资产；7成功SVG均static-v2、script/foreignObject0，5数学块上下各8px；a+b32px、Riemann36.95px、matrix62.54px，raw仍skipped另处理。受控import故障去data-width时旧SVG同对象保持连接/可见B3填色、key清/诊断stale；恢复后新SVG成功；去旧policy再制造编译错，重净化旧SVG仍相同viewBox与RGB填色。见[真实候选夹具](evidence/SECURITY-20261116/production-fixture.json)。
- 浏览器unload调用被工具复核拒绝，未换接口/关闭页来绕过，不标卸载PASS；页面仍加载。已核PID18720命令及127.0.0.1:30831监听归属后仅停本轮Node，最终PID不存在/监听0；job pwsh-3093bfaaf8c1485c有意终止为Windows exit1，不是测试失败。
- 两名实现者报告了违反prompt的旧tmp SVG取样，已明确撤回这部分断言，不用其作实现/验收来源；新fake fixture改SYNTHETIC命名，root独立新内存编译与原生DOM才作golden证据。今后Worker禁止任何现有tmp样本读取，即使目录名含authorized也不构成授权。
- 最终602/602、0fail/skip、项目tsc0、离线构建0、25asset完整性、ABI80/153、归档检查0；README新增静态profile限制并去掉raw支持任意Typst承诺。JS164122B/SHA12092be900a66492945476b510c9cab665847527221cca3a30dcb2156addcdd1；开发ZIP35201308B/SHAf84722f3fce1fa0d972b5f13a15c714de41f98266a20246e0525caf8d8edb3fa。先前039b58ba…冻结候选不改。源码与命令见[最终具名验证](evidence/SECURITY-20261116/final-verification.json)。
- 本轮15名新增flash（部分续用复审）、0sol；实际费用/token不可观测，2个必修返工批次。所有队友inactive、无运行Node后台job。无commit/tag/push/远仓创建/Release/集市PR/真实笔记写入；.workbuddy未读改。下一轮继续可信Worker运行/侧构建与调度接线，保留所有未关闭宿主/生命周期/资源/跨端门禁。

## 2026-11-16 · Round6暂停与无上下文状态转移

- 用户要求立即停止所有subagents并暂停；随后只要求冻结进度、撰写状态转移报告、保留goal/TODO。goal实时读回revision11、paused/disarmed、roundsStarted6/max256；未complete、未resume、未改总43项范围，已签仍3/43。
- 本次冻结准备核实全部队友inactive、job_list为空；未新建/启动子代理、未测试/构建/安装/SDK/WASM/浏览器/发布，只读状态与指纹并写文档。
- Round6已有105后端/106客户端协议/107构建准备；109独立客户端85项PASS、111默认环境36项prepared PASS；112相对URLdot段窄修17项定向通过；真实C侧Vite/Worker/WASM未运行，110组合根接线未开始，index仍主线程SDK与SerialContext。
- 108后端初审FAIL：UTF16分类与UTF8协议预算不一致造成出站终态静默丢弃，以及strict nullable header错误。113修复已实现，自报47项/strict0；114独立复审被用户interrupt、无closing/无PASS。保留板上in_progress作为中断阶段，不伪改completed。
- D盘ENOSPC经校验将48个generated dist文件+开发ZIP迁C独占备份，旧ZIPf847…与冻结ZIP039b…均保全；D根dist/package.zip不再存在。只读确认计划worker-build/dist不存在，不把路径缺失当产物丢失。详细位置/恢复与风险见交接报告。
- 原环境变量测试先被never原生门拒绝；用户改ask后原样执行出现Node spawn EPERM、ENV_TEST_EXIT=1（测试文件没执行）。随后原样danger-full-access一次性重试tool call aborted，未产生成功授权/执行证据；此后立即暂停。不能以聊天同意或改命令绕过。
- 新增[HANDOFF.md](HANDOFF.md)自包含交接、[goal-and-todo.json](handoff/2026-11-16-paused/goal-and-todo.json)完整goal/原TODO/105～114检查点、冻结manifest绑定指定现有源与artifact摘要；manifest不是源码备份。原TODO保留1completed/1in_progress/3pending，in_progress不表示暂停期间允许运行。
- 更新EXECUTION_STATE顶部和后续入口为paused；原历史日志/FAIL/测试快照不覆盖。新agent必须等待用户新的明确恢复指令，再读实时goal revision和板revision；不从本文或ready任务自动续工，不gitreset/clean，不丢未跟踪文件，不读.workbuddy或旧受限SVG/height。

## 2026-11-16 · Round6 恢复与 Worker 接线 `WORKER-WIRING-20261116`

- **目标与 goal**：22:21 真人指令“继续工作”。原 goal 读回为空，无法 resume，按原文 43 项范围新建续接 goal `goal-78afb4fa-f909-47cd-8a59-ba21bb4d7fe4`。恢复前核对：HEAD `7082c6c…`、152 项冻结指纹全部一致、D 盘可用约 1.5GB、全仓基线 716/716 且 tsc 0。
- **任务板**（新板，task-1～10）：
  - task-1：独立复审被中止的 114。113 出站修复 PASS（原 108 反例全部重跑通过）；112 URL 窄修 FAIL，原因是绝对 URL 末尾单独的 `?`/`#` 会被放行。FAIL 保留在板上。
  - task-2：组合根接线。新增 `src/typst/worker-service.ts`，`src/index.ts` 删除主线程的 SDK、SerialContext 与临时源编译路径，块和行内渲染改走 Worker；旧接线测试改为等价的新不变量。第一个实现 Worker 无回报失败，换新 Worker 重开后完成。
  - task-3：独立复审 PASS（Opus）。首个复审员无结论失败，重新派发。
  - task-5：修复 `?`/`#`。22:53 有身份未明的执行者改了 worker-url.ts、worker-runtime.ts 和两个测试，没有改动前副本；lead 补改 protocol 并加反例；另修了 worker-service 测试的偶发失败（固定轮数改为有上限的轮询）。
  - task-6：复验 PASS。用改动前的旧探针原样重跑，`url.mjs` 失败数从 2 降到 0，出站行为逐项不变。
  - task-7：过期请求的 AbortSignal 接线（取代或 invalidate 时 abort）。
  - task-8：边界加固，包括 bundled URL 的 `?`/`#`、runtime 拒绝凭据、`messageTruncated`、180s 初始化、missing-result 映射和接口文档。
  - task-9：复审 PASS。
  - task-10：取消宽限期 10s（避免硬杀热 Worker 后重传约 54MiB 资产）、显式 undefined 的默认值、abort 顺序测试、文档修正。
- **实际命令与结果**：
  - `node --test "tests/**/*.test.mjs"` 连续 3 次 755/755；`npx tsc --noEmit` 0。
  - 每个加固点都做了单点变异，对应测试均 exit 1。
  - C 盘 `typst-next-worker-candidate-20261116-234937` 下 `npm run build:offline` exit 0；ABI（读 typst-worker.mjs 胶水）0；`validateRelease` 显式传入全部路径，0 错误，2 条既有警告。
  - 严格 CSP 的 fixture 加 agent-browser 烟测：懒初始化、7 个用例 8 个节点、无不安全节点、快速改写收敛到最后内容、错误恢复，HTTP 每个路径只请求 1 次。**没有调用 fixture 的 `unload()`。**
- **证据**：[worker-wiring-candidate.json](evidence/WORKER-20261116/worker-wiring-candidate.json)，内含 28 个源码指纹和 3 个产物的 SHA。index.js `7a221c42…`，typst-worker.mjs `01a2d775…`，package.zip `0ec0e210…`（35236449B）。这是本地候选，不是发布包。
- **观察到的既有问题**：raw 块 “Typst” 的下伸部分被裁（模板与布局未改，判断为既有问题，留给 raw 裁剪任务）。
- **未关闭**：实际 SiYuan 宿主与 CSP、慢网络 180s 实测、浏览器硬超时/重建/换池、卸载与 dispose、多窗口/移动端/内存、Node 24。E1-04 及其他父任务未签，已签仍为 3/43。
- **Worker 与成本**（实际计费和 token 不可观测，不伪造数字）：DeepSeek Flash 共 5 次，分别是 subagent_deep 2 次（其中 1 次失败）、subagent 1 次、subagent_review 2 次；Opus 3 次，分别是 114 复审、110 复审失败 1 次、110 复审重派 1 次。Opus 用于 114 和 110 是因为它们是主线程迁移的签字点，前一轮已有中止和 FAIL 历史。Sonnet 0 次，Sol 0 次。返工：1 个 FAIL（112）修复后复验通过；1 个偶发失败已修复；2 个子代理无回报失败，均换新代理重开。

## 2026-11-17 · E0-04 条件收尾 `E004-CLOSURE-20261117`

- 补录前轮：task-11 核对 25 项上游资产，task-12 删除 4 个未引用依赖并对齐 Bun 锁，task-13 生成 JS SBOM 与产物构成。按锁安装后 Vite/Rollup 为 5.4.20/4.52.0，Worker 摘要为 `f5bbcc0e…`，不再沿用安装漂移时的 `01a2d775…`。
- CLI 原生独立审查先 FAIL（WASM crate 与 Typst NOTICE 缺口），补齐后为 PASS-WITH-CONDITIONS。两次审查及实现者的限制分别保存在[审查历史](evidence/E0-04/review-history.json)；CLI 代理不计为本 DSH 团队成员。
- 本轮 task-14 修正当前执行状态和过期的暂停顺序；兼容性分析、inventory 与 MARKETPLACE 同步列出 OBL-14、GPL/MPL 对应源码、seahash 声明的 E6-02 公开分发前条件，不把任意源码 URL、书面承诺或解释获取失败当成履约。
- task-15 已生成[具名候选证据](evidence/E0-04/sign-off.json)：171 项输入指纹、22 份许可随附文件逐字节一致，候选位于 C: 独占目录 `typst-next-e004-verified-20261117-082359`。JS 为 `7a221c42…`、Worker 为 `f5bbcc0e…`、ZIP 为 `7d66c53b…`（35,506,859 B）。旧候选与根目录旧 SHA256SUMS 未改。
- 本轮实跑 772/772、0 fail/skip，类型检查 0，frozen-lock 安装 0 且锁摘要不变，离线构建/ABI/发布检查均通过。发布检查保留 preview 尺寸和 disabledInPublish 两条既有警告。
- 执行记录：最初证据脚本写入被 native never 拒绝，未换工具绕过。真人切为 ask 后原样重试成功；workspace-write 下临时日志与管道被拦，均按工具要求对原命令申请一次性放行。第一次构建入口误写 npm.cmd（本机为 npm.exe），未启动构建；保留修正后的失败记录。另修了临时采集脚本的 Windows file-URL 导入，两次问题均未改插件源码，也未把旧 LASTEXITCODE 当构建成功证据。
- 文档 Worker `e004-close-docs`（Flash）和 `e004-docs-retry`（Sonnet）均在认领前无回报失败、未写文件，因此由 lead 接管局部修改。最终独立复核为 task-16，未出结论前 E0-04 保持 review、总进度 3/43。
- 本轮调用：Flash 2 次（含只读复核）、Sonnet 1 次，Opus/Sol 0 次；常规证据复核不需要 Opus 签字档。当前工具面没有 team_usage，三个成员的输入/输出/缓存 token 和费用无法取得，未填估算数字。任务板保留所有失败与返工记录。

### E0-04 签收回执（2026-11-17）

- task-16 / `e004-final-review` 已给出 PASS：复算 171 项输入、3 产物、6 日志指纹，核对 22 份法律文件以及 ZIP 内 64 文件与 dist 逐字节一致；自行重跑 tsc 与发布检查均 0。reviewer 的测试/ABI 重跑被其沙箱或审批策略阻止，因此对应结果是对绑定日志与退出码的独立核对，不写成独立重新执行。
- task-17 据此将 E0-04 工程审计签收，累计 4/43、M0 完成。OBL-14、GPL/MPL 对应源码、seahash 声明仍是 E6-02 公开分发前的未关闭项，未授权发布。
- 签收后只提升 inventory 的阶段元数据；旧审查摘要与新摘要均记录在 sign-off.json。170 个其他输入和三个候选产物不变；没有重建或改写候选包。原 goal 目标中的 3/43 是续接时的历史前缀，实时进度以本台账和签收证据为准，总体 goal 保持 active。

## 2026-11-17 · M1 模板与宿主适配子批次 `M1-ADAPTER-20261117`

- task-18 只读核验指出：模板仍内联、registry 缺少主动回调驱动，单测多为源码正则或 fake SDK。lead 保留总计划 E1-01 的 registry/DOM 回归要求，没有将其全部推给 E1-06；实际宿主与生命周期仍单列。
- task-19 从 E0-04 指纹匹配的 index 捕获 24 组完整源程序，含 CRLF、CJK、emoji 和替换字符，golden SHA `7fe7dea378f8250aefd556ad0bd4b790072ff75d0ccd1aa27661467145e7645b`。task-20 抽取纯 `math-source-template.ts`，输出逐字节不变，cache preamble 和行内 baseline 策略不变；lead 标准定向运行 27/27。
- task-21 为现有回环夹具添加固定 legacy/stock/registry 枚举。stock 无注册 API，走观察器；registry 用真实插件注册的 canRender/render，并记录单次回调与行内边界。lead 标准运行 30/30。原 CSP/资源路由/卸载函数未改。
- task-22 新增可重复浏览器命令与纯单测。实现者曾在浏览器权限失败后改 USERPROFILE 探测，并改 isolation 运行测试；这些结果不计入验收，探测目录也未清理。lead 按正常用户环境和标准命令重新验证，不采信替代入口结果。
- 正式首轮：沙箱拒绝 `.agent-browser` 写入，保留 `tmp/host-adapter-smoke-o7Kkse/result.json`；原样一次性放行后真实运行发现驱动误用 `fixture.summary()`，保留 `tmp/host-adapter-smoke-O1Ti4f/result.json`，没有覆盖或当成插件失败。
- task-25 修驱动为真实 `fixture.api.summary()`、canRender 的 rows/trace、render 的 boolean/trace，并新增 VM 契约测试、scan fail-closed。lead 实跑先为 22/23，修正测试替身的 DOM Attr 列表形状后，标准命令曾被宿主复核拒绝；停止并告知用户，真人要求“重试”后原命令执行成功，23/23。没有通过其他入口或代理代跑被拒命令。
- 最终实跑：全仓 809/809、0 fail/skip，tsc 0，离线构建/ABI/发布检查 0。产物在 `tmp/m1-validation-20261117-0930`，index SHA `edd0e86d…`、Worker SHA `f5bbcc0e…`、ZIP SHA `8f71e0e2…`（35,506,922 B）。
- 浏览器回归 `tmp/host-adapter-smoke-MqrjHL/result.json` 两模式均 ok：初始 7 SVG+1 编译诊断，编辑后 8 SVG，CJK/矩阵/raw/行内可见；registry 纯 canRender 为 8 次、render 0、资产请求 0；两次 render 累计 16 回调、2 行内边界；每模式 25 项资源与 Worker 各请求一次，共 28 HTTP。没有调用 unload，自有浏览器和服务器均关闭。
- 具名证据：[adapter-regression.json](evidence/M1-20261117/adapter-regression.json)，含 106 输入、3 产物与浏览器文件指纹。task-26 模板/夹具只读 PASS；1600ms 门槛只是时间条件，不是兜底扫描完成信号，不证明真实 SiYuan 路径互斥。task-24 最终子批次复核已 PASS：106 输入、3 产物、6 日志、85 浏览器文件指纹一致，独立契约测试 23/23；全仓/构建/ABI/浏览器结论基于绑定日志复核，未重跑。只接受该子批次，E1-01 未签，总进度保持 4/43。
- 本批次路由：Flash 7 次（普通检索 1、实现 4、只读复核 2），Sonnet/Opus/Sol 0 次；未使用峰时高难度升级。首轮驱动返工 1 次、VM 测试替身窄修 1 次。当前工具面无 team_usage；m1-readiness、m1-templates、m1-host-fixtures、m1-smoke-command、m1-smoke-api-fix、m1-source-review、m1-adapter-final-review 的输入/输出/缓存 token 与实际费用均无法取得，未编造统计。

## 2026-11-17 · 授权隔离 stock 宿主回归 `STOCK-WEB-20261117`

- 真人明确选择“准备全新隔离测试环境”：允许下载、运行 stock SiYuan，只用独立临时目录中的合成工作空间，不开默认笔记、不安装生产目录；后续另明确允许不使用 agent-browser 的 allowed-domains Worker 包装来做正常浏览器复测，stock CSP/鉴权/沙箱未放宽。
- task-28/29：固定官方 v3.8.8，tag commit `bfe36100…`；Windows installer 237,890,808 B、SHA `dd96a360…` 同时匹配 GitHub release digest 与官方摘要清单。未执行安装器，仅提取头部/目录 CRC 正确的内嵌 7z，系统 bsdtar 检查 1591 条目，无穿越或链接后解包到 repo/tmp 独占目录。
- task-30：纯内核显式 `--workspace`、`--home-dir`，不启动会触全局配置的 Electron 外壳；只监听 127.0.0.1:16806 与其固定端口代理 127.0.0.1:6806，版本 API 为 3.8.8，networkServe=false、sync.enabled=false。默认 `.config/siyuan` 只检查目录元数据，未读取内容；初次比较受 PowerShell 自动日期转换影响误报，立即停进程后用精确 UTC 字符串确认未变。
- 原生 Web UI 经本次随机测试口令解锁、信任集市并启用已复制的本地候选；未手动构造 Plugin、未注入 mock loader。新建独立合成笔记本及两篇文档。普通 KaTeX 控制文档块/行内均显示，Typst 字体/WASM/Worker 请求为 0。
- 首次 Typst 回归发现真实鉴权问题：client 锁资产用 credentials omit，stock 的受保护 `/plugins/` 返回认证跳转；相同路径 same-origin 则 200。task-33 改成同源会话请求且保持 redirect error/摘要/预算；runtime fallback 同步补 redirect error。task-34 独立源码 PASS，定向 93/93；lead 全仓 813/813、tsc/离线构建/ABI 0。原失败保留。
- agent-browser 的 allowed-domains 对 Worker 做 bootstrap 包装，导致脚本 location URL 异常；用户另授权正常会话后 Worker 构造器为 native，资源均可加载。该工具干扰不作为生产入口缺陷，不为它修改 worker-entry。
- 原生正常 Worker 的 CJK 截图暴露“间”缺字：新 Worker 原始 SVG 的 path/use ID 为 `gx6V1En+n`，净化器不允 `+`，实际输出丢 href。task-36 的 Flash 中途失败只留正则；lead接管后只放开实证 `+`，不放开 `/`。新增 4 对抗/回归用例，定向 94/94，全仓 817/817、tsc/构建/ABI 0；task-37 独立 PASS 并做内存变异验证（撤掉 `+` 只失败 4 个新例）。原生诊断重扫后该 glyph 非空 817×922，中文截图完整；这是字形修复证据，不是冷启动通过。
- task-35：一次重载自动在约 1s 出图，因此最初单快照不能判永久失败；但最终候选另一启动持续无 shadow，额外有界 6s 采样仍 0 SVG。原生 API 修改两个已知合成块并读回正确后，a-b 块又在 8s 内丢预览，修正矩阵可恢复。task-38 已用峰时 Sol 路由处理 host 异步回填/gate/提交竞态；要求先行为反例、提交前验证当前有效 DOM 后重建 owned preview，不加轮询或新定时重试。
- 原生失败/阶段证据：[stock-web-regression.json](evidence/M1-20261117/stock-web-regression.json)、[准备](evidence/M1-20261117/stock-host-preparation.json)、[隔离启动](evidence/M1-20261117/stock-host-runtime.json)、[冷启动分析与复现跟进](evidence/M1-20261117/stock-cold-start-risk.json)。候选旧失败、工具干扰、字形缺陷分开保留。全部自有浏览器与各次测试内核已停止，未调用 plugin unload；不是 dispose 验收。
- 路由：本批 Flash 6 次（官方参数研究、原生 API 研究、资产窄修、资产复核、CJK 实现失败、CJK 复核），Sol 2 次（task-35 只读竞态定位、task-38 并发提交修复，均标记峰时路由），Opus/Sonnet 0。费用/token 工具不可用，逐成员输入/输出/缓存未估算。总进度保持 4/43，真实 stock 冷启动/编辑仍在返工，patched 与桌面外壳尚未验证。

### stock Web 子批次收口（2026-11-17）

- task-38 先实跑旧逻辑 24 例中 10 fail，再引入 owned preview helper：异步提交前重新取得当前 shadow、补直接块根 childList，按真实容器/父节点过滤自有插入，未使用轮询或诊断负缓存。行为测试扩到 50 例，覆盖 pending/settled 回填、cache、raw/inline、stale/abort/stop/detach/outside-root、显式诊断重试和 last-good。task-39 的两个 Flash reviewer 无 closing 失败；峰时 Sol 重派独立 PASS，最终定向 91/91、tsc 0。
- root 发现新行为测试静态 import npm typescript 会破坏 unit-only CI，task-42 改用 Node 内置 stripping 与受控 import/export 绑定，保留所有 50 行为例并加 bootstrap 正负例。拒绝第三方包解析的独立 hook 下 51/51，全仓最终 **871/871、0 fail/skip，tsc/构建/ABI/发布检查通过**。这只在本机 Node 26.13.1 实跑，不冒充 Node 24 或 GitHub CI。
- task-40/41 根据锁定 SDK 的 `STANDARD_NO_PAD` 生成器证据补齐内部 ID 的 `/`，仍仅 exact 存活片段映射到新安全 ID，旧外链/编码/事件边界不变；新增 2 例，独立 96/96，去掉 `/` 的内存变异只失败 2 新例。
- 最终原生 stock Web 正常 Worker、原访问鉴权和未改的宿主策略下，连续 **3 次前端重载**自动达到两视图共 14 SVG+2 预期编译诊断；原生更新两个已知合成块并读回后自动达到 16 SVG、0 诊断，无手动重扫。CJK glyph14 以新安全 href 显示 817×922 非空几何，25 项资产+Worker 每路径请求 1 次（显式 header 检查在快照之后）。截图和采样保留；这些采样不是端到端性能基准，HTTP 缓存未强制禁用。
- [最终 stock 证据](evidence/M1-20261117/stock-web-regression-final.json)绑定 108 输入、3 产物、6 日志与 21 个明确允许的原生证据文件；task-43 独立重算全部一致并限域 PASS。index `ddaba762…`（98,189 B）、Worker `a43604ce…`（208,115 B）、ZIP `29b29d89…`（35,507,098 B）。真实失败与工具包装干扰仍留在原历史文件，未覆盖。
- 自有浏览器/内核 PID20788 已停，16806/6806 无自有监听，默认 home 目录的精确 UTC 元数据仍相同，未读其内容；没有调用 plugin unload，不是完整 dispose 验收。E1-01/04/06 及 patched、Electron 外壳/移动端仍未签，整体 **4/43** 不变；task-44 只读准备下一份 patched 隔离方案。
- 最终本 stock 批次新增调用为 Flash 8 次（6 名官方/API/资产/CJK成员，含 CJK 实现失败；另 2 次预览审查失败），Sol 3 次（竞态定位、实现、最后独立代码复核，均为峰时路由），Sonnet/Opus 0。另复用 `cjk-id-review` 做增量、`stock-assets-review` 做最终证据，各续 1 轮；不把它们当新 spawn。用 Sol 的依据是跨模块异步回填竞态，常规检索/小修仍用 Flash，无需 Opus。
- 返工记录：真实鉴权缺陷、glyph 标点兼容缺陷、pending/settled 预览丢失、测试 npm 依赖四类已修；浏览器 wrapper 干扰单独处理，不为它改生产入口。整体执行时段记录在本节和证据的 recordedAt/commands 时间字段，未伪造单独 Agent 耗时或成功率百分比。当前无 team_usage 工具，`stock-host-plan`、`stock-plugin-api`、`stock-asset-auth-fix`、`stock-assets-review`、`stock-cold-race`、`cjk-fragment-fix`、`cjk-id-review`、`stock-preview-race-fix`、`preview-final-review`、`preview-review-retry`、`preview-sol-review` 的输入/输出/缓存与总 token、实际费用均取不到，未作估算。

## 日志模板（后续批次追加）

```text
## YYYY-MM-DD · 批次 ID
目标 / goal 状态：
任务 ID / owner / revision：
代码与配置 revision：
变更文件与摘要：
实际命令、宿主、退出码：
证据路径、摘要和内容身份：
reviewer / 结论 / 返工：
风险、阻塞、所需用户授权：
Worker/job 与成本记录：
下一步（仅供恢复，不自动执行）：
```

## 2026-11-17 · R1～R6 与原生编辑器子批次

- 真人授权更新已写入[新增需求](REQUESTS-20261117.md)，goal revision 8。允许必要的外部宿主补丁及目标验收后的提交、tag、推送、GitHub/npm 公开发布；原 43 项不变，当前仍 4/43。原文中的外部写入/公开发布禁令是历史状态，不能据此阻止新授权，也不能把新授权当立即发布许可。
- R2 新增[选区包裹](../../src/editor/selection-wrapping.ts)，R3 新增[语法模型](../../src/editor/math-language.ts)和[原生编辑增强](../../src/editor/native-math-editor.ts)。入口按真实 `open-noneditableblock` detail 接线，只改宿主 textarea 的编辑体验，不替换保存事务；按当前源和文档/全局档位动态解析语法，停止时撤销订阅和增强。原 gate/预览行为测试保留，VM bootstrap 无 npm TypeScript 依赖。
- task-53 首次独立审查 FAIL：非法 Typst `bar(x)`、两个 KaTeX 占位符误选 `{`、多行字符串语境漏判。task-57 改为 `overline`/`macron`、核两方言各56条占位符的确切文本、修跨行字符串与半代理对光标；task-58 增量 PASS。转义结尾引号/未闭合嵌套注释的建议语境仍是后续边界，未据此签完整 R3。
- task-59 初审再发现 P1/P2：focus 同步回调改源后旧补全范围会覆盖新内容；候选关闭后监听记录仍保留旧节点。task-61 新增反例先得到 29 pass/11 fail，修复后定向五文件156/156；原审查员再次独立 PASS。focus 后复核源、选区、连接、只读/禁用、IME及实际焦点，候选独立监听随关闭释放。首次失败候选的[原生通过观察与审查 FAIL](evidence/R23-20261117/native-editor-first-candidate.json)保留，不覆盖。
- 新候选[证据](evidence/R23-20261117/native-editor-focusfixed.json)：全仓968/968、类型/离线构建/ABI为0；本地发布校验使用显式 sourceRoot 后为0，原两条 warning 保留。首次 CLI 未给 sourceRoot 导致在临时父目录找源清单而失败，单独保留，不为驱动上下文错误改产品。index 128,891 B，SHA `ed3e316715b12892efddf3d37f38ba5be4cc29b6fd85857e13a83910f5afdb1f`；Worker 208,115 B、`a43604ce…`未变。证据绑定116输入身份、3产物、23日志/原生文件；记录身份不等于 git 提交或完整备份。
- 正常原生 Worker、stock 3.8.8 内核/Web与独立合成笔记：六种配对各一次可信 insertText，反向选区保持、一次撤销精确恢复；Typst sqrt/KaTeX mathcal 用Tab接受，准确选择占位符且无额外Tab；一次补全撤销/重做、原生关闭保存读回、邻块源不变。行内公式真实双击入口包裹及一次撤销、Ctrl+Space后Esc只关建议也通过。另在相同候选真实 Typst Worker/KaTeX0.19.0分别编译56/56默认片段，不写笔记；这些独立引擎探针不是112次原生UI操作。
- 驱动错误单列：初次六配对脚本使用嵌套 PowerShell 数组导致断言失败，实际DOM源/单input正确；改为配对字符串后六项通过。宿主重开会替换textarea，旧引用指向隐藏框，Esc验证重新解析可见框后通过；部分原生属性选择器在CLI无法命中，块菜单使用新快照ref，行内仅给明确合成span临时DOM id再真实双击，没有手动伪造宿主事件。
- 自有测试内核 PID49508与7028、两个具名后台 job均已停止并收集（主动Stop-Process产生退出码-1/4294967295，是清理）；浏览器会话关闭、16806/6806无自有监听、默认home目录UTC元数据不变，未读其配置内容。未调用原生插件 unload，隐藏弹窗不等于dispose；真OS中文IME、Electron外壳、移动端与跨端仍未验收。
- R1 task-54 仅在已授权外部目录新增[宿主菜单扩展补丁](<D:/Projects/GitHub/siyuan-patch/patches/siyuan/math-conversion-menu.patch>)，固定v3.8.10且必须在旧registry补丁后应用；独立task-62待核。没有实现实际源转换/CAS、没有接外部CI/修订号，也未签R1。R4全局默认链路及非Protyle提交结果/回退契约仍待实现。
- R6 当前只落[关闭状态发布策略](PUBLICATION_POLICY.json)；task-55/60流水线与纯决策实现未完成。目标GitHub仓库查找未解析，npm尚未登录；首次发布、Trusted Publisher需账户/2FA协助时再明确请求。未提交/tag/推送/公开发布，未读取凭据文件。
- 本段13:01后新spawn：Flash4次（editor review、publication CI、窄输入review、publication helper；具体成员见Team记录），Sol2名（工程只读审查、focus/监听修复；审查员另续两轮代码/证据核验），Sonnet/Opus0。复用模型修复/增量审查各一轮；R2旧review与原生实现续轮失败。多次Flash无closing中止，拆小也失败后才对同步事件竞态/DOM所有权用工程fallback；不是峰时升级。无Opus签字需求。失败调用不计验收，返工包含模型三项和编辑器两项，命令执行时间以具名日志时间为准。
- 当前工具面无team_usage，无法取得 r23-editor-review、r23-input-review-small、r2-wrap-review续轮、r6-publication-ci、r6-plan-helper、r23-native-editor续轮、r3-language-model、r3-language-review、r23-editor-sol-review、r23-editor-race-fix 的输入/输出/缓存、合计token与实际费用；未估算成功率、费用或token。后续继续task-62、转换事务/CAS与R4，保留所有43项及跨端/许可门禁。
- task-63 独立证据审查 PASS：142 项身份（116 当前输入、3 产物、23 证据）重算一致，逐项核八块保存读回、两公式/六邻块、原生输入与引擎探针，独立确认 PID7028 不存在、16806/6806 无监听。task-56 接线子批次与 task-59 代码审查已完成；不签真 OS IME、跨端或 R2/R3 全范围。总体 goal revision 9 active/armed，仍为4/43。

## 2026-11-17 · 词法闭合与原子转换准备

- task-64 新增三项反例，原模型21 pass/3 fail；私有 scanner 改为返回实际闭合状态，公开 token API 保持。补全拒绝单个起始双引号、末尾转义引号及外层未闭合嵌套注释，不用结尾字符猜闭合。Typst/KaTeX epsilon 详情分别为 ε/ϵ，插入值不变。task-65 独立64/64、类型检查与330项内存边界断言 PASS。
- 当前新候选全仓971/971，类型/离线构建/ABI/本地发布校验为0，原两条warning不变。[词法证据](evidence/R23-20261117/lexical-boundary-fix.json)绑定两个输入、三产物、九日志及路径保留的116输入内容副本。index 129,005 B，`9605d276eda537ffd544633162df14cb3b7d57c323b6f2eceff2147c141e9db2`；未启动浏览器，不挪用旧968候选的原生通过记录。第一次 Compress-Archive 将输入目录摊平，不可恢复，保留诊断记录；改为显式安全根的tar后逐项核116份内容与当前字节相同。
- task-62 独立审查菜单补丁 FAIL：循环深树可爆栈、getter可击穿隔离、旧cleanup可删除新版、拼接ID有歧义，见[首次FAIL](evidence/R1-20261117/menu-initial-review.json)。task-67 已保存失败版并改写七文件补丁；实现者128/128和边界类型检查通过，完整类型/lint缺依赖未通过。新补丁35,219 B、`bdb696edb90195d9f41375445c3b7145d19ceb7ef5c3d9474f763a216d57f8a5`，task-69 独立复审中，不提前记PASS。
- root只读从既有Git对象导出固定 `be17ed1e0510bb6371cb8a162e16898a697fa118` 内核及五个菜单preimage到新tmp，未改上游工作树/refs。task-66 定位了执行锁、同次original来源日志、最终写前比较、Undo记录及API生成入口，形成[转换契约](MATH_CONVERSION_CONTRACT.md)。真实 `convertMath` CAS、身份映射、持久化与前端桥仍未实现。
- task-68 正在独占新tmp和新core补丁实现纯Go AST planner，不能把它算CAS。原Go1.26.5低于固定模块1.26.10，local测试明确失败；随后仅本任务使用精确官方Go1.26.10工具链成功核版本和锁定Lute，未改模块/系统工具链或编译产品内核。
- 本段新spawn：Flash2次均立即无closing失败；Sol4名（菜单审查、CAS契约研究、菜单安全加固、AST工程实现），并复用原Sol审查员做词法增量、原菜单审查员做修复复审。菜单安全加固与AST实现为峰时路由，其余启动于谷时；升级依据是宿主异常隔离/生命周期及AST身份/无损转换，未用Sonnet或Opus。原路由失败后未原样反复重试。
- 无team_usage工具，r3-lexical-boundary-fix、r1-menu-patch-review、r1-menu-sol-review、r1-cas-contract、r1-menu-harden、r1-ast-core及r23-editor-sol-review续轮的输入/输出/缓存与费用取不到，未估算。耗时和返工用具名日志记录，原43项及发布/跨端/许可门禁保持。
- task-69 菜单增量复审 PASS：原四项源码阻断关闭，独立128/128、完整IMenu边界类型0、七文件实际正反check均通过，见[菜单加固证据](evidence/R1-20261117/menu-hardening.json)。静态树预算不包含任意loadSubmenu/action/click脚本沙箱；完整host类型/lint、移动端、真实菜单、CI/revision及实际转换/CAS仍未签。原 FAIL 与失败版补丁保留。
- task-72 发现发布纯函数的 P1 fail-open：事件目标 `sha` 全零可在绿色策略 fixture 下令 `canPublish:true`。已将 `isSha` 改为排除全零，新增 push/manual/initial 反例；定向测试由23升至25，全部通过。`before` 的全零仍只作为首次 push 标记。task-74 独立复审已确认 P1 关闭，原 task-72 FAIL 保留；workflow未接线，不签R6。
- 19:30 root冻结全仓996/996、0 fail/skip、类型检查0，未重建产品包。纯发布门禁和真实策略身份见[发布纯函数证据](evidence/R1-20261117/publication-plan-review.json)，真实策略仍拒绝发布。
- task-73 独立复审 PASS：core加固补丁60,265 B、`f6b3ff3ccc91e8f7cfe5600b346291408056977fc506906075024042b9535fbc`，七源码/七日志绑定见[图预算复审证据](evidence/R1-20261117/core-bounds-review.json)。132含子测试事件/17顶层，race/vet/format及fresh apply/hash通过；仍保留派生ZWSP语义比较等非阻断建议。此前证据收集器错误使用staging子目录、短hash相等断言和猜测日志名，已按实际文件修复；没有改产品源码或伪造日志来通过。
- task-77 模型事务独立复审 PASS（只签模型临时fixture）：78690 B、`9669313116d9643c01b44eb4a100c89616a23f9c01d5f28818c6b0228c0d3add`，MathConversion 15 顶层/19 pass、race、gofmt、vet 与选择性回归通过；固定基线同命令复现结构测试 SQL nil flock 失败，归为既有隔离缺陷。模型层仍不签 API/Ctrl+Z/native/broadcast/client concurrency、加密成功写、`.sy` history。审查发现三项低风险：undo fingerprint 忽略 updated/refcount/dynamic-ref，缺邻块外改后保留测试；snapshot 对多公式重复 Build 无总预算；nil operation 错误闭包先取 ID。task-78 新独占 stage 补这三项，旧 patch/stage 冻结。
- 21:20 后会话换为 Claude Opus 主模型（运行时切换，非主动选择）。task-78 前任 Worker 连接中断、只留下未测部分改动；按止损规则由新 Worker 在同一 stage 接续，冻结原 stage 哈希核对未变。task-78 交付 guards 补丁 28,287 B、`1c9ce99be869944e941de06af0ab1daf3227759e53381fde5c3da4d88334fb5c`，35 pass（23 顶层），task-82 独立复审中。
- task-80 写成 [R4 全局渲染契约](R4_GLOBAL_RENDER_CONTRACT.md)：调用面 path:line、12 项缺口、context 字段、提交后才返回 true、同次回退、卸载释放、语法判定与私有渲染器边界；task-81 正在插件侧实现 B 部分。
- task-79 seahash：Worker 直连 GitLab 得 403，改从 Internet Archive 取得 LICENSE。lead 的抓取器可访问 GitLab REST API，查到 LICENSE 由提交 3088c5c9（“fix: add missing MIT license text”，2023-10-24，父提交即发布提交 94b632ae）新增；按 diff 重建与随附文件逐字节一致（git blob 31aa7938）。许可文档与 CREDITS 已同步。
- 发布者 21:45 决定：接受 OBL-14 汇编解读；确认 seahash 以上游 MIT 正文 + Cargo 作者归属满足声明义务。PUBLICATION_POLICY.json 移除 seahash-notice、记录两项决定；OBL-14 仍待随附 CSL 署名清单（task-83 进行中），OBL-15 对应源码未做。许可相关 13 文件 155/155 通过。
- task-82 独立复审 guards 补丁 PASS（35 pass、race、vet、链式 apply-check），证据 [model-guards-review.json](evidence/R1-20261117/model-guards-review.json)；task-84 公共 API 契约与同步路由实现中。
- task-81 插件 registry 适配：提交后才返回 true、提前返回 false 并自清理、显式 Typst 诊断/全局默认回退、signal、isRendered/release、档位与卸载释放。task-85 复审 FAIL：typst-first 回退 KaTeX 后被插件 `color: transparent` 规则隐藏（空白）。task-86 加 `data-typst-katex-fallback` 豁免、提示去重、AI 表面不认领；task-88 增量复审 PASS，1048/1048。两项非阻断（复扫标记卸载残留、基础设施错误同次回退仍隐藏）交 task-89。宿主补丁 A 与真实宿主验收未做。
- task-83 CSL 署名清单：hayagriva 0.8.1 内嵌 81 样式+56 locale，CBOR 解出 info 随附；task-87 独立复核全量重算零差异、WASM 字符串核对通过、seahash 由 SWH 独立佐证。按复核建议统一 seahash“已确认”措辞、修正 SWH 表述，check-release 登记 3 个新许可文件（fixture 35→38），新增 tests/build/license-attestation.test.mjs，tests/build 132/132。OBL-14 待随附清单复核后关闭判断交发布前总验收；OBL-15 对应源码未做。
- task-84 公共 API 补丁交付：584,310 B、`c30ec4d70ad7a793de3918a1068a9bb75b130d3f8585cb4b72bd452dbef966e6`，10 文件；getTarget 路由 + /api/transactions 同步分支 + 生成声明（api:check 0），8 子测试与相关回归通过。Petal 仓库本机不存在，生成器的跨仓同步记为发布前阻塞。
- 22:35 左右 DeepSeek 路由连续失败：r4-host-patch（task-90，只导出 app 并应用两补丁）、r1-api-review（task-91，未留结论）、r4-plugin-adapter（task-89，已部分改 src，lead 复跑全仓 1054/1054）均无收尾消息；最小探针 route-probe 也立即失败。按 fallback 规则改用 Claude Sonnet（packycode）接续三个任务：r4-followup-finish、r1-api-review-2、r4-host-patch-2，不重放原大历史。
- task-89 中断后由 Sonnet 接手核对：前任已完成两项跟进（回退标记登记认领、插件释放时全量清扫、基础设施错误设豁免），接手者未改文件，全仓 1054/1054、tsc/build:offline/abi/release 0。task-92 Sonnet 复审 PASS；审查者曾短暂把探针测试副本写入 tests/renderer 后移走，lead 复查无残留，记录为一次越权写。建议补扫描路径基础设施错误用例、单项变异断言、清扫范围收窄到插件根。
- task-91 Sonnet 复审 API 补丁 PASS（鉴权、单操作、同步提交、错误映射、生成一致、race），证据 [api-contract-review.json](evidence/R1-20261117/api-contract-review.json)；Petal 同步列为发布阻塞。22:48 Flash 探针恢复，task-93 前端转换桥改回 Flash。
- task-55 发布流水线：npm-stage（显式白名单、禁止项、files 精确）、remote-state（注入 fetch，仅 200/404）、release.yml（push main 版本变化 → plan/validate/publish，publish 独享 contents/id-token 写权限，OIDC provenance，无 NPM_TOKEN）。task-94 复审 FAIL：remote-state CLI 把 GitHub 写权限 token 也发给 registry.npmjs.org。lead 修为仅对 origin 精确等于 api.github.com 的请求加 Authorization，并补仿冒域名测试；顺带把 push 的降级基准改为 github.event.before（失败 fail closed）、publish 下载后复跑 npm-stage --verify。task-96 增量复审 PASS，tests/publication 63/63。真实 policy 下 canPublish=false，publish 不会运行；actions 仍为 major tag、tag/release 先于 npm publish 失败需人工恢复，记为已知限制。Trusted Publisher 需用户在 npm 网站配置。
- task-90 R4-A 宿主补丁（Sonnet 接手）：math-render-surface-context.patch 18 文件，契约 A 核心语义 + 15 单测 + 链式 apply 一致；约 40 个编辑器调用点、Panel/backlink、destroy-protyle abort 未显式标注，task-95 复审中。worker 报告审批策略拒绝删除操作，tmp/r4-host-patch 下留有 fresh 与 fresh-230114 空/失败目录。
- task-93 前端转换桥：math-conversion-bridge.patch 90,865 B、`a1a7d605c47823317bcb0ae2d64e00201c55ecf64947e271a433387bb8b7c5ee`，26 文件；队列外 flush、每次 await 复核、整段签名 + ordinal、单笔 convertMath、无 DOM/undo 预改；原生 Ctrl+Z 可达 /api/transactions/undo。task-98 复审 PASS（37 pass、7 补丁链 fresh 一致、真实队列探针无死锁）。非阻断但有丢输入风险：撤销广播分支不判 root、提交期无编辑租约，交 task-100。
- task-95 复审 R4-A FAIL：processRender 把 mathOptions 当第二参传给 mermaid/chart/abc 等全部渲染器（被当作 cdn → 资源 404），并致 TS2322；另有 destroy-protyle 未 abort、只读表面边界字符、detached/clone 缺 docAttributes、bake 单测不足、17+42 调用点未标注。交 task-99 修复，原补丁备份为 failed-5299A61D。
- task-101 复审发现 F6D5 桥补丁的 2 秒 echo mark/consume 会吞同 root 跨窗口合法广播；task-103 删除标记、按 blockID 过滤、WeakMap 同块互斥，43 pass，桥新 hash E077D04B…。
- task-104 复审发现 E077 桥的真实 NodeMathBlock block→inline 被 `.protyle-attr[contenteditable=false]` 误选而 100% 拒绝；task-106 跳过运行时装饰并回退块根，46 pass，新桥 `209157454F6BDA2767FB4F8B13E0CEED5559427B7D2A85E0EAEAFFF5DEA673A2`。
- task-108 又发现 `U+200B` 边界文本不被 `trim()` 忽略，导致真实 inline→block 入口消失；task-110 新增 `BOUNDARY_TEXT`，47 pass，新桥 `41717E449E6C3F3BCD65E4D65274A35695571B7B50BFFE90938B41068EED77E6`（123508B），task-112 待独立复审。混排段落继续隐藏入口。
- task-102 复审通过 R4-A 修复：processRender 仅 math 闭包传 options，其他 renderer 保持 cdn；23 文件 patch `6209D4CA…B49F6`，27/27，目标 TS2322=0。全 app typecheck、真实宿主仍未签。
- task-105 隔离构建：固定 be17ed + 8 patch 链，内核 exit0（`879CA314…F1F1`），Node24/pnpm12.6 下 api:check、typecheck、build:desktop 已通过；旧 bridge typecheck 13 个测试错误只在隔离树修正。task-111 将刷新到 task-110 新桥后再跑前端门禁。
- task-97 对应源码归档已生成：tar.gz 124492595B，SHA `6c51bc59…d3efc`，未上传/未确认，OBL-15 仍 open。
- task-109 patched-host smoke：固定 be17ed/8 patches 的隔离 kernel `879CA314…F1F1` + desktop `0B4762CF…C69F`，127.0.0.1 only；合成 API 48 assertions 中 47 可证实：inline↔block、属性/undo逐字节恢复、stale409/越权拒绝。task-113 独立复核发现原报告误称 accessAuthCode 未落盘；内核按设计写入合成 `ws/conf/conf.json`，task-114 保留原 FAIL 并将该字段定向脱敏，GUI/Electron/WS/多窗口/密文/只读未测。
- task-115 复核 OBL-15 原归档 FAIL：源码计数把 `.git` 算入且 archive-verify 日志过期。task-116 重打终版并保留旧归档：tar `dfebd81a…38148` / 671855616B，tgz `f98ecc24…c75e0` / 124611625B，计数 1549/3515261、2141/7311336，补 hypher patterns GPL 来源与 14 个 Cargo.toml 规范化差异说明；task-119 终版复审 PASS（本地归档与文档正确性）。OBL-15 仍 open，WASM 未重建、归档未上传。
- task-117 E1-02 审计确认单层展示缓存已有 1024/16MiB 和部分上下文，但缺两层产物、资源真实身份、preset/theme/surface/maxWidth/逆序证据。task-118 补强 key 与测试，1106/1106、tsc/build:offline/ABI/release 通过；task-120 独立复审 PASS（仅补强子任务）。E1-02 父任务不提前签，compile cache 留 E1-03，动态 preset 留 E3-01。
[DOM/AST 契约](evidence/R1-20261117/dom-ast-contract.json)：flush/queue 返回与错误边界、禁止队列自等待、整段签名和 ordinal 映射、重复源/未保存输入/IME/DOM重建拒绝条件已绑定固定源码；rawFileVersion、snapshot/convertMath API、双端同构 fixtures 仍 unknown，不能签 R1。
## 2026-11-17 · AST 图防护与发布纯门禁

- task-68 已交付五文件纯 Go planner，外部 core 补丁43,085 B、`801b43e287695d9a81306c242847fca98ea06933789573364a5f9e7635656a4a`。root 的隔离 JSON 测试记录为12个顶层测试、104个通过事件（含子测试）；实现者及独立审查报告 unit/race/apply-check通过。但 task-70 明确指出 clone 前缺少图环/深度/节点预算，原版未签。完整最终复审正文未收到，不据任务板 completed 伪造全审PASS；已停止耗时 follow-up，并保留[初版证据](evidence/R1-20261117/core-initial-review.json)。
- 证据收集一度遇 Windows Job runner 在证明受管范围为空前退出；会话继续后 job 列表为空，按唯一脚本名查询确认该 Node 进程不存在，再执行只读证据绑定成功。没有以此覆盖项目失败或启动第二份运行测试。
- task-71 在全新独占 stage 加固 AST 图验证与资源预算，原冻结树不改。工程备用 `codex-proxy/gpt-6.1-sol` 本轮返回 route not allowed，按获准模型目录改用 DeepSeek Flash max，没有切回其他账户路由。task-60 并行新增纯发布决策与单测，真实发布策略仍关闭；task-72 独立审查中，未接 CI/OIDC 或操作账户。
- 主仓加入纯发布 helper 后 root 全仓994/994、类型检查0，未重建产品包，也未把旧的真实宿主证据挪用于本次新增脚本。两仓仍 main，HEAD分别7082c6c与68fc10c；外部仅两个未跟踪补丁，没有提交、tag或推送。
- 本轮实际调用 team_usage 已能读取58名成员累计投影；此前“工具不可用”的文字不适用于当前工具面。16:56样本：累计输入634,809,300、输出2,775,650，总637,584,950；包含历史会话与缓存、运行中尚未结算的回答不在内，不能当成本轮净增或直接换算费用。细成员记录以该工具回执为准，实际费用仍看账单。后续最终汇报按可读到的成员数据记录，不继续笼统写token未提供。
- task-121 E1-03 audit：CompileScheduler纯模块39 tests，生产仍RenderRequestGate+Worker FIFO；调度接线、两层compile/inflight、导出优先级、销毁取消、换池重驱动、端到端背压均未闭合。task-122 交付adapter-only（12集成tests、全仓1118/1118、tsc/build/ABI/release），未改index生产接线；task-123复审在暂停指令到达时中止并释放，恢复后从该复审开始。
- 2026-11-18 13:41 用户要求暂停工作、停止所有subagents、保存进度；e1-scheduler-review已中止，task-123回pending；工作树、任务板、隔离候选、所有历史FAIL与证据均保留。
- 2026-11-18 17:27 用户恢复工作。task-124 修复适配层共享失败仅首个等待者收到原异常、`undefined` 异常被替换以及末订阅取消后迟到异常留存。新增三项回归在原版全部失败；修复后定向86/86、全仓1121/1121、类型检查通过。[后续证据](evidence/E1-03/scheduler-adapter-followup.json)绑定新旧源码哈希；task-125独立复审PASS。task-126随后接入生产CompileSchedulerAdapter，task-127独立复审E1-03.a PASS（定向252/252、全仓1127/1127、tsc0）；当时 E1-03.b/c/d/e、真实宿主仍待。

## 2026-11-20 · 视图销毁复验与 R1 桥接测试修正

- task-128/129 验证显式 `export-bake` 优先级及老化，边界见[独立复审补记](evidence/E1-03/export-priority-review.json)。task-131/132 验证超时和 Worker 换会话；task-133/134 复验创建失败后的初始化重试预算，历史全仓 1145/1145。以上均未签 E1-03 父任务。
- task-136 对 task-135 独立复审 **FAIL**：销毁 A 误释放另一视图已断连的在途节点，连共享 Worker 执行也被中止。原[实现证据](evidence/E1-03/lifecycle.json)与[失败记录](evidence/E1-03/lifecycle-review-fail.json)分别保留。task-139 移除无视图归属的全局取消并让实时根优先于旧认领记录；新回归在原版失败两项，修正后本地定向 135/135、全仓 1148 通过/5 跳过、类型检查通过，[task-141 独立复验](evidence/E1-03/lifecycle-ownership-recheck.json)对旧源码复现原失败、对新源码通过原反例及另 8 个 VM 场景；定向 135/135、全仓 1148 通过/5 跳过、类型检查通过。仅签收归属修复；task-137 开始处理卸载，未验收真实宿主。
- task-138/140 生成并独立复核桥接测试类型修正，固定链 8/8 可应用，78 个受影响文件比对一致；四项类型检查通过，旧补丁对照复现 13 项诊断。根会话使用与候选同哈希的冻结测试文件重跑 24/24。task-142 将候选采用到外部本地工作树，原补丁另存，现有 `PATCH_REVISION` 草案 2 未改，本地修订号校验通过。[采用证据](evidence/R1-20261117/bridge-test-types-adoption.json)只覆盖测试修正；Petal 与外部 CI 未验收。本会话未提交、推送或发布。
- task-137/144 的[卸载清理复核](evidence/E1-03/unload-review.json)通过：精确退订，清除自有观察器、计时器和强引用，保留其他所有者的 API 和监听。补加自有窗口 API 删除回归后定向 141/141、全仓 1154 通过/5 跳过、类型检查通过。组件和 VM 层的取消证据不代表真实 Worker 已终止。
- task-145 [隔离浏览器实测](evidence/R1-20261117/native-browser-smoke.json)验证了原生行内右键转公式块、保留源/ID/属性、`Ctrl+Z` 单次还原；第一次合成建文档失败和第三次浏览器准备超时均已保留。Windows 默认重做为 `Ctrl+Y`，与先前探针所用快捷键不同；task-146 挂账块标入口、反向转换和重做。三次测试端口均已释放，专用浏览器会话关闭。
- 同日收尾观察到外部 `siyuan-patch` 的 `main` 与 `origin/main` 均从 `68fc10c…` 变为 `31ffa6c…`，提交说明为内容预取重基线到 SiYuan v3.8.11，`PATCH_REVISION=3`。这不是本会话提交或推进；R1 桥接补丁仍为 `C4D08027…95AA`。先前基于 v3.8.10 的冻结验证不覆盖新基线；[task-147 核对](evidence/R1-20261117/patch-baseline-31ffa6c.json)显示只有 Docker 应用数学注册表，其余七项仍在本地，下一步固定 v3.8.11 对象后验证完整补丁顺序。
- task-146 第四次隔离运行在验收记录落盘前中断。复核确认测试内核退出、38172 未监听，遗留专用浏览器会话已关闭；不计入任何新增 GUI 通过，任务回待办。
- task-148 [空队列超时修复](../../tmp/e1-03-c-idle-init-20261120/REPORT.md)：首次初始化超时前请求全取消，不再消耗下一次请求的重试预算；第二次初始化超时前请求全取消，不发出不可恢复事件。保留初版两条失败日志。定向 73/73、全仓 1156 通过/5 跳过、类型检查通过。[task-149 独立复核](evidence/E1-03/idle-init-retry-review.json)以同一测试对基线复现 2 失败，验证同步关闭回调发起的下一会话获得全新预算；未覆盖真实 Worker。
- GitHub 公开 tag API 确认 SiYuan v3.8.11 指向 `e6794a0c44976269591c2e1633c29dc44ca379e4`，这是源码身份，不是数学补丁兼容性结论。[task-150 隔离复演](../../tmp/patched-host-v3811-preflight/REPORT.md)已实际应用前五项，第六项在生成的事务类型遇到上游新变体，后两项未试。task-152 待从契约重新生成候选；未改外仓或冻结 v3.8.10 候选。
- task-146 第五次实测通过，task-151 独立复核[证据](evidence/R1-20261117/native-browser-independent-review.json)也通过固定 v3.8.10 桌面 Web 范围：右键、块标双向转换、`Ctrl+Z`/`Ctrl+Y`、混排不提供转换、源和属性保留。该次不加载插件，未执行 Electron、跨窗 WS 或加密/只读笔记测试；不签 R1
- 复核两次运行共用同一证据路径：第四次的写入在 23:10:30 覆盖了第五次的汇总文件。已把第四次另存为 `native-browser-gutter-redo-attempt4.json`，按第五次残留的 step/observations 重建 `-attempt5-reconstructed.json` 并标明非复核原字节，原路径改为索引，[对账记录](evidence/R1-20261117/native-browser-evidence-reconciliation.json)写明经过、影响与纠正规则。第五次五个原始产物哈希仍与复核一致（`07dd39b8…`、`f337a244…`、`580fe44e…`、`4ce24b7d…`、`a09da7a3…`）；复核的 SHA 绑定作废，结论不变。

## 2026-11-24 · E1-04 证据刷新与 E1-05 定位映射

- 当前工作树基线复核：TAP 口径 1168 ok / 0 not ok / exit 0，与既有 1169 项（含 5 例 Windows symlink 跳过）一致。
- task-155 [E1-04 证据刷新](evidence/E1-04/refresh-20261124.json)：离线构建 exit 0；`dist/index.js` 161467 B `d6ef51ae…`、`dist/typst-worker.mjs` 208115 B `a43604ce…`、`package.zip` 35561849 B `357728b3…`；zip 内仅根目录一份 worker 且与 dist 字节一致；check-abi/check-release/tsc 全 0；strict CSP 夹具下懒加载（触发前 Worker 0、字体/WASM 0）、单 Worker、8 节点 7 出图 1 诊断、fast-edit 取末次、28 请求各 1 次、页面错误 0。真实宿主 CSP/MIME、慢网络、硬超时重建、换池、多窗口内存与 Node 24 未测。
- task-156/157 [E1-05 诊断定位片段](evidence/E1-05/diagnostic-source-map-fragment.json)：模板改为前缀+内容+后缀并返回 `userOffset`（24 组字节基线用改动前 `dist/index.js` 里的旧工厂独立重建后比对，逐字节相同），新增纯映射模块把诊断行列翻译成用户公式行列，面板仅对 user 来源显示 `<用户公式 …>`，且只在 `compile-error` 附加定位。独立复核 PASS：全仓 TAP 1190 ok / 0 not ok、tsc 0，净 +22 用例。当时尚未验证引擎列口径与真实宿主端到端；E1-05 父任务在该批次未签。


## 2026-11-24 18:30 · 中断后清点与恢复入口 `INVENTORY-20261124`

- 前序会话在本节上一条之后中断（最后落盘 12:00），未留下会话记录、goal 或任务板。新 agent 18:30 接手，只做只读清点与可运行门禁复跑，未签父任务、未做 git 写操作。
- 断点判据：`dist/index.js` `d6ef51ae…` 161467 B、`dist/typst-worker.mjs` `a43604ce…` 208115 B、`package.zip` `357728b3…` 35561849 B，与 [E1-04 证据](evidence/E1-04/refresh-20261124.json) 完全一致；[E1-05 候选](../../tmp/e1-05-user-range-20261124/source-hashes.txt) 11 份源码 `sha256sum -c` 全 OK。实现未丢失，中断发生在证据落盘之后。
- 复跑：`node --test "tests/**/*.test.mjs"` 1191 通过/0 失败/0 跳过（Windows 时代跳过的 5 例符号链接用例在 Linux 上真实执行通过）；`npx tsc --noEmit` 0；`node scripts/check-abi.mjs` 0（胶水 220 key，compiler 80 / renderer 153）；`npm run check:release` 0（既有 2 告警）。`npm run build:offline` **exit 1**：本机 linux-x64 的 `node_modules` 只装了 `@rollup/rollup-win32-*`，Vite 启动即失败；资产 25/25 与 `tsc` 在失败前已通过，属依赖平台不匹配而非构建回归，未改源码绕过。
- 现场无遗留：无 SiYuan 测试内核、无 Vite、无浏览器会话、无后台 job；仅 DSH GUI（3080）与用户自有进程在监听。
- 外部 `siyuan-patch` 已领先本仓台账：HEAD `e59ceee`、`PATCH_REVISION=5`、`v3.8.11-p5` 已上生产；`7b3a91c`（10:47）把 7 个转换补丁重基线到 v3.8.11 并纳入 `wip/math-conversion/`，按序 apply 全过（72 文件），但未接 workflow、无调用方，插件 `src/` 内也没有 `registerMathConversionMenuProvider` 或 `/api/mathConversion/*`。已在 [EXECUTION_STATE §1](EXECUTION_STATE.md) 补记并取代旧描述。
- 未完成索引见 [INVENTORY-20261124.md](INVENTORY-20261124.md) §5：控制面 6 项（未提交/无备份、goal 与任务板丢失、台账脱节、外部仓状态未回写、根目录 8 个 `tmp-*.log` 残留、构建不可本机复现）、M1 父任务签收缺口 8 类（真实宿主、慢网络、硬超时与换池、卸载 dispose、多窗口内存、Node 24、引擎列口径、E1-06～08 未开工）、E2～E6 共 31 项未开工、发布门禁 OBL-14/OBL-15 与 R6 账户前置。
- 边界：未 `git add/commit/stash/reset/clean/checkout`，未建分支、未推送、未打 tag；未改生产源码、测试或证据；未读 `.workbuddy/`；未改外部 `siyuan-patch`。

## 2026-11-24 19:00 · 恢复开工：控制面上保险 + E1-05 坐标口径 P1 修复 `RESUME-20261124-02`

- 真人指令"直接将未完成事项纳入工程范围，启动工作"。重建持久目标 `goal-bcdff7dd…`（原 goal 随中断丢失），把清点里的 5 类未完成事项拆成 [BOARD-20261124.md](BOARD-20261124.md) 的 `C-/M1-/R-/P-` 可领取项；父任务完成率口径不变（仍 4/43）。
- **工作树上保险（C-01）**：用 `git commit-tree` + `git tag` 而不是切分支——切到临时分支再切回 `main` 会删除仅存在于新分支的未跟踪文件。tag `backup/20261124`＝commit `393d81b`，269 文件，排除 `.workbuddy/`（用户内容，未读未动）与根目录 `tmp-*.log`；HEAD、分支 ref、工作树三者均未变动。另存仓库外归档 `_backups/siyuan-typst-plugin-20261124-worktree.tar.gz`（1,615,560 B、`6200f6b1…`、327 条目）。
- **本机构建恢复（C-02）**：`build:offline` 原先 exit 1 并非代码问题——`node_modules` 只有 win32 原生件。仅向 `node_modules` 补装 `@rollup/rollup-linux-x64-gnu@4.52.0` 与 `@esbuild/linux-x64@0.21.5`，未改 `package.json`/`bun.lock`/`package-lock.json`；随后构建连续两次逐字节一致（`dist/index.js`、`dist/typst-worker.mjs`），`package.zip` 因 zip 内嵌时间戳每次不同，不作逐字节口径。
- **发现 E1-05 的 P1 坐标口径缺陷（F-01..F-04）**：`scripts/test/compiler-smoke.mjs` 的既有能力说明引擎可在 Node 内无 DOM 运行，于是写探针实测：用户内容落在 0 基第 6 行时引擎报 `6:…`；同一行 `$ a + 𝕏 + nopeF $` 里 `nopeF` 的代码点下标 10 / UTF-16 下标 12 / UTF-8 下标 16，引擎报 10。故引擎是 **0 基行 + 0 基代码点列**，而 task-156 实现与 task-157 复核都按 **1 基 + UTF-16** 解析（当时声明仓库内无法实测）。
- 后果与前后对照（同批真实 range，旧实现取 `git show backup/20261124:src/renderer/diagnostic-source-map.ts`）：单行 `a + zz`（引擎 `6:6-6:8`）旧判 `template`、新判 `1:5-1:7`；单行星面 `a + 𝕏 + nopeF`（`6:10-6:15`）旧 `template`、新 `1:9-1:14`；多行第二行（`7:8-7:13`）旧 `1:6-2:15`、新 `2:9-2:14`。即单行公式的诊断定位**静默失效**，多行**错一行并多算前缀两列**。
- 修复：`src/renderer/diagnostic-source-map.ts` 改为按引擎口径解析（0 基、代码点），显示仍给 1 基代码点；`tests/renderer/diagnostic-source-map.test.mjs` 15 例全部迁移到真实口径并补两条实测 range 钉死；`tests/renderer/compiler-integration.test.mjs` 的坐标 helper 与模板区用例同步。新增可复用入口 `scripts/test/engine-diagnostic-range.mjs`（真实 WASM → 生产映射函数，5/5 通过，`--json` 出报告），已在 [TESTING](../TESTING.md) §2 登记。
- 复跑：全仓 1193 通过 / 0 失败 / 0 跳过（修复前 1191，净增 2 条实测回归）、`tsc` 0、`build:offline` 0、`check-abi` 0、`check-release` 0（既有 2 告警）。新产物 `dist/index.js` 163,793 B `92fc81a5…`、`dist/typst-worker.mjs` 208,115 B `a43604ce…`（worker 未变，符合改动只在主线程）、`package.zip` 35,562,676 B。
- **产物身份保护（C-08）**：E1-04 证据的产物哈希早于 E1-05 的源码改动，重建必然替换；已确认旧字节另存 `tmp/e1-04-20261124/zip-check/index.js`（`d6ef51ae…`）与 `typst-worker.mjs`，证据链未断。旧 `package.zip` 已被覆盖，但其内容等价于旧 `dist/`＋随附文件，且 E1-04 只以它作字节绑定，不影响结论。
- 证据：[engine-range-convention.json](evidence/E1-05/engine-range-convention.json)（实测口径、5 例端到端、前后对照、未测项）、[review-coordinate-convention.json](evidence/E1-05/review-coordinate-convention.json)（独立复核）。E1-05 父任务仍未签；宿主内端到端诊断显示仍未测。
- 边界：未 `git add/commit`（仅用 commit-tree 造对象并把 ref 放在 tag 上，未移动 `main`）、未推送、未打发布 tag；未改外部 `siyuan-patch`；未读 `.workbuddy/`。

## 2026-11-24 20:15 · 复核 nit 修复与终局门禁 `RESUME-20261124-03`

- reviewer 对 P1 修复给出 **PASS-with-nits**：口径结论成立、实现 20 条人工边界 20/20 一致、测试未削弱（13→15 例无删除，非法清单删的两项在 0 基下已合法且被其他用例覆盖）。同时抓到三个真问题，本轮全部修掉。
- nit-1（最重要）**"代码点 vs UTF-16"这一维没被钉住**：reviewer 的染色实验显示，只把列改成 UTF-16（行仍 0 基）时原来的 15 例**全绿**——因为生产模板前缀全是 ASCII，两种单位只在"终点越界收敛"这一处才可观察。已补判别式用例：`a 𝕏 nopeF` + 引擎 range `6:6-6:13` 期望 `1:5-1:10`（UTF-16 实现会给 `1:5-1:11`）。我做变异验证：把 `codePointLength` 换成 `text.length` 后该用例失败、其余 17 例仍过，还原后 18/18。
- nit-2 **注释与证据里的列号算错**：`$ a + 𝕏 + nopeF $` 一行里 `nopeF` 的三种口径是 代码点 10 / UTF-16 11 / UTF-8 13，引擎报 10；我先前把不带 `+` 那行的 6/8/10 与它混写，证据里又写成 12/16。已同时改正实现注释与 [engine-range-convention.json](evidence/E1-05/engine-range-convention.json)。
- nit-3 **孤立 `\r` 静默错行（修复前既有）**：引擎把 `\r\n`、`\n` 与单个 `\r` 都当行分隔符，而映射只按 `\n` 切。已把行切分改为 `/\r\n|\r|\n/`；实测 content `a\rb + nopeZ` 引擎 `7:4-7:9` → 正确 `2:5-2:10`（旧实现给第 1 行）。补 `crlf` 与 `lone-cr` 两条真实引擎用例；变异验证：把 `splitLines` 改回 `split("\n")` 后仅孤立 `\r` 用例失败，还原后 18/18。
- 探针 `scripts/test/engine-diagnostic-range.mjs` 扩到 7 例（新增孤立 CR、CRLF），并把期望值 helper 也改成引擎同口径（原先 helper 自己对 `\r` 的推导也是错的，正是"测试与实现同错"的典型）。7/7 通过。
- 终局门禁：全仓 **1196 通过 / 0 失败 / 0 跳过**（1191 → +1 判别式 +2 CR 用例 +2 探针外的新增… 净 +5）、`tsc` 0、`build:offline` 0（含 verify-assets 25/25、check-abi 0）、`check-release` 0（既有 2 告警）。新产物 `dist/index.js` 163,805 B `8d844401…`、`dist/typst-worker.mjs` 208,115 B `a43604ce…`（未变）、`package.zip` 35,562,687 B `42eef362…`。
- 本批次同时完成控制面 C-01/C-02/C-03/C-04/C-05/C-08；未做 C-06（删根目录 `tmp-*.log`，需确认）与 C-07（`WORK_LOG` 截断半句，低优先）。父任务完成率仍 4/43，E1-05 未签。

## 2026-11-24 20:20 · 第二轮复核与自我更正 `RESUME-20261124-04`

- reviewer 对 nit 修复做增量复核：结论 **PASS**。三条 nit 全部确认修对——判别式在纯 UTF-16 染色下精确失败（生产 18/18）；`splitLines` 染色回 `split("\n")` 只有孤立 CR 用例失败；两条 CR 用例的 range 由 reviewer 用自己的探针独立重跑确认为真实引擎输出（`7:4-7:9`）。
- **reviewer 同时自我更正了第一轮的定级，我据此改正了三处文档**：孤立 `\r` **不会**导致「整体错一行」——行号是「引擎行号 − 前缀行数」，与内容如何切分无关。真实症状是 ①引擎行数大于 `\n` 行数时，起点落不进内容区而被判 `template`（回退到虚拟路径，功能失效）；②CRLF 行尾的 `\r` 被算进行长，越界终点多收敛 1 列。因此该项定级为 **P3**，修复价值是「回退 → 正确映射」与「收敛列数准确」，不是修掉一个错行。
- 已同步改正：[engine-range-convention.json](evidence/E1-05/engine-range-convention.json) 的 `impactBeforeFix.loneCr` 与 decisiveObservations 追加更正项、[BOARD](BOARD-20261124.md) F-05、[EXECUTION_STATE](EXECUTION_STATE.md) 本批次 ③。另修两处纯注释级 nit：测试注释不再声称两条钉死用例能杀 UTF-16（生产前缀全 ASCII，观察不到列单位差异），探针的 `contentLineCount` 展示字段改按引擎口径统计。
- 复核证据：[review-coordinate-convention.json](evidence/E1-05/review-coordinate-convention.json) 已由 reviewer 追加 `incrementalReview`（round 2，verdict PASS，含命令、输出与更正记录）。
- 收口状态：全仓 1196 pass / 0 fail、`tsc` 0、`build:offline` 0、`check-release` 0；`dist/index.js` 163,805 B `8d844401…`、`dist/typst-worker.mjs` 208,115 B `a43604ce…`（未变）、`package.zip` 35,562,687 B `42eef362…`。E1-05 父任务未签，43 项完成率仍 **4/43**。
- 授人以渔的反面记录：本轮两次「实现与测试同错」都出在**期望值推导**上——探针的期望 helper 自己对 `\r` 的推导也是错的，这正是无法用合成 fixture 自证时的典型陷阱。后续凡涉及引擎坐标，期望值必须来自引擎实测而不是手算。

## 2026-11-24 21:05 · 真实宿主环境打通并暴露 P0 `HOST-20261124-01`

- 目标：解除 M1 那批「没有宿主可跑」的验收卡点。侦察发现 SiYuan 3.8.10 自带 `siyuan serve`（无头内核 HTTP 服务），且本机有 Chrome，可用"隔离合成工作区 + 无头 Chrome + CDP"跑真实 `browser-desktop` 前端，不碰用户真实工作区、不需 GUI 登录。操作手册见 [HOST-HARNESS.md](HOST-HARNESS.md)。
- 过程中踩到并记录的两个平台级坑：①`bazaar.trust` 必须为 true，否则内核根本不加载任何插件（`petalsEnabled()` 在 desktop/std 容器强制 Trust），启用态存在 `data/storage/petal/petals.json` 而非 `conf.json`；②PowerShell 的 `ClientWebSocket` 一旦用带取消的 token 取消 `ReceiveAsync`，socket 直接进入 `Aborted`，之后所有命令都失败——必须只做阻塞接收靠响应 id 收尾。
- **正向证据**：插件在真实前端加载（注入 `#siyuan-typst-plugin-next-style`、`window.__typstNextRenderMode` 可用）；内核以 `text/javascript; charset=utf-8` 提供 `.mjs`、`application/wasm` 提供 wasm——E1-04 此前列为未验证的 ".mjs MIME" 得到正面回答；26 个插件资源 + 21.7MB 编译器 wasm 全部 200；stock 3.8.10 无 `registerMathRenderer`，实际走 DOM 观察器路径，正是此前最缺的真实路径。
- **P0**：4/4 条公式停在 `data-render-typst` 认领态——无 shadow root、无 SVG、无 `data-typst-diagnostic`、无 `data-typst-katex-fallback`，30s/45s/约 2 分钟复查一致；用 `Page.addScriptToEvaluateOnNewDocument` 挂钩 console（marker 自证钩子有效）后仍无任何插件日志；CDP target 里 worker 数量 3→7 持续增长，符合"会话初始化反复失败并重建"。见[证据](evidence/M1-20261124/host-browser-desktop-blocker.json)。
- 结论：**fixture/VM 全绿不能外推到真实宿主**，E1-04/E1-06 父任务签收继续冻结；新增任务板 M1-10 跟踪该 P0，M1-01 由 pending 转 in_progress。
- 本轮未改任何 `src/`、`tests/`：全仓 1196 通过 / 0 失败、`tsc` 0、`build:offline` 0、`check-release` 0 仍成立（上一批次结论未失效）。
- 残留（关闭操作被审查规则拒绝，需人工或下轮再试）：`SiYuan-Kernel.exe` pid 18516（`serve --workspace ...tmp/siyuan-host-20261124/ws2 --port=6810`）、`chrome.exe` pid 43064（`--headless=new --remote-debugging-port=9222 --user-data-dir ...tmp/siyuan-host-20261124/chrome-profile`）。**不要按名字批量结束 chrome.exe**，其中多数可能是用户自己的浏览器。
- 下一步：CDP 附着 worker target（先 `Runtime.enable`）读初始化错误与进度；对比 fixture 宿主与真实内核在 Worker 实例化/协议握手/资产校验上的差异；在真实桌面浏览器复现一次再定级。

## 2026-11-24 21:45 · P0 二分与更正：缺陷只在块级、且不在协议层 `HOST-20261124-02`

- **更正上一版结论**：上一批把现象写成"4/4 公式全部停留认领态"是错的。插件把预览容器挂在 `.typst-display`（行内）与 `data-typst-preview="block"`（块级）上，不在公式节点自身；第一版探针查错了节点。
- 实测：**行内渲染成功**（`SPAN.typst-display` open shadow root，内含 svg `0 0 29.000 22.000`）；**3/3 块级从不渲染**（`.katex-display` 内只剩空占位，无 shadow root、无 `data-typst-layout`，`data-render-typst` 残留）。
- **协议层健康**：默认用 `Page.addScriptToEvaluateOnNewDocument` 在页面脚本前挂钩 `Worker` 构造器与 `postMessage`/`message`，抓到 `new(module) → post initialize → msg ready → post compile ×5 → progress×3 → result`；3 次 `success`（4424/4554/7002 B）、2 次 `compile-error`（484 B）。所以不是"Worker 起不来"或"消息丢失"。
- **二分排除法**：同一份 `dist/` 交给仓库自带 fixture 宿主（`scripts/test/plugin-fixture-server.mjs`，legacy、严格 CSP 含 `wasm-unsafe-eval`），在同一个 Chrome 里 7 案例 8 节点全部渲染成功；而 SiYuan 实际**不发 CSP 头**。→ 不是产物、不是浏览器能力、不是 CSP。
- 判别实验：手工清掉 3 个块节点的 `data-render-typst`/`data-typst-layout`/空容器，等 12s **无任何重扫**（观察器 `attributeFilter` 只含 `data-content`）→ 块级没有自愈路径，一旦丢提交就永久空占位。
- 当前假设（待插桩确认）：块级预览容器挂在宿主自有的 `.katex-display` 内，宿主随后的数学渲染重建该子树，克隆出的容器保留属性但丢失 shadow root；`finalizeBlockPresentation` 未完成，且没有机制再次触发渲染。
- 证据 [host-block-presentation-failure.json](evidence/M1-20261124/host-block-presentation-failure.json)（声明取代前一版的"4/4 全卡"）；手册 [HOST-HARNESS.md](HOST-HARNESS.md) 增补"查 `.typst-display` 而不是公式节点"的断言口径坑。
- 未改 `src/`、`tests/`：全仓 1196 通过 / 0 失败、`tsc` 0 仍成立。测试实例仍在运行（`SiYuan-Kernel.exe` pid 18516 / `chrome.exe` pid 43064），供下一轮直接复用。

## 2026-11-24 22:05 · 撤回 P0 误判：真实宿主渲染通过 `HOST-20261124-03`

- **结论翻转**：真实 stock 3.8.10 `browser-desktop` 上四条公式**全部正确**——行内 shadow svg `0 0 29.000 22.000`；块级 `a+b` `0 0 29.000 11.000`、`mat` `0 0 38.000 32.000`（均 `data-typst-layout=measured`）；故意写错的公式显示诊断面板、`layout=invalid`、无 KaTeX 回退。产物为规范构建 `8d844401…`（163,805 B）。
- **误判复盘（两次都对，但对象查错）**：第一轮查公式节点自身的 `shadowRoot`，插件却把结果挂在自建容器上；第二轮改查 `.typst-display` 类与 `innerHTML`，但该类只给行内用、shadow 内容永远不会进 `innerHTML`。正确口径已写成 [HOST-HARNESS.md](HOST-HARNESS.md) 的"断言口径"表，含三种错误写法。
- **代价与处理**：基于误判前提写的 `isOwnedPreviewMutation` 行为改动（把"宿主摘掉我们的容器"从过滤名单里放开）已**整体回退**——`src/index.ts`、`src/renderer/render-preview.ts`、`tests/renderer/render-preview.test.mjs` 全部恢复到本轮备份 tag 内容，全仓 1196 通过 / 0 失败、`tsc` 0。该过滤器的理论缺口作为 M1-11 挂账，等独立评审再决定是否收紧，不以未验证改动冒充修复。
- **净收获**：①真实宿主验证环境可用且可重复（无头内核 + 合成工作区 + CDP，手册化）；②E1-04 的 `.mjs` MIME、CSP 传递、stock 无 registry API 三项此前"未验证"得到实测答案；③`browser-desktop` 前端下的行内/块级/矩阵/诊断四类渲染通过，这是此前最缺的真实路径证据；④一套可复用的 CDP 驱动脚本（`cdp3.ps1` / `cdp-eval.ps1` / `cdp4.ps1` / `cdp7.ps1`，均在 `tmp/siyuan-host-20261124/`）。
- **教训**：没有宿主时，VM/fixture 里的"全绿"不能外推；有了宿主时，**断言口径本身**是最容易出错的一环——连续两轮都栽在这里。今后凡涉及 shadow DOM，先写最小 probe 确认"结果挂在哪个节点"，再写批量断言。
- 未签任何父任务：43 项完成率仍 **4/43**；E1-04/E1-06 仍需 Electron、真实浏览器、多窗口与卸载 dispose 才能签收。

## 2026-11-24 22:40 · 真实宿主卸载验证：插件侧干净、宿主侧留白 `HOST-20261124-04`

- 方法：同一 CDP 连接内完成"导航 → 等渲染 → 内核 `setPetalEnabled(false)` → 4s/10s 测量 → 重新启用复查"，避免跨连接的目标漂移。
- **插件侧 dispose 通过**：注入样式移除、`window.__typstNextRenderMode` 变 undefined、`[data-typst-preview]` 容器 4→0、`data-render-typst` 4→0、`data-typst-layout=measured` 2→0、worker target 5→3（10s 稳定不增长），重新启用后回到 5 并恢复正常渲染。
- **宿主侧 P1**：卸载后公式塌成高 8/0/0、无 `.katex`。对照实验：插件禁用时新开同一文档，宿主 KaTeX 正常（高 32/56；非法公式显示 `KaTeX parse error`；行内 42×17）→ 缺的是卸载后触发重渲染，不是宿主能力问题。用合法 LaTeX 源 + `custom-typstmath=1` 的文档复现同样现象，排除 `\t{...}` 非法源这一干扰因素。
- 线索：宿主内部调用形态是 `Protyle.mathRender(element, "<base>stage/protyle", true)`，插件 cleanup 的 `_n()` 只传元素；但本轮多次 `cdp-eval` 连到了不同 page target（出现过 `window.Protyle` 为 undefined），该线索**未可靠验证**，已写进证据的 notVerified，下一轮在单连接脚本内重测。
- 方法教训（本轮第二次）：**多标签浏览器里按"第一个 page target"取页面会取错**。以后凡是需要前后对比的实验，必须在同一个 PS 脚本、同一个 WebSocket 连接内完成，并断言 `location.href` 与预期 doc id 一致。
- 证据 [host-unload-blank-formulas.json](evidence/M1-20261124/host-unload-blank-formulas.json)；任务板 M1-04 转 in_progress。未改 `src/`、`tests/`：全仓 1196 通过 / 0 失败、`tsc` 0 仍成立；43 项完成率仍 4/43。

## 2026-11-24 23:05 · 卸载留白根因定位 `HOST-20261124-05`

- 用单连接脚本 `unload-diag.ps1` / `unload-console.ps1`（按 doc id 选 target + 断言 `location.href`）复测，消除上一轮的目标漂移。顺带确认：`document.querySelector('.protyle-wysiwyg')` 取到的未必是当前文档的容器（存在多个 wysiwyg），这也是上一轮多次测量互相矛盾的来源之一。
- **根因 1（主因）**：该 Web 前端 `window.Protyle` 恒为 `undefined`（渲染前后一致）。插件 `_n()` / `host_math_render` 的前置是 `typeof a.mathRender === "function"`，取不到就**静默跳过**——卸载期间 console 钩子只捕获到「本文档启用 Typst 渲染」一条，没有任何重渲染失败日志，正好印证分支没进 try。
- **根因 2（叠加）**：接管时 `parent.replaceChildren(ourContainer)` 删掉了宿主已渲染的 KaTeX 子树（卸载前 `.katex` 计数 0，而插件禁用新开同文档为 3 个 `.katex`）。因此"没有可恢复内容"+"没有触发重渲染"共同导致留白。
- 手工验证 `window.Protyle.mathRender(...)` 直接抛 `Cannot read properties of undefined`，与"全局不存在"一致。
- 修法（写入证据 fixPlan）：**追加容器而不是替换**，宿主 KaTeX 留在下方由既有 CSS 隐藏；卸载时移除容器+样式即可露出宿主渲染，不依赖宿主钩子。需要同步把 `renderPreviewRootOf` / `block_shadow_root_of` / 布局测量从 `firstElementChild.firstElementChild` 改为按 `[data-typst-preview]` 属性查找，并补两层回归（真实宿主 + fixture）。
- 未做实现：该改动牵动块级几何测量与紧凑布局，按工程纪律留给独立批次 + 独立复核，不在长会话末尾仓促改。未改 `src/`、`tests/`：全仓 1196 通过 / 0 失败、`tsc` 0；43 项完成率仍 4/43。

## 2026-11-24 23:45 · 修复卸载留白：接管保存 / 清理恢复 `HOST-20261124-06`

- 放弃"追加容器"的大改（会牵动块级几何测量与多处查找逻辑），改用更小的对称改动：**接管时保存、清理时恢复**。
- 实现（`src/renderer/render-preview.ts`）：新增 `displacedPreviewChildren: WeakMap<container, readonly Node[]>`；`ensureRenderPreview` 在 `replaceChildren` 前保存父节点原有 `childNodes`；`clearRenderPreview` 移除容器后按原顺序 `parent.append(...displaced)` 恢复，并对恢复节点登记 `ownedPreviewParents`，让这次插入被 `isOwnedPreviewMutation` 当作自有变更。
- 测试替身补 `get childNodes()`（真实 DOM 本就有），新增 block/inline 两条回归：接管后父节点只剩容器、清理后按原顺序恢复宿主内容且容器标记消失。全仓 1198 通过 / 0 失败、`tsc` 0。
- 真实宿主复查（单连接脚本，产物 `9f2e3018…`）：卸载后块高 **8/0/0 → 72/56/52**、`.katex` 0→2、行内宽 0→42；重新启用回到 24/104/130；worker 6→4→5。修复目标达成。
- 已知缺口（已写进证据）：①恢复动作会触发 childList 变更，循环风险目前只靠真实宿主观察（连续启停 3 次无异常），单测覆盖不到——替身的 `append` 不记录 mutation；②Electron 桌面壳里 `window.Protyle` 是否存在未验证，桌面端行为可能不同；③两次接管之间宿主改内容时恢复的是"上一次接管前"的版本，符合清理语义但未专项验证。
- 已派独立复核（reviewer），结论待回。

### 补充：连续启停稳定性（2026-11-24 23:55）

- `cycle-test.ps1` 在同一连接内跑 3 轮 `setPetalEnabled(false)` → 5s 测量 → `(true)` → 11s 测量，三轮结果逐项一致：卸载后容器 0、`.katex` 2、块高 72/56/52；启用后容器 4、块高 24/104/130、注入样式节点恒为 1、`[data-node-id]` 总数恒为 17。
- 结论：恢复路径**没有**产生重复内容、没有节点累积、也没有触发"恢复→重扫→再清理"的循环。这补上了证据里 `knownRisk.notCoveredByTests` 的实测部分（单测仍覆盖不到，因为测试替身的 `append` 不记录 mutation）。

### 补充：宿主取证脚本迁入仓库（2026-11-25 00:00）

- 问题：此前所有 CDP 驱动脚本都放在 `tmp/siyuan-host-20261124/`，而 `tmp` 被 `.gitignore` 忽略——一旦清理临时目录，这套真实宿主验证能力（本轮花了多轮才试对）就会丢失。
- 处理：把可直接复用的 5 个脚本 + 2 个探针迁到 `scripts/test/host/`，补 `README.md`（含"断言口径"与两个 WebSocket/多标签坑），并把 `HOST-HARNESS.md` 的指引改到仓库路径；`siyuan-unload-gate.ps1` 增加 `-WorkRoot` / `-Port` 参数，去掉硬编码路径。
- 迁移后用仓库路径重跑一次卸载门禁，结果与 `tmp/` 版本一致（卸载后 72/56/52 + `.katex` 2；启用后 24/104/130）→ 迁移动作未改变行为。

### 独立复核与 R1/R2 加固（2026-11-25 00:20）

- reviewer 结论 **PASS-with-nits**。确认：核心实现正确（重复接管不覆盖快照、重复 clear 幂等、容器被宿主移除后 clear 不动宿主内容、clear→ensure→clear 两轮 HTML 一致、block 的 `.protyle-attr` 未受波及、inline 的文本节点顺序原样恢复、快照以容器为弱键不会无界持有）；循环防护的登记是承重逻辑（删掉即失效）。
- **R1（真缺陷，我第一版引入）**：宿主在容器之前插入节点（游标/装饰 span）后再接管时，`firstElementChild` 不是容器 → `renderPreviewRootOf` 返回 null → 新建容器，并把**旧插件容器**当宿主内容存进快照；清理时把这枚无 shadow 的旧容器写回 DOM，宿主 KaTeX 永久丢失。修法：新增 `findPreviewContainer` 按 `[data-typst-preview]` 属性在父节点直接子元素里查；快照过滤掉任何插件容器。加两条用例，变异验证（退回只看 firstElementChild）精确失败 2 条。
- **R2（低危）**：恢复出的宿主节点被永久登记进 `ownedPreviewParents`，宿主随后对同一父节点的重渲染会被吞掉，扩大 M1-11 缺口。改为一次性 `pendingOwnedAdditions`，只把这一次恢复插入判为自有；加用例断言第二次同形变更返回 false，变异验证同样精确失败 2 条。
- **R3/R4 未完全处理**：把测试替身整体升级成真实 mutation 形状会让 9 条既有用例失败（reviewer 已证明改前后失败集合相同，属 M1-11 既有缺口），因此本轮只补了针对性用例；R4 的真机断言偏弱点（行内宽 42 前后相同、首块 72 vs 32、holder class 未还原、残留属性未断言）登记为 M1-04 剩余项。
- 门禁：全仓 **1202 通过 / 0 失败**、`tsc` 0、`build:offline` 0、`check-release` 0；产物 `dist/index.js` `6a31d1bd…`、worker 未变；用仓库路径的 `siyuan-unload-gate.ps1` 复跑，卸载后仍 72/56/52 + `.katex` 2、启用后 24/104/130。

## 2026-11-25 01:00 · R4 真机断言补强与残留类回收 `HOST-20261124-07`

- **断言口径先修**：页面里有 2 个 `.protyle-wysiwyg`，原来的 `document.querySelector` 量到了空容器，得出"0 个公式"的假结论。改为选"装着数学节点的那个 wysiwyg"，并逐块记录 holder class／子元素序列／高度／`.katex`、逐行内记录 `.katex`／文本／尺寸、另加 5 项残留断言；同时删掉门禁里会手工改 DOM 的 try1/try2 诊断步骤。
- **由此定位 R4 的未解项**：reviewer 指出"首块卸载后 72 vs 对照 32"。实测 holder 的 class 在卸载后仍是 `katex-display`——`presentBlockMath` 加上去之后**全仓没有回收路径**。改成在卸载后回空类后，高度立刻变成 32，与对照完全一致 → 根因确认。
- **修复**：`src/renderer/block-presentation.ts` 新增 `clearBlockPresentation(element)`，用 WeakSet 记录"本插件加过类"的 holder，只回收自己加的那次（宿主自带 `katex-display` 的不动）；在 `src/index.ts` 的 `cleanup_claim_output` 与 release 路径接入。补用例：回收自己加的类、宿主自带类不被摘、重复清理安全。
- **真实宿主复测（产物 `833eae96…`）**：卸载后三块高度 **32/56/52**（对照同为 32/56/52）、holder class 全为空、两块宿主 KaTeX 可见 + 一块 `ft__error`（非法 LaTeX）、行内 `.katex` 出现且文本 `c+d`、`data-render-typst`/`data-typst-layout`/`data-typst-katex-fallback`/样式节点全部归零；重新启用回到 24/104/130。
- 门禁：**1203 通过 / 0 失败**、`tsc` 0、`build:offline` 0、`check-release` 0；`dist/index.js` 164,371 B `833eae96…`、worker 未变。
- 备注：门禁文档里第 2、3 块渲染态 `layout=invalid` 是测试文档写法所致（内容是 `\begin{pmatrix}` 与 `\nopeundefined`，不是合法 Typst），不是测量缺陷；已在证据里标注，避免误读。

## 2026-11-24 23:30 · 多窗口门禁（M1-05 第一部分）`HOST-20261124-08`

- 新增 `scripts/test/host/probe-doc-state.js`（共享探针：限定到装着数学节点的 `.protyle-wysiwyg`，逐块记录 layout/holder class/高度/`.katex`/残留、逐行内记录 `.katex`/文本/尺寸）与 `scripts/test/host/siyuan-multiwindow-gate.ps1`；卸载门禁改为复用同一探针，避免两处断言漂移。
- 多窗口实测（同一内核、两个标签 = 两个独立 realm、两份文档）：
  - 渲染：A 4 容器、B 4 容器，各自独立；
  - 停用：两边 style 移除、容器 0；A 回到宿主 KaTeX（32/56/52，2 个 `.katex`），B 因源码是 `\t{...}`（非合法 LaTeX）显示 parse error —— 属文档写法差异；
  - 启用：两边各自恢复（A 24/104/130，B 24/55/156）；
  - worker：4 → 2 → 4（每标签一个插件 worker），无跨窗口串扰、无重复注入（styleNodes 恒为 1）。
- 未覆盖：Electron 多窗口、同页多 root（浮窗/表格 richText/AI 面板）、长时内存稳态、同文档并发编辑 → 已写进证据 notCovered，M1-05 保持 in_progress。
- 本轮无 `src/` 改动：1203 通过 / 0 失败、`tsc` 0，产物仍 `833eae96…`。

## 2026-11-24 23:35 · 真实宿主懒初始化验证（E1-04）`HOST-20261124-09`

- 新增 `scripts/test/host/siyuan-lazy-init-gate.ps1` 与 `probe-lazy-init.js`（按类型统计 `/plugins/<name>/` 下的请求数：index/worker/fonts/wasm/other）。
- **基线（纯 LaTeX 文档）**：插件已加载（样式注入、`__typstNextRenderMode` 就位），但 worker/fonts/wasm 请求数**全为 0**；无容器、无认领；宿主 KaTeX 正常（2 块，高 32/56）；worker target 5。
- **触发（把一条公式改成 `\t{ a + b }`，等价一次编辑）**：worker 1 + 字体 23 + wasm 2，恰好 1 容器 1 认领，同文档另一条公式仍走 KaTeX（混合正确），worker target 5→6。
- 价值：E1-04 的「普通 KaTeX 文档零下载/零初始化」从夹具级升到真实宿主级，并证明初始化是"首次需要时才发生"而非加载即预热。
- 未覆盖：切回纯 KaTeX 文档后 warm worker 是否释放、慢网络首屏、硬超时/换池、多窗口内存与 Node 24 → 已写进证据 notVerified；E1-04 父任务不签。
- 本轮无 `src/` 改动：1203 通过 / 0 失败、`tsc` 0，产物仍 `833eae96…`。

## 2026-11-24 23:50 · 真实宿主硬超时与重建（M1-03 第一部分）`HOST-20261124-10`

- 新增 `scripts/test/host/siyuan-timeout-gate.ps1`：注入 Worker 包装，在捕获阶段吞掉所有 `kind==='result'`（等价 worker 卡死），单公式文档避免 FIFO 拉长观察窗；并把探针补上「容器 shadow 内的诊断」与 worker target **身份**（不只数量）。
- 超时测量（100s 后）：`data-typst-diagnostic=infrastructure-error`，面板文案「Typst 编译基础设施错误：TypstCompileServiceError: Worker compile hard timeout」；认领释放、KaTeX 回退标记置位 → **失败可见、无卡死**。
- 重建证据：worker target id 集合在超时时回到基线（渲染期新增的那个已消失），恢复阶段出现新 id `253990F4`，同一节点随后 `layout=measured`、shadow 内有 SVG → 是重建会话而非复用。
- 过程记录：第一版只丢首条 result，插件的 visible 重试拿到新结果，没触发超时；改为持续丢弃才暴露出超时路径。这说明「重试一次」在真实宿主确实生效（与 VM 测试一致）。
- 未覆盖：真实长编译超时、迟到旧结果不覆盖新源的真实边界、400 次换池、取消宽限 → 写进证据 notCovered；M1-03 保持 in_progress。
- 本轮无 `src/` 改动：1203 通过 / 0 失败、`tsc` 0，产物仍 `833eae96…`。

## 2026-11-25 00:00 · 真实宿主 400 次换池（M1-03）`HOST-20261124-11`

- 新增 `scripts/test/host/siyuan-rotation-gate.ps1`：页面内 `setInterval` 每 400ms 改写单公式块的 `data-content` 为 `\t{ a + N }`（N 递增），共 420 次；每 15s 采样一次 Chrome worker target 集合。
- **第一次跑无效并已修正**：内容被写成 `\\t{`（多重转义），插件不再认领，实际上没走 Typst 编译。修正转义后加了一条前置断言（首改后 `claimed=true`），确认这次真的在编译。
- 第二次结果：worker target 由 `08FEA62A…` 换成 `CB107BA8…`（发生在 n=379~416 之间），宿主自身 3 个 worker 保持不变、页面未重载；换池后最后一次内容 `\t{ a + 420 }` 仍 `layout=measured`、认领正常 → **换池生效且渲染不中断**。
- 未覆盖：无法精确观察第 400 次计数（client 内部计数不外露，只能界定区间）；换池期间在途任务行为、内存随换池变化未断言 → 写进证据 notCovered。
- 本轮无 `src/` 改动：1203 通过 / 0 失败、`tsc` 0，产物仍 `833eae96…`。

## 2026-11-25 00:12 · 慢网络首屏实测（M1-02）`HOST-20261124-12`

- 新增 `scripts/test/host/siyuan-slow-network-gate.ps1`：CDP 禁缓存 + 限速（1 MiB/s、100ms 延迟），每 4s 采样容器/SVG/诊断/认领与插件资源计数。
- 结果：资源逐步到达（5s→8 字体、10s→19、16s→21、39s→首个 wasm、45s→2 wasm），**首个已提交 SVG 在 49s**；180s 初始化预算内，无诊断、无回退。资源不是一次全到，证明限速确实作用在插件资产拉取上，而不是本地满速。
- 未覆盖：200 KiB/s（56MB ≈ 280s，会超预算）下的超时提示、CJK 24.5MB 字体首屏、反代/断流、二次首屏缓存命中 → 写进证据 notCovered。
- 本轮无 `src/` 改动：1203 通过 / 0 失败、`tsc` 0，产物仍 `833eae96…`。

## 2026-11-25 09:35 · 表格单元格内公式（M1-05 另一半）`HOST-20261125-01`

- 隔夜续跑，内核与 Chrome CDP 均存活，无需重建环境。
- **先修正探针错误**：SiYuan 3.8.10 的表格单元格是 `div.table > div[contenteditable=false] > table > tbody > tr > td`，没有 `.table__cell-rich` 类。上一轮按该类统计得出 `cellRich=0`，误以为表格没生效；实际公式节点就在 `<td>` 里。`probe-doc-state.js` 已补 `inTable` / `cellSelector` / `tableCellsWithMath`。
- 实测（1 个正文块级 + 2 个 `<td>` 内行内，全部 `\t{...}`）：渲染出 3 个容器（块级高 24 `layout=measured`；单元格内 42×17、45×17）；停用后容器 0、交还宿主（因 `\t{...}` 非合法 LaTeX，宿主显示 parse error，符合预期）；重新启用恢复 3 个容器。
- 未覆盖：独立 protyle root（浮窗/反链面板/AI 面板）、Electron 多窗口、长时内存稳态、同文档并发 → 写进证据 notCovered，M1-05 保持 in_progress。
- 本轮无 `src/` 改动：1203 通过 / 0 失败、`tsc` 0，产物仍 `833eae96…`。

## 2026-11-25 10:00 · 转向未开工阶段：E3-02 离线核心 `E302-20261125-01`

- 判断：M1 在无 Electron/GUI 条件下可采的证据已基本采完（懒初始化、慢网络、硬超时、换池、卸载恢复、多标签、表格单元格），继续榨取需要 GUI 交互或另一台机器。按上轮声明的默认路线转向前进。
- 新增 `src/features/conversion/subset.ts`：声明子集 = 符号 41 条 + 结构化 15 条（pmatrix/bmatrix/cases、四种 left-right 定界符、overset/underset、frac/sqrt/root/text、上下标），每条标注 `reversible` 与 `loss`；另列 9 条**明确排除**的写法与理由（\\epsilon/\\varepsilon 口径不同、\\mathbb/\\mathcal 字体回退、\\newcommand/\\def 宏、\\overrightarrow 无等价构造等）。
- 新增 `src/features/conversion/latex-to-typst.ts`：子集内递归解析与发射；子集外一律返回 `status: "refused"` 并**原样带回输入**（实现"失败留原文"）；不可逆构造转换后附 non-equivalence 提示；输出 `changes`（含 from/to/latex/typst）供"逐项确认替换"。
- 新增 `tests/conversion/latex-to-typst.test.mjs` 11 例：三种环境、left-right 四种定界符、overset/underset、frac/sqrt/root/text/上下标、符号全表逐一映射、引号转义、12 条失败语料（含未闭合、重复上标、环境外 `&`/`\\\\`、`$`/`#`）、空与非字符串输入、子集自洽。
- 过程中修掉三个实现 bug：`readCommandName` 重复消费反斜杠、`\\end{` 的花括号被重复消费、`\\sqrt[...]` 缺少 `]` 终止符（文本扫描也不在 `]` 处断开）；以及一处子集缺口（`\\left\\{` 没有对应条目）。
- 门禁：全仓 **1214 通过 / 0 失败**、`tsc` 0、`build:offline` 0；`dist/index.js` 哈希未变（模块未接入组合根）。E3-02 父任务不签：缺反向、UI、写回与宿主验收。

### E3-02 反向与往返（2026-11-25 10:30）

- 新增 `src/features/conversion/typst-to-latex.ts`：识别子集内的 `frac/sqrt/root/mat/cases/attach`、符号名、字符串、上下标与括号组；`mat(delim: "[")` → bmatrix、`attach(b, t:)`/`attach(b, b:)` → overset/underset；字符串 → `\text{}`；括号组 → `\left...\right` 并带不可逆提示。
- 新增 `src/features/conversion/index.ts` 统一入口（含 `convertMathSource(source, direction)`）。
- **规范形约定**：以 Typst 为规范形，且上下标操作数内不写空格（`x^(a+b)` ↔ `x^{a+b}`），这样 `latex→typst→latex→typst` 稳定。为此同时调整了正反两个方向的上下标发射。
- 修掉三个实现 bug：`parseCall` 与 `parseRows`/`parseArguments` 重复消费 `(`；`mat` 无反斜杠定界符时错误地发出 `\begin{mat}`（应为 pmatrix）；`mat(delim: "[")` 的具名参数没被识别。
- 测试：`tests/conversion/typst-to-latex.test.mjs` 10 例（反向构造、符号全表、11 条失败语料、往返稳定 ×2、规范拼写）。
- 门禁：全仓 **1224 通过 / 0 失败**、`tsc` 0、`build:offline` 0；`dist/index.js` 哈希未变（未接入组合根）。

### E3-02 逐项确认替换模型层（2026-11-25 11:00）

- 新增 `src/features/conversion/plan.ts`：`buildConversionPlan` / `defaultAcceptance` / `applyConversionPlan` / `describePlan`，并从 `index.ts` 导出。
- **粒度决定**（写进代码注释）：以**单条公式为一项**。公式内部不拆段替换——一个公式的 AST 是整体的，只替换其中一段容易产出语法不完整的中间态。公式内部用到哪些构造、是否不可逆，作为 `changes`/`notes` 呈现给用户判断"这条要不要换"。
- 安全性质：拒绝项**永不写入**（"失败留原文"）；未接受 / 无变化 / 未知 id 全部进 `skipped` 并带原因（`not-accepted` / `refused: …` / `unchanged` / `unknown-id`），不静默丢弃；重复 id、空 id、非法方向直接抛错。
- 默认勾选：只选"可转换且无不可逆提示"的项，含 loss 的需用户显式勾选。
- 测试 9 例；全仓 **1233 通过 / 0 失败**、`tsc` 0、`build:offline` 0；`dist/index.js` 哈希未变。
- 已知缺口：反向（Typst→LaTeX）暂不产出逐项 `changes`，只有 notes。

### E3-02 写回适配层（2026-11-25 11:25）

- 判断：不直接接一个裸写回。总计划的写回约束（未确认零写入、写前核对源版本、写后读回验证、失败不静默）如果等到接宿主才实现，最先丢的就是这些性质。因此先做**依赖注入的纯逻辑适配层**，用测试锁住它们。
- 新增 `src/features/conversion/writeback.ts`：`writeConversion(item, deps)` 与 `writeConversionBatch(items, deps)`。
  - 写前读源，与计划里的 `source` 逐字符一致才继续，否则 `stale`（**不覆盖**）；
  - 写入后读回，必须等于 `target`，否则 `verify-failed`；
  - 目标不存在 → `missing`；无变化 → `unchanged`（零 I/O）；
  - 读取/写入异常一律映射为显式失败（`write-failed`，带前缀区分 read/reread）；
  - 批量**顺序执行**（同一文档不应并发争用），单项失败不中断，失败列表带状态；重复 id / 空 id 抛错。
- 测试 11 例，修掉一个测试自身的 key 写错（把 id `c` 写成键 `z`）。
- 门禁：全仓 **1244 通过 / 0 失败**、`tsc` 0、`build:offline` 0；`dist/index.js` 哈希未变（未接入组合根）。

### E3-02 写回真机端到端（2026-11-25 12:00）

- 新增 `scripts/test/host/siyuan-conversion-e2e.ps1`：读块源 → 写回 → 读回 → DOM 观察 → 外部改动可见性 → 恢复原源。为避免命令行引号吞掉公式里的空格/反斜杠，加了 `-ConfigFile` JSON 输入模式。
- 结果（案例 `\left( x + 1 \right)` → `(x + 1)`）：
  - `getBlockKramdown` 解析出 `\left( x + 1 \right)`，与计划里的 source 一致；
  - `updateBlock` code 0，读回 `(x + 1)` 与 target 一致；
  - **页面无需 reload 即重渲染**（`data-content` 更新、宿主 KaTeX 正常，高度 32）；
  - 第三方写入 `y + 2` 后立刻读到新值 → 读接口无缓存，stale 检测的前提在真实宿主成立；
  - 结束恢复原源并读回校验。
- 过程坑：PowerShell 里 `` `$ `` 是转义序列，拼 `$$` 用双引号会写出 `$\$` 把块写坏；改成单引号拼接，并把测试块恢复。
- 顺带修正转换器 `changes[].typst`：之前结构化构造记录的是占位（原文），现在记录真实转换结果（`\frac{1}{2}`→`frac(1, 2)` 等）。
- 门禁：**1244 通过 / 0 失败**、`tsc` 0、`build:offline` 0；`dist/index.js` 哈希未变。

### E3-02 宿主适配器与并发语义（2026-11-25 12:30）

- 新增 `src/features/conversion/host-writeback.ts`：`extractMathBlockContent`（kramdown → 公式内容，含属性行与 CRLF）、`buildMathBlockMarkdown`、`createHostWritebackDeps(post)`（读：code 非 0 时 not-found 返回 null、其余抛错；写：updateBlock）。测试 7 例，含"与适配层串联"的成功与 stale 两条。
- 新增 `scripts/test/host/siyuan-concurrency-probe.ps1`，用同一个块模拟两个写者：
  - **阶段一（裸读-改-写）**：A、B 都基于 S0，A 写 S1，B 不回读直接写 S2 → 最终 `S2 by B`，**A 的改动被静默丢弃**；
  - **阶段二（写前回读）**：同样起点，B 写前回读到 `S1 by A` ≠ S0 → 拒绝写入 → 最终 `S1 by A`。
- 结论（已写入[并发证据](evidence/E3-02/host-writeback-concurrency.json)的 implication）：写前回读 + 写后验证必要但不充分；消除窗口需 patched 的 `convertMath` 事务；stock 宿主上不得宣称并发安全。
- 未覆盖：微秒级同时写、updateBlock 的撤销单元与跨窗口广播、加密/只读笔记本。
- 门禁：**1251 通过 / 0 失败**、`tsc` 0、`build:offline` 0；`dist/index.js` 哈希未变。

### E3-02 一次操作与真机重渲染（2026-11-25 13:00）

- 新增 `src/features/conversion/operation.ts`：`runConversion(requests, deps, {direction, acceptedIds?})` 串起"计划→逐项接受→写回→汇总"，返回 plan/writes/skipped/writeback/ok；`describeRun`、`describeFailure` 给出可直接展示的中文摘要。语义：拒绝项永不写入；`ok` 只有在**没有任何失败**（含计划拒绝）时才为 true。测试 8 例（含 stale / missing / verify-failed / 反方向 / 摘要文案）。
- 顺手清掉自己写的一处冗余测试代码（stale 用例里残留的无用 deps 改写），保持测试可读。
- 真机验证（新增证据 [host-convert-write-render.json](evidence/E3-02/host-convert-write-render.json)）：
  - 写回前：`\t{ \frac{1}{2} }` → 插件 `layout=invalid`、`containerSvg=false`、高 104（LaTeX 写法对 Typst 非法，显示诊断）；
  - 写回后：`\t{ frac(1, 2) }` → **自动重渲染**，`layout=measured`、`containerSvg=true`、高 47，全程无 reload；
  - 读回一致、外部改动可见、结束恢复原文。
- 门禁：**1259 通过 / 0 失败**、`tsc` 0、`build:offline` 0；`dist/index.js` 哈希未变（未接入组合根）。
- 未覆盖：插件内命令/UI 触发、双栏 diff、UI 路径上的并发 stale、跨窗口广播、undo 语义、加密/只读笔记本。

### E3-02 插件内入口（预览）与测试基建补齐（2026-11-25 13:20）

- `src/index.ts` 新增顶栏按钮「转换公式预览（LaTeX → Typst，不写回）」：逐视图根（`.protyle-wysiwyg`）收集公式节点，`buildConversionPlan` 出计划后 `showMessage` 摘要。**只出计划，不写回**。
- 过程中撞到三个坑，都记下来了：
  1. 首版用后代选择器 `.protyle-wysiwyg [data-type=...]`，VM 宿主的选择器引擎不支持 → 改为"先取视图根、再在其中查"，同时也避免多页签串数据；
  2. VM 宿主根本没有 `addTopBar` 替身（顶栏接线一直没被测过）→ 补替身并暴露 `topBarButtons()`；新增用例断言两个按钮、点预览后的摘要、拒绝计数、默认不勾不可逆项、**预览不修改 data-content**；
  3. 替身的 `matches()` 不支持逗号列表与 `[attr="value"]` → 扩展它，而不是为凑测试去扭生产代码。
- 真机验证：探针一开始只按 `[title]` 找按钮，报"不存在"；实际 **SiYuan 把 addTopBar 的 title 渲染成 `aria-label`**。改按 `[title], [aria-label]` 匹配后点击成功，snackbar 显示「共 1 条：可替换 1、拒绝 0、无变化 0、含不可逆构造 1；默认勾选 0 条」。
- 门禁：**1260 通过 / 0 失败**、`tsc` 0、`build:offline` 0；`dist/index.js` 179,999 B `e6bf4b14…`（转换模块首次进入 bundle）。
- 未完成：写回接入入口（确认步骤）、双栏 diff、UI 路径上的并发 stale 验证。

### E3-02 插件内写回（两步确认）（2026-11-25 13:50）

- 入口改为两步：第一次只出计划并提示「10 秒内再次点击写入」；第二次在同一按钮上执行写入。用内存态而非原生 confirm 对话框，避免阻塞式 UI，也让 VM 测试可确定性地覆盖。
- 新增 `src/features/conversion/kernel-post.ts`：把宿主 `fetchPost(url, data, callback)` 适配成 Promise 式 `KernelPost`（无 code 且有 msg 视为失败；同步抛错转 reject）。
- 写入链路：`createKernelPost(fetchPost)` → `createHostWritebackDeps(post)` → `runConversion(...)`，因此**自动带上**写前回读、写后验证与失败汇总（无需在入口里重复实现）。
- 真机验证：`\frac{1}{2}`（强制 Typst 文档，`layout=invalid`、无 SVG）→ 预览不改内容 → 第二次点击后内容变 `frac(1, 2)`、`layout=measured`、SVG 出现。
- 测试基建：VM 的 `siyuan` 替身补 `fetchPost`（内存内核，只实现 getBlockKramdown/updateBlock，可 override 模拟 stale/失败）；登记三个新模块；新增 3 例（预览不写、两步写入、stale 拒绝）。
- 坑与缺口：写入完成提示条约 3s 自动消失，首次探针在 3s 读取已为空；第二次复跑因块复位未生效走到「无变化」分支。都记进证据 gaps，没有把它当作写入失败的证据。
- 门禁：**1262 通过 / 0 失败**、`tsc` 0、`build:offline` 0；产物 `dist/index.js` 192,957 B `f74e77d0…`。

### E3-02 双栏 diff + 逐项勾选 UI（2026-11-25 14:20）

- 新增 `src/features/conversion/diff-view.ts`：`buildDiffRows`（状态/可勾选/默认勾选/徽标/说明）与 `renderDiff`（注入最小 DOM 接口，产出两栏列表 + 复选框 + 说明，返回 `selectedIds()` 控制器）。
- 入口从"两步点击"改为**自建轻量模态**：标题 + diff 列表 + 取消/写入选中项。不用宿主 `Dialog`，既便于 VM 测试也避免依赖宿主 DOM 结构；顺带在插件注入的样式里补了模态与两栏的 CSS。
- 测试基建两处修复：替身缺 `appendChild`、`addEventListener` 是空实现（历史上 UI 交互根本无法测）→ 现在记录监听器，测试可模拟点击。
- 真机验证（[证据](evidence/E3-02/host-diff-modal.json)）：`\frac{1}{2}` → 打开模态（1 行/1 复选框/默认勾选/可见）→ 点写入 → 提示「已写入 1 条，失败 0 条」→ 内容变 `frac(1, 2)`、`layout=measured`、SVG 出现。
- 门禁：**1266 通过 / 0 失败**、`tsc` 0、`build:offline` 0；`dist/index.js` **196,603 B** `0b294a9c…`（原记 195,179 B 有误，2026-11-25 复核审计指出并更正；哈希可信）。
- 未覆盖：不可逆项的**真机**显式确认（单测覆盖默认不勾）、UI 路径并发、撤销单元/跨窗口广播、Electron/移动端。

### E3-02/E2-02 UI 门禁（2026-11-25 14:45）

- 新脚本 `scripts/test/host/siyuan-conversion-gates.ps1`（两阶段：不可逆确认 / stale 拒绝），无需改插件代码。
- 阶段一：`\left( x + 1 \right)` → 模态打开时复选框**未勾选**（含不可逆默认不勾）；手动勾选 → 确认 → 「已写入 1 条，失败 0 条」，内容 `(x + 1)`、`layout=measured`、SVG 出现。
- 阶段二：打开模态后由内核 API 把源改成 `\left( y + 3 \right)` → 确认 → 「**已写入 0 条，失败 1 条**；首个失败：… 源已变化（计划为 \"\\left( y + 2 \\right)\"，当前为 \"\\left( y + 3 \\right)\"），已拒绝覆盖」，内容保持 `\left( y + 3 \right)`。
- 过程坑（同一处第二次踩）：阶段一与阶段二的提示条文案可能相同，snackbar 停留约 8 秒，第一次跑阶段二读到了阶段一的旧文案；加 9 秒等待并先断言「阶段开始前 snackbar 为空」后才可靠。
- 意义：E2-02 写回契约的三条（确认后才写、写前核对源版本、失败不静默）首次在 UI 路径端到端成立；并明确 stock 宿主的保护是"检测并拒绝"，不是原子条件写。
- 无 `src/` 改动：1266 通过 / 0 失败、`tsc` 0；产物仍 `0b294a9c…`。

### E1-05 真机诊断定位：修掉 package="" 导致的失效（2026-11-25 15:10）

- 新增 `scripts/test/host/siyuan-diagnostic-probe.ps1`（单连接：导航 → 读 `[data-typst-preview]` 容器 shadow 内的诊断面板文本）。
- 首次运行发现：面板显示 `</project/.jobs/job-2.typ, 6:3-6:7>`（虚拟路径 + 模板坐标），而不是用户公式位置。
- 离线复现同一 range（`6:3-6:7` + `\t{ nope_undefined }` 解析出的内容）时映射函数返回 `origin=user, userRange=1:2-1:6`——所以问题不在映射算法，而在**判定**：`locateCompileDiagnostic` 要求 `package === null`，真实宿主传的是**空字符串**。
- 修复：`package` 为 `""` 也按"无包名"处理；补一例单测（`package: ""` + job-2.typ + 6:3-6:7 → 1:2-1:6）。重新构建部署后真机面板显示 `<用户公式 1:2-1:6>`。
- 教训：这是"单测用 null、宿主传 `""`"的典型边界差异——映射逻辑正确但功能在真实宿主下完全失效且不报错。以后凡"可选标识字段"的判定，都要覆盖 null / undefined / `""` 三种形态。
- 门禁：**1267 通过 / 0 失败**、`tsc` 0、`build:offline` 0；产物 `dist/index.js` `67f0695c…`。

### M1 签收审计（2026-11-25 15:30）

- 独立复核（只读）逐条对照总计划验收口径，结论：**E1-01～E1-08 全部不可签收**；证据 `docs/engineering/evidence/M1-20261125/signoff-audit.json`（40 KB，含每任务的 acceptance/items/verdict/minimumMissing）。
- 硬阻断：Electron 桌面壳从未启动；E1-04 的『Web/桌面验证』因此不成立（§5.1 禁止用 Web 替代桌面）。
- 审计纠正我四处高估：导出饥饿只有 VM 语义；E1-02 缺具名证据且两层缓存实为一层；产物字节数记错（`0b294a9c` 实为 196,603 B）；7 份真机证据未绑产物哈希。
- 本轮据此做的记账修正：①台账与 WORK_LOG 的字节数改为 196,603 B 并注明更正来源；②给 lazy-init / slow-network / timeout / rotation / multiwindow / table-cell / unload-blank 七份证据补 `artifactBinding`（写明部署构建 `833eae96` 与 164,371 B，并标注"事后按日志补记，非重新验证"）；③E3-02 证据里同样的字节数错误一并改正；④BOARD 第 2 节加审计结论与关键阻断。
- 复核同时指出我两处低估：E1-04 完成度比叙述高（缺 3 项）；E1-06 的启停残留证据已足够硬。二者已写进审计 JSON，供后续签收时参考。

### 按审计缺口补证 + Electron 侦察（2026-11-25 15:50）

- 新增 `scripts/test/host/siyuan-fixture-csp-gate.ps1`（单连接：导航 → addCases → summary），对**当前产物** `67f0695c` 跑严格 CSP 夹具：7 案例 8 节点、6 出 SVG、1 错误案例有诊断、1 重复案例共用渲染、`errors: []`。证据 `evidence/E1-04/strict-csp-current-artifact.json`。夹具 ≠ 真实宿主，不能替代。
- E1-05『warning 可出图』：试了 `#set text(font: "Nope")`、`emph[]`、`#text(font:…)` 等 7 种写法，在 typst.ts 0.6.1-rc3 下要么是编译错误、要么静默回退无诊断 —— **没有构造出 warning 用例**，如实记为未证（`evidence/E1-05/warning-case-unconstructible.json`），并列出下一步（查 typst 0.13 warning 触发条件后重试）。
- Electron 侦察（只读）：`C:\Program Files\WindowsApps\89C2A984.SiYuan_3.8.10.0_x64__1qfd3tsw4ngc2\app\SiYuan.exe` 存在，`resources/app` 为 Electron 主进程；启动会用 `--remote-debugging-port` 接入。**未启动**：会在用户桌面开 GUI 窗口，且与运行中的 serve 内核抢 6806；已向用户确认。

### E1-03 宿主反例 + 宿主版本漂移（2026-11-25 18:20）

- 隔 5 小时后内核已退出（6810 返回 502），重启 `serve --workspace ws2` 恢复；**日志显示应用已从 3.8.10 自动升级到 3.8.12**（`/api/system/version` 确认 3.8.12）。工作区数据、插件启用态与文档都保留。
- 影响：此前全部真机证据的宿主身份是 3.8.10，现在必须按版本分别记录；本轮在 3.8.12 上做了一次基本路径冒烟（插件加载 + 两次编译 + 渲染正常），**不代表全套门禁已在新版本复跑**。
- 新增 `scripts/test/host/siyuan-late-result-gate.ps1`（E1-03 审计缺口）：注入 Worker 包装扣住第一条 result，改用 B 内容后补发 A 的迟到结果；释放后 10×150ms 采样从未出现 A 的几何，DOM 始终是 B。证据 `evidence/E1-03/host-late-result.json`。
- 局限已写进证据：补发是手动的（消息与真实 result 同构）；未接客户端内部日志，结论由 DOM 推断；只覆盖"同元素内容变更"，未覆盖换档位与关闭页签。

### 3.8.12 上复跑关键门禁（2026-11-25 18:40）

- 卸载恢复：容器 1→0→1、样式移除/恢复对称；卸载后交还宿主（`\t{...}` 内容在宿主侧显示解析错误，高度 26）——3.8.12 上 dispose 未回归。
- 转换写回：`\frac{1}{2}` → 模态（1 行/1 复选框/默认勾选）→ 确认 → 「已写入 1 条，失败 0 条」→ `frac(1, 2)`、`layout=measured`、SVG 出现——3.8.12 上全链路未回归。
- 证据 `evidence/M1-20261125/host-3.8.12-critical-gates.json`；同时列出尚未在 3.8.12 复跑的 7 项门禁。
- 记账口径：从本轮起，真机证据必须写 `hostVersion` 字段（3.8.10 / 3.8.12），避免再出现"宿主身份不明"。

### 3.8.12 全量复跑 Web 路径门禁（2026-11-25 19:05）

- 新增批处理 `tmp/siyuan-host-20261124/rerun-3812.sh`（串行跑 6 个门禁，避免争用同一内核/Chrome target），产物为各门禁 JSON。
- 结果（均在 3.8.12 + `67f0695c`）：
  - 懒初始化：基线 worker/fonts/wasm 全 0、宿主 KaTeX 2 块；出现 Typst 内容后 1/23/2、容器 1、worker 4→5。
  - 慢网络：限速 1 MiB/s + 禁缓存，资源 5s(8 字体)→16s(21)→40s(首个 wasm)→**46s 出图**。
  - 硬超时：`infrastructure-error` + 『Worker compile hard timeout』、认领释放、回退置位；恢复后 `layout=measured`；worker 6→5→6。
  - 420 次换池：n≈416 处移除 1 + 新增 1（plugin worker 轮换）；最终 `\t{ a + 420 }` measured。
  - 双标签：A/B 各 4 容器 → 卸载各 0 → 启用各 4；worker 6→4→6。
  - 表格单元格：3 容器（1 块级 + 2 单元格）→ 卸载 0 → 启用 3。
- 合并证据 `evidence/M1-20261125/host-3.8.12-full-gate-rerun.json`，含 `stillNotCovered` 清单（Electron、移动端、patched、warning、恶意诊断/资源计数、换池失败、断网与规模化）。
- 至此 **M1 的 Web 路径证据宿主身份统一**；父任务仍不可签（Electron 是字面验收要求）。

### E2-01 文档三态菜单（2026-11-25 19:25）

- 新增 `src/features/document-mode/mode.ts`：`readDocumentMode`（两属性都不写=跟随；同时为真=conflict 且运行时按 Typst）、`planDocumentModeUpdate`（最小且互斥的更新计划、幂等）、`documentModeMenuItems`、`describeDocumentMode`。11 例单测。
- 新增 `src/features/document-mode/host.ts`：`getBlockAttrs` 读、`setBlockAttrs` 写；**写后读回校验**——若宿主不支持 null 删除导致属性并存，会抛错而不是假装成功。9 例单测（含"宿主忽略 null 时必须报错"）。
- 接入组合根：`click-editortitleicon` → 三项菜单 → `applyMode` → 重扫。事件负载形态做了容错（`detail.data.id` 或 `protyle.block.rootID`），并在拿不到时打一条 `console.info` 便于诊断。
- 真机（3.8.12）：katex→typst、typst→katex 双向切换后**只剩目标属性**，渲染同步切换（容器 47 ↔ 宿主 KaTeX 32）。顺带确证 `setBlockAttrs` 传 `null` 是删除。
- 踩坑：①中文参数经 cmd 传 PowerShell 会被编码破坏（"Illegal characters in path"），改用 `-Mode` 枚举；②菜单项文本含不可见字符导致精确匹配失败，改用"以『数学渲染』开头且长度<40"按索引点。
- 门禁：**1288 通过 / 0 失败**、`tsc` 0、`build:offline` 0；`dist/index.js` 199,200 B `dc632a58…`。
- 未覆盖：跨视图切换、旧标记兼容、显式公式优先级、跟随全局在两档位下的往返。

### E2-01 优先级矩阵 + 跨视图探明（2026-11-25 19:55）

- 新增 `siyuan-docmode-matrix-gate.ps1`：四组合（跟随/覆盖 × katex-first/typst-first）各导航一次测量，全部符合预期，文档档位覆盖全局成立。
- 新增 `siyuan-docmode-multiview-gate.ps1`（PowerShell 类封装两个 CDP 会话）：同一文档两个标签，A 切档位后 **B 不同步**。
- 新增 `siyuan-attr-broadcast-probe.ps1`：hook `window.siyuan.ws.onmessage` 后由内核 API 改属性，**wsLog 为空** → 宿主不广播仅属性变更，这是跨窗口不同步的根因。
- 改进：档位应用后重扫**同一窗口内所有 `.protyle-wysiwyg`**（分屏/多页签共享 JS 上下文时能同步）；跨窗口无法触达，兜底是重新加载/切页签时 `loaded-protyle`/`switch-protyle` 重读属性。
- 门禁：1288 通过 / 0 失败、`tsc` 0、`build:offline` 0；产物 199,636 B `98c3860a…`。

### E2-01 跨标签同步（2026-11-25 20:35）

- 首版实现（storage 信号 + `.protyle-title[data-node-id]` 定位视图）在真机**无效**：诊断脚本显示该选择器命中失败，handler 提前 return；手动 dispatch 后渲染也不变。
- 修复：维护 `docId → wysiwyg` 映射（在 loaded-protyle-static/dynamic 与 switch-protyle 时登记、destroy 时清理），storage handler 直接查映射，然后**重新读内核属性**、镜像到 DOM、`sync_typst_math_flag` + `scan_element`。
- 真机结果：两个独立标签，A 切『强制 Typst』后 B 也切到 Typst（claimed=true、hasSvg=true、hasKatex=false）。
- 踩坑：把清理代码插到 `stop_runtime` 开头会破坏 `compiler-integration.test.mjs` 里"900 字符内必须出现 compile_service.dispose()"的钉死断言 → 挪到该函数末尾。
- 新增 `tests/document-mode/sync.test.mjs`（5 例）与 `siyuan-docmode-sync-diagnose.ps1`（诊断脚本）。
- 门禁：1293 通过 / 0 失败、`tsc` 0、`build:offline` 0；产物 201,182 B `97277bd2…`。

### E2-01 旧标记兼容 + 优先级对齐（2026-11-25 20:55）

- 修缺陷：`readDocumentMode` 原先把「两属性并存」判为 Typst，与运行时 `document_engine_decision`（**先判 custom-katexmath**，KaTeX 赢）不一致；改为 katex 并同步菜单/摘要文案。
- 抽出 `isAttributeEnabled`（1/true/yes/on/enabled/空串 vs 0/false/no/off/disabled），index.ts 的 `attr_on` 改用它——此前两处各写一套 truthy。
- 真机三例：`custom-typstmath="true"` → Typst；`custom-katexmath="no"` + typst-first → 跟随全局（Typst）；`<!-- typst-math -->` 头标记 → Typst。证据 `evidence/E2-01/host-legacy-markers.json`。
- 真机事实：SiYuan 不把文档 IAL 属性镜像到 `.protyle-wysiwyg` DOM 属性，探针 `wysiwygAttrs` 恒为 null——不能拿 DOM 属性判断兼容性。
- 踩坑：属性 JSON 经 cmd 传参会损坏（第一次跑写成空对象，差点误判为"未生效"）；改为 `-AttrsFile` 从文件读。
- 门禁：1295 通过 / 0 失败、`tsc` 0、`build:offline` 0；产物 201,219 B `cab3b01d…`。

### E2-01 单公式覆盖：先出 ADR（2026-11-25 21:10）

- 依据 DECISIONS.md:59（"单公式 KaTeX 需要独立 ADR，不预先承诺未验证的新反斜杠包装语法"），没有直接实现 `\k{}`，而是写决策文档。
- 新增 `docs/engineering/ADR-single-formula-override.md`（状态：提议）：4 个方案 × 6 条约束对照；结论是方案 A `\k{}` 污染方言（真实 LaTeX 非法），方案 B 块级属性唯一同时满足"不污染方言 + 不影响 E3-02 转换器"。
- 取事实：真机实测块级属性写在公式块上可持久化，并进入 kramdown 属性行（`{: ... custom-katexmath="1"}`）；证据 `evidence/E2-01/block-attribute-persistence.json`。未覆盖：复制粘贴/导出/移动端。
- 待用户批准后按 ADR §7 的切片实施（块级读取 → 优先级改写 → 块菜单三态 → 6 组矩阵门禁）。

### R4 全 app 类型检查 + R3 词法边界（2026-11-25 21:40）

- 量化：`tsc --strict` 全量 24 错误（应用代码 12 / 模板 UI 12）；tests+scripts 开 `checkJs` 是 795 错误。
- 落地：新增 `tsconfig.strict.json` 与 `npm run typecheck:strict`，对**核心代码**（index.ts、renderer、features、editor、typst）强制 strict → 0 错误；`src/libs/**` 排除并记录剩余 6 处。
- 修掉的真实可空性问题：`diagnostic-source-map.ts`（`Number.isSafeInteger` 不收窄 `number|undefined`，补 typeof）、`selection-wrapping.ts`（command 可能 undefined）、`index.ts`（flatMap 替代 filter+map 去掉 parentElement 可空传播）、`form-input.tsx`（可选回调/slider）、`dialog.ts`（两处 querySelector 空判断）。
- `tsconfig.check.json` 保留为度量配置（不接 CI），文件内注释写明 795 的分布与"不启用"的理由。
- R3：新增两组词法边界测试（`"abc\` 未闭合转义引号、`/* a /* b */` 未闭合嵌套注释、`/* /* */ */ x` 闭合后不吞后续），行为验证正确。
- 门禁：1297 通过 / 0 失败、`tsc` 0、`typecheck:strict` 0、`build:offline` 0；产物 `9341b84b…`。

### E2-02 公式编辑器核心（2026-11-25 22:05）

- 新增 `src/features/formula-editor/editor.ts`：纯状态机 + 注入式 `validate` / `save`。
  - 脏判定、`canSave`（未改动 / 保存中 / IME 组合中 / 空草稿 / error 级问题 一律不可保存）；
  - `validateDraft`（组合中不校验；抛错按 error 处理）、`saveDraft`（written / stale / rejected / failed 四态）；
  - **并发基准是打开时的原始源**，不是上次保存后的源——保存过一次后外部再改仍会被识别为 conflict；
  - `buttonState` 给 UI 直接用（保存中禁用取消，避免"点了取消但写回已在路上"）。
- 12 例单测；修掉一处测试自身的笔误（warning 用例里草稿没改动，误判为不可保存）。
- 未做：对话框 DOM、CodeMirror、组合根接线、真机门禁。
- 门禁：1309 通过 / 0 失败、`tsc` 0、`typecheck:strict` 0、`build:offline` 0。

### E2-02 对话框与接线（2026-11-25 22:40）

- 新增 `features/formula-editor/dialog.ts`：标题按行内/块级、textarea、状态行（未修改/已修改/不可保存/提示/保存中/已保存/冲突/输入中）、复制源·取消·保存三个按钮；**禁用态只从 `buttonState` 推导**（避免 UI 与状态机各写一套规则）；IME 组合事件转给回调。
- 新增 `features/formula-editor/syntax.ts`：括号/引号/块注释/行注释平衡校验，报出位置；4 例单测。
- 组合根：`click-blockicon` → 仅当恰好选中一条公式时加『编辑公式』菜单项 → 打开对话框；保存走 `writeback.ts`（stale/verify-failed 都有对应文案）。
- **设计约束的让步（重要）**：编辑器最初直连 `compile_service.compileSvg` 做实时预览，触发了钉死断言 `compile_service.compileSvg(` 计数 = 2（块级/行内，都经调度器）。该断言是防止绕开调度与背压的保护，**没有为了让新代码通过而放宽它**，改为先做语法层校验；实时编译预览需把编辑器请求接入调度器后再补。
- 误操作：在 `src/features/formula-editor/` 建了空 `syntax.test.mjs`，`rm` 被审批策略拒绝；已就地改成占位说明（正式测试在 `tests/features/formula-editor-syntax.test.mjs`）。
- 门禁：1315 通过 / 0 失败、`tsc` 0、`typecheck:strict` 0、`build:offline` 0；产物 208,026 B `9b57f9fa…`。
- 未做：真机门禁（块菜单→编辑→保存）、CodeMirror、撤销/重做、实时编译预览。

### E2-02 真机门禁受阻与 VM 补测（2026-11-25 23:10）

- 真机：hover 块 → gutter 出现 `button[data-type="NodeMathBlock"]` → 点击 → 菜单里出现『编辑公式（支持预览与保存）』。但对该项派发 click/pointerdown/mousedown 序列无效；改用 CDP `Input.dispatchMouseEvent` 可信输入，仍失败：该项 `getBoundingClientRect()` 为 0（宿主每次打开重建菜单，`addItem` 返回的节点不是可视项）。页面无异常。
- 结论按"自动化受阻"记录，不记为通过；证据 `evidence/E2-02/host-editor-entry-blocked.json` 列出三条后续路线（浮层入口 / 真实鼠标轨迹 / 人工验收）。
- VM 侧：新增"块菜单接线"用例（单条→有入口、多选→无入口、点入口→对话框带来当前源）；顺手修了两个替身缺陷：`hasAttribute` 缺失、元素无 `data-node-id` 导致入口守卫提前返回。
- 清理：移除调试计数器，保留 try/catch 与 `__typstEditorError`（便于现场定位）。
- 门禁：1319 通过 / 0 失败、`tsc` 0、`typecheck:strict` 0、`build:offline` 0；产物 208,175 B `24761eeb…`。

### E2-02 双击入口 + 真机保存闭环（2026-11-25 23:40）

- 入口改为**自建**：`document` 级 `dblclick` 捕获，只接管带 `data-render-typst` 的公式（此时宿主原生公式编辑已不可用，不会抢占）；unload 时移除监听。VM 侧补了 `document.addEventListener` 替身与两条断言（未接管不吞事件、接管后阻止默认并开框）。
- 真机闭环：双击 → 对话框带入 `\t{ a + b }`、状态"未修改"、保存禁用；改源 → "已修改"、保存可用；保存 → 对话框关闭、内核内容 `\t{ a + c }`、`layout=measured`、有 SVG。证据 `evidence/E2-02/host-editor-dblclick-save.json`。
- 一次"校验不是空转"的实证：首轮脚本把 `\t` 写成 JS 制表符（`'\t{ a + c }'`），保存后 `verify-failed` 报「写入后校验不一致（实际为 "{ a + c }"）」。改用 `ConvertTo-Json` 注入源后通过。
- 门禁：1320 通过 / 0 失败、`tsc` 0、`typecheck:strict` 0、`build:offline` 0；产物 208,632 B `3f68233e…`。

### E2-02 行内公式与 UI stale（2026-11-26 00:10）

- 新增 `siyuan-formula-editor-inline-stale-gate.ps1`（两个场景共用一个脚本）。
- **stale（PASS）**：对话框打开 → 改草稿为 `\t{ a + d }` → 内核 API 把源改成 `\t{ z + 9 }` → 点保存 → 提示「源已被外部修改（当前为 "\t{ z + 9 }"），为避免覆盖已中止保存」，草稿保留、对话框不关、内核内容保持 `\t{ z + 9 }`。
- **行内公式（GAP）**：`span[data-type="inline-math"]` 已识别、`claimed: true`，但双击后没开框；根因是行内节点没有 `data-node-id`，入口守卫提前返回；更深层是写回语义（整块写 `$$…$$` 会破坏含行内公式的段落）。
- 结论：行内编辑需要独立写回策略（读父块 kramdown → 精确替换该 `$…$` 片段 → 写回父块 → 读回校验），已写入证据的 `needed` 字段。

### E2-02 行内公式写回（2026-11-26 00:40）

- 新增 `src/features/formula-editor/inline-writeback.ts`：`findInlineMathSpans`（跳过块级 `$$`、转义 `\$`、代码围栏、跨行未闭合）、`readInlineMathSpan`、`replaceInlineMathSpan`（内容不符或越界返回 null）、`writeInlineFormula`（读→比对→替换→写→读回校验，四类失败都有明确返回值）。
- 新增 `createHostMarkdownDeps`（host-writeback.ts）：原样读写父块 kramdown，供行内路径使用（与块级 `$$` 包裹的 deps 区分）。
- 组合根：入口区分行内/块级——行内取父块 `data-node-id`、按 `span[data-type="inline-math"]` 的兄弟索引定位；保存走 `writeInlineFormula`，块级仍走 `writeConversion`。
- 真机：双击行内公式 → 『编辑行内公式』→ 改 `\t{ a + d }` → 保存 → 段落 `前面文字 $\t{ a + d }$ 后面文字`，正文完整。证据 `evidence/E2-02/host-inline-formula-edit.json`。
- 7 例单测；门禁：1327 通过 / 0 失败、`tsc` 0、`typecheck:strict` 0、`build:offline` 0；产物 211,187 B `22e25ce3…`。

### 行内索引安全性 + 门禁编码修复（2026-11-26 01:15）

- 新增 `siyuan-inline-index-gate.ps1`（`-Scenario multi|shift`）。
- multi：三条行内公式，编辑第 2 条 → 段落 `一 $\t{ a }$ 二 $\t{ b2 }$ 三 $\t{ c }$ 四`，只有目标变化。
- shift：打开第 2 条后在开头插入新公式（索引后移）→ 保存被拒，提示当前内容为 `\t{ a }`，段落保持外部改动后的样子，**没有错写**。
- 修了两个真实的门禁缺陷（都会静默损坏内容）：`Invoke-RestMethod` 字符串 body 默认非 UTF-8（中文变 `?`）→ 改传 UTF-8 字节 + charset；`Get-Content -Raw` 按 ANSI 解码 → 改用 `[System.IO.File]::ReadAllText(..., UTF8)`。被污染的测试文档已恢复。
- 教训：凡门禁脚本吞吐非 ASCII 内容，必须显式指定编码；这类错误不会报错，只会悄悄改坏数据。

### E3-02 复核返修（2026-11-26 02:30）

- 复核结论不可签收，四类缺陷全部属实并已修：
  1. **cases 输出非法**：`cases(a, cond; b, cond)` → 引擎报 `expected content, found array`；改发 `cases(a & cond, b & cond)`（真机验证合法），反向同时接受 `&`（新）与 `;`（旧）两种写法，`&` 已加入 tokenizer。
  2. **多字母并置**：`ab` 在 Typst 里是单个标识符，编译报 unknown variable；改为按字符拆分 `a b`（数字/运算符不受影响）。
  3. **行内公式被块级写回**：转换入口原用 `inline-N` 假 id 走 `$$…$$` 写回，真机必失败；改为**只收块级公式**，只有行内时提示改用编辑器。
  4. **恒真断言**：`assert.ok(hint || reason.length>0)` → 必须命中关键词；顺带补齐 pmatrix/cases/left-right/overset/underset 各自的失败语料（对齐时发现 4 处文案与预期不符）。
- 新增 `scripts/test/conversion-compile.mjs`：22 条语料逐条编译（含往返后编译），exit 0。
- 门禁：1329 通过 / 0 失败、conversion 61、编译门禁 22/22、`tsc` 0、`typecheck:strict` 0、build 0；产物 212,711 B `620ee12f…`。
- 教训：字符串级测试无法证明"引擎接受"；凡是产出另一种语言的代码，都要有编译/执行级门禁。

### E3-02 UI 门禁按新产物重跑 + 双栏几何（2026-11-26 02:55）

- 新脚本：`siyuan-conversion-diff-geometry-gate.ps1`（量两栏几何与拒绝行文案）、`siyuan-conversion-write-gate.ps1`（确认写入）。
- 几何（doc 20261125203055-lz95k6n）：模态 746px；两行均 `grid 351px 351px`；左栏 x=24、右栏 x=387 —— 两栏真实并排；拒绝行无复选框，右栏『（保留原文，不替换）』。
- 写入（doc 20261125203151-z7por2o）：`\frac{1}{2}` → 1 行/1 复选框默认勾选 → 确认 → 「已写入 1 条，失败 0 条」→ `frac(1, 2)`。
- 证据 `evidence/E3-02/host-gates-current-artifact.json`，含 supersedes 指向此前三份旧产物证据，避免混用。
- 仍未签：前置 E2-07 pending。

### E2-07 工作流与双语（2026-11-26 03:25）

- `describeEditorStatus` 新增：9 种状态各给中英两条；对话框标题双语；删除本地单语 statusText，避免两套文案。
- 新脚本 `siyuan-editor-workflow-gate.ps1`：对页面里每个块级公式依次做 双击 → 追加改动 → 保存 → 校验。
- 真机（doc 20261125203531-a5sqv0y）：矩阵 / 分段 cases / CJK `"中文" + x` / 长公式 sum+integral，四块全部 `layout=measured` + SVG + 对话框关闭；中文在对话框与写回全链路保留。
- 踩坑：`-Suffix " + z"` 经 cmd 传参被拆坏（参数绑定错误），改用脚本默认值。
- 门禁：1329 通过 / 0 失败、编译门禁 22/22、`tsc` 0、`typecheck:strict` 0；产物 213,009 B `0a7f0655…`。

### 加粗行内公式漏判修复 + 远端整行渲染查证（2026-11-26 04:00）

- 用户报告服务器上 `$A$` 占满整行。查证路径：SSH（Windows ssh.exe 系统 agent，WSL 无密钥）→ Docker 容器 → 读 conf token → 读 `.sy` JSON → 取 `getBlockDOM`。
- 远端事实：镜像 `v3.8.12-p6`，**未装本插件**；目标文档 538 NodeMathBlock / 0 NodeInlineMath；问题段落的 A、B **都是** `data-type="strong inline-math"`；远端 CSS 用 `~=`。
- 本地 stock 3.8.12 复现同段落：`strong inline-math` 与 `inline-math` 的 computed display 均为 inline，**未复现整行** → 现象来自 p6 补丁或第三方插件。
- 顺带确证并修复本插件真缺陷：8 处精确匹配 `data-type === "inline-math"` 会漏掉 `strong inline-math`；改为 token 匹配 + CSS `[data-type~=...]`；真机验证四个节点全部被接管且保持 inline 几何。
- 测试替身同步增强：支持 `[attr~="value"]` token 选择器，并在 `matches()` 兜底到通用解析（此前 `span[data-type~=...]` 永远匹配不到）。
- 门禁：1331 通过 / 0 失败、`tsc` 0、`typecheck:strict` 0；产物 213,341 B `3c32c224…`。

### 单公式覆盖实现（ADR 方案 B，2026-11-26 04:40）

- 用户批准方案 B 后立即实现：`features/document-mode/mode.ts` 增加 `readBlockOverride` / `planBlockOverrideUpdate` / `blockOverrideMenuItems`；并存时 KaTeX 优先（与文档级读取顺序一致）；幂等（并把一处把 `target` 与属性名比较的 bug 当场修掉）。
- `index.ts`：`resolve_typst` 在 `\t{}` 前缀之后、文档 IAL 之前插入块级判定，新增 decision `block-attribute` 并计入 explicit；`click-blockicon` 菜单加三态项，写入 `setBlockAttrs` 后把属性镜像回 DOM（宿主不会自动刷新）并重扫。
- 真机事实：块属性会镜像到 `DIV[data-type=NodeMathBlock]`，因此渲染路径无需额外 IO。
- 真机验证：同文档四块，只覆盖第 1 块 → 该块 `claimed=false`，其余 `layout=measured`。
- 测试：块级覆盖单测（读取/幂等/互斥/菜单）+ 组合根「单公式覆盖菜单」用例（断言写入 payload、DOM 镜像、提示文案）；全仓 1333 通过。
- 门禁：`tsc` 0、`typecheck:strict` 0、build 0；产物 215,648 B `6aacb6a0…`。

### Electron 桌面壳首次启动 + 卸载门禁（2026-11-26 05:10）

- 用户批准后启动桌面壳。四个坑：①WSL 直接执行 AppX exe → Permission denied；②应用别名 `siyuan.exe` 是**内核 CLI**（打印 usage）；③桌面版忽略 `--workspace`，停在 init.html 选择页 → 改写 `C:\Users\Leon\.config\siyuan\workspace.json`（内容为绝对路径数组）后进入目标工作区；④内嵌内核是自签 https 随机端口（30413），HTTP 调用需在页面上下文 fetch。
- 新增 `scripts/test/host/electron-probe.ps1`（连 9333 执行表达式）与 `electron-unload-gate.ps1`（渲染 → 禁用 → 重启用）。
- 结果：渲染态 4 容器/4 认领/4 measured/4 SVG；禁用后全归零、样式与 API 消失、块元素保留；重启用后完全恢复。
- 收尾：CDP `Browser.close` + 兜底 Stop-Process，残留 0。
- 证据 `evidence/M1-20261125/electron-desktop-unload-gate.json`（含 `electronShellLaunched: true`）。

### E2-04 符号搜索数据层（2026-11-26 05:40）

- 本轮 Electron 重启被审查预算拒绝（"审查总时间预算已耗尽"），改做不依赖宿主的纯逻辑：`src/features/completion/symbol-search.ts`。
- 覆盖验收四条：检索（含中文别名）、别名不误改原文（只替换 token 区间）、键盘/IME 约定（isComposing / keyCode 229）、数据源可替换（知识库接口）。
- 10 例单测；全仓 1343 通过 / 0 失败；`tsc` 0、`typecheck:strict` 0；产物未变（模块尚未被引用）。
- 下一步：把建议列表接进编辑器对话框（VM 可测），再做真实 IME 验证。

### E2-04 UI 接线 + 真机缺陷（2026-11-26 06:10）

- 对话框接入候选列表：`findCompletionToken` + `searchSymbols` + `shouldAcceptKey`/`moveSelection`，Enter/Tab 插入、方向键环绕，按方言插入不同文本。
- 真机抓到缺陷：清空列表时 `list.children = []` → `TypeError: Cannot set property children of #<Element> which has only a getter`，候选渲染不出来；单测全绿（VM 替身允许赋值）。改用 `replaceChildren` 后真机通过（输入 `alph` → 候选 `alpha` → `x + alpha`）。
- 尝试收紧替身（children 只读）→ 61 处用例失败（替身内部依赖可写），撤回；改用真机门禁 `siyuan-editor-suggestions-gate.ps1` 兜底。
- 环境操作：Chrome CDP 掉线后重新拉起（`launch-chrome.ps1`，headless=new + 独立 profile）；内核已重启（6810 200）。
- 门禁：1346 通过 / 0 失败、`tsc` 0、`typecheck:strict` 0；产物 220,127 B `b50657c2…`。

### E2-05 片段规则层（2026-11-26 06:50）

- 新增 `src/features/snippets/snippets.ts`：`expandSnippet`（mat/casesn/aligned/vector × 两方言）、`jumpPlaceholder`、`createSnippetSession`/`advanceSnippetSession`/`undoSnippetSession`、`findShortcutConflicts`/`resolveShortcuts`。
- 安全守卫：模块为纯声明式实现，测试直接读源码断言不含 `eval(`/动态函数/全局访问字面量——并因此发现自己 docstring 里写了这些字面量（守卫确实有效）。
- 测试发现撤销模型错误：历史记录的是移动后的位置，导致撤销跳过第一个占位符、最后落到 -1 而非回到起点；改为"压栈移动前状态"，最终回到插入前（activeIndex=-1、history 清空）。
- 门禁：1355 通过 / 0 失败、`tsc` 0、`typecheck:strict` 0；产物未变（模块未被引用）。

### E2-05 UI 接线（2026-11-26 07:20）

- 编辑器面板加 4 个片段按钮（mat/casesn/aligned/vector）+ Alt+1..4；插入时按当前光标/选区，选中首个占位符并通知 onInput。
- 真机：`x + ` 处点「矩阵」→ `x + mat(11, 12; 21, 22)`，选区 8..10 命中 `11`。
- 测试：新增 2 例（按钮插入与 Alt+数字/组合期忽略）；既有 3 例把"所有按钮"断言改为限定 footer 作用域（此前按位置取按钮，加了片段按钮后错位）。
- 门禁：1357 通过 / 0 失败、`tsc` 0、`typecheck:strict` 0；产物 222,592 B `c5c48421…`。

### E2-02 实时预览 + 编译单漏斗（2026-11-26 07:55）

- 抽出 `run_compile(source, display, baseline, signal)`：`compile_service.compileSvg` 只出现 1 次，块级/行内/预览三处执行都经它——把"编译路径"从"恰好两处"升级为"单一漏斗"。
- 编辑器预览：草稿变化 → 350ms 防抖 → `compile_scheduler.compile({target: preview_token, revision, key, source, priority:"visible", execute: run_compile(...)})` → 成功挂 `mountSanitizedSvg`，失败显示文案；用 revision 过滤旧结果。
- 真机：初始预览 `0 0 47.000 13.000`；草稿改 `\t{ m + n }` 后 `0 0 53.000 13.000`。
- 按新结构更新 6 处形状钉死断言（compiler-integration / index-entry / render-requests），保持"signal 透传 / baseline / 经调度器 / 模板合成点"的原意。
- 门禁：1357 通过 / 0 失败、`tsc` 0、`typecheck:strict` 0；产物 223,970 B `afdcf6a5…`。

### E2-02/E2-03 预览诊断与错误跳转（2026-11-26 08:25）

- 新增 `features/formula-editor/diagnostics.ts`：`parseUserRange`、`offsetOfLineColumn`（1 基、按码点、CRLF 按真实长度）、`resolveDiagnosticTargets`。
- 对话框新增 `setPreviewDiagnostics(items)`：按条渲染诊断，点击把 textarea 选区移到对应区间；配 `clearChildren` helper（真实 DOM 与替身都可用——此前用 `replaceChildren`/`firstChild` 在替身上静默失效）。
- 组合根：预览编译失败 → `locateCompileOutcome` 映射用户坐标 → 换算区间 → 交给对话框；成功时清空诊断。
- 真机：`\t{ nope_undefined }` → 1 条诊断；点击后选区 4..8 命中 `nope`。
- 单测 6 例（含代理对与 CRLF 的列口径）；门禁：1363 通过 / 0 失败、`tsc` 0、`typecheck:strict` 0；产物 226,000 B `a7b9cf61…`。

### E2-03 过期诊断不闪回（2026-11-26 08:55）

- 修真实缺陷：改草稿后旧诊断在 350ms 防抖窗口里继续显示；现在 input 立即清空诊断并显示「编译中…」。
- 新增门禁 `siyuan-editor-stale-diagnostic-gate.ps1`：错误草稿 → 1 条诊断；改回合法 → 诊断立刻 0；8×600ms 采样全程 0 诊断且有 SVG（旧结果没闪回）。
- 证据 `evidence/E2-03/host-stale-diagnostic-no-flashback.json`；门禁：1363 通过 / 0 失败、`tsc` 0、`typecheck:strict` 0；产物 226,063 B `aa7ceb9f…`。

### E2-03 括号匹配/跳转/包裹（2026-11-26 09:25）

- 新增 `features/formula-editor/brackets.ts`：`findMatchingBracket`（字符串/注释内括号跳过、嵌套计数、光标在括号前后均可配对、未配对返回 matched=false）、`wrapSelection`（只替换选区，保留选中）。
- 编辑器快捷键：Alt+J 跳转（选中配对括号）、Ctrl/Cmd+B 包裹；均跳过 IME 组合期；跳转与包裹后刷新候选与 onInput。
- 单测：brackets 6 例（含嵌套、字符串/注释、未闭合、越界、包裹边界）+ dialog 2 例快捷键。
- 真机：`frac(1, 2)` 光标 5 → Alt+J 选中 `(`；`x + y` 选中 `y` → Ctrl+B → `x + (y)` 且选中 `y`。
- 门禁：1371 通过 / 0 失败、`tsc` 0、`typecheck:strict` 0；产物 228,254 B `6e73ca95…`。

### E2-02/E2-05 编辑器撤销/重做（2026-11-26 09:55）

- 新增 `features/formula-editor/history.ts`：快照式历史（上限 200、中间记录截断未来、undo/redo 返回快照）。
- 对话框：input 逐次记录；片段插入与括号包裹各记独立历史点；`Ctrl/Cmd+Z`、`Ctrl/Cmd+Shift+Z`、`Ctrl+Y`；选区随快照恢复；IME 组合期不处理。
- 取舍：模块支持 `coalesceWithPrevious`，但对话框不用（合并需时间边界，按次更可预测）——首版用合并导致"两次输入只留一条历史、撤销无效"，被真机门禁与本机测试同时暴露。
- 真机：`x + 123` → 撤销 → `x + 12` → 撤销 → `\t{ a + b }` → 重做 → `x + 12`。
- 门禁：1379 通过 / 0 失败、`tsc` 0、`typecheck:strict` 0；产物 229,689 B `7face977…`。

### E3-01 分层预设规则层 + 编译校验（2026-11-26 10:30）

- 新增 `src/features/presets/presets.ts`：`resolvePresets`（五层合并、宏窄层覆盖、记录每层行范围）、`resetScope`（内置不可重置）、`presetFingerprint`（只含 preamble+宏）、`changedMacros`、`locatePreambleLine`。
- 新增 `scripts/test/presets-compile.mjs`：数学/线代/电磁场/信号四例 + 5 个宏，用锁定 wasm 编译；另验证坏 preamble 的错误能定位到层。
- 实测修正：`math.grad` 不存在、裸 `nabla` 不是代码模式变量，正确写法 `sym.nabla`；`RR` 同理要写 `$RR$`。这类差异只有真引擎能给，已写入证据。
- 门禁：1385 通过 / 0 失败、`tsc` 0、`typecheck:strict` 0；预设编译门禁 exit 0；产物未变（未接入组合根）。

### E3-01 预设存储与版本迁移（2026-11-26 11:00）

- 新增 `src/features/presets/storage.ts`：`migratePresetPayload`（v0/v1 → v2，v2 校验）、`serializePresetState`（键序稳定）、`readPresetLayers`（坏 JSON → null，调用方保持原状态）。
- 四条规则：整体成功或整体拒绝、未知高版本拒绝、幂等、序列化稳定。
- 8 例单测（含 8 种非法结构、幂等往返、键序断言）。
- 门禁：1393 通过 / 0 失败、`tsc` 0、`typecheck:strict` 0、presets-compile exit 0；产物未变。

### E3-01 预设接入渲染（2026-11-26 11:40）

- `math-source-template.ts`：`MathSourceVariant` 新增可选 `preamble`，注入到 `pagePreamble` 后、`cjkTextRule` 前；无预设时前缀不变；`userOffset` 自动平移。
- `index.ts`：读 `presets.json` → `readPresetLayers`（迁移）→ `resolvePresets` → 三条合成路径带 preamble；offset 同步；渲染键加 `presetFingerprint`。
- 真机正反验证：有宏 → `measured`+SVG；换空预设 → `compile-error: unknown variable: RRset`，诊断仍给用户相对位置 `1:2-1:7`（证明偏移未漂移）。
- 按新形状更新 3 处钉死断言（模板合成正则、两处 offset 正则），保持原意。
- 门禁：1393 通过 / 0 失败、`tsc` 0、`typecheck:strict` 0；产物 233,133 B `8181f426…`。

### E3-01 改宏只失效相关结果（2026-11-26 12:20）

- 方案演进：指纹进键（全失效，不合格）→ 按缓存键删除（缓存不支持枚举，放弃）→ **按公式注入**（preamble 文本 + 仅被引用宏定义），渲染键同构。
- 新增 `features/presets/invalidation.ts`：`referencedMacros` 与 `planInvalidation`（供诊断/未来精确清理用，5 例单测）。
- `index.ts`：`presetMacroDefinitions(source)`/`presetPreambleFor(source)`；三条模板合成与偏移计算都改为按公式；渲染键带 `presetPreamble` + `presetMacros`（被引用项）。
- 真机：只改 BB（`$NN$`→`$QQ$`）→ AA 键逐字节不变（803f0e8c…），BB 键变化（51fa66b1→62a424fd），两者仍 measured+SVG。
- 踩坑记录：用 `python3 -c "...$RR$..."` 写预设文件时被 shell 展开成 `$`，导致"宏被截断"的假象——改用 heredoc 后正常。凡涉及 `$` 的文本一律走 heredoc/文件。
- 门禁：1398 通过 / 0 失败、`tsc` 0、`typecheck:strict` 0；产物 234,186 B `ab5584fa…`。

### E2-07 多视图并发不丢数据（2026-11-26 12:50）

- 新脚本 `siyuan-editor-multiview-gate.ps1`：两个 CDP 会话（PowerShell 类封装），同一文档两个标签分别打开编辑器。
- 结果：A 写 `\t{ AA + 2 }` 成功；B 写 `\t{ AA + 3 }` 被 stale 拒绝——对话框保持、草稿保留、状态给出当前值与原因；内核仍是 A 的写入（双方都不丢数据）。
- 同时明确 E2-07 的键盘可达性：Ctrl/Cmd+Enter 打开、Esc 关闭、Ctrl+S 保存、Ctrl+Z/Ctrl+Shift+Z/Ctrl+Y 撤销重做、Ctrl+B 包裹、Alt+J 跳括号、Alt+1..4 片段、方向键+Enter 选候选。
- 门禁：1398 通过 / 0 失败、`tsc` 0、`typecheck:strict` 0；产物 234,186 B `ab5584fa…`。

### E2-07 入口双语补齐（2026-11-26 13:20）

- 转换模态：标题/取消/写入选中项 改为 `中文 · English`；双栏 diff 徽标与拒绝行右栏同步。
- 与编辑器、文档菜单、块菜单形成一致的 bilingual 口径。
- 测试按新文案精确更新（拒绝改成 startsWith 这类弱断言）。
- 门禁：1398 通过 / 0 失败、`tsc` 0、`typecheck:strict` 0、conversion-compile 22/22；产物 234,311 B `070e1bee…`。
- 已派独立复核者审 E2-07 / E3-02 签收资格。

### 复核返修第二轮（2026-11-26 00:55）

- P1 编辑器焦点：打开后 `textarea.focus?.()`，keydown 同时挂 overlay；单测加 focus 计数断言。真机此前"打开后键盘全失效"由此修复（待真机复验）。
- P2 证据纠错：上一份 `bilingual-entry-coverage.json` 的 `alreadyBilingual` 声明是错的（菜单当时纯中文）；已给旧证据追加 correction 字段，并把顶栏/文档菜单/块菜单/块覆盖四项改成 `中文 · English`。
- P1 子集清单：`cases` 示例改为合法形式；新增 `subset-examples.test.mjs`（完整性、每个 typst 示例可被反向接受、无占位符）。
- P1 反向运算符：分词器优先匹配 `>= <= != => -> == := .. +-`，新增用例逐一断言。
- 时间戳口径：此前 recordedAt 超前实际时钟（最多 +12h45），此后一律用 `date -Iseconds`。
- 门禁：1403 通过 / 0 失败、`tsc` 0、`typecheck:strict` 0、conversion-compile 22/22；产物 234,763 B `f90adb51…`。

### 当前产物重跑 + 空参数修复（2026-11-26 01:02）

- 空参数：`\overset{}{b}`、`\underset{a}{}` 之前被当作可替换（写出非法 `attach(b, t: )`），现拒绝并给原因；补 1 例测试（含正常参数仍可转）。
- 门禁修复两处：并发门禁草稿改为带唯一后缀（否则 save 走 unchanged、构造不出并发）；写入门禁新增 DOM 夹具一致性守卫（不一致直接抛错）。
- 当前产物 `a59eee09`/234902 B 上重跑：四类工作流、双视图并发、双栏几何、转换写入全部通过。
- 新发现宿主怪癖：updateBlock 写入含反斜杠 LaTeX 后 DOM 的 data-content 带引号（kramdown 无），转换器会把引号当字符；我们自己的写回目标无反斜杠，写后干净。待单独实验。
- 门禁：1404 通过 / 0 失败、`tsc` 0、`typecheck:strict` 0、conversion-compile 22/22。

### 引号怪癖调查与窄化防御（2026-11-26 01:14）

- 四组干净序列均无法复现"自动加引号"，结论写进证据（不下断言）。
- 新增 `features/conversion/content.ts`：`normalizeMathContent` 仅剥"整体成对引号且内层无引号"的情况；3 例单测（含不误伤字符串公式、空引号不剥）。
- 连带修真缺陷：写回 stale 判定与写后 verify 都改为两侧归一化，避免"计划源已归一化 vs 宿主原始带引号"的误判 stale；补 1 例 stateful mock（写入后仍回读带引号 → 仍应 written）。
- 真机：带引号内容转换成功（写入 2、失败 0）；干净夹具 `\frac{1}{2}` → `frac(1, 2)`（写入 1、失败 0）。
- 门禁：1408 通过 / 0 失败、`tsc` 0、`typecheck:strict` 0、conversion-compile 22/22；产物 235,150 B `0aea6602…`。

### E3-02 按构造补失败语料（2026-11-26 01:18）

- 探针实测 12 种畸形输入，把已验证行为写成断言：pmatrix/cases/left-right/overset-underset/子集外命令各 2-3 条，拒绝原因断言匹配**构造特有文案**。
- 确认两条非缺陷：`mat(1, 2; 3)`（行不齐）与 `cases(a, b)` 都能编译，写成测试固定判断。
- `conversion-compile.mjs` 新增编译清单全部 15 条 typst 示例；变异检验：改回非法形式 → 退出码 1，恢复 → 0。
- 门禁：1413 通过 / 0 失败、`tsc` 0、`typecheck:strict` 0；产物未变（只改测试与门禁）。

### E2-07 使用文档（2026-11-26 01:30）

- 新增 `docs/USAGE.md`：三档位与入口、编辑器（打开方式/预览诊断/候选/片段/键盘表/并发保护）、转换（双栏 diff/可逆规则/失败保留原文）、预设（schema v2/五层/只失效相关/迁移/sym.* 事实）、排障表、已知限制。
- 两份 README 已链接；相对链接校验无断链。
- 内容对照实现编写（键盘分支、resolve_typst 顺序、presets、conversion），不写未实现能力（设置 UI 标注未提供）。
- 门禁：1413 通过 / 0 失败；产物未变。

### 第二轮复核返修（2026-11-26 01:45）

- N1：引号归一化改为"仅比较"，转换入口恢复原始内容；补 `"abc"`/`"中文"` 测试（合法字符串公式不得被改写）。
- N2：反向运算符映射到等价 LaTeX（\le/\ge/\ne/\to/\implies/\pm/=），`:=`/`..` 拒绝；修正上一轮把错误期望写进测试的问题。
- overlay keydown 仅处理非 textarea 来源；USAGE.md Esc 行如实化；编辑器与片段按钮补英文；43 个门禁脚本补 trap+exit。
- 键盘根因：宿主渲染成 contenteditable=false 的 KaTeX 回退 → 焦点进不去块；给预览宿主加 tabindex=0 后，聚焦宿主 + Ctrl+Enter 可开对话框，且 activeElement 为 textarea；输入 + Ctrl+S 后 kramdown 更新。
- CDP 可信按键在 headless 未送达，记为环境限制。
- 三条旧证据追加 corrections（时间戳口径）；此后 recordedAt 用实际 date -Iseconds。
- 门禁：1416 通过 / 0 失败、tsc 0、typecheck:strict 0；产物 235,661 B a8cdec2a…

### E2-06 导出第一片（2026-11-26 01:53）

- 新增 `features/formula-export/svg-export.ts`（9 例）与 `export-actions.ts`（6 例）：尺寸/倍率/背景/主题色解析/外部引用拒绝；下载必释放 URL；PNG 失败降级；剪贴板三级降级。
- 块菜单加三项导出；`window.__typstNextExport` 与菜单共用同一读取路径。
- 真机：`\t{ a + b }` 导出 SVG 无 var 残留、有 xmlns/px、无 script/外链，下载成功；未知变量内容时不导出（提示"没有可导出的渲染结果"）。
- 修正一处实现缺陷：预览容器是块内子节点（带 shadow root），最初只查 `element.shadowRoot` 拿不到 SVG。
- 门禁：1431 通过 / 0 失败、tsc 0、typecheck:strict 0；产物 242,393 B 99187605…

### E2-06 PNG 与资源插入（2026-11-26 02:02）

- `render_export_png`：读独立 SVG → blob URL → Image → canvas → image/png；真机下载 `typst-formula-83af7837.png`，blob 类型序列为 svg→png 证明两段都发生。
- `savePngToAssets`（纯逻辑 4 分支 + 单测）：inserted / uploaded-not-inserted（带回路径不丢源）/ upload-failed。
- 真机修缺陷：parentID 传成公式块自身导致插入静默失败 → 改 parentID=父块、previousID=公式块，资源 `assets/typst-formula-78c53fd8-….png` 插入成功。
- 门禁：1432 通过 / 0 失败、tsc 0、typecheck:strict 0；产物 244,376 B a5a730ab…

### 冻结产物单哈希重跑（2026-11-26 02:07）

- 导出补选项：`render_export_png(element, {scale, background})`，菜单加『下载公式 PNG（白底）』；块菜单导出项共 5 个（测试断言同步）。
- 冻结 `dist/index.js` 245,003 B `b3039fb4…` 后重跑：E2-07 四类工作流、双视图并发、E2-06 导出、E3-02 双栏几何全部通过，证据合并为 `evidence/E2-07/frozen-artifact-single-hash.json`（绑定单一哈希）。
- 过程中两次门禁操作失误已记：workflow 用了错文档 id（空结果）、export 探针未先导航（no-block）——重跑后正确。
- 门禁：1432 通过 / 0 失败、tsc 0、typecheck:strict 0。

### 冻结产物补转换写入/e2e（2026-11-26 02:12）

- 新建干净夹具（createDocWithMd 写 `\frac{1}{2}`），写入门禁：1 行 1 勾选 → 确认 → `frac(1, 2)`，失败 0。
- e2e（-ConfigFile 传源）：写前=计划源、写后=目标、外部改动可见、恢复原值，exit 0。
- 门禁自身问题：首跑夹具内容与计划源不一致（readBeforeMatchesSource=False），修正夹具后复跑通过；e2e 必须用 -ConfigFile 传含反斜杠的参数。
- 同一哈希证据合并进 evidence/E2-07/frozen-artifact-single-hash.json。

### 第三轮复核返修（2026-11-26 02:38）

- 事实性：编辑器三按钮真正双语（上次只改了 Cancel）；冻结证据的 refusedHasCheckbox 置 null + correction。
- 文档：USAGE 增加导出章节、改写"未适配"表述。
- 逻辑：反向三字符运算符优先匹配（==> --> <=>），`--` 拒绝；导出门禁 try/catch；rasterizePng 释放 blob URL。
- 门禁：工作流 0 块即失败；键盘门禁断言化（打开/焦点/保存），实例证明空心 OK 已消除；编译门禁错误打印修正。
- 冻结 7c3befaf/245511 复跑：键盘 exit 0（可信键未送达已记录）、工作流 exit 0、导出通过、转换写入通过。
- 门禁：1433 通过 / 0 失败、tsc 0、typecheck:strict 0。

### 冻结产物补混合行与 PNG/资源插入（2026-11-26 02:44）

- 新增 `siyuan-conversion-mixed-row-gate.ps1`：断言 2 行、converted 有勾选、refused 无复选框、拒绝行 kramdown 逐字节不变、可替换行已写入；失败 exit 1。
- 门禁自身坑：顶栏入口是仅图标元素（文案在 aria-label），按 textContent 找不到 → 改 aria-label 选择器。
- PNG：白底 3x 下载成功；blob URL 创建 2 撤销 2（泄漏已修）。
- 资源：上传 + 公式块后插入图片块成功。
- 门禁：1433 通过 / 0 失败、tsc 0、typecheck:strict 0。

### C10/C8 修复（2026-11-26 02:52）

- C10：宽度改取 SVG 的 CSS 宽度（实测 42px；块 894 / 容器 886 都错）；实测 SiYuan 只认 `{: style="width: 42px;"}`，`{width="..."}` 无效（87px 不变）。
- C8：`__typstNextExport` 仅在 `?typst-debug=1` 时安装；普通 URL 下确认不存在。
- 工具链：siyuan-nav-eval.ps1 的 location.href 导航把 URL 拼坏（引号污染），带调试参数的端到端验证未跑通——未修，记入证据。
- 门禁：1434 通过 / 0 失败、tsc 0；产物 246,128 B 9867610d…

### C10 端到端闭环（2026-11-26 02:57）

- 新门禁 siyuan-export-width-gate.ps1：img=42px svg=42px ratio=1.00，失败 exit 1。
- 修 siyuan-nav-eval.ps1：新开空白标签 + Page.navigate + 轮询 href；URL 含 & 走 -UrlFile。
- 修探针取样：按"新出现的 src"找新图（原来取最后一张，取到了旧图）。
- 门禁：1434 通过 / 0 失败、tsc 0；产物 246,128 B 9867610d…

### 第四轮复核返修（2026-11-26 03:12）

- F1 功能回退：PNG 两菜单项从 window 钩子改回内部 download_export_png；调试入口复用同一函数。
- F2：复制/下载 SVG 走 safe_export；PNG 两入口与保存插入改 .then/.catch。
- F3：<= → \Longleftarrow、=> → \Rightarrow（与 subset 自洽）、<=== 拒绝；导出 operatorCoverage + 类级测试（15 运算符）。
- C1 残留：correction 改引 j-mixed3.json；USAGE:106 更正为与 C10 一致。
- 交付产物 c49382af/246584 上：workflow/multiview/keyboard/mixed-row/insert-width 五类门禁 exit 0。
- 门禁：1435 通过 / 0 失败、tsc 0、typecheck:strict 0。

### 菜单层结构性防护（2026-11-26 03:18）

- 新增两类源码断言：导出菜单不得出现 __typstNextExport；五个入口必须各有 safe_export/.catch；调试钩子必须在 typst-debug 判断之后安装。
- 测试自身坑：裸中文标签会先命中提示文案里的同名串，改用带英文后缀的完整标签。
- 门禁：1437 通过 / 0 失败、tsc 0、typecheck:strict 0；产物未变（c49382af 仍有效）。

### 第五轮复核返修：门禁空转（2026-11-26 10:48）

- 根因：保存按钮双语化后，workflow/multiview 仍用精确匹配 "保存" → 按钮恒为空，保存从未发生，却 exit 0。
- 修：按钮查找改 includes；两门禁补真断言（save.ok/dialog 关闭/measured/SVG；A 成功+B stale 拒绝+草稿保留）。
- 重跑：workflow 4/4 ok；multiview A 写入 B 拒绝；混合行干净夹具 \frac{1}{2}→frac(1, 2)（加目标断言）；宽度 ratio=1；键盘 activeIsTextarea=true。
- 顺带：键盘默认草稿改合法表达式（未知变量会留编译错误）；C1 更正落地 + supersededBy。
- 环境：重启内核(6810) 与 Chrome(9222)。
- 门禁：1437 通过 / 0 失败、tsc 0、typecheck:strict 0、conversion-compile 22/22。

### 菜单处理器真机触发（2026-11-26 10:53）

- 抽出 build_block_menu_items；调试参数下暴露 __typstNextMenu.run(element, label) 触发同一批处理器。
- 真机：9 项；下载 SVG → .svg；下载 PNG → .png（F1 回退在处理器层已修）；剪贴板被拒 → 明确降级提示。
- 事故：重构时切坏 src/index.ts（菜单体重复 + 遗留 on_block_math_menu 重复注册 → 12 项），已重建并删除遗留；1437 全绿恢复。
- 门禁：1437 通过 / 0 失败、tsc 0、typecheck:strict 0；产物 246,724 B 79fa162f…

### 单哈希复跑（2026-11-26 10:58）

- 79fa162f/246724 上重跑五类门禁：workflow 4/4 ok；multiview A 写入 B 拒绝；mixed \frac{1}{2}→frac(1, 2) 拒绝行不变；width ratio=1；keyboard 焦点与保存均成立；菜单层 SVG/PNG/剪贴板降级真机触发。
- 新造干净混合夹具 doc23；每次跑前复位宽度夹具为合法内容。
- 门禁：1437 通过 / 0 失败、tsc 0、typecheck:strict 0、conversion-compile 22/22。

### 第六轮复核返修：门禁断言死代码（2026-11-26 11:20）

- workflow 门禁：断言块因锚点 -Depth 8/-Depth 10 不匹配从未插入，$failures 未赋值 → 恒 exit 0。已插入并变异检验（bogus-mutation → exit 1，4 条失败）。
- dblclick 门禁：括号被批量替换弄坏 + 不幂等（固定源 → save-disabled）；修好后 exit 0，且断言在修前真实报错（证明是活的）。
- 四个脚本的保存按钮查找改 includes；其中三个（formula-editor/inline-stale/inline-index）实测什么也没做，标为探针不计验收。
- 门禁：1437 通过 / 0 失败。

### E2-06 剩余三项探针（2026-11-26 11:26）

- 白底 PNG：真机下载 typst-formula-6e3dc0b8.png；blob svg→png；撤销 2 次。
- 主题色：导出 SVG 含具体 fill 色、无 var() 残留；xmlns/无 script/无外链同批校验通过。
- 门禁：1437 通过 / 0 失败；产物 79fa162f 未变。

### E2-06 外部引用真机负向（2026-11-26 11:28）

- 页面内造含 <image href=https://…> 的公式 SVG → api.read 抛错「导出内容引用了外部资源，已拒绝导出」；对照组成功。
- 可信按键重试：bringToFront + focus emulation 仍 opened=false；后续重试被策略层拒绝，未再试。
- 门禁：1437 通过 / 0 失败；产物 79fa162f 未变。

### E3-02 对抗性边界门禁（2026-11-26 11:34）

- 新增 scripts/test/conversion-adversarial.mjs：清单声明逐条验证（含"声明 typst 本身可编译"）+ 15 条对抗输入；失败 exit 1。
- 自抓漏检：第一版只编译转换结果，漏了声明本身；补上后变异检验（塞非法声明 → exit 1，报错精确）。
- TESTING.md 增补该门禁说明。
- 门禁：1437 通过 / 0 失败、conversion-compile 22/22、adversarial 全过；产物 79fa162f 未变。

### E3-01 宏边界校验（2026-11-26 11:36）

- 抓出并修复：非法宏名永不生效（零提示）、多行宏值产出非法 #let 破坏所有引用公式、无效宏污染指纹。
- ResolvedPreset 增 droppedMacros（含 reason）；组合根对丢弃项 showMessage 提示；新增 1 例测试（含指纹不受影响断言）。
- 门禁：1438 通过 / 0 失败、tsc 0、presets-compile exit 0；产物 247,321 B 6f85d109…

### E3-01 分层覆盖语义验证（2026-11-26 11:40）

- 新增 scripts/test/presets-layers-compile.mjs：用真实编译器的 #assert 验证五层覆盖最终值（global→notebook→document→formula）。
- 四组组合与预期一致；反向对照（期望写错 99）编译失败，证明断言有效；非法宏不进入合并结果。
- TESTING.md 增补该门禁；门禁：1438 通过 / 0 失败、tsc 0、presets-compile exit 0。

### E3-01 设置 UI 与落盘（2026-11-26 11:44）

- 设置面板加两项 textarea（global preamble、宏行）；确认时 applyGlobalLayer 只替换 global 并保留其它层，保存后重算+重扫。
- 解析/合并抽到 features/presets/editor-form.ts（5 例）；保存路径在 typst-debug 下暴露 ___typstNextSettings.savePresets。
- 真机：保存 RRset2 与非法 bad name → ok + dropped 报告；presets.json 落盘正确；公式 \t{ RRset2 + 1 } 重新加载后 measured+SVG。
- 门禁：1443 通过 / 0 失败、tsc 0、typecheck:strict 0；产物 250,257 B df28b63b…

### E3-03 资源路径规则层（2026-11-26 11:50）

- 新增 features/resources/paths.ts：resolveResourcePath（6 类拒绝）、collectResourceRefs、resolveSourceResources、diffResourceRefs、resourceFingerprint；6 例单测。
- 自踩三个坑：抽取顺序不稳定、全局正则 lastIndex 残留、带参数调用抽不到（pattern 过严）——均修并记录。
- 门禁：1449 通过 / 0 失败、tsc 0、typecheck:strict 0；产物未变。

### E3-03 worker VFS（2026-11-26 11:56）

- 发现协议早已定义 ResourceManifestEntry，但 worker 恒返回 unsupported-resources；现已实现 mapShadow 挂载 + finally unmapShadow 卸载。
- 协议要求 virtualPath 以 /project/ 开头（首版相对路径被拒）；worker 挂到 job 目录保证相对引用可解析。
- tests：worker-runtime 51 例（新增资源挂载/卸载断言）；全仓 1450 通过 / 0 失败；产物 250,510 B 33656578…

### E3-03 宿主加载 + 两个阻塞点（2026-11-26 12:12）

- 宿主加载器：collectResourceRefs → resolveResourcePath → /api/file/getFile（data/ 前缀）→ SHA-256；无引用保持同步快路。
- compileSvg 收敛到 dispatch_compile（1 处调用）；worker 挂载目录修正为 /project/.jobs。
- 阻塞点①：worker 是单独打包产物，之前只部署 index.js → worker 一直旧的；已改部署脚本心法（同时复制 typst-worker.mjs）。
- 阻塞点②：消毒器 allowedChildElements 无 image、href 仅片段引用 → 图片被整片剥掉（真机：编译无错、viewBox 40x16、images=0）。未修，需配套安全测试。
- 门禁：1450 通过 / 0 失败、tsc 0、typecheck:strict 0。

### E3-03 图片渲染放行（2026-11-26 12:18）

- 消毒器放行 image + href 白名单（仅 data:image base64 与片段引用）；新增 1 例含 6 种非法 href，更新旧断言（9→8）。
- 真机：\traw{ #image("assets/probe-res.png", width: 40pt) } → images=1、viewBox 40x16；放行前 images=0。
- 澄清：layout=skipped 是 raw 块既有语义，非缺陷。
- 部署：同时复制 index.js 与 typst-worker.mjs（此前只复制前者）。
- 门禁：1451 通过 / 0 失败、tsc 0、typecheck:strict 0；index 252,939 B 2e888868… + worker c986af38…

### E3-03 资源缺失报告（2026-11-26 12:24）

- 内核陷阱：/api/file/getFile 文件不存在也返回 200 + JSON 错误 body；首版当图片字节挂载 → 编译报 Invalid PNG signature。
- 修：读取后判空/判 `{` 前缀为缺失；缺失时 showMessage（每批一次）+ __typstNextResources.lastMissing() 供核对。
- 文案纠错：首版称"已跳过，其余照常渲染"不成立，改为如实描述。
- 门禁：1451 通过 / 0 失败、tsc 0；产物 253,363 B 37b364be… + worker c986af38…

### E3-03 资源变化缓存失效（2026-11-26 16:58）

- 失效设计：每元素资源指纹比对（path+size+sha256）；变化则删 LRU + 清 data-render-typst 与呈现状态属性。
- 两处修正：失效检查移到 shouldSkipBlockPresentation 之前；只删缓存不够（跳过判定只看属性）。
- 真机：拦截 getFile 换字节 → reload() 后 viewBox 40x40 → 40x160，digestChanged=true。
- 探针自误：前两次对照组用 2x2 正方形，等比例看不出变化；换 1x4 后通过。
- 门禁：1451 通过 / 0 失败、tsc 0、typecheck:strict 0；index 253,962 B 583449f9… + worker c986af38…

### E3-03 数学环境内图片（2026-11-26 17:02）

- `\t{ x + #image("assets/probe-res.png", width: 20pt) }` → measured、viewBox 44x20、images=1、paths=2、无诊断。
- 澄清 raw(skipped) 与数学块(measured) 的差别。

### E3-05 字体栈规则层（2026-11-26 17:28）

- 新增 features/fonts/stack.ts：buildFontStack/classifyChar/coversChar/findMissingGlyphs/fontStackFingerprint/describeFontBudget；7 例单测（含酉/阈 CJK 位置与去重、指纹顺序敏感、预算与缺许可）。
- 门禁：1458 通过 / 0 失败、tsc 0、typecheck:strict 0；产物未变。
- 未做：接入模板字体、字体文件解析、导入/移除 UI 与缓存联动。

### E3-05 字体栈接入与失效（2026-11-26 17:35）

- 模板 buildCjkTextRule + options.fonts（未指定时前缀字节不变）；index 读 settings.fonts、三处合成与 offset 同步、渲染键加 fontStack。
- 真机：默认 Libertinus␀Noto → 改设置后 Noto␀Libertinus，公式仍 measured 44x20。
- 注意点：字体栈变短会让 userOffset 210→158，offset 计算必须同源。
- 门禁：1458 通过 / 0 失败、tsc 0、typecheck:strict 0；产物 254,564 B 5059d5b4… + worker c986af38…

### E3-05 TTF cmap 解析（2026-11-26 17:40）

- 新增 features/fonts/ttf.ts：sfnt/表目录/cmap(format 12 优先, 4 回退)/name family；边界检查 + 数量上限，畸形返回 null。
- 真字体验证：InriaSerif 覆盖 A/a 不覆盖「酉」；NotoSerifCJKsc 覆盖 酉/阈/中；只有拉丁字体时缺字提示报「酉」，补齐后不报。
- 测试自身错误：把「截断到 1/3 应失败」当期望（cmap 在文件前部仍可解析），改为截到 200 字节。
- 门禁：1463 通过 / 0 失败、tsc 0、typecheck:strict 0；产物未变。

### E3-05 缺字提示端到端（2026-11-26 17:52）

- 构建期 build-font-coverage.mjs → font-coverage.json（9 家族/47KB/区间压缩，--check 可校验同步）。
- 运行时 coverage-index.ts + 渲染路径懒加载检查，按签名去重；真机提示「当前字体栈缺少字形：𠀀(1:8)」。
- 修 name 表解码缺陷：一律 UTF-16BE 导致 Mac(platform 1) 命名读成乱码；改为按 platformID 解码并优先 Windows 英文记录。
- 门禁：1468 通过 / 0 失败、tsc 0、typecheck:strict 0；产物 256,979 B 09bcb4a8… + coverage 47,060 B。

### E3-05 许可与预算（2026-11-26 17:59）

- build-font-manifest.mjs：字体家族/体积/SHA-256 + SOURCES.json fontFamilies 许可 → font-manifest.json；匹配不到留 null（不猜），支持 --check。
- 设置面板加「字体现状（许可与资源预算）」；调试入口 __typstNextFonts.summary() 同路径。
- 真机：23 文件 / 32.4 MiB（上限 40）/ 9 家族 / 4 类许可 / missingLicense 空。
- 门禁：1472 通过 / 0 失败、tsc 0、typecheck:strict 0；产物 259,808 B 36d65990… + manifest 6,845 B + coverage 47,060 B。

### E3-05 自定义字体可行性（2026-11-26 18:05）

- 侦察：preloadRemoteFonts 收字节列表；worker 已在用；InitializeMessage.assets(role=font) 已存在 → 不用改协议。
- 规划层 features/fonts/custom.ts：扩展名/文件名清洗、16MiB 单文件与 32MiB 总量上限、重复/空文件拒绝、摘要失败整批拒绝（不部分导入）；5 例单测。
- 门禁：1477 通过 / 0 失败、tsc 0、typecheck:strict 0；产物未变。

### E3-08 引擎特性矩阵（2026-11-26 18:12）

- 新增 features/engine/matrix.ts：selectEngine（六类特性，缺能力返回缺失列表）、planUpgrade（同源/回退/黄金集/不丢能力）、describeComponentMatrix（只展示不比较）。
- 测试用"低版本但特性齐全"击败"高版本但特性不全"，证明选择不看版本。
- 记下 E3-05 阻塞：bootstrap 要求 assets 与 pinned 完全一致，自定义字体需协议加字段。
- 门禁：1484 通过 / 0 失败、tsc 0、typecheck:strict 0；产物未变。

### E3-05 字体导入端到端（2026-11-26 18:19）

- 协议新增 InitializeMessage.extraFonts（独立于 pinned assets；只校验 role=font/长度/摘要/预算，pinned 语义不放宽）；worker 并入字体列表；client/service 透传；宿主读 fonts.json 下发。
- 真机证明：把 Roboto name 表就地改名为 MyRobo，渲染 MyRobo 得 32x10，渲染 NoSuchFontXYZ 得 35x9 → 度量不同，证明导入字体真被使用。
- 门禁：1485 通过 / 0 失败、tsc 0、typecheck:strict 0；产物 261,437 B 20b855ff… + worker 4bffee93…
- 未做：文件选择 UI、移除后 worker 重建、导入预算与 manifest 预算联动。

### E3-05 导入 UI 与持久化（2026-11-26 18:25）

- imported-store：解析降级/新增校验（扩展名、重复、空、16MiB）/移除幂等/只写必要字段；4 例单测。
- 设置面板加「导入字体（.ttf/.otf）」：多选 file input + 列表移除按钮；调试入口共用同一逻辑。
- 真机：导入 ok count=1（列表 ProbeImport）→ 移除 ok count=0 → fonts.json 落盘 {"fonts":[]}。
- 如实标注：需重载页面生效（worker 字体在初始化装载，即时重建触及单一创建不变量）。
- 门禁：1489 通过 / 0 失败、tsc 0、typecheck:strict 0；产物 265,044 B b66edee4… + worker 4bffee93…

### E3-04 包管理规则层（2026-11-26 18:32）

- 新增 features/packages/manager.ts：锁校验（精确版本+摘要+依赖齐全）、取包计划三态（离线给可操作提示）、归档校验（空/超大/文件数/摘要）、循环与深度检测、文档+摘要双隔离作用域。
- 6 例单测；门禁 1495 通过 / 0 失败、tsc 0、typecheck:strict 0；产物未变。
- 未做：真实下载/解包、包内白名单与穿越检查、管理 UI。

### E3-04 解包安全（2026-11-26 18:36）

- 新增 features/packages/archive.ts：穿越/绝对路径/符号链接/控制字符/重复路径拒绝；扩展名白名单；解压炸弹三重上限；整体拒绝不做部分解包。
- 6 例单测；门禁 1501 通过 / 0 失败、tsc 0、typecheck:strict 0。

### E3-04 解包实现（2026-11-26 18:42）

- 新增 features/packages/extract.ts：ustar 解析（prefix/校验和/目录跳过/符号链接标记）+ DecompressionStream gzip；失败抛 ArchiveError 不返回半个包。
- 真归档测试：合法包解出两文件；穿越包整体拒绝；解压炸弹被单文件上限挡住；gunzip 字节还原。
- 门禁：1506 通过 / 0 失败、tsc 0、typecheck:strict 0。

### E3-04 下载层（2026-11-26 18:48）

- 新增 features/packages/download.ts：只允许 https（测试可 allowInsecure）、拒绝重定向、体积上限双重复核、摘要校验、超时/网络/HTTP 错误分别映射。
- 5 例单测（注入 fetch，无真实网络）；门禁 1511 通过 / 0 失败、tsc 0、typecheck:strict 0。

### E3-04 内存包注册表（2026-11-26 18:52）

- 从官方 NodeFetchPackageRegistry.resolve 读到契约：命中 insertFile 全部文件并返回根路径；未命中/非 preview 返回 undefined。
- 新增 features/packages/memory-vfs.ts（MemoryAccessModel + MemoryPackageRegistry + packageRootPath）；未命中返回 undefined 不造空包。
- 4 例单测；门禁 1515 通过 / 0 失败、tsc 0、typecheck:strict 0。

### E3-04 Universe 包端到端（2026-11-26 19:05）

- 协议 extraPackages（preview-only、semver、相对路径拒穿越、预算限制）；worker 装 MemoryAccessModel+Registry（无包时行为不变）；宿主读 packages.json。
- 真机：@preview/demo:0.1.0 导入成功（13x9、无诊断）；missing-pkg 得到 package not found（符合设计）。
- 门禁：1515 通过 / 0 失败、tsc 0、typecheck:strict 0；产物 268,265 B 0dd69a6c… + worker 9ea51b8e…

### E3-04 typst.toml 与 entrypoint（2026-11-26 19:14）

- 新增 features/packages/manifest.ts：解析 [package]（字符串/数字/布尔/数组/内联表），entrypoint 校验（缺省 lib.typ、拒绝对路径）。
- 修缺陷：首版把 authors = [...] 判成 bad-line，会挡合法包。
- 真机：@preview/entry:0.2.0 用 entrypoint = src/main.typ（子目录）→ 编译成功 13x9 无诊断。
- 门禁：1520 通过 / 0 失败、tsc 0、typecheck:strict 0；产物 268,265 B 0dd69a6c… + worker 9ea51b8e…

### E3-04 安装管线（2026-11-26 19:30）

- 新增 features/packages/install.ts：下载→解包→entrypoint→产出 packages.json 形状记录；失败整体失败不做半包；摘要校验在解包前、entrypoint 在持久化前。
- 4 例单测（真 tar.gz）；门禁 1524 通过 / 0 失败、tsc 0、typecheck:strict 0。
- 未做：宿主 UI/落盘接线。

### E3-04 安装 UI 与真机渲染（2026-11-26 19:40）

- 设置面板「安装 Universe 包（@preview）」：包名/版本/URL/SHA-256 + 已安装列表；远程 https，同源 http 允许；成功写 packages.json。
- 真机：assets/uiinst.tar.gz 安装成功 → 落盘 → 重载后 @preview/uiinst:0.3.0 导入渲染成功（13x9 无诊断）。
- 修缺陷：相对 URL 未解析成绝对地址导致协议检查误拒。
- 门禁：1524 通过 / 0 失败、tsc 0、typecheck:strict 0；产物 281,237 B ae007e14… + worker 9ea51b8e…

### E3-04 卸载与依赖顺序（2026-11-26 19:47）

- 新增 features/packages/topo.ts：依赖先装/根包须在锁/先查循环再查深度/共享依赖只一次/同层按锁顺序。
- 修缺陷：初版深度检查先于循环检查，环被误报 too-deep。
- 卸载：设置面板每行『卸载』+ hook；不存在返回明确失败。真机：装→[uiinst@0.3.0]→卸→[]→再卸明确失败；packages.json {"packages":[]}。
- 门禁：1530 通过 / 0 失败、tsc 0、typecheck:strict 0；产物 282,269 B 64b619c7… + worker 9ea51b8e…

### 复核驱动的四项高危修复（2026-11-26 20:15）

- reviewer-11 独立复核：E3-01/03/04/05/08 全部不可签收；实测门禁 1536 pass、tsc 0，但四项证据绑旧产物、组合根零行为测试。
- 修①：settings.json 覆盖写 → 合并写（避免丢 fontStack）。
- 修②：packages.json 落盘前校验（新 features/packages/validate.ts，4 例测试）。
- 修③：预设注入顺序改为 宏定义→preamble，选取范围含 preamble；新增编译级门禁 presets-macro-order-compile（含反向对照）。
- 修④：预设迁移失败拒绝保存（不再空覆盖）。
- 新发现⑤：宏名允许连字符；⑥：identifierPattern 含连字符。
- 真机：preamble 引用宏 → measured、有 SVG、无诊断。
- 产物 283,732 B 18bcf306… + worker 9ea51b8e…

### E3-03 JSON 资源与路径语义修复（2026-11-26 20:24）

- 新增 features/resources/kernel-file.ts：内核错误判据改为"能解析成 code+msg 形状"，不再用 `{` 前缀；toWorkspacePath 统一 data/ 语义且不重复前缀。
- 拒绝的引用单独提示（与缺失区分）。
- 真机三验：JSON 资源 loads；data/ 前缀变体 loads；缺失仍报。
- 门禁：1539 通过 / 0 失败、tsc 0、typecheck:strict 0；产物 284,900 B 9b942432… + worker 9ea51b8e…

### 组合根行为测试（2026-11-26 20:38）

- VM 宿主新增：dataWrites 记录、可注入 fetch（默认抛错）、options.debug、waitForJob。
- 新增 5 条行为用例：资源下发与摘要、合法 JSON 不被误判、预设保存落盘、迁移失败零写入、非法包零写入。
- 抓出宿主自身 bug：fetch 未解构 → 回落到 Node 全局 fetch 打真实网络。
- 门禁：1544 通过 / 0 失败、tsc 0、typecheck:strict 0；产物 284,900 B 9b942432…（未变）

### 接线三处 + 死代码定性（2026-11-26 20:48）

- 接线：imported_families→字体栈（真机 families 含 Roboto）、fontStackFingerprint→渲染键、describeFontBudget→导入面板预算行。
- 行为用例 +2：导入写 fonts.json（含 family）、重复导入被拒且不重复写盘。
- 定性 evidence/E3-dead-code-disposition.json：撤回 engine/matrix、manager 四函数、topo、resources 依赖图的验收表述；E3-08 记不可签收；E3-04 三验收项标注未达成。
- E3-08/E3-04 证据追加 corrections（不改历史）。
- 门禁：1546 通过 / 0 失败、tsc 0、strict 0；产物 286,234 B c16a84c2… + worker 9ea51b8e…

### 预设重置接线 + 指纹刷新（2026-11-26 20:56）

- 新增 resetScopeInState（对象↔数组表示适配）；save_presets 在两字段都为空时移除 global 层。
- 修『保存后 fingerprint 陈旧』（复核低危项）。
- 新用例 3 条：resetScopeInState、清空预设行为、缺字检查行为。
- 真机：presets.json 只剩 builtin、fingerprint 刷新。
- 环境记录：build 首次报 Noto CJK read-error（文件实际存在），重跑成功 → 瞬时读失败。
- 门禁：1549 通过 / 0 失败、tsc 0、strict 0；产物 286,718 B 33a86092… + worker 9ea51b8e…

### 第二轮复核修复 + 变异证明（2026-11-26 21:16）

- 修：渲染键口径（正文∪preamble）、加载侧校验 packages.json（丢弃+告警）、指纹用家族名、settings.fonts 与导入家族组合。
- 新用例 7 条，含「非法包必须走到校验分支」（真实 gzip tar + 正确摘要）与对照组。
- 变异实验 5 条（/tmp 隔离副本）：全部按预期变红 → 证明不是假覆盖。
- 真机：坏包被丢弃、families 组合、settings 保留 fonts/未知字段、公式 measured 无诊断。
- 门禁：1556 通过 / 0 失败、tsc 0、strict 0；产物 287,553 B f081f478… + worker 9ea51b8e…

### E3-01 诊断映射 + builtin 拦截（2026-11-26 21:34）

- diagnostic-hint.ts：子串定位 preamble 起始行（弃用常量推算）、0 基 range→1 基、剔除 job 路径（message + path）。
- builtin-shadow：模板依赖的内置同名单被拒并报告。
- 真机：错误显示「（预设 global 层第 1 行）」无 job 路径；宏 text 被拒、size 保留、公式正常。
- 三个真机事实：range 0 基；路径在 path 字段；行号须按子串定位。
- 门禁：1563 通过 / 0 失败、tsc 0、strict 0；产物 289,374 B e57a4922… + worker 9ea51b8e…

### E3-01 文档/公式作用域（2026-11-26 21:58）

- targets.ts：带 target 的层 + selectLayersForContext + removeLayerForTarget；storage v3（scoped 数组，非法整体拒绝）。
- 渲染按元素解析作用域；保存保留 scoped 层。
- 真机：22pt 文档层 → 49x18，移除后 29x11（≈22/13）。
- 真机事实：文档 id 在 .protyle 的 data-node-id；创建期已渲染导致缓存命中（测试改用 docId 选项）。
- 用例 6 条（含断言真实源码 + 变异验证）；门禁 1569 通过 / 0 失败、tsc 0、strict 0；产物 292,806 B 82b61d8a… + worker 9ea51b8e…

### E3-03 CSV + E3-01 公式层（2026-11-26 22:02）

- CSV 真机：8 位→58x9，改 1 位→16x9（读取与失效都成立）。
- 公式层作用域真机：20pt → 44x16（默认 29x11），比值 ≈20/13。
- 新行为用例：远程引用不发请求 + 「被安全策略拒绝」提示。
- 门禁：1570 通过 / 0 失败、tsc 0、strict 0；产物 292,806 B 82b61d8a… + worker 9ea51b8e…
- E3-03 剩：越权边界、文档相对解析。

### E3-03 越权边界（2026-11-26 22:30）

- 新增 features/resources/policy.ts：允许 assets/笔记本/根级文件；拒绝 .siyuan/storage/temp/plugins/widgets/snippets/public/emojis/templates/.history 与 .. 段。
- 命中即不发请求、不进 VFS，诊断附可执行说明。
- 真机：data/.siyuan/conf/conf.json 无泄漏 + 提示；assets/probe-json-res.json 仍正常（16x9）。
- 变异：短路 policy → 用例红。
- 门禁：1574 通过 / 0 失败、tsc 0、strict 0；产物 293,861 B 928332af… + worker 9ea51b8e…

### E3-03 文档相对解析（2026-11-26 22:58）

- doc-dir.ts：storageDirOf(path, box) + resourceCandidates（文档目录优先，根次之）。
- 渲染前 SQL 解析文档目录（缓存）；命中按内容判定；VFS 用引用本身。
- 真机：根文档 16x9 回退正常；子目录文档 csv("data.csv") 76x9 无诊断。
- 四个真机事实：path 不含 box；createDocWithMd 用 HPath 而存储是时间戳目录；候选命中不能看 HTTP 状态；VFS 必须是引用。
- 变异：baseDir=null → 行为用例红。
- 门禁：1578 通过 / 0 失败、tsc 0、strict 0；产物 295,578 B 6718dbd3… + worker 9ea51b8e…

### E3-05 导入覆盖 + 字体栈 UI（2026-11-26 23:32）

- 导入时解析 cmap 码点并随字体落盘（ranges 区间压缩）；缺字检查合并索引与导入字体。
- 字体栈 UI：设置面板输入框 + 保存（合并写，立即生效于内存）。
- 三次误判后才定位：UI 未解析、入口不一致、serialize 漏写 ranges；真机确认 ranges:48。
- 门禁：1580 通过 / 0 失败、tsc 0、strict 0；产物 300,003 B e67f94f6… + worker 9ea51b8e…

### 第三轮复核高/中危修复（2026-11-27 00:20）

- E3-01 高危：作用域预设进渲染键（current_preset_for_key + element_preset_cache），preset_preamble 恢复仅全局语义。
- E3-03 中高：失效检查用文档目录（解析提前 + 传参），与编译共用候选集。
- 补 4 条假覆盖用例（键作用域/保存保留 scoped/根回退/导入覆盖），全部变异验证回退即红。
- 真机：文档层 19pt 进键，渲染 18x13 无诊断。
- 修正 document-relative-resolution.json 的乱码与过度声称（加 corrections）。
- 门禁：1584 通过 / 0 失败、tsc 0、strict 0、三套编译门禁 0；产物 300,418 B e8e40edb… + worker 9ea51b8e…

### cmap glyph-id + 元素态诊断映射（2026-11-27 00:40）

- readFormat4 计算真实 glyph id（.notdef 不计）、readFormat12 跳过 startGlyphID=0；构造最小 TTF 证明两向。
- 覆盖索引重新生成后无变化（内置字体无 .notdef 映射）。
- presetLineMappingFor 改用元素态；真机 文档层出错 → 「预设 document 层第 1 行」无路径泄漏。
- current_doc_dir 改按元素 WeakMap + 同步调用前取值。
- 门禁：1586 通过 / 0 失败、tsc 0、strict 0、两套 --check 0；产物 300,790 B c334fb79… + worker 9ea51b8e…

### E3-01 笔记本层可达（2026-11-27 11:45）

- 根因：笔记本 id 就是 SQL 的 box 列，此前只用了 path。
- resolve_doc_location 返回 {dir, box}；元素缓存 box；presetContextOf 带 notebookId；loaded-protyle-static 预热 + 重扫。
- 踩坑：把渲染路径改 async → 60+ 时序断言变红；回退为"预热异步、渲染同步读缓存"。
- 真机：notebookId 存在、selected=[global,notebook]、20x14、键含 21pt。
- 清理 pagePreambleLineCount 注释矛盾。
- 门禁：1587 通过 / 0 失败、tsc 0、strict 0；产物 301,977 B 21646006… + worker 9ea51b8e…

### E3-04 锁定摘要 + 离线提示（2026-11-27 11:58）

- 新增 features/packages/integrity.ts：computePackageDigest（name+version+排序文件内容）/ verifyPackageIntegrity；2 例单测。
- 安装写摘要；加载复核：缺摘要回填保留（写回）、不符丢弃告警。
- 离线失败用 describeFetchPlan 生成含路径与文件名的提示。
- 真机：安装记录摘要、篡改被发现、旧记录回填、离线提示完整。
- 踩坑：console.info 在宿主/替身里不存在 → 异常被吞导致包全丢；改 console.warn。
- 门禁：1590 通过 / 0 失败、tsc 0、strict 0；产物 304,903 B cac426bc… + worker 9ea51b8e…

### E3-04 文档级包作用域（2026-11-27 12:05）

- 新增 features/packages/scope.ts（selectPackagesForDocument/describeVisiblePackages）+ 4 例单测。
- install 支持 documentId；visibleFor(docId|null) 调试入口；行为用例 1 条。
- 真机：文档级包不外溢（forDoc 可见、forOther/forGlobal 不可见）。
- ADR 缺口：编译期隔离需 worker 重初始化或协议加 CompileContext.packages，未决。
- 门禁：1595 通过 / 0 失败、tsc 0、strict 0；产物 306,403 B 2d725b7d… + worker 9ea51b8e…

### E3-06 代码块识别与隔离（2026-11-27 12:40）

- 真机 DOM 探测：code-block[data-type=NodeCodeBlock]、语言 .protyle-action__language、源码 .hljs（无 data-content）。
- 新增 features/typst-block/detect.ts + isolation.ts（5 例单测）；加载时标记 data-typst-block=1；菜单『复制源码』+ 与数学菜单分流。
- 行为用例：代码块菜单只给代码块入口、不碰数学菜单。
- 真机：代码块被识别并标记。
- 门禁：1601 通过 / 0 失败、tsc 0、strict 0；产物 308,483 B f41ce5f6… + worker 9ea51b8e…
- 未做：预览渲染/独立编译/导出，E3-06 不可签收。

### E3-06 代码块预览（2026-11-27 12:58）

- preview.ts：独立文档（page width/height auto/margin）、专属键、userOffset。
- 接线：加载渲染预览；点击语言标签 source⇄preview（委托 + 卸载清理）；独立 shadow + mountSanitizedSvg；失败走诊断呈现。
- 真机：720x24 无诊断；切回源码内容逐字未变。
- 限制：worker 拒绝多页（unsupported-multipage），预览强制单页。
- 门禁：1603 通过 / 0 失败、tsc 0、strict 0；产物 310,825 B bd71f72c… + worker 9ea51b8e…

### E3-06 多页调研（2026-11-27 13:10）

- 结论：typst.ts renderSvg 无按页选项（只有栅格 render_page_to_canvas）→ 放行多页=静默截断 → 保留 unsupported-multipage 并写明页数与建议。
- 新增可选固定页高 data-typst-block-page-height，页高进渲染键。
- 如实记录：多页错误只有单测证据，真机夹具未产出第 2 页。
- 门禁：1604 通过 / 0 失败、tsc 0、strict 0；产物 311,272 B fadf54d2… + worker 959e005b…

### E3-06 导出 + 预览状态保持（2026-11-27 13:30）

- 菜单新增下载代码块 SVG/PNG（复用导出动作，read_export_svg 增加容器选择器）。
- 预览状态按 nodeId 记（SiYuan 更新块会重建 DOM，属性丢失 → 一编辑就退源码）。
- 真机：编辑后 view 仍为 preview；但预览为空、key 缺失 → 重编译未跑完（未定位）。
- 门禁：1604 通过 / 0 失败、tsc 0、strict 0；产物 313,148 B e57fee65… + worker 959e005b…

### E3-06 重编译定位（2026-11-27 13:42）

- 加阶段追踪 hook；刷新逻辑移到 process_mutations 前 + 单独 try。
- 排除：渲染正常、预览状态保持、部署一致。
- 未解：页内改 .hljs 后 refresh 未调用（observer 疑似未挂/不产生目标 mutation）。
- 不宣称该项达成；下一步改事件驱动。
- 门禁：1604 通过 / 0 失败、tsc 0、strict 0；产物 313,601 B a2121ce4… + worker 959e005b…

### E3-06 重编译确认可用（2026-11-27 13:55）

- 加 stats 计数器（calls/marked/rerendered）直接验证 observer 路径。
- 真机：切换预览 → 改 .hljs → rerendered 0→1、viewBox 720x24 → 720x324（#v(300pt)）。
- 上轮负结论推翻：夹具用普通文本换行，Typst 里不算换行 → 高度不变；已追加 corrections。
- 门禁：1604 通过 / 0 失败、tsc 0、strict 0；产物 313,711 B 62f3bb0b… + worker 959e005b…

### E3-06 导出真机验证（2026-11-27 14:05）

- 抽出 export_typst_block，菜单与调试入口同路径。
- 真机失败：unresolved-variable（--glyph_fill）→ 代码块漏了 applyBlockPresentationTheme；补上后成功。
- PNG 命名改为 typst-<id>.png。
- 真机：SVG ok、PNG ok。
- 门禁：1604 通过 / 0 失败、tsc 0、strict 0；产物 314,297 B 1b455c8f… + worker 959e005b…

### 恢复任务调度与字体回归修复（2026-11-29 02:03）

- 恢复既有 goal（rev 13），按 43 项正式 DAG 重建活动板：task-1 字体窄回归、task-2 E1-01、task-3 E1-02（依赖 task-2）。父任务仍 **4/43**。
- 独立协作均走 `gpt-6.2-sol`：`plan-indexer` low 核对 43 项，`m1-evidence-review` medium 核查最早签收缺口，`font-investigator` high 复现协议失败并确认锁定 SDK 的独有家族确实注册。
- 入口切分 `family` 与传输清单，重新启用 `extraFonts` 和启动字体回退；新测试在临时禁用与原始 DTO 分别失败一次，最终 **1605/1605**，严格类型、离线构建与 ABI、字体覆盖/清单检查均 exit 0。隔离 stock 3.8.12 既有 Roboto 的块正常渲染，确认服务双产物哈希。见[本批证据](evidence/E3-05/imported-font-worker-initialization.json)。未发布、未接触远端笔记。
- 下一项 E1-01：先在当前候选上做 stock 冷启动原格式/CJK/源和属性保真组合门禁；再复用冻结的 3.8.10 候选在隔离环境查 patched registry 的调用、接管与回退。Electron 应用重启须隔离配置，旧证据不能代替本轮签收。无未结工具后台任务。

### E1-01 原版 Web 组合门禁（2026-11-29，Asia/Shanghai）

- task-2 使用[可复现门禁](../../scripts/test/host/siyuan-formats-stock-gate.ps1)与[限定正文根的探针](../../scripts/test/host/probe-e1-01-formats.js)。两次初跑失败分别是文档首次 SQL 索引延迟和误取标题编辑面。修正后既有夹具和全新夹具均通过，后者为[原始证据](evidence/E1-01/stock-3.8.12-formats-cold-open.json)：1 个行内 KaTeX、5 个无诊断 Typst SVG（含 19×7 raw），CJK 三个路径各有正几何。五个包含块的 Kramdown / ID / 属性和文档属性前后完全一致。入口及 Worker 服务哈希与当前构建一致。
- `stock-gate-review`（gpt-6.2-sol/medium）独立复算部署哈希、复核前后快照和三份字形路径，认可 Web 子项；按建议补版本守卫并拒绝 Typst 节点残留 KaTeX。错误版本 exit 1（有指定错误且不产通过证据）；正确版本只读重跑 exit 0，JS 语法检查 exit 0。见[加严后证据](evidence/E1-01/stock-3.8.12-formats-reviewed.json)。冷启动口径是新标签、禁缓存、无手动重扫，不是应用重启；图形探针不独立验证每个字形身份。
- `registry-preflight`（gpt-6.2-sol/medium）独立核验冻结 patched 3.8.10 内核与前端、选定隔离启动脚本。task-4 排队跑真正 registry 回调与宿主回退；仍需 Electron 应用重启。4/43 不变。本批只写隔离 stock 合成夹具和仓库测试/证据；未改生产、真实笔记、补丁仓或产品源码，无未结后台任务。

### E1-01 补丁版 Web 真实 registry（2026-11-29，Asia/Shanghai）

- task-4 加入[独立主机门禁](../../scripts/test/host/siyuan-patched-registry-gate.ps1)和[只读观测探针](../../scripts/test/host/probe-e1-01-registry.js)。`registry-trace-design`（gpt-6.2-sol/high）定位冻结前端的真实分支。新工作区验证身份后使用正常集市信任与安装开关，仅启用经过哈希校验的插件包。早期错误包括旧版路径索引尚未可写、测试工作区尚未选择插件信任、CDP 探针未安装；按真实错误处理，不修改冻结应用或插件的生产行为。
- [实际运行](../../tmp/e1-01-patched-gate-7.json) exit 0：七个位置均解析，同一节点/上下文成功链一条、失败链一条；29×11 Typst SVG 与原生可见 KaTeX 各 1，数据读回相同，专用浏览器和内核均清理。复算插件双哈希、解析 PS/JS 并以内存反例移除 `fallback-batch`，均得到预期结果。未做第二次独立宿主运行；这一结果不扩展到新版补丁、完整表面矩阵或 Electron。
- `electron-profile-preflight`（gpt-6.2-sol/medium）确认当前账号的选择器和 Electron 用户数据路径不会被单一命令行标志同时隔离。下一步仅在独立 Windows 测试账号或隔离 VM 中验证真实应用重启、无人工导航的恢复，以及行内/块级 SVG 与 KaTeX 控制。未改当前 Windows 全局配置或生产数据。

### Node 24 干净 CI 回归及 Linux 桌面启动（2026-11-29，Asia/Shanghai）

- task-5 用官方 Node v24.22.3 在独占无依赖快照复现两个 `ENOENT`（字体与 SDK 安装原件）。`font-ci-fixture`（gpt-6.2-sol/medium）实现合成字体单测与独立[真实字体门禁](../../scripts/test/fonts-ttf-real.test.mjs)；队长将 [SDK 元数据断言](../../tests/build/sdk-license.test.mjs)和真实原件对照分开，并补严格模式。原五条真实字体断言和 SDK 字节对照未丢弃。
- [Node 24 证据](evidence/M1-20261125/node24-ci-equivalent.json)：纯环境 1598 通过、7 项原有资产/安装件对照未运行，exit 0；带本机锁定真实资产的全量加严命令 1610/1610、0 skip，25 资源摘要全匹配。故意不给真实字体、不给 SDK 原件，两条严格 gate 均 exit 1。未触发 GitHub Actions，不代表发布门禁。
- `linux-electron-preflight`（gpt-6.2-sol/medium）找到官方 3.8.12 桌面包和 profile 边界；用发布 SHA-256 校验后，队长实启只绑定 Linux 临时目录的非 root Bubblewrap/Xvfb 进程，进入 44.11.5 首次使用页并正常退出。见[启动证据](evidence/E1-01/linux-3.8.12-electron-bootstrap.json)。这验证了不改 Windows 全局配置的实际桌面路径，但未打开文档、未渲染、未复启。下一轮用同样隔离方式运行双次启动恢复门禁；E1-01 仍未签，4/43 不变。

### E1-01 原版 Linux Electron 重启恢复（2026-11-29，Asia/Shanghai）

- task-6；`electron-restore-path`（gpt-6.2-sol/medium）核对原版 workspace 选择器、实际内核启动、布局存储和 stock Safe Quit。队长实现[隔离入口](../../scripts/test/host/siyuan-electron-restart-gate.sh)、[双次启动门禁](../../scripts/test/host/siyuan-electron-restart-gate.mjs)、[只读 DOM 探针](../../scripts/test/host/probe-e1-01-electron.js)；不写活动布局、真实笔记或 Windows 全局配置。第一次启动尝试没有等待原生布局就绪，公式视图未进入，原失败保留，验收未计入；通过版等待 `isReady`，首启才走原生 focus URI。
- [重启证据](evidence/E1-01/linux-3.8.12-electron-restart.json)：隔离 stock 3.8.12 / Electron 44.11.5，两次都由原生 Safe Quit 保存布局和退出；壳 83→250、内核 154→321、内核 HTTPS 端口变化，二启无需导航即恢复同一唯一可见文档。一个普通 KaTeX 行内、一个 Typst 行内、两个 Typst 块均正常，CJK 三个非空且不同路径。两次 Kramdown/ID/属性等于种子，HTTP 双产物哈希吻合，末尾内核列表为空。脚本语法检查 0；缺活动编辑器/缺行内出图两个负例正确失败。
- Node 24 重跑统一服务与组合根定向 **192/192 / 0 skip**，当前锁定 WASM ABI 通过。Linux 重启不抵扣 Windows 与后续跨端矩阵。
- `e1-01-signoff-review`（gpt-6.2-sol/high）独立核对总计划本行、源码生产接线、三条宿主证据及冻结 SHA-256，同时复算 66 个 Linux 安装文件，并确认持久布局与实际合成笔记哨兵。E1-01 **PASS**，[签收](evidence/E1-01/sign-off.json)。task-2、task-6 完成，总计划 **5/43**。task-3 已依赖解锁并认领，针对尚未接线的编译产物层，不提前签 E1-02。

### E1-02 独立编译产物缓存第一切片（2026-11-29，Asia/Shanghai）

- task-3 在 [Worker 编译服务](../../src/typst/worker-service.ts) 接独立结算成功 LRU（原始 SVG/基线），容量 512 条、8 MiB，独立于组合根呈现缓存；不把调度合并当命中。源精确身份包含源类别与基线政策，未改协议。资源请求继续走原 Worker 路径，先不信任声明摘要。独立架构核对 `compile-cache-design`（gpt-6.2-sol/high）指出当前组合层资源失效只按单元素且并未进入共享呈现/调度键；要解决跨文档相对资源及 preamble-only 引用，下一切片须共用一次实际读取快照。
- Node 24 带真实字体/严格 SDK 全量 1617/1617、0 skip，严格类型与离线构建/ABI exit 0。实际消息测试覆盖结算后命中、原始/数学与行内/块级隔离、取消、错误不缓存、UTF-8 驱逐、Worker 轮换与资源保守绕过；隔离变异去掉缓存插入后命中测试 exit 1。[证据](evidence/E1-02/resource-free-artifact-cache.json)。本轮无实际宿主部署，不能据模拟端口或产物哈希宣称真实宿主命中。E1-02 不签，5/43 不变。
- `compile-cache-review`（gpt-6.2-sol/medium）发现浅拷贝掉原型 getter 会使已预热条目错误地吞掉真实资源。改为显式取声明字段并限定缓存生成前源长度，新增 warm rotation 测试；恢复浅拷贝的变异以 Worker 消息断言正确失败。增量复核同意，最终 Node 24 全量 1618/1618、0 skip，离线构建/ABI 及严格类型通过。最终摘要在同一证据的 corrections 中。

### E1-02 资源快照接线与独立复核（2026-11-29，Asia/Shanghai）

- `resource-cache-service`（gpt-6.2-sol/high）完成 task-7，Worker 服务在键化前校验同一拥有字节副本的 SHA-256 与协议限制；非法或假摘要不入缓存，保持原 Worker 路径。队长在组合层一次完成引用解析与读入，绑定呈现与调度键及 Worker 参数；去除共享可变文档目录，复查同 ID 移动位置。跨文档不同节点、全局 preamble-only、同等字节命中、等长改动/缺失/原样恢复均有行为证据。
- Node 24 严格 SDK + 真实字体全量 1627/1627，无 skip；严格类型、离线构建与冻结 WASM ABI exit 0。隔离变异不再绑定资源键时，两项行为测试按预期失败。完整候选摘要与限制见[实现证据](evidence/E1-02/resource-artifact-and-presentation.json)。
- `resource-cache-review`（gpt-6.2-sol/high）暂不批准：同节点在途仍先用 base key；脱离 DOM 的导出作用域没有以权威 `rootID` 算预设；临时 `job-N.typ` 别名仍影响呈现/调度。文档本地读取的异常与不存在区分作为 E3-03 解析策略独立记录。未部署或运行实机，父任务仍 open，5/43 不变。

### E1-02 同节点并发、脱离 DOM 预设与 Worker 主文件隔离（2026-11-29，Asia/Shanghai）

- 行内、块级、编辑器预览复用同一配方计划；依赖未解析的同节点请求使用独立 revision。遗留的请求被取代后不能因晚到中止或自身失败触发覆盖新 SVG 的 KaTeX。脱离 DOM 的宿主 `rootID` 确认文档和笔记本预设；同 ID 移动时新的查找不加入旧 SQL，旧回包不盖缓存。行内真实提交挂弱身份，保留作 last-good 的旧 SVG 不代表 pending 标记；registry 同样拒绝尚未提交结果。
- `resource-worker-path`（gpt-6.2-sol/high）完成 task-8：单飞 Worker 使用稳定 `/project/.jobs/job-0.typ`，精确碰撞清晰拒绝，普通 `job-2.typ` 不受 job ID 影响。两次独立复核发现启发式源码检测会误伤注释、以及文件实际存在时宿主仍可误挂；修为只拒绝 manifest 精确冲突，宿主不装载该保留名。真实锁定 WASM 覆盖 ID 1/2、改变资源、卸载后缺失、保留名出现在注释/字符串仍有效；组合测试覆盖保留名同名附件存在而不读不挂。
- 最终 `resource-cache-review`（gpt-6.2-sol/high）代码复核通过。Node 24 严格 SDK + 实字体 1635/1635、0 skip，严格类型/离线构建/ABI 通过。隔离变异把同节点恢复 base-key 会打红两项；[验证证据与候选哈希](evidence/E1-02/resource-concurrency-review.json)。本轮没有部署；实机需要分别确认呈现命中、强制呈现缺失后的 Worker 产物命中、以及完整 E1-02 上下文隔离。父任务仍 in_progress，5/43 不变。

### E1-02 原版 Electron 实机观测二级缓存（2026-11-29，Asia/Shanghai）

- task-10 `electron-cache-runner`（gpt-6.2-sol/medium）编写[隔离入口](../../scripts/test/host/siyuan-electron-cache-gate.sh)及 [CDP 驱动](../../scripts/test/host/siyuan-electron-cache-gate.mjs)；队长编写[行为探针](../../scripts/test/host/probe-e1-02-cache.js)并实跑。`cache-probe-preflight`（medium）指出每次净化均重命名 SVG ID，改验证画墨和几何摘要而非不可稳定的 SVG 原文；CSS 改测从 LRU 重新挂载的 SVG 并等待观察器回合。首跑正文标记误命中标题视图而无缓存测量，失败证据保留；修正为选择含可见原生 KaTeX 的正文。
- task-9 官方 Linux SiYuan 3.8.12 / Electron 44.11.5 PASS。[实机证据](evidence/E1-02/electron-cache-gate.json)绑定 ZIP、入口、Worker 和 25 项锁定资产。V8 实际匹配已加载 `compileSvg` 第一执行语句，原生 Worker 实际发送单独测量；冷 1/1、同表面呈现 0/0、切换到未见过的呈现键产物 1/0，两个方向的行内/块级与 raw/math 都有真实 Worker 再编译。两真实合成文档的同名附件从隔离内核读取，37/79pt 区分，真实 SHA-256 进上下文，附件也能跨新呈现键 1/0；改变已挂载缓存 SVG 的宿主 CSS 变量不编译。两个文档的属性、ID、Kramdown、精确 `.sy` 与附件字节不变，Safe Quit exit 0、无残留。
- Node 24 本轮定向上下文、组合根、Worker 服务及真实锁定 WASM **280/280，0 skip**。当前仅隔离 Linux stock 集成，不混同全表面或其他平台的门禁。E1-02 全矩阵独立审查 `e1-02-final-review`（high）进行中；本条实机 PASS 不是父任务签收。
- `e1-02-final-review`（high）独立复算实机原始证据、已加载 V8 源、双产物和 25 项锁资产，核对两篇文档及附件精确保真，另跑 330/330、0 skip；认可实机两层证据。按 §3.3 的已呈现内容失效要求给 **HOLD**：生产 save 改前导后 stock 自动重编译，但已认领的 registry 节点保持旧 key、旧 SVG 与 `isRendered=true`，直到人工再调用。需用权威 registry 上下文刷新受影响节点、保留未受影响缓存；[独立复现与收口要求](evidence/E1-02/independent-hold.json)。

### E1-02 已认领预设传播与最终候选双宿主（2026-11-29，Asia/Shanghai）

- task-11 `registry-preset-tests`（gpt-6.2-sol/medium）补 stock/registry 的 save/reload 受影响与未受影响对照；队长让已认领节点只在有效呈现计划变化时用原生宿主重认领，且保持表面、作用域、宽度和 last-good，不重放旧源码/信号。`e1-02-final-review`（high）再发现加入同键任务的认领计划未记录；改在 gate 合并前记同步 key，补 DOM→registry 和 registry→registry 两个同键反例。独立代码层通过并复跑六例；两类负对照均按预期变红。
- task-12 `patched-preset-gate`（medium）补[可选宿主门禁](../../scripts/test/host/siyuan-patched-registry-gate.ps1)。首跑缺失预设返回含糊空串走保护性拒写，属 E3-01 首次配置缺口，实机更新门禁只给隔离夹具播有效空文件。第二跑成功保存却没有新 claim：实际冻结 Web 没有 `window.Protyle`，公开 `siyuan.ProtyleMethod` 才是宿主重渲入口，改为优先使用，保留旧全局兼容。最终 [双宿主证据](evidence/E1-02/preset-propagation.json)：相同 ZIP 的 patched Web 同一节点仅一次新认领，key 改变、29→73pt，保留原 KaTeX 兜底及内核快照；stock Linux 闸门 0/0 和 1/0 实际两层命中、资源 37/79pt，安全退出无残留。全量 Node 24 **1641/1641、0 skip**，严格类型/离线构建/ABI 通过。父任务最终独立签收待回读。
- `e1-02-final-review`（high）最终独立复算两份原始报告、同一候选 ZIP/入口/Worker、两侧所有 25 项锁资产、宿主二进制、已解析观测点及精确保真；观察补丁 Web 同一节点只发起一次新认领，呈现键仅 `presetPreamble` 变化。总计划 E1-02 **PASS**，[签收范围](evidence/E1-02/sign-off.json)，进度 **6/43**。首次配置预设与其他平台不据此签收；进入 E1-03。

### E1-03 Stock Electron 实际迟到、切档与双标签共享（2026-11-29，Asia/Shanghai）

- task-14 `scheduler-host-runner`（gpt-6.2-sol/medium）扩展[隔离 Linux 启动](../../scripts/test/host/siyuan-electron-cache-gate.sh)与[驱动](../../scripts/test/host/siyuan-electron-cache-gate.mjs)，默认 E1-02 保留。队长加[调度探针](../../scripts/test/host/probe-e1-03-scheduler.js)，精确捕获真实 Worker 成功信封并以相同对象在原 Worker 事件目标回放，验证生产监听器正常返回；同步截取已挂载 SVG。修补旧门禁只在 B 完成之前释放 A及轮询可能漏掉瞬时写入的问题。本轮三次实机逐步通过基础竞态、原生标签页、真实适配器观测。
- 最终[数据与独立复核](evidence/E1-03/linux-electron-scheduler-lifecycle.json)：原版 3.8.12 / Electron 44.11.5；旧 23pt 在取消后、B 客户端仍待接收以及 B 已提交三轮送达，只挂载过 B 的 61pt；真正切档后旧 Typst 送达，原生 KaTeX 保持。同页面取消一个订阅时同作业 waiter 1→2, 仍只有一次编译；两真实内部标签页也观察到 waiter 1→2，点击原生关闭 A 后到达该消费者的适配器 release 调用点，B 单独提交 53pt，无共享 Worker cancel。临时 DOM 断开用例无迟到挂载，不宣称持久化块删除或内核删除动作。
- 两真实文档/附件逐字节及内核回读保真；原生 Safe Quit exit 0 无残留。Node 24 定向 332/332，零跳过；无产品改动。`scheduler-probe-review`（high）独立核对精确哈希与回放序列，切片 PASS；E1-03 尚需真实补丁宿主导出防饿死，6/43 仍不变。

### E1-03 原生导出老化、真实编辑优先级（2026-11-29，Asia/Shanghai）

- task-15 `patched-export-runner`（gpt-6.2-sol/medium）扩展[冻结补丁门禁](../../scripts/test/host/siyuan-patched-registry-gate.ps1)；[导出探针](../../scripts/test/host/probe-e1-03-export-aging.js)绑定真实 `bakeMathInHtml` 诊断入口、编辑器输入与 Worker 送达，不修改时间函数、宿主或内核。首轮可视优先级对照后，修正生产活跃草稿优先级为 `edit`，显式导出面走 `export`，补真实组合根回归和回退到 `visible` 的负对照。
- 最终[实机双宿主和独立复核](evidence/E1-03/native-export-aging.json)：冻结 patched Web 3.8.10 的低等待 473 ms 按草稿→可视→导出；高等待 15,619 ms 导出排在最前，也越过新入队 25 ms 的真实草稿。原生烘焙 47×8、67×8；活跃草稿 38×32 后选择取消，无存储变更。同一候选在 stock Linux Electron 再过真实生命周期；补丁预设模式滞后检查亦通过。Node24 **1642/1642、0 skip**；严格类型/离线构建/ABI 通过；全仓 `git diff --check` 见既有插件清单 CRLF，当前改动范围的检查通过，未改原清单。
- `e1-03-signoff-review`（high）签本切片，不签父项；现有全根扫描和 mutation 在查询/资源前无背压，§3.2/编译契约 §5 处于 HOLD。另注意 E3-06 Typst 代码块路径直接复用 Worker FIFO，不把公式调度证据外推；需求分层后再处置。task-16 `scan-backpressure-design`（high）启动只读方案。DOM 断开是本行节点边界，不宣称持久化删除。总进度 6/43。
- task-16 完成只读设计：全根扫描和 mutation 共用初始 8 槽滑窗，在 SQL/资源准备前开始计数、到真实结算才释放；同节点只保最新，立即取消已进场旧尝试，普通与紧急交替以防饿死；registry/导出/草稿不阻塞在扫描入口。先实现[独立准入组件](../../src/renderer/scan-admission.ts)，[四个回归](../../tests/renderer/scan-admission.test.mjs)覆盖 1152 项合流、真实结算前保留槽、取消与页签归属、定期 yield/异常清理。尚未接生产根，单元通过不是背压签收。

### E1-03 生产扫描准入与生命周期（2026-11-29，Asia/Shanghai）

- 生产全根和 mutation 统一走 8 槽滚动准入，取消未结算仍占槽；registry/导出/草稿仍进入同一编译调度，不被扫描入口挡住。已入场尝试只在 live 内容、公式/文档作用域、surface 及设置身份一致时提交；销毁/卸载撤销实际归属的工作并丢弃未认领积压，迟到全局/observer 重扫不能复活旧根。扫描 SQL 私有 `AbortSignal` 绑定到实际渲染 gate；非私有预热与其它查找保持共享，较旧响应不重写缓存。
- task-17 `scan-integration-tests`（high）补实际组合根的 1152 候选上游峰值 8、SQL 与编译分别占满、A→B→C 不协作附件、双根销毁/卸载；独立 `scan-code-review`（high）复现跨根移动后错归属、同键 registry 误待陈旧扫描、公式 ID 更换预设串写及 registry 接管未中止私有 SQL，已逐项修补并复验。去掉 8 槽上限的负对照和针对移动/同键的内存变异按预期失败。Node24 **1657/1657 零跳过**，严格类型/离线构建/ABI 通过，最终入口 `7fda2531…` ZIP `ae27b055…` Worker `f62a9bf0…`。task-18 并行运行冻结 stock 上游压力，补丁导出与 stock 生命周期亦正在最终复验；当前不签父任务。
- 最终同一候选通过 stock 生命周期与压力、patched 导出，兼复验 stock 两层缓存和 patched 预设刷新。压力 32+16 节点、真实读取 8 峰值，40 项混合积压释放首个真实结果后恰补一槽，48 个 Worker 结果与真实附件几何一一对应，34 条持久记录、精确文档/48 文件和 Safe Quit 保真。首轮探针把 stock 重写后再提交的 `via` 和初次发现来源混为一谈，保留失败报告，未改产品、修正探针后通过。`e1-03-signoff-review`（high）独立校对最终同一 ZIP/入口/Worker/V8 包装、真机抵达与调度链，[E1-03 整项 PASS](evidence/E1-03/bounded-formula-scan.json)，总进度 **7/43**。补丁直接 registry 调用不适用 DOM 8 槽，E3-06 共享 FIFO 不据此保证跨生产者隔离；新候选进程内 Worker 硬超时终止及重建仍在 E1-04、完整 dispose 在 E1-06。

### E1-04 按需 Worker、真实硬超时与换池失败（2026-11-29，Asia/Shanghai）

- 新增 stock `--worker-lifecycle`。隔离 Electron 在普通 KaTeX 打开时未观察到 Typst Worker/25 锁核心资产；会话保留时扣住真实 41×9 成功消息，实走约 30 秒硬超时与 `Worker.terminate()`。首轮根因：旋转已关闭旧会话，构造失败时再发同代 fatal close 会让 scheduler 抢先取消结构化错误，故没有诊断；[保留首轮](evidence/E1-04/r154-initial-gates.json)。修正只针对已发 rotated 的重复终结。最终[复验](evidence/E1-04/stock-electron-worker-lifecycle.json)真实 **30,001ms**、自动重试；400 成功终态后原 Worker 实际退场、重复关闭不再吞错，原生页面显示 `Cannot create Worker` 和旧预览标记，下一请求由第 3 代完成 59×9；CDP attach/detach、WASM MIME/25 锁清单一致，原始字节保真后安全退。Node24 205 定向、1658 全量无跳过，型/离线/ABI 正常。
- task-20 当前 [严格策略兼容说明](../compatibility/legacy-sdk-csp.md)：真实 Chrome 严格文档（无 `unsafe-eval`）通过，但 Worker 本来未收到 CSP；同一严格响应下 genuine Worker init FAIL，task-22 定因固定 wasm-bindgen `new Function("return 0")`，非猜测 `return this`。准备固定版本静态兼容，不放宽 CSP。task-21 确认冻结 SiYuan 无现成资产 base 配置，`/stage/build/...` 不是反代前缀；建议只加可信 HTML `<head>` 同源资源前缀（静态 `meta`、缺省根路径、非法拒绝、不猜测），待确认新增运维契约。不据此承诺整站 API/WS 反代或签收 E1-04。
- Worker CSP 定点修复及[新候选复验](evidence/E1-04/worker-strict-csp-packaged.json)：运行时记录了 `return 0`、`return true`、`path→path` 及两个延迟保护性 throw；另外真实复现浏览器已有 fetcher 却无条件构造 Node import。Worker Vite 仅变换 5 个固定 SDK 模块，转换目标缺失/术语漂移/输出 AST 有直接 Function/eval 会 fail build；无未知描述符降级，不放宽 CSP，不改锁定的 WASM/字体或全局依赖。真实 Chrome 在实际 Worker 响应也严格时 7→8 SVG，另做 eval canary 得 EvalError。最终 ZIP `cc8e09c8…` 的原版 Electron 重建/换池和 patched Web registry/preset 同产物通过。完整 1662/1662（零跳过），4 个专门防漂移用例通过；隔离重建入口/Worker/81 个 ZIP 内容相同，但 ZIP 外层 80 项时间戳不同，不报整包确定性。反代前缀尚待之前问的运维契约与证据；当前仍 7/43。
- 用户在显式确认框批准同源资源前缀；[部署说明](../compatibility/plugin-asset-prefix.md)限定仅可信 HTML head 的单个 meta、原点绝对 URL、不读正文/`<base>`、错误不回根路由、元数据拒绝重定向；CJS 及 API/WS 保持原生。Node24 以下复验将绑定最终候选。task-23 默认夹具已使真实 Worker 响应携严格 CSP，31 定向、1663 全量通过，Chrome 仅读响应不注入策略；首跑仅 Chrome 超过退出预算的失败已保留，修正清理后实际通过。
- [真实 180s 冷启动门禁](evidence/E1-04/cold-initialization-timeout.json)通过独立复核：隔离 stock 真正收到 331,992 字节首字体，暂扣交付；35/90/150s Native KaTeX 可见且未发 compile；180,013ms AbortSignal 与真实 Worker terminate，单次新代重试出现 67×9。迟到旧字节体真实释放后无额外初始化/回写；锁定 25 种文件共 26 请求，另有精确 CDP、内核和 Safe Quit。此为故障注入，不等于外网带宽或用户输入延迟。c7e8a08c… 初版也重复 180s/30s/400 与严格浏览器；独立检查发现相对路径可被外域 `<base>` 改写，已修为显式当前 origin，保留较早证据不挪用。反代首次启动的两个基础设施错误均留痕（Windows Node shim PID 与严格 HTTP Host 检查），仅改夹具不改冻结宿主。
- **E1-04 总项独立签收，8/43。** [最终门禁与复核](evidence/E1-04/final-asset-prefix-and-worker-gates.json)绑定 ZIP `9f13b9e0…`，入口 `a93f14fd…`，Worker `c2698287…`。真实反代累计 28 个原生浏览器资产 200（Worker+23 字体+2 WASM+两份字体 JSON），5 个非浏览器根别名探针硬 404，无实际浏览器根 Typst 资源访问；原始 CJS API 200、WebSocket 101、渲染 29×11 与 KaTeX 原生回退，存储不变。严格 Chrome 串行实测 PASS，保留较早 CDP 启动失败；stock 实测 30,001/180,008ms，400 轮换池故障恢复。Node24 全量 1668/1668 无跳过，严格类型、离线构建、ABI、本地发布检查均 exit 0。E1-05 task-25 已开启；旧单目标诊断探针走固定 9222/6810，后续不将其用于既有真实宿主，沿用专属隔离运行器。全树 diff whitespace 检查另报既有 [plugin.json](../../plugin.json) 的 CRLF；本轮范围 diff 检查通过，未改该文件。
- **E1-05 真实警告根因已定位，未签收。** [记录](evidence/E1-05/sdk-drops-success-warnings.json)：固定 Typst 0.13.1 对实际公式生成未知字体警告，同时产出有效一页 SVG；Node24/26 未改二进制交叉复现，JS/WASM 返回只有 `result`。对应源码在 `get_artifact` 明示忽略 warning，宏仅取 `output`。用户批准先核对上游最新正式/预发布行为，必要时对固定版本补丁；未更换资产。新增 compile/render/query 可控拒绝时源/VFS/会话清理与下一任务恢复的测试，Worker 运行时 Node24 **58/58**。该受控三分支非真实警告替代证据。
- [上游及相近版本实测](evidence/E1-05/upstream-warning-compatibility.json)：0.7.0、0.8.0-rc4、0.6.1-rc4/rc5 的直接 compile 都仍丢 warning，新 same-world API 可分步得到 warning+SVG，但直接替换会让字符串 PDF 请求静默变 vector，原 query 路径失败；ABI 和许可输入也不同。选择用户授权的 [固定 rc3 最小源码补丁](../../patches/typst-ts-web-compiler-0.6.1-rc3-success-warnings.patch)，一次编译复用 warning 转换，已在 pinned Git 源 `git apply --check`，未更新产物。Rust 1.88.0 + wasm32、bindgen 0.2.100、Binaryen 123 工具已校验到隔离目录；隔离构建委派的启动准备调用被 harness 复核拒绝，没有编译结果。服务层/显示层已接线，warning 与当前 SVG 同时显示并按真实用户相对范围呈现，不走只缓存 SVG 的捷径；仍需要绑定新 WASM 与两真实宿主后签收，E1-05 未签。最终 Node24 实测 **1678/1678** 无失败无跳过；严格 TypeScript 通过。该回归使用现有锁资产与真实编译器负对照，故只有受控成功诊断走 UI，未把模拟结果报成真引擎 warning 已验收。
- 后续轮次发现 Linux `/tmp` 及前一次任务进程记录均已丢失，保留磁盘中的压缩对应源、补丁、旧引擎负对照和具名证据，不宣称原临时路径仍可读。构建工具用官方固定校验重新落到工作区 `tmp`；隔离重建的命令日志直接持久化到工作区，产物用锁版 Node 24 验证后才考虑替换。发布候选保持原样。
- **E1-05 独立签收，累计 9/43。** 固定 rc3 [离线真实重建](evidence/E1-05/pinned-warning-wasm-rebuild.json)，保留 `6:18–6:43` 的引擎 warning 与 SVG 同次返回；生成闭包 import 唯一变化 `794→796`，双向混装拒绝，Bun 冻结依赖补丁只改该行，无迁移引擎。早期隔离镜像 gate 失败是测试期待 `math` 而实际旧协议 `document`，保留原证据并修正夹具后严格通过。缺失/损坏编译器从校验过的本地 vendor 恢复，无旧 CDN 路径；离线不写。最终 [5cd575bc… 同 ZIP](evidence/E1-05/final-staged-compiler-and-diagnostics.json) 原生 Web 模块 Worker warning+SVG/Unicode 错误行列/纯文本/last-good/复编及存储不变，strict Chrome 与 stock Linux Electron 生命周期通过；根重建 82/82 成员字节相同，提升确切独立签收 ZIP，旧 ZIP 和 dist 归档。全量 **1679/1679**，严格类型、离线构建、ABI、本地发布检查通过。对应源码补充及许可证头核验均本地，仅描述这些实测，不宣称公开源、OBL-14/15、R6 或跨端全量完成。E1-06 task-27 开启。
- **E1-06 有实测进展，仍未签。** 真实旧 `0.1.0` ZIP 在冻结 Web 用当时支持的 `\t{…}` 传入同一底层 Riemann/Lebesgue 源，`viewBox 0 0 210 13` 的 SVG 实际上裁切顶部 3.12 CSS px；不能证明用户截图使用同一发布包，旧无前缀原样对照仍由 KaTeX 处理。当前 stock 实测兼见 `62px !important` 覆盖插件紧凑样式，限定提高 measured SVG 的 min-height 优先级后，同一 native Riemann 块从 70px 降至 36.94px，SVG ink 包含、正常双层 padding、raw 仍 70px。[原生几何](evidence/E1-06/stock-native-height.json)。
- 冻结 Web 真实日志点证实：同节点 tab-B 原生 frame 重置在 switch 事件前清空 SVG，却保留认领；只重放当前根内已完成、缺输出的本插件认领，不重放临近页签、活请求或旧 signal。另修正仅导出 `ProtyleMethod` 的宿主切模式/停用回落。组合 `588fb6fe…` 在原生 patched Web 的行内、块、普通表格、浮窗、同节点重返、双向模式和停启通过；原生 Export Preview 仍仅 KaTeX，整体脚本保留退出 1，未改冻结宿主。[前后证据](evidence/E1-06/native-before-and-adapter-fix.json)。原版 stock 独立运行验证真 Worker 迟到回复不会回写、两次终止、观察器/监听器回收和文档存储不变。Node24 **1682/1682** 无跳过。下一步 stock 浮窗、进程重启恢复的页签矩阵，以及固定边界和独立审查；未提升根 ZIP、未发布。
- **E1-06 最终独立签收，累计 10/43。** [最终 a044519e… 同包原生证据](evidence/E1-06/final-native-surface-and-dispose-gates.json)：stock 真实浮窗、退出后新进程恢复 A/B 两 Tab（B 页头已恢复、点击才挂载）与表格，几何 36.94px/无裁切且 raw 仍 70px；patched 原生页签恢复、同页 Web Export Preview 真实 registry claim 与同节点 Typst↔KaTeX；两侧 Worker 真回复延迟并在停用/新实例重放均不写回，纯 KaTeX 0 核心请求和 Worker，文档不改。原版第一次正式重启候选只恢复浮窗后聚焦块而非 B 全文；探针先通过原生 Escape 关闭浮窗才打开 B 完整文档，复验通过。Web 前案非零与 70px 基线均保留。独立复核关注 preview 明确上下文、当前 root、助手排除、提交围栏与不露编辑入口。**1686/1686** 零跳过、严格类型与 CSP 通过，根离线重建与签收 ZIP 82/82 成员相同，已归档 E1-05 本地包与 dist 并提升确切候选。预览关闭即刻回收、跨窗口 PDF、全端与 release 义务不是本次结论。E1-07 task-31 开启，冻结宿主与真实数据未改。
- **E1-07 离线工件核心已通过真实浏览器，任务仍未签。** [样本证据](evidence/E1-07/offline-export-core-r161.json)：同一不可变快照组装便携 HTML 与紧凑 ZIP，建立完整键去重/LRU、进度与取消、失败帐；原始预览 HTML 走 inert 允许列表，只读验整源和档位快照，附件限同源工作区显式 raster，MathML 和 SVG 安全输出。私有无外网 namespace 内，Chrome `file:` 真实打开，128 个重复 SVG、1 条 MathML 与 1 个 PNG 在两份像素逐字节一致，2 条测试故障均见占位与清单；ZIP 26,071 B vs HTML 302,089 B（少 91.37%）。样本 SVG/MathML 已知构造，不是原生 Typst/KaTeX 编译回归。全量 1712/1712 零跳过，严格类型通过。下一步按现有文档图标入口与编译调度接入冻结真实 Doc/宏/资源快照，并对原版/补丁各跑实际菜单导出；无宿主更改/发布。
- 独立核心审查后的[最终复验](evidence/E1-07/offline-export-review-fixes-r161.json)修正 24 MiB 总读取与尝试限额（包括失败项）、大图预检/解码、同路径附件变化 SHA 重读拒出包、漏源公式计数、CRC/Blob 后取消围栏。真实 Chrome 又证 file: 离线像素同一、PNG/JPEG/WebP、暂存附件同长度篡改时整个产物拒返回；最终 **1714/1714**、严格类型与 diff 检查通过。同步 CRC 步内 UI 不可抢占，已证出包前响应排队取消；冷暖报表差异不宣称 ZIP 整体跨冷热确定。根 `a044519e…` 验收包不动，生产入口未接。
- **E1-07 独立签收，累计 11/43。** [失败隔离](evidence/E1-07/native-export-intermediate-r162.json)先用两端真实输入证明 Go 属性乱序和二次消毒的同一可信样式误判；修复后，最终候选 `7950af05…` 同一 ZIP 通过两宿主实际菜单/下载、冻结的文档和授权依赖、严格 CSP、断网浏览器两格式的原始 SVG/渲染像素。原版 38/39；冻结 Web 3002/3003，101 个实际 Typst 上下文，唯一预期失败可见；同源行内/块不误复用，冷/暖/仅改一个位置后新渲染 102/0/1，ZIP 小 94.28%。[最终门禁](evidence/E1-07/final-native-document-export-gates.json)绑定 1718/1718、严格类型、82/82 包成员载荷（ZIP 时间戳不字节重现）、两端进程清理与独立 PASS；备份 E1-06 根工件后仅本地提升。原生 PDF/移动/独立窗和公共发布均未变；下一项 E1-08 task-37。
- **E1-08 r163：P0 真实门禁有实质进展，未签，累计仍 11/43。** [精确根包 7950af05… 回读](evidence/E1-08/scoped-p0-progress-r163.json)：只回环的 Chrome 装真实打包入口与 Worker，5 个新 profile 各实际处理 3,200 个唯一合法行内/块公式加 1 个可定位错误，独立核 Worker 输入与渲染后的几何/内部引用；每轮 9 代 Worker 按 400 次轮换，所有 25 个锁定资产各传一次，20.17–24.60 s 不是原生编辑延迟。stock 3.8.12 真正两 X11 窗口、各自 Worker，同文双向/异文隔离、延迟回包、原生禁用和关闭各自通过。冻结 3.8.10 Web 双原生页签、24 组冷热顺序、资源作用域、诊断和导出 aging 通过。历史脚本 SHA 指向各次生成时的脚本；随后 Web runner 增加独立全量导出开关，未改产品包。
- [后续原生 full-note 与生命周期证据](evidence/E1-08/native-and-lifecycle-r163.json)：冻结 Web 编辑器尚未挂载任何公式节点时，实际完整笔记紧凑导出核出 1,600 行内+1,600 块 SVG、1 个可见预期失败、真实 Worker/下载和存储不变；初始严格控制区 4 个 Typst 认领、0 个 KaTeX 核心请求或执行。100 轮 VM 入口/1,000 次调度验证订阅、定时器、任务归零，不能等同 100 原生窗口。新增锁定 P0 流程、本地断网实跑 1719/1719、类型/ABI/编译渲染/包校验通过；真实 Worker query 另证，GitHub Actions 未触发。中英 README 更新为实测边界，预备 ZIP `0e12a5c4…` 仅改两个文档载荷，已严格 CSP 重跑但尚未提升，下一轮对齐最终包与独立签收。无公开发布。
- **E1-08 完成，累计 12/43。** [最终 P0 门禁](evidence/E1-08/final-p0-gates.json)以中英 README 已订正的精确 H `0e12a5c4…` 重跑五轮真实 3200、严格 CSP、原版 Linux 双 X11 窗与冷控制、冻结 Web 六个原生项（双页签和 24 顺序、完整笔记 3200+1、诊断、aging、表面/卸载、预设）。原版实际服务两份新版 README 的摘要与 H 相符。两端偶发的夹具启动/合成变更未 dispatch 已保留；新独占 rerun/原生 Follow 明确触发通过，不宣称宿主 Close 会调用插件 JS unload。新版 P0 1720/1720 零跳过、真实 ABI/编译、82/82 载荷重建，VM 与真实 Worker/宿主范围分开。独立复核 PASS 后备份并仅本地提升。未触发 GitHub Actions、未发布；无 G/H 对照吞吐结论。E2-01 task-43 开始。
- **E2-01 初始修复已回归，未签。** [前后证据](evidence/E2-01/verified-writeback-before-native-r164.json)复现块覆盖在内核 `code:-1` 或 `code:0` 却不落盘时仍错误写 DOM，及两个视图同读 Follow 后各写一档导致双真属性。复用内核读前/写后校验、一次请求同时清除对立属性与设置目标，失效/只读/换块不写，确认后才镜像同窗口当前块，ADR-B 不接受行内覆盖。1726/1726 零跳过、严格类型、离线构建/ABI；独立暂存 `9feb5b55…` 未提升，真菜单与跨视图仍需实测，根 H 不变。
- **E2-01 最终独立签收，累计 13/43。** [精确 E 门禁](evidence/E2-01/final-native-document-mode-gates.json)：原版 3.8.12 真双窗 14 次原生写、7/7 同文 peer 仅权威读取、异文 0 次；冻结 3.8.10 Web 真原生 17 路/12 个 get/set/get + 真同文 split，显式 `\t`/`\traw`、旧标记与原生 KaTeX 还原。两宿主在 Typst 文档真关闭再打开，已持久化的 KaTeX 块可见且不产生写；stock 686×24 不透明公式墨迹，两端仅合成笔记，存储回归与退出清理通过。实际 A/B 采集保留。D/E 回归证实写前失效不提交、已确认写传播给存活同文 pane、延迟确认期间最后 pane 临时消失也保留 peer 失效并权威读回（异步故障注入在 VM）。严格 CSP 通过、离线 P0 1733/1733/0 skip、82/82 payload，精确 ZIP `930a54f0…` 仅本地提升并有前包回滚。行内独立覆盖、不同 profile 同步、移动端、原生 PDF/打印未签；未触发远程 CI/公开发布。开始 E2-02 task-46。
- **E2-02 未签，累计仍 13/43。** [精确原生基线与草稿 B](evidence/E2-02/native-baseline-and-safe-draft-r167.json)：冻结 Web 3.8.10 对旧根跑真原生入口、预览、复制、取消、确认、冲突及真实文档撤销/重做，13/22，旧块保存丢自定义属性，块/行内都没有文档历史；真实段落撤销/重做正控成立。真实 `\t` 包装旧预览多画，`\traw` 直接诊断失败。新 B `0390ba80…` 只暂存，`\t` 与裸公式同几何/形状、raw 两实际墨迹、复制/取消、禁误保存与外写保留共 20/20；1738/1738 及 82/82 载荷复建。独立源码复核确认 `updateBlock` 无条件版本、`Protyle.transaction` 虽能送历史但没有条件写和提交确认；按计划不把两次读取包装为 CAS。待确认 [in-place 宿主接口提案](FORMULA_EDIT_TRANSACTION_CONTRACT.md)，草稿或 UI 历史都不替代原生保存、条件冲突与文档 undo 验收。未改已验 E2-01 根包或冻结宿主，未发布。
- **E2-02 r168：双宿主草稿子范围独立 PASS，父任务未签。** [同一 B 证据](evidence/E2-02/dual-host-draft-gate-r168.json)绑定 stock Electron 3.8.12 原生块菜单/行内双击、同包装对照几何、raw 墨迹 47×19 与 29×13、原生剪贴板两次回读、Esc/点击取消、合成存储不变与 Safe Quit；Web 20/20 仍只计草稿、宿主开文档迁移调用不是草稿写，受控外写未遭覆盖。新增拒绝剪贴板后保留选区、迟到错误和 Unicode raw 定位 VM 回归；离线 P0 1742/1742、82/82 载荷和精确 B 严格 CSP。本地根不变。另 [固定 Lute 纯 AST](evidence/E2-02/isolated-formula-ast-r168.json)以断网 Go 1.26.10 race/coverage 重跑 5 主测试+37 子测试，84.8%；三种持久节点编码只改目标字段，保留同块 ID/IAL/兄弟/正文和字节稳定重读。仅隔离可行性，无内核写、无文档版本 CAS、无原生历史。待确认宿主新接口，累计 13/43。
- **E2-02 r169：只读 BlockDOM 定位完成隔离验证，父任务未签。** [定位证据](evidence/E2-02/readonly-blockdom-witness-r169.json)绑定固定 Lute Go 合成 9 案/10 目标和实际冻结 Web 原生 `getDoc`、对应同一 `.sy` AST、已绘制 DOM。隔离 Chromium 回放 37/37：真实两块目标路径为空，混排同源两条定位 `[3]`/`[7]`；改动周围正文、样式/链接、相同源插入拒绝；只剔除已知公式节点内部渲染装饰，不全局删不可见字符。Lute trim、引号/实体一次解析后无法与 AST 原字节相同的三个样例拒绝；模板中资源探针不发网络请求。两合成文档未变，未写产品/API，未等同活跃编辑租约、原子保存或原生撤销。另清点 U-07 历史半句已订正；U-05 八个日志复制归档并核 8/8，原件保留，未擅自删。
- **r170：E2-02 宿主接口仍待确认，累计 13/43；并行完成许可告知、R4 用例索引和 R5 本地基线回读。** [本地许可证据](evidence/E0-04/r170-local-source-notices.json)将五个 MPL-2.0 crate 固定到确切版本分发源码；自动测试和候选 ZIP 都核对完整告知及随附正文，本地离线 1743/1743、0 skip。只改未提升候选中的发布说明载荷，未测公开 URL 可用性，不关闭 OBL-14/15。[R4 索引](../../tmp/r4-callsite-r170/matrix.json)在两份固定源码上枚举 33 个 mathRender、44 个 processRender、回调和生成脚本，完整 93 行独立逐字节复算；首次只读顺序、跨文档嵌入、Lite owner IAL 的具体源缺口待实机，未据此把 R4 当实现。[R5 回读](R5-PATCH-BASELINE-20261129.md)绑定外部本地 `1abf72c…/p8`、既有双镜像证据与实际工作流；Windows 不含 registry、七份转换补丁仍 WIP，不沿用旧平台工作流命名。外部已有改动保留，未重新验证线上部署、未发布或推送，根 `930a54f0…` 不变。
- **r171：真实冻结 Web 复现 R4 跨文档嵌入来源错误；新增本地对应源码核验。** [反例](evidence/R4-20261117/native-query-embed-counterexample-r171.json)用精确根包与原生 query，三条源 wrapper 正确而三个被动 registry 上下文取外层 C；A 的 `a+13` 直开 Typst，嵌入改成 KaTeX；明确 raw 43×17 正对照保真，三个合成 `.sy` 相同，无草稿及浏览器持久写。该冻结链路有缺陷，不推断 p8。对修复，不能只换 rootID：宿主查询返回块 IAL 而非源根文档 IAL；插件对空快照仍走父 DOM，需另外验证来源缺失/无覆盖与异步失效。另 [本地配对门禁](evidence/E0-04/r171-local-source-offer-pair.json)核两个 WASM、嵌套归档、原 GPL 断字、139 个 MPL 源文件和 CSL，三个负对照拒绝。无公开上传，无 R4 或 E2-02 签收，13/43。
- **r172：隔离修复 R4 原生查询嵌入来源。** [联合 B 门禁](evidence/R4-20261117/native-query-embed-combined-b-r172.json)在同一冻结内核加私有构建上从来源根读取自定义属性（A/B 各 1，外层 0），三条 registry context 均正确 rootID/preview/IAL；A 保持 Typst、B 保持 KaTeX、显式 raw 仍 43×17。原 `.sy` 与已签根二进制不变，隔离清理通过。插件避免继承外层模式、作用域和观察者重渲染，并保护重定位后的晚结果。进一步发现外层 Typst 样式可把正确 KaTeX 画成透明；候选 C 只改两处遮罩规则，已用[确切 B/C CSS 的 Chromium 对照](../../tmp/e108-ci-r172-embed-c/css-mask-chromium.json)证明块与行内从 alpha 0 变为可见，而普通遮罩行为保留。插件本地 P0 1744/1744、0 skip。[反向原生门禁](evidence/R4-20261117/native-query-embed-visibility-r172.json)B 11/12，仅 KaTeX 透明失败；C 12/12，对照三个可见字形恢复不透明，四份原 `.sy` 不变。宿主最终源补丁比已跑 JS 多一个错误记录，未混同证据。未提升候选、未改外部仓与真实宿主，R4 其它表面及 E2-02 仍开。
- **r173：插件修复首次只读打开后误加光标字符；宿主首个上下文仍需修。** [精确根反例与固定源对照](evidence/R4-20261117/native-readonly-first-open-counterexample-r173.json)：两个来源的原生 registry 先报 editable，持久 IAL 已是只读，渲染结束 Typst 内部有一个 U+FEFF。两固定副本里的实际 setHTML 晚期策略分别跑 1024 组合；没有拿纯模型当作权限或模式实机验证。候选插件在渲染结束读真实编辑状态，[同一原生 gate](evidence/R4-20261117/native-readonly-caret-guard-r173.json)只读 Typst/KaTeX 均 0、可编辑均 1，原始 prose/两份 `.sy` 及真实绘制保真；P0 1748/1748，精确 ZIP 严格 Worker CSP。未动根包或冻结宿主，未签 R4/未发布，13/43。
- **r174：合并两项 R4 app-only 修复在同一新构建上实机通过。** [精确组合证据](evidence/R4-20261117/combined-native-readonly-and-embed-r174.json)绑定合并源码、原内核、新宿主 12/12 伺服字节和同一 747bc046… 插件。首次只读抢先给正确 `editor-readonly/readonly`，只读两引擎 0/0、可编辑 1/1，7/7；两个外层档位的嵌入 12/12，各批只读来源文档各一次、不读外层，KaTeX 实际不透明、raw 43×17。六份 `.sy` 未变，未提升。隔离宿主 48 通过、2 个已有浏览器专用项未执行，不计入实机测试。另[普通 Lite 来源补丁](evidence/R4-20261117/lite-editor-owner-source-r174.json)保持三处首挂回调顺序，匹配活文档才读取其属性，未知/投影/回收根不借用外层；离线 5/5、两源树 dry apply，尚未原生构建。总进度 13/43；E2-02 条件保存接口待确认。
- **r175：原生 Lite 三处反例；R5 在精确 v3.8.12 上推进补丁重基线。** [Lite 反例](evidence/R4-20261117/native-lite-owner-counterexample-r175.json)绑定旧 r174 精确宿主与可信点击：首页富标题、富表格、普通属性视图均缺所有者属性，Typst 源误走 KaTeX（表格实际 alpha 0）；B 仍可见且表格纯公式未出现新 registry trace；三个显式 raw 对照 43×17/47×19/53×21。两笔记两 AV 字节不动。新 Lite 补丁私有应用被工具拒绝，未重试、未出现 r175 构建。[v3.8.12 重基线](evidence/R4-20261117/v3812-p8-wip-rebase-r175.json)从公开提交 c901a603… 归档抽取 99 个补丁前像，用本地 1abf72c… 精确工作流顺序应用 p8 7/7。WIP 保留 tagDatesReplay 原字段，只增原有 math 事务内容；22 个语言各加既有六键、原值不变，WIP 顺序 6/7。最后表面补丁在 PDF bake 签名与清理钩子两处待语义合并。未编译内核/实测该新组合，外部仓两原脏文件及根包保留，无发布，仍 13/43。
- **r176：精确 v3.8.12 源码合并 14/14。** [全 app 重放与 97/97 前端](evidence/R4-20261117/v3812-combined-source-and-focused-r176.json)验证 p8 与 WIP 的七加七，在保留无标题 PDF 文档属性及移动/预取/AV 原清理的同时引入逐公式恢复、统计和受限 abort；[锁定 Go 纯规划器](evidence/R4-20261117/v3812-wip-planner-race-r176.json)17 主 + 115 子 race 通过，91.1%。组合未实机，13/43。
- **r177：控制面与原版回归。** 发布策略仅把验收数从 4 同步到真实 13，由测试对照 43 个唯一父任务行；真实审批和 Trusted Publisher 不更改，OBL-14/15 均开。[发布本地验证](evidence/E0-04/r177-publication-ledger-sync.json)63/63 和 P0 1748/1748，无跳过；候选与精确实机包 82 个成员字节一致（容器元数据可不同）。[源码检查点](../../tmp/r177-publication-ledger/source-checkpoint.json)回读 723/723，不包括真实数据/凭据/运行产物。[当前暂存包的 stock 兼容](evidence/E2-02/stock-current-candidate-draft-r177.json)通过真原版块/行内草稿与无 registry 被动证明；原生剪贴板、取消、两原文件精确保留，未测试保存或撤销，未替换根部。
- **r178：实际补齐 R5 测试夹具与 E2-03 草稿键盘缺口。** [R5 精确重放](evidence/R4-20261117/v3812-api-fixture-rebased-r178.json)只换一份 WIP API 补丁：新 BootStageNone 保持其余 13 份和生产代码，全 2950 准确输入测试前后不变，无 Go overlay、API 4/4。此前 r177 的 API 编译失败留存。[草稿候选](evidence/E2-03/draft-interaction-p0-r178.json)将 IME 暂态与草稿提交分开、双向跳到配对括号、可定位诊断使用原生键盘按钮且过期不能抢焦；定向 68 通过，P0 1751/1751，无跳过。纯草稿、根包没动；原生候选证据和完整高亮不从单测推断，E2-02 条件保存未接入。
- **r179：草稿高亮真实着色与滚动。** [最终原版 Electron 证据](evidence/E2-03/stock-draft-syntax-highlight-r179.json)：方言词法做纯文字镜像，保留 textarea 为唯一输入面；截图实像素验证两类字色、字面 HTML 不执行、CJK 和末尾空行完整。B 横向范围多 8px，C 以原生 scrollWidth 和内边距修正，实机双轴 2410×450、一致到最右 1398；16,477 字符可回退，浏览器模拟组合隐藏并恢复着色。两份 `.sy` 保持原字节、无写入，退出清理完成。P0 1754/1754、严格 CSP；未提升或发布，仍 13/43。
- **r180：同 C 包补丁 Web 草稿复验；补全禁止误替换。** [双宿主绑定证据](evidence/E2-03/dual-host-draft-highlight-r180.json)在冻结 Windows Web 追加 2410×450 双轴、真实像素两种颜色、浏览器临时输入复原单次编译、诊断原生键盘选中 [7,34]，两笔记不写；不称 Windows OS 输入法通过。[E2-04 补全候选](evidence/E2-04/draft-completion-lease-p0-r180.json)支持中文前缀、显式 Typst 方言、大小写排序和只读知识库接口；旧候选、移动选区、字符串/注释/半个标识符均拒绝替换，补全可单步草稿撤销。定向 36、P0 1760/1760、严格 Worker 通过；未提升，当前仍 13/43。
- **r181：E2-04 双宿主与 E2-05 参数化片段。** [同包补全](evidence/E2-04/dual-host-draft-completion-r181.json)追加 Windows 冻结 Web 真双入口；中文候选与精确 caret、移动后保留原文、Tab 自然切焦、无写入。另实现 [片段尺寸、占位符导航、嵌套历史](evidence/E2-05/draft-parameterized-snippets-r181.json)：任一修改超出当前槽的确定前后文，即不保留旧偏移；最后一槽退出而非循环拦 Tab；当前槽中插入子片段可通过快照撤回与重做。旧 cases 的 `v1` 实编译失败，新组源可编；矩阵 3×3/1×4、分段三支、对齐式、向量 5/5 真向量，P0 1766/1766 和严格 CSP。仅草稿、未提升也未写生产宿主，仍 13/43。
- **r182：Windows Web 矩阵回归和原版片段偏好保存。** [精确 r181 双宿主](evidence/E2-05/dual-host-matrix-and-nested-r182.json)新增补丁 Windows Web 的实际 SELECT、9/6 槽、真实 Worker、嵌套草稿历史和最终 Tab 放行。当前 [原版 B 精确偏好](evidence/E2-05/stock-snippet-preferences-r182.json)把分类作为文字、仅接受局部 Alt+1..9/关闭；重复配置零写，唯一显式私有偏好 PUT，并绑定保存后与重开两个实际 GET/磁盘同字节。两份笔记与另一个私有设置文件不变。过期/未知格式拒绝覆盖，回读不冒充原子 CAS；P0 1771/1771、strict Worker。未启动产品、未提升发布，仍 13/43。
- **r183：同包双宿主片段偏好；实现单公式 PNG 选项。** [原版 Linux 与冻结 Windows Web](evidence/E2-05/dual-host-snippet-preferences-r183.json)在同一 B 上分别证实冲突零写、唯一明确的设置写和两个相同回读；结果设置字节完全一致，合成笔记未动。[E2-06 B](evidence/E2-06/png-options-p0-r183.json)增加 1–4×、透明/白/主题、在可信点击上下文启动 PNG 剪贴板、限制 canvas 内存，经确切上传收据和活目标检查后才请求插图。P0 1775/1775、严格 Worker。原生 PNG 驱动操作被宿主拒绝，未绕过，未执行该原生门；不得把严格 Worker 冒充PNG 下载或插入。根包未动，13/43。
- **r184：修复全局预设保存与缺字索引并发。** [确切候选 C](evidence/E3-01/global-preset-persistence-r184.json)证明新读合并保留后来变更的作用域，拒绝冲突全局与无法无损迁移的结构；宿主不确认/读回不符不切换渲染。确认未修改设置不写盘，失败提示可见，清空后可继续保存。可控延迟证实并发缺字检查等待同一请求；P0 1781/1781、严格 Worker、锁定 Typst 四个领域例和坏 preamble 定位。没有新的原生设置写入证据，未提升，13/43。
- **r185：作用域预设编辑候选。** [精确候选 B](evidence/E3-01/scoped-preset-editor-r185.json)接入单公式块上下文菜单，固定目标而不收用户输入的 ID；没有可信笔记本归属便去掉该选项；仅所选目标变更，清空草稿不写、再次显式保存才重置并继承。同作用域过期拒绝覆盖，其他新层保留；真实存储适配需要确认与回读，模拟宿主已验证。P0 1785/1785、严格 Worker、277 项针对性及五条锁定编译通过。[双原生宿主步骤](evidence/E3-01/SCOPED_HOST_GATE.md)未执行，Processor 未完成；没有签收、发布或根包替换。
- **r186：间接预设宏与编译定位。** [准确的红/绿证据](evidence/E3-01/transitive-macros-r186.json)：原先只从正文和 Preamble 取直接引用，三种路径分别出现 `unknown variable: Middle`；现在同一依赖闭包用于宏注入和渲染键，按依赖在前输出，改无关宏不影响输入/缓存。生成宏行与各预设层的错误位置分别定位，真实引擎复测 10/10，聚焦测试 314/314，P0 1788/1788、严格 Worker。没有用引擎门禁替代真实宿主验收，Processor 仍未实现；根包未动，13/43。
- **r188：命名 Typst 公式处理器。** [精确候选](evidence/E3-01/typst-processor-r188.json)接入全局/目标作用域、v4 与缓存键。真实编译通过普通块、行内（21.38pt）及 raw 方程的一次调用；普通 raw 文本零调用，用引擎 metadata 判定而非向量字节相等。非函数失败明确。P0 1790/1790 和严格 Worker；task-79 原生运行未启动、无原生结论，未替换、未发版。
- **r189：E3-02 单公式双向转换预览。** [安全候选](evidence/E3-02/bidirectional-preview-r189.json)隔离原有跨视图整块非条件写入路径；当前公式显式选择方向，原文与转换候选对照，损失项不默认勾选，显式 Typst/raw 错误方向拒绝，原视图来源变化拒绝复制。模拟宿主只读/剪贴板，真实 Typst 转换编译 22 条，P0 1791/1791、严格 Worker；原生菜单/剪贴板和确认后原子替换未验。根包未动、未发布，13/43。
- **r207–r208：E3-05 字体导入加固；E3-04 双宿主绑定同一工件。** [字体导入](evidence/E3-05/verified-font-import-r207.json)改为读取前预算预检、整批确认后一次落盘、家族名取自字体元数据、运行中字体集合与待重载列表分离；23 份真字体与锁定 WASM 混排 `A酉阈`+数学通过，P0 1836/1836。[设置写入](evidence/E3-05/verified-font-import-r207.json)同时改为权威读合并：读不可确认、内核不确认或回读不符都不覆盖原文件、不切换档位；字体栈保存后已显示公式按新栈重编译（P0 1838/1838）。**E3-04**：用户授权直接在 NTFS 宿主运行冻结补丁 Web，[Windows 3.8.10 实机](evidence/E3-04/windows-web-install-scoped-worker-r208.json)完成错误零写、单次确认安装、第二 profile 冷启、A 51×9 SVG / B 缺包、两真实 Worker、浏览器零外网、零残留；[原版 Linux 3.8.12](evidence/E3-04/stock-linux-r208-same-artifact.json)用同一 r208 包复跑通过。[双宿主同包门禁](evidence/E3-04/dual-host-same-artifact-r208.json)另附严格 CSP；卸载 UI、真实 Universe 宿主内运行与独立复核仍未完成，根包未动、未发布。
- **r203–r206：E3-04 已打通原版 Linux，父任务未签。** [真实 Universe](evidence/E3-04/official-universe-and-host-asset-r203.json)实测 CeTZ 0.3.4 传输，修复官方归档 LICENSE 和多行清单；固定 WASM 离线 CeTZ+Oxifmt 出 1056 B，有缺依赖时明确诊断。[首装失败](evidence/E3-04/stock-first-install-negative-r204.json)暴露宿主 SDK 缓存回退误判，改为[启动权威读取](evidence/E3-04/first-install-authoritative-read-r205.json)并加入离线解决指引；P0 1832/1832，真实严格 CSP Chromium 三个作用域输出 14/28/缺包。[原版 Linux 全验](evidence/E3-04/stock-cold-restart-scoped-worker-r206.json)绑定同一 r205 ZIP，错误摘要/身份均零写、有效安装单写+新鲜回读，Safe Quit 后冷启仍读同一字节，A/B 同源码实际 51×9 SVG/缺包，各自真实 Worker，零外网请求且合成笔记无变化。当时 Windows 补丁宿主尚未运行；任务总数仍 13/43。根包不动，未发布。

### 2026-12-09 公式编辑体验：行内诊断、（#）符号建式与回退、缩进/对齐线、有界历史记录

- 行内公式的编译警告/错误改为 shadow root 内的行内标记（完整诊断保留在 title/aria-label），修复块级诊断把行内公式撑成整行：Chrome 158 无头探针从 3 行/740px 降到 1 行/92.2px；块级面板行为不变。
- 新增 `features/editor-input`：正文里连续输入 `$$`/`￥￥` 借用宿主 `toolbar.setInlineMark` 建行内公式；空公式内 Backspace/Ctrl+Z（以及紧贴公式后的 Backspace）优先走宿主 undo 恢复原符号，只有空行内公式才有 DOM 兜底；无宿主 API 时零 DOM 改动。设置项 `editor.autoInlineMath` / `editor.restoreSymbols` 可关。
- 新增 `features/editor-indent`：原生公式面板 Tab/Shift+Tab 支持制表符或 2–8 空格、多行选区缩进/反缩进；两处编辑界面的缩进对齐线用 DOM Range 量字符矩形定位，Chrome 探针 41/41（dx=0.000），关闭时不渲染。设置项 `editor.indentMode` / `indentWidth` / `indentGuides`。
- 新增 `features/formula-history` 与 `features/settings/history-settings.ts`：按可配置间隔捕获检查点（源+冻结上下文），分片存储带 MAGIC/版本/长度/SHA-256 与 gzip，上限 64 KiB 索引、768 KiB/文档、1 MiB base64、16 MiB 总量、100 文档、4 MiB 解压/2048 条；按条数/天数/文档字节/总量/文档数五维裁剪，索引最后写、失败不半写；公式编辑器右上角可查看/复制/二次确认恢复，设置里按文档浏览/清空。恢复为读—改—写—读回校验，非原子 CAS。
- 防御性修复：`render-preview` 只把 `clearRenderPreview` 自己的移除登记为自有 mutation，宿主重建移除容器不再被观察器吞掉；已认领但输出缺失的节点最多自愈 3 次并清掉孤立 `data-render`。真实根因与原生复现仍待宿主门禁。
- 验证：`npm test` **2609 pass / 0 fail / 12 skip**；`npm run typecheck` exit 0；证据见 `docs/engineering/evidence/UX-20261208/`。未在真实 SiYuan 宿主验收；本会话子代理多次失败，输入建式与历史内核由队长收尾，未完成独立复核。

### 2026-12-09 编辑器行为、i18n 与静态资产源（#3–#10）

- **#3 Enter/Shift+Enter**：原生公式面板新增 `enter.resolve(shiftKey)` 与 `moveAfterFinish(target, context)`；finish 只派发一次合成 Escape，newline 用 `setRangeText` 插入并派发 input；索引侧用 `protyle.getInstance().focusBlock` 移到下一块首/尾，没有下一行时优先点击宿主面板自带 `[data-type="after"]` 新建空块，失败回退 `insert` 或当前块末尾，绝不猜 DOM。测试：native 67 项；真机未验。
- **#4 失败三态**：新增 `renderer/failure-policy.ts`（immediate/ghost/fallback），block/inline 编译失败按设置分流；ghost 只在编辑中且确有 last-good 时保留旧 SVG 并置灰，关闭编辑器清余辉后按最终源重渲；fallback 允许显式 Typst 回退。测试覆盖三态 × 有/无 last-good。
- **#6 自动刷新**：面板 `[data-type="refresh"]` 的 title/aria-label 改为 i18n“自动刷新”，不改变点击行为；dispose 只恢复仍等于我们写入值的字段。
- **#7 导出菜单**：新增 `features/formula-export/export-menu.ts` 接管面板“导出”按钮：单格式直出并同步文案，多格式弹自建菜单；WebP 不支持时禁用并说明；`rasterizePng` 新增 mime，返回类型不匹配即 null，绝不把 PNG 当 WebP。
- **#8 设置 UI**：新增 `features/settings/settings-layout.ts`，所有 `actionElement` 就地归一为 `typst-settings-control` + b3 控件/文件输入容器；CSS 在 ≤720px 纵向堆叠。Chrome 探针 900/600/360 通过（无横向溢出/按钮重叠/0 宽按钮）。
- **#9 i18n 与错误**：`src/i18n/{index,zh_CN,en_US}.ts`；全部用户可见文案迁移为 `t()`，zh/en 606/606 key 对齐、507 个引用 0 缺失、无 `中文 · English` 拼接；诊断面板去掉“编译失败：N 个错误 / 基础设施错误”前缀，编译错误保留 `[error] <位置>: 消息`，基础设施错误显示 `error.name: error.message`；设置/菜单/对话框/历史/导出均单语。
- **#10 静态资产源**：ADR-012 决策“CDN 只服务 25 个锁资产、Worker 保持同源”。新增 `typst/asset-source.ts`、worker-client 主线程 CDN fetch + size/SHA-256 校验 + 任一失败回退 direct（不重建 Worker）、service/index 接线、设置项与文案；新增 `scripts/verify-cdn-assets.mjs`，0.1.4 **25/25** 资产与锁逐字节一致。npm 0.1.4/0.1.1 含 wasm/fonts，0.1.0 不含（会回退 direct）。真实宿主 CSP/CORS 未验，默认 direct，不宣称 CDN 可用。
- **验证**：`npm run typecheck` exit 0；`npm test` **2696 pass / 0 fail / 12 skip**；`npm run build:offline` exit 0（ABI 自检通过）；三个 Chrome 探针通过。未 git commit/push；工作区原有未提交修改未回滚。
- **证据**：`docs/engineering/evidence/UX-20261209/{summary,asset-source-cdn,settings-layout}.json`、`docs/engineering/ADR-012-ASSET-SOURCE-CDN.md`、`docs/engineering/PLAN-20261209-EDITOR-BEHAVIOR-I18N-ASSETS.md` §9。真机门禁清单见计划 §9。

### 2026-12-09 · 真实宿主复核（stock SiYuan 3.8.10 / browser-desktop）

- 环境：远端临时 Docker `typst-verify-20261209`（stock 3.8.10）+ 本地 Chromium 158（同源资产代理 + SSH 隧道）；结束后已删除容器/工作区，现有 `siyuan` 容器未动。
- 通过：块/行内渲染、空公式 `f_x 输入公式` / `f_x Type Formula`、焦点与全选折叠、Shift+Enter 换行/Enter 完成并跳到下一块、自动刷新改名、单/多格式导出菜单与 SVG/PNG 下载提示、设置布局 900/600/360、zh/en 界面、immediate/fallback、编辑中输入不闪 KaTeX、Ctrl+S、CDN 失败回退 direct。
- 修复：编辑中宿主重绘为 KaTeX → 用 last-good SVG 恢复（不编译）；关闭后 `data-editing` 残留 → native editor `onEditingChange` + 显式编辑状态；`\t{...}` 尾部换行 → 包装识别 trimEnd；fallback 不再掩盖显式 Typst 诊断（只服务非显式来源）。
- 证据：[real-host-20261209.json](evidence/UX-20261209/real-host-20261209.json)、`real-host-*.png`；计划 §10。最终 `npm test` **2696 pass / 0 fail / 12 skip**、typecheck 0、build:offline 0。
- 未覆盖：mobile/IME/Electron、ghost、CDN 全部 25 资产在浏览器内成功（本网络部分 `network-or-blocked`，但 25/25 字节门禁通过）。

### 2026-12-09 · 0.1.5 npm/Release 发布与集市 PR

- **npm**：`siyuan-typst-math@0.1.5` 通过 Release 工作流可信发布（OIDC provenance），`latest` 已指向 0.1.5；tarball `749ad47b…`，含 74 个文件、wasm/fonts/preview。
- **GitHub Release**：`v0.1.5` 普通 Latest Release 已发布，资产 `package.zip`（36,027,798 B，SHA-256 `3f8c593b…`，回读一致）、`SHA256SUMS`、`source-supplement.tar.gz`；工作流 run 48258818055 全绿。
- **现有宿主更新**：远端 `siyuan` 容器（v3.8.12-p8，`/opt/siyuan/workspace`）中的 v0.1.4 已覆盖为 0.1.5；旧目录与设置已备份到 `/opt/siyuan/backups/`，`loadPetals` 返回 `siyuan-typst-math 0.1.5`。
- **集市**：Fork `LeonhardtHUST/bazaar`，仅向 `plugins.txt` 增加 `LeonhardtHUST/siyuan-typst-math`（`LeonZ1998/...` 之前），PR https://github.com/siyuan-note/bazaar/pull/2663；PR Check 的 prepare/request/Check/Publish 全部 SUCCESS，当前 OPEN 等待维护者合并与索引更新。
- 集市预览改为 stock 3.8.10 实机截图（1024×768，展示行号、语法高亮和实时预览）；候选/包级/宿主级演练均绑定 `3f8c593b…`，`release-readiness` 15/15。
