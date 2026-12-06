# R5：指定宿主补丁仓库的本地基线回读

这里只记录本机证据，不改外部 checkout、不派发远端，不从历史文档推断当前生产状态。

- [外部补丁版本](../../../siyuan-patch/PATCH_REVISION#L1)为 **8**；本地 `main` HEAD `1abf72cc2385b5319e53b203cdd873f95daa1f1a`。已有 [HANDOFF](../../../siyuan-patch/HANDOFF.md) 和 [ROADMAP](../../../siyuan-patch/ROADMAP.md) 未提交改动，全部保留。未 fetch，不把本地远端跟踪引用当作实时远端状态。
- 另一个任务保存的 [GHCR 验收](../../../siyuan-patch/.scratch/p8-release/registry-verification.json)显示，`v3.8.12-p8` 当时匿名可读，索引摘要 `sha256:430c0d5bd6c2c48a424ac836f7803d39a7bb4803af3f057d2b60a2c1a8cbb488`，amd64/arm64 均标明上述提交和修订 8；该次 `latest` 指向同一索引。本轮未重新核 GHCR 或生产部署。
- 本地 `HEAD` 的 [七份公式转换与上下文补丁](../../../siyuan-patch/wip/math-conversion/README.md)仍在 `wip/math-conversion/`。当前的 [Docker 发布](../../../siyuan-patch/.github/workflows/release-docker.yml#L162)应用数学 registry；[Windows 工作流](../../../siyuan-patch/.github/workflows/release-windows.yml#L106)明确不应用它；[上游变更检查](../../../siyuan-patch/.github/workflows/watch-upstream.yml#L112)列出的也只是已接入补丁。不能把 p8 的构建或 PDF 修复计成转换补丁在各端接入。历史清点中的 PC、Android、iOS 工作流命名不能直接沿用到本地 `HEAD`。

因此 R5 仍需要确认插件转换的产品接入点和当前目标端，再在隔离新版基线重做组合应用、类型检查和实机门禁。p8 的 PDF 证据属于其已测 Linux 单文档路径，不替代全版本、Windows、移动或混合导出验收。
