# Typst Math · 思源集市发布

| 项目 | 当前值 |
| --- | --- |
| 插件包名 / 仓库名 | `siyuan-typst-math` |
| 显示名称 | Typst Math |
| 维护者 | LeonhardtHUST |
| 目标仓库 | https://github.com/LeonhardtHUST/siyuan-typst-math |
| 候选版本 | `0.1.28`，与 `package.json`、`plugin.json` 保持一致 |
| 发布 tag | `v0.1.28`（由 `release.yml` 的 publish job 创建） |
| 许可证 | GPL-3.0-only；保留原作者与所有第三方独立条款 |
| 集市登记行 | `LeonhardtHUST/siyuan-typst-math`（[官方 Bazaar #2663](https://github.com/siyuan-note/bazaar/pull/2663) 已合入） |
| 原项目 | https://github.com/Clouder0/siyuan-typst-plugin |

这是独立集市条目，不替换原插件、不继承其下载统计，也不自动搬迁旧设置。不要让两个数学渲染插件同时接管同一篇笔记。新加的 Web PDF 和便携 HTML 入口位于 Typst Math 自己的导出子菜单，不替换原生或其他插件的导出项。

## 打包与预检

- `plugin.json` 的仓库、包名、候选版本、双语 README 和图片须匹配；`minAppVersion=3.8.10` 是宿主准入条件，不等于所有平台均已验证。macOS、Android、iOS 和移动浏览器仍是实验支持。
- `disabledInPublish: true` 停用思源网页发布服务中的插件执行，不影响安装或集市更新。
- `icon.png` 为 160×160，`preview.png` 为 1024×768，分别小于 64 KiB、512 KiB。预览由本 fork 在原版 SiYuan 3.8.10 上制作，不是原项目的预览。
- `package.zip` 根目录直接包含以下项目，不嵌套一层目录：

```text
index.js
kernel.js
skills/
index.css
typst-worker.mjs
plugin.json
README.md
README.en.md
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
i18n/
```

用 Node 24/Bun 锁定依赖。`build:offline` 只用已验证的本地资产，不补下载。完整候选按[发布手册](https://github.com/LeonhardtHUST/siyuan-typst-math/blob/master/docs/engineering/RELEASE-RUNBOOK.md)做 ABI、离线构建、npm 暂存、SBOM、对应源码配对及升级/回滚演练。打印部分改编自第三方 MIT 源码，完整原始许可随包；它不是新增 npm 依赖。

## GitHub、npm 和集市回读

通过仓库 Release 工作流做可信发布，不在本机执行 `npm publish`，也不手工创建 tag。版本 MR 须先完成独立评审：合入 `master` 会触发验证，且在发布策略与候选门禁通过时自动发布。不要把合入当作干跑。

1. GitHub Latest Release 检查 tag 的实际提交，以及 `package.zip`、`SHA256SUMS` 和对应源码补充包；从公开 URL 重新下载并校验字节。
2. npm 检查指定版本的 `dist.integrity`、tarball、provenance 和 `latest`，并与候选暂存树对照。
3. [Bazaar Stage](https://github.com/siyuan-note/bazaar/blob/main/stage/plugins.json) 定期读取 GitHub Latest Release 内精确命名的 `package.zip`，不读 npm，也不需要再次提交登记 PR。等待 Stage 索引更新，核对其版本、`repoRef` 与 `packageZipSha256`；客户端/CDN 缓存可能继续滞后，不因为滞后而重发。

已发布的 v0.1.9 回读取证见[历史收据](https://github.com/LeonhardtHUST/siyuan-typst-math/blob/master/docs/engineering/evidence/E6-02/public-v0.1.9-readback.json)。本文的候选版本字段不是已发布或集市已同步的声明。

参考：[Bazaar 指南](https://github.com/siyuan-note/bazaar/blob/main/README.zh-CN.md) · [登记列表](https://github.com/siyuan-note/bazaar/blob/main/plugins.txt) · [插件示例](https://github.com/siyuan-note/plugin-sample/blob/main/README.md)
