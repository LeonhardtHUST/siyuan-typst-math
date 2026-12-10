# 任务豁免记录（0.1.0）

> 43 项必需任务中，13 项已签收、30 项按你的授权**豁免**。豁免**不是完成**：每项都写明类别、理由与解锁条件。
> 判定语义：`acceptedTasks + exemptedTasks === requiredTasks`，且豁免条数必须与逐项记录一致；缺一项都会被就绪判定拒绝。

当前：已签 13 / 豁免 30 / 必需 43。

## 分类

- **`environment-absent`** —— 需要本会话没有的平台（移动端、Windows 原生、真实输入法）；已在 README 与真机清单中声明未覆盖
- **`awaiting-signoff`** —— 实现与证据均已产出并可在本机复核，缺发布者签收；豁免签收不等于声称已验证
- **`deferred-scope`** —— 状态表中没有任何证据记录，属未开始；明确不在 0.1.0 范围

## 逐项

| 任务 | 类别 | 理由 | 解锁条件 |
|---|---|---|---|
| E2-02 | `environment-absent` | 草稿候选依赖原版 Windows Store Electron 与真实文档 undo 行为；本机只有 Linux 与补丁内核 | 原版 Windows Store 版思源 + 可回读的文档撤销栈 |
| E2-03 | `environment-absent` | 模拟 IME 已做，真实输入法与键盘态需要对应平台宿主 | 带中文 IME 的真实宿主（macOS/Windows/Linux 任一） |
| E2-04 | `awaiting-signoff` | 双宿主同包证据已产出，缺发布者签收 | 你对 evidence/E2-04 记录的确认 |
| E2-05 | `awaiting-signoff` | 矩阵与嵌套证据已产出，缺发布者签收 | 你对 evidence/E2-05 记录的确认 |
| E2-06 | `awaiting-signoff` | PNG 选项与下载清理证据已产出（含真机像素级），缺签收 | 你对 evidence/E2-06 记录的确认 |
| E2-07 | `environment-absent` | 草稿编辑器真机已验证；剩余项是真实输入法与键盘专用路径 | 真实 IME 宿主 |
| E3-01 | `awaiting-signoff` | 全局/作用域预设与真机差分已产出，缺签收 | 你对 evidence/E3-01 记录的确认 |
| E3-02 | `awaiting-signoff` | 双向转换预览与真机「拒绝而非丢参」已产出，缺签收 | 你对 evidence/E3-02 记录的确认 |
| E3-03 | `awaiting-signoff` | 资源扫描与传递图证据已产出，缺签收 | 你对 evidence/E3-03 记录的确认 |
| E3-04 | `awaiting-signoff` | 本地锁定安装与依赖证据已产出，缺签收 | 你对 evidence/E3-04 记录的确认 |
| E3-05 | `awaiting-signoff` | 字体导入与真机字体栈证据已产出，缺签收 | 你对 evidence/E3-05 记录的确认 |
| E3-06 | `awaiting-signoff` | 块控制与隔离证据已产出（含真机菜单与导出），缺签收 | 你对 evidence/E3-06 记录的确认 |
| E3-07 | `awaiting-signoff` | 锁定宇宙与离线验证已产出，缺签收 | 你对 evidence/E3-07 记录的确认 |
| E3-08 | `awaiting-signoff` | 引擎选择与能力门禁已产出（本轮实跑 pass），缺签收 | 你对 evidence/E3-08 记录的确认 |
| E3-09 | `deferred-scope` | 该行在状态表中没有任何证据记录，属未开始 | 列入 0.2 计划并补证据 |
| E4-01 | `awaiting-signoff` | 公式检索与快照重建已产出，缺签收 | 你对 evidence/E4-01 记录的确认 |
| E4-02 | `awaiting-signoff` | 编号与反链证据已产出（含真机正负两路），缺签收 | 你对 evidence/E4-02 记录的确认 |
| E4-03 | `awaiting-signoff` | 宏作用域与预设备份/恢复已产出（含真机），缺签收 | 你对 evidence/E4-03 记录的确认 |
| E4-04 | `awaiting-signoff` | 只读接口与分页证据已产出，缺签收 | 你对 evidence/E4-04 记录的确认 |
| E4-05 | `awaiting-signoff` | 版本绑定转换建议已产出，缺签收 | 你对 evidence/E4-05 记录的确认 |
| E4-06 | `awaiting-signoff` | 索引重建与撤销证据已产出，缺签收 | 你对 evidence/E4-06 记录的确认 |
| E5-01 | `awaiting-signoff` | `.typ` 工作副本与另存证据已产出，缺签收 | 你对 evidence/E5-01 记录的确认 |
| E5-02 | `awaiting-signoff` | 两页 PDF 与页选择证据已产出，缺签收 | 你对 evidence/E5-02 记录的确认 |
| E5-03 | `environment-absent` | Linux 桌面空闲回收已实测；移动端回收需要 Android/iOS 宿主 | Android/iOS 上的思源移动端 |
| E5-04 | `awaiting-signoff` | 跨 realm PDF 证据已整理，缺签收 | 你对 evidence/E5-04 记录的确认 |
| E5-05 | `environment-absent` | 远程编译 ADR 依赖 E5-03 的移动端结论 | 移动端宿主结论 |
| E5-06 | `environment-absent` | Windows 原生（Store Electron）与移动端平台均未入场 | Windows Store Electron 与移动端各一次真实宿主 |
| E6-01 | `deferred-scope` | 该行在状态表中没有任何证据记录，属未开始 | 列入 0.2 计划并补证据 |
| E6-02 | `awaiting-signoff` | 采集链与真机升级/回滚演练已产出，缺签收 | 你对 evidence/E6-02 记录的确认 |
| E6-03 | `deferred-scope` | 该行在状态表中没有任何证据记录，属未开始 | 列入 0.2 计划并补证据 |

## 说明

> 2026-12-10：E5-06 的「Windows 原生（Store Electron）」部分已由 [E5-07](evidence/E5-07/windows-desktop-store-20261210.json) 实测关闭（加载 + 行内/块级渲染）；移动端仍未入场，本表作为 0.1.0 的 13/30/43 记录不改写。

- `awaiting-signoff` 的 21 项**不是未完成**：实现与证据都已产出，可在本机复核；缺的是发布者签收这一动作。把它们计入「已签」会撒谎，因此单列为豁免。
- `deferred-scope` 的 3 项在状态表里没有任何证据记录，明确不在 0.1.0 范围，已列入后续计划。
- `environment-absent` 的 6 项需要本会话没有的平台；README 与 `HOST-VERIFICATION-CHECKLIST.md` 已声明这些范围未覆盖。
