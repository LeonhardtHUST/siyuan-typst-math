# Add plugin: siyuan-typst-math

## 新增包

- `owner/repo`: `LeonhardtHUST/siyuan-typst-math`
- 包名 / 显示名：`siyuan-typst-math` / **Typst Math**
- 维护者：LeonhardtHUST
- 许可证：GPL-3.0-only
- Latest Release：[`v0.1.5`](https://github.com/LeonhardtHUST/siyuan-typst-math/releases/tag/v0.1.5)
- npm：[`siyuan-typst-math@0.1.5`](https://www.npmjs.com/package/siyuan-typst-math/v/0.1.5)
- 派生自：`Clouder0/siyuan-typst-plugin`；原标题、作者与第三方条款保留在 `CREDITS.md` 与随包 `licenses/`

## 说明

Typst Math 为思源提供 Typst 数学公式渲染、编辑与导出。它是**独立的新包**，不替换、不删除、不申请继承
原 `clouder0/siyuan-typst-plugin` 的条目或下载统计。仓库 README 说明了实验状态、迁移边界、支持平台
（Linux/Docker + desktop/browser-desktop，minAppVersion 3.8.10）和已知限制。Latest Release 提供
`package.zip`、`SHA256SUMS` 与对应源码补充包。包内 `preview.png` 是 stock SiYuan 3.8.10 的实机截图，
展示公式块行号、语法高亮和实时 Typst 预览。

## 提交者确认（按官方 PR 模板逐项确认，不代勾）

- [ ] 不涉及侵权内容，例如无商用授权的字体
- [ ] 我是该集市包作者，或已获得作者授权，同意思源社区集市收录该包、展示其清单与说明文档，
      并缓存和分发 `package.zip`；该包使用的许可证允许再分发
- [ ] 若为闭源包，已创建包含完整源代码的私有仓库并授予 @TCOTC、@88250、@Vanessa219 访问权限
      （本包为 GPL-3.0-only 开源仓库，此项不适用）

## 变更范围

仅向 `plugins.txt` 新增一行：

```text
LeonhardtHUST/siyuan-typst-math
```

按字典序插在 `LeonZ1998/siyuan-plugin-taskmap` 之前。补丁见
`docs/engineering/evidence/BAZAAR-20261209/plugins.txt.patch`（本仓库内准备材料，实际 PR 在
`siyuan-note/bazaar` 的 fork 中提交）。

实际 PR：https://github.com/siyuan-note/bazaar/pull/2663（检查已通过，等待维护者合并/索引更新）。
