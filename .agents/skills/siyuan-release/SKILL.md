---
name: siyuan-release
description: 为本仓库准备或发布 SiYuan Typst Math，先清点上版以来的变化，再做增量审核、维护文档、验证候选包、跟踪 GitHub Actions 至发布成功。用于发版、发布后核验或按要求安装已发布版本。
---

从仓库根目录运行。先读 AGENTS.md 和 docs/engineering/RELEASE-RUNBOOK.md 中的「每次发版的顺序」。只准备候选时不合并、不发布。单独要求安装时使用已发布的目标包。单独跟踪 CI 时只读。

## 先清点，再增量检测

所有发版操作都遵循同一顺序。先确定上次正式发布的基线，清点本版变化，再审核变化及其影响。不得把全仓重审、全套本地回归或所有历史演练作为默认起点。

1. 从 `origin` 确定发布仓库，设置 `export GH_REPO="$repo"` 或给 `gh` 指定 `-R "$repo"`，避免误选上游。获取 master 和上次正式发布标签，核对标签提交、两个清单及目标版本。若已部分发布，先查原工作流和已完成的步骤。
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

按候选提交中的 siyuan-target.json 选择原版思源，核对官方 Linux 归档摘要，在宿主演练的 environment 记录 stockVersion 和 stockArchiveSha256。

对已核验的前版公开包和本次 package.zip 运行 scripts/test/package-upgrade-drill.mjs，并在隔离的原版思源用合成笔记实测安装、渲染、升级和回退。按手册验证导出。演练只使用本次候选要求的基本流程及清单中受影响的附加场景，独立演练可并行。将两份真实脱敏演练记录与候选回执一并放入 docs/engineering/evidence/releases/<版本>/。修改随包文件后重新生成并重跑，禁止复用不同摘要的演练。用上一步实算 stageDigest 执行以下命令。

```sh
node scripts/publication/release-readiness.mjs --require-ready --allow-download --verify-pairing --artifact "$out/package.zip" --stage-digest "$digest"
```

## 发布与安装的增量检测

评审聚焦上次发布以来的差异。按提交 SHA 复用同一运行结果，失败先定位变化或失败步骤。对每个新发布的包仍校验整体摘要，再逐项审核差异。安装前以远端实际版本和本版清单比较，已是目标版本且文件与运行状态一致时无需重复安装。

- 就绪检查全部通过后提交证据，复跑清点并核对最终变更。推送分支，向 master 开 PR。用 `gh pr checks "$pr" --watch` 等待检查，确认独立评审和检查对应同一 head。按手册使用 merge commit 保留候选祖先。
- 记录合并 SHA。设置 `GH_REPO` 后执行 `bash .agents/skills/siyuan-release/scripts/watch-publish.sh "$sha"`。只监听该提交的 Release 工作流。创建 GitHub Release 和 `npm publish` 两步成功后立即结束，不等待其他作业、回读、集市同步或并行验证。监听中断时重新检查同一运行的步骤。发布步骤失败时检查日志和已创建的产物，禁止重复发布已有版本。
- 不自动查询或等待 npm registry、latest、provenance 或思源集市同步，不生成发布后回读 PR。仅在用户明确要求核验时使用 `gh workflow run verify-publication.yml -f run_id="$release_id"` 做独立只读回读。手动核验不改变发布结论。
- 仅在要求安装时，核准目标并备份插件和设置，使用与候选逐字节相同的公开包。核验启用状态、宿主返回的版本、运行文件和工具注册。工具注册按下节核验，确认失败后恢复旧版。汇报发布链接、CI 结论、部署结果和未验证项。不要把服务器凭据或用户数据写入仓库。

## 本机安装入口

仅在用户要求安装时使用同级 `local/` 目录中的本机工具。脚本、测试、连接配置和临时材料只留在本机。禁止强制暂存、上传整个技能目录或将私有材料放入 CI 和发布包。新克隆默认没有这些文件，缺失时从可信本地副本恢复。

1. 从仓库根目录设置 `h=.agents/skills/siyuan-release/local`。用 `git check-ignore -q "$h/install.py"` 确认忽略生效，`git ls-files -- "$h"` 必须无输出。阅读本机 `$h/README.md`，运行 `python3 -B "$h/test_local.py"`。
2. 运行 `python3 -B "$h/install.py" preflight`。预检不需要安装包、备份路径或额外位置参数。曾因裁剪安装脚本后残留读取压缩包位置参数的代码，导致预检在连接成功后立即退出。保持独立子命令和无包预检回归测试，禁止按行号拼接脚本。
3. 确认目标、版本和工具基线后运行 `python3 -B "$h/install.py" install --previous "$old_zip" --release "$public_zip"`。仅安装分支读取发布包并执行备份和替换。返回已是目标版本时无需再次替换。连接中断时先重新预检，再判断是否需要恢复。

## 安装时核验 MCP 工具注册

安装 0.2.4 时，思源 3.9.0 将部分长工具名的主体截短至 23 个字符，并在注册名末尾附加哈希。旧校验只取 `name.split('__')[2]` 与完整目录名比较，把 4 个已注册的工具误判为缺失，触发了回退。截断长度和哈希格式可能随宿主版本变化，禁止写死。

1. **替换前建立基线。** 核对已安装版本与目标包的 `skills/*/SKILL.md` 清单及内容摘要。用 MCP `tools/list` 读完所有分页，只保留本插件的工具。记录宿主版本、工具数和排序后的完整注册名，保留前缀和哈希。先核对旧版清单、数量和唯一性。基线异常时先排查，避免把缺失工具当作正常状态。
2. **宿主和工具清单未变时，逐项比较完整注册名。** 热加载后重新读取并排序，要求数量与目标包一致、注册名无重复、完整列表与安装前相同。即使多个名称截短后主体相同，也可用完整注册名区分。不要只比数量、去掉哈希或用前缀匹配代替精确比较。
3. **首次安装、宿主升级或工具有变化时，建立目标清单。** 在同版本隔离宿主加载同一发布包，核对每个工具与注册名的对应关系，用验证过的目标清单检查实际注册结果。单独核对新增、删除和改名的工具，不能直接要求新旧列表相同。
4. **先复核，再回退。** 热加载期间若列表尚未稳定，限时重试。若差异仅来自目录名与注册名的表示方式，按上述规则重新核验，不触发回退。若无法建立可信的对应关系，暂停并报告未验证项，不能宣称安装成功。确认工具缺失、重复或注册错误时恢复旧版并复核。其他安装检查仍须通过。

完整列表和原始响应仅在本次私有核验中使用。公开回执只记录版本、数量、差异类别和结论，不附连接信息、工作区路径、认证数据或原始日志。
