---
name: siyuan-release
description: 为本仓库准备或发布 SiYuan Typst Math，先清点上版以来的变化，再做增量审核、维护文档、验证候选包、跟踪 GitHub Actions 和 npm 回读。用于发版、发布后核验或按要求安装已发布版本。
---

从仓库根目录运行。先读 AGENTS.md 和 docs/engineering/RELEASE-RUNBOOK.md 中的「每次发版的顺序」。只准备候选时不合并、不发布。单独要求安装时使用已发布的目标包。单独跟踪 CI 时只读。

## 先清点，再增量检测

所有发版操作都遵循同一顺序。先确定上次正式发布的基线，清点本版变化，再审核变化及其影响。不得把全仓重审、全套本地回归或所有历史演练作为默认起点。

1. 从 `origin` 确定发布仓库，设置 `export GH_REPO="$repo"` 或给 `gh` 指定 `-R "$repo"`，避免误选上游。获取 master 和上次正式发布标签，核对标签提交、npm latest、两个清单及目标版本。若已部分发布，先查原工作流和已完成的步骤。
2. 在任何审核、构建和测试前运行 `bash .agents/skills/siyuan-release/scripts/inventory.sh "$previous_tag"`。结合逐提交差异、最终净差异、暂存区和未跟踪输入，区分功能、修复、撤销、合并、纯回执和无关本地改动。标签不在当前历史上时，先找回可核验的发布提交，不能直接改用 HEAD~1。
3. 用 `git diff --name-status -M "$previous_tag" --` 定位净变更，用 `git log --reverse --format=%h --name-status -m "$previous_tag"..HEAD` 核对中间提交。清单仅供本地分析，未经脱敏不得粘贴或上传。
4. 简述「改动 → 影响 → 本次要测什么 → 可复用什么」。按下表选择最小验证范围。共享依赖变化时沿调用链扩大，说明触发原因。缺少可信记录时只补验缺证部分。候选更新后比较上次检查的提交与新提交，重跑受影响的步骤。

| 变化 | 增量检测范围 |
| --- | --- |
| 文档、版本号、回执 | 变化的链接、版本一致性、摘要绑定、脱敏和随包文件。纯回执不重新制备候选 |
| 编辑器、样式、引用、设置 | 受影响的交互流程及共用组件，优先使用已有浏览器用例。涉及旧设置时加测升级读取 |
| 编译、渲染、缓存、导出 | 对应的真实编译、渲染或导出流程及相关异常分支 |
| 依赖、资源、构建和发布脚本 | 变化的依赖及下游产物、对应的离线构建或发布场景、源码配对与归档差异 |
| 仅测试变化 | 运行改动的测试文件和接收迁移用例的流程，确认仍由 CI 收集 |

## 增量审核与敏感信息查验

遵守 [AGENTS.md](../../../AGENTS.md#敏感信息与公开前查验)。只保留脱敏公开回执，真实访问资料、原始部署记录、私有路径和备份位置不得进入仓库、日志或 PR。

- 提交前检查暂存差异、文件名和提交说明，运行 `node --test tests/build/engineering-redaction.test.mjs`。推送前逐个检查待上传提交和新标签，包含合并引入的内容和后来撤销的原文。
- 发布前按路径和内容摘要对比已核验的上版源码、实际 ZIP、npm tarball、源码补充包和附件清单。检查新增、重命名、删除和内容变化的条目，包括生成文件、图片及元数据。对新增的 PR 文本、说明和日志同样检查。路径、用途、检查规则或敏感字段变化时，复查受影响的旧条目。只有基线可信且内容未变才可复用上次查验结论。
- 命中时停止外发并脱敏，按受影响范围重建和验证。历史改写后重新核对祖先关系、评审与 CI 提交。

## 版本和文档

按用户指定版本或仓库惯例选版。明确要求发版时直接同步 package.json 与 plugin.json 的 version，只有选版有疑问才询问。其他展示字段保持不变。按清单更新 RELEASE_NOTES.md、中英文 README、相关使用文档和 docs/engineering/CURRENT-BASELINE.json，运行 `node scripts/publication/sync-marketplace-version.mjs`。在发布分支提交构建输入。

## 候选的增量验证

先核对已有结果的输入摘要、工具版本、环境和验证范围。相同输入与范围只验证一次。当前 `prepare-candidate.mjs` 内置 `local-verify.mjs`，会跑完整单元测试和构建。PR、主分支和发布 CI 亦有固定检查。安排增量检测时扣除这些步骤已覆盖的工作，禁止额外再跑相同全套测试。不得跳过现有门禁或把全量步骤称为增量。记录实际耗时，区分本地验证、托管 CI 和等待发布同步。

使用 CI 对应的 Node 和锁定依赖。核对上一版 source-offer-pair.json，只有对应源码未变时才复用已校验的补充包和公开 URL。将 out 指向 tmp 下全新的目录。从干净提交执行以下命令。

```sh
node scripts/publication/prepare-candidate.mjs --workspace "$out" --supplement "$supplement" --supplement-url "$url" --apply
# prepare-candidate 已执行 npm-stage --verify。复用候选记录中的实算摘要。
digest=$(node -p 'JSON.parse(require("node:fs").readFileSync(process.argv[1], "utf8")).npmStageDigest' "$out/final-candidate.json")
```

对已核验的前版公开包和本次 package.zip 运行 scripts/test/package-upgrade-drill.mjs，并在隔离的原版思源用合成笔记实测安装、渲染、升级和回退。按手册验证导出。演练只使用本次候选要求的基本流程及清单中受影响的附加场景，独立演练可并行。将两份真实脱敏演练记录与候选回执一并放入 docs/engineering/evidence/releases/<版本>/。修改随包文件后重新生成并重跑，禁止复用不同摘要的演练。用上一步实算 stageDigest 执行以下命令。

```sh
node scripts/publication/release-readiness.mjs --require-ready --allow-download --verify-pairing --artifact "$out/package.zip" --stage-digest "$digest"
```

## 发布、回读与安装的增量检测

评审聚焦上次发布以来的差异。按提交 SHA 复用同一运行结果，失败先定位变化或失败步骤。只读回读失败时只重试回读。对每个新发布的包仍校验整体摘要，再逐项审核差异。安装前以远端实际版本和本版清单比较，已是目标版本且文件与运行状态一致时无需重复安装。

- 就绪检查全部通过后提交证据，复跑清点并核对最终变更。推送分支，向 master 开 PR。用 `gh pr checks "$pr" --watch` 等待检查，确认独立评审和检查对应同一 head。按手册使用 merge commit 保留候选祖先。
- 记录合并 SHA。用 `gh run list --commit "$sha" --json databaseId,workflowName,status,conclusion,url` 查找该提交的 Release、Validate plugin 等工作流，等待排队任务出现。对每个运行执行 `gh run watch "$id" --exit-status`，跟踪到终态，包含 npm 回读。未出现时排查触发路径和权限。失败用 `gh run view "$id" --log-failed` 定位，核对线上实际状态。若仅 npm 同步延迟，待原任务结束后可用 `gh workflow run verify-publication.yml -f run_id="$release_id"` 只读复查并跟踪复查结果。摘要不符立即停止部署。不要重发已有版本或从仓库根目录执行 npm publish。
- 独立核对 GitHub 标签、发布说明、SHA256SUMS 和附件字节，核对 npm 版本、latest、暂存文件、integrity 和 provenance 对应提交。查询集市索引并区分同步状态。将实际结果保存为对应版本的 public-readback.json，跟踪回执提交触发的 CI。
- 仅在要求安装时，核准目标并备份插件和设置，使用与候选逐字节相同的公开包。核验启用状态、宿主返回的版本、运行文件和工具注册，失败恢复旧版。汇报发布链接、CI 结论、部署结果和未验证项。不要把服务器凭据或用户数据写入仓库。
