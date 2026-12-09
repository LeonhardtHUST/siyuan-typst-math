# Typst Math · 思源集市发布准备

## 当前状态与身份

本文件是发布准备与检查清单，不表示已经创建仓库、发布 Release 或提交集市 PR。

| 项目 | 当前值 |
| --- | --- |
| 插件包名 / 仓库名 | `siyuan-typst-math` |
| 显示名称 | Typst Math |
| 维护者 | LeonhardtHUST |
| 目标仓库 | https://github.com/LeonhardtHUST/siyuan-typst-math |
| 候选版本 | `0.1.0`，与 `package.json`、`plugin.json` 保持一致 |
| 发布 tag | `v0.1.0`；实际创建、推送仍需维护者确认 |
| 许可证 | GPL-3.0-only；保留原作者与所有第三方独立条款 |
| 集市登记行 | `LeonhardtHUST/siyuan-typst-math` |
| 原项目 | https://github.com/Clouder0/siyuan-typst-plugin |

2026-11-16 公开 GitHub API 对新仓库返回 404：可能尚未创建或当前非公开，不能据此断言仓库不存在。公开可访问性须在提交前确认。本地 `origin` 已按用户授权更新；`upstream` 保留原项目。没有创建远程仓库、提交、tag、push、Release 或集市 PR。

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
fonts/
wasm/
licenses/
i18n/                 # 现有多语言资源，若构建产出则随包
```

- `name` 必须与新仓库名称完全相同；`author` 为当前维护者，原作者继续列入 `CREDITS.md`，不改写第三方法律原文。
- 文档以简体中文为第一语文、英语（en-GB）为第二语文：`displayName`、`description`、`readme` 的 `default` 为简体中文，`en-GB` 指向 `README.en.md`。另保留 `en` 键作为内核英文语言码的别名——思源把 `en_US` 归一为 `en`（`kernel/util/lang.go`）并按语言键精确取值，只声明 `en-GB` 时英文界面会回落到中文 `default`；`en` 与 `en-GB` 指向同一文件。文件名不是语言标签。
- `icon.png` 为 160×160、10908 字节；原 preview 为 2120×1608、171246 字节，在官方 512 KiB 预算内但不是推荐的 1024×768，可在公开提交前由维护者决定是否另制新预览。
- 图标、预览及两张说明图继承原项目，不能称为新制作的 Next 验收截图；说明图随包以免 README 只依赖 CDN。
- `disabledInPublish: true` 是停用思源网页发布服务中的插件执行，不是停用集市发布。未实现安全只读发布服务前，不为上架而改成 false。
- 当前最小版本及 `all` 平台选择器为继承元数据，不是各平台已经完成验证的证明。

## 发版前必须人工关闭的门禁

- [ ] 确认新仓库公开、默认分支为 `main`，维护者能发布 Release。
- [ ] 将确认过的源代码、锁、素材、测试与归属材料纳入版本控制；不要加入 `.workbuddy/`、私有笔记、凭据、临时探针或本地依赖。
- [ ] 干净环境 frozen-lock 安装、单元、类型、资产、构建、ABI、候选包检查均通过。
- [ ] 在实际 stock/patched 思源测试：开关、中文、块/行内、错误恢复、导出/打印和卸载；本地 mock host 不是实际思源验收。
- [ ] 明确实际支持的平台和最低版本；移动端/独立 realm 等未测项不得宣传为已验证。
- [ ] 完成成功 SVG 的脚本、事件属性、外链与 URL 安全审查。当前诊断文本已安全处理，但不等于整个成功 SVG 已完成净化。
- [ ] 核对旧 SDK 的 CSP 兼容性，不要求用户全局关闭浏览器安全机制。仅本地夹具的显式兼容模式不能当作远程配置方案。
- [ ] 逐组件核对 SDK/字体/素材与传递代码的许可证及分发义务；CREDITS 和现有文本不等于完整 SBOM 或法律认证。
- [ ] 确认 `CREDITS.md`、LICENSE 与包内 `licenses/` 的内容及摘要一致，发布说明没有虚报尚未完成的功能。
- [ ] 维护者复核 ZIP、SHA-256、版本/tag，明确同意发布与集市登记。

### E6-02 许可发布清单（当前均未关闭）

以下事项由 E6-02 负责核实，公开分发前须留存处理方案及复核证据；E0-04 的工程审计通过不代替这些义务。

- [ ] OBL-14：发布者确认编译器 WASM 内嵌 CSL 样式数据的 CC BY-SA 3.0 处理方案，包括适用范围和署名。若不接受当前“汇编”解读，应复核替代构建或其他合法方案；补作者清单本身不能自动解决兼容性问题。
- [ ] OBL-15（GPL）：按实际分发方式履行 GPLv3 §6 对应源码义务，核对 typst.ts 固定提交、生成 WASM 所需的 crate、数据及构建脚本。仅提供本仓库 URL 或任意书面承诺不能自动认定已履约。
- [ ] OBL-15（MPL）：为 resvg、usvg、rpds、archery、option-ext 提供符合 MPL-2.0 要求的源码获取说明，并核对所分发版本。
- [ ] seahash：取得可验证的适用版权/许可声明，或采用经复核的合法替代方案。说明“未能取得”不等于完成分发义务。

详细依据与未关闭项见 [兼容性工程分析](docs/licenses/compatibility-analysis.md) §3.1 和 [依赖清单](docs/licenses/third-party-inventory.json) 的当前覆盖层。

以上未关闭时，可以继续本地验证候选；未经明确授权，不得公开发布或提交集市。

## GitHub Release 准备与实际发布

工作流改为手动触发的“准备/发布”入口：默认只构建并保留候选 artifact，不再仅因推送 `v*` 自动发布。

只有维护者明确选择发布、存在对应 `v<version>` tag、tag 指向当前构建提交、Release 尚不存在，并且全部检查通过后，发布任务才应创建带 `package.zip` 的普通 Latest Release。禁止自动覆写已发布的同版本 Release。

本次仅准备工作流文件与候选，不执行工作流、不配置 secrets、不提交或推送 tag。创建 tag、推送、实际公开发布均为下一次单独确认的动作。

## 首次集市 PR 草稿

在普通 Latest Release 已公开且附带正确 `package.zip` 后，向 [siyuan-note/bazaar](https://github.com/siyuan-note/bazaar) 的 `main` 分支提交 PR，在 `plugins.txt` 仅新增一行：

```text
LeonhardtHUST/siyuan-typst-math
```

建议 PR 标题：`Add plugin: siyuan-typst-math`。

正文草稿（须结合官方 PR 模板完成，不能在本地自动代勾确认）：

> 新增 Typst Math（siyuan-typst-math），由 LeonhardtHUST 维护，派生自 Clouder0/siyuan-typst-plugin，继续采用 GPL-3.0-only 并保留原作者及第三方归属。
>
> 这是独立的新包，不替换或删除原条目，也不申请自动继承下载统计。仓库 README 说明实验状态、迁移边界、兼容性和已知限制。请参阅普通 Latest Release 中的 package.zip、CREDITS 和随包许可证。
>
> 提交者应在此按官方模板明确确认其维护/分发权限，以及允许思源集市展示清单/说明并缓存和分发 package.zip。

检查失败时修改原包/Release 并等待复检，不要重复开 PR。后续更新提升版本并发布新普通 Release，一般无需新的登记 PR。

## 官方依据

以下为 2026-11-16 只读核对的官方文档，规则更新时重新核查：

- [Bazaar 提交、更新与更换维护者](https://github.com/siyuan-note/bazaar/blob/main/README.zh-CN.md)
- [官方插件示例：清单、图片、打包与发布](https://github.com/siyuan-note/plugin-sample/blob/main/README.md)
- [Bazaar 插件登记列表](https://github.com/siyuan-note/bazaar/blob/main/plugins.txt)

图片推荐尺寸不是强制字节尺寸；必须区分“候选检查通过”“真实宿主验证通过”“Release 已发布”“集市已接受”四个状态。
