# E6-02 基线事实复核：`engineering-baseline-2026-11-15.md` 对当前仓库（2026-12-06）

> **范围声明：本文是"文档 versus 仓库"的一致性复核，不是宿主验证。** 全部结论来自只读读文件 / `git log` / `sha256sum` / `stat` / `grep`，
> 未启动 SiYuan、未运行构建或测试、未联网、未改任何清单或被测文档。被测文档记于 2026-11-15（其 HEAD `7082c6cb…` 仍是当前 HEAD），
> 本仓于 2026-12-02 迁移到 `/root/Projects/GitHub`、2026-12-05 改名为 `siyuan-typst-math`，因此部分条目属"写作后失效"，并非写作时计算错误——下表按**当前仓库事实**判定并标注性质。

判定口径：`match` = 文档所述与仓库现状一致；`stale` = 仓库已变化或文档结论已被仓库推翻；`unverifiable` = 不在仓库内、本轮无法裁定。
"文档" 指 `docs/compatibility/engineering-baseline-2026-11-15.md`，`L###` 为其行号；其它路径相对仓库根。

## 1. 逐条核对

| # | 文档主张 | 文档出处 | 当前仓库事实 | 判定 |
| --- | --- | --- | --- | --- |
| C01 | 本仓路径 `D:\Projects\GitHub\siyuan-typst-plugin` | L38 | 现为 `/root/Projects/GitHub/siyuan-typst-plugin`（2026-12-02 迁移） | stale（路径前缀） |
| C02 | HEAD `7082c6cbba3b751c5c8dd1cd01e9f9a69b01051f` | L39 | `git log -1` 同一哈希 | match |
| C03 | 分支 `main` | L40 | `git rev-parse --abbrev-ref HEAD` = `main` | match |
| C04 | tracked diff 为空，仅 `.workbuddy/`、`docs/ENGINEERING_MASTER_PLAN.md`、`docs/engineering/` 未跟踪 | L42 | `git status --porcelain`：14 个 tracked 修改、20+ 未跟踪（含 `CREDITS.md`、`MARKETPLACE.md`、`docs/TESTING.md`、`docs/licenses/` 等） | stale（时间点观测） |
| C05 | package 名/版本 `siyuan-typst-plugin` / `0.1.0` | L43 | `package.json:2` = `siyuan-typst-math`；`package.json:3` = `0.1.0` | **stale（改名 2026-12-05 的核心项）** |
| C06 | 许可证 `GPL-3.0-only` | L44 | `package.json:15` | match |
| C07 | `plugin.json` version `0.1.0` | L45 | `plugin.json:5` | match |
| C08 | `minAppVersion` `3.0.12` | L45 | `plugin.json:6` | match |
| C09 | `backends: ["all"]` | L45 | `plugin.json:8-10` | match |
| C10 | `frontends: ["all"]` | L45 | `plugin.json:11-13` | match |
| C11 | `disabledInPublish: true` | L45 | `plugin.json:7` | match |
| C12 | （完整性检查）`plugin.name` / icon / preview / readme 映射 | 文档全文未引用 | `plugin.json:2` name=`siyuan-typst-math`；`:26` icon=`icon.png`；`:27` preview=`preview.png`；`:22-25` readme=`README.md`/`README_zh_CN.md` | n/a：文档未引用，无冲突；但插件标识已非旧名 |
| C13 | `package.json` sha256 `9D079100…FE9772` | L46 | 现 `89761ef580e1bceb87afa52c97090d8e9385a31d00e22d20319a23889757b955` | stale |
| C14 | `bun.lock` sha256 `3EF71F58…FB5033C` | L46 | 现 `155ea0d4b093e73c5bd3c445866076fff38a99e881d12def7306463b6286e505` | stale |
| C15 | `docs/compatibility/siyuan-v3.8.8.md` 存在（HEAD 内文件） | L51, L214 | 文件存在 | match |
| C16 | 机读副本 `docs/engineering/evidence/E0-01/baseline.json` | L5, L212 | 文件存在（`recordedAt` 2026-11-15T14:02:22+08:00，`openItems` U-01~U-10） | match |
| C17 | `.gitignore` 注释写 `fetch-wasm.mjs`，与实际脚本 `fetch-assets.mjs` 不一致 | L53 | `.gitignore:15` 仍写 `scripts/fetch-wasm.mjs`；`scripts/fetch-assets.mjs` 存在 | match（该文档性偏差仍在） |
| C18 | `public/wasm/`、`public/fonts/` 不入库；`package-lock.json` 忽略；`bun.lock` 跟踪；`dist/` 忽略 | L52-53, L61 | `.gitignore:16-17`、`:5`、`:9`；`git status` 中 `bun.lock` 为 tracked 修改 | match |
| C19 | `scripts/check-abi.mjs` 存在，可单独运行且 build 脚本也调用 | L134 | 文件存在；`package.json:18` 调用 | match（"可单独运行"本轮未执行） |
| C20 | 外部补丁仓 5 个 `file:///D:/…` 引用（PATCHES.md、scripts/README.md、patch、release-docker.yml、watch-upstream.yml） | L216-220 | `/root/Projects/GitHub/siyuan-patch` 下同名文件均存在 | stale（仅绝对路径前缀已失效） |
| C21 | `release-pc.yml`、`release-android.yml`、`release-ios.yml` 中无 math 补丁 | L78 | 三文件已不存在；现存 `.github/workflows/release-windows.yml:12,106` 明确"Windows 不应用 math-renderer-registry"；`siyuan-patch/PATCHES.md` 记平台 dist 构建 2026-11-24 停止 | stale（被引用工作流已删除） |
| C22 | `bun.lock` `lockfileVersion: 1` | L57 | `bun.lock:2` | match |
| C23 | 锁文件根工作区名 `plugin-sample-vite-solidjs` | L57 | `bun.lock:6` = `siyuan-typst-math` | stale |
| C24 | 根 `dependencies` 六项，含 `node-object-hash`、`quick-lru`、`vite-plugin-node-polyfills`、`vite-plugin-node-stdlib-browser` | L58 | `bun.lock:7-11` 仅 4 个 typst 包 | stale |
| C25 | `typst-ts-renderer`、`typst-ts-web-compiler` 未出现在锁文件根依赖 | L59 | `bun.lock:9-10` 明确列出两者 `0.6.1-rc3` | stale（该结论已被修复推翻） |
| C26 | 锁文件 `packages` 表内 4 个 typst 包齐全 | L59 | `bun.lock:138,140,142,144` | match |
| C27 | `dist/index.js` 118613 B、`dist/plugin.json` 703 B，mtime 2026-10-27~28 | L52 | 现 `index.js` 372440 B（11-29 19:24）、`plugin.json` 823 B（11-29 16:18） | stale |
| C28 | `public/wasm/*.wasm` 2 文件 22714031 B（21732903 + 981128） | L113 | 2 文件 22659606 B（21678478 + 981128） | stale（compiler 少 54425 B） |
| C29 | `public/fonts/*` 23 文件 33954864 B，最大 `NotoSerifCJKsc-Regular.otf` 24543080 B | L114 | 23 文件 33954864 B，最大同为 24543080 B | match |
| C30 | 合计 56668895 B = 54.04 MiB / 56.67 MB | L115, L118 | 现 56614470 B = 53.99 MiB / 56.61 MB（换算公式本身成立） | stale（数值） |
| C31 | `public/i18n/*` 3 文件 3139 B，不计入总计 | L116 | 3 文件 3139 B | match |
| C32 | `release.yml` 触发 `push tags: v*`；无测试 job；发布 `prerelease: true` | L138 | `release.yml:7-13` 现为 `push branches: main`（paths: package.json/plugin.json）+ `workflow_dispatch`；`:190` 有 `Run unit tests`；`:325,332` `gh release create` 无 `--prerelease`（用 `--latest`） | stale |
| C33 | `package.json` 无 `test` 脚本 | L135 | `package.json:21-22` 有 `test`/`test:unit`；新增 `.github/workflows/test.yml:1` 单元 + P0 双 lane | stale |
| C34 | `build` = `fetch-assets.mjs` → `vite build` → `check-abi.mjs` | L138 | `package.json:18` 现为 7 步：`fetch-assets` → `verify-assets` → `build-font-manifest --check` → `build-font-coverage --check` → `tsc --noEmit` → `vite build` → `check-abi` | stale |
| C35 | `registerMathRenderer` 为补丁新增，stock 宿主无此 API（推断未运行） | L82, L127 | 补丁侧：`siyuan-patch/patches/siyuan/math-renderer-registry.patch:24-33`（`Plugin` 包装）、`:559-576`（registry 导出），全部为 `+` 新增行；插件侧只见特性检测 `src/index.ts:4643-4644,4649,6308-6310`；仓库内宿主记录亦称 stock 3.8.10 无该 API（`docs/engineering/HOST-HARNESS.md:89`、`docs/engineering/evidence/M1-20261124/host-browser-desktop-render-pass.json:62`）。未发现任何仓库证据把它当 stock SDK/host API | match（源码级；未运行宿主） |
| C36 | 注册 ID 自动前缀 `` `${this.name}/${id}` `` | L82 | patch:25 同形 | match |
| C37 | math 补丁 sha256 `4AE505CA…E14ADC`，最后改动 `66bb04c` | L75 | 现 `51dc8936240b41fc5078aa3f24c94cee1b5cf30639a6ec32bb2a06479f8929fc`；补丁仓 HEAD 已推进 | stale |
| C38 | 补丁由脚本对 siyuan **v3.8.8** 原始源码生成 | L76 | `siyuan-patch/scripts/README.md:3` 明写 v3.8.8 | match |
| C39 | 外部补丁仓 HEAD `59cce810…`（2026-11-14），工作树干净 | L68-70 | 现 `fa2c43cc80e4a83c0794a73b7cde80e040b78071`（2026-11-30，`ci: run headless SiYuan patch regressions on pull requests`） | stale（时间点观测） |
| C40 | 仅 `release-docker.yml`（及 `watch-upstream.yml` 预演）应用 math 补丁 | L78 | `release-docker.yml:162`、`watch-upstream.yml:112` 应用；`release-windows.yml:12,106` 明确不应用 | stale（集合已变，原三份平台工作流不存在） |
| C41 | U-08：`minAppVersion` 3.0.12 语义、`all` 平台覆盖 unknown | L204 | `plugin.json:6` 仍 3.0.12；`plugin.json:8-10` 仍 `["all"]`；未见版本矩阵/平台实测证据 | match（仍应视为 open） |
| C42 | Android / iOS 未测（unknown/untested） | L127 | `docs/engineering/E5-03-MOBILE-ACCEPTANCE.md:3`「已准备，未执行（prepared / unrun）」、`:32` 判定行「UNRUN（未执行）：当前 Android、iOS 全部如此」 | match（仍 open） |
| C43 | U-09 / L44：第三方依赖许可证**未审计** → unknown | L44, L205 | 已有 `docs/licenses/compatibility-analysis.md:1`、`docs/licenses/third-party-inventory.json`（`stageE0_04Complete: true`，E0-04 工程审计已接受）、`docs/licenses/sbom.json`；同时 `docs/engineering/PUBLICATION_POLICY.json:10` 仍 `openObligations: ["OBL-14","OBL-15"]`、`:5` `publicReleaseApproved: false` | stale（"未审计"已过期；"义务仍未履行"仍成立） |
| C44 | U-04：`bun.lock` 根依赖不一致的影响 risk | L200 | 已一致：`bun.lock:7-11` 与 `package.json:58-61` 对齐 | stale（问题已消失，不再 open） |
| C45 | U-10：资产来源/版本未绑定 known-unknown | L206 | `scripts/assets-lock.json`（`totalBytes` 56614470 + 逐文件 size/sha256，`sourceObservation: local-snapshot`）、`scripts/asset-sources.mjs` 已存在 | stale（已部分绑定；"下载时点"仍只记本地快照） |
| C46 | 本轮 runtime = 0，仓库无运行期证据 | L3, L20 | 仓库现含宿主运行记录：`docs/engineering/HOST-HARNESS.md`、`docs/engineering/evidence/M1-20261124/*.json`、`docs/engineering/EXECUTION_STATE.md:670` | stale（对"该轮"为真；对"仓库现状"已不成立） |
| C47 | U-06：WASM 与 typst.ts ABI 对齐 unknown（未跑 check-abi） | L202 | `scripts/check-abi.mjs` 存在且被 build/CI 调用，但未见其结果证据落盘 | match（仍 open；本轮未跑） |
| C48 | U-01：`dist/` 是否对应 HEAD unknown | L197 | `dist/` 仍被 `.gitignore:9` 排除，mtime 晚于 HEAD 且工作树有改动，未见构建归属证据 | match（仍 open） |

## 2. 发现的不一致（48 项中 23 项 stale、24 项 match、1 项 n/a（C12，文档未引用）；无 unverifiable 项，所有引用均可解析）

1. **改名失效（核心）**：`package.json:2` 已为 `siyuan-typst-math`，文档 L43 仍写 `siyuan-typst-plugin`（版本 0.1.0 未变）。
2. 本仓绝对路径仍写 Windows `D:\Projects\GitHub\…`（L38），实际已迁至 `/root/Projects/GitHub/…`。
3. 清单哈希 C13/C14 均过期（`package.json`、`bun.lock` 内容已变）。
4. 锁文件三连过期：根工作区名（L57）、根依赖清单（L58）、"renderer/web-compiler 不在根依赖"的结论（L59）——后者已被修复，U-04 因此不再成立。
5. `dist/` 体积与 mtime（L52）过期。
6. wasm 字节数（L113）与资产合计（L115/L118）过期，差值恰为 compiler wasm 减少的 54425 B；字体与 i18n 数字仍准确。
7. 工作树状态（L42）为时间点观测，现不成立。
8. CI 事实（L138）整段过期：触发条件、测试 job（现有）、`prerelease`（现无）；`build` 步骤表也已扩展。
9. "`package.json` 无 `test` 脚本"（L135）过期，且新增 `.github/workflows/test.yml`。
10. 外部补丁仓 HEAD（L39 对应 L68-70）与补丁 sha256（L75）过期。
11. L78 引用的 `release-pc.yml` / `release-android.yml` / `release-ios.yml` 已被删除（现仅 `release-windows.yml`，且明确不应用该补丁）。
12. U-09 现状描述过期：E0-04 审计与 SBOM 已存在，但 OBL-14/15 仍 open（结论需改写而非删除）。
13. U-10 部分过期：`scripts/assets-lock.json` 已绑定字节与 sha256。
14. "仓库无 runtime 证据"（L3/L20）对仓库现状已不成立（该轮为 0 仍准确）。

无法解析的引用：无。文档所引 5 个外部 `file:///D:/…` 文件在迁移后路径下均存在，仅前缀失效（C20），故按"路径过期"记，不按"缺失"记。

## 3. 本复核不能裁定的（明确超出范围）

- **宿主行为**：stock / patched 宿主的公式渲染、KaTeX 回退、报错路径、`canRender`/`render` 实际语义；本轮未启动任何 SiYuan，也不声称任何宿主运行。
- **CSP / MIME / 资源加载**：`.mjs`、wasm 的响应头与内核 CSP 行为。
- **移动端**：Android / iOS 全链路（仍为 UNRUN，C42）。
- **PDF / 导出跨 realm 烘焙**：`bakeMathInHtml`、`window.__siyuanBakeMathForExport` 的实际效果（原文 L85 已自标为未运行）。
- **ABI 与工具链环境**：`typst.ts 0.6.1-rc3` 与实际 wasm 的 ABI 一致性、Node/Bun/Typst CLI/Docker 版本等本机环境事实（U-05/U-06 属执行项，本轮刻意未跑）。
- **补丁可应用性**：math patch 在 3.8.9/3.8.10/3.8.12 源码树能否 `git apply`（U-03）。
- **`dist/` 来源与法律合规**：构建归属（U-01）与 OBL-14/15 的实体履行（需分发评审，非本复核）。

## 4. 方法与边界

只读操作：`read`/`grep`/`find`/`stat`/`sha256sum`/`git log`/`git status`/`git rev-parse`/一次 `node -e` 算术换算。未执行构建、测试、网络、宿主、补丁应用；未修改被测文档、清单或任何既有文件；本文件是本任务唯一写入物。

**本文件不是发布批准，不翻转任何策略开关**（`publicReleaseApproved` 仍为 `false`，`openObligations` 仍含 OBL-14/15，`state` 仍为 `preparation-only`）。
