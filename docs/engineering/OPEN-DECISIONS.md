# 待用户裁决项 · Open product decisions

本文件是**唯一**的产品裁决清单：只放需要用户决定、团队不能自行决定的事项。技术实现细节不在此列。

每项写明：问题、选项、证据、当前状态。团队在收到答复前保持现状，不做单方面变更。

---

## D1 · 兼容下限与平台声明

**问题**：`plugin.json` 声明 `minAppVersion: 3.0.12`、`backends: ["all"]`、`frontends: ["all"]`，即"思源 3.0.12 起、所有后端与前端均可安装"。但已验证的宿主只有两种：原版思源 **3.8.12** Linux Electron（DOM 接管）与补丁版 **3.8.10** 桌面 Web（渲染器注册表）。移动端、旧版本、其它平台均无实测。

**选项**
- **A 收窄**：把三个字段改到实测范围。清单不再越界，代价是可安装平台与旧版本用户减少。
- **B 保留 + 披露**：维持 `all` 与 `3.0.12`，依赖 README 中"继承的兼容元数据，不是全平台承诺"的说明。

**证据**：[兼容性基线](../compatibility/engineering-baseline-2026-11-15.md#L137)（已把它们标为 declared 而非实测，并列入未解 unknowns）、`README.md` 第 28 行披露、[回归](../../tests/build/identity-sources.test.mjs)（若仍为全平台声明，则该台账必须存在）。

**状态**：**已裁决（2026-12-06）＝选项 A 收窄**。已执行：`minAppVersion` 3.8.10、`backends` `["linux","docker"]`（`docker` 为真机验证后补充，见下）、`frontends` `["desktop","browser-desktop"]`；中英 README 的披露同步改写；`tests/build/identity-sources.test.mjs` 按新声明固定。

---

## D2 · 集市显示名

**问题**：仓库、npm 包、插件包名均已改为 `siyuan-typst-math`，但 `plugin.json` 的 `displayName` 仍是 **Typst Next**，`CREDITS.md` 标题仍为 "SiYuan Typst Plugin Next"。包名与展示名不再呼应。

**选项**
- **A 一并改名**：例如 "Typst Math"，与包名一致。
- **B 保持 Typst Next**：作为产品品牌名与包名分离。

**证据**：`plugin.json` 的 `displayName`、[CREDITS.md](../../CREDITS.md) 第 3 行。

**状态**：**已裁决（2026-12-06）＝选项 A**。已执行：`displayName` 与 README、`MARKETPLACE.md`、`RELEASE_NOTES.md`、`CREDITS.md`、兼容文档标题统一为 **Typst Math**。

---

## D3 · 既有本地安装的设置迁移

**问题**：思源按**插件名**存储私有数据（`settings.json`、`presets.json`、`fonts.json`、`packages.json`）。包名从 `siyuan-typst-plugin-next` 改为 `siyuan-typst-math` 后，旧安装的设置不会自动读入，新装将从空白开始。

**选项**
- **A 加一次性迁移**：首次启动时读取旧命名空间并导入（新增代码路径与失败处理）。
- **B 不做迁移**：接受重配（当前项目尚未发布，实际受影响者可能只有你自己的测试安装）。

**证据**：[EXECUTION_STATE](EXECUTION_STATE.md) 改名条目（已注明"按插件名存储的设置将从头开始"）。

**状态**：**已裁决（2026-12-06）＝选项 B 不迁移**。旧命名空间的设置不读入；README 已说明重配。


**2026-12-06 真机修正**：在 Debian 13 上的隔离容器（`siyuan:v3.8.12-p8`，alpine 平台）里，`backends: ["linux"]` 会导致内核**不加载**该插件；加入 `"docker"` 后立即加载。因此兼容声明补上 `docker`——这不是放宽，而是把一个曾被实测否定的收窄改回正确值。

**2026-12-10 用户指示扩展 Windows 桌面（D1 增补）**：用户要求解除 Windows 桌面版限制。在用户机器的 Microsoft Store 版思源 **3.8.12.0**（x64，Electron，`frontend=desktop`、`os=windows`、`container=std`）隔离工作区实测：`backends: ["linux","docker"]` 时 `/api/petal/loadPetals` 返回空数组（内核 `bazaar.IsIncompatiblePlugin` 以 `runtime.GOOS` 为 `windows` 拒绝）；同一构建只把清单加入 `"windows"` 后，同一入口返回该插件并加载成功，行内 2 条、块级 1 条公式均渲染为 Typst SVG，无 KaTeX 回退、无诊断。因此 `backends` 扩展为 `["linux","docker","windows"]`；这是基于实测的平台扩展，不是全平台承诺，macOS/移动端仍未验证。证据：[Windows 桌面收据](evidence/E5-07/windows-desktop-store-20261210.json)。

**后续实验性扩展**：用户要求按源码适配并声明 `darwin`、`android`、`ios` 和移动前端，不做这些平台的真机测试。现状以[声明矩阵](PLATFORM-CLAIMS.json)和[平台兼容说明](PLATFORM-PLAN-MACOS-MOBILE.md)为准。

---

## D4 · 复制带编号公式到独立图像时的编号行为

**问题**：把带编号的公式复制为独立图像（PNG/剪贴板）时，是否应把编号一并渲染进图像、以及编号是否随目标文档变化。

**选项**
- **A 保持只复制公式本体**（当前行为），编号仍由目标文档环境决定。
- **B 可选把编号烧进图像**：需要新的界面选项与更严的版本绑定。

**证据**：[EXECUTION_STATE](EXECUTION_STATE.md) 的 E4-02 行（"随独立图像复制编号"仍待裁决与实测）。

**状态**：**已裁决（2026-12-06）＝选项 B：可选把编号烧进图像**。按切片推进：S1 纯函数 `withEquationNumber`（已完成：加一个编号节点、扩宽 viewBox、严格数字模式、拒绝半括号与重复编号，5 项回归）；S2 从公式大纲取编号（仅 unique/resolved，缺失/冲突/不可用必须显式不可用）；S3 接入 PNG 选项对话框为**默认关闭**的选项，捕获时重新取号并绑定大纲修订，编号不明即拒绝；S3 已接入 PNG 选项（默认关闭、编号不明或修订变化即取消）、S4 已完成中英 README 说明与界面回归。**限制**：全部为本地合成验证，未在真实宿主上验证；`symbol`/`root` 级编号显示样式也未经真机确认。

---

## D5 · 暂存树摘要要不要在发布作业里强制比对

**问题**：`npm-stage --verify` 原本只做结构校验；对 `index.js` 追加一个字节后仍然通过（详见 [审计收据](evidence/E6-02/npm-stage-digest-audit-20261206.json)）。现已增加确定性 `stageDigest` 并记录到候选收据，但 `release.yml` 下载 artifact 后**还没有比对**这一步，也就是「已记录、未强制」。

**选项**
- **A（保持现状）**：摘要只记录在候选收据里，发布作业不比对。风险：artifact 在暂存与发布之间被替换或损坏时无人发现；好处是不动发布关键路径。
- **B（接进工作流）**：validate 作业产出摘要并通过 `plan` 输出传递，publish 作业下载 artifact 后重算并比对，不一致即停。风险：改动发布关键路径，若实现有误可能挡住真实发布；需要一次 dry-run 验证。

**倾向**：B，但这是发布关键路径的改动，且当前发布被策略闸门挡住，改动的验证只能靠 dry-run。**按团队与用户边界，这类改动应由你决定是否现在做**。

**状态**：**已裁决（2026-12-06）＝选项 B，且已实现**。validate 作业计算并输出 `stageDigest`，publish 作业下载 artifact 后重算比对，缺值或不等即停（`refusing to publish an unbound stage` / `does not match the validated`）。

---

## D6 · Web PDF 的交付方式与发版范围

**状态**：**已裁决（2026-12-10）**。0.1.9 先发平台兼容。Web PDF 后续既要浏览器「另存为 PDF」（复用 JeffeyChou 的 MIT 打印流程），也要独立的直接下载路径（需另做结构化排版，不默认发送内容到外部服务）；两者分别验收。见 [Web PDF 计划](WEB-PDF-PLAN.md)。

---

## 何时需要发布授权（非当前裁决）

公开发布仍需：解除 `preparation-only`、完成 OBL-14 独立复核与 OBL-15 源码获取途径、生成最终候选 SBOM、取得至少一个真实第二宿主证据、配置 npm 账号与 Trusted Publisher。这些是**前置条件**，不是本文件里的选择题。
