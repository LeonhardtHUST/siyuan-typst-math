# Typst Math · 思源集市发布准备

## 当前状态与身份

本文件是上架准备与检查清单，不表示已经提交集市 PR 或已通过审核。

| 项目 | 当前值 |
| --- | --- |
| 插件包名 / 仓库名 | `siyuan-typst-math` |
| 显示名称 | Typst Math |
| 维护者 | LeonhardtHUST |
| 目标仓库 | https://github.com/LeonhardtHUST/siyuan-typst-math |
| 候选版本 | `0.1.9`，与 `package.json`、`plugin.json` 保持一致 |
| 发布 tag | `v0.1.9`（由 `release.yml` 的 publish job 创建） |
| 许可证 | GPL-3.0-only；保留原作者与所有第三方独立条款 |
| 集市登记行 | `LeonhardtHUST/siyuan-typst-math`（尚未写入 bazaar `plugins.txt`） |
| 原项目 | https://github.com/Clouder0/siyuan-typst-plugin |

仓库公开，默认分支为 `main`。`v0.1.8` 已通过 `release.yml` 的可信发布链（GitHub OIDC + npm provenance）发布，未使用本地 npm token。集市登记 PR 尚未提交；发版不等于集市上架。

2026-12-10 候选：按用户要求扩展 Windows 桌面兼容。已在用户机器的 Microsoft Store 版思源
3.8.12（x64）Electron 上实测：`backends` 不含 `windows` 时 `loadPetals` 返回空，加入后插件加载，
行内与块级公式均渲染为 Typst SVG（无 KaTeX 回退、无诊断）；证据见
`docs/engineering/evidence/E5-07/windows-desktop-store-20261210.json`。候选提升为 `0.1.9`。
同一候选新增 PDF / HTML (SiYuan) 原生导出接管；Windows Store 与 Linux 桌面版 3.8.12 均已保存并读回 PDF 和 HTML 成品。
其它平台与成品读回范围见 [E5-09](https://github.com/LeonhardtHUST/siyuan-typst-math/blob/main/docs/engineering/evidence/E5-09/REPORT.md)；不新增 macOS 或移动端声明。

## 这是新增插件，不是接管原插件

官方集市的“更换维护者”流程要求原包名保持不变并取得原维护者确认；Next 使用不同包名与仓库名，所以走“新增 1 个包”。

- 只新增 `LeonhardtHUST/siyuan-typst-math`，不删除、弃用或替换 `clouder0/siyuan-typst-plugin`。
- 原包下载量等统计默认不继承，不宣传为已自动迁移。
- Next 的安装目录、设置和运行时标识独立；不要同时启用两个插件渲染同一文档。
- 不自动复制、移动或删除旧设置，不改用户笔记；原 `\t{}` / `\traw{}`、文档属性仍可读取。

## 本地检查

前提：Node 24+、完整项目依赖和锁内 25 个字体/WASM 文件。已装依赖与同机器构建成功，不等于干净环境依赖安装可重现。

```sh
node --test "tests/**/*.test.mjs"
node --run typecheck
node --run verify:assets
node --run build:offline
node --run check:release
node --run check:release:json
```

- `build:offline` 不下载资源；资产缺失或字节不符应失败。
- 显式 `node --run fetch-assets` 可在线补齐缺失/损坏资产，仍按 SHA-256 与大小先验后写；不要把它当纯只读检查。
- `check:release` 检查本地候选的文件与身份一致性，不证明平台兼容、法律认证、GitHub 仓库存在或集市审核已通过。
- `bun.lock` 根工作区名称与 4 个 SDK 直接依赖声明已对齐。本机 Bun 1.4.4 的 `bun install --frozen-lockfile` 已通过且锁摘要不变；这不代替干净环境或 CI 的安装验证。不要因失败自动退回会更新锁的普通安装。

## 包的要求

`package.zip` 应在 ZIP 根目录直接包含以下项目，不能再包一层仓库目录：

```text
index.js
index.css
typst-worker.mjs
plugin.json
README.md             # 简体中文，第一语文
README.en.md          # English (en-GB)，第二语文
CREDITS.md
MARKETPLACE.md
RELEASE_NOTES.md
LICENSE
icon.png
preview.png
asset/
asset-storage.json
packed-assets/
vendor/
licenses/
i18n/                 # 现有多语言资源，若构建产出则随包
```

- `name` 必须与新仓库名称完全相同；`author` 为当前维护者，原作者继续列入 `CREDITS.md`，不改写第三方法律原文。
- 文档以简体中文为第一语文、英语（en-GB）为第二语文：`displayName`、`description`、`readme` 的 `default` 为简体中文，`en-GB` 指向 `README.en.md`。另保留 `en` 键作为内核英文语言码的别名——思源把 `en_US` 归一为 `en`（`kernel/util/lang.go`）并按语言键精确取值，只声明 `en-GB` 时英文界面会回落到中文 `default`；`en` 与 `en-GB` 指向同一文件。文件名不是语言标签。
- `icon.png` 为 160×160、10908 字节；`preview.png` 为 **1024×768** 的 stock SiYuan 3.8.10 实机截图（约 55 KiB，低于 512 KiB），展示公式块行号、语法高亮与实时 Typst 预览；由本 fork 制作，不使用原项目预览。
- 图标与预览内容继承原项目，不称为新制作的 Next 验收截图；`asset/typst_showcase.png` 随包以免 README 只依赖 CDN。真实宿主复核截图单独放在 `docs/engineering/evidence/UX-20261209/`，不冒充集市预览。
- `disabledInPublish: true` 是停用思源网页发布服务中的插件执行，不是停用集市发布。未实现安全只读发布服务前，不为上架而改成 false。
- `minAppVersion` 与平台清单是宿主加载的条件，不代表所有版本及功能均已验收。

## 上架前检查与当前结论

以下为 0.1.8 发布前的人工复核入口；事实以仓库记录与工作流输出为准，不能只看勾选。

- [x] 仓库公开、默认分支 `main`、维护者可发布 Release；`v0.1.4` 已有普通 Latest Release。
- [x] 源码、锁、素材、测试与归属材料已纳入版本控制；`.workbuddy/`、私有笔记、凭据和本地依赖未提交。
- [x] 干净环境 CI 通过：`Validate plugin` 的 Unit 与 Locked P0（Node 24）均成功；本地 `npm test` 2696 pass / 0 fail / 12 skip。
- [x] 实际 stock SiYuan 3.8.10（browser-desktop）完成一轮真机复核：渲染、空公式、焦点/Enter、编辑中不闪 KaTeX、导出、设置布局、zh/en、immediate/fallback、Ctrl+S、CDN 回退；证据 `docs/engineering/evidence/UX-20261209/real-host-20261209.json`。
- [x] 平台范围按实测声明：`minAppVersion` 3.8.10、`backends` linux/docker/windows、`frontends` desktop/browser-desktop；Windows 已在 Microsoft Store 3.8.12 Electron 实测加载与行内/块级渲染，Linux Electron 与 Docker 沿用既有证据；macOS、移动端、真实 IME 未验证，不宣称支持。
- [x] 成功 SVG 的脚本/事件属性/外链拒绝与静态预览净化已有实现与单测；不是通用 SVG 支持，仍不处理自定义样式表、链接、图片等。
- [x] CSP 兼容性按已有记录核查；发布包不要求用户关闭浏览器安全机制。
- [x] 许可与分发义务按 `PUBLICATION_POLICY.json` 记录：`openObligations` 为空；OBL-14 署名清单随包、OBL-15 源码补充包随 `v0.1.0` 公网可取；MPL 源码说明与 seahash 声明已随包。发布前仍由 `release-readiness --require-ready` 复核候选、SBOM、配对与宿主演练记录。
- [x] 维护者已明确要求发布 0.1.9 并同步文档（2026-12-10）。
- [ ] **集市 PR 未提交**；公开发布与提交集市 PR 是独立动作。

### E6-02 许可发布清单（历史入口）

旧版清单中的 OBL-14/OBL-15/seahash/MPL 事项已按发布策略记录关闭，逐项依据在
[RELEASE-DECISIONS-PENDING.md](docs/engineering/RELEASE-DECISIONS-PENDING.md)、
[PUBLICATION_POLICY.json](docs/engineering/PUBLICATION_POLICY.json) 与
[E6-02 证据](docs/engineering/evidence/E6-02/)。本节不再重复“当前均未关闭”的旧结论；
若策略记录或证据文件变化，以 `node scripts/publication/release-readiness.mjs` 的输出为准。

## GitHub Release 与 npm 发布（0.1.9）

发布走 `.github/workflows/release.yml` 的可信发布链，不在本机执行 `npm publish`。向 `main` 推送版本变更后，工作流在策略与候选门禁通过时可直接发布；不是单纯的验证触发器。先核对[发布手册](https://github.com/LeonhardtHUST/siyuan-typst-math/blob/main/docs/engineering/RELEASE-RUNBOOK.md)，并等待该提交的运行结果。只有确认没有运行中的同版发布且远端不存在该版本时，才用显式 `publish=true` 和 `tag=v0.1.9` 手动触发。

发布后核对：

```sh
npm view siyuan-typst-math@0.1.9 version dist.integrity
npm view siyuan-typst-math dist-tags.latest     # 应为 0.1.9
gh api repos/LeonhardtHUST/siyuan-typst-math/releases/latest --jq .tag_name
gh release view v0.1.9 --repo LeonhardtHUST/siyuan-typst-math --json tagName,assets
```

禁止手动创建 tag 或 Release、禁止复用已发布版本号、禁止用本地 npm token 绕过工作流。
`package.zip`、`SHA256SUMS` 与对应源码补充包必须出现在普通 Latest Release 中；只有这些资产公开可取后，
才能提交集市 PR。

## 首次集市 PR（准备，不自动提交）

前置条件：当前普通 Latest Release 已公开，`package.zip` 可下载且已校验，npm `latest` 与 GitHub Release 的版本一致。

1. Fork [siyuan-note/bazaar](https://github.com/siyuan-note/bazaar)，同步 `main`。
2. 只修改 `plugins.txt` 一行，按字典序插到 `LeonZ1998/siyuan-plugin-taskmap` 之前：

```diff
 leofang230316-prog/siyuan-plugin-weread-sync
+LeonhardtHUST/siyuan-typst-math
 LeonZ1998/siyuan-plugin-taskmap
```

3. 提交 PR 到 `main`，标题 `Add plugin: siyuan-typst-math`；不要混入下架/更换维护者或第二个包。
4. PR 正文按官方模板逐项确认（不要代勾）；建议内容：

> 新增 Typst Math（`siyuan-typst-math`），由 LeonhardtHUST 维护，派生自 Clouder0/siyuan-typst-plugin，
> 继续采用 GPL-3.0-only，并在 CREDITS 与随包 `licenses/` 中保留原作者及第三方条款。
>
> 这是独立新包，不替换、不删除原 `clouder0/siyuan-typst-plugin` 条目，也不申请自动继承下载统计。
> 仓库 README 说明了实验状态、迁移边界、支持平台与已知限制；Latest Release 提供 `package.zip`、
> `SHA256SUMS` 与对应源码补充包。
>
> 我确认：不涉及侵权内容；我是该包作者/已获授权，同意思源社区集市收录该包、展示清单与说明文档，
> 并缓存和分发 `package.zip`；GPL-3.0-only 允许再分发。

5. 等待 PR Check；若失败，修包/Release 后等复检，不要重复开 PR。合并后索引自动更新，重启思源刷新集市。

### 提交前最后一分钟预检

- `plugin.json`：`name` 与仓库名一致、`version=0.1.9`、`url` 指向本仓库、`minAppVersion=3.8.10`、
  `backends=[linux,docker,windows]`、`frontends=[desktop,browser-desktop]`、`icon/preview` 存在。
- `package.zip` 根目录直接有插件入口、清单、双语 README 和许可；当前候选用 `packed-assets/`、`asset-storage.json` 和 `vendor/` 承载离线字体、WASM 与解码器，不再套一层目录。
- `icon.png` 160×160 且 <64 KiB；`preview.png` 1024×768 且 <512 KiB；README 中英双语路径存在。
- Release 资产与 `SHA256SUMS` 一致；npm `latest` 与 Release tag 一致；仓库公开可访问。
- 不把“已提交 PR”“已上架”与“Release 已发布”混写；集市接受前 README 继续保留手动安装说明。

## 官方依据

以下为 2026-11-16 只读核对的官方文档，规则更新时重新核查：

- [Bazaar 提交、更新与更换维护者](https://github.com/siyuan-note/bazaar/blob/main/README.zh-CN.md)
- [官方插件示例：清单、图片、打包与发布](https://github.com/siyuan-note/plugin-sample/blob/main/README.md)
- [Bazaar 插件登记列表](https://github.com/siyuan-note/bazaar/blob/main/plugins.txt)

图片推荐尺寸不是强制字节尺寸；必须区分“候选检查通过”“真实宿主验证通过”“Release 已发布”“集市已接受”四个状态。
