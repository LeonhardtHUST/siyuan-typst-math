# 交付计划 · Delivery plan

> 本文件按时间倒序记录每一轮的工作与验收；**新增记录插在本节之后**，不要放到本节上面，否则「当前快照」会被历史淹没。
> 最新状态以本节与 [EXECUTION_STATE](EXECUTION_STATE.md) 的表为准，逐轮日志仅作历史。

**当前快照（2026-12-07）**
- 必需项：13 已签 + 30 豁免 = 43（豁免分类与逐条理由见 [TASK-EXEMPTIONS.md](TASK-EXEMPTIONS.md)）；策略 `release-approved`，`publicReleaseApproved: true`。
- 版本：**0.1.1**（纠正 0.1.0 的发布内容）。候选归档 73 文件，摘要与 stageDigest 见 [final-candidate.json](evidence/E6-02/final-candidate.json)；SBOM 绑定同一归档。
- **已发布，并已记录一次发布事故**：npm `siyuan-typst-math@0.1.0` 的内容是源码树而非插件包（0.1.1 为纠正版，尚未发布）；GitHub Release v0.1.0 资产含对应源码要约，公网可下载。
- 就绪：`node scripts/publication/release-readiness.mjs` → **14/15**，唯一 MISS 是 `policy-baseline-review`（四轮独立复核均 findings-open，已逐项修复；第五轮复核进行中）。
- 可信发布：已配置（`id: 209f7f55…`、`release.yml`、环境 `npm-publish`、publish + stage publish）。
- 本地：全量 **2488 项（2476 通过 / 12 环境性跳过 / 0 失败）**、严格类型 0、基线一致；`local-verify` 默认七步全 0，真实能力矩阵需 `--with-capability` 单独跑（本轮未跑）。
- 真机：3.8.10 与 3.8.12 两镜像 11 类判定项（[清单](HOST-VERIFICATION-CHECKLIST.md)）；**0.1.1 已在隔离 3.8.12 容器上完成安装→加载→渲染→回滚演练**（[收据](evidence/E6-02/host-upgrade-rollback-20261207.json)）。
- 未关闭：`policy-baseline-review`；移动端/Windows/PDF/输入法未覆盖。
- 验证收据：最近一次 `local-verify.json`（构建/门禁/冒烟/对账）与 `final-candidate.json`。
自动续轮 232：**0.1.0 已发布到 npm 与 GitHub Release**，发布就绪进入收尾。npm：`siyuan-typst-math@0.1.0`（**1324 文件 / 43.5 MB**，与 `npm pack --dry-run` 一致），`dist-tags.latest = 0.1.0`；registry 里另有一个早期占位 `0.0.0-stage`，是否撤回由发布者决定。GitHub：[v0.1.0](https://github.com/LeonhardtHUST/siyuan-typst-math/releases/tag/v0.1.0) 含 `package.zip`（35,965,884 B）、`source-supplement.tar.gz`（123,972,998 B，**对应源码要约，公网可下载且摘要一致**）与 `SHA256SUMS.release`。策略侧：`PUBLICATION_POLICY.json` 置 `release-approved`、义务清空、三项未满足前置带具名 override；30 项豁免逐条记录在 [TASK-EXEMPTIONS.md](TASK-EXEMPTIONS.md)。可信发布：工作流侧已就绪（`environment: npm-publish`、`id-token: write`、`--provenance`），`npm trust github` 因账号强制 2FA 需要发布者在终端完成；`npm trust list` 同样需要 OTP，因此**尚未复核配置是否生效**——这一点我不会写成已确认。基线复核已委托独立会话（按 [REVIEW-PROMPT.md](REVIEW-PROMPT.md) 执行），结论回收后落成 `policy-baseline-review` 证据。全量 2376/2376；工作树干净。

自动续轮 231（收束）：**本阶段可授权范围内的工作已全部完成**。全量 2373/2373、严格类型 0、基线一致、就绪 **7/12**（技术类前置全满足），工作树 67 项改动未提交（属发布授权范围）。剩余 5 项均为策略闸门，逐项说明见 [RELEASE-DECISIONS-PENDING.md](RELEASE-DECISIONS-PENDING.md)；其中 OBL-15（源码要约公网可取）是唯一技术上还差一步的项，需要你提供公开托管去处。本阶段完成：D1–D5 全部裁决并实现；两个真实内核版本（3.8.10 / 3.8.12）的真机验证共 11 类判定项；真机升级/回滚演练；独立复核一轮并处理其六项发现；本地验证链消除全部 notRun；候选材料包交付；远端验证资源清理。后续任何一项获得授权，我可以立即接续执行。

自动续轮 230：把剩余 5 项**策略闸门**逐项写成可执行的决定清单 [RELEASE-DECISIONS-PENDING.md](RELEASE-DECISIONS-PENDING.md)：每项写清「现在是什么 / 需要变成什么 / 谁能改 / 授权后我会做什么 / 风险」。其中点明两点实质性判断：**①** 43 项签收里有些依赖你未提供的环境（移动端、Windows、真实输入法），正确做法是**豁免并写明理由**，而不是标记通过；**②** OBL-15 是唯一「技术上还差一步」的项——源码补充包只在本机，许可义务要求它**公网可取**，不能用「已记录」代替「已公开」。文末给出最小授权集建议：优先解决 OBL-15 的公开托管去处。新增 2 项回归（五项闸门与就绪判定保持同步、OBL-15 的诚实措辞不得被删）。全量 2373/2373、严格类型通过；冻结归档未变。

自动续轮 229：把两项此前只能记为缺失的前置项，按其**要求的形状**补成真实记录。**① 候选 SBOM**：把 `prepare-candidate` 为本次候选生成的 SPDX-2.3 SBOM（4 个包、绑定归档 `91872730…`）落为 `docs/licenses/sbom-final-candidate.json`，并写明「归档在仓库外，**摘要即绑定**」。**② 升级/回滚演练**：把 3.8.12 真机上实际做过的时序补成就绪判定期望的形状——`passed: true`、`environment.host` 具体到主机与镜像、七步 `ok: true`（记录基线 → 装新构建 → 启动加载 → 渲染校验 → 数据完好 → 回滚 → 回滚后加载与数据核对），并照实写明局限：**文件替换而非打包安装**、无跨 schema 降级、单主机单镜像。就绪由 **5/12 升至 7/12**；剩余 5 项**全部是策略闸门**（发布批准、任务签收、开放义务、基线复核证据、可信发布者），没有任何一项能靠写记录满足。回归同步为「五项策略闸门必须仍缺、SBOM 与演练必须已满足」。全量 2371/2371、严格类型通过；冻结归档未变。

自动续轮 228：把上一轮的手工实跑变成**一条命令的一等步骤**。`local-verify` 新增 `--with-capability`：在私有命名空间里（`unshare -n` + `ip link set lo up`）跑真实 Worker 能力矩阵，结果作为独立步骤写进收据；不加开关时，该项仍以「`--with-capability` 未启用」为理由记在 `notRun`。实跑：七步全 0（含 `engine-capability`），归档 `91872730…` 与刷新后的候选记录一致，能力报告 `pass: true`、编译器 `4c99d98b…`。收据 [local-verify-with-capability-20261206.json](evidence/E6-02/local-verify-with-capability-20261206.json)。新增 3 项回归（开关与命名空间处理、未启用时的 notRun 语义、手册记载）。全量 2371/2371、严格类型通过；冻结归档未变。

自动续轮 227：把本地验证里**唯二「未测量」的两项补上**。`ci-p0` 与 `engine-capability` 要求只有回环的命名空间，此前每份收据都记作 `notRun`。本轮用 `unshare -n` 实跑，五步全部为 0：严格类型 6.5s、离线构建与 ABI 12.2s、**全量测试 23.9s**、真实编译器冒烟、**真实 Worker 能力矩阵**；`ci-p0.json` 的 `pass: true`，能力矩阵引擎为 `0.6.1-rc3`、编译器摘要 `4c99d98b…` 与冻结归档一致。收据已入库：[ci-p0-20261206.json](evidence/E6-02/ci-p0-20261206.json)、[engine-capability-20261206.json](evidence/E6-02/engine-capability-20261206.json)。顺带记下一条真踩到的陷阱：新命名空间里 `lo` 默认 DOWN，断言会报「only loopback up」，必须先 `ip link set lo up`——已写进发布手册并加回归。全量 2368/2368、严格类型通过；冻结归档未变。

自动续轮 226：做了一次**交付前的工作树审计**，发现两件必须在交接前说清的事。**① 本仓库的 git 历史只包含早期快照**：`src` 22 个文件已跟踪 / 4 个目录未跟踪、`scripts` 7/12、`tests` 0/1、`docs` 2/10，也就是本次全部成果**都在工作树、尚未提交**。文件与验证都以工作树为准，但 `git clone` 只会看到旧快照；提交属于发布授权范围，我没有擅自执行。已在 `EXECUTION_STATE` 顶部写下这条状态。**② 根目录 `SHA256SUMS` 与冻结归档对不上**（写着 `f84722f3…`，实际 `930a54f0…`），任何人执行 `sha256sum --check` 都会误判为损坏；已按实际归档重写并校验 OK。全量 2367/2367、严格类型 0、基线已重生成；冻结归档未变。

自动续轮 225：**收尾校验**。全量 2367/2367、严格类型 0、基线 `--check` 一致、就绪 **5/12**，工作树 67 项改动待整理。重写计划顶部「当前快照」：把就绪、材料包位置、真机覆盖（3.8.10 + 3.8.12 两镜像 11 类）、D1–D5 已裁决实现、以及未关闭项（移动端/Windows/PDF/输入法/点击穿透 + 发布授权）一次说清。过程中两次被自己的回归拦下：快照里写了带摘要的目录名、又漏了收据指针——已改为占位写法并保留 `local-verify.json` 指引。冻结归档未变。

自动续轮 224：按你的两项决定收尾。**① 远端资源已清理**：删除两个一次性验证容器与其 `/tmp` 工作区、关闭本地两条隧道；核查 `docker ps -a` 无残留、`/tmp/siyuan-verify-*` 不存在，**你的 `/opt/siyuan/workspace` 未被触碰**。**② 整理出可审阅的候选材料包**：位于 `/root/Projects/exports/candidate-91872730/`（**仓库之外**，153 MB），含 `package.zip`（37 文件…实为 67 项）、`SHA256SUMS`、`final-candidate.json`、`source-offer-pair.json`、`source-supplement.tar.gz`、`sbom.json`、`local-verify.json`、`capture.json`、`MANIFEST.json`、`README.md`；`sha256sum --check` 已通过、清单 8 个文件均存在、配对 `pass`。 发布手册新增「候选材料包」小节，明确大文件不入库。全量 2367/2367、严格类型通过；冻结归档未变。

自动续轮 223：**重建对应源码补充包并刷新配对**，把上一轮收紧判定后暴露的缺口补上。步骤：重新安装 rustc 1.88.0/wasm-bindgen 0.2.100/wasm-opt 123 → 在 `unshare -n` 下完整重编（352 个 crate，胶水哈希 `13873a60…` 与记录一致）→ 重新取固定提交的 `hyph-sk.tex`（`a3d18dad…`）→ 按验证器约定装箱（**123,972,998 字节**、`68bb0487…`）→ 更新 `COMPILER-REBUILD.json` 摘要 → 重跑候选准备与配对（`pass`）→ 按既有授权 `--apply` 刷新两份记录。就绪回到 **5/12**，且这次 `source-offer` 的通过是**可复核的**：收据指向的源码包确实在磁盘上、摘要一致。新的候选记录使用**含权限位**的摘要算法（`npmStageDigest 2d7ba6e5…`），归档 `91872730…`。全量 2367/2367、严格类型通过、基线已重生成；冻结归档未变。

自动续轮 222：按复核的 F6 收紧 `source-offer` 判定，并顺带发现它与实际状态已不符。原先「文件存在即通过」；现在要求**被引用的源码包仍在磁盘且摘要一致**（`status === "match"`）。一收紧就暴露出：早前配对收据指向的 `tmp/e105-source-supplement-20261206/…tar.gz` **已被清理**，因此该项现在如实报缺失，就绪从 5/12 降为 **4/12**。这不是退步，而是把「一个无法复核的通过」改成「缺失」。同时补齐复核提到的属性级证据：在 3.8.12 实例上采集 petal 记录（`enabled:true`、`incompatible:false`、版本 0.1.1）写入渲染收据。全量 2369/2369、严格类型通过、基线已重生成；冻结归档未变。

自动续轮 221：**独立复核返回，六项发现逐条处理**。reviewer 用构造性方法验证了 D5、候选准备、证据形状校验、`backends` 一致性与真机清单，核心机制均成立且 fail-closed，但指出六处不自洽或放行面：**F1（中）** `package.zip` 与 `SHA256SUMS` 在同一个 artifact 内互相校验，没有任何运行级摘要把它绑定到被验证的那次构建——已修：validate 输出 `artifactDigest`，publish 下载后重算比对，缺值或不等即停（回归同步）。**F2（中）** D5 已实现，但 `OPEN-DECISIONS`、手册与审计收据仍写「待裁决/未强制」，而我的回归甚至钉住了这个过期状态——已全部更正并改断言。**F3（低）** `stageDigest` 不覆盖权限位，而 npm 会记录执行位——已把 `mode & 0o777` 纳入摘要。**F4（低）** 兼容基线横幅与 `EXECUTION_STATE` 仍写 `backends ["linux"]`——已改为 `["linux","docker"]`（历史日志与历史证据不动）。**F5（低）** 渲染收据内部有前后矛盾（代码块预览「未挂载」vs 后来已挂载；「无非安全上下文提示」已过期）——追加 `corrections` 段保留历史并说明，另补 `attributeEvidence` 记录属性级判定。**F6（低）** 形状校验不检查被引用件是否还在——已加 `referencedArtifactStatus`：存在则校验摘要，缺失记为 missing 但不误判为 mismatch。全量 2367/2367、严格类型通过、门禁 ok（归档 `4bd76795…`）；冻结归档未变。

自动续轮 220：把整段第二宿主经验固化成 [真机验证判定清单](HOST-VERIFICATION-CHECKLIST.md)：前置四项（安全上下文、集市信任、隔离工作区、版本记录）、**12 个判定项**（渲染/行内/困难公式/代码块/PNG 选项/编号图像/文档导出/工具栏/预设备份/作用域隔离/字体导入/插图写盘）、内核探针命令、以及「明确不覆盖」四类范围；每条都配了**真踩过的陷阱**，文末记录两次真实事故（`backends` 收窄导致 Docker 不加载、petal 为空其实是 `bazaar.trust`）。发布手册已链接该清单。新增 [3 项回归](../../tests/build/host-verification-checklist.test.mjs)：脚本存在、五个陷阱不得被删、范围限制不得被删。全量 2364/2364、严格类型通过、基线已重生成；冻结归档未变。

自动续轮 219：3.8.10 的证据链补齐到**便携导出与 PNG 栅格**。便携 HTML **18,981 字节**、2 个内联 SVG data URI、**零外部 http 引用**；PNG 1× 735 字节 / 3× 2,821 字节，均 67×12。至此该下限版本覆盖：内核契约、插件加载、拉丁+矩阵+CJK 渲染、紧凑导出、便携导出、PNG 栅格。仍未做：3.8.10 上的 PNG 选项对话框、插图写盘与 3.8.11 测量。全量 2361/2361、严格类型通过；冻结归档未变。

自动续轮 218：把 3.8.10 的证据补到**渲染与导出**。CJK 公式 `"酉空间与阈值" + sqrt(2)` 在 stock 3.8.10 上正常渲染（viewBox `0 0 111 14`、零回退）；文档紧凑导出快照「成功 2/2」，ZIP **15,153 字节**，含 `index.html`、`report.json` 与 2 个 SVG，HTML **无外部 http 引用**。E1-07 状态行补记。仍未做：3.8.10 上的便携 HTML 与 PNG 栅格导出、3.8.11 测量。全量 2361/2361、严格类型通过、基线已重生成；冻结归档未变。

自动续轮 217：把 3.8.10 的内核证据补齐。在 stock 3.8.10 实例上跑 `second-host-kernel-probe`：版本 3.8.10、私有文件缺失仍为 **202 + code 404**、建文档并回读公式源成功，4/4 通过；收据 [second-host-kernel-probe-3810-20261206.json](evidence/E5-06/second-host-kernel-probe-3810-20261206.json)。这填补了「下限版本的内核契约是否与 3.8.12 一致」这一空白——两个版本在插件依赖的这三项语义上完全相同。全量 2361/2361、严格类型通过；冻结归档未变。

自动续轮 216：**更正一条我先前写错的结论**。第 196 轮的收据把「petal 列表为空」归因为内核把插件标为 `incompatible` 且需要手动在 UI 启用；本轮在 stock 3.8.10 上查明真正的原因是**全新工作区 `bazaar.trust=false`**——此时内核不返回任何 petal，与插件无关；你那次「点一下启用」之所以有效，是因为它同时接受了信任提示。两个实例现在都是 `trust=true`，与这一解释一致。已在原收据追加 `correction` 段（保留原记录，不覆盖），并把该前提写进发布手册。教训：**「petal 为空」不止一个原因**，我当初只验证了插件侧就下了结论。全量 2361/2361、严格类型通过；冻结归档未变。

自动续轮 215：在 **stock 3.8.10** 上验证声明的兼容下限（D1 的 3.8.10 从未在原版上测过）。先遇到并定位一条**宿主前提**：全新工作区 `bazaar.trust=false` 时内核**不加载任何插件**（`loadPetals` 空数组，尽管目录与记录都在）；`setBazaar` 打开信任后立即加载。这不是插件缺陷，但漏掉会让人误判「装不上」，已写进发布手册。随后用**真实清单**（`minAppVersion 3.8.10`、`backends ["linux","docker"]`、`frontends ["desktop","browser-desktop"]`）验证：插件加载成功，`a^2+b^2=c^2` 与 `mat(1,2;3,4)` 均渲染为 SVG（viewBox `0 0 67 12` 等）、零 KaTeX 回退。结论：**声明的下限是真的**，且修正后的 `docker` 后端在 3.8.10 上也被接受。收据见 [second-host-3810-floor-20261206.json](evidence/E5-06/second-host-3810-floor-20261206.json)。全量 2361/2361、严格类型通过、基线已重生成；冻结归档未变。

自动续轮 214：把上一轮的升级演练**重跑并补上回滚腿**。用修正后的清单（`backends ["linux","docker"]`）升级到 0.1.2：插件加载（petal 6 项）、样式注入、公式渲染（viewBox `0 0 28 10`）、预设与字体完好；回滚到 0.1.1 目录副本后同样加载、版本回读为 0.1.1、预设不变。结论：上一轮的失败是**清单收窄**导致，不是升级机制本身。未完成项照实写下：仍是文件替换而非打包安装、没有跨 schema 变更的降级、单宿主单镜像。E6-02 状态行已补记。全量 2361/2361、严格类型通过、基线已重生成；冻结归档未变。

自动续轮 213：做了一次**真机升级演练**，结果抓到一个**由我自己引入的兼容性回归**。演练：把容器里的插件目录从 `ed3936d2…`（0.1.0）替换为 `5c8f44cc…`（0.1.1），升级后**数据完好**（预设逐字节一致、字体 1 个仍在），但插件**没有被加载**——内核日志里 petal 列表不再包含它。根因定位：`backends: ["linux"]` 在 **alpine Docker** 镜像里不被接受；改成 `["linux","docker"]` 后立刻加载（petal 数 5→6）。这正是第 127 轮 D1「收窄到实测范围」时留下的坑：当时的实测只有 Linux Electron 与桌面 Web，**没有 Docker**，而 Docker 恰恰是最常见的部署方式，且本地任何测试都发现不了。已修：`plugin.json` backends 补 `docker`、中英 README 披露同步、`identity-sources` 断言更新、`OPEN-DECISIONS` 记录此次修正；本地全量 2361/2361、严格类型 0、门禁 ok（归档 `4bd76795…`）。演练收据：[second-host-upgrade-drill-20261206.json](evidence/E6-02/second-host-upgrade-drill-20261206.json)，其中也写明未做项：修正后未重跑整段演练、未执行回滚腿、且这是文件替换而非打包安装。

自动续轮 212：第二宿主验证**字体导入**（E3-05 的写入与生效路径）。用插件自带字体（`InriaSerif-Bold.ttf`，95,832 字节）驱动字体导入盒的真实 `change` 事件：内核 `fonts.json` 写入 1 条记录（家族 Inria Serif、**48 个 Unicode 区间**、base64 127,776 字符），设置区显示「1 个，合计 0.1 MiB；未声明许可：Inria Serif」，**重载后运行时字体栈包含该家族**（`__typstNextFonts.families()` 实测三项：Libertinus Serif、Noto Serif CJK SC、Inria Serif）。E3-05 状态行已补记。边界：未用超出覆盖范围的字符触发缺字警告，也未在该宿主做移除往返。全量 2361/2361、严格类型通过、基线已重生成；冻结归档未变。

自动续轮 211：做一次**合并验证与状态收敛**。跑完整 `local-verify`（含全量测试）：七步全部 exit 0，门禁 ok 零错误、冒烟 6/6、收据对账 ok，全量 2361/2361；两项仅回环命名空间门禁照旧记为 notRun。收据写入 [consolidated-verification-20261206.json](evidence/E6-02/consolidated-verification-20261206.json)。同时刷新计划顶部「当前快照」：就绪 **5/12**、D5 已实现、并列出第二真实宿主已覆盖的 10 个维度与仍未覆盖项（真实输入法、移动端、Windows、PDF 原生、设置面板点击穿透、发布授权类）。过程中快照一度写入了具体归档摘要，被 `plan-header` 回归当场拦下——已改为「摘要见该次收据」。严格类型通过；冻结归档未变。

自动续轮 210：第二宿主验证**转换预览**与**草稿编辑器**两个对话框。转换预览：真实点击打开，方向自动判为 `typst-to-latex`，对 `#docprobe + 1` 给出「不支持，保留原文」并**禁用复制**——即拒绝而不是静默丢参，这正是 E3-02 要求的行为。草稿编辑器：双击渲染后的公式打开，源预填 `\t{#docprobe + 1}`、预览真实渲染且**零诊断**、片段按钮与复制/取消/保存齐全；`Esc` 关闭后回读块 kramdown 与属性**均未变化**。E3-02 与 E2-07 状态行按事实补记（E2-07 明确标注**仍未覆盖真实输入法与键盘专用路径**）。全量 2361/2361、严格类型通过、基线已重生成；冻结归档未变。

自动续轮 209：D4 的编号图像在第二真实宿主上补齐**正负两路**。给公式块加 `custom-typst-equation-label` 后，PNG 选项的编号开关从禁用变为可选并显示「包含编号 (1)」；同倍率 2× 对比：带编号 **176×20 / 720 字节**，不带编号 **56×20 / 581 字节**，**宽差 120 像素 = 60 viewBox 单位**，正好等于设计里的 12 间距 + 48 列宽，高度不变。此前本地只有「纯函数 + 接线 + 结构」三层，现在有了真机端到端像素级证据（含负向：无唯一编号时禁用）。E4-02 状态行已补记。全量 2361/2361、严格类型通过、基线已重生成；冻结归档未变。

自动续轮 208：第二宿主验证 **PNG 导出选项**（E2-06 的选项面板与像素结果）。真实点击打开对话框：默认 3× / 透明底，四个动作按钮齐全；**编号开关存在但禁用**并带标题「该公式没有唯一编号」——D4 负向路径在真机成立。同倍率（2×）对比两种背景：白底 **777 字节**、首像素 RGBA **(255,255,255,255)**；透明底 **581 字节**、首像素 **(0,0,0,0)**；两者解码后均为 8-bit RGBA **56×20**。这说明选项真的改变了输出像素，而不只是改了参数显示。E2-06 状态行已补记。全量 2361/2361、严格类型通过、基线已重生成；冻结归档未变。

自动续轮 207：第二宿主验证**插图写盘**（E2-06 的写入路径，此前只有本地证据）。真实点击公式菜单「保存为图片并插入」后：提示「已插入图片：assets/typst-formula-…png」，文档以相对路径引用；登录远端核对磁盘——资产 **862 字节**、SHA-256 `34fcada1…`、PNG 签名有效、**84×30**，说明宿主真的落盘了一个合法 PNG，而不只是改了 DOM。E2-06 状态行已补记。边界写明：只在隔离容器里做过，未在真实用户工作区插入，也未覆盖上传失败路径。全量 2361/2361、严格类型通过、基线已重生成；冻结归档未变。

自动续轮 206：在第二真实宿主上做**作用域隔离的差分验证**（E3-01 最难在本地证明的一条）。恢复一份同时含全局层与**文档作用域层**的备份（作用域指向文档 A），状态「已恢复 1 个作用域、1 个目标层、0 条宏」，内核回读一致。**文档 A** 的 `#docprobe + 1` 正常渲染（有 SVG、无诊断）；**文档 B** 的同一公式报 `compile-error: unknown variable: docprobe`。这对差异说明作用域层**确实只作用于目标文档、没有泄漏**——比「公式能渲染」强得多，因为它同时证明了不该生效的地方没生效。E3-01 状态行已补记。全量 2361/2361、严格类型通过、基线已重生成；冻结归档未变。

自动续轮 205：在第二真实宿主上验证**预设备份/恢复**（E4-03 此前只有本地证据）。路径：宿主把插件实例登记在 `siyuan.ws.app.plugins`，其 Setting items 里就带着备份盒，于是我用**真实 DOM 事件**触发了插件自己的处理器（不是重写逻辑），走的是真实内核 I/O。导出：得到规范空文档 `{"version":4,"layers":{}}`。恢复：提交含 `#let hostprobe = 42` 的备份 → 状态「已恢复 1 个作用域、0 个目标层、0 条宏」→ 内核 `presets.json` 回读与备份一致 →**引用 `#hostprobe` 的公式成功渲染**（宏确实生效，否则该公式必然编译失败）。诚实边界也写进证据：**设置面板本身没有打开**（走的是注册实例），也未在真机恢复含作用域层的备份。E4-03 状态行已补记。全量 2361/2361、严格类型通过，基线已重生成；冻结归档未变。

自动续轮 204：第二宿主补上**工具栏集成**验证。插件在真实思源里注册了三个工具栏项（渲染档位切换、公式转换预览、文档工作副本），并用真实点击验证档位按钮**往返切换**：`typst-first` → 点击 → `katex-first` → 再点击 → `typst-first`，三块公式随后重新渲染为 `data-render-typst=true`。这同时说明插件的宿主集成不是只在本地夹具里成立。另记录一条流程经验：`Alt+P` 可直接打开设置（不必走主菜单的多级点击），但要进入插件设置页仍需集市面板的标签切换，本轮仍未打通——因此**预设备份/恢复的界面流程在第二宿主上仍未验证**，我没有把它计入完成。全量 2361/2361、严格类型通过；冻结归档未变。

自动续轮 203：**文档级导出在真实宿主跑通**（E1-07 的核心路径，此前只有本地假 DOM 证据）。流程：文档标题图标菜单 → 「Typst 公式文档导出：…」→ 快照「成功 3/3 · 失败 0」→ 下载。**紧凑 ZIP**：25,742 字节，含 `index.html`、`report.json`、`formula/f1..f3.svg`，HTML 无外部 http 引用。**便携 HTML**：32,860 字节，3 个内联 `data:image/svg+xml;base64`，外部引用 0。记录中写明未做项：未与本地同文档导出的字节做比对，且只有一个文档三个简单公式。E1-07 状态行已补记，证据在 [second-host-document-export-20261206.json](evidence/E5-06/second-host-document-export-20261206.json)。过程说明：ego 的「等下载」在多步流程里会超时——导出其实是菜单 → 对话框 → 下载三步，必须先在对话框里点「下载」才触发。全量 2361/2361、严格类型通过；冻结归档未变。

自动续轮 202：补齐上一轮未验证的**代码块预览与导出**。把代码块属性设为 `data-typst-block-view=preview`（经 `/api/attr/setBlockAttrs`）并刷新后，预览宿主挂载成功、viewBox `0 0 720 25`；块菜单出现三个插件项，**真实点击「下载代码块 SVG」触发下载**（`typst-…-mxxfumt.svg`），PNG 2× 导出 720×25 / 2,202 字节。E3-06 状态行已补记。同时记录一处**调试钩子的局限**（非产品缺陷）：`__typstNextExport.download(block,"svg")` 返回 `no-render`，因为它读的是数学选择器；真实块菜单走块选择器，工作正常——两者差异已写进证据的 `hookLimitation`。全量回归与严格类型通过；冻结归档未变。

自动续轮 201：第二宿主扩展到**行内公式与代码块**，并把证据挂到父任务。行内：`\t{a+b}` 与 `\t{sqrt(2)}` 两项均 `data-render-typst`、shadow 内有 SVG、零 KaTeX 回退。代码块：插件识别到 `data-typst-block=1`，但预览面板本次未挂载——预览需要一次视图/动作切换，我没有驱动它；由于块菜单的导出项以「已有预览」为前提，这组入口本轮未验证，已如实写进证据的 `inlineAndCode.codeBlock.note`。E1-01 状态行补上第二宿主证据（含矩阵/CJK/积分渲染与真实浏览器 PNG+编号导出），并记录同轮修掉的非安全上下文退化。全量回归与严格类型通过；冻结归档未变。

自动续轮 200：把第二宿主从「我手工跑通」推进到「可复跑 + 已写进部署文档」。① 新增 [`scripts/test/second-host-kernel-probe.mjs`](../../scripts/test/second-host-kernel-probe.mjs)：检查内核版本、**私有文件缺失返回 202+code 404**（插件依赖的语义）、建文档并回读公式源；实跑 4/4 通过，收据存 [second-host-kernel-probe-20261206.json](evidence/E5-06/second-host-kernel-probe-20261206.json)。② `RELEASE-RUNBOOK.md` 增加「第二宿主验证」小节：隧道到 `localhost`（安全上下文）→ 内核探针 → 浏览器侧断言清单（`data-render-typst`、无 `data-typst-katex-fallback`、shadow 内有 `<svg>`、`__typstNextExport.downloadPngWith`）。③ README 中英与 `USAGE.md` 排障表补上**安全上下文**说明：Docker/内网以 `http://<内网IP>:6806` 打开会退回 KaTeX，并给出三条可行替代。新增 2 项回归（探针契约与手册边界）。全量 2361/2361、严格类型通过；门禁此前已复跑 ok（`a21033eb…`），冻结归档未变。

自动续轮 199：在第二真实宿主上补齐**更硬的用例**并修掉它暴露的可用性缺口。① 新建 `/second-host-hard-cases` 文档（矩阵、带大分数的分式、积分、以及中文公式文本），3/3 全部由真实 Typst Worker 渲染、零 KaTeX 回退，viewBox 分别为 `0 0 85 34`、`0 0 76 35`、`0 0 111 14`；② 用 `window.__typstNextExport` 在**真实浏览器**里做导出：SVG 读取 85×34、PNG 1×/3× 均成功（1557 / 5856 字节），并实测了 D4 的编号图像——**普通 111×14 / 带编号 171×14（+60）**，这正是本地假 DOM 拿不到的行为级证据；③ 针对上一轮发现的**安全上下文**缺陷，在 `runtime-assets.ts` 导出 `webCryptoUnavailable()` 与可操作提示，并让诊断面板在 WebCrypto 失败时追加「当前页面不是安全上下文，请改用 https 或 localhost，或用桌面客户端」。新增 3 项回归，全量 2359/2359、严格类型 0、门禁 ok（归档 `a21033eb…`、对账 ok）。证据见 [second-host-rendering-20261206.json](evidence/E5-06/second-host-rendering-20261206.json) 与两张截图。冻结归档未变。

自动续轮 198：**第二真实宿主渲染成功**（第一次真实跨机验证）。你在隔离实例里手动启用插件后，我继续采集：样式标签注入、`__typstNextRenderMode` 可用、模式设为 `typst-first`，通过 API 创建的文档里两个块公式 **`data-render-typst` 均置位、零 KaTeX 回退**，阴影根内 SVG 的 viewBox 分别为 `0 0 67 12` 与 `0 0 50 34`，截图存证 [second-host-typst-rendered-20261206.png](evidence/E5-06/second-host-typst-rendered-20261206.png)。**副产品是一个实质缺陷**：从 tailscale 的**明文 HTTP** 打开时，插件报 `Verified Worker assets require WebCrypto SHA-256`——因为 `crypto.subtle` 只在安全上下文可用，而资产校验依赖它。经 SSH 隧道改用 `localhost`（`isSecureContext=true`）后立即正常。这意味着 **Docker/LAN 部署用 `http://<内网IP>:6806` 从浏览器访问时，插件会退化为 KaTeX**；Electron 桌面与 `localhost` 不受影响。已在[渲染证据](evidence/E5-06/second-host-rendering-20261206.json)中记为 `insecure-context-blocks-worker`。另需如实记录：我做隧道时最初把本地端口指向了 127.0.0.1:6806，**误打开了你在运行的真实实例界面**（只读浏览，未创建或修改任何内容），随后立即切到隔离容器的地址；用户实例与 `/opt/siyuan` 始终未被写入。冻结归档未变。

自动续轮 197：继续第二宿主。改用**真实点击**（`ego_click` 的 css/xpath 定位）驱动 UI，确认「主菜单 → 设置」能打开对话框，但左侧标签页的切换在本次会话里没有生效（点「集市」时内容仍是「行为」/「文件历史」）。更关键的发现来自内核 API：`/api/petal/setPetalEnabled` 会返回**完整的 petal 记录（含插件 JS 包体）**，但记录带 `incompatible: true`，而 `loadPetals` 返回空——前端据此跳过加载。已排除三种可能：平台声明（远端副本改成 backends/frontends `["all"]` 后仍 true）、文件缺失（plugin.json 200）、插件自身缺陷（从用户工作区复制的对照插件同样如此）。下一步实验：装一个**最小假插件**（`minAppVersion 0.0.1`、平台 all），看内核是否仍标 incompatible，从而把该标志的成因与插件内容分开。本轮未在远端做任何安装或配置写入，仅改了两个**临时工作区副本**。收据已更新。冻结归档未变。

自动续轮 196：**首次使用远端第二宿主**（按你的授权：临时容器 + tailscale 监听 + 本机 ego 浏览器）。在 `ts.leonhardt.tech` 上以全新工作区 `/tmp/siyuan-verify-165645/workspace` 起了一次性容器（镜像 `siyuan:v3.8.12-p8`，只监听 tailscale `100.82.42.46:16806`），**未触碰** `/opt/siyuan/workspace` 与在运行的用户实例。已核实：内核版本 `3.8.12`；`/api/file/getFile` 对缺失路径返回 **HTTP 202 + code 404**（正是插件依赖的语义）；petal API 字段要求（`frontend` / `packageName`）与 `setPetalEnabled` 返回完整记录；本机 ego 浏览器可打开其桌面 UI 与设置对话框。**未完成**：插件未被激活——内核始终把记录标为 `incompatible: true` 且 `loadPetals` 返回空；用**从用户工作区复制来的对照插件**同样如此，说明问题在这个隔离实例而不在插件本身。下一步改用**真实点击**驱动「设置 → 集市 → 已下载」（我用合成事件点标签页没切换成功）。收据见 [second-host-probe-20261206.json](evidence/E5-06/second-host-probe-20261206.json)，截图留在 `/tmp/second-host-siyuan-3812.png`。全量 2356/2356、冻结归档未变。

自动续轮 195：**执行双根重建实验**（这是 E5-02 一直缺的实测）。用同一套固定输入与工具链，在两个**不同绝对路径**、各自 `unshare -n` 隔离下各构建一次：胶水字节完全相同，但 cargo 产物与两个 WASM 均不同，未优化 WASM 相差 34,472 字节。**原因已定位并量化**：构建把绝对构建根嵌进了二进制——该路径在产物中出现 **1,646 次**，且 A 根的路径只出现在 A 的产物里；这解释了体积差，也说明差异发生在 `wasm-opt` **之前**，不是优化器不确定性。结论：换根位级一致**不成立**；可行出路是 `--remap-path-prefix` 归一化（尚未试验，且随包 WASM 当初未这样做，不能冒充）。证据见 [two-root-rebuild-20261206.json](evidence/E6-02/two-root-rebuild-20261206.json)，E5-02 状态行已补记。另外，对用户提供的远端环境做了**只读**盘点：Debian 13、2 核 / 3 GB、docker 可用、`unshare -n` 可用，且已存在 `siyuan:v3.8.12-p8` 等容器镜像（含 stock 与多个补丁版）——这为「第二真实宿主」提供了现实入口，下一步先做只读可行性核查。

自动续轮 194：**执行三项用户决定**。① D5 已实现：`release.yml` 的 validate 作业计算并输出 `stageDigest`，publish 作业下载 artifact 后重算并**比对**，缺值或不等即停（`refusing to publish an unbound stage` / `does not match the validated`）；回归同步扩展。② 按授权把候选记录**落进仓库**：`prepare-candidate --apply` 写入 `final-candidate.json` 与 `source-offer-pair.json`，就绪报告由 3/12 变为 **5/12**（新增 `candidate-archive` 与 `source-offer`），策略闸门等 7 项仍缺。③ 用户提供了远端环境 `ssh root@ts.leonhardt.tech -p 2026`：只读探测为 **Debian 13 / x86_64 / 2 核 / 3 GB / 9.8 GB 可用 / 已有 docker**，这为「第二真实宿主」与「隔离构建」提供了现实入口，下一步会先做只读可行性核查再动。过程修正：release.yml 变更使基线摘要过期（已被 `current-baseline-sync` 拦下，已重生成）；就绪回归按新事实更新为「候选与配对不得再报缺失、策略闸门必须仍报缺失」。全量 2356/2356、严格类型通过；冻结归档未变。

自动续轮 193：把上一轮的四项修复**做成可行为测试的模块**，并重跑整链。证据判定从 `release-readiness.mjs` 抽到 [`scripts/publication/readiness-checks.mjs`](../../scripts/publication/readiness-checks.mjs)，就绪报告改为导入它；新增 [5 项行为测试](../../tests/build/readiness-checks.test.mjs)，逐条喂入「空物件、缺字段、全大写摘要、空 SPDX、零包、演练有失败步骤」等样本，确认这些**看起来像证据**的记录都会被拒。原有的源码形状断言改为只钉「就绪报告确实用了这些判定」，避免用 grep 冒充行为验证。随后重跑整链（`prepare-candidate`）：归档 `ed3936d2…`（67 文件）、`npmStageDigest 37212a69…`（64 位、含 `package.json`）、SBOM 4 包、配对 pass、对账 ok，仍零写入受版本控制路径。全量 2355/2355、严格类型通过；冻结归档未变。

自动续轮 192：**独立复核返回，四项发现全部修掉**。第一次实例（高风险档、另一路由）两次无结论失败，按接续规则恢复失败后改用经济档重派替代实例；替代实例用构造性方法逐项实测，给出 `findings-open`：**F1（中）** `stageDigest` 漏掉 `package.json`——而它随包发布，注入 `dependencies` 后结构校验与摘要都不变（现已把 `package.json` 纳入摘要，干净 vs 注入实测不同）；**F2（低）** 候选准备在嵌套校验失败时把 `npmStageDigest` 写成 `null` 仍生成记录（现改为 `readStageDigest()` 失败即 exit，绝不写记录）；**F3（低）** 形状校验比标签薄：空 `spdxVersion` 能过、候选记录可不带文件数与摘要（现要求 `SPDX-2.x`、非空 `packages`、正整数文件数、64 位摘要、演练每步 ok）；**F4（低）** 「不写仓库」措辞不精确（临时产物落在被忽略的 `tmp/`，现改为「不写受版本控制的文件」）。复核同时实测确认：候选准备的停止条件、空 JSON 不会通过证据校验、工作区守卫在构建前 exit 2、`notify_user` 用导入的 `showMessage`。收据已追加复核结论与修复状态。全量 2349/2349、严格类型通过；冻结归档未变。

自动续轮 191：派出一轮**独立复核**（针对最近五项发布工具链改动）。第一次实例（高风险档、另一路由）两次都在完成前失败、无结论；按接续规则先尝试恢复原实例，失败后在同一定义下改为经济档 reviewer 重派替代实例，未绕过任何拒绝。复核进行中；期间我自查了待核项的现场状态：就绪仍 3/12、仓库有 67 项未提交改动（本会话成果均在工作树内）。本轮不预写任何结论，等复核返回后据实记录。

自动续轮 191：对**整条准备链路**做一次端到端实跑（第 180–190 轮改了 `src/index.ts` 与多个脚本，之前的整链验证已过期）。`prepare-candidate.mjs` 一条命令跑完构建 → 门禁 → npm 暂存（含新的内容摘要）→ 冒烟 → 捕获 → 对账 → SBOM → 源码配对：归档 `ed3936d2…`（67 文件）、`npmStageDigest ca4fde82…`、SBOM 4 包、配对 `pass`（源码包 `c56c49d4…`）、对账 ok，且**未向仓库写入任何文件**。收据见 [candidate-prep-receipt-20261206.json](evidence/E6-02/candidate-prep-receipt-20261206.json)（含三份产物的摘要）。就绪仍为 **3/12**：链路能跑通不等于可以发布。全量 2347/2347、严格类型通过；冻结归档未变。

自动续轮 190：修 `local-verify` 的**迟失败**。复用已有工作区时，它会把整套构建跑完，直到 npm 暂存那一步才因「目录非空」失败——几分钟的构建白费，而且错误信息指向暂存而不是参数。现在在**开工前**检查工作区是否为空，非空直接 exit 2 并说明原因（收据与暂存产物会混两次运行）。实测：复用 `tmp/candidate-check` 立即被拒；新目录照常通过（归档 `ed3936d2…`、门禁 ok、冒烟 6/6、对账 ok）。回归补 1 项断言「守卫必须在第一个构建步骤之前」。全量 2347/2347、严格类型通过；冻结归档未变。

自动续轮 189：把上一轮发现的**发布关键路径改动**交回给你决定，而不是自己动手。新增待裁决 **D5**：`npm-stage --verify` 已有确定性 `stageDigest` 并记录在候选收据，但 `release.yml` 下载 artifact 后尚未比对，当前是「已记录、未强制」。选项 A 保持现状（不动关键路径，但替换/损坏无人发现）／选项 B 接进工作流（validate 产出摘要、publish 下载后重算比对、不一致即停），倾向 B，但改动只能靠 dry-run 验证，且发布当前被策略闸门挡住——这类改动应由你决定。另加 [3 项回归](../../tests/build/open-decisions-coverage.test.mjs)：每条裁决必须有状态、D5 必须保持「待裁决」并说明理由、已裁决项必须写明结论。全量 2346/2346、严格类型通过；冻结归档未变。

自动续轮 188：对抗审计转到**暂存链路**，发现一个实质缺口：`npm-stage --verify` 只做**结构**校验（禁路径、符号链接、清单身份、files 允许清单），把 `index.js` 追加一个字节后它仍然通过（67 文件，62,003,391 → 62,003,404 字节）。而发布流程正是「暂存 → 上传 artifact → 重新下载 → 发布」，结构通过无法说明下载回来的字节还是被验证过的那份。修法：`verifyNpmStage` 增加**确定性 stageDigest**（排序后的 `sha256  path` 行再取摘要）并由 CLI 打印；`prepare-candidate.mjs` 把它写进候选收据；新增回归断言「相同输入摘要相同、改一字节摘要必变」。实测：干净暂存 `12c47529…`，篡改后 `b727aec7…`。**仍未完成**：`release.yml` 下载 artifact 后还没有比对这一步，所以目前是「已记录、未强制」——已在手册与收据中写明。全量 2343/2343、严格类型通过；冻结归档未变。

自动续轮 187：给**就绪报告**本身加硬度。此前 `source-offer`、`final-candidate-sbom`、`upgrade-rollback-drill`、`candidate-archive` 四项只判断「文件是否存在」——一个空文件、或一份没写入结论的记录，就足以让报告翻绿。现改为**校验记录形状**：候选必须含 64 位 `archive.sha256` 且 `reconcile.ok === true`；源码配对必须 `verifier.pass === true` 且候选与源码包摘要都是 64 位；SBOM 必须有 `spdxVersion` 与绑定归档摘要；宿主演练必须 `passed === true` 且带 `environment.host`。缺失或损坏的文件一律读作 `null`，不会抛错。新增 [2 项回归](../../tests/build/release-readiness-evidence.test.mjs)。当前仍为 3/12 就绪（那三项是清单存在/受门禁保护/复核通过）。全量 2342/2342、严格类型通过；冻结归档未变。

自动续轮 186：把对抗验证扩到**五项**并留下收据。对同一份真实候选分别做：篡改 dist 内编译器 WASM、只改 ZIP 内 README、往 dist 加多余文件、只改 dist 的 `plugin.json` 版本、以及上一轮的篡改署名文本——**五项全部被拒**（exit 1）。其中「版本篡改」最初被我的判据误记为未捕获，因为我搜的是消息里的 "version" 字样，而门禁实际报的是「dist/plugin.json differs from the source plugin.json」与「archive entry bytes differ」两条。这也说明为什么收据里要记**首条错误文本**而不是布尔值：布尔值让我差点误判门禁有洞。已补 1 项回归（合成夹具里改版本必须被拦），`check-release` 测试增至 40 项；收据见 [gate-adversarial-audit-20261206.json](evidence/E6-02/gate-adversarial-audit-20261206.json)。全量 2340/2340、严格类型通过；冻结归档未变。

自动续轮 185：对发布门禁做一次**对抗性验证**——外置候选里只改打包副本的一个法律文本，看它会不会漏。做法：复制上一轮的真实候选到 `/tmp/gate-hole-check`，只篡改 `dist/licenses/.../ATTRIBUTION.md`，再以 `--root <candidate>/dist --source-root .` 运行门禁。结果**当场报错**：`packaged … ATTRIBUTION.md does not match the source …（source 20b46aa1…, package 459c473c…）`，并同时报出归档与 dist 的 12 个字节差异。说明门禁确实以**仓库源码**为准比对打包副本，而不是拿候选自己跟自己比。已把该性质固化为回归（合成夹具里篡改 CSL 署名文本必须失败），check-release 测试增至 39 项。全量 2339/2339、严格类型通过；冻结归档未变。

自动续轮 184：把上一轮记下的**工具与文档不一致**真正修掉。手册曾写「`--source-root` 只有编程接口、没有命令行参数」——那是事实，但也说明工具缺一个显然该有的选项：校验外置候选时，`--root` 指候选 dist，源码侧无处可指。本轮给 `check-release.mjs` 增加 `--source-root`，并用本轮早前那次外置构建实测通过（`release check passed: siyuan-typst-math@0.1.0`，仅两条既有告警）。手册改为 `--root <candidate>/dist --source-root . --archive <candidate>/package.zip`，并写明漏掉该参数会得到一堆 ENOENT —— 那不是候选有问题。新增 [3 项回归](../../tests/build/check-release-cli.test.mjs)：参数被接受、缺值报错、手册必须给出该形式；并同步修正既有手册断言。全量 2338/2338、严格类型通过；冻结归档未变。

自动续轮 183：给提示系统加**反向约束**——「健康启动必须安静」。新增用例：干净宿主、无保存数据时启动，`notices` 必须为空数组。理由是：提示只有稀缺才有用。此前通道是断的所以从不打扰；修好之后如果到处弹，用户会重新学会忽略它——那等于把「可见」换成了「噪音」。同时对本轮多次改动的 `src/index.ts` 做端到端复核：`local-verify` 七步通过，归档 `ed3936d2…`（67 文件）、门禁 ok、冒烟 6/6、对账 ok。全量 2335/2335、严格类型通过；冻结归档未变。

自动续轮 182：把「提示通道」这件事**逐存储补齐并钉住**。既然 `notify_user` 之前完全不生效，那么依赖它的三条启动告警（预设不可识别、包注册表无效、字体注册表不可读）都从未到达用户——现在通道修好了，本轮补上**包注册表**的行为用例（此前从未被断言过），并把「四个存储各自都有用户可见提示」写成结构断言。顺带检查了其它 `globalThis` 用法：worker 侧的 `location`/`postMessage`/`performance` 都是真实的 worker 全局，无需改动。全量 2334/2334、严格类型通过；冻结归档未变。

自动续轮 181：沿同一条线查 `settings.json`，**挖出一个影响面更大的缺陷**。本意是给「渲染档位无法识别」补提示，结果发现提示根本不会出现：`notify_user` 通过 `globalThis.showMessage` 找宿主接口，而宿主是通过 `siyuan` 模块导出的，全局上并没有——于是**所有**调用 `notify_user` 的启动告警（包注册表无效、字体注册表不可读等）在生产里都退化成了 `console.warn`，用户从来看不到。测试里也一直是空的 `notices`，只是因为之前没人断言过。修法：`notify_user` 改用插件已导入的 `showMessage`，保留 try/catch 的「提示失败绝不打断加载」性质。同时补上渲染档位不可用的用户提示（此前只有 console.warn）。新增 [1 项通道回归](../../tests/build/notice-channel.test.mjs)（用注释无关匹配）与 1 个行为用例（档位无效 → 有提示且零写入）。全量 2332/2332、严格类型通过；冻结归档未变。

自动续轮 180：沿「不可见的安全等于没有」这条线，检查**字体注册表**。发现两件事：① 启动时读不到字体注册表只有 `console.warn`，用户界面无提示，表现为「导入字体凭空消失」；② 更隐蔽的是 `parseImportedFonts` **刻意宽容**——垃圾内容与「没有字体」都会塌缩成空列表，所以异常分支根本不会触发。修法：新增「规范空形状以外却解析出零字体」的判定并提示（含 `fonts.json` 与「不会覆盖原文件」），同时保留原 catch 分支的提示。过程中先踩了 TDZ（`notify_user` 在其声明之前的调用点被引用），改为直接使用模块导入的 `showMessage`。新增用例：注入不可解析的 `fonts.json` → 启动零写入 + 提示必须出现。全量 2330/2330、严格类型通过；冻结归档未变。

自动续轮 179：验证「旧版本遇到新数据」这一**降级场景**的实际行为，并补上一处**用户可见性缺口**。代码事实：启动时若预设版本无法识别，会按默认渲染且**不改写原文件**；保存前会重读校验，识别失败即拒绝写入（不覆盖）。这两点原本只有 `console.warn`，用户在界面上看不到任何解释——降级后会以为「预设凭空消失」。已在启动分支补 `showMessage`，明确告知「由更高版本写入或格式无法识别、已按默认渲染、不会覆盖原文件、可用升级前备份恢复」。新增 [`render-preview` 用例](../../tests/renderer/render-preview.test.mjs)：未来版本（v99）文档启动零写入、提示必须出现、用户改字段后保存仍然零写入且提示「未覆盖」。`ROLLBACK-COMPATIBILITY.md` 同步记录实测行为。全量 2329/2329、严格类型通过；冻结归档未变。

自动续轮 178：把「升级/回退演练」中**不需要宿主的那一半**真正执行了一遍，产物可复跑：新增 [`upgrade-rollback-drill.mjs`](../../scripts/test/upgrade-rollback-drill.mjs)，用合成 v3 文档走完 7 步——升级迁移、层不丢、保存写入当前版本、保存后可往返、**旧字节仍可加载**（即回滚/恢复备份成立）、更高版本被拒绝而非猜测、以及「升级前导出备份 → 回滚后恢复」这条逃生通道成立。收据见 [synthetic-upgrade-rollback-local-20261206.json](evidence/E6-02/synthetic-upgrade-rollback-local-20261206.json)。就绪报告的 `upgrade-rollback-drill` **仍报 MISS**，并在证据里注明：这是格式层演练，不安装插件、不跑两个版本。另加 [2 项断言](../../tests/build/upgrade-rollback-drill.test.mjs)：脚本必须可运行且 7 步全过、收据必须保留自身的「未覆盖项」。全量 2328/2328、严格类型通过；冻结归档未变。

自动续轮 177：补一份**回滚兼容性**说明 [`ROLLBACK-COMPATIBILITY.md`](ROLLBACK-COMPATIBILITY.md)。起因是想推进「升级/回退演练」这项发布前置，但它需要隔离宿主；本轮先把**不依赖宿主的那一半**做实：查清五个私有数据文件里只有 `presets.json` 带 schema 版本（当前 4），其余四个靠逐条校验而非版本号；而读取器对更高版本的行为是**拒绝猜测**——于是得出唯一真正的回滚风险：用户在新版本保存过预设后，旧版本会把 v4 判为未知版本而拒绝。据此把「升级前导出预设备份」写进发布要求，并在手册里加了对应小节。新增 [4 项断言](../../tests/build/rollback-compatibility.test.mjs)固定本文依赖的代码事实（版本号、拒绝分支、五个文件名、其它存储仍无版本字段），文档一旦与代码脱节就会失败。全量 2326/2326、严格类型通过；冻结归档未变。演练本身仍缺隔离宿主。

自动续轮 176：复核发布链路的**准入闸门**，确认没有「只凭手动触发就能发布」的缺口：`release.yml` 的 publish 作业仅有 `needs.plan.outputs.canPublish == 'true'` 一个条件，而 `canPublish` 需要 `reasonCodes` 为空——其中既包含发布输入必须为 `requestedPublish === true`（`manual-publish-not-requested`），也包含五项策略闸门。既有回归已覆盖字符串 `"true"`、错误标签、非字符串标签等边界，故未改动代码。同时把 E6-02 状态行补上本轮三块实证（源码包重建与配对干跑、不可字节复现但功能等价、手册与候选准备命令），保持状态表与证据一致。就绪仍为 **3/12**；全量 2322/2322、严格类型通过；冻结归档未变。

自动续轮 175：把手册 A 段的剩余手工步骤**收进一条命令**：新增 [`prepare-candidate.mjs`](../../scripts/publication/prepare-candidate.mjs)——依次跑驱动验证、生成绑定该构建的 SBOM、跑源码配对验证器，然后把 `final-candidate.json` 与 `source-offer-pair.json` 写进**工作区**。**默认不写仓库**：`--apply` 才复制到 `docs/engineering/evidence/E6-02/`，因为这两个文件正是就绪报告的判定依据，不能让一次构建自动把「候选已就绪」变成事实。脚本还断言：任一步失败即停、且不留下候选记录。实跑（`tmp/candidate-check2`）：`pass`、门禁 ok、冒烟 6/6、对账 ok、归档 `31e2b1cd…`、SBOM 4 包、配对 `pass`、源码包 `c56c49d4…`。过程中修了两处自身缺陷：收据没有 `pass` 字段（改为断言每步 exit 0 且对账 ok），以及重复使用同一工作区会导致 npm 暂存目录冲突（现已验证新工作区语义）。另加 [4 项安全回归](../../tests/build/prepare-candidate.test.mjs)：默认不写仓库、未对账即拒、记录声明「不授予发布权限」、记录名与就绪判定一致。全量 2322/2322、严格类型通过；冻结归档未变。

自动续轮 174：**照着手册真的跑了一遍 A 段**，结果又抓出两处错误——这正是写手册后必须实跑的原因。① 手册原来写 `check-release.mjs --root <外置目录>`：实测直接 34 个错误，因为 `--root` 指**仓库根**（要读 `<root>/public/licenses/**` 与 `<root>/scripts/assets-lock.json`），而 `--source-root` 只有编程接口、没有命令行参数；② 因此 A 段重写为**一条驱动命令** `local-verify.mjs --out tmp/release-candidate-<stamp>`，它内部以仓库源码为准完成构建、门禁、npm 暂存、冒烟、捕获与对账，并把合并收据写进同一工作区。实跑结果：`pass: true`、门禁 ok、冒烟 6/6、`reconcile.ok: true`、归档 `31e2b1cd…`；随后按手册跑 `sbom.mjs`（4 包、无缺许可）与源码配对验证器（`pass: true`，配对对象同一归档）。顺带修了两处：给 `sbom.mjs` 补真实 CLI 后测试仍要求旧参数表述，已改为断言新指引；`DELIVERY-PLAN` 里指向手册的相对链接写错一级目录，被文档链接回归当场拦住。全量 2318/2318、严格类型通过；冻结归档未变。

自动续轮 173：写**发布执行手册** [`RELEASE-RUNBOOK.md`](RELEASE-RUNBOOK.md)，把「获准发布时该做什么」变成可照做的顺序清单：A 段（候选准备，可反复）——隔离构建、发布门禁、npm 暂存校验、捕获与对账、SBOM、候选归档登记、源码配对；B 段（发布，需明确授权）——策略闸门由发布者更新、`workflow_dispatch` 显式 `publish=true`、发布作业只下载产物不重建、以及 npm/GitHub/源码要约三项发布后回读；最后写明失败处理与「不得为提高通过率而放宽判据」。写的过程中发现两处**我自己编错的命令**：`check-release.mjs` 没有 `--require-legal`，`module-ledger.mjs` 也没有 `--capture` CLI。已改正，并顺手给 `sbom.mjs` 补上真实 CLI（`--capture/--out/--name`），让手册里每条命令都能跑。另加 [5 项回归](../../tests/build/release-runbook.test.mjs)：脚本存在、干跑不得冒充最终配对、不得承诺可复现构建、发布权限留在发布者、且手册不得点名工具不接受的参数。全量 2318/2318、严格类型通过；冻结归档未变。

自动续轮 172：**对当前基线做独立复核**，并按复核结果补两项实质缺口。reviewer 逐项复算了身份、计数（25 资产 / 23 字体 / 2 WASM / 56,614,470 字节，并同时对照锁与磁盘）、七项策略镜像与六个摘要，结论「无过期值」，但指出：F2 没有任何自动化门禁跑生成器的 `--check`（正是旧基线那种静默过期），F3 缺显示名、包许可、许可文本清单与多数策略字段。本轮处理：① 新增 [`current-baseline-sync`](../../tests/build/current-baseline-sync.test.mjs)，在单元车道里执行 `--check`，漂移即红；② 生成器补齐 `displayName`/`displayNameZh`/`license`/`description`/`homepage`、许可文本清单（26 文件 / 12 份声明类文本）、以及 `schemaVersion`/`targetRepository`/`packageName`/授权在场/账号前置数量/`publisherDecisionIds`，并加 3 项断言固定。F4（工作树未提交、HEAD 落后）记为**限制**而非缺陷：快照只认证当前工作树。收据见 [baseline-review-20261206.json](evidence/E0-01/baseline-review-20261206.json)。全量 2313/2313、严格类型通过；冻结归档未变。

自动续轮 171：**把 SBOM 链路在本地构建上跑通**（此前只有生成器与判据，没有针对当前树的真实产物）。做法：直接用 `local-verify` 产出的模块账本（`capture.json.modules.json`）与 `bun.lock` 摘要，为每个包补上 `package.json` 里的声明许可，经 `assembleSbom` 生成 SPDX-2.3 清单，并绑定归档摘要与账本摘要。结果：**4 个包**（`@myriaddreamin/typst.ts`、`-web-compiler`、`-renderer` 均 0.6.1-rc3，`idb` 7.1.1），全部带 purl+checksum 与声明许可。证据见 [sbom-local-build-20261206.json](../../docs/licenses/sbom-local-build-20261206.json)。就绪报告同步区分「本地构建 SBOM」与「获准候选 SBOM」：`final-candidate-sbom` 仍报 MISS 并说明已有的是临时构建件。过程中先踩了一次结构误读（把账本当成 `{stage: {modules}}` 嵌套，实际是既有 schema），改为直接复用账本后一次通过。全量 2309/2309、严格类型通过；冻结归档未变。

自动续轮 170：**把新补充包与本地构建件跑通配对验证器**，这是 OBL-15 第一次走到「可配对」这一步。为让既有验证器（硬编码 `e105-rc3-warning-source/` 结构）能校验新包，我按其约定重组了归档内布局：基础源码归档放在根、两个补丁与 **CSP 前的胶水**放 `patches/`、斯洛伐克原文放 `supplemental/`，并保留 `MANIFEST.json` 与重建收据。同步把 `public/licenses/typst-sdk/COMPILER-REBUILD.json` 的 `sourceSupplement` 指向新包（`c56c49d4…`、123,972,928 字节），用 `supersedes` 记录旧摘要与替代原因，并写明「字节不可复现、功能等价」的口径。验证器结果 **pass**：补丁/胶水/断字原文/嵌套归档/Cargo.lock 溯源/五个 MPL crate（139 个文件）/CSL 81+56 全部一致，`archiveEntries` 为外层 16、嵌套 34,389。收据见 [source-offer-pair-dryrun-20261206.json](evidence/E6-02/source-offer-pair-dryrun-20261206.json)。就绪报告据此**区分干跑与最终配对**：`source-offer` 仍报 MISS 并注明「已有本地干跑通过，但用的是临时构建而非候选件」。全量 2309/2309、严格类型通过、门禁 ok（归档 `31e2b1cd…`）；冻结归档未变。

自动续轮 169：修一处**负载敏感导致偶发失败**的测试。全量运行时 `E1-03` 的「双根扫描 + observer 排空 1152 个候选」一度失败，但单独运行（9.8 秒）与随后两次全量都通过——原因是该用例给排空阶段设了 12 秒预算，在全套并行 + 机器刚跑完 WASM 重建的负载下会被超过。已把预算提到 30 秒，并在注释里写明：断言针对的是槽位记账与最终状态而不是速度，若今后要提高必须有实测依据。连续两次全量 **2309/2309 全绿**，严格类型通过；冻结归档未变。这类「偶发红」如果不处理，下一次真失败会被当作噪声忽略——那比失败本身更危险。

自动续轮 168：**重建 OBL-15 缺失的那份对应源码补充包**。此前的 `beef6323…` 已随临时目录消失且无法复算，本轮用仍存在的输入重新组装：基础源码归档（`f98ecc24…`，124.6 MB）、两个确切补丁（`c87f76df…`、`d3dc4b27…`）、离线重建脚本（`b9f58ac5…`）、工具版本与哈希收据、以及 hypher 的斯洛伐克模式原文。**独立核对了那份常被误解的文件**：文档固定的 `typst/hypher@6b40344` 版本是 **GPL-2.0-or-later**、20,919 字节、`a3d18dad…`，与现在 tex-hyphen master 上同名文件（20,883 字节、标注 MIT）**不是同一份**——我按文档钉死的提交取，摘要逐字节吻合。归档 123,966,025 字节、SHA-256 `6918dc17…`，含 17 个成员；我从归档内**回读全部 10 个暂存成员**逐一校验，0 处不符，`MANIFEST.json` 在位。证据见 [source-offer-supplement-20261206.json](evidence/E6-02/source-offer-supplement-20261206.json)。**仍未完成**：未上传、未与候选 ZIP 跑配对验证器、未获发布者许可判断——因此 OBL-15 仍开着。全量 2309/2309、严格类型通过。

自动续轮 167：给「不可复现」补上**功能等价**证据，避免结论被误读成「重建版不可信」。做法：用两件 WASM（随包件与本次重建件）分别编译同一公式，并以**同一个渲染器**渲染，比较用户可见输出。结果：向量容器字节不同（同为 4450 B、摘要不同），诊断均为 0，但**渲染出的 SVG 逐字节相同**（19,731 B、`3d2ee0ab…`）；137 个 CSL 归档文件在两件 WASM 内都在，CC BY-SA 原文各 136 次。已写入[可重复性证据](evidence/E6-02/compiler-reproducibility-20261206.json) 的 `functionalEquivalence`，并在 `CORRESPONDING_SOURCE.md` 横幅补一句。结论口径明确为「在已测输入上功能等价」，**不**声称普遍等价——一个公式不足以证明全部。过程中修了两处脚本问题（渲染器必须在设置 fetch 桥之后再导入；`getModule` 不被 wasm-pack shim 采用）。全量 2309/2309、严格类型通过；冻结归档未变。

自动续轮 166：**第一次真正重建随包编译器 WASM**，并发现一个重要的负面事实。本机具备 rustc/cargo/rustup；我用仓库里已归档的官方工具包在 `/tmp` 装出 rustc 1.88.0（版本串与重建脚本要求逐字一致），并从既有归档解出 wasm-bindgen 0.2.100 与 binaryen wasm-opt 123（版本串核对通过），随后在 `unshare -n` 隔离下运行 [`scripts/test/rebuild-typst-rc3-warning-candidate.sh`](../../scripts/test/rebuild-typst-rc3-warning-candidate.sh)：源码归档 `f98ecc24…`、补丁 `c87f76df…`、Cargo.lock `37534dbc…` 全部校验通过，351 个 crate 编译完成后产出 WASM。**结果：生成的胶水哈希与记录一致（`13873a60…`），模块导入 80 / 导出 56 与随包件完全相同、无增删；但 WASM 字节不同**（本次 21,676,568 B vs 随包 21,678,478 B，差 1910 字节；既有证据里的基线重建也与随包件差 115 字节）。结论：**该工具链下不能声称字节级可复现**。已写入 [可重复性证据](evidence/E6-02/compiler-reproducibility-20261206.json)，并在 `CORRESPONDING_SOURCE.md` 加同日横幅：§6 要约只能建立在「随附实际使用的源码、补丁与工具记录」上，「重建即通过」的门禁必须比较模块接口 + 功能冒烟，而不是比哈希。全量 2310/2310、严格类型通过；冻结归档未变。

自动续轮 165：OBL-14 的清单复核**走完四轮，末轮 pass**。第三轮把范围收窄到「locale `updated` 与 schema 覆盖」，四项指定检查全部通过（56/56 updated 与 crate 逐字符一致、11×56 与 12×81 字段逐一存在且往返值相等、137 条与 manifest 摘要不变、49 条 URI 逐行一致），同时挑出 F1：我上一轮加的括注「去重后为 20 人」把**姓名串**当成了**人数**——实际 20 个姓名串、**19 个不同 URI**，因为 `Rintze Zelle` 与 `Rintze M. Zelle` 共用同一 URI。已改为明确写出 49/20/19 三个数并说明共用关系。第四轮只核这一句，复算后给出 **pass**。就绪报告随之 3/12（`obl14-review` 转为通过），并在回归里**同时断言两件事**：通过的复核不得再报缺失，且 `PUBLICATION_POLICY.json` 的 `openObligations` 必须仍含 OBL-14——**复核通过不等于义务关闭**（还需发布者判断与候选归档）。全量 2309/2309、严格类型 0、门禁 ok 零错误（归档 `59a89413…`、67 文件、对账 ok）。冻结归档未变。

自动续轮 164：把第三处缺陷的教训变成**通用不变量**，并派出第三次复核（进行中）。新增断言：`SOURCE.json` 里 `extraction.fields`（样式）与 `extraction.localeFields`（locale）声明的**每个字段**，必须真的出现在对应类型的**每一条记录**中——本地实测当前缺口为零（locale 11 个字段 × 56 条、样式字段 × 81 条）。这条断言是通用的：以后再加字段，忘了补数据会立即失败，不必依赖人再复核一遍。全量 2309/2309、严格类型通过；第三次复核已派出（只读，逐条比对 crate 的 locale `updated` 与 56 条记录、并回归确认前两轮成果未被破坏），结果未回，本轮不写入任何结论。冻结归档未变。

自动续轮 163：第二轮独立复核**又查出一处**——我上一轮的修正不完整。我把 `updated` 加进了 `SOURCE.json` 的 `extraction.localeFields`，却**没有加进 56 条 locale 记录本身**，于是「声明 schema」与「实际数据」自相矛盾（0/56 有该字段）。正文描述是对的，机器可读记录撑不住它。已修：56 条 locale 记录补上规范化 ISO-8601 `updated`（与样式侧同形），并新增回归断言「声明的字段必须真的出现在每条记录里」。复核同时确认上一轮修正 #1 完全成立：49 条 URI 与 crate 逐条集合一致、附录 6 列 49 行编号连续、正文 45+4 与 JSON 一致、137 条 manifest 仍可复算、样式/locale 两张表未被破坏。另按其观察改进口径：附录明确「49 条署名者条目，去重后 20 人」，避免把条目数读成人数。验证：全量 2308/2308、严格类型 0、门禁 ok 零错误（归档 `1384b0fd…`、对账 ok）。收据结论仍为 `findings-fixed-pending-review`；OBL-14 未关闭。

自动续轮 164：**修掉独立复核查出的两处缺陷**。① `ATTRIBUTION.md` 新增「署名者 URI（49）」附录：81 个样式里 45 位、56 个 locale 里 4 位，逐条列出 name 与 uri（原文照录），并改写原先「没有 uri」的错误陈述；② locale 字段描述补上 `updated`（56/56 都有），`SOURCE.json` 的 `extraction.localeFields` 同步记录；③ `SOURCE.json` 新增 `personUris`（49 条）并**删除**「author/contributor uri 缺失」这条错误记录，改为只保留「无逐条上游提交号」。数据来自我重新下载的 crate（sha256 `95490755…`，343788 字节）并用自写 RFC 8949 解码器解出的 232 位样式署名者与 108 位 locale 译者。新增 2 项回归固定这些事实：附录必须列出全部 49 条 URI、「没有 uri」这一错误陈述不得回归、locale 描述必须提到 updated。完整验证：全量 2306/2306、严格类型 0、门禁 ok 零错误（归档 `af05745b…`、67 文件、对账 ok）。复核收据结论改为 `findings-fixed-pending-review`，并写明**尚未经独立复审**、冻结包仍是旧版。就绪仍为 2/12，OBL-14 未关闭。

自动续轮 163：**独立复核返回，并查出两个真实缺陷**。我用 `team_delegate` 派出的只读 reviewer 逐条核对了 CSL 署名清单，结论是「清单与其来源高度一致，但有两处事实陈述错误」；我随后**自己重新下载 crate 并用自写的 RFC 8949 解码器复算**，两项发现全部复现：① **实质问题**：清单称「每个作者只有 name、部分 email、没有 uri」，实际 81 个样式的 232 位署名者中 **45 位带 uri**（分布在 34 个文件），56 个 locale 的 108 位译者中 **4 位带 uri**；这些 URI 被提取脚本丢弃，而文档把它当成「不存在」陈述——按 CC BY-SA 3.0 §4(c)，来源提供的 creator URI 应当保留；② **轻微**：清单称 locale 的 `<info>` 只有 translator 与 rights，实际 56/56 还有 `updated`，而 SOURCE.json 为样式记录了 updated、为 locale 却未记录。复核同时确认了更强的一面：137 个 cbor **整文件逐字节**存在于编译器 WASM、渲染器 0 个；CC BY-SA 原文恰好出现 136 次；81/81 CSL id 与 56/56 探针命中。已写入 [独立复核收据](evidence/E6-02/obl14-independent-review.json)，结论记为 `findings-open` 并列出必要修复；同时把就绪报告的 `obl14-review` 判定收紧为「结论必须是 pass」——只有记录不算通过。全量 2304/2304、严格类型通过；冻结归档未变。下一轮修复清单本体（补 URI 附录、改正两处陈述、重跑门禁）。

自动续轮 162：就绪报告补两项与 OBL-14 直接相关的检查，并派出**独立复核**。① `obl14-list-shipped`：署名清单 `ATTRIBUTION.md`/`SOURCE.json` 必须存在于源码树；② `obl14-list-in-gate`：这两个文件必须仍在发布门的字节级随包一致性清单里（`scripts/check-release.mjs`），否则「清单随包」只是口头承诺。当前 2/12 就绪，收据已刷新。同时按团队流程用 `team_routes` 预检 reviewer 路由后 `team_delegate` 派出**只读独立复核**：要求逐条验证清单的事实性断言（条目数、来源 crate 与摘要、CC BY-SA rights 计数、81 个 CSL id 与 56 个 locale 是否真在编译器 WASM 内、渲染器不含该数据），并明确「无法联网核实的项标为未独立验证，不要猜」。复核尚未返回，**本轮不写入任何复核结论**，也不会在结果回来前创建 `obl14-independent-review.json`。全量 2304/2304、严格类型通过；冻结归档未变。

自动续轮 161：收紧就绪报告并顺带修掉一批「证据指向已删除日志」。① `source-offer` 判定从**文本启发式**改为要求配对验证收据 `evidence/E6-02/source-offer-pair.json`——散文写对而归档已不在的情况真实发生过，不能靠读文档判断；② 把证据指针检查扩展到 `{ file, sha256 }` 这种嵌套形态，随即暴露 10 份收据指向已被清理的 `tmp/` 原始日志（E0-04 配对收据、E1-03/E1-04/E1-06/E1-07 生命周期与导出收据、E2-02 草案等）。这 10 份均已补 `rawMissing`/`reportMissing` 与说明：**保留结论、产物身份与观察，注明原始日志不可读**，未改动任何结论。③ 计划抬头新增一行指向就绪报告。全量 2304/2304、严格类型通过；重生成收据仍为 0/10；冻结归档未变。

自动续轮 160：把「发布前还缺什么」从散文变成**可计算的报告**。新增只读脚本 [`scripts/publication/release-readiness.mjs`](../../scripts/publication/release-readiness.mjs)：十项前置逐条判定（五项策略闸门、对应源码要约、OBL-14 复核记录、最终候选 SBOM、升级/回退演练记录、最终候选归档记录），`--json` 输出机器可读，`--require-ready` 未就绪时 exit 1。**刻意的设计**：报告不含时间戳（要求逐字节可复现），且「仓库根存在 package.zip + dist」**不算**候选——那两个是冻结历史包与陈旧构建；候选必须有独立记录文件。首跑结果 0/10 就绪，收据存于 [release-readiness-20261206.json](evidence/E6-02/release-readiness-20261206.json)。过程中修了两处我自己的错误：字段名写成 `totalTasks`（实际是 `requiredTasks`），以及初版把根目录既有包当作候选而误判 ok。另加 [2 项回归](../../tests/build/release-readiness.test.mjs)：未就绪时必须如实报告、且两次输出必须逐字节相同。全量 2304/2304、严格类型通过；冻结归档未变。

自动续轮 159：把上一轮手动的变异测试**固化成可重复命令**。新增 [`scripts/test/mutation-check.mjs`](../../scripts/test/mutation-check.mjs)：内置三项变异（编号宽度赋值、恢复回读比较、手册菜单标签），`--run` 逐个改坏 → 运行对应守卫 → 要求失败 → 在 `finally` 里从备份还原并**用 SHA-256 核对**，还原不一致以 exit 3 中止；`--only` 可单项运行。每项变异要求目标字符串在文件中**恰好出现一次**，源码移位就拒绝并提示修脚本，而不是猜位置。实跑结果：三项全部被守卫拦住（`2/1`、`6/1`、`1/1` 的 pass/fail 分布），`sha256sum -c` 确认 `src/index.ts` 与运行前一致。另给脚本本身加 [3 项安全回归](../../tests/build/mutation-check-script.test.mjs)（必须在 finally 还原、还原失败要中止、默认只列不跑），并在 `docs/TESTING.md` 新增 §12 说明它**不在**单元测试范围内（会改受控源码）。全量 2302/2302、严格类型通过；冻结归档未变。

自动续轮 158：用**变异测试**验证守卫真的会拦人，并因此发现自己的注释剥离仍有盲点。第一次变异（把编号宽度赋值改成行内注释 `svg = …; // width = …`）**没有让守卫失败**——原因是我上一版的 `codeLines` 只丢弃整行注释，行尾注释仍被当成活代码。已改为逐字符扫描并剥离行内 `//` 与 `/* … */`，同时**尊重字符串字面量**（`"https://…//path"` 不被误剥）。随后重跑三项变异，全部按预期变红：编号宽度赋值被注释（编号接线守卫 1 项失败）、恢复回读比较被短路（备份接线守卫 1 项失败）、菜单标签被注释（手册标签守卫 1 项失败）；每次变异后都从备份还原并用 `diff -q` 确认字节一致。自测补 2 项（行内注释、字符串内的注释符）。全量 2299/2299、严格类型通过；冻结归档未变。

自动续轮 157：把「注释不算证据」推广到其余结构断言。三处改造：① 发布工作流断言（`workflow-refs`）改用 YAML 注释规则——`# run: …` 这类注释不再能满足「发布前仍跑某脚本」的断言，同时「publish 不得重建」的禁止项也不会被注释里的字样误判；② 手册菜单标签断言（`usage-menu-labels`）只认活代码，避免「标签被注释掉但表格仍通过」；③ 新导出使用检查（`new-export-usage`）只在活代码里判断是否被使用。全量 2297/2297、严格类型通过；冻结归档未变。至此本会话新增的结构断言全部走同一套注释无关匹配。

自动续轮 156：修上一轮暴露的同类问题——**结构断言会被注释满足**。`includes(snippet)` 对「被注释掉的代码」同样返回真，因此编号导出与预设备份两组接线断言可能在行为已删除时仍然通过。新增 [`tests/build/source-assertions.mjs`](../../tests/build/source-assertions.mjs)：`hasCode`/`indexOfCode` 只在**非注释行**上匹配（TS 的 `//`、`/*`、`*` 与 YAML 的 `#`），并把两组断言全部改为使用它；顺序比较也随之换用 `indexOfCode`。另外给这个辅助本身写了 [3 项自测](../../tests/build/source-assertions.test.mjs)：注释行不满足断言、YAML 注释被忽略、注释被丢弃后真实代码的**相对顺序**仍可用于比较（我第一版自测写成「保留空行」，与实际实现不符，已按实现修正）。全量 2297/2297、严格类型通过；冻结归档未变。

自动续轮 155：给「证据指向临时文件」加约束，并修掉我自己写的**假通过**守卫。扫描 `docs/engineering/evidence/**` 后确认：只有一处证据把原始运行日志指向 `tmp/`（`E1-01` registry 证词 → `tmp/e1-01-patched-gate-7.json`，已随临时空间清理消失）。新增 [1 项回归](../../tests/build/evidence-pointer-durability.test.mjs)：证据若指向 `tmp/` 且该文件不存在，必须以**显式字段** `rawRunMissing: true` 声明。第一版我用正则匹配文本（missing/缺失 等）作为放行条件——该文件因一句无关观察里含 “missing” 而**假通过**；现已改为只认显式字段，并给该证词补上 `rawRunMissing` 与说明（保留结论、产物摘要与观察，注明原始日志已不可读）。全量 2294/2294、严格类型通过；冻结归档未变。

自动续轮 154：复核 OBL-15 的**本地可重取性**，发现一处必须立刻记清的事实：文档记录的、与**实际随包编译器**配对的对应源码补充包`tmp/e105-source-supplement-r158/e105-rc3-warning-source.tar.gz`（SHA `beef6323…`）在当前工作区**已不存在**（`tmp/` 被清理），其配对示例 ZIP `tmp/e108-ci-r170-notices/package.zip` 同样缺失。工作区里仍有基础源码树 `tmp/e602-corresponding-source/…`（`f98ecc24…`）与 task-17 草案，但二者**都不能替代**该补充包；因此「随包编译器的对应源码」目前**无法在本机复算**。已在 `CORRESPONDING_SOURCE.md` 加复核横幅（不改写历史），并新增 [2 项回归](../../tests/build/source-offer-paths.test.mjs)：文档引用的 `tmp/` 归档若不存在，文档必须同时声明缺失；且必须保留该复核结论。全量 2293/2293、严格类型通过；冻结归档未变。**OBL-15 未关闭且更明确**：发布前必须重新生成或重新取得补充包并与待发 ZIP 配对验证。

自动续轮 153：把编号图像补进 **E2-06 状态行**。该行此前只记到「PNG 选项关闭/退役守卫与插入目的地绑定」，没有反映 D4 裁决后新增的三层：纯函数（加编号节点、扩宽 viewBox、严格数字模式）、编号解析（仅唯一标签、显式不可用、可复核修订串）、以及 PNG 选项里**默认关闭**的编号开关 + 动作前复核。同时明确写清「栅格层只有结构断言、未在真实宿主验证」，并保留仍待裁决的一项（B 已请求而屏幕仍是 A 时插入哪一份）。E4-03 行在轮 141 已覆盖备份/恢复，无需重复。全量 2291/2291、文档链接回归通过；冻结归档未变。

自动续轮 152：对第 144–151 轮的改动做一次**端到端确认**（中间只有第 148 轮跑过全量测试，未重跑构建与门禁）。`node scripts/test/local-verify.mjs` 七步全部 exit 0：归档 `45f642e9…`（67 文件）、发布门禁 ok 零错误（仅 `publish`/`preview` 两条既有告警）、npm 暂存 67 文件 / 61,981,617 B、真实编译器冒烟 6/6、收据对账 ok；两项仅回环命名空间门禁仍记为 notRun。收据见 `tmp/local-verify-869336-…/local-verify.json`。全量为该流程内部步骤，冻结归档 `930a54f0…` 未变。

自动续轮 151：修我自己造成的**抬头被淹没**。第 138 轮加了「当前快照」抬头，但此后每轮都往文件最前面插新记录——十几轮后抬头又埋到历史下面了，问题回到原点。现已把它移回顶部、在抬头里写明「新增记录插在本节之后」，并**去掉其中固定的归档摘要**（每次构建都会变，写进去必腐），改为指向最近一次 `local-verify.json` 收据。新增 [3 项回归](../../tests/build/plan-header.test.mjs)：文件必须以标题开头、快照在首条记录之前、快照不得钉死归档摘要且必须写明未授权未推送未发布。全量 2291/2291、严格类型通过；冻结归档未变。

自动续轮 150：给上一轮的失败补一次**有依据的复测**，仍不成立。假设是样式替身过于简陋导致扫描被拒（`getComputedStyle` 只返回 `getPropertyValue`），本轮补齐 `display/visibility/opacity` 后重试——`host.jobs` 仍为 0，说明该非注册渲染路径本来就不产生编译任务，与样式替身无关。已干净撤回（这次先按标记定位再删，未再留下残片）；渲染测试 296/296、全量 2288/2288、严格类型通过，冻结归档未变。**结论固定下来**：编号图像的栅格行为在本仓的假 DOM 夹具下不可测，需真实渲染夹具或宿主；不再重复尝试，以免反复制造失败记录。

自动续轮 149：尝试为编号导出补**栅格行为测试**，结论是**放弃**——诚实记录。三次尝试都在夹具层失败：非注册渲染路径下 `createHost` 没有启动编译任务（`jobs` 为空），补 `docId`、让出微任务、显式 `scan()` 都无效；而真正能挂载 SVG 的路径需要砖块级的注册渲染与宏包夹具（约 60 行），为一条断言复制整套夹具不划算。撤回时我还一度在文件尾部留下一个多余的 `);`，导致整份渲染测试语法错误（全量降到 1993 项且失败 1 项），已清掉并恢复 2288/2288。**结论**：编号图像的栅格结果目前只有「纯函数 + 接线结构」两层证据，行为层仍需真实渲染夹具或宿主；我没有保留一个假装覆盖的测试。严格类型通过；冻结归档未变。

自动续轮 148：预设备份/恢复补**假 DOM 行为测试**（此前只有结构断言）。3 项覆盖：① 导出请求一次下载、文件名形如 `presets-backup-*.json`，且**不写任何数据**；② 三类被拒输入（无层 / 非 JSON / 版本不支持）各自给出原因且**零写入**；③ 合法备份写入一次、设置页字段随恢复后的状态更新（preamble 与 macros 都对上），并提示恢复规模。这三项覆盖了「接线正确但行为错误」这一层——结构断言看不出的部分。过程按夹具惯例改用 `listeners.find(...).listener()` 派发事件（`dispatchEvent`/`fire` 在该假 DOM 上不可用）。全量 2288/2288、严格类型通过；冻结归档未变。仍非真实宿主验证。

自动续轮 147：清理并守住**新增模块的死导出**。排查本会话新增的两个模块时发现 `presetBackupFormatVersion` 导出后无人使用——这类死导出是陷阱：后来者会以为它已接线而把行为挂在上面。已删除该导出并同时去掉随之无用的 `presetSchemaVersion` 导入。新增 [1 项回归](../../tests/build/new-export-usage.test.mjs)：编号 SVG 与预设备份两个模块的每个导出，必须在其它源码**或其自带测试**中被使用（边界常量由测试消费是合理的）。过程中我第一版判据过严（把「仅在本文件内部使用 + 测试引用」判成未使用），已修正为「跨文件使用或本文件内另有引用 + 测试」才算使用。全量 2285/2285、严格类型通过；冻结归档未变。

自动续轮 146：同一类文档腐烂的第二处，这次是**菜单项数量与标签**。`docs/USAGE.md` 写「菜单里有五项」并列了五条，实际菜单有六项（漏了「PNG 导出选项…」）。已修正为逐项列出、不再写死数字。并新增 [2 项回归](../../tests/build/usage-menu-labels.test.mjs)：① 手册表格里每个双语菜单标签必须逐字出现在入口源码中（改名即失败）；② 手册**不得**写死「N 项」这类计数（计数属于代码）。顺带核对了表格里的 6 个标签，全部存在于代码。全量 2284/2284、严格类型通过；冻结归档未变。

自动续轮 145：用户手册补两个新能力，并**改掉一处已经过时的限制说明**。`docs/USAGE.md` 的 E2-06 小节原写「倍率固定 3×（无界面选项）」——这已经不对：选项对话框早已提供 1×–4× 与三种背景。现补写选项对话框、编号选项的行为（默认关闭、仅唯一编号可选、每次动作前复核、只加在导出副本、插图宽度按比例换算），并保留准确限制（编号选项未在真实宿主验证；菜单快捷项固定 3× 且不带编号）。同时新增「预设备份与恢复」小节：备份即 `presets.json`、只含已保存预设、恢复整体替换且需回读一致、恢复会重填设置页、以及**不校验作用域层引用的文档是否存在**（数据保留，待文档出现时生效）。全量 2282/2282、严格类型通过；冻结归档未变。

自动续轮 144：备份/恢复补**未保存修改的披露**。两处都是「用户以为包含/保留了，其实没有」的风险：① 导出只读已持久化的预设，表单里尚未保存的编辑不会进备份——现在若表单与基线不同，下载提示会明确追加「未保存修改不在备份内」；② 恢复会用备份内容重填表单，此前若存在未保存编辑会被静默覆盖——现在在写入前先记下该状态，成功提示中说明「已被覆盖」。两处判断都基于既有 `form_preset_baseline`，不引入新状态。接线回归补 1 项，断言脏标记在写入前捕获、且两条提示都存在。全量 2282/2282、严格类型通过；冻结归档未变。

自动续轮 143：沿着「新特性周边最先坏」这条线，把备份/恢复的**生命周期**补齐。两个异步处理器原先在 `await` 之后只检查自身状态，没有检查插件是否已停止——插件卸载后才返回的恢复流程仍可能更新视图。现按既有惯例在关键 `await` 之后加 `if (stopped) return;`（导出在读状态后、恢复在回读后且在 `accept_confirmed_presets` 之前），并加 1 项断言固定这两个守卫的位置。完整本地验证通过：归档 `8755c134…`、67 文件、门禁 ok 零错误、npm 暂存 67 文件、冒烟 6/6、对账 ok；全量 2281/2281、严格类型通过；冻结归档未变。

自动续轮 142：修上一轮备份恢复引入的**界面不一致**。恢复成功后我只更新了基线，却没刷新设置页的 global 层输入框——于是页面显示的是恢复前的旧文本，而实际生效的是恢复后的内容，基线还恰好锁住了旧显示值。现在恢复成功后先按恢复后的 global 层重填 preamble / macros / processor，再取新基线。为此还修了一处类型收窄写法（`PresetLayer` 无 `target` 字段，改用 `!("target" in layer)`）。接线回归补 1 项，断言「刷新表单」必须发生在 `accept_confirmed_presets` 之后、取基线之前。全量 2280/2280、严格类型通过；冻结归档未变。这与第 132 轮「新特性 × 既有旁路」是同一类问题：写完主路径还要检查界面其他部分。

自动续轮 141：E4-03 备份/恢复 **S3 完成**——接线回归与文档。新增 [4 项结构断言](../../tests/build/preset-backup-wiring.test.mjs)：导出只读不写且用规范化文本；恢复拒绝与待确认保存并发；**收据 `code 0` → 回读 → 与备份文本逐字节比较 → 才 `accept_confirmed_presets`**，且顺序被断言；被拒绝的恢复不写不更新。这类断言针对的是「删掉一次回读比较仍能编译、仍像在工作」的退化。中英 README 各补一段说明：备份即 `presets.json`、恢复会整体替换（含文档/公式作用域层）、只有回读一致才算成功、符号库随其覆盖、**未在真实宿主验证**。全量 2279/2279、严格类型通过；冻结归档未变。E4-03 仍不签收（缺宿主与独立复核）。

自动续轮 140：E4-03 备份/恢复**接入界面**（S2）。在预设设置区新增「导出预设备份」与「从备份恢复…」：导出走 `read_fresh_presets()` 取当前状态、`buildPresetBackup` 规范化后下载 `presets-backup-<时间戳>.json`；导入用文件输入读原始字节交给 `readPresetBackup`，失败按原因逐条提示（空/超 1 MiB/非 UTF-8/非法 JSON/不受支持/无层），成功则**沿用既有验证路径**：检查无并发保存 → `saveData` 收据 code 0 → 重新读取并要求序列化结果与备份规范化文本完全相等 → 才 `accept_confirmed_presets`；任一步不符都只更新状态文字、不改当前渲染。恢复期间禁用两个按钮，避免二次提交。渲染测试的受控导入表照例需要加入新模块。全量 2275/2275、严格类型通过；本地快速验证通过（归档 `3ef47b1f…`、门禁 ok、npm 67 文件、冒烟 6/6、对账 ok），冻结归档未变。备份与恢复均**未经真实宿主验证**，也未据此签收 E4-03。

自动续轮 139：E4-03「库可备份恢复」开工，先看清**要备份的是什么**：符号库是预设层的派生视图（`readSymbolLibrary(layers, context)`），没有独立存储——因此备份对象就是预设文档本身。新增纯模块 [`presets/backup.ts`](../../src/features/presets/backup.ts)：`readPresetBackup(bytes)` 先查空/超限（1 MiB）/UTF-8，再解析并走既有 `migratePresetPayload`（旧版自动迁移、更高版本拒绝猜测），最后要求至少有一层内容；`buildPresetBackup` 与存储写出的规范化文本一致，故「导出再导入」是幂等的。5 项回归覆盖往返与摘要、键序规范化、v1/v2 迁移语义、七类拒绝原因，以及**空备份不得清空配置**这一守卫。过程中两处是我写错了测试期望（v1 形态猜错、v2 的 `migratedFrom` 应为 null），实现未改。本轮**不写存储**：恢复仍须走既有的「重读 → 比较 → 保存 → 回读」验证路径，接 UI 属下一片。全量 2275/2275、严格类型通过。

自动续轮 138：给权威文档加**导航**。`DELIVERY-PLAN.md` 已累积 340+ 行逐轮日志，读者打开时最先看到的是某一轮的历史，而不是现状。在文件顶部新增「当前快照」抬头：必需项计数（13/23/7）、发布策略、名义候选的归档摘要与验证结果、一键验证命令、D1–D4 已执行、以及未关闭项清单；并说明逐轮日志仅作历史。`EXECUTION_STATE.md` 顶部同步加一句导航（状态表是唯一事实来源，逐轮记录与快照见交付计划，待裁决见 OPEN-DECISIONS，一键复跑命令）。全量 2270/2270、文档链接与基线回归通过、严格类型通过；冻结归档未变。

自动续轮 137：验证测试套件的**并发无关性**。串行（`--test-concurrency=1`）与高并发（16）各跑一次全量，两次都是 **2270/2270、0 fail、0 skipped**，说明测试之间没有依赖执行顺序或共享状态的隐藏耦合。这一项不改变任何代码，但它排除了「只在某种调度下才绿」的风险——那种问题通常在 CI 与本地表现不一致时浪费数小时。两次运行的 TAP 输出保存在 `tmp/test-determinism-*/`。冻结归档未变。

自动续轮 136：给一键验证本身加**结构回归**（[4 项](../../tests/build/local-verify-driver.test.mjs)）：① 它宣称的七个步骤都还在；② 仍在做门禁、npm 暂存校验与 `reconcileWithAssetLock`（且资产锁字节取自仓库）；③ 两项仅回环命名空间的门禁仍记录为 notRun 并写明原因；④ 构建与归档不得写进仓库 `dist/`，捕获构建必须用独立父目录，且写出合并收据。理由是：这类驱动脚本一旦被悄悄删掉一步，命令仍会 exit 0，只是覆盖范围悄悄变小——这正是最难察觉的退化。过程中修掉一处我写得过严的断言（把工作区内变量 `dist` 误判成仓库目录），已改为只禁止字面量。`docs/TESTING.md` §12 同步补记「收据对账」与「捕获构建需独立父目录」。全量 2270/2270、严格类型通过；冻结归档未变。

自动续轮 135：把**收据对账**并入一键验证。此前 `local-verify` 会做带捕获构建，但不校验捕获本身；现在同一次运行里：捕获构建写入**独立父目录**（每个构建都把 `package.zip` 写到 `TYPST_OUTPUT_DIR` 的上一级，共用目录会覆盖刚通过门禁的归档），随后用该归档的清单组装 `ci`，调用 `reconcileWithAssetLock` 绑定 `scripts/assets-lock.json` 的精确字节；不通过即整轮失败。两次实跑（含/不含测试）均通过：归档 `6ddb3181…`、67 文件、门禁 ok、npm 67 文件、冒烟 6/6、**reconcile ok**。这意味着一键命令现在覆盖「构建 → 门禁 → npm 暂存 → 捕获 → 对账」整条本地链路。全量 2266/2266、严格类型通过；冻结归档未变。

自动续轮 134：给编号导出补**接线级回归**。真实栅格断言需要完整渲染夹具（要跑一次带宏包的注册渲染），成本与收益不成比例，因此改为 [3 项结构断言](../../tests/build/numbered-export-wiring.test.mjs)：① 光栅尺寸必须取自编号后的 viewBox 局部变量（含断言不得回退成 `exported.width * scale`）；② 三个导出动作都转发编号选择、且修订失效时取消；复选框默认未勾选、无编号时禁用；③ 插图宽度必须经过纯函数 `numberedDisplayWidth`，不得回到内联算术。同时补齐类型与调试入口：`download_export_png` 显式声明 `equationNumber` 会原样转发，`__typstNextExport.downloadPngWith` 也接受该选项（供诊断）。全量 2265/2265、严格类型通过；冻结归档未变。栅格层的真机行为仍需宿主验证，未据此签收。

自动续轮 133：把上一轮的修复变成**可回归的纯函数**。新增 [`numberedDisplayWidth`](../../src/features/formula-export/numbered-svg.ts)，把「插图宽度按 viewBox 比例缩放、拿不到就放弃提示」从 `src/index.ts` 的内联分支提出来，并补 2 项单元回归：比例换算正确（120→180、200→300、非零原点不影响）；九种不可用输入（null/0/负数/NaN/空 viewBox/零宽/非数字/字段不足）一律返回 null 而不是猜。这样上一轮那类「新特性没同步旁路」的问题若再出现，会被断言挡住，而不是靠人再读一遍 6000 行入口文件。全量 2263/2263、严格类型通过；冻结归档未变。

自动续轮 132：修 D4 引入的一处**显示比例不一致**。编号导出图比屏幕上的公式更宽（多出编号列），而插图路径仍按屏幕 SVG 宽度写 `width` 样式——图片会被压成与公式等宽，看起来比预期小。现改为按 `rendered.width / 屏幕 viewBox 宽度` 的比例缩放该宽度；拿不到 viewBox 时置空（按原始像素显示）而不是写一个必然错的值。无编号时行为完全不变。全量 2261/2261、严格类型通过；冻结归档未变。这说明「新增可选能力」的副作用不只在主路径：`save_png_to_assets` 的宽度提示也必须同步考虑。

自动续轮 131：D4 **S4 完成**——补充界面回归与文档。新增 1 项回归：编号复选框存在、**默认未勾选**、在当前视图无唯一编号时**禁用并说明原因**，避免「悄悄导出无编号图」。中英 README 各加一段准确说明：可选、默认关闭、仅唯一编号可选、每次动作前重读大纲且编号变化即取消、屏幕预览与缓存 SVG 不受影响、**尚未在真实宿主验证**。完整本地验证通过：归档 `d7c7a79a…`、67 文件、门禁 ok 零错误、npm 暂存 67 文件、冒烟 6/6；全量 2261/2261、严格类型通过；冻结归档 `930a54f0…` 未变。至此 D4 的四片（纯函数、编号解析、界面接入、文档）全部完成，但**仍缺真实宿主验证**，故不据此签收 E2-06/E4-02。

自动续轮 130：D4 **S3 完成**——把编号选项接入 PNG 导出。`render_export_png` 新增可选 `equationNumber`，在**导出副本**上追加编号并据返回的 viewBox 计算光栅尺寸，缓存与屏幕预览不变；`save_png_to_assets` 同步透传。选项对话框新增**默认关闭**的「包含编号」复选框：仅当该公式有唯一编号时可勾选，否则禁用并说明原因（无唯一编号/大纲不可读）；每次复制、下载、插图前都重新解析大纲并与打开时的修订比对，**不一致即取消本次导出**，不画陈旧编号。过程中两处实现调整：一是渲染测试的引导只支持受控导入，需把三个新模块加入其映射表；二是该假 DOM 没有 `createTextNode`，遂改用 `<span>` 承载说明文字（对真实 DOM 也更可控）。全量 2260/2260、严格类型通过；S4 文档与证据未做，且该选项只在本机代码中存在，未做真实宿主验证。

自动续轮 129：D4 **S2 完成**——从公式大纲取编号。新增 [`resolveEquationNumber`/`equationNumberRevision`](../../src/features/equation-reference/caption.ts)：仅当目标块有唯一标签且大纲可读时返回编号；无标签、标签冲突、大纲不可读分别返回 `no-label`/`conflict`/`unavailable`，**绝不猜**。修订串覆盖大纲中全部已标记目标（按 blockId 排序的 `[blockId,label,number,state]` 序列），因此新增标题导致的重新编号、改标签、以及标签变冲突都会改变修订；相同大纲顺序无关、字节相同。这为 S3 的「打开选项时取号 → 捕获时复核」提供依据。4 项回归覆盖唯一解析（含嵌套标题得到 `1.1.1`）、三类不可用、修订随编号/标签/冲突变化、以及相同大纲判定一致。过程中修正一处**测试**错误（把嵌套编号期望写成 `1.2.1`，正确是 `1.1.1`），实现未改。全量 2260/2260、严格类型通过；S3（接入界面）与 S4（文档）未开始，功能仍不可用。

自动续轮 128：**D4 已裁决为「可选把编号烧进图像」**，开始按四片推进。本轮完成 S1：新增纯函数 [`withEquationNumber`](../../src/features/formula-export/numbered-svg.ts)——在导出副本上追加一个编号文本节点并把 viewBox 扩宽，缓存与屏幕预览不受影响；编号必须是完整裸数字或完整括号形式（`2.3` 或 `(2.3)`），拒绝半括号、全角、指数与任何可注入字符；拒绝无 viewBox、零尺寸、已带编号与超限输入，行为确定可复现。5 项回归覆盖确定性、非零原点下的定位、注入面与重复编号。过程中修了两处自身问题：正则允许半括号（`1)`、`(1.2` 曾被接受），以及测试里把编号列中心算错（146 而非 130）。全量 2256/2256、严格类型通过；冻结归档未变。S2–S4 未开始，因此该选项尚不可用。

自动续轮 127：**执行三项用户裁决**（D1 收窄兼容声明、D2 显示名统一、D3 不做设置迁移）。D1：`plugin.json` 改为 `minAppVersion` **3.8.10**、`backends` `["linux"]`、`frontends` `["desktop","browser-desktop"]`，中英 README 的披露同步改写为「只声明实测到的范围，不是全平台承诺」，`identity-sources` 回归按新声明重写。一次自我纠错：初版把 frontend 写成 `browser`，发布门禁当场拒绝（`plugin.frontends contains an unknown value`），查门禁枚举后改为 `browser-desktop`——说明这是一个**已实跑**的校验错误，而非失败。D2：`displayName`、README 标题与显示名行、`MARKETPLACE.md`、`RELEASE_NOTES.md`、`CREDITS.md`、兼容文档标题统一为 **Typst Math**。D3：不实现迁移，`OPEN-DECISIONS.md` 三项标记已裁决，`EXECUTION_STATE.md` 顶部加一行裁决记录，`CURRENT-BASELINE.json` 重新生成。完整本地验证通过：归档 `b66d01f0…`、67 文件、门禁 ok 零错误、npm 暂存 67 文件、冒烟 6/6；全量 2251/2251、严格类型通过；冻结归档 `930a54f0…` 未变。

自动续轮 126：对当前树做一次**整体复核**（含今天所有文档/规格改动）。`node scripts/test/local-verify.mjs` 全流程通过：严格类型、资产校验、隔离离线构建、ABI、**全量测试**、真实编译器冒烟、发布门禁、npm 暂存、带捕获重建七步全部 exit 0；归档 `68591f99…`（67 文件）、门禁 ok 零错误（仅 `publish`/`preview` 两条既有告警）、npm 暂存 67 文件、冒烟 6/6；收据在 `tmp/local-verify-449…/local-verify.json`。两项仅回环命名空间的门禁仍记为 notRun。另复核一处产品代码：导出文件名净化 `safeName` 对保留设备名（`CON` 加后缀）、路径分隔符、双向控制字符、超长与拆分代理对均安全，未发现缺陷。冻结归档仍为 `930a54f0…`。

自动续轮 125：把 5 个父项的**本轮增量**写回状态表：E3-02（嵌套矩阵定界符隔离、拒绝丢参、未闭合字符串、预览关闭释放、任务 17 实编译收据）、E2-06（PNG 选项关闭与退役守卫、插图目的地绑定，并链接待裁决项）、E4-06（解析期间撤销即拒绝）、E3-01（作用域窗口关闭释放）、E5-01（关闭后旧选择器不触发、r242 可移植夹具）。另在状态表上方加口径说明：行内「全量 N」是该证据产生时的计数，不是当前套件总数；归档/产物摘要同样绑定当次构建。这样 18 处历史计数不再需要逐行改写，也不会被误读为现状。全量 2251/2251、链接回归通过，冻结归档未变。

自动续轮 124：把第 91–123 轮的成果**收进状态表的 E6-02 行**。此前该行停在「PNG 校验补全 + 资产锁回归」，没有反映改名后身份一致的隔离重建（`68591f99…`）、真实候选对账、模块账本与 SBOM 生成器、`local-verify` 一键复跑、以及许可侧的字节级核对（4 个 JS 包 + `idb`、CSL 81/56、5 个 MPL 地址实测、对应源码 314/314）。重写后一行仍保持可读，并明确列出未关闭项：最终候选 SBOM、OBL-14 独立复核、OBL-15 获取途径、合成升级/回退未执行、五项策略闸门未翻。台账仍为 13 已签 / 23 进行中 / 7 待办。全量 2251/2251、文档链接回归通过。

自动续轮 123：把上一轮的命令可达性检查从开发者文档扩到**随包文档**。`MARKETPLACE.md` 里有一节「本地检查」，列出 6 条命令，读者会直接复制；一条失效命令等于对每个集市访客撒一次小谎。现在同一组规则覆盖 `docs/TESTING.md`、`MARKETPLACE.md`、`README.md`、`README_zh_CN.md`：点名的 `.mjs` 必须存在、`node --run <script>` 必须已声明、`node --test <目标>` 必须可解析；`TESTING.md` 的四项额外断言（指向 `local-verify` 与两项 P0 专属门禁不被替代）保持独立。当前四份文档的所有命令目标均可达。全量 2251/2251、严格类型通过，冻结归档未变。

自动续轮 122：把「文档里写的命令能不能跑」也纳入回归。`docs/TESTING.md` 是别人（或后续会话）找入口的第一站，里面一旦有改名或删除过的脚本，读者会先撞一个「文件不存在」，然后把问题误判成测试套件坏了。新增 [4 项回归](../../tests/build/testing-doc-commands.test.mjs)：① 文档点名的每个 `.mjs` 必须存在；② 每个 `node --run <script>` 必须在 `package.json` 声明；③ 每个 `node --test <目标>` 必须可解析（通配符按其固定目录前缀判定）；④ 文档必须仍指向 `local-verify.mjs` 与其收据，且仍说明两项 P0 专属门禁不被替代。当前 7 个脚本、7 个 package 脚本、10 个测试目标全部可达。全量 2251/2251、严格类型通过，冻结归档未变。

自动续轮 121：把新的本地验证入口写进**唯一权威的测试文档** `docs/TESTING.md`：§2 表格新增一行，并新增 §12 说明它跑什么、收据在哪、以及**两项刻意不替代**的门禁（`ci-p0.mjs`、`engine-capability-gate.mjs` 都要求仅回环命名空间），同时明确禁止用「把构建复制进 `tmp/e108-ci-*/dist`」来伪造布局。§12 另澄清一处容易误读的地方：文档里出现的 525／809／871／968 等测试计数都是**各自批次的快照**，不是当前总数，当前总数以实跑为准。驱动脚本同时在标准输出里列出 `notRun`，不必翻收据就能看到「哪些没跑」。实跑通过（归档 `68591f99…`、门禁 ok、npm 67 文件、冒烟 6/6），全量 2247/2247、文档链接回归通过、冻结归档未变。

自动续轮 120：把过去十几轮手工执行的验证**固化为一条可复现命令**。新增 [`scripts/test/local-verify.mjs`](../../scripts/test/local-verify.mjs)：依次跑严格类型 → 资产校验 → 隔离离线构建 → 胶水/WASM 链接 → 全量测试 → 真实编译器冒烟 → 发布门禁 → npm 暂存校验 → 带捕获重建，任一失败即非零退出，并把整份收据写到 `tmp/local-verify-*/local-verify.json`。构建与归档都写入 `tmp/`，**不触碰仓库 `dist/` 与冻结 `package.zip`**（已复算 `930a54f0…` 未变）。脚本显式把 `ci-p0.mjs` 与 `engine-capability-gate.mjs` 记为 **notRun** 并写明原因（都要求仅回环命名空间），不伪造其前置条件。两次实跑（含/不含测试）均通过：归档 `68591f99…`、67 文件、门禁 ok 零错误、npm 暂存 67 文件、冒烟 6/6。过程中修了两个自身缺陷：冒烟脚本要求输出目录在 `tmp/` 内且必须不存在（我原先先建目录导致 `--out-dir already exists`）。

自动续轮 119：核对并固定发布链的**供应链属性**。阅读 `release.yml` 的 `publish` 作业确认设计正确：它在 `plan.outputs.commit` 上检出被验证的那个提交，**下载 `validate` 产出的 `release-artifacts`** 而不是重新构建，随后 `sha256sum --check SHA256SUMS`、重新校验 npm 暂存、并断言 tag 与版本、HEAD 与被验证提交一致。这代表「发布被验证过的字节」，而不是「发布一次新的构建」。新增 [1 项回归](../../tests/build/workflow-refs.test.mjs)：publish 作业**不得**包含任何重建命令（`bun/npm run build`、`vite build`），且必须使用下载产物、校验 ZIP 摘要、绑定被验证提交；validate 作业必须仍是该产物的生产者。这样若有人为了省事在 publish 里重建，测试会立刻失败。工作流测试 5/5、全量 2247/2247、严格类型通过，冻结归档未变。

自动续轮 118：验证**发布工作流自身的引用完整性**。工作流只有在推送后才运行，一旦引用了被改名或删除的脚本，问题会拖到发布当刻才暴露。新增 [4 项回归](../../tests/build/workflow-refs.test.mjs)：① 工作流里每个 `node <script>.mjs` 目标都必须存在于仓库；② 每个 `npm/bun run <script>` 都必须在 `package.json` 中声明；③ `node --test` 的测试目标必须落在 `tests/` 或 `scripts/`；④ `release.yml` 仍须跑 ABI 自检、发布门禁、npm 暂存、发布计划器与测试套件——这四项是本次会话加强过的关卡，不能被悄悄移除。当前两者（`release.yml`、`test.yml`）全部引用有效。全量 2246/2246、严格类型通过，冻结归档未变。

自动续轮 117：一次**未采纳的修改**及其记录。审查写回路径时注意到 `writeConversion` 在「目标等于源」时**先返回 `unchanged` 而不读取宿主**，因此一个已被删除的块若计划目标恰好等于源，会报 `unchanged` 而非 `missing`。看起来像 bug，但既有测试明确固定了「无变化项不做任何 I/O」的契约（`tests/conversion/writeback.test.mjs` 断言调用序列为空）。这是**有意的取舍**：不为空操作触碰宿主，两种结果都不写任何东西。本轮**未改行为**，只在该处补注释说明取舍与既有测试依据，避免后来者（包括我自己）把它当缺陷"修"掉。写回测试 12/12、全量 2242/2242、严格类型通过。

自动续轮 116：给「当前事实」一个**可再生**的来源，替代手工维护。新增 [`build-engineering-baseline.mjs`](../../scripts/build-engineering-baseline.mjs) 与 [CURRENT-BASELINE.json](CURRENT-BASELINE.json)：从仓库直接生成身份、锁与资产计数、生成物摘要、政策状态与工作流清单；`--check` 可验证是否漂移。与 11-15 那份手工基线不同，新增 [3 项回归](../../tests/build/current-baseline.test.mjs) 只钉**稳定子集**：身份字段须等于两份清单、资产计数须等于资产锁、政策状态须等于政策文件——因此普通的文件改动（改工作流、重建产物）不会逼着重生成，但包名/版本/下限/平台声明、资产数量或政策开关一旦变动就必然被发现。当前快照：`siyuan-typst-math` 0.1.0、`minAppVersion` 3.0.12、`all/all`、25 项资产（23 字体 + 2 WASM）、4 个根依赖、`preparation-only` 13/43。全量 2242/2242、严格类型通过，冻结归档未变。

自动续轮 115：对 2026-11-15 的兼容性基线做一次**独立事实核对**（委派评审者、只读、只写一份记录）。结果：[评审记录](evidence/E6-02/baseline-fact-review-20261206.md) 核 48 项主张，**23 项已过期、24 项相符、0 项无法判定**。过期项集中在：包名（旧 `siyuan-typst-plugin`）、仓库路径（`D:\…` → `/root/…`）、清单与 `bun.lock` 摘要、根依赖集合、`dist` 与 WASM 体积、`release.yml` 的触发与作业结构、若干已不再成立的 unknown（U-04/U-09/U-10），以及外部补丁仓 HEAD 与补丁摘要。**仍然成立的结构性结论**：`registerMathRenderer` 确为补丁新增而非原版 API（评审者在补丁仓 `patches/siyuan/math-renderer-registry.patch` 找到新增行，队长已抽验该文件存在）；`minAppVersion` 与 `backends/frontends: all` 仍属未实测声明（U-08 仍 open）；OBL-14/15 与移动端证据仍未关闭。处理方式：**不改写历史快照**，仅在文档开头加状态横幅，说明其数值已过期、引用前以当前清单/锁/工作流为准，并链接评审记录。队长抽验了包名、路径、根依赖、工作流清单与补丁文件五项，均与评审一致。全量 2239/2239、严格类型通过。

自动续轮 114：为**发布政策本身**加完整性回归。计划器在发布时才检查五个闸门，但如果有人在仓库里把政策翻了一半（例如 `publicReleaseApproved: true` 而义务仍未清、任务未满、无 Trusted Publisher、或 `baselineReviewEvidence` 为空），问题会拖到工作流才会暴露。新增 [3 项回归](../../tests/publication/policy-integrity.test.mjs)：① 政策的目标包/仓库/任务数与计划器常量一致；② 已批准状态必须同时满足 state 更名、义务清空、43/43、Trusted Publisher 就绪、基线证据存在；③ 若记录了 `baselineReviewEvidence`，它必须是指向仓库内部的既有文件（拒绝绝对路径、反斜杠、`..`）。现状：`preparation-only`、未批准、13/43、OBL-14/15 开放、`baselineReviewEvidence: null`——与测试预期一致。**说明**：本轮没有、也不会伪造基线评审签署文件；该字段需要一次真实的独立评审产出，属于未完成项而非可代填的空。全量 2239/2239、严格类型通过，冻结归档未变。

自动续轮 113：对**发布决策路径**做一次真实试跑。用仓库真实的 `package.json`、`plugin.json` 与 `PUBLICATION_POLICY.json` 构造初始推送事件，运行纯计划器 `release-plan.mjs --input`（无网络、无写入）。结果：`shouldValidate: true`、`canPublish: false`、`tag: v0.1.0`，拒绝码恰好是五个策略闸门——`policy-tasks-incomplete`（13/43）、`policy-release-not-approved`、`policy-trusted-publisher-missing`、`policy-open-obligations`（OBL-14/15）、`policy-baseline-evidence-missing`；**没有任何身份、仓库、URL 或版本不一致码**，说明改名后的清单与发布器期望完全一致。若改用 `workflow_dispatch` 且不带 `requestedPublish`/`requestedTag`，会额外出现 `manual-publish-not-requested`、`manual-tag-mismatch`，那是我构造事件的属性，不是仓库问题——已在收据中注明。[收据](evidence/E6-02/release-plan-dry-run-20261206.json) 记录输入、结果与边界（未触碰远端 tag、包或 OIDC；通过计划器是必要条件而非充分条件）。

自动续轮 112：新增 [待裁决清单](OPEN-DECISIONS.md) 作为**唯一**的产品裁决入口，避免决定散落在逐轮日志里丢失。当前 4 项：D1 兼容下限与平台声明、D2 集市显示名、D3 既有本地设置迁移、D4 编号公式复制为独立图像时的编号行为；每项都写明问题、选项、证据与现状（均保持现状未改动）。另在文件末尾说明：公开发布的前置条件不是选择题。同时实测确认生成的 npm 发布清单形状干净：仅 `name/version/description/repository/license/files` 六个键，**无 `scripts`、无依赖字段**，67 个文件与归档一致——即发布时不会触发任何生命周期脚本。全量 2236/2236、严格类型通过，冻结归档未变。（过程中的小插曲：新文件第一版把兼容性基线链接写成 `compatibility/…`，被轮 109 新增的文档链接回归**当场拦下**，已改为 `../compatibility/…`——说明那道回归确实有效。）

自动续轮 111：把上一轮的兼容性问题查全。`plugin.json` 共有三处**声明但未实测**的面：`minAppVersion: 3.0.12`、`backends: ["all"]`、`frontends: ["all"]`；而已验证宿主只有思源 3.8.12（原版 Linux Electron）与 3.8.10（补丁桌面 Web）。好消息是仓库并未隐瞒：`docs/compatibility/engineering-baseline-2026-11-15.md` 已把它们标为 declared 而非实测，并把「3.0.12 语义、backends/frontends: all 的真实平台覆盖、Android/iOS 接入」列入未解unknowns。本轮新增 [1 项回归](../../tests/build/identity-sources.test.mjs)：三处声明若仍为全平台/低下限，则该台账必须同时存在——防止有人只改清单而把缺口清单悄悄删掉。**合并为一个待你裁决项**：是否把 `backends`/`frontends`/`minAppVersion` 收窄到实测范围（会减少可安装平台与版本），或保留「all + 明确披露」。全量 2236/2236、严格类型通过。

自动续轮 110：核对**兼容性下限声明**。`plugin.json` 的 `minAppVersion` 为 **3.0.12**，而已验证的宿主只有思源 3.8.12（原版 Linux Electron，DOM 接管）与 3.8.10（补丁版桌面 Web，渲染器注册表）；`registerMathRenderer` 更是补丁新增 API，原版并无此能力。也就是说清单允许安装的下限**没有对应证据**。这属于**产品/兼容承诺**决定（是否把下限抬到已验证版本会收窄可安装范围），未擅自改动。已用 [1 项回归](../../tests/build/identity-sources.test.mjs) 固定披露要求：下限必须是点分版本号，且中英 README 必须保留「继承的兼容元数据，不是全平台承诺」的说明——这样即使有人改了下限，也不能让披露先悄悄消失。**待你裁决**：保留 3.0.12 并在集市文案中明确「仅 3.8.x 实测」，还是把 `minAppVersion` 抬到实测下限。全量 2235/2235、严格类型通过。

自动续轮 109：让**证据可被读者到达**。扫描 1387 条相对链接发现 45 条失效，其中 12 条指向已被清理的 `tmp/` 草稿（历史记录，按规则不改写），33 条在冻结的历史证据报告里（相对深度写错或引用已不存在的文件，同样不改写）。活跃文档里发现 2 条真实失效：① 我自己在轮 99 把 `sbom-local-build-20261205.json` 写成了 `licenses/…`（应为 `../licenses/…`），已修；② `RELEASE_NOTES.md` 的 `./licenses/…` 在仓库内解析不到、但在**包内**（dist = 仓库根 + public 合并）成立——这是包内相对路径的正常写法，不是缺陷。新增 [2 项回归](../../tests/build/doc-links.test.mjs)：维护中的 `docs/engineering/*.md` 与 `docs/licenses/*.md` 链接须在仓库内可达；随包文档按其真实布局（仓库根或 `public/`）解析。刻意**不扫描** `evidence/**` 与 `tmp/` 目标，避免为了绿灯改写历史。全量 2234/2234、严格类型通过，冻结归档未变。

自动续轮 108：把「源文件身份」也纳入回归。发布门禁只在构建产物上交叉核对清单，而 `bun.lock` 的工作区名**从未被任何检查覆盖**——改名时若漏改它，`bun install` 会与包名不一致，而既有门禁看不出来（本轮改名过程中确实踩到这一点）。新增 [3 项回归](../../tests/build/identity-sources.test.mjs)：① `plugin.name` = `package.json.name` = `bun.lock` 工作区名；② 包名等于仓库名（两份清单的 repository/url 末段一致）；③ 版本号一致且为语义化、许可为 GPL-3.0 前缀。全量 2232/2232、严格类型通过，冻结归档未变。

自动续轮 107：验证这几轮改动**组合后仍然成立**。对同一棵树做一次全新离线构建，再让所有消费 dist/归档的检查依次跑一遍：`verifyAssets --root dist` 25/25（含新的「锁定目录多余文件」扫描）、`validateRelease` **ok** 且零错误（仅两条既有告警）、`stageNpmPackage`+`verifyNpmStage` 67 文件 / 61,970,013 B。另观察到**构建确定性**：该树两次独立构建得到同一归档 SHA `68591f99…`。与上一份归档 `dec3bf19…` 的差异已定位为 `font-manifest.json` 的 `generatedFrom` 字段由 `dist/...` 改为 `public/...`（+2 B），字体条目、体积与许可均未变。[收据](evidence/E6-02/gate-composition-20261206.json) 记录构建命令、摘要、三项检查与差异溯源。全量 2229/2229、严格类型通过；仓库冻结归档未变。

自动续轮 106：堵住「锁定目录里多出文件」的通道。下载器先校验后落盘（`readResponse` 只在大小与 SHA-256 都匹配后才返回字节，`writeAtomically` 写临时文件再 rename），但**崩溃会留下隐藏临时文件**；构建会把锁定目录里的所有文件复制并打包，`verifyAssets` 只逐条核对已声明资产，`checkArchive` 只保证 dist 与归档一致，于是残留的半截文件可能被一致地发布出去。现由 [`verifyAssets`](../../scripts/verify-assets.mjs) 反查每个声明目录（按锁路径首段推导），目录内任何未声明文件即 `unexpected` 失败。当前真实树仍为 fonts 23/23、wasm 2/2，无多余文件，故不误伤。新增 [2 项回归](../../tests/build/verify-assets.test.mjs)：锁定目录内的隐藏临时文件被拒；未被锁覆盖的目录（如 `licenses/`）不受影响。资产测试 27/27、门禁测试 38/38、全量 2229/2229、严格类型通过；冻结归档未变。

自动续轮 105：「描述其他文件的文件」第三处——**发行文档里的手写计数**。`RELEASE_NOTES.md` 写「23 fonts and two WASM binaries」，`MARKETPLACE.md` 写「锁内 25 个字体/WASM 文件」；这两个数字是手写的，资产锁一变，随包文档就会描述一个与自身不符的包。新增 [3 项回归](../../tests/publication/shipped-count-claims.test.mjs)：分别核对字体数、WASM 数与锁内总数，并断言锁本身可干净划分（fonts+wasm=总数、路径唯一、摘要与大小格式合法）。全量 2227/2227、严格类型通过，冻结归档未变。

自动续轮 104：同类缺口的第二处——**随包文档声明的字节未被校验**。`CREDITS.md` 第 88 行声明第三方许可汇总为 `3,663,367 / 25413c5c…`，而没有任何检查把它与实际文件绑定；许可文本一旦重新生成，发布出去的文档就会误报自身内容。实测当前声明属实（3,663,367 B、SHA 前缀 `25413c5c`），新增 [2 项回归](../../tests/publication/credits-claim-parity.test.mjs)：① 解析该行的「字节数 / 摘要前缀」并与实际文件比对；② 该文件确实在发布门禁的法律文本清单内（即真的随包）。全量 2224/2224、严格类型通过，冻结归档未变。另记一项非缺陷观察：`public/i18n/*.yaml` 是模板遗留文件，构建时会被 `cleanupDistFiles` 从 `dist` 删除，既不随包也不参与门禁。

自动续轮 103：修一处**静默漂移**缺口。`public/font-manifest.json`（设置面板的许可/预算信息）与 `public/font-coverage.json`（缺字检测）由脚本生成但**不在资产锁内、也不在任何构建或门禁中校验**，字体或许可变更后二者可悄悄过期。两个脚本本就有 `--check`，现接入 `build` 与 `build:offline`（在 verify-assets 之后、tsc 之前），漂移即构建失败；两者当前均通过。同时把 manifest 的许可来源从 `dist/licenses/SOURCES.json` 改为 `public/licenses/SOURCES.json`——`dist` 是构建产物，干净检出时不存在，读它会让首次构建产生错误结论；改动后重新生成的清单与原来**逐条相同**（23 字体、33,954,864 B、0 缺许可），仅 `generatedFrom` 字符串更新。新构建复核：门禁 ok、零错误、67 文件（归档 SHA `68591f99…`）；全量 2222/2222、严格类型通过；仓库冻结归档仍为 `930a54f0…` 未变。

自动续轮 101–102：在改名后的同一份离线构建上做**合并验证**并如实记录未跑项。已跑：严格类型 exit 0；离线资产 25/25；生产构建；胶水/WASM 链接（胶水 220 key，compiler 80/80、renderer 153/153）；全量测试 2222/2222；**真实编译器冒烟 6/6**（5 个 SVG + 1 个预期错误、25 个本地资产、0 次 HTTP 取用、引擎包均为 0.6.1-rc3）；`validateRelease` ok（2 条既有告警）；捕获+对账 ok；npm 暂存 67 文件含两个运行时 JSON。**[收据](evidence/E6-02/local-consolidated-verification-20261205.json)** 同时记录两项**未跑**：`engine-capability-gate` 与 P0 包装脚本都要求 `<repo>/tmp/e108-ci-*/dist` 布局**且网络命名空间仅回环**，本机存在非内部接口（`172.30.225.138`、`100.100.78.60` 等），因此不伪造布局、不降级运行，只记为未跑。未运行任何真实宿主、移动端、附件保存或 PDF 回读；未推送、未发布。

自动续轮 100：使权威规格与实现一致。`E6-02-JS-BUILD-PROVENANCE.md` 原写「待实施；没有新候选」，现已改为「采集器已实现（默认关闭），尚无获准的发布候选」，并列出三个入口（capture / module-ledger / sbom）、关闭时逐文件摘要不变、以及本地真实对账 ok 的收据链接；同时保留「本机临时目录产物、未获授权、未推送、未批准，SBOM 与 OBL-14/15 未关闭」的边界。`EXECUTION_STATE.md` 的 E6-02 行同步补记该链路。测试 2222/2222、文档无空白错误，冻结归档未变。

自动续轮 99：给出**构建清单生成器**并生成当前清单。新增 [`sbom.mjs`](../../scripts/publication/sbom.mjs)：由模块账本 + 包清单组装 SPDX-2.3 形状的确定性文档，按 `name@version` 排序去重、带锁内 integrity 的 purl、渲染阶段与「来自 manifest 的 license 字段」；无法解析到锁的包进入 `unresolved` 而不是被接受。4 项回归（排序去重与阶段、未解析显式上报、无本机路径、同一捕获恒定输出），全量 2222/2222、严格类型通过。[当前清单](../licenses/sbom-local-build-20261205.json) 列出进入 Worker chunk 的 4 个包：`@myriaddreamin/typst.ts`、`typst-ts-renderer`、`typst-ts-web-compiler`（0.6.1-rc3，Apache-2.0）与 `idb` 7.1.1（ISC），`unresolved` 为 0，并绑定归档 SHA `dec3bf19…`。**仍不是发布 SBOM**：范围只覆盖进入捕获 chunk 的包，编进 WASM 的传递 crate 另见 `docs/licenses/wasm-crates.json`；`licenseDeclared` 是 manifest 字段而非复核结论。

自动续轮 98：核对 OBL-15 本地源码草案的**内容完整性**。以流式方式列出外层归档内的 `base/` 源码包（不解包到磁盘，124,147,369 B，SHA `947615d5…`），按 `wasm-crates.json` 的 372 条清单逐条定位：`linked` **314/314** 全部在归档内（registry crate 落 `vendor/<name>-<version>/`，8 个 typst.ts 工作区 crate 落在其 `source` 字段声明的 `crates/…`、`packages/…`），proc-macro/宿主 **44/44** 在位；14 个 Rust 标准库条目**确实未随归档**，与文档既有声明一致。[收据](evidence/E6-02/corresponding-source-coverage-20261205.json) 记录归档摘要、vendor 目录数（583）、逐角色覆盖与 8 个工作区 crate 的落点。**边界**：只匹配目录与声明路径，未比对字节、未从该包复现构建、该草案对应的是 task-17 优化构建而非当前 `public/wasm` 锁定文件，也没有恢复 r248 缺失的补充包，因此不是源码要约、不构成发布批准，**OBL-15 仍未关闭**。全量 2218/2218、严格类型通过。

自动续轮 97：实测 OBL-15 的第③项。发行说明里给 5 个 MPL-2.0 crate 的 `crates.io` 下载地址，此前文档明写「未验证公开发布端可访问性」。本轮实际下载一次：**5/5 返回 HTTP 200**，且各自 `.crate` 字节的 SHA-256 与 `CORRESPONDING_SOURCE.md` 第 5 节记录的 `Cargo.lock` checksum **逐项相等**（resvg 78,694 B、usvg 136,347 B、rpds 75,894 B、archery 21,224 B、option-ext 7,345 B）。已把该段改为实测结论并注明只代表核查当时可达，[收据](evidence/E6-02/mpl-source-url-check-20261205.json)列出 URL、状态码、字节与摘要。**OBL-15 仍未关闭**：完整 WASM 对应源码仍无可验证公开下载；也未解包比对 vendor 树。未引入联网测试，以免 CI 依赖网络。

自动续轮 96：把捆绑许可核对补全到 `idb`（随包 ISC 文本与上游逐字节相同，sha `873a2f33…fd708`），并把 OBL-14 的清单做成可复算回归。新增 [4 项 CSL 署名回归](../../tests/publication/csl-attribution-coverage.test.mjs)：① 由 81 样式 + 56 locale 逐条重算的清单摘要重现记录值 `497db551…24c1ed`；② 计数 81/56/137、样式与 locale 字节数之和等于归档总量、权利清单合计恰好覆盖 81 条；③ 人读 `ATTRIBUTION.md` 与机器记录不漂移（含样式数、locale 数、抽样条目）；④ 两份署名文件确实在发布门禁的法律文本清单内，即真的随包分发。全量 2218/2218、严格类型通过。**OBL-14 仍未关闭**：本项只证明清单自洽且随包，「已复核」需要独立评审，测试不等于评审。

自动续轮 95：核对**捆绑代码实际依赖的许可**。模块账本显示第三方渲染代码只有 4 个包；逐个检查随包法律文本后确认：`public/licenses/typst-sdk/LICENSE` 与上游 `@myriaddreamin/typst.ts/LICENSE`（及 `typst-all-in-one.ts`）**逐字节相同**（11,548 B，sha `1e7bedec…cae0`，Apache-2.0），`SOURCE.json` 记录的摘要与实际文件一致；`typst-ts-renderer` 与 `typst-ts-web-compiler` 上游**不提供 LICENSE/NOTICE 文件**，其 `SOURCE.json` 如实记为 `sourceTextFile: null`，四个安装包由同一份组件级 Apache 文本覆盖。**Apache-2.0 §4(d) 检查**：四个包当前都不含 NOTICE，故无遗漏再分发项。新增 [3 项回归](../../tests/publication/bundled-license-parity.test.mjs)：随包文本与上游逐字节相等、`SOURCE.json` 摘要与实际文件一致、以及「若上游新增 NOTICE 即失败」的守卫。全量 2213/2213、严格类型通过。该结果只覆盖这 4 个 JS 包，**不关闭** OBL-14/15、WASM 对应源码或最终 SBOM。

自动续轮 94：捕获扩展为**模块账本**。新增 [`module-ledger.mjs`](../../scripts/publication/module-ledger.mjs)：把 Rollup `chunk.modules` 归类为 package / workspace / generated，只输出包名、版本、锁内 integrity 与渲染字节，不含绝对路径或原始模块 id；锁文件解析按 bun 自身行格式（不是严格 JSON，且依赖对象内含嵌套 `]`，逐条正则解析已验证 283 条并含全部 4 个生产依赖）。捕获插件在同一次构建中另写 `<capture>.modules.json`，对账收据仍保持严格五字段不变。[真实账本](evidence/E6-02/module-ledger-20261205.json)：Worker chunk 13 个 workspace 模块 + 4 个包（`@myriaddreamin/typst-ts-renderer`、`typst-ts-web-compiler`、`typst.ts` 均 0.6.1-rc3，`idb` 7.1.1，全部命中当前锁）；主 chunk 117 个 workspace 模块、0 个第三方包——本次构建的第三方渲染代码全在 Worker 侧。[收据](evidence/E6-02/module-ledger-receipt-20261205.json) 同时复跑 `reconcile` 与 `reconcileWithAssetLock` 仍为 ok。新增 3 项单元回归（分类不泄漏路径、聚合排序与版本、锁行解析容错），全量 2210/2210、严格类型通过；默认构建第三次复核仍逐文件相同且不写捕获。仍不是 SBOM 或许可复核，OBL-14/15 未关闭。

自动续轮 92–93：实现默认关闭的构建捕获并完成**首次真实候选对账**。新增 [`scripts/publication/capture-build-evidence.mjs`](../../scripts/publication/capture-build-evidence.mjs)，仅在 `TYPST_CAPTURE_BUILD_EVIDENCE` 指定输出路径时生效，在 Worker 子构建与主构建之间共享同一记录，产出严格五字段收据（`schema/bunLock/assetLock/outputs/assetsBefore`）。**默认构建零影响**：禁用时重建产物与改动前逐文件摘要完全相同、且不写出捕获文件（两次独立复核）。启用后三阶段齐全（`main-chunk`/`worker-chunk`/`main-worker-asset`），且 Worker 子构建 chunk 与主输出 asset 摘要相等，符合规格预期。用真实字节组装 `ci` 与 `release` 后，`reconcile` 与 `reconcileWithAssetLock` **均返回 ok**，归档 SHA `dec3bf19…`、67 文件、25 项锁定资产。过程中发现并修正一处契约细节：收据多一个说明字段即被判 `invalid`，已收敛为严格五字段。证据见 [捕获](evidence/E6-02/capture-20261205.json) 与 [对账](evidence/E6-02/real-reconcile-20261205.json)；仍不构成发布批准、宿主证据、SBOM 或 OBL 关闭，也未推送/发布。全量 2207/2207、严格类型通过。

自动续轮 91：在隔离目录完成改名后的离线重建并跑真实门禁。`TYPST_OUTPUT_DIR=/tmp/.../dist` 让 `dist` 与 `package.zip` 都落到临时目录，仓库内冻结归档（SHA `930a54f0…`）与 `dist` 均未被改动，已复算确认。新归档 67 文件、SHA `dec3bf195a395dad52cf3a0a1f63a8e28ff931a06d6fa9a67403f632207cdb98`，含两个字体 JSON、23 个字体与两份 WASM；真实 `validateRelease` 返回 `ok: true`、25/25 资产通过、零错误，只有两条既有告警（发布服务禁用、preview 尺寸建议）。这证明改名在完整门禁下自洽，并端到端验证了前几轮的 PNG/法律文本/根文档/归档校验。同一构建上另补两项：`check-abi` 通过（Worker 胶水 220 个 import key，compiler 80、renderer 153 个 import 全部由胶水提供）；`stageNpmPackage` 对真实新 `dist` 暂存 67 文件 / 61,970,011 B，`verifyNpmStage` 通过，名称 `siyuan-typst-math`，两个运行时 JSON 均在包内，文件数与归档一致。证据见 [隔离重建收据](evidence/E6-02/local-rebuild-identity-20261205.json)；它明确不构成发布批准、宿主证据或 SBOM/OBL 关闭，也未向任何 registry 发布。

自动续轮 90：修复 npm 分发通道缺两个运行时资产。`font-coverage.json` 与 `font-manifest.json` 由运行时从插件资产基址 fetch（E3-05 缺字检查与许可/预算面板），ZIP 里带、`dist` 里带，但 npm 暂存白名单没有它们——npm 安装形态会静默 404，两个已上线功能降级，而现有门禁全部通过。已把它们列为 npm 必备根资产并在既有暂存用例中断言必须入包。同时确认暂存脚本既有设计是「白名单 + 允许目录内文件全收 + 明确排除无关构建产物」，因此不引入「dist 必须完全镜像」的强规则——该规则与既有被测试固定下来的排除行为冲突，已撤回，不以改测试来迁就。全量 2207/2207、严格类型通过。

自动续轮 89：改名后的主线核验。用强化后的有界 ZIP 解析器重算冻结根包 `package.zip`，摘要、条目数与全部成员摘要仍与 `evidence/E6-02-root-archive-members.json` 逐项相等（82 条目 / 67 文件 / 15 显式目录 / 61,822,816 B，SHA `930a54f0bd07e80bdab1fe076fee3a831762c07d2d966538fac5ae66fae1729c`），说明连续数轮的 CRC/大小/重叠/重复校验加强不误伤真实归档。同时确认该归档内 `plugin.json` 仍为改名前的 `siyuan-typst-plugin-next`，因此它只是格式与成员基线，不能当作当前身份候选；身份一致的新工件需要下一次构建。

自动续轮 88：按用户指示把发布身份改名为 `siyuan-typst-math`（非高优先级，完成后回主线）。已改：两份清单的名称与 URL、`bun.lock` 工作区名、发布策略目标、发布计划常量、README/市场页/发行说明/USAGE/CREDITS、兼容与宿主管线文档，以及运行时身份键（渲染器注册 id、样式 id、默认 Worker 插件名、跨模式信号键）与测试夹具。门禁原硬编码的 `-next` 后缀规则已移除——它本就是 `-next` 分叉标记，且「仓库名 == 插件名」已在同一函数中强制。历史证据与 `scripts/test/host/**` 探针保留旧名。全量 2207/2207、严格类型通过。账号侧核查（需网络，已执行只读查询）：`LeonhardtHUST/siyuan-typst-plugin-next` 在 GitHub 上**不存在**，故无仓库可改名；npm 上 `siyuan-typst-plugin-next` 与 `siyuan-typst-math` **均未发布**，故无包可改名，新名首次发布即占用。本地 `origin` 远端已指向新地址（尚无可推送仓库）。GitHub 建库/推送与 npm 首次发布均属未授权的外部动作，未执行；本地按插件名存储的设置将从头开始。

# DELIVERY PLAN — TYM-2026-11

- 状态：IN_PROGRESS；接续记录 v1（2026-12-03，Asia/Shanghai）。
- 接续来源：`session-965953a5-1806-4996-94e9-a2260eea8d2d` 的只读回传；原会话不再推进或派工。当前会话独占编排及验收。
- 范围、依赖和最终 DoD 以[工程总计划](../ENGINEERING_MASTER_PLAN.md)为准；父项状态只以[执行台账](EXECUTION_STATE.md#L744-L786)和独立签收证据为准；本页只管接续、验收快照及派工，不重复维护父项签收。旧[中断清点](INVENTORY-20261124.md)是历史证据，不使用其旧分子作为当前进度。

## 原目标与边界

完成 TYM-2026-11 的 43 个必需父项：已有 E0 四项，接续控制面 C-01～07、E1-01～08、E2～E6 公开承诺范围，单独按[新增需求](REQUESTS-20261117.md)验收 R1～R6；闭合 OBL-14/15 和账户、信任配置等前置后才可正式发布。C 与 R 是叠加门禁，不叠加到 43 的分母。

需以同一候选、真实宿主和合成夹具取证，不用替身、旧包、跳过项、空报告代替真实证据。正式完成须 43/43 实现与独立证据，承诺平台验收及 R6 全部关闭。禁止修改真实笔记、旧迁移源、冻结的工程副本或受限材料，禁止危险清理、任意生产部署、强推和绕过工具策略；E2-02 条件保存宿主 API、新增私用渲染接入、移动 patched 构建和服务部署不得从现有授权推导。保留 C-06 八份旧日志原件，不在未明确授权时删除。公开发布保持 [preparation-only](PUBLICATION_POLICY.json#L5-L21)，不提升级未签候选，不覆盖现有根发布包。

## 验收快照

| 范围 | 已签收 | 进行中、未签收 | 台账待办 |
|---|---:|---:|---:|
| E0 | 4 | 0 | 0 |
| E1 | 8 | 0 | 0 |
| E2 | 1 | 5 | 1 |
| E3 | 0 | 8 | 1 |
| E4 | 0 | 6 | 0 |
| E5 | 0 | 4 | 2 |
| E6 | 0 | 0 | 3 |
| 合计 | **13/43（30.2%）** | **23** | **7** |

“进行中”是台账状态，通常有局部成果，不表示全部已有可独立验收证据。E5-03 的桌面子门禁已归档，故由“待办”移到“进行中”，不增加签收数。控制面 C-01～05、C-07 已闭；C-06 本地验归档 8/8，移除仍无授权。R1～R5 按各自原生、跨端及补丁契约继续，R6 不执行公开动作。旧会话 `task-N` 与当前 Team Task Board 相互独立，使用父项 E/C/R 编号跨会话追踪。

## 当前轮次与后续

| 父项 / 当前板 | 当前切片 | 验收边界 | 状态 |
|---|---|---|---|
| RECOVERY-DOC / task-1 | 权威计划与证据盘点 | 交付证据和授权分开 | 已验收，独立核对 13/43 |
| RECOVERY-TEST / task-2 | 自动化复跑路径与历史日志盘点 | 历史 PASS 不等于当前 PASS | 已验收；当前 Node 24 测试、类型检查及资产验锁已另行复跑 |
| E5-02 / task-3 | 锁定 Typst 0.6.1-rc3 的指定页段 PDF 可行性 | 用 ABI、现有固定 SDK 和真 PDF 验证方案做技术决策；不把整篇、PNG 或 SVG 冒充页段 PDF | 已验收分析结论；现有 WASM ABI 未暴露页段选项 |
| E5-02 / task-5 | 同版本原生 PDF 页段原型 | 隔离试验 WASM 绑定与真实 PDF 读回，不改生产 ABI、根包或 UI | 原生原型与读回通过；WASM 构建缺固定工具链 |
| E5-02 / task-8 | 页段原型及工具链独立复核 | 核对真实 PDF、附件/XMP 风险和精确工具链可用性，不安装或接入生产 | 原生独立复核通过并归档；未发现完整固定 wasm32 工具链 |
| E5-02 / task-10 | 原生页数元数据修正 | 让 XMP 页数和实际写入的页树一致；隔离验证，非 WASM/宿主签收 | 18/18 通过；队长复算单页/子集/整篇和固定样本字节，已归档 |
| E5-03 / task-4 | 修复 r248 原版 Linux Electron 证据链 | 仅桌面空闲回收，不算移动验收；旧空文件原样保留 | 已完成桌面重跑及归档 |
| E5-03 / task-6 | 独立复核桌面证据 | 校核报告、PNG、候选身份、隔离与安全退出；不再启动宿主 | 独立复核通过：DeepSeek V4.1 Flash / `low` |
| E5-01 / task-7 | `.typ` 附件事务技术契约 | 区分浏览器另存、无覆盖新增、带条件的现有附件改写；不动宿主 | 技术结论已复核；真附件写入等待产品决策及宿主能力证据 |
| E5-01 / task-9 | 工作副本第二宿主验证入口 | 核查隔离夹具与精确候选，不启动或写宿主 | 核查完成：原版 Linux 证据在位；冻结 Windows Web 路径和运行时待明确验证，不复用旧迁移源 |
| E3-08 / task-11 | 冻结引擎能力文档同步 | 区分 r219 的旧 Worker 路径与 r247 文档纵排 SVG，保留原始证据 | 已复核，父项未签收 |
| E5-02 / task-12 | 固定工具链准备尝试 | 用户授权安装依赖；不改全局工具 | 官方校验文件请求在 TLS 握手失败；无安装、无 WASM 产物 |
| E5-02 / task-16 → task-17 | 固定工具与真实 WASM 绑定 | 官方归档校验、隔离离线构建 | [原始 ESM/Node 复验通过](evidence/E5-02/wasm-range-abi-20261203/README.md)；浏览器、双根复现与宿主未验 |
| E5-01 / task-13 → task-15 → task-18 → task-19 | 原地覆盖的条件写入契约与独立复审 | 原子版本检查、防并发覆盖与恢复，不启动或改宿主 | [工程契约](TYPST_ATTACHMENT_TRANSACTION_CONTRACT.md)复审通过；未验宿主能力，覆盖未启用 |
| E5-01 / task-20 | 附件保存的纯状态模型 | 验证无授权/无恢复记录不产生写意图、结果不串草稿；无真实接口或 UI | [状态模型](../../src/features/typst-document/attachment-save-state.ts)已实现；队长复跑含字节、工作副本、依赖和空闲回收 29/29 |
| E5-01 / task-22 → task-23 → task-25 | 状态与字节模型的复核和修正 | 无生产入口、状态单调性、可逆输入与最终宿主前置 | 独立复验通过：终态 16 例和全新上下文 8 例；队长复跑 Node 24 全量 1910/1910、常规及严格类型检查通过 |
| E5-01 / task-24 | 固定原版附件条件写入能力查证 | 用户已授权该官方源码与隔离 Linux 合成验证；本切片先只读查接口 | [查证完成](evidence/E5-01/stock-v3812-attachment-capability.md)：原版未找到合格公开接口，未运行 stock 覆盖试验；宿主方案待批准 |
| 全局 / task-14 | 选择当前可离线推进的下一切片 | 不重复历史验证或借替身当宿主 | 已核查；可执行切片是 E5-01 插件内未接线的准备性验证 |
| E5-01 / task-21 | 附件字节与草稿序列化模型 | 严格 UTF-8、BOM/换行告知、无变更零写意图；无生产入口 | [字节模型](../../src/features/typst-document/attachment-save-bytes.ts)已核验，Node 24 字节/工作副本 9/9、严格类型检查通过；不计宿主验收 |

桌面重跑：SiYuan 3.8.12 / Electron 44.11.5，首个 Worker 在预览可用后约 30 秒消失，仍可下载经核验的 256×144 PNG；栅格与 PDF 重建分别产生新的 Worker；原生 Safe Quit 返回 0，无残留进程。[归档与独立复核](evidence/E5-03/stock-native-idle-worker-r248-recovery/REVIEW.md)，归档后再次本地复算，无覆盖根包。

核对口径：台账 §4 的旧 4/43 文字不覆盖 §3 的状态表；E0-02/03 没有专用签收 JSON，已有签收日志见[契约复审](WORK_LOG.md#L92)及[框架复审](WORK_LOG.md#L327)，不从缺少专用目录推定未签。E5-03 状态更新后，发布策略与台账计数[测试](../../tests/publication/release-plan.test.mjs#L355-L378)复跑 25/25，发布仍关闭。

当前 HEAD `7082c6cbba3b751c5c8dd1cd01e9f9a69b01051f`，接续前 14 个已跟踪文件有修改，未暂存。r248 候选已复算 SHA-256 `ecd62b726b46743a586e7dd9d5df5600b0a9ae7b581da68393d03e78bea3300e`；[历史 P0](../../tmp/e108-ci-r248-idle-worker/ci-p0.json#L65-L74) 1886/1886、[同包严格 CSP](../../tmp/e1-04-strict-worker-diagnostic/packaged-ecd62b726b46/strict-browser-r248-idle-worker/result.json) 可读。原 E5-03 桌面运行的 `report.json`、`gate.mjs`、`recovered.png` 现均为零字节；[原 stage 脚本](../../tmp/e503-native-r248/stage.sh#L11-L16) 依赖的旧临时 stage 已不存在。保留已知 SHA，重建必须核对锁定输入及旧批准隔离边界，不能直接运行旧 stage 脚本或降低隔离。文档中记录的 Android/iOS、后台实测及 RSS 仍未验收。

### D-01 — E5-02 技术决策（只批准隔离原型）

固定 SDK 的[编译绑定](../../tmp/e602-corresponding-source/typst.ts/packages/compiler/src/lib.rs#L299-L329)使用默认 PDF 选项；同版本[原生 CLI](../../tmp/e602-corresponding-source/typst/crates/typst-cli/src/compile.rs#L298-L304)已能传 `PdfOptions.page_ranges`。两份现有 WASM 的探针未发现可用的页段入口。优先验证同版本绑定扩展，不升级引擎、不引入第二套 PDF 依赖、不用位图替代 PDF、不改变已有整篇导出。页段必须沿用原文档版式；页选取不是脱敏。[原生附件](../../tmp/e602-corresponding-source/typst/crates/typst-pdf/src/embed.rs#L13-L40)和[全局元数据](../../tmp/e602-corresponding-source/typst/crates/typst-pdf/src/catalog.rs#L36-L86)并不自动按页筛选；原型先验证并对附件保守拒绝，不引入最终产品行为。集成前需明确元数据、附件与页标签政策，量化 Worker 布局内存、时间、最大页数和输出限制，并审查构建可复现性、对应源码与回退。原型不是独立签收。

[原型与独立复核归档](evidence/E5-02/native-pdf-range-prototype-20261203/REVIEW.md)：原生范围输出第 2–3 页，保留混合页尺寸、可选择中文、矢量和位图；18 个原生用例、12 个无输出拒绝。在这次原生试验时固定 WASM 工具未齐；后续已取得并复核[真实 ABI 候选](evidence/E5-02/wasm-range-abi-20261203/README.md)，但生产与浏览器验收仍未通过。[XMP 修正复验](evidence/E5-02/native-pdf-range-xmp-20261203/REPORT.md)使单页/子集的元数据页数与页树一致；两份子集 PDF 的旧/新唯一字节差是 XMP 页数，整篇和全范围样本完全一致。含嵌入附件的文档仍保守拒绝、离开范围的链接可能残留失效矩形；仍不接入生产或改变现有导出。

用户已授权安装依赖，并说明 Rust 1.102.0-nightly 已安装。匹配现有锁定编译产物的构建仍使用 Rust 1.88.0 等固定版本，官方输入校验后仅装到项目临时目录；不修改全局工具、不替换根包、不发布。[首次准备记录](evidence/E5-02/wasm-toolchain-blocked-20261203/tool-stage.json)显示 Rust 1.88.0 官方清单的 SHA 文件在 TLS 握手阶段以 `UNEXPECTED_EOF_WHILE_READING` 失败（退出 1），未重试、未下载或安装任何归档。后续 task-49/50 从官方渠道取得并验明[两个 glue 工具](evidence/E5-02/wasm-glue-tools-20261203/SHA256SUMS)和 [Rust 1.88.0 四组件](evidence/E5-02/wasm-rust188-tools-20261203/provenance.json)，仅临时隔离安装；Node 24.22.3 已校验，未使用 nightly 冒充固定构建。

### D-02 — E5-01 首版必须原地保存（用户已确认）

浏览器工作副本下载继续保留，不能替代首版按版本原地覆盖的附件验收。现有[上传 API](../../src/api.ts#L150-L163)未证实 `.typ` 独占创建和同名去重语义，[现有文件接口](../../src/api.ts#L376-L408)没有条件存储版本或精确归属删除，不能用先读再写模拟事务。先设计并核验宿主授权附件身份、提交时原子版本检查和结果回查，处理并发写入与恢复；未证实能力时禁用覆盖。此产品确认不等于授权修改外部宿主，自动插入链接及额外正文修改也未批准。

用户随后选择 A，允许原地保存的宿主原型，并允许把补丁写入 [siyuan-patch](../../../siyuan-patch) 的非发布 WIP 目录。范围是全新隔离 Linux 副本及未共享、不同步的合成附件；不启用发布补丁、不改既有未提交内容、不提交/推送/部署、不触碰 Windows 商店版、真实笔记和旧迁移源。正式首版宿主支持矩阵不由原型授权推导。task-26 已确定最小可验证边界：Go 测试夹具独占的单一合成附件、无 SiYuan 生产路由；不冒充普通附件存储或同步隔离。task-28 生成测试专用候选；task-30 独立应用和竞态复跑 115 PASS / 0 FAIL；task-29 已把[补丁和日志](../../../siyuan-patch/wip/host-attachment-transaction/README.md)写入 task-27 确认的专用 WIP 目录，现有流程不会自动应用。复算原有未提交文件与 `PATCH_REVISION` 字节不变，未暂存、提交或发布。仅证合成夹具协作参与者下的版本、回执和恢复；下一门禁是隔离环境中证明真实思源资产读写路径和适用写入者的协调，尚无实机签收。

自动续轮 1：task-31（Sol / `high`）确认下一个真实内核门禁先复用普通 `/assets` GET 的真实 handler，对单一新建的本地合成 `.typ` 取字节；需在路径解析/可能触发下载物化之前限制目标，并保持读取租约至响应结束。只注册合成目标，不启动常规宿主、同步、通用写/上传等路由。通过离线目标包构建与专用 runner 写入隔离证明前不启用写入；此后才验证写入与回执不出现分裂、恢复时遇到不明日志不出字节。当前只有只读设计，不计运行证明。

task-32（Sol / `medium`）交付[夹具补测候选](../../tmp/e501-attachment-fixture-followup/EVIDENCE.md)：作者竞态 115 PASS、普通发现安全跳过、错误 opt-in 拒绝，队长复算清单及固定源码 apply-check 通过。第一次队长独立运行未将文件应用到 scratch 子目录而退出；更正后的运行命令被工具明确 `review-cancelled / next:stop`，未执行、未重试，不能计独立通过。保留既有独立复核通过的 WIP 补丁，不替换；新候选仅在临时目录。

自动续轮 2：task-33 产出[真实原版附件 GET 只读候选](../../tmp/e501-stock-asset-reader-candidate/e501-stock-asset-reader.patch)。队长实测固定 HEAD `c901a60323f3ad22867145f16ace0cface627b5a` 的 `git apply --check --whitespace=error-all`、补丁两路径与现有 96 行读取逻辑去缩进后逐字相同，注册及认证中间件未变。新增测试只是合成请求夹具，不验证真实登录或存储事务。task-34 静态查证：当前 stock 投影缺 `go.sum` 和 887 个内核源码文件，但固定本地 Git 对象均在；队长复算 `go.mod`/`go.sum` 摘要一致。检查的 229 个固定依赖中本地缓存见 214 个，另 15 个是否落在目标编译图须实际验证；未证明运行隔离。task-35 [离线编译](../../tmp/e501-stock-asset-reader-compile/compile-receipt.txt) Go 1.26.10、目标 `kernel/server`、固定依赖退出 0；15 个未缓存的模块未阻塞此目标。队长复算二进制 208,459,440 字节、SHA-256 `f97abc7d27b5cf8e9f640692d30aa7899201bbc13bef9ced1a4de54d44f07310`，两份锁清单一致。没有执行二进制/测试或复用被取消的夹具命令。task-36 已独立静态复核唯一单测符号、Go 测试入口及最小动态库；调用始终是合成管理员上下文的进程内 GET，不证正式登录/ACL。部分包在筛选测试前初始化，涉及工作目录、临时目录和后台 goroutine，故当前 root 持有的编译目录不能作为运行环境。task-37 已交[隔离验证器源码与方案](../../tmp/e501-stock-reader-runner-design/DESIGN.md)，队长以 `cc -std=c17 -Wall -Wextra -Werror -fsyntax-only` 静态检查通过。它只检查不启动；仍需具备专用非特权隔离提供方、可验证的不可变挂载和动态库，以及同进程执行前的实际隔离证明。这些未建立，未运行验证器或二进制、未创建账户、未复用已拒操作。候选未进入 WIP 和发布流程。

自动续轮 3：task-38 交付[未接线的组合模型](../../src/features/typst-document/attachment-save-payload.ts)，检验确切 UTF-8 字节、草稿代际与保存意图的绑定；队长复跑四套相关测试 52/52，严格类型检查通过，生产无调用方。task-40 独立复核 HOLD：复用真实元数据重建命令包装对象仍能取字节，须绑定 reducer 产出的确切命令对象；原作者已在 task-41 修正，仅改原两文件；队长复跑相关测试 55/55、严格类型检查及 Node 24 全量 1933/1933 通过；task-42 原 reviewer 独立复验 52/52，确认仅实际发出的命令与当前已派发状态相符才可获取字节。未接真实接口。task-39 查证尚无可核验的隔离承载；现有 bwrap/Ubuntu 桌面候选不自动取得本 ELF 的一次性非特权隔离证明。真实 GET 运行仍等待具备固定只读输入、无外网、私写临时空间且可同次取证的隔离环境；不执行、不降低条件，不继续单独扩写准备性验证器。根发布包/已归档 WIP 保持原状。

自动续轮 4：[真实内核读取候选的补丁、编译回执和验证器源码](evidence/E5-01/stock-asset-reader-compile-only/README.md)已轻量归档，保留待隔离执行，不把编译通过当实机签收。task-43 切回 E5-02，委派同版本原生原型修补页段成功警告及 UTC 默认日期语义；不重试已失败的 TLS、不替换固定生产引擎。task-43/44 已交并独立复核[原生日期与诊断证据](evidence/E5-02/native-pdf-range-diagnostics-20261203/REVIEW.md)：一次原生编译得到 PDF 与一条引擎警告，29 个用例通过（12 个拒绝无产物），独立读回自动、显式与无日期；40 项归档复算通过，三个固定日期条件下全范围 PDF 与整篇逐字节相同。不计 WASM 或插件证明。

自动续轮 5：重新校验两份最新归档和根包，task-17 已更新接续的固定补丁顺序及真实 WASM/JS 门禁。task-45 [当前 r248 许可复核](evidence/E0-04/r248-local-license-pair-recheck.md)确认 67 个 ZIP 成员、25 个锁定资源、CSL 81/56 与五个 MPL 固定版本告知，原记录位置找不到编译器精确源码补充包；task-46 项目本地限定搜索未找到原精确补充包，原工具收据与逐字节 `hyph-sk.tex` 也未找到；基础归档摘要与警告补丁已复核，不能替代补充包。只有按原摘要恢复历史包，或生成与新候选重新配对并复核的新清单，不能用松散文件顶替。最终候选须重新验证，不关闭 OBL-14/15，不接外部发布。

自动续轮 6：task-47 已从[官方固定提交](https://github.com/typst/hypher/blob/6b40344866f2d7b2e156db93e91cf105cb75f7a2/patterns/hyph-sk.tex)恢复并归档[原始断字源码与收据](evidence/E0-04/hypher-pinned-source-20261203/COMPACT_RECEIPT.md)，20,919 字节、固定 SHA-256 复验通过；它是未来候选的一个输入，不是旧原包恢复，也不关闭 OBL-15。task-48 [合成组包原型](../../tmp/obl15-supplement-recipe-20261203/README.md)经队长复跑：调整输入顺序、时间及权限后，两份 153 B 样本逐字节一致，16 个失败关闭用例通过，既有输出未覆盖。仅验证固定 Python/zlib 与小型合成输入，不生成真实源码包或修改旧清单。

自动续轮 7：task-49 在既有依赖安装授权范围内先单独取得和验证此前未请求的两份[固定 GitHub release 工具归档](../../scripts/test/stage-typst-rc3-build-tools.py#L56-L60)，只保存校验过的归档字节，不解包、不执行。task-49 已取得两份归档并由队长复算： [wasm-bindgen 0.2.100](evidence/E5-02/wasm-glue-tools-20261203/wasm-bindgen-0.2.100-x86_64-unknown-linux-musl.tar.gz.verification.json) 7,809,582 字节、[Binaryen 123](evidence/E5-02/wasm-glue-tools-20261203/binaryen-version_123-x86_64-linux.tar.gz.verification.json) 100,461,598 字节，均匹配既定 SHA-256。task-16 前置缩小至 Rust 1.88.0/Cargo、Linux 主机与 wasm32 标准库；未重复 Rust 请求，完整 WASM 构建门禁不变。

自动续轮 8：task-50 在取得两份固定 GitHub 工具后，单次复查此前因网络 TLS EOF 失败的同一个 Rust 官方清单入口。保持正常 TLS，只接收官方清单和四份固定归档，不解包、不执行；遇失败立即停，不更换镜像或跳过校验，不碰任何工具审查拒绝的操作。旧失败记录保留。task-50 本次成功，队长复算官方清单和四个组件摘要一致；task-16 依赖工件前置已闭，task-17 在全新 scratch 隔离安装固定工具并[离线构建](../../tmp/e502-wasm-range-resume/REPRODUCE.md)成功，队长复算 11 个产物。候选 WASM `050b787f…` 与 glue `76ce52d3…` 在 Node 24 经真实 JS 调用通过范围、诊断及整篇对照；29 个拒绝不输出 PDF、24 份样本由阅读器打开。task-51 [独立复验及归档](evidence/E5-02/wasm-range-abi-20261203/README.md)通过；62 项原工件/证据摘要与独立真实 Node ABI、PDF 警告/范围证明可回查，不是独立重建或浏览器验收。task-52 完成四阶段接入设计：严格 CSP 浏览器 Worker → 有类型请求与结果 → 独立文档界面 → 工件/源码配对。task-53 只验证第一阶段，在隔离合成 Worker 中复用已审核的窄 CSP 变换，不改变生产依赖、能力或 UI。新工件仍在 scratch，浏览器、SiYuan、对应源码新整包与发布门禁均未验收；生产和根包不变。

自动续轮 9：task-53 执行者中断，已恢复[预检记录](../../tmp/e502-strict-range-worker/browser-preflight.log)及[静态检查](../../tmp/e502-strict-range-worker/static-tests.log)；精确输入、替换后静态守门和语法检查通过，浏览器前置退出 2（root、eth0、无已授权一次性隔离环境），没有监听或启动。保留现场，不放松浏览器 sandbox，不计严格 CSP 通过。task-54 离线协议派发收到 `plugin-survey-rejected` / `next:stop`，停止不绕行。task-55 [实际 WASM 的本地对应源码草案记录](evidence/E0-04/task17-local-source-draft-20261203/LOCAL-ONLY.md)已随清单及流式读回复验归档，草案本体保留于 scratch：压缩包 124,147,369 B，SHA-256 `947615d586d9e81eb4fe4f9a8ffb524fcafb1c590343926c8663906d5d56d6fd`，队长独立流式校验 33 个成员、解压流摘要及本地 WASM/ESM 精确配对，未解包。只绑定 task-17 原始产物，不关联旧 r248 缺失包，尚无最终发布 ZIP、不关闭 OBL-15。

自动续轮 10：已核对台账、发布包摘要与 E3-08 的[引擎选择记录](evidence/E3-08/ENGINE_SELECTION.md)，修正“新版 WASM 尚未构建”的历史描述，现行套件和选择不变。task-56 [新旧编译器对照](evidence/E3-08/compiler-parity-20261203/REPORT.md)：同一渲染器与 23 字体、25 资源校验，6 个合成用例可观察结果一致（SVG、诊断、基线与固定日期整篇 PDF），但五份原始矢量字节均不同。两轮结果矩阵一致，队长复算通过。task-57 [独立审查](evidence/E3-08/compiler-parity-20261203/VECTOR-REVIEW.md)将差异限制在 Worker 内编译器到渲染器的交接，未发现原始矢量出线协议或持久化。确切变化字段未证；生产晋级要求实际 canvas PNG 与同输入旧版→新候选→回退和旧回复的跨配对隔离，不能以本地 SVG 对照代替。仅隔离 Node，不代替完整黄金集、严格浏览器、生产 Worker 或双宿主。task-54 拒绝和 task-53 浏览器运行前置维持原状。

自动续轮 11：针对总计划 E4-02 已批准的带编号图像复制，task-58/59 并行只读探查编号来源/身份与单公式导出/测试两条独立路径。便携 HTML 的编号说明不等于剪贴板图像自带编号；尚未改 UI、剪贴板、宿主或数据。task-59 证实既有 Copy SVG 是文本写入、PNG 才走图像剪贴板，且 r229 不修改 SVG 像素内容；接入前需裁定编号布局、格式与按键/降级。task-58 证实仅同一明确获取的已保存快照可按唯一原生块及实时公式定位关联；标题/前序公式变动可改号而目标源码与 SVG 不变，不能称实时编号。两项探查已完成；建议首版由现有 PNG 选项显式勾选“附已保存编号”，右侧只加 `(1.1)`，未绑定/冲突则不出图，剪贴板不可用时仍可显式下载同一带编号 PNG。不隐式读取或退回无编号。该可见行为待用户决定；未实现、未触碰 E2-02 条件保存。

自动续轮 12：E4-02 可见行为继续等待用户裁定；并行路径改为 E4-01 已有公式索引，task-60 已交[11 个新增离线快照/定位回归](../../tests/features/formula-index-reconciliation.test.mjs)：同文移动、同源复制、跨文档、删除、重建、类型歧义及上下限。队长审读并复跑，定向 14/14、Node 24 全量 1944/1944，根包内容不变。相同可见快照可对应重建节点，不证明历史身份或实机同步；不改全库、不实现编号图片。

自动续轮 13：task-61 仅补 E4-02 既有显式跨文档核对的离线回归：重排后编号变更但目标身份不漂移，取消在途读取不接收部分结果、不打开下一份文档。与编号图片可见行为的裁决相互独立，不写产品或宿主。[两项测试](../../tests/features/equation-related-reconciliation.test.mjs)经队长复跑，定向 7/7、Node 24 全量 1946/1946，根包摘要不变；不计真实宿主重排签收。

自动续轮 14：队长复算 [Universe 锁](../../examples/universe/packages.lock.json)与六个既有本地归档，全部尺寸和摘要匹配。task-62 并行方向回到 E3-08 的真实包语料差异验证：固定新旧编译器、同一渲染器，对照 CeTZ/Fletcher/Lilaq 和等长 CSV 更新、恢复以及缺包后普通公式。[本地矩阵](evidence/E3-08/universe-pair-regression-20261203/REPORT.md)已产出并归档；队长复核两轮矩阵、七对 SVG 字节、CSV 更改与还原。缺 Fletcher 的有界负向诊断相同，随后普通公式不变；保留原始矢量和注册表回调次数差异，不推导实机性能。只在离线 Node 和新 scratch；不替换资产，也不复跑受阻的严格 CSP 或 Worker 协议。

自动续轮 15：对总计划 E5-04 分两域只读探查：task-63 已完成：E1-07 有历史大文档去重及同包双端离线证据；E4-02 r229 证明三图三工件与编号/链接保真，不是同图复用或宿主公开发布证据。task-65 [静态合成组合回归](../../tests/features/formula-export/numbered-portable-composition.test.mjs)已通过：5 个公式只生成两个 SVG，便携与 ZIP 的 SVG 字节一致；章节重排后编号 `(1.2)`→`(2.2)`、目标不漂移、不新增编译，重号无链接。夹具 DOM/编译器替身，真实管线封装，队长复跑定向 103/103、全量 1947/1947，根包摘要不变，不证明浏览器像素或公开发布；task-64 跨 realm 原生 PDF 曾因 2/2 活跃槽不足未启动；宿主模型更新后重新预检并在释放槽位后启动（quality/scout Sol `medium`）。当前 quality 默认 scout Sol `medium`、builder Sol `xhigh`；architect/reviewer 配置的 Astra/6.1 Sol 不在宿主白名单。按用户授权，对需要这两个角色的新调用使用已单独通过预检的 Sol `high` override，不改 tier/白名单，不影响已运行成员。task-64 [证据分层](evidence/E5-04-cross-realm-evidence-map.md)完成：历史 p8 原生 PDF 只证明关标题一次，连接的 Web 预览与独立 PDF 窗口不同；队长复跑本地前置 4/4。仍待获准 stock/patched 同包原生标题开关重排和 PDF 读回。静态烘焙证据不等于外部发布，不启动宿主或改变公开流程；E5-04 父项未签收。

自动续轮 16：task-66 由 quality/reviewer 的已核验 Sol `high` override 执行 E3-08 同机旧/新配对性能测量：交错新进程、至少各五轮，同语料与冻结渲染器，分别记录初始化、温编译/渲染与内存采样及正确性。[归档与复算](evidence/E3-08/node-pair-timing-20261203/REPORT.md)：6 组交错、12 个新 Node 进程，192 SVG 和 192 PDF 摘要均一致；首份整篇 PDF 的中位数 36.40→51.98 ms，配对差中位数 +17.01 ms（6/6 慢），峰值进程 RSS 216.82→217.45 MiB。首份发生在一次公式渲染之后，暖态不见一致减速；这是引擎升级成本的本地证据，不当作浏览器/手机、30 分钟稳态或 E6-01，不调整预算。

自动续轮 17：task-67 用已验证的本地对应源码草案与固定工具，在全新空缓存目录独立重建 task-17 页段候选，逐阶段比较 Cargo 原始 WASM、bindgen、优化 WASM 和胶水/类型；不更改既有工件和发布资产，不以等价输出冒充位级相同。[task-67 独立离线重建记录](evidence/E5-02/independent-rebuild-20261203/CHECKPOINT.md)：构建退出 0，11 个匹配阶段中 8 个文件逐字节一致，三个 WASM 均不同；队长复算所有摘要和偏移。两个构建各自嵌入实际目录，不能把这当作全部解释。task-68 [只读归因](evidence/E5-02/independent-rebuild-20261203/PATH-ATTRIBUTION.md)定位 raw 首差在 `__data_end`，数据段缩短及地址传播与路径相关，仍有未解释字节，Binaryen 工作者数也未单独隔离。task-69 [固定 Rust 微型双路径探针](evidence/E5-02/canonical-path-probe-20261203/REPORT.md)经队长复算 32 项：仅同时覆盖 host/wasm remap 且显式提供虚拟构建字符串时，未经修改的两份 WASM 完全相同；普通生成字符串和内部依赖文件不会自动消除物理路径。task-70 [真实引擎审计及 v1 口径](evidence/E5-02/independent-rebuild-20261203/ENGINE-TWO-ROOT-RECIPE.md)查实旧构建还从父 Git 树取到 `WBG_VERSION`，与路径 remap 独立；保持源不变，真实 I/O 路径不虚拟化，隔绝父 Git 并复核 schema。task-71 以 quality 默认 Sol `xhigh` 开启两根无缓存离线构建。v1 的源/工具/Git 前置过，但 [Rust 元数据查询收据](../../tmp/e502-engine-two-root-v1/a/receipts/rustc-holds.jsonl)显示 Rust 退出 0、两个预期不支持 crate type 警告被本地 wrapper 的空 stderr 守门误判，0/11 工件比对。队长确认无 WASM，原执行者仅修精确匹配的查询、先验正反守门，在新的隔离目录续跑，保留原记录。续跑成员意外中止；[校验差异](../../tmp/e502-engine-two-root-v1-query-fix/query-guard.diff)与[15 条正反守门 PASS](../../tmp/e502-engine-two-root-v1-query-fix/query-guard-tests.log)已救回，两个目录均无 WASM、无构建 checkpoint，原成员已回传：续跑 preflight 退出 0，无续跑 Cargo 命令、无授权拒绝（错误 argv 被拒是负向测试）。队长回读确认无 WASM、进程和构建 checkpoint。原成员按原期限续跑一次：精确查询守门在实际 Cargo 通过，A 在 123.64 s 的[`az` 无显式 target 元数据探针](../../tmp/e502-engine-two-root-v1-query-fix/a/receipts/rustc-holds.jsonl)因未知形态中止，Rust 未接收该探针；B 未编译，仍 0/11，未重置或重试。[v1 续跑收据](evidence/E5-02/engine-two-root-v1-hold/checkpoints.log)已归档。task-72 静态盘点确认 `az` 无 `--target` 的探针检查 host rustc，但结果用于 WASM 构建的 cfg；另发现 `cargo -vv` 解析漏项。核查确定 Cargo 在引号内保留描述的真实换行，旧逐行解析漏 30 条编译、3 条脚本；重组后 192 条编译 argv 多重集吻合、22 条脚本（其中 1 次 wasm-bindgen-shared），不是对子进程启动的完整取证。task-73 [只读多行解析](../../tmp/e502-cargo-record-audit/README.md)已交，队长复跑 15/15，回执逐字节匹配，绑定原日志哈希；不改变 Rust 运行守门。批量探针和真正重建仍待，不能用日志解析通过宣称执行通过。不逐次重跑、不把未知调用当功能不支持；task-71 维持 HOLD。原候选不改，仍不计浏览器/宿主、最终 ZIP 或 OBL-15。

自动续轮 18：task-74 只用固定 Rust 1.88.0 和新 scratch 对已审读微型源码批测真实特性出口：`az` 的隐式 host 探针预期通过，`anyhow` 的 wasm 夜间特性应在 stable 明确拒绝；核对打开 remap 前后语义及诊断不变。[四次直调](../../tmp/e502-v1-feature-probe-batch/probes.jsonl)完成：`az` 两次退出 0，metadata 逐字相同；`anyhow` 两次退出 1 且 E0554 字节一致。队长复核源码和所有产物摘要。未运行 Cargo、原 build script 或宿主，不改旧 wrapper；不证明实际调用或物理路径覆盖。

自动续轮 19：task-75 用小型自创离线 Cargo 夹具观察真实 host/linker、WASM linker 及嵌套 Rustc 的身份和调用形态，仅跟踪本任务派生进程。[隔离前置](evidence/E5-02/host-toolchain-trace-preflight-hold/sandbox-preflight.log)在设置 UID map 时 `Operation not permitted`、退出 1，未到跟踪或 Cargo。已归档静态工具摘要，不能当观察；task-75/71 均 HOLD，下一步需获授权并可验证的隔离构建环境。未重试、未以低防护替代、不重跑完整引擎，不改旧产物。

自动续轮 20：隔离方案 HOLD 后换回独立 E4-04/E4-06，task-76 复核内部只读 Agent 保存快照的同文授权、游标、撤销、诊断与建议无写入的证据，task-76 独立核查通过内部单快照只读边界，明确 128 KiB 计有效行/提案而不是整个 envelope，缺会话初始化在途撤销的回归。task-77 [初始化迟到回归](../../tests/renderer/render-preview.test.mjs#L1476-L1575)以真实会话、合成前端挂起摘要直至旧快照换出；旧输出、分页、检查与建议均不恢复，重跑只读新快照。[访问器计数](../../tests/features/formula-agent-read.test.mjs#L20-L24)为 0。队长复跑两套 267/267、全量 1948/1948、严格类型通过，根包无变化。不改预算、生产或授权语义。不开启外部传输、不复跑受拒动作、未启动宿主。现场和发布包保留。

自动续轮 21：task-78 [只读查询边界回归](../../tests/features/formula-agent-read.test.mjs#L86-L142)核验第 129 个游标淘汰最旧（重用不改变淘汰顺序）、UTF-8 超预算行不跳过、按顺序返回最多八个唯一用户诊断范围且无原始字段。定向 7/7、Node 24 全量 1951/1951、严格类型均通过，根包摘要不变。只补测试，无外部接口或产品改动。

自动续轮 22：task-79 为总验收生命周期门禁补确定性调度器组件压力证据：至少 100 次创建/销毁与 1,000 次真实调度替身执行，观察订阅、队列、迟到与取消归零。[组件压力回归](../../tests/renderer/compile-scheduler-lifecycle-stress.test.mjs#L29-L125)完成：确切 100 次创建/销毁与 1,000 次替身执行，队列、活动与订阅最终归零，已取消队列预算可复用，迟到成功不交给输出计量。队长复跑调度 68/68、全量 1952/1952 与严格类型通过，根包未变。不计生产 Worker、计时器/内存趋势或 E6-01 签收，既有环境/授权 HOLD 不变。

自动续轮 23：task-80 针对 E5-03 文档编译面板的合成后台回归，验证 `visibilitychange` / `pagehide` 触发释放、迟到输出不恢复、前台后需显式编译重建、关闭移除监听。[两项真实面板合成回归](../../tests/features/typst-document-background-lifecycle.test.mjs#L115-L197)落实，队长复跑定向 4/4、全量 1954/1954、严格类型通过、根包摘要不变。不同于 r248 可见桌面闲置实机子门禁，也不代替 Android/iOS、RSS 或实际后台切换。只新增测试，不改产品。

自动续轮 24：更新上表中已解决的固定工具前置，保留 Node 实验、双目录构建 HOLD 与实机待验的区别；task-81 [平台准备记录](evidence/E5-06-platform-readiness.md)已归档：r208 同包覆盖 Linux Electron 与补丁 Windows Web 的包作用域，不是 Windows 原生或当前候选；r248 仅 Linux 桌面空闲回收。队长复算 r248 与根 ZIP 两个不同摘要。E5-06 仍是待办，不改支持承诺。首选输入为可授权的一次性 Windows 原生环境与准确版本、隔离方式、Windows 可见合成目录及安全退出条件。

自动续轮 25：不重复等待 Windows 环境或编号图片选择，task-82 独立审查 E3-02 只读双向语法预览：总计划承诺的有限语料与拒绝、原文保真、原始 r189 证据。与 R1 的宿主行内/块结构转换、E2-02 条件写回完全分开；不运行宿主。task-82 独立审查发现已支持的单列多行 `cases(a, b)` 反向解析把逗号当列，改变行结构却不提示；task-83 [限界修复](../../src/features/conversion/typst-to-latex.ts#L369-L429)已实现并保留显式分号旧式和现有双列语法，不扩大语法承诺或写回范围。[往返测试](../../tests/features/conversion-preview.test.mjs#L15-L34)及相关测试 87/87、全量 1959/1959、严格类型队长复跑通过；task-84 独立复核 HOLD：旧递归分组仍将引号内的 `|` 或 `)` 当作结束符，使两条已有前向输出反向被拒（原文保留）；task-85 要求分组关闭为标点 token，[两个往返](../../tests/features/conversion-preview.test.mjs#L28-L44)保持原文、两行与有损提示。队长复跑转换 90/90、全量 1962/1962 及严格类型通过；task-86 原 reviewer 54 条定向与 6 个合成探针通过，解除引用标点的补丁 HOLD，确认旧式分号、矩阵、拒绝原文与双向损失提示未回归；未改写回或发布包，未补编译/渲染或原生替换门禁。

自动续轮 26：task-87 把 task-85 三例纳入现有固定 WASM 离线转换编译门禁，[作者编译记录](evidence/E3-02/cases-locked-wasm-20261203/conversion.log)退出 0：往返 25/25（含新例 3/3）、子集 15/15、仅正向 1/1。队长复算输入和日志，独立 25/25 验锁结果逐字节同一；复跑在验锁输出后未退出，终止于编译前，未宣称第二次编译通过。此为纯本地 Node 原始编译，不改产品语法、未启用写回、不重构建包、与任何受限浏览器/Worker 方案分开。

自动续轮 27：并行只读探查两个后续分支。task-88 查实旧实机写入记录不是当前仅草稿候选、没有原子 CAS 或当前原生撤销；OS IME 仍开。由于对话框已跳过 composing / 229 而文档捕获快捷键没有，task-90 [入口回归](../../tests/renderer/render-preview.test.mjs#L1065-L1104)完成，队长通过定向 267/267、全量 1966/1966、严格类型；不是 OS IME 验收，不重试受拒动作。task-89 发现同一规范化附件可能分别进入公式资源图和正文光栅，现有两条读回各自一致仍可能混用 A/B；task-91 [三组复现证据](../../tmp/e309-shared-attachment-evidence/README.md)经队长独立运行：暖缓存 A/B 返回旧 SVG 与新 PNG（两图 72 B、不同 SHA）；A/A 与 B/B 正常。task-92 按已读规范路径与 SHA 比较、现有 stale 在成品交付前拒绝：队长复跑[真实管线的 VM 回归](../../tests/renderer/render-preview.test.mjs#L4171-L4324)通过暖缓存 HTML/ZIP、取消、实际字节恢复和同名不同来源，且不增读；全量 1967/1967、严格类型、根包不变。不宣称工作区原子快照或实机接受。task-93 请求独立复核归属、失败占位和缓存组合；原实例恢复复核后 HOLD：由报告问题 ID 反推未输出会跳过附带同 ID 警告但实际输出的 SVG。task-94 已改用[打包时的真实成员](../../src/features/formula-export/document-export-files.ts#L225-L264)，仅内部传递并补同 ID 警告回归：正例仍带警告，暖缓存 HTML/ZIP 不同字节仍拒绝，保留失败占位；不新增请求。队长复跑定向、全量 1967/1967 和严格类型通过，根包不变；task-95 独立静态复核 PASS：实际成品成员、警告和失败占位正确分离，无额外读取或公开字段，保留交付前的取消检查；审查者未运行 Node 24，运行证据由上面的队长复跑提供。只关闭补丁 HOLD，E3-03/E3-09 父项不签收。验收状态不变（E2-07/E3-09 待办，E3-03 进行中）；队长已从权威表重算 43 行（13 签收、23 进行中、7 待办）、根包摘要未变。

自动续轮 28：task-96 为 E5-05 起草默认关闭的可选服务编译协议，围绕主动同意、文件白名单、隔离/限额、撤销及隐私；保留 Android/iOS 各自实测与用户选择部署两个门槛。[协议草案](ADR-010-REMOTE-COMPILATION-PROTOCOL.md)已回读，11/11 相对路径/行号通过；task-97 独立评审 HOLD：需明确离线是要求、认证接收方和认证后复验、本地失效不自动联网、服务撤销生效和删除读回分离；task-98 原作者完成四项澄清、队长复核 11/11 链接及现有根包；task-99 原审查者逐项复核 PASS、草案 HOLD 已解除；E5-05 仍待 E5-03 双平台及预算，不启动服务。仅文档，无运行时证据。纯文档，无实现、无启动、无上传；不把桌面或合成后台证据转写成移动验收。

自动续轮 29：task-100 把 E6-02 既定升级/回退门禁写成仅合成夹具的演练交接，区分安装包与配对资产、插件私有状态、宿主笔记三类边界；[合成演练交接](E6-02-SYNTHETIC-UPGRADE-ROLLBACK.md)完成草案，列明恢复前置、失败停止和证据格式，队长复核 43/43 引证范围；task-101 独立文档审查 READY；按建议明确缺失、有效为空、拒绝、未知四类，并在恢复启动前逐项核对存在性/大小/摘要。不执行迁移/回退、不改根包或支持矩阵，E6-02 保持待办。

自动续轮 30：task-102 承接演练文档的「缺失不等于有效空」实际缺口。预设读回把明确缺失归入空态作为首次保存基线没问题；但全局/作用域清空写后若仍缺文件，当前规范化字符串可能误报落盘。[全局/作用域六组 VM 对照](../../tests/renderer/render-preview.test.mjs#L5602-L5682)复现缺失后误报，修复只要求写后确认存在；首次保存、真实空文件和拒绝时原渲染均通过。队长复跑 285/285 定向、1973/1973 全量及严格类型；根包不变，不运行宿主或实际迁移，不声明 CAS。

自动续轮 31：task-103/104 并行只读核对字体与 Typst 包两个独立私有注册表是否也把写后缺失误当成正常空态；各以当前存储与活动渲染或包世界为准，不把预设结论机械复制。task-103 确认最后字体移除时同样会把写后缺失误报空；task-105 在现有 VM 区分空与缺失，不改重载边界。task-104 确认包注册表已显式拒绝写后缺失，只缺同一条件的回归，不需改生产；其 Git 历史读审批超时未重试。task-105 原实例续轮再次中断，但已留下[字体保存改动](../../src/index.ts#L475-L511)与[两项真实设置路径的合成回归](../../tests/renderer/render-preview.test.mjs#L4525-L4595)。队长核对修改并独立通过 2/2、全量 1975/1975、严格类型及 diff 空白检查；未发现需要替代执行者的余项，无声称原成员跑过测试。不重复未核实的调用，不安装、移除或修改真实数据。

自动续轮 32：task-106 把包注册表已存在的写后缺失拒绝加入回归门禁；最后一项合成作用域包删除、确认回执但新鲜读回缺失时，保留现有列表并停止写入。[定向用例](../../tests/renderer/render-preview.test.mjs#L6210-L6279)锁定 1 写、3 读，原作用域和 SVG 不变，不触发额外编译；同实例后续新渲染仍有同一包字节。队长复跑 277/277、全量 1976/1976、严格类型通过，保留真实空/冷开对照；只测试，未动生产、根包或宿主，task-104 Git 历史超时不重试。

自动续轮 33：task-107 将 E6-02 手册里的预设旧态冷读、仅显式保存变更、由实际合成存储再次冷开与保留无关层串成一个可核回归。[v3→v4 的 VM 冷开/保存/重开](../../tests/renderer/render-preview.test.mjs#L5572-L5633)按实际 fake store 证明 0/1/0 次写入、作用域不变且新实例重新编译同一有效源；[未来版本](../../tests/renderer/render-preview.test.mjs#L4426-L4440)拒绝且字节不变。队长复跑 288/288、全量 1976/1976、严格类型，根包未变。只走当前 VM 组合入口，不替代旧二进制兼容、原生备份恢复，未启动真实宿主或改生产。

自动续轮 34：task-108/109 并行盘点 E6-02 证据。分别核 JS SBOM/锁/worker 输入口径，以及根 ZIP 实际载荷与现有披露；不把源依赖图、测试工件或历史 r248 当成当前根分发物。task-108 确认现有 JS SBOM 的 4 生产/18 开发声明及 307 个包标识匹配当前锁，但锁字节摘要不同；历史 bundle byte attribution 也不绑定当前候选。队长复算当前 Bun 锁 71,149 B、声明的胶水修补 498 B 摘要，后者未跟踪；不更新历史 SBOM 为当前、不擅自纳入或发布。task-109 原实例恢复，队长独立核根包 82/82 CRC、25/25 锁资产，JS/Worker 与 E2-01 对应；[发行基线](evidence/E6-02-distribution-baseline.md)区分归档工件、旧 SBOM 与后续精确构建绑定，不补替代源码、不发布。自动续轮 35：task-110 原实例接续完成[源码 CREDITS 聚合大小/摘要](../../CREDITS.md#L88)修正，冻结 ZIP 仍为历史文案。队长复跑许可 11/11、全量 1977/1977、严格类型、证据引证 13/13，根包不变，未重打包。

自动续轮 36：task-111 复用现有严格 ZIP 检查，补可复算的归档 SHA 与成员表；[实现](../../scripts/check-release.mjs#L618-L653)与回归通过，队长复跑 23/23、全量 1978/1978、严格类型；[冻结根 ZIP 成员表](evidence/E6-02-root-archive-members.json)由新 helper 生成并用独立读取器逐项核对 67/67（另 15 显式目录）。证据只关联解析的字节，现有 dist/归档对照和失败门禁保持，绝不把解析成功当成发行验收。不重打根包、不改发布流程。

自动续轮 37：task-112 为 E6-02 明确最终候选的 main/Worker 构建图如何绑定实际 Bun 锁、变换和归档成员。[准备规格](E6-02-JS-BUILD-PROVENANCE.md)在原实例接续完成，队长回读并验证 27/27 引证；明确 Worker 子构建、main 以及归档同哈希对账边界。下一切片是纯收据核对（模拟通过、缺失、重复和漂移），不是实际模块采集。重用实际构建证据点，不用历史 SBOM 猜内容；不运行需私有网络命名空间的 P0，不改构建、根包或发布。

自动续轮 38：task-113 按 JS 溯源规格实现独立纯收据对账。[纯对账](../../scripts/publication/reconcile-build-evidence.mjs#L144-L206)完成，严格匹配精确 ZIP、两个锁、三个 JS 输出阶段及提交资产；缺失、重复、未通过或漂移返回原因，不返回工件 ID。队长复跑 82/82、全量 2060/2060、严格类型；根包不变。无 I/O 或 UI/构建接线，不能验证收据来源、实际包图或资产完备性。

自动续轮 39：task-114 核对真实固定数据的候选许可边界——以 hayagriva CBOR 和当前署名清单静态检查此前未经此轮复核的 task-17 页段编译器，与冻结 E2-01 工件成员作对照。[逐字节配对结果](evidence/E0-04/task17-csl-byte-coverage.md)独立复核：task-17 与根编译器均 81/81 样式、56/56 locale 各一次，根渲染器两组为 0；根包三份文字与当前源码相同。未执行 WASM、未补缺失对应源码，不替代最终分发物或 OBL-14/15 验收；其他授权前置不变。

自动续轮 40：task-115 只读复核未签收 E2-06 现有 PNG/SVG 的临时 DOM、Blob URL、失败路径和保真，不运行下载/剪贴板，不引入 E4-02 编号或原生写入。task-115 确认注入的 click 异常会跳过链接清理而不跳过 URL revoke；task-116 [资源清理](../../src/features/formula-export/export-actions.ts#L40-L63)在挂载或点击抛错时尝试移除链接，且一次尝试 revoke，原错误保留；[四个假 DOM 对照](../../tests/features/export-actions.test.mjs#L45-L89)通过。队长复跑 16/16、全量 2064/2064、严格类型，根包摘要不变。栅格同步异常、超时、原生下载和剪贴板仍分开，不把替身当平台用例。

自动续轮 41：task-117 将已知同步 DOM 栅格异常接回已有 PNG 不可用提示路径，保留像素预算与 Blob URL 清理，不自动下载 SVG，不添加定时策略或宿主授权；[栅格适配器失败回归](../../tests/features/export-actions.test.mjs#L149-L211)验证创建、图片来源、绘制与编码异常返回不可用，清理、原 Blob 与预算保持。队长复跑 28/28、全量 2076/2076、严格类型通过，根包不变。若解码/编码回调长期不返回仍会等待；未新增超时或实机验收。

自动续轮 42：task-118 只读追踪单公式 PNG 的源、挂载结果和用户动作的绑定，区分用户主动请求的快照、编辑后连接到新视图的迟到结果、已交宿主的动作与本地状态提示。task-118 确认渲染开始后登记代次：先捕获 A、再启动 B 时现有栅栏应拒绝 A；若 B 已开始而仍显示 A，或选项打开后元素改绑，则不能从同一包键推断快照身份。task-119 [定向 VM 回归](../../tests/renderer/render-preview.test.mjs#L6077-L6218)锁定前一项：同包路由 B 提交后 A 迟到编码无下载链接、PNG URL 或交付；未变更控制收到原 Blob 和 A 文件名，URL 归零。队长复跑 278/278、全量 2077/2077、严格类型通过，根包不变；后两种不自行定义产品行为。不定新关闭/超时策略，不复跑原生剪贴板或下载。

自动续轮 43：task-120 核对 E5-01 现有工作副本中依赖文件替换的合成生命周期：失败保留原草稿及依赖，关闭时挂起读取不得接纳。[实际面板合成回归](../../tests/features/typst-document-selection-lifecycle.test.mjs#L194-L270)确认替换失败时编译仍收到原草稿、两份原依赖的精确路径/字节/SHA，关闭后不续读第二文件、不恢复迟到 PDF 或监听。队长复跑 10/10、全量 2078/2078、严格类型通过，根包不变。只测试实际对话框和合成 File/编译器，不涉及原地保存、真实宿主、存储版本或重跑受限操作。

自动续轮 44：task-121 仅验证现有页段 **PNG ZIP** 面板，不涉及 PDF 新协议：有首张后取消不得交付部分 ZIP，迟到页不得覆盖后续显式范围结果；[回归](../../tests/features/typst-document-png-range-panel.test.mjs#L122-L245)覆盖点击取消及改范围两路径，逐字节核对新范围 ZIP 的三张合成页和清单，旧页迟到不交付、不触发旧范围后续页。队长复跑 5/5、全量 2080/2080、严格类型，根包不变。无真实下载或宿主，不重启受限操作。

自动续轮 45：task-122 准备 E5-03 真机验收最小矩阵，将 Android/iOS 的进程内后台恢复、实际终止、离线冷暖、Worker 与进程内存独立取证；[移动端复验交接](E5-03-MOBILE-ACCEPTANCE.md)由原实例补齐，队长核对 16/16 链接及冻结 P-06/总计划：已有生命周期压力口径，无 Android/iOS 数值内存上限；各平台需独立证据及获批预算，不用缓存字节或桌面结果替代。只收敛预检和精确候选校验，未连接设备、未运行验收，根包不变。

自动续轮 46：task-123 修通 E5-04 跨窗口 PDF 的历史引证与未执行验收轨迹，[证据图和逐态读回清单](evidence/E5-04-cross-realm-evidence-map.md#L14-L22)说明同一精确 ZIP 的原版/补丁原生选项开→关→开、视图代次、覆盖与系统保存；队长复核 17/17 引证及摘要。历史 p8 只证关闭标题的一次原生保存，KaTeX 对照不冒充同次；本轮未重跑历史 4/4。静态 HTML/ZIP 不证明公开发布，未接入宿主或调用发布。

自动续轮 47–49：task-124 已派发完整资产锁字节绑定。中断后确认工作区有[原实例实现](../../scripts/publication/reconcile-build-evidence.mjs#L217-L271)，未发现持久新增回归或成员完成回执；任务板仍待验。队长用单次离线合成检查 8/8（完整、遗漏、额外、ASSET/ZIP 同漂移但不符锁、格式字节变化、无效 UTF-8、重复、未通过），既有对账 82/82 和严格项目类型通过，根包不变。接续消息收到 `review-cancelled / next:stop`，不重发、不替换实例、不覆盖已存成果。单次核验不替代持久回归，不接构建或发布。

自动续轮 50：task-125 针对 E4-05 内部只读转换建议，补原生块内两个行内公式原文不变但槽位重排的合成证据。[新回归](../../tests/features/formula-agent-read.test.mjs#L60-L106)确认旧修订在旧槽位/新槽位均拒绝，刷新地址后准确绑定，不变快照可重建，旧会话直到被撤销仍只服务自身快照。队长复跑定向 8/8、全量 2081/2081、严格类型，根包不变；不接写回、CAS、外部传输或真实同步。独立于保留待核的 task-124，不重试受取消的消息。

自动续轮 51：task-126 修 E4-04 已有只读查询的准备错误：收集诊断快照同步抛错发生在 Promise 边界前，会让按钮已禁用却无法重试。[修复](../../src/features/agent-api/panel.ts#L46-L62)保留诊断同步调用和撤销守卫，失败走通用提示、清空旧结果、允许显式重试；[两个假面板回归](../../tests/features/formula-agent-panel.test.mjs#L30-L122)分别覆盖同步适配错误和异步会话失败。队长复跑定向 10/10、全量 2083/2083、严格类型，根包不变；不改变读取授权、查询范围或外部接口。

自动续轮 52：task-127 修 E3-09 现有预览/属性成对读取的清理边界；一支报错时停止同批挂起的另一支，保留原错误、并行性和既有回读比较。[实现](../../src/features/formula-export/document-export-input.ts#L88-L111)用局部合并信号取消同批另一支，不等待忽略取消的适配器；[测试](../../tests/features/formula-export/document-export-input.test.mjs#L90-L188)覆盖首次/回读、调用方取消、重试以及错误原样返回。队长复跑相关 18/18、全量 2086/2086、严格类型，根包不变。不新增网络动作/跨端协议，不证明宿主快照原子性或原生运行，E3-09 父项未签收。

自动续轮 53：task-128 将文档 HTML/ZIP 导出面板收到的原生 DOM `close` 事件接到现有关闭清理；应用单实例引用不能留在已关闭面板，迟到结果和旧按钮不交付。[修复](../../src/features/formula-export/document-export-dialog.ts#L38-L50)沿用幂等清理；[两组回归](../../tests/features/formula-export/document-export-dialog.test.mjs#L74-L124)证明收到 close 后进度/工件不复活，旧下载控件不交付。队长复跑相关 10/10、全量 2088/2088、严格类型，根包不变。只跑假 DOM，不加用户关闭规则，不启动宿主、下载或公开发布。

自动续轮 54：task-129 验证并修 E4-06 索引重建的既有超时。下游不响应取消时也要让本地等待退出、显式可重试；旧结果不得回写。[实现](../../src/features/formula-index/dialog.ts#L11-L23)保留在点击栈发起读取、准确接收原中止原因；[受控回归](../../tests/features/formula-index-timeout.test.mjs#L90-L160)覆盖不合作读取、显式重试与迟到、相关目标不继续读取及先中止不发起。队长复跑 3/3、全量 2091/2091、严格类型，根包不变。不改 12 秒、不增加读取或跨端授权，未启动思源。

自动续轮 55：task-130 修 E2-05 草稿片段设置关闭时的旧提示定时器归属。已发起的设置保存不因 UI 关闭被撤销，只回收界面 8 秒提示；旧收据不触碰重开的新轮。[假计时与保留回执回归](../../tests/features/formula-editor-dialog.test.mjs#L685-L780)覆盖关闭/销毁、旧回调与旧收据不清新计时、正常恰 8 秒提示及无自动重试。队长复跑 27/27、全量 2092/2092、严格类型，根包不变。合成存储，未调用真实配置、写入或宿主。

自动续轮 56：task-131 修 E2-05 草稿片段设置恢复默认时的写后确认。首次缺失允许装载默认和无变化不写；设置真正写回须读到实存、合法、完全匹配的默认记录。[四组回归](../../tests/features/snippet-preferences.test.mjs#L43-L62)验证缺失、匹配、无效和不匹配；每次两读一写，无重试。队长复跑 35/35、全量 2096/2096、严格类型，根包不变。仅合成读写与回读，不声称主机 CAS 或实际耐久性。

自动续轮 57：task-132 静态核对旧 Windows 驱动能否作为 Microsoft Store 原生验证的前置。[前置和停手条件](evidence/E5-06-platform-readiness.md#L12-L30)已复核 25/25 引证。旧驱动启动补丁内核+独立 Chrome，甚至只读名义的引导也会修改隔离设置，不适用活动 Store 版。需用户确认 Store 身份/版本/架构、一次性工作区与可见合成路径、正常启动/退出，再用精确同包。未执行驱动、探测安装或使用历史 Windows Web 替代桌面。

自动续轮 58：task-133 复用私有 JSON 已有 5/12 秒期限，避免已返回但不响应 abort 的响应流长期挂住读回；失败回收 reader 不改变路径、预算、确切缺失口径或注册表写入。原实例接续交付[读取清理](../../src/features/resources/plugin-private-json.ts#L20-L71)和[八项回归](../../tests/features/plugin-private-json.test.mjs)：流超时/解码异常或超预算取消、reader 解锁，整个 request 尚未返回则不声明硬中止。队长复跑 16/16、全量 2104/2104、严格类型，根包不变。只用合成流，不接真实主机。

自动续轮 59：task-134 针对 E5-04 便携 HTML/紧凑 ZIP 的长 CJK 文件名裁切，保留 80 UTF-16 单元和既有字符过滤、扩展名，同时不切开补充平面字符。[测试](../../tests/features/formula-export/document-export-files.test.mjs#L32-L64)覆盖恰好完整、落在中间、刚好越界及既有文本规范化；两种内存格式文件名有效、工件内标题仍完整。队长复跑 18/18、全量 2116/2116、严格类型，根包不变。只合成打包，未调用原生保存或发布。

自动续轮 60：task-135 静态比较 E5-02 已存在的两个精确优化 WASM，确认重建字节差异是否越过类型化 JS/WASM 链接面；[静态回读](evidence/E5-02/independent-rebuild-20261203/ABI-SURFACE-READBACK.md)证明 80 个 `wbg` 函数导入和 57 导出按类型与向量次序相同。队长复算两枚工件摘要并独立读取原始段：声明段逐字节相同，仅代码、data-count、data 段不同，7/7 引证通过。仍仅 8/11 输出字节复现，不改原字节、不运行或重建、不绕过此前受限门禁，无运行/许可/发布验收。

自动续轮 61：task-136 在已获准的本地合成 Node 层，以独立初始化的两套精确 WASM/ESM 对照同一页段 PDF、警告与拒绝；[运行收据](evidence/E5-02/task17-task67-node-pair/RECEIPT.md)显示 11 份 PDF 逐字节匹配，五项拒绝及警告/错误匹配，均不落盘；队长复跑并对整份 JSON `cmp` 相同。仅 JS 守卫零尝试，不声称 OS 网络隔离。不是重建或复跑受限浏览器，不改变复现失败、配对发布或宿主门禁。

自动续轮 62：task-137 补两套固定页段 WASM 的合成内嵌文件负控件。整篇允许内嵌作正对照；含内嵌文档的页段即使省略该页也不能产出 PDF；移除后恢复只对合成输入核对。[证据](evidence/E5-02/task17-task67-node-embedded/RECEIPT.md)对两套每个范围 × 两诊断模式的 12 次调用均抛出同一精确拒绝字符串、不输出 PDF 或结构化信封；整篇有内嵌标记（未提取载荷）；改回无内嵌源后各范围恢复。队长复跑整份 JSON 逐字节一致，根包不变。既有 Node 配对，不重建、不运行浏览器、不宣称脱敏或签收发布。

自动续轮 63：task-138 回收 E3-01 作用域预设窗口的旧控件和 8 秒保存提示，收到 `close` 走既有清理；区分释放 UI 和已发宿主操作仍需完成读回。[三项回归](../../tests/features/presets-scoped-dialog.test.mjs#L105-L155)证实关闭只清一次、恢复焦点、迟到回执及旧控件不动作；打开时正常保存回执和 8 秒提醒保留。队长复跑定向 6/6、全量 2119/2119、严格类型，根包不变。不改持久化或写前授权，只用假 DOM、时钟和存储回复。

自动续轮 64：task-139/140 两路独立只读复核合并。台账仍 13 已签／23 进行中／7 待办，发布 `preparation-only`。首选打通 [Windows 原生入场](evidence/E5-06-platform-readiness.md#L12-L30)，用[现有 r242](evidence/E5-01/stock-native-directory-project-r242.json#L2-L8)同包做目录项目和 PDF 读回，队长已复算当前 ZIP 精确 `442e2082bf9947ba39908d0dc3ad1f58f6475b35d446ecbeb15379ed5323f88e`，仍不算原地保存或 E5-01/E5-06 签收。当前不启动：待允用的 Store 身份、独立配置、合成路径及退出证明。另两项最高依赖为条件保存授权/真实写者协调，以及经许可且可证的独立引擎构建环境；[UID-map 预检失败](evidence/E5-02/host-toolchain-trace-preflight-hold/sandbox-preflight.log#L1-L3)发生在 Cargo 之前，不重跑。静态接口、合成 Node 及旧包清单不替代两根 11/11 与新候选实际构建归因；旧源码补包不替换，OBL-14/15 开放。移动、原生标题循环及另需授权的公开发布继续按各自入场门禁。两路复核未找到能以新增相似本地收据关闭这些门禁的任务，不追加重复准备。

自动续轮 65：task-141 只固化 r242 既有五份正/负合成目录输入的精确字节，并绑定现有 ZIP/入口/Worker；[夹具及首验流程](evidence/E5-01/r242-synthetic-directory-fixture/README.md)以原脚本静态字面量逐字节复验 5/5，ZIP/入口/Worker 3/3 精确同历史候选；Win 可见路径须保留原编码与换行。历史 Linux 基准可复核，Windows 仍待授权与隔离；未执行旧驱动、未给启动或清理命令。不是原地保存或发布证明。

自动续轮 66：task-142 只修 E5-01 工作副本关闭后仍可被旧文件按钮回调触发的问题，把活动性检查放在统一选择器边界。[假 DOM 对照](../../tests/features/typst-document-selection-lifecycle.test.mjs#L146-L192)证明活窗先重置再点击，关闭后四种旧控件均不重置、不触发、不增读，不改打开、对照、目录、依赖的进行中规则。队长复跑 7/7、全量 2120/2120、严格类型，根包不变；无真实选择器、原地保存或宿主动作。

自动续轮 67：task-143 把 E4-02 跨文档直接目标的既有校验前移至第一份读取前，队尾异常也不能先打开其他文档；[合成回归](../../tests/features/equation-related-reconciliation.test.mjs#L58-L121)确认队尾畸形或作用域异常时零读取，保持八份上限、去重和顺序；队长复跑 11/11、全量 2124/2124、严格类型，根包不变。取消及不递归不变，不新增编号 PNG、全库反链或真实宿主动作。

自动续轮 68：task-144 处理 E3-02 Typst→LaTeX 嵌套矩阵共享 `pendingDelim` 导致外层型别变化；隔离每次调用且不吞掉声明子集外定界符，不改 `cases` 已核行列规则或实际写回。[六项回归](../../tests/conversion/typst-to-latex.test.mjs#L26-L65)覆盖两种嵌套、相邻矩阵与保留原文的拒绝，队长复跑转换/预览 96/96、全量 2130/2130、严格类型，根包不变。仅结构转换，不声称引擎渲染等价。

自动续轮 69：task-145 检查 E3-02 反向转换已声明函数的参数形态，拒绝会丢弃额外参数、保留空操作数或错误吞掉具名参数的输入；保留完整原文，不扩展矩阵、分段子集或写回。不重跑曾挂住的编译回放。

自动续轮 69：task-145 [固定函数形态](../../src/features/conversion/typst-to-latex.ts#L337-L410)在输出前验证 `frac/root/sqrt/attach` 的个数、非空和允许具名项，禁止静默丢参。原文与拒绝位置保留；[只读预览](../../tests/features/conversion-preview.test.mjs#L54)不发候选。队长复跑 126/126、全量 2160/2160、严格类型，根包不变，不运行引擎或写回。

自动续轮 70：task-146 在 E3-02 反向转换中区分字符串真正闭合与恰好以转义引号结尾；[词法回归](../../tests/conversion/typst-to-latex.test.mjs#L119-L134)和[只读预览回归](../../tests/features/conversion-preview.test.mjs#L63-L68)确认定位到开引号、拒绝并保留完整原文。队长复跑 65/65、全量 2165/2165、严格类型，根包不变。不改已有字符串转义或转换范围，未运行排版或写回。

自动续轮 71：task-147 用任务 17 原始精确编译器在已获准的合成 Node 范围补验两种嵌套矩阵往返，[收据](evidence/E3-02/nested-matrix-task17-node/RECEIPT.md)显示两种中间结构精确匹配，但编译退出 1，4/4 为固定字体不支持数学，未产矢量。队长复验 7/7 输入与收据，原实例确认无工具拒绝，未重跑；保留诊断并区分字体与语法，不能宣称视觉等价。不复跑已中止的 RC3 语料脚本，不运行浏览器，不替换生产 WASM。

自动续轮 72：task-147 仍由原实例接续；保留原固定字体失败与结果摘要。已复验本地资产锁中的数学字体摘要与 1,150,844 B；先在相同只读 Node 范围验证简单数学正对照，再验证同两组矩阵，另留取证，不更换产品字体或扩大授权。前次为实际编译字体诊断而非工具拒绝。[新正对照收据](evidence/E3-02/nested-matrix-task17-node/MATH-CONTROL.md)先产 2,912 B 矢量，随后两组原式和往返（共四次）无诊断产矢量，中间及回转字符串精确匹配；同组矢量摘要不同。队长独立复跑整份收据一致，原失败及根包摘要未变；无渲染等价或宿主、父项签收。

自动续轮 73：task-148 处理 E2-06 PNG 选项收到原生关闭后释放，旧或忙窗口插入控件不得再发起新动作。[五个回归](../../tests/renderer/render-preview.test.mjs#L1811-L1887)证明重开、幂等关闭、过期/忙/断连/视图退休守卫及已启动复制不被取消。队长复跑 5/5、全量 2170/2170、严格类型，根包不变。仅合成窗口与事件，不改宿主权限、不引入编号或更宽的版本策略。

自动续轮 74：task-149 只读评估 PNG 预览源绑定，不预设待编译 B 时可见 A 的复制/下载行为需要改变；[读路径](../../src/index.ts#L4201-L4267)既有契约是屏幕可见预览，不能据此证明图像已经按新源渲染；[插图](../../src/index.ts#L4290-L4308)只在点击时捕获位置和源。队长复核：下一项可独立只绑定打开选项时的插入目标（编辑根/文档/块/父块），写入前再核对以防恢复焦点触发重绑定，不影响复制或下载。产品仍须裁决「插图用可见预览 A 或等当前公式 B 成功渲染」，建议后者；不实施该选择。无新增写动作。

自动续轮 75：task-150 只绑定 PNG 选项打开时插图目的地（编辑根、文档、公式块、父块）；点击前及关窗恢复焦点后复核，阻止旧面板悄悄写往新目的地。[合成验证](../../tests/renderer/render-preview.test.mjs#L1869-L1956)覆盖相同节点换位和恢复焦点时改绑，原目的地仍可进入旧保存检查；队长复跑定向 13/13、全量 2178/2178、严格类型，根包不变。待用户裁决的「可见 A / 当前 B」图像选择仍保留；不改复制下载、不触真实写入。

自动续轮 76：task-151 在 E4-06 的进程内只读查询参数解析后、返回任何快照或游标前重查会话撤销，[合成断言](../../tests/features/formula-agent-read.test.mjs#L41-L103)覆盖关闭、换主、回调内关闭和异常优先级；撤销只回状态，不能恢复旧租约或分页。队长复跑 13/13、全量 2181/2181、严格类型，根包不变；不开放外部传输、读新数据或写权限。

自动续轮 77：task-152 修 E3-02 只读转换预览缺原生 `close` 监听导致单例永久占位、重开被挡的问题；沿用先前已验收的幂等清理模式，迟到剪贴板回执不写旧窗。不改复制内容、差异渲染或写回。[合成回归](../../tests/renderer/render-preview.test.mjs#L1077-L1112)覆盖送达关闭释放单例、焦点只恢复一次、迟到关闭不退休替代实例、迟到剪贴板回执不写旧窗；队长复跑定向 1/1、全量 2182/2182、严格类型，根包未变。

自动续轮 78：task-153 补 E6-02 持久回归。`reconcileWithAssetLock` 实现已在工作区但从未被测试调用，原工作项要求的可重复证据缺失；本轮只加测试，不改实现、不接触真实归档或发布配置。[执行者新增 10 项](../../tests/publication/reconcile-build-evidence.test.mjs)（82→92，队长独立复跑 92/92），并用变异验证确认每项能捕获对应回归；锁定目录与站点测试 155/155。

执行者另报告两处契约差：纯大小写别名实际为 `invalid` 而非 `duplicate`（校验器先拒绝），绑定分支计算了 `nonCanonical` 却未使用，与基线「孤立非 NFC 拼写为 invalid」不一致。task-154 由替代实例完成独立只读判定（原实例两次无收尾终止，已按接续规则换唯一替代实例）：**无接受面风险**——`byPath` 按原始路径索引，基线已保证 capture 路径为 NFC 且无重复，故非规范拼写或多余声明一律落到 `missing`，缺少声明或大小/摘要不一致落到 `drift`；`nonCanonical` 被 `missing` 蕴含，不是死代码但非承载。`validateManifest` 只查 NUL/反斜杠/绝对路径等，不要求 NFC，所以该状态可达。建议只修注释，不改门禁顺序。task-155 据此仅改 JSDoc，行为与拒绝码不变。

自动续轮 80：task-124 已验收（实现未改、回归 92 项、队长独立复跑、审查确认无接受面缺口、注释已对齐）。task-156 只读审计 `verify-assets.mjs` 与 `check-release.mjs` 的接受面，报出两处。经队长复算，①「资产根未反查未声明文件」**不成立**：`public/` 实有 58 个文件而锁仅声明 25 个外部下载资产，且 `checkArchive` 已对 dist↔归档做双向覆盖（缺成员、多成员、字节差异均报错），故无需收紧、也无需用户裁决；② `parsePng` 只查签名与 IHDR 头、不校验 CRC、不要求 IDAT/IEND，33 字节残头可冒充合格 160×160 图标——确认为可误接受缺陷。task-157 已补全块级遍历：逐块 CRC、至少一个 IDAT、零长 IEND 且精确收尾；真实 `dist/icon.png` 与 `dist/preview.png` 经同一规则复算仍判有效，定向 24/24、发布目录 155/155、全量 2193/2193、严格类型通过。未改大小、尺寸、告警等级或 ZIP 检查。

自动续轮 81：更正错误待决项。

自动续轮 82：task-158 把已在代码与 10 项回归中固定的 `reconcileWithAssetLock` 补进构建溯源规格的纯收据切片，明确必须传精确锁字节（重排或补空格即变摘要）、拒绝优先级、输入上限与非承诺，使下一次获准构建知道调用哪个入口。仅改文档，不改实现、接线、策略或发布状态。

自动续轮 83：task-159 把本轮门禁核查固化为[证据文档](evidence/E6-02-release-gate-invariants.md)：10 项不变式逐条给出强制位置、对应回归与状态，并单列 4 项仍未关闭（候选构建归因、最终 SBOM、OBL-14/15、合成升级回退演练）。队长抽验引用边界行、58=23+3+26+4+2 的文件构成、`plugin.json` 无 license 字段及 24/92 测试计数，全部相符。文档同时披露四处 ZIP 拒绝缺少回归；task-160 据此补测：四条拒绝路径全部可达并已钉住（大小写重复名、重叠区段、存储大小不一致、中央目录尾随数据），检查文件 24→28 项，队长复跑 28/28、全量 2197/2197、严格类型通过，根包未变。

自动续轮 84：task-161 修发布检查对 LICENSE 的弱校验——此前只要求文本含两个 GPLv3 短语，两行残文即可当成完整许可证；改为沿用 CREDITS 已有的「源文件与打包文件摘要一致」规则，并保留短语检查。[实现](../../scripts/check-release.mjs)在短语检查之外增加源与打包摘要比对，缺源文件时显式报错；两项新回归分别覆盖「有短语但内容不同」与「源包相同但不是 GPLv3」。队长复跑 30/30、发布目录 155/155、全量 2199/2199、严格类型通过，并确认当前树 `LICENSE` 与 `dist/LICENSE` 摘要相同（`3972dc97…b36986`），根包未变。

自动续轮 85：task-162 把 17 个法律文本与 8 个许可元数据文件也纳入「源/dist 摘要一致」检查。此前只查存在性，截断或替换仍可通过；已核实 25 个源文件均存在、当前 dist 副本逐字节相同，故收紧不误伤真实构建。[实现](../../scripts/check-release.mjs)新增共用比较函数并在两个清单循环中调用，缺源文件不抛异常；两项新回归分别覆盖内容不一致与源缺失。队长复跑 32/32、发布目录 155/155、全量 2201/2201、严格类型通过；25 对源/dist 摘要一致，根包与根 LICENSE 未变。

自动续轮 86：task-163 把根文档（README 各语言、MARKETPLACE、RELEASE_NOTES）也纳入「源/dist 摘要一致」。`plugin.json`、`CREDITS.md` 已有同类检查，这三类此前只查存在，过期的市场页或发行说明可以混入。当前工作树 `dist` 是旧产物（`RELEASE_NOTES.md`、`CREDITS.md` 已与根不一致），[实现](../../scripts/check-release.mjs)新增共用比较函数并接入 README 与两个根文档；三项回归覆盖 README、MARKETPLACE、RELEASE_NOTES 被替换。队长复跑 35/35、发布目录 155/155、全量 2204/2204、严格类型通过，根包未变。故对陈旧的 dist 报错属正确行为，未修改 dist 或根文档。

自动续轮 87：task-164 让 README 引用的本地 `.png` 展示图复用 `parsePng` 的结构校验。此前只查存在与非空，损坏或截断的展示图会在市场页显示为坏图而门禁通过；两张真实展示图已复核结构有效，故不误伤。[实现](../../scripts/check-release.mjs)在存在性与非空通过后按扩展名读取并复用 `parsePng`；读失败只报错不抛。三项新回归覆盖正对照、33 字节残头与坏 IDAT CRC。队长复跑 38/38、发布目录 155/155、全量 2207/2207、严格类型通过，根包未变；非 PNG 引用与路径安全逻辑不变。

### D-03 — 第二宿主隔离

用户说明 Windows 已安装 Microsoft Store 版思源；版本、隔离启动方式和测试目录仍未确认，不启动连接真实笔记空间的现有实例。[r242 原版 Linux](evidence/E5-01/stock-native-directory-project-r242.json)的同包 `442e2082…` 及编译入口摘要仍在。可验证的第二宿主需新的 Windows 可见合成夹具位置、Windows 本机运行时和隔离退出；现有 Windows 记录不含 E5-01、最近一次旧跑清理失败。不得复用旧 `D:` 迁移源；Linux 同内核的 Web 表面检查不计第二宿主。

E5-03 正式签收仍依赖 E5-02 和真实移动门禁。E2-02 的宿主 API、Windows/移动工具和设备、许可/账户按各自约束处理；背景不完整时不启动改变产品行为或带外部副作用的替代路径。
