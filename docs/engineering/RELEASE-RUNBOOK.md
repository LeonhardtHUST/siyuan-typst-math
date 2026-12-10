# 发布执行手册（RELEASE RUNBOOK）

> 本文件把「获准发布时要做什么」写成一个**可照做、可核对、失败即停**的顺序清单。它不是发布许可：许可是 `docs/engineering/PUBLICATION_POLICY.json` 里的状态，只有发布者能改。任何一步的可核对结论为否，就停在那一步并记录，不要跳到下一步。

## 0. 每次开工前先看它

```sh
node scripts/publication/release-readiness.mjs
```

十五项前置逐条判定。**只有全部 ok 才进入 A 段**；`--require-ready` 会在未就绪时以 exit 1 结束，可用于脚本前置。

当前已知未就绪项（2026-12-07 快照）：策略闸门、最终候选 SBOM、OBL-15 配对（只有干跑）、升级/回退演练、最终候选归档记录。`source-offer` 的干跑收据在 `docs/engineering/evidence/E6-02/source-offer-pair-dryrun-20261206.json`，**不能**当作最终配对。

## A 段：准备候选（不发布，可反复）

准备候选现在是一条命令（内部依次做构建、门禁、npm 暂存、冒烟、捕获、对账、SBOM、源码配对）：

```sh
node scripts/publication/prepare-candidate.mjs \
  --supplement <source-supplement.tar.gz> \
  --workspace tmp/release-candidate-<stamp>
```

它**默认不写任何受版本控制的文件**（临时产物留在被忽略的 `tmp/` 下）：两份记录（`final-candidate.json`、`source-offer-pair.json`）先落在工作区里供审阅；确认候选通过后，由发布者决定是否 `--apply` 把它们放进 `docs/engineering/evidence/E6-02/`。任一步不通过即停，且不会留下「候选已就绪」的记录。

单独跑构建与门禁也可以用：

```sh
node scripts/test/local-verify.mjs --out tmp/release-candidate-<stamp>
```

产出：`dist/`、`package.zip`、`npm-stage/`、`capture.json`、`capture.json.modules.json`、`local-verify.json`（含每步退出码、归档摘要、门禁结果、冒烟汇总、对账结果）。**必须** `pass: true` 且 `reconcile.ok: true` 才能继续。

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
     --out docs/licenses/sbom-final-candidate.json \
     --name "siyuan-typst-math <version> candidate"
   ```
   生成后手工补 `buildBinding`（归档摘要、账本摘要），写清它绑定哪一次构建。本地构建示例见 `docs/licenses/sbom-local-build-20261206.json`（临时构建，不可冒充候选）。
2. **候选归档登记**：写 `docs/engineering/evidence/E6-02/final-candidate.json`，记录归档摘要、字节、文件数、门禁与对账收据路径。就绪报告的 `candidate-archive` 判定就是这个文件。
3. **对应源码配对**
   ```sh
   python3 scripts/publication/verify-source-offer.py tmp/release-candidate-<stamp>/package.zip <source-supplement>.tar.gz
   ```
   通过后写 `docs/engineering/evidence/E6-02/source-offer-pair.json`（就绪报告的 `source-offer` 判定就是它）。`COMPILER-REBUILD.json` 里的 `sourceSupplement.sha256` 必须与所用源码包一致，验证器会核对。

> A 段结束时应达到：就绪报告除策略与演练外全部 ok。**仍未发布任何东西。**

## B 段：发布（需要明确的发布授权）

1. **策略闸门**：由发布者更新 `PUBLICATION_POLICY.json`——`publicReleaseApproved: true`、`acceptedTasks + exemptedTasks` 等于 `requiredTasks`（豁免条数须等于逐项记录数）、`openObligations` 清空、`baselineReviewEvidence` 指向 `docs/engineering/evidence/**` 下一份 `conclusion` 为 `pass`、`findings` 为空、且非 `fixture` 的独立复核记录（或后续复核）、`trustedPublisherConfigured: true`。**这不是我可以代做的决定。**
2. **动作序列**（`.github/workflows/release.yml`）
   - 把包含版本变更的提交推送到 `main` 会触发 `plan`/`validate`，策略与发布门禁满足后可自动进入 `publish`。不要把该推送当成干跑；
   - 手动触发不带 `publish=true` 只做校验；若需手动发布，先确认同版本没有活跃运行、远端 tag、Release 或 npm 版本，再用 `workflow_dispatch` 显式设置 `publish=true`、`tag=v<version>`；
   - 发布作业**只下载** `release-artifacts`，从不重建；npm 使用 `--provenance --access public`。
3. **发布后回读**（缺一不可）
   - npm：`npm view <pkg>@<version> dist.integrity` 与暂存记录一致；
   - GitHub Release：资产字节与候选归档一致；
   - 源码要约：公开 URL 可下载，且与 `COMPILER-REBUILD.json` 记录的摘要一致；
   - 把上述回读写成一份收据，附在 `docs/engineering/evidence/E6-02/`。

## 升级与回滚的数据影响

发版前请读 [`ROLLBACK-COMPATIBILITY.md`](ROLLBACK-COMPATIBILITY.md)：用户一旦在新版本里保存过预设，`presets.json` 会变成 v4，而旧版本会以「未知的更高版本」**拒绝**读取。因此升级说明里必须包含「升级前导出预设备份」，回滚步骤里必须包含「先备份、尽量少编辑」。

## 暂存树的字节绑定

`npm-stage --verify` 现在会打印 `stageDigest`（对排序后的 `sha256  path` 行再取摘要）。它必须被**记录并比对**：

```sh
node scripts/publication/npm-stage.mjs --verify <candidate>/npm-stage
# npm stage verified: 67 files, ... bytes, stageDigest <64 hex>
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
node scripts/fetch-assets.mjs      # 取回 25 项锁定资产（约 33 MB）
node scripts/test/local-verify.mjs # 再跑一键验证
```

CI 的两个作业已经按这个顺序做（见 `.github/workflows/test.yml` 的 "Hydrate frozen dependencies and pinned assets"）。

### 发布包不是仓库根

可发布的包是 `npm-stage` 生成的**暂存树**（`index.js`、`typst-worker.mjs`、`fonts/`、`wasm/` 等 67 项）。在仓库根执行 `npm publish` 会把整棵源码树发出去——0.1.0 就这样错过了正确内容。现在 `prepublishOnly` 会直接拒绝：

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
`node scripts/publication/release-readiness.mjs --require-ready --allow-download --verify-pairing --artifact package.zip` 作为闸门。

### 每次发版的顺序（不能省）

```sh
# 1. 升版本（package.json 与 plugin.json 同步）
# 2. 在**该提交的树**上重新生成候选与记录（会重建、刷新 SBOM、重跑配对）
node scripts/publication/prepare-candidate.mjs \
  --supplement <文件名与 COMPILER-REBUILD.json 一致的本地源码包> \
  --supplement-url <公开源码包 URL> \
  --workspace tmp/candidate-<新版本> --apply
# 3. 重跑包级演练并绑定新候选归档
node scripts/test/package-upgrade-drill.mjs \
  --candidate <新候选>/package.zip --previous <旧候选>/package.zip \
  --out docs/engineering/evidence/E6-02/package-upgrade-rollback-<日期>.json
# 4. 宿主演练必须绑定**新**归档（用隔离容器跑安装→加载→渲染→回滚）
# 5. 本地确认：node scripts/publication/release-readiness.mjs  → READY (15/15)
# 6. 提交并推送 main；CI 会校验、打 tag、建 Release、用 OIDC 发布 npm
git add -A && git commit -m "release: x.y.z" && git push origin main
```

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
