# 发布执行手册（RELEASE RUNBOOK）

> 每次发版先清点差异，再按差异安排增量检测。参见[仓库发版技能](../../.agents/skills/siyuan-release/SKILL.md)。只有发布者能修改 `docs/engineering/PUBLICATION_POLICY.json` 中的发布授权。发布前必须完成候选、配对、演练和严格校验。

## 原版思源开发目标

Sync stock SiYuan target 每 6 小时运行一次，也可以在 Actions 手动运行。工作流从 LeonhardtHUST/siyuan-patch 最新正式版提取上游版本，核对 siyuan-note/siyuan 同名正式版及 Linux 归档摘要。只有版本更新时才向 master 提交 siyuan-target.json。版本倒退或同版本摘要变化时停止，交由维护者核对。同步不改变最低兼容版本，也不会发布插件。

从 0.3.0 起，按候选提交中的 siyuan-target.json 下载原版 siyuan-<version>-linux.tar.gz，核验 linuxSha256 后解压并演练。在宿主记录的 environment 中填写实测 stockVersion 和 stockArchiveSha256。

## 0. 先清点上版以来的改动

从 origin 对应仓库确认上次正式发布和标签指向，运行 `bash .agents/skills/siyuan-release/scripts/inventory.sh "$previous_tag"`。逐提交检查新增内容，按净变化和受影响依赖选择测试。候选或回执更新后，只复查新增差异和失效的结论。无参就绪报告仅在需要定位缺项时使用。

```sh
node scripts/publication/release-readiness.mjs
```

无参命令只用于查看缺项。0.1.10 起，候选核验要求用 `--stage-digest` 传入本次实算的 npm 暂存树摘要。即使其他项目都已通过，无参检查也无法满足这一项。先按 A 段制备候选，完成配对和演练后，再按「每次发版的顺序」执行严格检查。

0.1.10 起，每版证据保存在 `docs/engineering/evidence/releases/<version>/`，由两个 manifest 一致的版本选择，不回退到 E6-02 的旧候选。历史 [source-offer 干跑收据](evidence/E6-02/source-offer-pair-dryrun-20261206.json)**不能**当作最终配对，也不能把旧版通过记录传给新版。

## A 段：准备候选（不发布，可反复）

先读取 [COMPILER-REBUILD.json](../../public/licenses/typst-sdk/COMPILER-REBUILD.json) 的 `sourceSupplement`。从 `retrievableAt` 下载源码补充包，核对文件大小和 SHA-256。0.1.13 使用的 SHA-256 为 `68bb048779d6c2bf10a1205a1a810be35f1fc20adbad4aadd15b1017cc6aec8f`。如换用新包，请同步更新 URL 和摘要。

公开附件名为 `source-supplement.tar.gz`。下载时请按清单的 `filename` 将它保存为 `e105-rc3-warning-source.tar.gz`，否则即使摘要正确，配对脚本也会报告 `unrecognized supplement`。将 `SUPPLEMENT` 指向核验过的本机文件，`WORKSPACE` 设为 `tmp/` 下尚不存在的候选目录。请先提交构建输入，确保工作区干净。

```sh
node scripts/publication/prepare-candidate.mjs \
  --supplement "$SUPPLEMENT" \
  --supplement-url https://github.com/LeonhardtHUST/siyuan-typst-math/releases/download/v0.1.0/source-supplement.tar.gz \
  --workspace "$WORKSPACE"
```

发布候选需要在 `source-offer-pair.json` 里记录 `supplement.publicUrl`。省略 `--supplement-url` 只会记录本机路径，CI 无法从该路径取包。请在没有该本机文件的环境中用下文的 `--allow-download --verify-pairing` 命令复验。

默认不写任何受版本控制的文件。`final-candidate.json`、`source-offer-pair.json` 和 `sbom.json` 先落在临时目录，审阅后才能登记到对应版本的证据目录。任一步不通过即停；不要覆盖已经公开的旧版证据。

以下命令用于单独排查本地构建问题。制备候选时已内置这一步，避免重复运行。

```sh
node scripts/test/local-verify.mjs --out tmp/release-candidate-<stamp>
```

产出：`dist/`、`package.zip`、`npm-stage/`、`capture.json`、`capture.json.modules.json`、`local-verify.json`（含每步退出码、归档摘要、门禁结果、冒烟汇总、对账结果）。逐项确认 `steps` 非空且所有步骤的 `status` 均为 0，并核对 `gate.ok`、`smoke.ok` 和 `reconcile.ok` 均为 `true`。

> 校验外置候选时，`--root` 指**候选的 dist**，源码侧用 `--source-root` 指仓库根：
>
> ```sh
> node scripts/check-release.mjs --root <candidate>/dist --source-root . --archive <candidate>/package.zip
> ```
>
> 漏掉 `--source-root` 会让门禁去候选目录里找 `public/licenses/**` 与 `scripts/assets-lock.json`，报一堆 ENOENT——那不是候选有问题，是参数不对。

1. **SBOM**
   ```sh
   node scripts/publication/sbom.mjs \
     --capture tmp/release-candidate-<stamp>/capture.json.modules.json \
     --out tmp/release-candidate-<stamp>/sbom.json \
     --name "siyuan-typst-math <version> candidate"
   ```
   生成后手工补 `buildBinding`（归档摘要、账本摘要），写清它绑定哪一次构建。本地构建示例见 `docs/licenses/sbom-local-build-20261206.json`（临时构建，不可冒充候选）。
2. **候选归档登记**：`docs/engineering/evidence/releases/<version>/final-candidate.json` 记录归档摘要、字节、文件数、npm 暂存树摘要和核对结果。新版不得使用旧版的 E6-02 归档登记。
3. **对应源码配对**
   ```sh
   python3 scripts/publication/verify-source-offer.py tmp/release-candidate-<stamp>/package.zip <source-supplement>.tar.gz
   ```
   通过后把 `source-offer-pair.json` 登记到当前版本的证据目录。`COMPILER-REBUILD.json` 里的 `sourceSupplement.sha256` 必须与所用源码包一致，验证器会核对。

> A 段结束后核对候选归档、暂存树、SBOM 和源码配对收据。接下来完成下文列出的演练和严格检查，达到 READY (15/15) 后方可进入发布流程。

## B 段：发布（需要明确的发布授权）

1. **策略闸门**：由发布者更新 `PUBLICATION_POLICY.json`——`publicReleaseApproved: true`、`acceptedTasks + exemptedTasks` 等于 `requiredTasks`（豁免条数须等于逐项记录数）、`openObligations` 清空、`baselineReviewEvidence` 指向 `docs/engineering/evidence/**` 下一份 `conclusion` 为 `pass`、`findings` 为空、且非 `fixture` 的独立复核记录（或后续复核）、`trustedPublisherConfigured: true`。**这不是我可以代做的决定。**
2. **动作序列**（`.github/workflows/release.yml`）
   - 把包含版本变更的提交推送到 `master` 会触发 `plan`/`validate`，策略与发布门禁满足后可自动进入 `publish`。不要把该推送当成干跑；
   - 手动触发不带 `publish=true` 只做校验；若需手动发布，先确认同版本没有活跃运行、远端 tag、Release 或 npm 版本，再用 `workflow_dispatch` 显式设置 `publish=true`、`tag=v<version>`；
   - 发布作业**只下载** `release-artifacts`，从不重建；npm 使用 `--provenance --access public`。
3. **发布完成条件**

   GitHub Release 创建成功且 `npm publish` 返回成功即完成发版。无需等待 npm 注册表、latest 标签或思源集市同步，无需另交回读收据。旧工作流若还在回读，核对发布步骤后即可结束跟踪。不得因同步延迟重复发布。

   仅在明确要求核验时用 `gh workflow run verify-publication.yml -f run_id=<原发布运行编号>` 进行独立只读检查。手动核验使用发布前保存的摘要，缺少摘要时报告缺项。安装前仍须校验 GitHub 附件。

## 升级与回滚的数据影响

升级说明中请提醒用户先导出预设备份，回滚前另存当前设置。0.1.12 与 0.1.13 都能读取 v4 预设。若目标版本只支持更早的格式，优先恢复升级前兼容的原始备份。具体步骤和演练范围见[回滚兼容性](ROLLBACK-COMPATIBILITY.md)。

## 暂存树的字节绑定

`npm-stage --verify` 打印 `stageDigest`（对排好序的文件摘要、权限和路径行再取摘要）。暂存时将源文件权限规范成 Git 的 `0644`／`0755`；验证仍核对实际权限。发布候选和 CI 实算值必须一致：

```sh
node scripts/publication/npm-stage.mjs --verify <candidate>/npm-stage
# npm stage verified: <文件数> files, ... bytes, stageDigest <64 hex>
```

`prepare-candidate.mjs` 已把该值写进候选收据。**发布作业现在会比对**：validate 把它作为作业输出，publish 下载 artifact 后重算，缺值或不等即停。

### 全新工作区的前置：信任集市

新建的思源工作区默认 `bazaar.trust = false`，此时内核**不会加载任何已安装插件**（`/api/petal/loadPetals` 返回空数组，即使插件目录与 `petals.json` 都在）。先设为信任再继续：

```sh
curl -sS -X POST http://localhost:<port>/api/setting/setBazaar -H "Content-Type: application/json" -d '{"trust":true}'
```

2026-12-06 在 stock 3.8.10 与 patched 3.8.12 两个镜像上都确认了这条前提；它不是插件缺陷，但漏掉会让人误判「装不上」。

> 完整的判定项与陷阱清单见 [真机验证判定清单](HOST-VERIFICATION-CHECKLIST.md)——它来自两台宿主上的实际执行，含 12 个判定项与两次真实事故。

## 干净克隆的前置：先取资产

`public/wasm/` 与 `public/fonts/` 被 `.gitignore` 排除（体积大、来源固定）。**新克隆里直接跑 `local-verify` 会停在 `verify-assets`**，这不是代码问题。正确顺序：

```sh
bun install --frozen-lockfile
node scripts/fetch-assets.mjs      # 取回 25 项锁定资产（原始文件共 56,614,470 字节）
node scripts/test/local-verify.mjs # 再跑一键验证
```

CI 的两个作业已经按这个顺序做（见 `.github/workflows/test.yml` 的 "Hydrate frozen dependencies and pinned assets"）。

### 发布包不是仓库根

可发布的包是 `npm-stage` 生成的**暂存树**（0.1.13 的 packed 候选包含 `index.js`、`typst-worker.mjs`、`asset-storage.json`、`packed-assets/` 等 80 项）。在仓库根执行 `npm publish` 会把整棵源码树发出去——0.1.0 就这样错过了正确内容。现在 `prepublishOnly` 会直接拒绝：

```sh
node scripts/publication/npm-stage.mjs --verify <candidate>/npm-stage
cd <candidate>/npm-stage && npm publish --access public --provenance
```

## 仅回环命名空间的两道门禁（P0 与能力矩阵）

`scripts/test/ci-p0.mjs` 与 `scripts/test/engine-capability-gate.mjs` 要求**只有回环**的网络命名空间，所以不能和普通验证一起跑。做法：

```sh
unshare -n -- sh -c 'ip link set lo up && exec node scripts/test/ci-p0.mjs tmp/e108-ci-<tag>'
```

**一步到位**：`node scripts/test/local-verify.mjs --with-capability` 会在同一条链里多跑一次能力矩阵（内部用 `unshare -n` + `ip link set lo up`，结果写进该次收据的 `engine-capability` 步骤）；不加这个开关时，能力矩阵会以 `--with-capability` 为理由记在 `notRun` 里。`ci-p0.mjs` 仍须单独跑。

**陷阱**：新命名空间里 `lo` 默认是 DOWN，脚本的「只有回环」断言会直接失败（报 `run in a private namespace with only loopback up`）。必须先 `ip link set lo up`，否则看起来像脚本坏了。

它依次跑严格类型、离线构建与 ABI、全量测试、真实编译器冒烟、真实 Worker 能力矩阵，产出 `ci-p0.json` 与 `engine-capability/report.json`。2026-12-06 的收据：[ci-p0-20261206.json](evidence/E6-02/ci-p0-20261206.json)、[engine-capability-20261206.json](evidence/E6-02/engine-capability-20261206.json)，五步全 0、`pass: true`。

## 第二宿主验证（真机）

前提：一个可访问的思源实例与一个**安全上下文**（`https://` 或 `http://localhost`）。内网明文地址会让 WebCrypto 不可用，插件退回 KaTeX——这是设计使然，见 README。

```sh
# 1. 用隧道把远端实例映射到 localhost（安全上下文）
ssh -N -L 17807:127.0.0.1:6806 <host>
# 2. 内核侧契约（版本、缺失文件 202+404、建文档并回读）
node scripts/test/second-host-kernel-probe.mjs --base http://localhost:17807 --notebook <box-id>
```

浏览器侧（渲染与导出）仍需人工或浏览器自动化断言：数学块出现 `data-render-typst`、无 `data-typst-katex-fallback`、预览 shadow 根内存在 `<svg>`；`?typst-debug=1` 下可用 `window.__typstNextExport.downloadPngWith(element, {scale, equationNumber})` 验证 PNG 与编号宽度。

判据：内核探针 `passed: true`，且渲染块数等于公式数、KaTeX 回退数为 0。任一条不满足就停在当前步骤记录，不要继续后面的发布动作。

> 策略闸门逐项说明与「需要什么授权才动手」见 [发布待决事项](RELEASE-DECISIONS-PENDING.md)。

## CI 自动发布（可信发布）

发布者只需推一个**版本号变更提交**；打 tag、建 Release、`npm publish --provenance` 全部由 `.github/workflows/release.yml` 完成。前提与顺序如下。

### 一次性前提（发布者执行，需要 2FA）

```sh
npm trust list siyuan-typst-math      # 应看到 type github / file release.yml / environment npm-publish / publish
```

缺少或需要重建时：

```sh
npm trust github siyuan-typst-math \
  --repo LeonhardtHUST/siyuan-typst-math \
  --file release.yml \
  --env npm-publish \
  --allow-publish
```

工作流侧已固定：publish 作业声明 `environment: npm-publish`、`id-token: write`，并用
`node scripts/publication/release-readiness.mjs --require-ready --allow-download --verify-pairing --artifact package.zip --stage-digest <已复验的摘要>` 作为闸门。

### 每次发版的顺序（不能省）

以下各步均先确定增量检测范围。上版未变的材料按摘要复用，新增、变化或失去可信基线的部分重新检查。本次候选、演练绑定、独立评审和发布作业各有自己的提交或摘要，不能用旧版结论代替。托管工作流和候选脚本固定执行的全量步骤只跟踪其结果，不再另跑一轮。

1. 在发布分支同步修改两个 manifest、更新随包文档并提交。以这棵树运行 `prepare-candidate.mjs`，先产出临时候选、SBOM 和对应源码配对；保存真实摘要，勿覆盖旧版证据。
2. 用明确校验过的前版公开包和这次候选跑 `package-upgrade-drill.mjs`，再用原版隔离宿主、全新合成工作区进行安装→加载→渲染→升级→回滚。两类回执绑定本版和同一 ZIP。文档导出另从真实菜单实际落盘并回读。
3. 把脱敏记录放入 `docs/engineering/evidence/releases/<version>/`。复用制备候选时 `npm-stage --verify` 实算并记入 `final-candidate.json` 的 `npmStageDigest`。暂存树有变化或记录不可核验时重新验证，并执行 `release-readiness.mjs --require-ready --allow-download --verify-pairing --artifact <候选 ZIP> --stage-digest <实算摘要>`，要求 READY (15/15)。
4. 创建发布分支到 `master` 的合并请求。只有独立评审明确通过同一 head，且 Unit / Locked P0 成功，才能以保留候选祖先的 **merge commit** 合入；不直接推 `master`，不使用 squash/rebase，不绕过未通过的检查。
5. 版本合入会触发自动可信发布。设置 `GH_REPO`，运行 `bash .agents/skills/siyuan-release/scripts/watch-publish.sh "$sha"`。它仅查看合并提交的 Release 工作流，确认 GitHub Release 和 npm 发布步骤成功即退出。失败先查询实际远端状态，不盲重试。

**为什么第 2–4 步不能省**：publish 作业的就绪闸门要求候选归档与 CI 本次构建**逐字节相同**，并要求宿主演练绑定同一归档。跳过任何一步都会让闸门在 CI 上失败（这正是它存在的意义）。

**注意**：手动 `npm publish` 不产生 provenance；只有 CI 的 OIDC 路径会生成可验证来源。

## 候选材料包（交给审阅者）

候选构建完成后，把判定记录与归档**放在仓库之外**（默认 `/root/Projects/exports/candidate-<摘要前缀>/`），内含 `package.zip`、`SHA256SUMS`、`final-candidate.json`、`source-offer-pair.json`、`source-supplement.tar.gz`、`sbom.json`、`local-verify.json`、`capture.json`、`MANIFEST.json` 与 `README.md`。

复核顺序：`sha256sum --check SHA256SUMS` → 仓库根跑 `release-readiness.mjs` → 需要时跑门禁。
**不要**把这些大文件提交进仓库；仓库只保留指向它的说明。

## 失败处理

- 任一步不通过：**停**，把命令、退出码、尾部输出写成收据，不要继续后面的步骤，也不要放宽判据来「让它过」。
- 已发布但回读不一致：不要重新发布覆盖；记录实际情况并按 npm/GitHub 的不可变语义决定补救（通常是撤回并在下一版本修复）。
- 任何「重建即通过」的想法都不成立：随包编译器 WASM 在字节层面**不可复现**，只有接口与功能等价（见 `docs/engineering/evidence/E6-02/compiler-reproducibility-20261206.json`）。

## 这份手册本身怎么维护

它引用的命令都有对应的仓库文件；`tests/build/release-runbook.test.mjs` 会检查：手册里点名的脚本仍然存在、就绪报告与配对验证器仍被引用、且手册不把「干跑」写成「已配对」。
