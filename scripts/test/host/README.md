# 真实宿主验证脚本（SiYuan 无头内核 + Chrome CDP）

> 2026-11-24 从 `tmp/` 迁入仓库，避免这套能力随临时目录清理丢失。
> 使用前提与坑位见 [HOST-HARNESS.md](../../../docs/engineering/HOST-HARNESS.md)。这些脚本**不是**验收结论，只是取证工具。

## 组成

| 文件 | 作用 |
|---|---|
| `siyuan-cdp.ps1` | 导航 + 等待 + 采集控制台/网络事件 + 读 DOM 快照（一次性） |
| `siyuan-eval.ps1` | 对现有页面执行任意表达式（不导航），用于轮询与手工断言 |
| `siyuan-unload-gate.ps1` | **卸载门禁**：导航 → 等渲染 → `setPetalEnabled(false)` → 测量宿主是否恢复 → 重新启用复查 |
| `siyuan-cycle-gate.ps1` | **启停稳定性**：连续 3 轮启停，检查有无重复内容/节点累积/循环 |
| `probe-katex-visibility.js` | 探针：宿主 KaTeX 可见性（`.katex`、容器高度） |
| `probe-typst-containers.js` | 探针：插件渲染结果（`[data-typst-preview]` 容器的 shadowRoot、`data-typst-layout`） |

## 用法

```powershell
# 需要先按 HOST-HARNESS 起内核（siyuan serve）与 Chrome（--remote-debugging-port=9222）
powershell -NoProfile -ExecutionPolicy Bypass -File scripts/test/host/siyuan-unload-gate.ps1 `
  -DocId <docId> -WorkRoot "D:\...\tmp\siyuan-host-20261124" -Port 6810 -OutFile out.json
```

`DocId` 用于**按文档选 target**：浏览器里可能同时有多个页面标签，取"第一个 page target"会取错，脚本会断言 `location.href` 命中该 id。

## 断言口径（写错会得出相反结论）

- 插件把结果挂在自建容器：行内 `span.typst-display[data-typst-preview="inline"]`，块级 `div[data-typst-preview="block"]`（父节点是 `.katex-display`）。**查容器的 shadowRoot，不要查公式节点自身**。
- 块级布局结果看节点上的 `data-typst-layout`（`measured` / `invalid`）。
- `.typst-display` 类只用于行内；`innerHTML` 永远看不到 shadow 内容。
- 页面里可能有多个 `.protyle-wysiwyg`，`document.querySelector` 取到的未必是当前文档。

## 已知限制

- 只覆盖 `browser-desktop` 前端（浏览器打开内核 URL），**不是** Electron 桌面壳。
- 依赖 Windows 侧 Chrome 与 PowerShell 的 `ClientWebSocket`；WSL 到 Windows 回环不通，必须在 Windows 侧执行。
- 不要给 `ReceiveAsync` 传可取消的 token：会直接把 WebSocket 置为 `Aborted`。
