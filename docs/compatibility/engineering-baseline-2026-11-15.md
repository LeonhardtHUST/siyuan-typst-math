# E0-01 工程施工事实基线（2026-11-15）

> **状态提示（2026-12-06 起）：本文是 2026-11-15 的仓库快照，其中多项具体数值已与当前树不一致。**
> 独立事实核对见 [baseline-fact-review-20261206.md](../engineering/evidence/E6-02/baseline-fact-review-20261206.md)：48 项主张中 23 项已过期，涵盖包名（现为 `siyuan-typst-math`）、清单/锁摘要、`dist` 与 WASM 体积、`release.yml` 触发与作业结构、以及若干已不再成立的 unknown 项。
> 本文保留原样以维持历史记录；**引用具体数值前请以当前清单、`bun.lock`、`assets-lock.json` 与工作流文件为准**。结构性结论（如 `registerMathRenderer` 属补丁新增 API）经复核仍然成立。**但兼容声明已于 2026-12-06 按用户裁决收窄**：`minAppVersion` 3.8.10、`backends` `["linux","docker"]`（`docker` 为真机验证后补充）、`frontends` `["desktop","browser-desktop"]`，因此本文中 `backends/frontends: all` 与 3.0.12 的描述只代表当时快照，U-08 已由该裁决处理。**2026-12-10 又按用户指示扩展 Windows 桌面**（`backends` 现为 `["linux","docker","windows"]`，见 [E5-07](../engineering/evidence/E5-07/windows-desktop-store-20261210.json)）。


> 状态：**事实基线文档，不是平台行为验收。** 本轮没有任何 SiYuan 运行期证据（runtime = 0 条），
> 因此本文件不构成“已通过运行验收”，也不把任何声明当作实测结果。
> 机读副本：[baseline.json](../engineering/evidence/E0-01/baseline.json)
> 任务：`task-9`（E0-01 汇编宿主基线与能力矩阵）。记录人：baseline-writer（implementer）。
> 记录时刻（采样）：2026-11-15T14:02:22+08:00。

## 0. 判定规则（观察等级）

任何结论必须带下列等级之一；等级之间**不自动升级**（声明 ≠ 源码 ≠ 历史 ≠ 运行）。

| 等级 | 含义 | 本轮是否存在 |
| --- | --- | --- |
| `observed_tool` | 本文件作者用只读命令/元数据直接得到的输出（可复现） | 有 |
| `observed_source` | 本轮直接读取仓库内源码、清单、补丁、工作流文本得到的事实 | 有 |
| `source_inferred` | 由已读源码按代码语义推断（未运行） | 有 |
| `declared` | 仓库清单/提交说明/用户简报中的主张，未经运行验证 | 有 |
| `historical` | git 历史、提交信息 | 有 |
| `runtime` | 运行期观察 | **无（0 条）** |
| `untested` | 有计划测但本轮未测 | 有 |
| `unknown` | 无可用证据，或证据不足以判定 | 有 |

另：`n/a` 表示该单元在给定环境下不适用。

## 1. 目的与边界

- 目的：给出 E0 阶段“当前事实”基线——身份、工具链、资产体积、原版/打补丁/跨 realm/最低版本/移动端的支持矩阵、命令与副作用、权限与未知项。
- 明确不在本轮范围：安装、下载、构建、启动服务、启动 SiYuan、daemon/docker 构建、改源码/配置/计划/台账、提交或建分支、e2e（本仓没有 e2e）。
- 文档内所有仓库外路径只作引用；本文件不复制任何凭据、remote 或私有笔记内容。

## 2. 身份基线（sourceIdentities）

### 2.1 本仓（插件）

| 项 | 值 | 等级 |
| --- | --- | --- |
| 路径 | `D:\Projects\GitHub\siyuan-typst-plugin` | observed_tool |
| HEAD | `7082c6cbba3b751c5c8dd1cd01e9f9a69b01051f` | observed_tool |
| 分支 | `main` | observed_tool |
| HEAD 提交时间 / 说明 | `2026-10-28T16:52:57+08:00` / `perf(boot): wasm 改为按 Typst 内容按需初始化，普通文档零下载` | observed_tool |
| 工作树 | tracked diff 为空；未跟踪 `.workbuddy/`、`docs/ENGINEERING_MASTER_PLAN.md`、`docs/engineering/`（本轮新增为未跟踪规划/状态文件） | observed_tool |
| package 名/版本 | `siyuan-typst-plugin` / `0.1.0` | observed_source（`package.json`） |
| 许可证 | `GPL-3.0-only` | observed_source（`package.json`）；第三方依赖许可证**未审计** → unknown |
| `plugin.json` | version `0.1.0`；`minAppVersion` `3.0.12`；`backends: ["all"]`；`frontends: ["all"]`；`disabledInPublish: true` | observed_source |
| 清单哈希 | `package.json` sha256 `9D0791000BE893506108371BE160FAD4970E7353F7F7E658793D0B6529FE9772`；`bun.lock` sha256 `3EF71F58986C8DAB9143DACB982386827FF32A43FDCD4437E55376FEFBD5033C` | observed_tool |

补充事实：

- **无 AGENTS 约定文件**：全仓（排除 `node_modules` 噪音）未发现 `AGENTS*`；`docs/compatibility/` 与新建的 `docs/engineering/evidence/E0-01/` 无额外子目录约定。
- `docs/compatibility/siyuan-v3.8.8.md` 已存在（HEAD 内文件，非本任务产物），本轮**只读不修改**。
- `dist/` 存在（`index.js` 118613 B、`plugin.json` 703 B 等，mtime 2026-10-27 ~ 2026-10-28T16:52:34）但**来源未绑定**：`dist/` 在 `.gitignore` 中，且早于 HEAD 提交时间 23 秒，**不能**当作 HEAD 的构建产物，也不能用于“当前 HEAD 可构建/可发布”的结论 → `dist` 来源 unknown。
- `public/wasm/`、`public/fonts/` 被 `.gitignore` 排除（资产不入库，由 `scripts/fetch-assets.mjs` 获取；gitignore 注释写的是 `fetch-wasm.mjs`，与实际脚本名 `fetch-assets.mjs` 不一致，属文档性小偏差）。

### 2.2 锁文件与清单一致性（风险，不扩大为结论）

- `bun.lock`：`lockfileVersion: 1`；根工作区名 `plugin-sample-vite-solidjs`（来自模板，与本仓包名不同）。
- 根 `dependencies` 列为：`@myriaddreamin/typst-all-in-one.ts`、`@myriaddreamin/typst.ts`、`node-object-hash`、`quick-lru`、`vite-plugin-node-polyfills`、`vite-plugin-node-stdlib-browser`。
- manifest 的直接依赖 `@myriaddreamin/typst-ts-renderer@0.6.1-rc3`、`@myriaddreamin/typst-ts-web-compiler@0.6.1-rc3` **未出现在锁文件根依赖**中；但锁文件 `packages` 表内 4 个 typst 包齐全（作为传递依赖解析）。
- 结论（风险而非断言）：锁文件与 manifest 存在**根依赖不一致**，`bun install` 后的实际解析结果不可从锁文件直接确认；不能断言“bun 必定缺包”。
- `package-lock.json` 在本仓被 `.gitignore` 忽略；`bun.lock` 被跟踪。

### 2.3 外部补丁仓（只读）

| 项 | 值 | 等级 |
| --- | --- | --- |
| 路径 | `D:\Projects\GitHub\siyuan-patch`（与本仓相邻，独立仓库） | observed_tool |
| HEAD / 分支 | `59cce8100c8c393518c521ac4d01a0a202c51a10` / `main` | observed_tool |
| HEAD 提交 | `2026-11-14T19:50:12+08:00`，`Merge upstream/main：跟随上游 3.8.9/3.8.10 补丁刷新` | historical |
| 工作树 | 干净（tracked diff 空、无未跟踪输出） | observed_tool |
| 本轮权限 | **只读**（无写入授权） | 任务约束 |

数学补丁事实：

- `patches/siyuan/math-renderer-registry.patch`，sha256 `4AE505CACC5E2D87B8F0B98E71CB5D0DD0C29618472E69BB07FBD230C8E14ADC`；最后改动提交 `66bb04c6fafd63831d8cb80d92996d673f344454`（2026-11-14T19:23:47+08:00，说明为 `…补齐 v3.8.10 补丁 rebase`）→ historical。
- 生成基准：`scripts/README.md` 明写该补丁由脚本对 **siyuan v3.8.8 原始源码**生成 → observed_source（声明为生成基准）。
- 因此：**math 补丁文本基准 = v3.8.8（文档声明）；“已按 v3.8.10 rebase”只是提交说明（historical/declared），本轮未在任何 3.8.9/3.8.10 源码树上应用验证**；HEAD 为 merge 提交，本身**不能**证明 math 补丁被重验 → 3.8.9/3.8.10 适用性 unknown。
- 部署路径：仅 `release-docker.yml`（及 `watch-upstream.yml` 预演）执行 `git apply … math-renderer-registry.patch`；`release-pc.yml`、`release-android.yml`、`release-ios.yml` 中**无** math 补丁应用 → observed_source（工作流 grep）。

补丁提供的宿主 API（补丁文本观察，全部为 source 级，**无运行验证**）：

- 插件侧 `registerMathRenderer(id, renderer)` 内部注册为 `` `${this.name}/${id}` ``（自动加 pluginName 前缀）；`unregisterMathRenderer` 同理。
- `IMathRenderContext` 在补丁上下文出现 `maxWidth`、`applyInlineMathBoundaries`、`element` 等成员；接口含 `canRender(context): boolean`（同步、在 KaTeX 未加载的同步过滤阶段调用）与 `render(context): Promise<boolean>`。
- `findMathRenderer` 遍历注册项调用 `canRender`，抛错时 `console.warn` 跳过（首个匹配生效，补丁注释描述）；`render` 返回 false/抛错时由宿主回退 KaTeX（补丁注释描述，未运行）。
- `bakeMathInHtml(html)` 存在，并挂到 `window.__siyuanBakeMathForExport`；用于导出/PDF 烘焙（离屏容器、shadow 展平为 span、异常返回原 HTML、主 window 预烘焙与独立 realm —— 这些细节来自既有静态审阅，本轮仅复核了函数存在与全局挂载，未复核逐行实现）→ source/declared 混合，明细见 baseline.json 的 `evidence` 字段。
- 注意：**源码/历史 ≠ 当前行为**。上述均未在真实宿主上执行。

### 2.4 宿主环境（SiYuan 本体）

| 项 | 值 | 等级 |
| --- | --- | --- |
| 可解析命令 | `C:\Users\Leon\AppData\Local\Microsoft\WindowsApps\siyuan.exe`（Application alias） | observed_tool |
| 真实安装版本 | unknown（alias 未解析到真实包目录） | unknown |
| 是否已打 math 补丁 | unknown | unknown |
| 备注 | 存在 alias **不能**推出“已安装可用”；也**不能**断言“未安装”。本机无任何可用运行宿主证据。 | — |

## 3. 工具链（toolchain）

| 工具 | 观测 | 等级 | 结论 |
| --- | --- | --- | --- |
| Node | `v26.13.1` | observed_tool | 可用 |
| Bun | 解析到 `.vite-plus` shim；执行 `--version` 退出码 1，报包管理器解析 / TLS / 注册表错误 | declared（用户简报；本轮**刻意未重跑** shim） | **不可依赖 bun 执行安装/构建**。不能说“bun 绝对未安装”，也不能说“版本伪造”；根因未定 → unknown |
| Typst CLI | `C:\Users\Leon\.cargo\bin\typst.exe`，`typst 0.14.2 (unknown hash)` | observed_tool | 独立 CLI，与插件 WASM 无关；**不能**用它代表插件内 typst.ts 0.6.1-rc3 支持的 Typst 语言版本 |
| typst.ts 四包 | `@myriaddreamin/typst.ts`、`typst-all-in-one.ts`、`typst-ts-web-compiler`、`typst-ts-renderer` 均 `0.6.1-rc3` | observed_source（`package.json`） | 仅声明；ABI 与实际 wasm 的一致性未跑校验 |
| Docker | client `29.6.1` / API `1.55`；`docker version` 退出码 1，daemon 不可达（`npipe:////./pipe/dockerDesktopLinuxEngine` 不存在） | observed_tool | 本机无可用 docker daemon；**未启动** Docker Desktop。这是“当前不可用”，不是“不可安装” |

## 4. 资产体积（assets）

统计口径：`public/` 下 `wasm/*.wasm` 与 `fonts/*` 的文件字节数（Python/Node 与 PowerShell `Measure-Object` 一致）。

| 组 | 文件数 | 字节 | 换算 |
| --- | --- | --- | --- |
| `public/wasm/*.wasm` | 2 | 22714031 | —（`typst_ts_web_compiler_bg.wasm` 21732903 + `typst_ts_renderer_bg.wasm` 981128） |
| `public/fonts/*` | 23 | 33954864 | 最大单文件 `NotoSerifCJKsc-Regular.otf` 24543080 B |
| 合计（wasm + fonts） | 25 | **56668895** | **54.04 MiB** / **56.67 MB** |
| `public/i18n/*` | 3 | 3139 | **不计入**字体/资产总计 |

换算校验：56668895 / 1048576 = 54.04 MiB；56668895 / 1000000 = 56.67 MB。两者不可混称。
等级：observed_tool（文件系统元数据）。注意这些资产**不入库**（gitignore），其内容来源（下载时点/版本）本轮未绑定 → unknown。

## 5. 支持矩阵（stock / patched / cross-realm / 最低版本 / 移动端）

**矩阵读法**：`observed_tool`/`observed_source` 只覆盖“存在性与源码语义”，不覆盖行为；`untested` 表示有路径但未运行；`unknown` 表示连路径都不确定。本仓**没有 e2e**，也没有自动化测试可冒充。

| 能力 | stock（SiYuan 3.8.8 未打补丁） | patched（3.8.8 + math patch，docker 路径） | patched 3.8.9/3.8.10 | 跨 realm（PDF/导出烘焙） | 声明最低版本 3.0.12 | Android / iOS |
| --- | --- | --- | --- | --- | --- | --- |
| 注册数学渲染器 API | source_inferred：补丁新增 `registerMathRenderer`，stock 无此 API → 该能力不可用（推断，未运行） | observed_source：注册 ID 自动前缀 `pluginName/` | unknown（补丁能否 apply 未验证） | n/a | unknown | unknown（补丁未接入移动构建） |
| 内联公式渲染 | untested | untested | untested | untested | untested | untested |
| 块级公式渲染 | untested | untested | untested | untested | untested | untested |
| `canRender` / `render` 契约 | n/a | observed_source（同步首匹配、`Promise<boolean>`、false/异常回退 KaTeX 为补丁注释描述） | unknown | unknown | unknown | unknown |
| `bakeMathInHtml` 导出/PDF 烘焙 | n/a | observed_source：函数与 `window.__siyuanBakeMathForExport` 存在 | unknown | source_inferred：主 window 预烘焙 + 独立 realm（既有多源静态审阅，未运行） | unknown | unknown |
| 按需加载 wasm（“普通文档零下载”） | historical：HEAD 提交说明 | untested | unknown | unknown | unknown | unknown |
| 字体资源可用性 | observed_tool：本地资产 33954864 B | untested（未在插件内加载验证） | unknown | unknown | unknown | unknown |
| ABI 校验脚本 | observed_source：`scripts/check-abi.mjs` 存在，`node scripts/check-abi.mjs` 可**单独**运行（非 build 专属；build 脚本里也调用） | untested（本轮**未执行**） | unknown | unknown | unknown | unknown |
| 自动化测试 | observed_source：`package.json` 无 `test` 脚本；`release.yml` 无测试 job | n/a | n/a | n/a | n/a | n/a |

其它声明（均为 declared，非实测）：`plugin.json` 的 `backends: ["all"]` / `frontends: ["all"]`、`minAppVersion: 3.0.12`、`disabledInPublish: true`。
CI 事实（observed_source，`.github/workflows/release.yml`）：触发 `push tags: v*`；步骤 `bun install` → `bun run build` → 发布 `package.zip`（`prerelease: true`，`GITHUB_TOKEN`）；**无测试 job**。`build` 脚本先执行 `node scripts/fetch-assets.mjs`（联网写 `public/` 资产）、再 `vite build`、再 `node scripts/check-abi.mjs`。

## 6. 命令、退出码与副作用（本轮）

| 命令/操作 | 出口 | 副作用 |
| --- | --- | --- |
| `git rev-parse HEAD` / `--abbrev-ref HEAD` / `status --porcelain` / `log -1`（两仓） | 0 | 无（只读） |
| `git status --porcelain`（patch 仓） | 0，输出为空 | 无 |
| `node -v` | `v26.13.1` | 无 |
| `typst --version` | 0，`typst 0.14.2` | 无（不编译任何文档） |
| `docker version` | **1**（daemon npipe 缺失） | 无（未启动 daemon/容器） |
| PowerShell 文件元数据 / `Get-FileHash` / `ConvertFrom-Json -AsHashtable` 解析 `bun.lock` | 0 | 无（只读） |
| `New-Item -ItemType Directory docs/engineering/evidence/E0-01` | 0 | 仅创建本任务证据目录（在允许写入的目录前缀内） |
| 写入本文件与 `baseline.json` | 成功 | 仅这两个文件 |

**明确未执行**（避免把未测当结果）：`bun --version`（shim 已知失败，不重跑）、`bun install`、`npm/pnpm install`、`node scripts/check-abi.mjs`、`node scripts/fetch-assets.mjs`、`vite build`、任何 CI、启动 SiYuan、启动 Docker Desktop/daemon、`git commit`/`branch`/`checkout`、网络访问。

## 7. 权限与待授权项

- 本任务写入允许清单：仅 `docs/compatibility/engineering-baseline-2026-11-15.md`、`docs/engineering/evidence/E0-01/baseline.json`。
- patch 仓：**只读**；本轮未改其任何文件；工作树保持干净。
- 未读取 `.workbuddy/`、凭据、私有笔记；未执行提交/建分支。
- 以下事项**尚无授权**，需队长/用户明确授权后才能做：
  1. 修改 patch 仓（生成/重生成/重基 math 补丁，或在 3.8.9/3.8.10 源码树上试 apply）；
  2. 运行本仓构建与资产抓取（联网、写 `public/`、可能改动 `dist/`）；
  3. 单独运行 `node scripts/check-abi.mjs`（本地只读 wasm 校验，但仍属“执行”，需授权）；
  4. 启动 SiYuan（stock/patched）做运行期验证、启动 Docker daemon/构建镜像；
  5. 修复 `bun.lock` 与 manifest 的根依赖不一致（属源码/配置变更，不在本任务范围）；
  6. 修改 `docs/engineering/` 下的计划/状态/日志文件。

## 8. 可推进本仓工作 vs 需外部运行前置

**无需运行宿主即可推进（本仓/纯静态）**

- 静态改造与重构：数学渲染器适配层、公式边界/滚动逻辑、构建脚本、`check-abi.mjs` 增强（纯 Node，可单独跑）。
- 清单与文档：修 `bun.lock` 根依赖一致性（需授权）、补 `typst.ts` 版本/ABI 说明、`dist` 产物来源标注。
- 可单测的纯函数抽取与本地单元测试基建（当前无测试框架，需要先立项）。
- 文档与证据：本基线及其后续 E0 证据。

**必须外部运行前置（不可用本仓静态工作替代）**

- stock vs patched 宿主的公式渲染行为、KaTeX 回退、报错路径。
- 跨 realm（PDF/导出）烘焙行为与 `window.__siyuanBakeMathForExport` 实际效果。
- 最低版本 3.0.12 语义、`backends/frontends: all` 的真实平台覆盖、Android/iOS 接入。
- 3.8.9/3.8.10 上 math 补丁的可应用性与行为。
- `BUG-HEIGHT-001` 回归（见第 9 节）。
- 任何“已通过验收”的结论（当前 `runtime` 证据为 0）。

## 9. 需求 BUG-HEIGHT-001（截图用户报告）

- 性质：**用户报告（截图），本轮未复现**；无运行宿主，无法确认/否认。
- 现状：`declared`（报告存在）+ `untested`（未复现）。
- 回归安排：**后续在 E0-03 / E1-06 中进行**；本文件不将其记为已修复、已通过或已失败。
- 需要的最小证据：可复现文档/最小公式样例 + stock/patched 宿主截图对比 + 布局度量（高度/行高/滚动容器）。

## 10. 未决与未知（open items）

| ID | 问题 | 现状 | 需要的证据 | 能否在本仓推进 |
| --- | --- | --- | --- | --- |
| U-01 | `dist/` 是否对应 HEAD | unknown（gitignore + mtime 早于 HEAD 23s） | 干净环境重建并比对哈希 | 需授权运行构建 |
| U-02 | 本机 SiYuan 真实版本与补丁状态 | unknown（仅 WindowsApps alias） | 解析真实安装路径/版本接口 | 只能运行期 |
| U-03 | math 补丁在 3.8.9/3.8.10 的可应用性 | unknown（提交说明称 rebase，未验证） | 在对应源码树 `git apply --check` + 构建 | 需 patch 仓写授权/外部源码 |
| U-04 | `bun.lock` 根依赖不一致的实际影响 | risk（缺 renderer/web-compiler 根项） | 干净 `bun install --frozen-lockfile` 或锁文件重生成 | 需授权（修改锁/联网） |
| U-05 | bun shim 失败根因（TLS/registry/解析） | unknown（未重跑、不读取 shim 内部） | 在受控环境重装/用 Node 替代路径 | 需授权 |
| U-06 | 插件 WASM 的 Typst 语言版本与 typst.ts 0.6.1-rc3 的 ABI 对齐 | unknown（未跑 ABI 校验） | `node scripts/check-abi.mjs` 输出 | 需执行授权 |
| U-07 | 跨 realm 烘焙的真实行为（shadow 展平、异常回退） | source/declared，未运行 | 宿主导出/PDF 实测 | 只能运行期 |
| U-08 | 最低版本 3.0.12 的语义与 `all` 平台覆盖 | declared | 官方兼容矩阵/多版本实测 | 只能运行期 |
| U-09 | GPL-3.0-only 下第三方依赖许可证合规 | unknown（未审计） | 依赖清单 + 许可证扫描 | 本仓静态可做（需授权工具） |
| U-10 | 资产（wasm/fonts）来源与版本绑定 | unknown（gitignore，未记录下载时点/校验） | 抓取脚本输出/哈希清单 | 本仓静态可做 |

**不得**把 U-01~U-10 中任何 `unknown/untested` 表述为“通过”或“已支持”。

## 11. 证据索引

- 机读基线：[docs/engineering/evidence/E0-01/baseline.json](../engineering/evidence/E0-01/baseline.json)
- 插件仓：`package.json`、`bun.lock`、`plugin.json`、`.gitignore`、`scripts/{fetch-assets.mjs,check-abi.mjs}`、`.github/workflows/release.yml`
- 既有兼容文档： [docs/compatibility/siyuan-v3.8.8.md](siyuan-v3.8.8.md)（HEAD 内文件，本轮只读）
- 外部补丁仓（绝对链接，只读）：
  - [PATCHES.md](file:///D:/Projects/GitHub/siyuan-patch/PATCHES.md)
  - [scripts/README.md](file:///D:/Projects/GitHub/siyuan-patch/scripts/README.md)
  - [patches/siyuan/math-renderer-registry.patch](file:///D:/Projects/GitHub/siyuan-patch/patches/siyuan/math-renderer-registry.patch)
  - [.github/workflows/release-docker.yml](file:///D:/Projects/GitHub/siyuan-patch/.github/workflows/release-docker.yml)
  - [.github/workflows/watch-upstream.yml](file:///D:/Projects/GitHub/siyuan-patch/.github/workflows/watch-upstream.yml)
- 下一份复核请优先看：`baseline.json` 的 `supportMatrix.cells` 与 `openItems` 是否与本文件一致。
