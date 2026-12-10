# E5-06：候选与平台验收准备

> **2026-12-10 补充：** Windows 桌面已完成一次真实加载与行内/块级渲染实测，见
> [E5-07 Windows 桌面收据](E5-07/windows-desktop-store-20261210.json)。本文其余内容保留
> 2026-12-06 的静态审计与当时未决项，不作为 Windows 已签收全部表面的依据。

**不改变支持矩阵、最低版本或发布许可。** 依据[总计划](../../ENGINEERING_MASTER_PLAN.md#L258-L286)和[外部前置](../EXECUTION_STATE.md#L799-L804)。历史同包只证明对应功能，不可混用 ZIP、宿主或表面。

| 证据 | 已记录 | 不能推出 |
|---|---|---|
| [r248 原版 Linux 独立复核](E5-03/stock-native-idle-worker-r248-recovery/REVIEW.md) | 3.8.12 / Electron 44.11.5，Linux x86_64，同一 r248 包 `ecd62b72…`，可见界面下空闲回收、缓存 PNG 和显式重建。前次记录核对了[r248 临时候选](../../../tmp/e108-ci-r248-idle-worker/package.zip)完整摘要，且不同于[根包](../../../package.zip)；本次静态审计未重取。 | 原生 PDF 选项、真实后台、RSS、移动，不是当前所有功能或平台通过。 |
| [r208 同包历史记录](E3-04/dual-host-same-artifact-r208.json) | `d5c6a198…` 绑定原版 Linux Electron 3.8.12 与补丁 Windows Web 3.8.10，范围为锁定包安装和按文档隔离。 | Windows Electron、Microsoft Store、原生 PDF、当前候选和升级/回退。历史原始记录不再完整可读。 |
| [r242 原版 Linux](E5-01/stock-native-directory-project-r242.json) | 独立候选 `442e2082…` 的合成目录选择和插件 PDF 读回。 | 另一个宿主的目录选择、原地附件保存。 |
| [历史补丁原生 PDF](E5-04-cross-realm-evidence-map.md) | Linux Electron p8 在标题关闭时有原生对话框与矢量 PDF 证据。 | OCI 或补丁 commit 不是插件 ZIP；没有同包原版或当前补丁的开关重排证据。 |

## Windows：先确认 Store 归属与隔离，再选择驱动

用户报告安装了 **Microsoft Store 版 SiYuan**；2026-12-06 仅审静态源码，未核实安装身份、启动参数、隔离或读回，不能判定支持。
2026-12-10 已按下面的归属与隔离边界在 Store 3.8.12.0 上完成一次隔离实测：`Get-AppxPackage` 读到包身份与版本，内核回读 `os=windows`、`container=std`，工作区/端口均为一次性临时路径；只覆盖加载与渲染，见 E5-07。

- **旧驱动不是 Store/Electron 驱动。** [宿主 README:34–38](../../../scripts/test/host/README.md#L34-L38) 明确仅覆盖 `browser-desktop`。[siyuan-e2-02-native-editor-gate.ps1:14–35](../../../scripts/test/host/siyuan-e2-02-native-editor-gate.ps1#L14-L35) 与 [siyuan-e202-native-gate.ps1:26–55](../../../scripts/test/host/siyuan-e202-native-gate.ps1#L26-L55) 不是同一入口的别名：前者选固定 r180–r183 模式/候选，后者有 baseline/draft/structure 分支；但均固定仓库 `tmp/patched-host-20261118` 的独立内核 EXE 和 Web bundle，[直接起 `serve`，另起 headless Chrome](../../../scripts/test/host/siyuan-e202-native-gate.ps1#L76-L112)；[siyuan-patched-registry-gate.ps1:155–196](../../../scripts/test/host/siyuan-patched-registry-gate.ps1#L155-L196) 同样锁定补丁内核/前端。便携版或另行提供的 EXE 须独立确认来源，其证据只归入实测渠道；文件名、内核版本、启动入口或 Windows 应用执行别名都不能单独证明 Store 包归属。
- **为何不能套用到活动配置。** 旧驱动先要求新运行目录和空闲的独立端口，以自己启动的 Windows PID 核对回环归属，并使用独立 workspace/home/temp/Chrome profile；回读内核版本、workspace 和 bundle 后，仍会解包插件、写 settings、开启 Bazaar trust、启用插件；registry 还会创建合成笔记。即使模式名写着 `read-only`，引导阶段也有这些写入。旧脚本只清理自己启动的进程；两个 E2 gate 还要求监听消失且 ZIP 未变，registry 的监听消失门禁只在部分模式生效。不能假定 Store 激活接受或转交这些参数、产生独占 PID，或不复用已开的真实配置；不能照搬进程树清理。[editor:7–13](../../../scripts/test/host/siyuan-e2-02-native-editor-gate.ps1#L7-L13) · [editor:36–91](../../../scripts/test/host/siyuan-e2-02-native-editor-gate.ps1#L36-L91) · [editor:104–116](../../../scripts/test/host/siyuan-e2-02-native-editor-gate.ps1#L104-L116) · [e202:123–135](../../../scripts/test/host/siyuan-e202-native-gate.ps1#L123-L135) · [registry:201–221](../../../scripts/test/host/siyuan-patched-registry-gate.ps1#L201-L221) · [registry:2560–2620](../../../scripts/test/host/siyuan-patched-registry-gate.ps1#L2560-L2620) · [registry:2825–2851](../../../scripts/test/host/siyuan-patched-registry-gate.ps1#L2825-L2851)
- **路径边界。** [README:3](../../../scripts/test/host/README.md#L3) 的“从 `tmp/` 迁入仓库”是脚本历史；[README:20–22](../../../scripts/test/host/README.md#L20-L22) 的 `D:\...\tmp\siyuan-host-20261124` 是旧 Web fixture 示例，不是 Store 安装或隔离路径。旧脚本从脚本位置派生仓库 `tmp`，不据此解析、映射、访问或重试旧迁移源。[editor:7–15](../../../scripts/test/host/siyuan-e2-02-native-editor-gate.ps1#L7-L15) · [e202:10–27](../../../scripts/test/host/siyuan-e202-native-gate.ps1#L10-L27) · [registry:45–47](../../../scripts/test/host/siyuan-patched-registry-gate.ps1#L45-L47)

**待用户提供（只需已知的非敏感元数据，未知填 `unknown`；本次不发起请求或执行）：**

| 字段 | 最小输入 |
|---|---|
| `host` | 渠道 `Store / portable / supplied EXE`；SiYuan 精确版本、架构、Windows 版本/build。Store 填已知的包全名或包族名与应用 ID/AUMID；若从别名启动，单列 `execution_alias` 与已知的官方对应关系（不作归属凭证）。非 Store 填可执行文件来源/标识，另行归档。 |
| `isolation` | 该渠道/版本支持的一次性启动与正常退出方式（附依据；未知则不试参数）；可见合成测试文档/目录，及全新、非重解析点、可丢弃且不与活动配置或同步目录重叠的 profile/home/workspace/temp/output 路径；仅限已授权的测试范围，不需账号或真实笔记。 |
| `candidate` | 新候选的可重取精确 ZIP、来源 commit/构建记录、ZIP 与入口/Worker SHA-256（适用时含 WASM）；注明目标宿主 `stock / patched`、前端表面和待验证项，补丁另记来源/版本。 |

**预检 / 停止线（未来、仅在范围内）**：写入前须绑定所选包身份、该次独占 Windows PID/会话与实际独立 profile/workspace，并确认仅使用合成路径、候选摘要一致；如需端口，只准空闲的专用回环端口，目标须归属本次 PID/会话。身份或隔离不可证、启动交接或复用活动进程、参数/路径行为未知、端口冲突或非回环、需登录/联网、需触及真实或旧数据、需越过沙箱/审查或改动 dev/prod 的，均不启动或立即停测。退出仅走该一次性会话的正常方式；不能确认自有会话、进程及其监听已退出则记阻塞，不接管/终止其他进程，不扩大清理，也不报通过。

**证据边界**：按 Windows Store、Windows 便携/提供 EXE、Linux、macOS、Web、Android、iOS 各自记录；原版与补丁、Electron 与 `browser-desktop` 不互代。Web 另核验 origin/网络边界；Android/iOS 分开验证读取/编辑/预览/恢复、实际前后台、断网冷暖及内存，不以合成事件互代。即使用同一新 ZIP，各宿主的安装/加载、目标功能、合成旧配置升级读回、回退及非目标数据未变也须独立取证；历史包和 r208 的 Typst 依赖安装不能替代。本次无新平台运行、无读回、无升级或发布，也未改动 dev/prod。
