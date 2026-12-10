# SiYuan 宿主真机验证 — siyuan-typst-math packed/gzip 候选（P0）

- 时间：2026-12-10 12:22–12:29 (CST)｜宿主 root@ts.leonhardt.tech:2026（Docker 29.10.1）
- 本地候选包：`/tmp/packed-f2/package.zip`，74 文件，SHA-256 `757f71430546caf7e5610e9dc099fa93d09858428628e3716caab053f0d99d69`

## 容器与端口
- 新容器 `typst-test-20261210-122204`，id `cf9f71b5c5a7`（完整 `cf9f71b5c5a704681d75bd74f389b6aacd8f702f89e8b6ed464f1b5dacbeefd7`）
- 镜像 `ghcr.io/leonhardthust/siyuan:v3.8.12-p8`（未拉新版）
- 端口 `127.0.0.1:16991 -> 6806`（16991 启动前已确认未监听）
- 挂载 `/opt/typst-test-20261210-122204/workspace -> /siyuan/workspace`
- env `SIYUAN_ACCESS_AUTH_CODE_BYPASS=true`；启动日志：group/user siyuan 创建、kernel booted、fixed port 6806（HTTP/HTTPS dual mode）
- 既有容器均未触碰：`siyuan`、`typst-p8-dark`、`hustradio-*` 全程保持 Up

## SiYuan 版本与登录
- `/api/system/version` → `{"code":0,"data":"3.8.12"}`（启动后 2s 就绪）
- 登录/授权码：**无需**。conf `accessAuthCode` 为空（`/api/system/getConf` 无该键值），页面直接进工作区，无登录页、无设置向导、无密码输入框（Playwright 检测 `passwordInputs:0`、`dialogs:[]`）
- 首次访问 URL `http://127.0.0.1:16991/?id=<docId>` 会 302 到 `/stage/build/desktop/?id=...`

## 插件安装
- scp 到 `/opt/typst-test-20261210-122204/package.zip`，远程 SHA-256 与本地一致
- 解压到 `workspace/data/plugins/siyuan-typst-math/`：74 文件；`plugin.json`(0.1.7, minAppVersion 3.8.10)、`index.js`(831707)、`asset-storage.json`(10626)、`packed-assets/`(25) 均在；`fonts/`、`wasm/` 均不存在
- 本地 zip 全量 74 文件 SHA-256 与远程逐文件比对：**74/74 全部一致，0 mismatch**
- 启用：`POST /api/petal/setPetalEnabled {"packageName":"siyuan-typst-math","enabled":true}` → `petals.json` 写入 `enabled:true`、`bazaar.json` 写 installTime
- **关键卡点（已定位并解决）**：新建 workspace 的 `conf.json` 中 `bazaar.trust=false`，此时 `/api/petal/loadPetals {"frontend":"desktop"}` 恒返回 `data:[]`（插件 JS 不投递，浏览器端看不到任何 `[typst]`）。仅重启容器无效；执行 `POST /api/setting/patch {"bazaar":{"trust":true}}` 后 loadPetals 立即返回插件 JS，kernel 日志出现：
  `loaded petals [frontend=browser-desktop, isPublish=false, isKernel=false, petals=[siyuan-typst-math]]`
  → 宿主复验脚本必须先置 `bazaar.trust=true`（等价于 UI 中信任集市代码）。

## HTTP 资源结果（启用后）
| 资源 | 结果 |
|---|---|
| `/plugins/siyuan-typst-math/asset-storage.json` | **200**，10626 B |
| transport `packed-assets/fonts--DejaVuSansMono-Bold.ttf.3dfcdd34d6e9e5c2.gz.bin` | **200**，201891 B；manifest sha256 `3dfcdd34…d9c2` = 远程 sha256sum = 本地 zip 成员 sha256 **一致** |
| `/plugins/siyuan-typst-math/fonts/DejaVuSansMono-Bold.ttf` | **404** |
| `/plugins/siyuan-typst-math/fonts/NewCMMath-Regular.otf` | **404** |
| `/plugins/siyuan-typst-math/wasm/typst_ts_renderer_bg.wasm` | **404** |

## 浏览器观测（Playwright 容器 v1.48.0-noble，`--network host`，Chromium 130 headless）
- 文档 `20261210122349-8asyqsl`（笔记本 `20261210122325-243mw64`），内容为块公式 `\t{x^2 + 1}` + 行内公式 `\t{e^{i\pi}+1=0}`
- 2.5s 内出 SVG；块公式 `[data-typst-preview="block"]` 存在，shadowRoot 内 1 个 SVG（viewBox `0 0 35.000 12.000`，4 path）；行内 1 个 SVG（viewBox `0 0 74.000 22.000`，9 path）
- `data-render-typst` 上下文：`engine:"typst"`、`engineVersion:"0.6.1-rc3"`、`engineDecision:"t-prefix"`、`source:"x^2 + 1"`、`output:"svg"`、`dependencies:{renderer:typst-ts-renderer@0.6.1-rc3, web-compiler:…}`
- 网络：`asset-storage.json` **200**（10626 B）、**25/25 个 `.gz.bin` 全部 200**（含 2 个 wasm 的 gz transport）、`typst-worker.mjs` 200（227725 B）；插件相关 4xx/5xx **0 个**，`pageErrors: 0`，失败请求 0
- Console：`[typst] 已注册数学渲染器（KaTeX 零开销模式）`；唯一警告 `[typst] 预设数据无法识别，已忽略（不改写原数据）: 预设数据不是对象`（新 workspace 无 preset 数据，良性）
- 截图可见真实 Typst 排版：块公式 x²+1（Libertinus Serif）、行内公式均以 SVG 呈现

## 失败点 / 未完成项
1. `bazaar.trust=false` 导致插件不加载：这是**新 workspace 初始化缺口**，不是打包问题；已通过 API 置 true 并验证。正式宿主复验流程需包含该初始化步骤（或 UI 首次点“信任”）。
2. 测试用 Markdown 首次经 shell `$$` 被展开成 PID（测试脚本瑕疵），已改用文件方式重建成正确公式；与插件无关。
3. 未做：主题/dark 模式、CJK 字体缺字、publish/export 路径（本次 P0 范围外）。

## 证据路径
- 远程：`/opt/typst-test-20261210-122204/evidence/`
  （container-info.txt、http-checks.txt、browser-observation.json、playwright-run*.log、01-initial.png、03-full.png、02-*-formula.png、remote-plugin-sha256.txt、package-integrity.json、loadPetals-desktop.json、kernel 日志）
- 本地摘要：`/tmp/host-evidence-20261210-122204/`（summary.md / summary.json + evidence/ 全部副本）

## 清理命令（新容器/新目录，不影响既有容器）
```bash
docker rm -f typst-test-20261210-122204
rm -rf /opt/typst-test-20261210-122204
```
