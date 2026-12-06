# 中断后清点与恢复入口（2026-11-24）

> 编制者：接手的新 agent（无前序会话上下文）。编制时间 2026-11-24 18:30（Asia/Shanghai）。
> 口径：**不改写任何父任务状态**。本文只做三件事：①定位断点；②复跑当前可运行的门禁并记录真实退出码；③把残留工作按"已完成产物 / 未完成事项 / 交接风险"分类清点。
> 唯一状态台账仍是 [EXECUTION_STATE.md](EXECUTION_STATE.md)，范围与验收仍以[工程总计划](../ENGINEERING_MASTER_PLAN.md)为准。

## 0. 一句话结论

实现没有丢：工作树与最后一次具名证据逐字节一致（三份产物哈希全部吻合），52 个测试文件 1191 项全过，类型/ABI/发布检查全 0。
**丢的是"控制面"**：全部实现自 2026-10-28 起从未提交（48 项脏条目 / 227 个既有文件，本清点另新增 1 份文档），前序会话的 goal 与任务板随会话消失，台账头部与实际进度已脱节，外部补丁仓库的实际状态比台账记录超前一代。

## 1. 断点定位

| 项 | 值 |
|---|---|
| 最后活动 | 2026-11-24 12:00（E1-05 证据落盘）；代码文件 mtime 11:41，构建产物 11:36 |
| 最后落盘动作 | `evidence/E1-05/diagnostic-source-map-fragment.json`（task-157 独立复核 PASS） |
| 中断时在途任务 | 无。task-156/157 均已收尾并留证；无半写文件、无未收尾子代理记录 |
| 遗留后台进程 | 无。当前仅 DSH GUI（127.0.0.1:3080）与用户自有 hmz（37761），与本项目无关；无 SiYuan 测试内核、无 Vite、无浏览器会话 |
| 未完成"最后一米" | E1-04、E1-05 父任务均未签；见 §5 |

判据：`git status --porcelain` 48 项与 `evidence/E1-04/refresh-20261124.json` 记录的 49 项基本一致（差 1 项未逐一比对，非源码差异）；`dist/`、`package.zip`、E1-05 候选 11 份源码哈希全部与证据吻合，说明中断发生在"证据写完"之后，不在写码中途。

## 2. 现场清点（工作树）

### 2.1 版本控制

| 项 | 现状 |
|---|---|
| 分支 / HEAD | `main` / `7082c6cbba3b751c5c8dd1cd01e9f9a69b01051f`（2026-10-28 最后一个提交） |
| 自 HEAD 起的新提交 | **0**。此后全部工作未进版本库 |
| 脏条目 | 48 项 = 12 个已跟踪文件被修改 + 36 个未跟踪目录/文件（展开为 227 个既有文件） |
| 主要修改 | `src/index.ts` +1785 / −465（组合根重写）；`scripts/fetch-assets.mjs`、`scripts/check-abi.mjs`、`vite.config.ts`、`package.json`、`plugin.json`、`.github/workflows/release.yml`、双语 README、`tsconfig.json`、`bun.lock` |
| 主要新增 | `src/typst/`（9 文件）、`src/renderer/`（14 文件）、`src/editor/`（3 文件）、`tests/`（52 文件）、`docs/`（89 文件）、`scripts/publication/`、`scripts/test/`、`public/licenses/`、`CREDITS.md`、`MARKETPLACE.md`、`RELEASE_NOTES.md` |
| stash / 备份分支 | 无。`fix/v0.0.9-siyuan-3.8.8-compat` 已被 `main` 完全包含（无独有提交），不是备份 |
| 工作区外工作树 | 无（`git worktree list` 仅主树） |

### 2.2 代码与测试规模

| 项 | 数量 |
|---|---|
| 新增生产模块 | 28 文件 / 9,946 行（`src/typst` 3,450 / `src/renderer` 4,468 / `src/editor` 2,388，含新增行） |
| 测试 | 52 个 `*.test.mjs` / 26,922 行；今日实测 1191 项全过 |
| 文档 | `docs/` 92 文件（含本文件），其中 66 份具名证据 JSON |
| 构建产物 | `dist/index.js` 161,467 B、`dist/typst-worker.mjs` 208,115 B、`package.zip` 35,561,849 B |
| 资产 | `public/fonts` 23 + `public/wasm` 2 = 25 份、56,668,895 B（随 `scripts/assets-lock.json` 锁定摘要） |

### 2.3 今日复跑结果（真实退出码）

| 命令 | 结果 |
|---|---|
| `node --test "tests/**/*.test.mjs"` | **exit 0**，1191 tests / 1191 pass / 0 fail / 0 skipped（5 项 Windows 符号链接用例在 Linux 上真实执行并通过） |
| `npx tsc --noEmit` | **exit 0** |
| `node scripts/check-abi.mjs` | **exit 0**，胶水 220 key，compiler 需 80 / renderer 需 153，全部满足 |
| `npm run check:release` | **exit 0**，0 error，仅既有 2 条 warning（`disabledInPublish`、preview 尺寸 2120×1608） |
| `npm run build:offline` | **exit 1**，但失败点在 Vite 启动前的原生绑定：`node_modules` 只有 `@rollup/rollup-win32-*`，本机是 linux-x64。资产校验 25/25 与 `tsc` 均已在失败前通过。**不是代码缺陷，是本机依赖平台不匹配** |
| E1-05 候选哈希 | `sha256sum -c` 11/11 OK |
| 产物哈希 | `dist/index.js` `d6ef51ae…`、`dist/typst-worker.mjs` `a43604ce…`、`package.zip` `357728b3…`，与 E1-04 证据完全一致 |

> 结论：本地可运行的门禁全绿；**唯一跑不通的是打包**，需要在 Windows 侧或重装 Linux 依赖后才能复现构建。这一点必须在下次交接时写明，否则容易被误判为"构建回归"。

## 3. 已完成：留在工作区里的工作资产

### 3.1 43 项必需任务（总计划的完成率）

**已独立签收 4/43**：E0-01（宿主/版本基线）、E0-02（编译服务契约）、E0-03（测试与基准框架）、E0-04（许可/威胁模型工程审计）。M0 阶段门禁已过。

其余 39 项按阶段：E1 8 项、E2 7 项、E3 9 项、E4 6 项、E5 6 项、E6 3 项，**无一项完成父任务签收**。

### 3.2 M1 底座：已落地但父任务未签

| 任务 | 实际进度 |
|---|---|
| E1-01 | 统一编译服务已接线（`src/index.ts` 已 import `worker-service` 与 `compile-scheduler-adapter`，主线程不再持有 SDK）。源模板抽取（24 组逐字节基线）、stock 3.8.8 内核/Web 隔离回归、CJK 缺字与冷启动回填缺陷均已修复并复审。**缺**：patched registry 真实宿主、桌面外壳、完整生命周期 |
| E1-02 | 全上下文展示缓存已补强（真实资产摘要、LRU 预算、主题/表面/宽度隔离），子任务已独立 PASS。**缺**：两层 compile/产物缓存（已划给 E1-03）、动态用户 preset（划给 E3-01） |
| E1-03 | 调度适配层 a/b/c/d/e 五个子批次全部实现并独立 PASS：生产接线、导出优先级与老化、超时/换会话、视图归属销毁、卸载清理、初始化重试预算。**缺**：真实宿主 Worker 终止验证、端到端背压实测 |
| E1-04 | 证据已刷新（懒加载/单 Worker/8 节点 7 出图 1 诊断/shadow 安全扫描/错误恢复/11 次快速编辑取末次）。**缺**：见 §5.2 |
| E1-05 | 诊断位置映射回用户公式源码的片段完成并独立 PASS（净 +22 用例）。**缺**：引擎列口径实测、真实宿主端到端 |
| E1-06 / E1-07 / E1-08 | 未开工（导出、便携/紧凑导出、阶段回归） |

### 3.3 新增需求 R1～R6（2026-11-17 授权）

| 编号 | 已交付 | 缺口 |
|---|---|---|
| R1 双向转换 | 宿主菜单补丁 + `convertMath` 模型/事务/守卫/API/桥接补丁（详见 §4）；v3.8.10 桌面 Web 实测通过右键、块标双向转换、`Ctrl+Z`/`Ctrl+Y`、混排拒绝、源与属性保留 | **插件侧零调用方**（`src/` 内无 `registerMathConversionMenuProvider`、无 `/api/mathConversion/*`）；Electron/WS 多窗口/加密·只读笔记本未测 |
| R2 选区包裹 | `src/editor/selection-wrapping.ts` 完成，独立审查 PASS | 真 OS 中文 IME、跨端未测 |
| R3 高亮/补全 | `src/editor/math-language.ts`（953 行）+ `native-math-editor.ts`（1134 行），两方言各 56 条占位符、焦点竞态与监听释放已修 | 转义结尾引号/未闭合嵌套注释语境、真 OS IME、跨端未签 |
| R4 全局渲染 | 契约文档 + 宿主补丁 `6209D4CA…B49F`，registry 适配已接线（`registerMathRenderer`），回退与卸载清理已复审 | 全 app 类型检查、真实 renderer 回退、约 40 个调用点未逐一标注 |
| R5 宿主补丁 | 外部仓库已推进到 **v3.8.11-p5 并上生产**；7 个公式转换补丁已重基线到 v3.8.11、按序 apply 全过（72 文件），**以 `wip/` 形式纳入版本控制** | 未接入任何 workflow、无调用方；需先与 `content-prefetch` 组合重基线 |
| R6 发布 | 发布流水线（npm-stage / remote-state / release.yml / OIDC provenance）+ 纯决策门禁 + `PUBLICATION_POLICY.json` | `publicReleaseApproved:false`；GitHub 目标仓仍解析不到；npm 401 未登录；Trusted Publisher 未配置；OBL-14/OBL-15 未关闭 |

## 4. 外部仓库 `D:\Projects\GitHub\siyuan-patch` 的实际状态（与台账不符，重要）

台账 [EXECUTION_STATE.md](EXECUTION_STATE.md) 第 26/56 行仍写"8 项补丁只在隔离树逐字节冻结，`PATCH_REVISION`/CI 未接入、未提交"。**实测外部仓库已经走在前面**：

- HEAD `e59ceee`（2026-11-24 10:48），工作树干净；`PATCH_REVISION=5`；镜像 `ghcr.io/leonhardthust/siyuan:v3.8.11-p5` 已上生产并通过健康检查。
- 提交 `7b3a91c`（2026-11-24 10:47）把公式转换补丁集**重基线到 v3.8.11 并提交进仓库**，放在 `wip/math-conversion/`：7 个补丁（core / transaction / transaction-guards / api / menu / bridge / render-surface-context）+ 一份 README。
- README 明确记录：已按 registry → core → transaction → guards → api → menu → bridge → surface-context 顺序全部 apply 通过；**刻意不放进 `patches/siyuan/`**，因为 `patches/**` 变更会强制递增 `PATCH_REVISION` 并触发一次内容相同的无意义发布。
- 接入清单（README 与 `PATCHES.md` 均已列明）：
  1. 与 `content-prefetch` 做一次组合重基线（冲突只剩 22 个语言包首行 + `app/src/protyle/util/destroy.ts` 两处）；
  2. 七个文件移入 `patches/siyuan/`，并在 `release-docker.yml`、`release-pc.yml`、`release-android.yml`、`release-ios.yml`、`watch-upstream.yml` 按同序追加；
  3. 递增 `PATCH_REVISION`；
  4. 跑 Go/前端定向测试并确认镜像构建。
- 另有一条产品判断需人确认：**插件目前完全没用这套转换能力**，接入前应先确定插件是否真的要提供"转换为"菜单，否则每次上游升级都要多背一份 rebase 负担。

## 5. 未完成清单

### 5.1 控制面（最优先，且不需要写代码）

| 编号 | 事项 | 影响 |
|---|---|---|
| U-01 | **全部实现未提交**：`main` 落后工作树 27 天，48 项脏条目无任何备份分支/stash | 一次误操作即丢失全部 M1 与 R1～R6 实现。前序 agent 受"不提交/不推送"约束，此约束应视为随会话结束而失效 |
| U-02 | **DSH goal 与任务板已丢失**：原 `goal-78afb4fa…` 随会话消失，只在上文文档里留有目标原文与 43 项范围 | 恢复时无法 `resume`，只能按文档重建 goal；任务板 task-XXX 编号体系需重新建立 |
| U-03 | **台账脱节**：`EXECUTION_STATE.md` 头部仍写"修订 1.2 / 更新日期 2026-11-17"，而正文已记到 11-24；任务表 E1-02～E1-06 的"实现证据"列全空，与正文的大量子批次证据不对应 | 新接手者按表读会严重低估进度 |
| U-04 | **外部补丁仓库状态未回写**：见 §4，台账说法已过时 | 会把"已完成重基线"误判为"只有隔离树" |
| U-05 | 根目录 8 个 `tmp-*.log` 残留（2026-11-18 的 tsc/全量测试日志） | 噪声；其中 `tmp-tsc*.log` 为空文件，易被误读 |
| U-06 | 构建不可在本机复现（Linux 缺 `@rollup/rollup-linux-x64-gnu`） | 下一任 agent 若在 Linux 下"修构建"，会误改源码 |
| U-07 | `WORK_LOG.md` 最后一行的末尾停在 `/R5 父要求。`，明显是中断时被截断的半句 | 属文档瑕疵，不影响证据；修复前不要把该半句当结论 |

### 5.2 M1 父任务签收缺口（E1-01～E1-08）

1. **真实 SiYuan 宿主**（桌面 + 移动）加载插件、CSP 与 `.mjs` MIME 实测。
2. 慢网络/反代首屏初始化（180 s 预算从未实测）。
3. 浏览器硬超时 → Worker 重建、400 次换池的实测。
4. **插件卸载与完整 dispose**（fixture 的 unload 从未真正调用；组件层取消≠Worker 终止）。
5. 多窗口 / 跨 root·realm、长时间运行内存稳态。
6. Node 24（CI 目标）实跑——至今全部实测都在 Node 26.13.1 上。
7. E1-05：typst 引擎行列口径（当前按 UTF-16 代码单元推定，含代理对行可能差 1 列）。
8. E1-06/E1-07/E1-08 整体未开工（registry/DOM 全量适配、便携与紧凑导出、阶段回归）。

### 5.3 未开工阶段（E2～E6，共 31 项）

- **M2 编辑效率**（E2-01～E2-07）：文档菜单三态、公式编辑器 Dialog、符号搜索、参数化片段/矩阵选择、SVG/PNG 复制与资源插入、写回独立验收。现有 `src/editor/` 三个模块是 R2/R3 的原生增强，不等于 E2 父任务。
- **M3 预设与科研排版**（E3-01～E3-09）：分层预设/Preamble、双向转换工具、VFS/包/字体、引擎特性矩阵、`typst` 代码块、CeTZ/Fletcher/Lilaq。
- **M4 知识库特色**（E4-01～E4-06）：公式身份索引、编号引用与反链、宏库、只读 Agent API、建议式写回。
- **M5 文档/移动/发布**（E5-01～E5-06）：`.typ` 编辑与多页预览、PDF/SVG/PNG、Android/iOS、静态烘焙、服务端编译 ADR、支持矩阵。
- **M6 总门禁**（E6-01～E6-03）：全量回归、交付包/SBOM、独立总签收。

### 5.4 发布与许可门禁（未关闭）

- **OBL-14**：随附 CSL 样式与 locale 的署名清单（CC BY-SA 3.0 §4(c)）——清单已提取并复核，但"是否关闭"留待发布前总验收。
- **OBL-15**：GPLv3 §6 对应源码获取方式——归档终版已打（tar `dfebd81a…` 671,855,616 B / tgz `f98ecc24…` 124,611,625 B）并经独立复审，但 WASM 未重建、**归档未上传**，义务仍 open。
- **R6 账户前置**：GitHub 目标仓解析不到、npm 401、Trusted Publisher 未配置、`publicReleaseApproved:false`。
- **5 个 MPL-2.0 crate 源码地址**尚未写进发布说明（X-03 ③）。

### 5.5 外部前置（计划 §5 登记，均为"未触发但会卡后续"）

| 编号 | 内容 | 卡住 |
|---|---|---|
| X-01 | 测试宿主与 patch revision 授权边界 | E0-01、E1-06/07、E5-04 |
| X-02 | Android/iOS 与多桌面测试环境 | E5-03、E5-06 |
| X-03 | 包/字体/转换器许可与来源 | E0-04（余项）、E3、E6-02 |
| X-04 | 宿主写回事务/CAS 与行内定位语义 | E0-02、E2-02、E4-05 |
| X-05 | Worker 的 CJS 打包、CSP 与资源路径 | E0-02、E1-04 |
| X-06 | 新旧 profile 基准不可直接套用 | E1、E6-01 |

## 6. 建议的恢复顺序

1. **先建备份**：新建分支或用 `git worktree`/zip 把当前工作树完整落盘，再谈推进。提交范围需用户明确授权（前序约束是"不提交"，但该约束是会话级的）。
2. **重建 goal 与任务板**：按 §5.1 U-02 用 `ENGINEERING_MASTER_PLAN.md` 的 43 项 + R1～R6 重建，写明当前 4/43。
3. **修台账**（U-03/U-04）：把 §4 的外部仓库事实与 E1-02～E1-05 证据回写，更新头部日期与修订号。
4. **选一条主线**，二选一：
   - **交付线**：把 M1 的真实宿主验收做掉（E1-01/04/05 父任务签收）→ 推开 M2；
   - **发布线**：先清 R6 账户前置与 OBL-14/15，把"可发布候选"变成"已发布"。
5. **决定 R5 是否接入构建**（§4 末尾的产品判断题）。若接入，按 README 的 4 步走，注意 `PATCH_REVISION` 递增会触发一次真实镜像发布。
6. **构建复现**：回到 Windows 侧或补装 Linux rollup 依赖，再跑 `build:offline`；不要为通过构建改源码。

## 7. 阅读地图（给下一个 agent）

| 想知道 | 读 |
|---|---|
| 范围与验收口径 | [ENGINEERING_MASTER_PLAN.md](../ENGINEERING_MASTER_PLAN.md)（TYM-2026-11） |
| 唯一状态台账 | [EXECUTION_STATE.md](EXECUTION_STATE.md) |
| 历史实施/失败/返工 | [WORK_LOG.md](WORK_LOG.md)（83 KB，按批次追加） |
| 架构决策与待验证假设 | [DECISIONS.md](DECISIONS.md)（ADR-001～012） |
| 编译服务契约 | [compiler-service-contract.md](../architecture/compiler-service-contract.md) |
| Worker 协议 | [worker-runtime-v1.md](../architecture/worker-runtime-v1.md) |
| R1 转换契约 | [MATH_CONVERSION_CONTRACT.md](MATH_CONVERSION_CONTRACT.md)（状态 proposed） |
| R4 全局渲染契约 | [R4_GLOBAL_RENDER_CONTRACT.md](R4_GLOBAL_RENDER_CONTRACT.md) |
| 测试/构建命令 | [TESTING.md](../TESTING.md) |
| 暂停期交接（已过时，仅追溯） | [HANDOFF.md](HANDOFF.md)、[goal-and-todo.json](handoff/2026-11-16-paused/goal-and-todo.json) |
| 发布策略与义务 | [PUBLICATION_POLICY.json](PUBLICATION_POLICY.json) |

## 8. 明确不做的事（本次清点边界）

- 未执行 `git add`/`commit`/`stash`/`reset`/`clean`/`checkout`，未建分支、未推送、未打 tag。
- 未修改任何生产源码、测试、证据文件；未改动外部 `siyuan-patch` 仓库。
- 未读取 `.workbuddy/`（前序台账登记为用户既有内容，保持未读未动）。
- 未把任何父任务标为 completed；未用本次复跑结果替既有独立验收。
