# 真实宿主验证环境（SiYuan 无头内核 + CDP）

> 2026-11-24 建立。目的：在**不碰用户真实工作区、不需要 GUI 登录**的前提下，把插件放进真实 SiYuan 前端跑起来。
> 本文件记录可直接复用的命令；它不是验收结论，验收标准仍以总计划 §5 与各父任务为准。

## 1. 为什么需要它

此前 M1 的验收缺口（真实宿主 CSP/MIME、懒加载、渲染提交、卸载 dispose、多窗口）都卡在"没有宿主可跑"。
实测发现本机可行：SiYuan 3.8.10 提供 `siyuan serve` 子命令（无头内核 HTTP 服务），前端是普通 Web 应用，
用无头 Chrome 打开内核 URL 即为 `browser-desktop` 前端。**这覆盖 Web 前端，不等于 Electron 桌面壳。**

## 2. 一次性准备

```powershell
# 1) 合成工作区（绝不要用用户的 D:\SiYuan）
mkdir D:\...\tmp\siyuan-host-20261124\ws2\data\plugins -Force
# 2) 内核启动前就把构建产物放进去（内核启动时才扫描插件目录）
cmd /c "xcopy /E /I /Y D:\...\dist\* D:\...\tmp\siyuan-host-20261124\ws2\data\plugins\siyuan-typst-math\"
# 3) 启动内核
siyuan.exe serve --workspace=D:\...\ws2 --home-dir=D:\...\home2 --port=6810 --mode=prod
```

启动后要点：

- `bazaar.trust` 必须为 `true`。`kernel/model/plugin.go: petalsEnabled()` 在 desktop/std 容器下要求 Trust，
  否则 `loadPetals` 恒为空、前端不会加载插件。启动后可直接改 `<ws>/conf/conf.json` 的 `bazaar.trust`，**再重启内核**。
- 启用插件：`POST /api/petal/setPetalEnabled`，body `{packageName, enabled:true, app:"<任意字符串>"}`。
  启用态落在 `<ws>/data/storage/petal/petals.json`，不是 `conf.json`。
- 认证：所有 API 需 `Authorization: Token <ws/conf/conf.json 的 api.token>`。

## 3. 造数据

```powershell
POST /api/notebook/createNotebook      {"name":"typst-host-test"}
POST /api/filetree/createDocWithMd     {"notebook":"<id>","path":"/typst-host-test","markdown":"..."}
```

公式用 `\\t{ ... }` 前缀强制走 Typst（与全局 `katex-first` 档位无关），行内 `$\\t{ c + d }$`、块级
`$$\n\\t{ a + b }\n$$`。真实内核会把 `data-content` 原样保留为 `\t{ a + b }`。

## 4. 驱动前端（CDP）

```powershell
chrome.exe --headless=new --disable-gpu --no-sandbox --remote-debugging-port=9222 \
           --user-data-dir=D:\...\chrome-profile about:blank
```

两个必须知道的坑（本轮各踩了一次，浪费约一小时）：

1. **不要给 `ReceiveAsync` 传带取消的 CancellationToken**。取消会让 .NET 直接把 WebSocket 置为
   `Aborted`，之后所有命令都报 `The WebSocket is in an invalid state ('Aborted')`。
   正确做法：只做阻塞接收，靠"收到匹配 id 的响应"结束；等待期间的控制台/网络事件会自然排队。
2. **一个 DevTools target 同时只接受一个客户端**。进程被杀但 socket 未关时，后续连接会被 abort。
   排查时优先复用已有 page target，必要时新建 target。

驱动脚本（本轮产物，可直接复用）：

驱动脚本已迁入仓库，路径 `scripts/test/host/`（说明见该目录 README）：

| 文件 | 用途 |
|---|---|
| `siyuan-cdp.ps1` | 导航 + 等待 + 采集控制台/网络事件 + 读取 DOM/shadowRoot |
| `siyuan-eval.ps1` | 对现有页面执行任意表达式（用于轮询，不导航） |
| `siyuan-unload-gate.ps1` | 卸载门禁：卸载 → 测量宿主恢复 → 重新启用 |
| `siyuan-cycle-gate.ps1` | 启停稳定性：连续 3 轮，查重复/累积/循环 |
| `probe-katex-visibility.js` / `probe-typst-containers.js` | 断言探针 |

关键断言口径：`data-render-typst` 表示**已认领**（在途），提交成功后会被移除；`data-typst-diagnostic`
表示诊断已呈现；`data-typst-katex-fallback` 表示已回退 KaTeX。三者都不在时说明卡在编译/提交之间。

## 5. 本轮结果（详见证据）

- 正向：插件在真实 `browser-desktop` 前端加载；`.mjs` MIME 为 `text/javascript`（此前的未验证项得到正面回答）；
  26 个插件资源 + 21.7MB 编译器 wasm 全部 200；stock 3.8.10 无 `registerMathRenderer`，走的是 DOM 观察器路径。
### 断言口径（写错会得出完全相反的结论）

插件把渲染结果挂在**它自己创建的容器**的 shadow root 里，容器不是公式节点本身：

| 表面 | 容器 | 正确断言 |
|---|---|---|
| 行内 | `span.typst-display[data-typst-preview="inline"]` | 容器的 `shadowRoot` 内是否有 `svg` |
| 块级 | `div[data-typst-preview="block"]`（父节点是 `.katex-display`） | 同上，另看宿主节点上的 `data-typst-layout`（`measured` / `invalid`） |
| 错误 | 同一容器的 shadow root | 是否有 `[data-typst-diagnostic]`，值是否 `compile-error` |

**三种错误写法**（本轮先后踩过，结论全错）：①查公式节点自身的 `shadowRoot`；②用 `.typst-display` 类去找块级容器（该类只给行内用）；③用 `innerHTML` 判断 shadow 内容（shadow 树的节点永远不会出现在 `innerHTML` 里）。

## 5. 本轮结果（详见证据）

- 打通并复核通过：插件在真实 `browser-desktop` 前端加载；`.mjs` 为 `text/javascript`、wasm 为 `application/wasm`；26 个插件资源 + 21.7MB 编译器 wasm 全 200；内核不发 CSP 头；stock 3.8.10 无 `registerMathRenderer`，走 DOM 观察器路径。
- 渲染：**四条公式全部正确**——行内 svg `0 0 29.000 22.000`；块级 `a+b` `0 0 29.000 11.000`、`mat` `0 0 38.000 32.000`（均 `layout=measured`）；错误公式有诊断面板（`layout=invalid`、无回退）。证据：[host-browser-desktop-render-pass.json](evidence/M1-20261124/host-browser-desktop-render-pass.json)。
- 前两份证据（`host-browser-desktop-blocker.json`、`host-block-presentation-failure.json`）的结论**已作废**，仅作误判记录保留。

## 6. 清理

```powershell
POST /api/system/exit        # 优雅退出内核（不要用 taskkill，会被审查规则拒绝）
```

Chrome 可经 CDP `Browser.close` 关闭；若已被 abort，只能由用户手动结束进程。
