# 发布待决事项（5 项策略闸门）

> 技术类前置项已全部满足（`release-readiness.mjs` 7/12）。剩下 5 项**不是技术缺口**，而是需要发布者决定或设置的事项。本文逐项写清：现在是什么、需要变成什么、谁能改、我需要什么授权才动手。

审阅材料包：`/root/Projects/exports/candidate-<摘要前缀>/`（仓库之外）。
复核命令：`node scripts/publication/release-readiness.mjs`。

---

## 1. `policy-release-approved` — 发布批准

- **现在**：`docs/engineering/PUBLICATION_POLICY.json` 的 `publicReleaseApproved: false`，`state: preparation-only`。
- **需要**：把它改成已批准，并写明批准范围（例如「允许推送到 npm 与 GitHub Release」）。
- **谁能改**：只有你。这是**授权声明**，不是我判断的技术事实。
- **授权后我会做**：改字段 → 重跑就绪 → 按手册执行发布段（打 tag、触发 workflow、核对 artifact 与 `stageDigest` / `artifactDigest`）。
- **风险**：一旦推送不可撤回；npm 版本号不可重用。

## 2. `policy-tasks-accepted` — 任务签收

- **现在**：`acceptedTasks 13/43`。
- **需要**：达到 `requiredTasks`（43），或由你明确裁决某些项豁免并记录理由。
- **谁能改**：你（验收判断）；我可以提供每一项的现有证据摘要。
- **授权后我会做**：按你的决定更新 `PUBLICATION_POLICY.json` 与 `EXECUTION_STATE`，并为每项附上对应证据路径。
- **说明**：43 项里有些依赖你此前未提供的环境（移动端、Windows 原生、真实输入法）。**在这些环境缺席时，正确做法是豁免并写明理由，而不是标记为通过。**

## 3. `policy-no-open-obligations` — 开放义务

- **现在**：`openObligations: ["OBL-14", "OBL-15"]`。
- **需要**：逐项关闭。
  - **OBL-14**（署名清单）：代码与门禁侧已完成并有独立复核（`obl14-independent-review.json` 结论 `pass`）；关闭需要你确认接受。
  - **OBL-15**（对应源码要约公开可取）：**当前未完成**——补充源码包只在本机（123,972,998 字节，摘要见见配对收据）。要关闭它，必须把该包上传到可公开获取的位置，并更新 `COMPILER-REBUILD.json` 里的可达 URL。
- **谁能改**：OBL-14 需你确认；OBL-15 需要你提供一个可公开托管的去处（或授权我用某个已有渠道）。
- **授权后我会做**：上传 → 校验公网可下载 → 更新清单与收据 → 重跑就绪。
- **风险**：许可义务是**实质性**的，不能用「已记录」代替「已公开」。

## 4. `policy-baseline-review` — 基线复核证据

- **现在**：`baselineReviewEvidence: null`。
- **需要**：一份由你或独立复核者出具的基线复核结论。
- **谁能改**：你或你指定的复核者。
- **授权后我会做**：把结论落成记录、接入就绪判定。
- **说明**：本会话做过一次独立复核（六项发现已处理），但那**不能替代**你作为发布者的基线复核。

## 5. `policy-trusted-publisher` — 可信发布者

- **现在**：`trustedPublisherConfigured: false`。
- **需要**：在 npm 与 GitHub 上配置好可信发布（或你决定采用其它凭据方式并明确记录）。
- **谁能改**：只有你（账号权限）。
- **授权后我会做**：核对 workflow 的权限声明与发布身份，确保与配置一致，再跑发布演练。

---

## 我需要的最小授权集

如果只做一件事就能推进最多：**提供 OBL-15 的公开托管去处**——它是唯一「技术上还差一步」的项，而且属于许可义务，不能用记录绕过。

其余四项都是你的判断或账号设置，我无法也不应代劳。
