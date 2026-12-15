---
name: siyuan-release
description: 为本仓库准备或发布 SiYuan Typst Math，清点版本差异、维护文档、验证候选包、跟踪 GitHub Actions 和 npm 回读。用于发版、发布后核验或按要求安装已发布版本。
---

从仓库根目录运行。先读 AGENTS.md 和 docs/engineering/RELEASE-RUNBOOK.md 中的「每次发版的顺序」。只准备候选时不合并、不发布。单独要求安装时使用已发布的目标包。单独跟踪 CI 时只读。

## 敏感信息查验

按仓库根目录 [AGENTS.md 的敏感信息与公开前查验](../../../AGENTS.md#敏感信息与公开前查验) 在各阶段核查。发布就绪报告不覆盖这些检查。

- 演练和部署时只生成脱敏的公开回执。真实主机、登录名、端口、私有路径和安装备份位置留在受限的本地记录中。不得把原始部署记录并入 `public-readback.json`。
- 提交前检查暂存内容，运行 `node --test tests/build/engineering-redaction.test.mjs`。推送前逐个检查待上传提交及标签。清点脚本的净差异无法发现先写入后删除的内容。
- 触发发布前，检查候选提交的完整源码快照、`package.zip`、从 npm 暂存目录生成的实际 tarball、源码补充包和所有计划上传的附件。核查文件名和解包内容，单独查看截图与元数据。检查 PR、发布说明和 CI 将输出的内容。命中时停止外发，脱敏后按受影响范围重新构建和验证。
- 若改写了发布历史，重新核对候选祖先关系、独立评审和 CI 对应的提交。旧候选失效时重新制备，保留已发布制品的真实来源记录。

## 清点与文档

1. 用 `gh release view --json tagName,url` 确认上次正式发布，从 origin 获取 main 和该标签。核对标签指向、npm latest、两个清单及已存在的目标版本。若已部分发布，先查原工作流，避免重复发布。按用户指定版本或明确的仓库惯例选版，明确要求发版时直接同步 package.json 与 plugin.json 的 version，只有选版有疑问才询问。保持其他展示字段不变。
2. 运行 `bash .agents/skills/siyuan-release/scripts/inventory.sh "$previous_tag"`。结合逐个提交和最终差异清点功能、修复、兼容性、迁移及发布流程变化，识别撤销、合并和纯回执提交。核对未提交文件的归属，避免夹带无关改动。
3. 在 RELEASE_NOTES.md 顶部按现有格式汇总本版变更，保留历史。按实际功能更新 README.md、README.en.md 的操作、默认值、限制及版本链接，检查 docs/USAGE.md、docs/COPILOT.md 等相关文档。同步 docs/engineering/CURRENT-BASELINE.json，运行 `node scripts/publication/sync-marketplace-version.mjs`。提交前复核差异，在发布分支提交所有构建输入。

## 固定候选

使用 CI 对应的 Node 和锁定依赖。核对上一版 source-offer-pair.json，只有对应源码未变时才复用已校验的补充包和公开 URL。将 out 指向 tmp 下全新的目录。从干净提交执行以下命令。

```sh
node scripts/publication/prepare-candidate.mjs --workspace "$out" --supplement "$supplement" --supplement-url "$url" --apply
node scripts/publication/npm-stage.mjs --verify "$out/npm-stage"
```

对已核验的前版公开包和本次 package.zip 运行 scripts/test/package-upgrade-drill.mjs，并在隔离的原版思源用合成笔记实测安装、渲染、升级和回退。按手册验证导出。将两份真实脱敏演练记录与候选回执一并放入 docs/engineering/evidence/releases/<版本>/。修改随包文件后重新生成并重跑，禁止复用不同摘要的演练。用上一步实算 stageDigest 执行以下命令。

```sh
node scripts/publication/release-readiness.mjs --require-ready --allow-download --verify-pairing --artifact "$out/package.zip" --stage-digest "$digest"
```

## 发布与跟踪

- 就绪检查全部通过后提交证据，复跑清点并核对最终变更。推送分支，向 main 开 PR。用 `gh pr checks "$pr" --watch` 等待检查，确认独立评审和检查对应同一 head。按手册使用 merge commit 保留候选祖先。
- 记录合并 SHA。用 `gh run list --commit "$sha" --json databaseId,workflowName,status,conclusion,url` 查找该提交的 Release、Validate plugin 等工作流，等待排队任务出现。对每个运行执行 `gh run watch "$id" --exit-status`，跟踪到终态，包含 npm 回读。未出现时排查触发路径和权限。失败用 `gh run view "$id" --log-failed` 定位，核对线上实际状态。若仅 npm 同步延迟，待原任务结束后可用 `gh workflow run verify-publication.yml -f run_id="$release_id"` 只读复查并跟踪复查结果。摘要不符立即停止部署。不要重发已有版本或从仓库根目录执行 npm publish。
- 独立核对 GitHub 标签、发布说明、SHA256SUMS 和附件字节，核对 npm 版本、latest、暂存文件、integrity 和 provenance 对应提交。查询集市索引并区分同步状态。将实际结果保存为对应版本的 public-readback.json，跟踪回执提交触发的 CI。
- 仅在要求安装时，核准目标并备份插件和设置，使用与候选逐字节相同的公开包。核验启用状态、宿主返回的版本、运行文件和工具注册，失败恢复旧版。汇报发布链接、CI 结论、部署结果和未验证项。不要把服务器凭据或用户数据写入仓库。
